// Shared building blocks: Supabase clients, CSRF, rate limits, device (guest) identity, user loading.
const crypto = require("crypto");
const { createClient } = require("@supabase/supabase-js");

const url = process.env.SUPABASE_URL || "https://example.supabase.co";
const noSession = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false };
const admin = createClient(url, process.env.SUPABASE_SECRET_KEY || "missing-secret", { auth: noSession }); // service role: server only
const anon = (storage) => createClient(url, process.env.SUPABASE_ANON_KEY || "missing-anon", { auth: { ...noSession, flowType: "pkce", ...(storage ? { storage } : {}) } });
// Client that acts AS the logged-in user, so Postgres Row Level Security is enforced.
const asUser = (token) => createClient(url, process.env.SUPABASE_ANON_KEY || "missing-anon", { auth: noSession, global: { headers: { Authorization: `Bearer ${token}` } } });

const clip = (v, max) => String(v == null ? "" : v).trim().slice(0, max);
const safeJson = (v, fb) => { try { return typeof v === "string" ? JSON.parse(v) : (v ?? fb); } catch { return fb; } };
function scriptJson(value) {
  return JSON.stringify(value === undefined ? null : value).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}
function safeEqual(a, b) {
  return crypto.timingSafeEqual(crypto.createHash("sha256").update(String(a)).digest(), crypto.createHash("sha256").update(String(b)).digest());
}
const failures = new Map();
function isBlocked(key, max, windowMs) {
  const now = Date.now(); const list = (failures.get(key) || []).filter((t) => now - t < windowMs); failures.set(key, list); return list.length >= max;
}
function recordFailure(key) {
  const list = failures.get(key) || []; list.push(Date.now()); failures.set(key, list);
  if (failures.size > 5000) for (const k of failures.keys()) { failures.delete(k); if (failures.size < 2500) break; }
}
function clearFailures(key) { failures.delete(key); }
function ensureCsrf(req, res) { if (!req.session.csrf) req.session.csrf = crypto.randomBytes(24).toString("hex"); res.locals.csrfToken = req.session.csrf; }
function csrfCheck(req, res, next) {
  ensureCsrf(req, res);
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) return next();
  const sent = (req.body && req.body._csrf) || req.get("x-csrf-token") || "";
  if (safeEqual(sent, req.session.csrf)) return next();
  return res.status(403).send("Security check failed. Please go back, refresh the page and try again.");
}
const siteUrl = (req) => (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
const safeNext = (n) => (typeof n === "string" && /^\/(?!\/)[^\s\\]*$/.test(n) ? n : "");

/* ---- guest device identity (a random token in an httpOnly cookie) ---- */
function parseCookies(req) {
  const out = {}; for (const part of String(req.headers.cookie || "").split(";")) { const i = part.indexOf("="); if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim()); } return out;
}
const DEVICE_COOKIE = "bss_dev";
const getDeviceId = (req) => { const v = parseCookies(req)[DEVICE_COOKIE]; return /^[a-f0-9]{32}$/.test(v || "") ? v : null; };
function ensureDeviceId(req, res) {
  let id = getDeviceId(req);
  if (!id) { id = crypto.randomBytes(16).toString("hex"); res.cookie(DEVICE_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 2 * 365 * 24 * 3600 * 1000 }); }
  return id;
}
function deviceLabel(ua = "") {
  const os = /Android/i.test(ua) ? "Android" : /iPhone|iPad|iPod/i.test(ua) ? "iOS" : /Windows/i.test(ua) ? "Windows" : /Mac OS X|Macintosh/i.test(ua) ? "macOS" : /Linux/i.test(ua) ? "Linux" : "Unknown device";
  const br = /Edg\//.test(ua) ? "Edge" : /OPR\/|Opera/.test(ua) ? "Opera" : /SamsungBrowser/.test(ua) ? "Samsung Internet" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\/|CriOS/.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const model = (ua.match(/Android [\d.]+; ([^;)]+)/) || [])[1];
  return clip(`${os} · ${br}${model && !/^K$/.test(model) ? ` (${model.trim()})` : ""}`, 80);
}

/* ---- logged-in user (Supabase Auth tokens kept in the server session, never in the browser) ---- */
const pickSession = (s) => ({ access_token: s.access_token, refresh_token: s.refresh_token, expires_at: s.expires_at || Math.floor(Date.now() / 1000) + (s.expires_in || 3600) });
async function loadProfile(userId) {
  const { data } = await admin.from("profiles").select("role,display_name").eq("id", userId).maybeSingle(); return data || {};
}
async function attachUser(req, res, next) {
  res.locals.user = null; req.user = null;
  const sb = req.session && req.session.sb; if (!sb) return next();
  try {
    const now = Math.floor(Date.now() / 1000); let tokens = sb;
    if (tokens.expires_at && tokens.expires_at - 60 < now) {
      const { data, error } = await anon().auth.refreshSession({ refresh_token: tokens.refresh_token });
      if (error || !data || !data.session) { delete req.session.sb; delete req.session.user; return next(); }
      tokens = pickSession(data.session); req.session.sb = tokens; req.session.user = null;
    }
    let u = req.session.user;
    if (!u || now - u.checkedAt > 600) {
      const { data, error } = await admin.auth.getUser(tokens.access_token);
      if (error || !data || !data.user) { delete req.session.sb; delete req.session.user; return next(); }
      const prof = await loadProfile(data.user.id);
      u = { id: data.user.id, email: data.user.email, name: prof.display_name || (data.user.email || "").split("@")[0], role: prof.role === "admin" ? "admin" : "user", checkedAt: now };
      req.session.user = u;
    }
    req.user = u; res.locals.user = u;
  } catch (e) { console.error("attachUser:", e.message); }
  next();
}
const requireUser = (req, res, next) => (req.user ? next() : res.redirect("/login?next=" + encodeURIComponent(req.originalUrl)));
// Admin = env admin session OR a logged-in user whose profile role is 'admin' (re-checked in the database every time).
async function requireAdmin(req, res, next) {
  try {
    if (req.session && req.session.admin) { res.locals.isAdmin = true; return next(); }
    if (req.user) {
      const prof = await loadProfile(req.user.id);
      if (prof.role === "admin") { res.locals.isAdmin = true; req.isAdminUser = true; return next(); }
      return res.status(403).render("site/forbidden");
    }
    return res.redirect("/admin/login");
  } catch (e) { next(e); }
}
module.exports = { clearFailures, admin, anon, asUser, clip, safeJson, scriptJson, safeEqual, isBlocked, recordFailure, ensureCsrf, csrfCheck, siteUrl, safeNext, getDeviceId, ensureDeviceId, deviceLabel, pickSession, attachUser, requireUser, requireAdmin, loadProfile };
