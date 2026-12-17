// Test suites set their own isolated environment; do not let a local .env file
// silently reintroduce production services (especially the session database).
if (process.env.NODE_ENV !== "test") require("dotenv").config();
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const crypto = require("crypto");
const path = require("path");
const { nanoid } = require("nanoid");

const app = express();
const PORT = process.env.PORT || 3000;
const IS_PROD = process.env.NODE_ENV === "production";
const required = ["SUPABASE_URL", "SUPABASE_SECRET_KEY", "SUPABASE_ANON_KEY", "SESSION_SECRET", "SESSION_DATABASE_URL", "CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
const missing = required.filter((key) => !process.env[key]);
if (missing.length) console.warn("Missing environment variables:", missing.join(", "));

const core = require("./lib/core");
const { removeCloudAsset, normalizeAsset, cloudinaryPublicId, signatureFor } = require("./lib/uploads");
const { admin: supabase, scriptJson, safeEqual, isBlocked, recordFailure, ensureCsrf, csrfCheck, clip, safeJson, attachUser, requireAdmin } = core;
const sessionConnectionUrl = process.env.SESSION_DATABASE_URL
  ? new URL(process.env.SESSION_DATABASE_URL)
  : null;
// pg-connection-string lets URL `sslmode` options override the explicit `ssl`
// object. Remove that option so SESSION_DATABASE_SSL controls TLS consistently.
sessionConnectionUrl?.searchParams.delete("sslmode");
const pgPool = sessionConnectionUrl ? new Pool({
  connectionString: sessionConnectionUrl.toString(),
  ssl: process.env.SESSION_DATABASE_SSL === "false" ? false : { rejectUnauthorized: false },
  max: 2,
  idleTimeoutMillis: 10000,
  connectionTimeoutMillis: 10000
}) : null;

app.locals.scriptJson = scriptJson;
const WEAK_ADMIN_PASSWORDS = new Set(["change-this-to-a-strong-password", "ChangeThisPassword123!", "admin", "password", "12345678"]);

app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set({
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "SAMEORIGIN",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()"
  });
  next();
});
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public"), { setHeaders: (res, f) => { if (f.endsWith("sw.js")) res.set("Cache-Control", "no-cache"); } }));
app.use(session({
  name: "birthday.sid",
  store: pgPool ? new PgSession({ pool: pgPool, tableName: "user_sessions", createTableIfMissing: true, pruneSessionInterval: 15 * 60 }) : undefined,
  secret: process.env.SESSION_SECRET || "local-development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: IS_PROD, maxAge: 7 * 24 * 60 * 60 * 1000 }
}));
app.use(attachUser);
app.use((req, res, next) => { res.locals.csrfToken = ""; if (req.user) ensureCsrf(req, res); next(); });

const auth = requireAdmin;
function parsePhotos(row) { const v = safeJson(row?.photos, []); return Array.isArray(v) ? v : []; }
function parseBalloonMessages(row) {
  const values = safeJson(row?.balloon_messages, []);
  return Array.from({ length: 5 }, (_, i) => String((Array.isArray(values) && values[i]) || ""));
}
async function getBirthday(slug) {
  const { data, error } = await supabase.from("birthdays").select("*").eq("slug", slug).maybeSingle();
  if (error) throw error;
  return data;
}
function getUploadedAssets(body, field) { const v = safeJson(body[field], []); return Array.isArray(v) ? v : []; }
function makeSlug(recipient) {
  return `${recipient.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "surprise"}-${nanoid(6)}`;
}
function formFields(b) {
  return {
    sender: clip(b.sender, 80), birthday: clip(b.birthday, 10), unlock_code: clip(b.unlock_code, 60),
    intro: clip(b.intro, 500), letter: clip(b.letter, 6000), final_message: clip(b.final_message, 1500),
    balloon_messages: Array.from({ length: 5 }, (_, i) => clip(b[`balloon_message_${i + 1}`], 240)),
    gift_message: clip(b.gift_message, 500)
  };
}

app.param("id", (req, res, next, id) => (/^\d{1,18}$/.test(id) ? next() : res.status(404).render("notfound")));

/* ---------- public (platform routes live in routes/) ---------- */
app.use(require("./lib/auth"));
app.use(require("./routes/site"));
app.use(require("./routes/dashboard"));
app.use(require("./routes/wishes"));
app.use(require("./routes/reminders"));
app.get("/health", (req, res) => res.json({ ok: true, service: "birthday-surprise-studio" }));

/* ---------- admin ---------- */
app.use("/admin", csrfCheck);
app.get("/admin/login", (req, res) => res.render("login", { error: "" }));
app.post("/admin/login", (req, res) => {
  const adminUser = process.env.ADMIN_USER || "admin";
  const adminPass = process.env.ADMIN_PASSWORD;
  const key = `login:${req.ip}`;
  if (!adminPass) return res.status(503).render("login", { error: "Admin login is not configured. Set ADMIN_PASSWORD in the server environment." });
  if (IS_PROD && WEAK_ADMIN_PASSWORDS.has(adminPass)) return res.status(503).render("login", { error: "ADMIN_PASSWORD is still an example value. Change it in Vercel → Settings → Environment Variables, then redeploy." });
  if (isBlocked(key, 5, 15 * 60 * 1000)) return res.status(429).render("login", { error: "Too many failed attempts. Please wait 15 minutes and try again." });
  const userOk = safeEqual(req.body.username || "", adminUser);
  const passOk = safeEqual(req.body.password || "", adminPass);
  if (userOk && passOk) {
    core.clearFailures(key);
    return req.session.regenerate((err) => {
      if (err) return res.status(500).send("Could not start admin session. Check the session database connection.");
      req.session.admin = true;
      req.session.save((saveErr) => saveErr ? res.status(500).send("Could not save admin session.") : res.redirect("/admin"));
    });
  }
  recordFailure(key);
  res.status(401).render("login", { error: "Username or password is incorrect." });
});
app.post("/admin/logout", auth, (req, res) => req.session.destroy(() => res.redirect("/admin/login")));
app.get("/admin/cloudinary-signature", auth, (req, res) => {
  if (!process.env.CLOUDINARY_API_SECRET) return res.status(503).json({ error: "Cloudinary is not configured yet." });
  const sig = signatureFor(String(req.query.kind || ""));
  if (!sig) return res.status(400).json({ error: "Unknown upload type." });
  res.set("Cache-Control", "no-store"); res.json(sig);
});
app.get("/admin/new", auth, (req, res) => res.render("editor", { item: null, photos: [], balloonMessages: ["", "", "", "", ""] }));
app.post("/admin/new", auth, async (req, res, next) => {
  try {
    const b = req.body;
    const recipient = clip(b.recipient, 80);
    if (!recipient) return res.status(400).send("Recipient name is required. Go back and try again.");
    const photos = getUploadedAssets(b, "cloudinary_photos").map((asset) => normalizeAsset(asset)).filter(Boolean).slice(0, 25);
    const audioAsset = normalizeAsset(safeJson(b.cloudinary_audio, null));
    const videoAsset = normalizeAsset(safeJson(b.cloudinary_video, null));
    const payload = { slug: makeSlug(recipient), recipient, ...formFields(b), photos, audio: audioAsset?.url || "", video: videoAsset?.url || "" };
    const { error } = await supabase.from("birthdays").insert(payload);
    if (error) throw error;
    res.redirect("/admin");
  } catch (err) { next(err); }
});
app.get("/admin/:id/edit", auth, async (req, res, next) => {
  try {
    const { data: item, error } = await supabase.from("birthdays").select("*").eq("id", req.params.id).maybeSingle();
    if (error) throw error;
    if (!item) return res.status(404).send("Not found");
    res.render("editor", { item, photos: parsePhotos(item), balloonMessages: parseBalloonMessages(item) });
  } catch (err) { next(err); }
});
app.post("/admin/:id/edit", auth, async (req, res, next) => {
  try {
    const { data: item, error: readError } = await supabase.from("birthdays").select("*").eq("id", req.params.id).maybeSingle();
    if (readError) throw readError;
    if (!item) return res.status(404).send("Not found");
    const b = req.body;
    const recipient = clip(b.recipient, 80);
    if (!recipient) return res.status(400).send("Recipient name is required. Go back and try again.");
    let photos = parsePhotos(item);
    const remove = Array.isArray(b.remove_photos) ? b.remove_photos : (b.remove_photos ? [b.remove_photos] : []);
    const removedAssets = photos.filter((p, i) => remove.includes(String(i)));
    photos = photos.map((p, i) => ({ ...p, caption: clip(b[`caption_${i}`], 200) || p.caption })).filter((p, i) => !remove.includes(String(i)));
    const addedPhotos = getUploadedAssets(b, "cloudinary_photos").map((asset) => normalizeAsset(asset)).filter(Boolean);
    photos.push(...addedPhotos);
    photos = photos.slice(0, 25);
    let audio = item.audio || "", video = item.video || "";
    if (b.remove_audio === "yes") audio = "";
    if (b.remove_video === "yes") video = "";
    const newAudio = normalizeAsset(safeJson(b.cloudinary_audio, null));
    const newVideo = normalizeAsset(safeJson(b.cloudinary_video, null));
    if (newAudio) audio = newAudio.url;
    if (newVideo) video = newVideo.url;
    const { error: updateError } = await supabase.from("birthdays").update({ recipient, ...formFields(b), photos, audio, video }).eq("id", req.params.id);
    if (updateError) throw updateError;
    for (const asset of removedAssets) await removeCloudAsset(asset.url, asset.publicId);
    if (b.remove_audio === "yes" || newAudio) await removeCloudAsset(item.audio, null, "video");
    if (b.remove_video === "yes" || newVideo) await removeCloudAsset(item.video, null, "video");
    res.redirect("/admin");
  } catch (err) { next(err); }
});
app.post("/admin/:id/delete", auth, async (req, res, next) => {
  try {
    const { data: item, error: readError } = await supabase.from("birthdays").select("*").eq("id", req.params.id).maybeSingle();
    if (readError) throw readError;
    if (item) {
      const { error } = await supabase.from("birthdays").delete().eq("id", item.id);
      if (error) throw error;
      // Remove media only after the database row is really gone.
      for (const photo of parsePhotos(item)) await removeCloudAsset(photo.url, photo.publicId);
      await removeCloudAsset(item.audio, null, "video");
      await removeCloudAsset(item.video, null, "video");
    }
    res.redirect("/admin");
  } catch (err) { next(err); }
});

app.use("/admin", require("./routes/admin")); // new admin area (dashboard, catalogue, users); every route inside requires admin

/* ---------- public birthday page (/b/:slug keeps working) ---------- */
function isUnlocked(req, slug) { return Array.isArray(req.session?.unlocked) && req.session.unlocked.includes(slug); }
function renderLocked(req, res, item, wrong, status = 200) {
  ensureCsrf(req, res);
  res.set("Cache-Control", "no-store");
  return res.status(status).render("birthday", { item: { slug: item.slug, recipient: item.recipient, intro: item.intro || "" }, photos: [], balloonMessages: ["", "", "", "", ""], locked: true, wrong });
}
app.get("/b/:slug", async (req, res, next) => {
  try {
    const item = await getBirthday(req.params.slug);
    if (!item) return res.status(404).render("notfound");
    if (item.unlock_code && !isUnlocked(req, item.slug)) return renderLocked(req, res, item, false);
    if (item.unlock_code) res.set("Cache-Control", "private, no-store");
    res.render("birthday", { item, photos: parsePhotos(item), balloonMessages: parseBalloonMessages(item), locked: false, wrong: false });
  } catch (err) { next(err); }
});
app.post("/b/:slug/unlock", csrfCheck, async (req, res, next) => {
  try {
    const item = await getBirthday(req.params.slug);
    if (!item) return res.status(404).render("notfound");
    if (!item.unlock_code) return res.redirect(`/b/${encodeURIComponent(item.slug)}`);
    const key = `unlock:${req.ip}:${item.slug}`;
    if (isBlocked(key, 8, 15 * 60 * 1000)) return res.status(429).send("Too many wrong codes. Please wait a few minutes and try again.");
    if (!safeEqual(req.body.code || "", item.unlock_code)) { recordFailure(key); return renderLocked(req, res, item, true, 401); }
    req.session.unlocked = [...(req.session.unlocked || []), item.slug];
    req.session.save(() => res.redirect(`/b/${encodeURIComponent(item.slug)}`));
  } catch (err) { next(err); }
});

app.use((req, res) => res.status(404).render("notfound"));
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).send("Something went wrong while saving or loading this birthday. Check the Vercel function logs and environment variables.");
});

if (require.main === module || !process.env.VERCEL) {
  app.listen(PORT, "127.0.0.1", () => console.log(`Birthday Surprise Studio running at http://localhost:${PORT}`));
}
module.exports = app;
