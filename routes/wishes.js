// Create / preview / share / view / edit / delete a wish (any occasion). One set of routes for every template.
const express = require("express");
const core = require("../lib/core");
const { admin, asUser, clip, safeJson, safeEqual, isBlocked, recordFailure, ensureCsrf, csrfCheck, ensureDeviceId, deviceLabel, siteUrl } = core;
const cat = require("../lib/catalog");
const { ownsWish, getBySlug, makeSlug } = require("../lib/wishes");
const { signatureFor, normalizeAsset, removeCloudAsset } = require("../lib/uploads");
const { ENGINES, SPECIAL, readContent } = require("../experiences/registry");
const { DEMO, DEMO_PHOTOS } = require("../experiences/demo");
const router = express.Router();

router.use(["/create", "/preview", "/edit", "/wishes"], csrfCheck);
const arr = (v) => (Array.isArray(v) ? v : []);
function readMedia(body, engine) {
  const m = engine.media || {};
  return {
    photos: m.photos ? arr(safeJson(body.media_photos, [])).map((a) => normalizeAsset(a)).filter(Boolean).slice(0, 25) : [],
    audio: m.audio ? normalizeAsset(safeJson(body.media_audio, null)) : null,
    video: m.video ? normalizeAsset(safeJson(body.media_video, null)) : null,
  };
}
async function occasionOf(template) {
  if (!template || !template.subcategory_id) return null;
  const { data: sub } = await admin.from("subcategories").select("*").eq("id", template.subcategory_id).maybeSingle();
  if (sub && sub.parent_id) { const { data: p } = await admin.from("subcategories").select("slug").eq("id", sub.parent_id).maybeSingle(); return p && p.slug; }
  return sub && sub.slug;
}
const isUnlocked = (req, slug) => Array.isArray(req.session?.unlocked) && req.session.unlocked.includes("s:" + slug);

// Build everything an experience view needs.
async function experienceData(req, s, { preview = false, locked = false, wrong = false } = {}) {
  const engine = ENGINES[s.engine_key] || ENGINES.birthday;
  let template = null; if (s.template_id) { const { data } = await admin.from("templates").select("*").eq("id", s.template_id).maybeSingle(); template = data; }
  const occasion = s.engine_key === "special" ? await occasionOf(template) : null;
  const media = s.media || {};
  return { engine, s: { slug: s.slug, recipient: s.recipient, sender: s.sender || "" }, c: s.content || {}, photos: arr(media.photos), audio: media.audio?.url || "", video: media.video?.url || "",
    theme: (template && template.theme) || {}, variant: (template && template.theme && template.theme.variant) || "", sections: arr(template && template.sections),
    occasion, special: SPECIAL[occasion] || SPECIAL["other-special-day"], preview, locked, wrong, base: siteUrl(req), unlockAction: `/s/${encodeURIComponent(s.slug)}/unlock` };
}
async function renderExperience(req, res, s, opts = {}) {
  const d = await experienceData(req, s, opts);
  if (opts.locked) { ensureCsrf(req, res); res.set("Cache-Control", "no-store"); } else if (s.unlock_code && !opts.preview) res.set("Cache-Control", "private, no-store");
  res.locals.csrfToken = res.locals.csrfToken || "";
  if (s.engine_key === "birthday") { // the original, rich birthday page is reused as-is
    const c = d.c;
    return res.status(opts.wrong ? 401 : 200).render("birthday", { item: { slug: s.slug, recipient: s.recipient, sender: s.sender || "", birthday: c.birthday || "", intro: c.intro || "", letter: c.letter || "", final_message: c.final_message || "", gift_message: c.gift_message || "", audio: d.audio, video: d.video, unlock_code: "" },
      photos: d.photos, balloonMessages: Array.from({ length: 5 }, (_, i) => (c.balloons && c.balloons[i]) || ""), locked: !!opts.locked, wrong: !!opts.wrong, unlockBase: "/s/", preview: !!opts.preview });
  }
  return res.status(opts.wrong ? 401 : 200).render(`experiences/${s.engine_key}`, d);
}

/* ---------- create ---------- */
async function loadTemplate(slug) { const t = await cat.getTemplate(slug); if (!t) return {}; return { t, c: await cat.getCategoryById(t.category_id) }; }
function formView(req, res, o) { res.render("create/form", { engine: ENGINES[o.t.engine_key], ...o }); }
router.get("/create/:tpl", async (req, res, next) => {
  try {
    const { t, c } = await loadTemplate(req.params.tpl); if (!t || !ENGINES[t.engine_key]) return res.status(404).render("notfound");
    ensureDeviceId(req, res); let saved = false;
    if (req.user) { const { data } = await admin.from("saved_occasions").select("*").eq("owner_id", req.user.id).eq("template_id", t.id).maybeSingle(); saved = !!data; }
    formView(req, res, { t, c, mode: "create", values: { recipient: "", sender: req.user ? req.user.name : "", unlock_code: "", content: {} }, media: { photos: [], audio: null, video: null }, errors: [], saved });
  } catch (e) { next(e); }
});
function collect(req, engine) {
  const { content, errors } = readContent(engine, req.body); const recipient = clip(req.body.recipient, 80);
  if (!recipient) errors.unshift("Please enter the recipient's name.");
  return { recipient, sender: clip(req.body.sender, 80), unlock_code: clip(req.body.unlock_code, 60), content, errors, media: readMedia(req.body, engine) };
}
router.post("/create/:tpl", async (req, res, next) => {
  try {
    const { t, c } = await loadTemplate(req.params.tpl); if (!t || !ENGINES[t.engine_key]) return res.status(404).render("notfound");
    const engine = ENGINES[t.engine_key]; const dev = ensureDeviceId(req, res); const d = collect(req, engine);
    const values = { recipient: d.recipient, sender: d.sender, unlock_code: d.unlock_code, content: d.content };
    if (d.errors.length) return res.status(400).render("create/form", { engine, t, c, mode: "create", values, media: d.media, errors: d.errors, saved: false });
    if (isBlocked(`create:${dev}`, 30, 3600 * 1000)) return res.status(429).send("You have created a lot of wishes in a short time. Please try again later.");
    recordFailure(`create:${dev}`);
    const row = { slug: makeSlug(d.recipient), owner_id: req.user ? req.user.id : null, device_id: dev, device_label: deviceLabel(req.get("user-agent")), template_id: t.id, category_id: t.category_id, subcategory_id: t.subcategory_id,
      engine_key: t.engine_key, recipient: d.recipient, sender: d.sender, unlock_code: d.unlock_code, content: d.content, media: d.media };
    const { error } = await admin.from("surprises").insert(row); if (error) throw error;
    res.redirect(`/s/${row.slug}/share`);
  } catch (e) { next(e); }
});
router.post("/preview/:tpl", async (req, res, next) => {
  try {
    const t = await cat.getTemplate(req.params.tpl); if (!t || !ENGINES[t.engine_key]) return res.status(404).render("notfound");
    const d = collect(req, ENGINES[t.engine_key]);
    await renderExperience(req, res, { slug: "preview", template_id: t.id, engine_key: t.engine_key, recipient: d.recipient || "Someone special", sender: d.sender, content: d.content, media: d.media }, { preview: true });
  } catch (e) { next(e); }
});

/* ---------- public demo of any template (sample content, nothing is saved) ---------- */
router.get("/demo/:tpl", async (req, res, next) => {
  try {
    const t = await cat.getTemplate(req.params.tpl); if (!t || !ENGINES[t.engine_key]) return res.status(404).render("notfound");
    const d = DEMO[t.engine_key];
    await renderExperience(req, res, { slug: "demo", template_id: t.id, engine_key: t.engine_key, recipient: d.recipient, sender: d.sender, content: d.content, media: { photos: DEMO_PHOTOS } }, { preview: true });
  } catch (e) { next(e); }
});

/* ---------- edit / delete (owner only) ---------- */
async function owned(req, res) { const w = await getBySlug(req.params.slug); if (!w || !w.is_active || !ownsWish(req, w)) { res.status(404).render("notfound"); return null; } return w; }
router.get("/edit/:slug", async (req, res, next) => {
  try {
    const w = await owned(req, res); if (!w) return; const { data: t } = await admin.from("templates").select("*").eq("id", w.template_id).maybeSingle(); if (!t) return res.status(404).render("notfound");
    const c = await cat.getCategoryById(t.category_id);
    formView(req, res, { t, c, mode: "edit", slug: w.slug, values: { recipient: w.recipient, sender: w.sender || "", unlock_code: w.unlock_code || "", content: w.content || {} }, media: { photos: arr(w.media?.photos), audio: w.media?.audio || null, video: w.media?.video || null }, errors: [], saved: false });
  } catch (e) { next(e); }
});
router.post("/edit/:slug", async (req, res, next) => {
  try {
    const w = await owned(req, res); if (!w) return; const { data: t } = await admin.from("templates").select("*").eq("id", w.template_id).maybeSingle(); const engine = ENGINES[w.engine_key];
    const c = t && await cat.getCategoryById(t.category_id); const d = collect(req, engine);
    if (d.errors.length) return res.status(400).render("create/form", { engine, t, c, mode: "edit", slug: w.slug, values: { recipient: d.recipient, sender: d.sender, unlock_code: d.unlock_code, content: d.content }, media: d.media, errors: d.errors, saved: false });
    const patch = { recipient: d.recipient, sender: d.sender, unlock_code: d.unlock_code, content: d.content, media: d.media, updated_at: new Date().toISOString() };
    const db = req.user ? asUser(req.session.sb.access_token) : admin; // user-scoped client => RLS enforces ownership too
    let q = db.from("surprises").update(patch).eq("id", w.id); q = req.user ? q.eq("owner_id", req.user.id) : q.eq("device_id", w.device_id); const { error } = await q; if (error) throw error;
    const keep = new Set([...d.media.photos.map((p) => p.url), d.media.audio?.url, d.media.video?.url]);
    for (const p of arr(w.media?.photos)) if (!keep.has(p.url)) await removeCloudAsset(p.url, p.publicId);
    if (w.media?.audio && !keep.has(w.media.audio.url)) await removeCloudAsset(w.media.audio.url, w.media.audio.publicId, "video");
    if (w.media?.video && !keep.has(w.media.video.url)) await removeCloudAsset(w.media.video.url, w.media.video.publicId, "video");
    res.redirect(`/s/${w.slug}/share?updated=1`);
  } catch (e) { next(e); }
});
router.post("/wishes/:slug/delete", async (req, res, next) => {
  try {
    const w = await owned(req, res); if (!w) return;
    const db = req.user ? asUser(req.session.sb.access_token) : admin;
    let q = db.from("surprises").delete().eq("id", w.id); q = req.user ? q.eq("owner_id", req.user.id) : q.eq("device_id", w.device_id); const { error } = await q; if (error) throw error;
    for (const p of arr(w.media?.photos)) await removeCloudAsset(p.url, p.publicId);
    if (w.media?.audio) await removeCloudAsset(w.media.audio.url, w.media.audio.publicId, "video");
    if (w.media?.video) await removeCloudAsset(w.media.video.url, w.media.video.publicId, "video");
    res.redirect("/my-experiences?deleted=1");
  } catch (e) { next(e); }
});

/* ---------- upload signature (guests need a device cookie or login; rate limited) ---------- */
router.get("/upload-signature", (req, res) => {
  const dev = core.getDeviceId(req); if (!req.user && !dev) return res.status(401).json({ error: "Open a create page first." });
  const key = `sig:${req.user ? req.user.id : dev}`; if (isBlocked(key, 150, 3600 * 1000)) return res.status(429).json({ error: "Too many uploads. Please try again later." }); recordFailure(key);
  if (!process.env.CLOUDINARY_API_SECRET) return res.status(503).json({ error: "Uploads are not configured yet." });
  const sig = signatureFor(String(req.query.kind || "")); if (!sig) return res.status(400).json({ error: "Unknown upload type." });
  res.set("Cache-Control", "no-store").json(sig);
});

/* ---------- share + public view ---------- */
router.get("/s/:slug/share", core.csrfCheck, async (req, res, next) => {
  try {
    const w = await owned(req, res); if (!w) return; const url = `${siteUrl(req)}/s/${w.slug}`;
    res.render("create/share", { w, url, engine: ENGINES[w.engine_key], updated: !!req.query.updated, wa: `https://wa.me/?text=${encodeURIComponent(`I made a surprise for you 🎁 ${url}`)}` });
  } catch (e) { next(e); }
});
router.get("/s/:slug", async (req, res, next) => {
  try {
    const w = await getBySlug(req.params.slug); if (!w || !w.is_active) return res.status(404).render("notfound");
    const isAdm = !!(req.session && req.session.admin) || !!(req.user && req.user.role === "admin"); // admins can open any wish (support / moderation)
    const locked = !!w.unlock_code && !isUnlocked(req, w.slug) && !ownsWish(req, w) && !isAdm;
    await renderExperience(req, res, w, { locked });
  } catch (e) { next(e); }
});
router.post("/s/:slug/unlock", csrfCheck, async (req, res, next) => {
  try {
    const w = await getBySlug(req.params.slug); if (!w || !w.is_active) return res.status(404).render("notfound");
    if (!w.unlock_code) return res.redirect(`/s/${encodeURIComponent(w.slug)}`);
    const key = `unlock:${req.ip}:s:${w.slug}`; if (isBlocked(key, 8, 15 * 60 * 1000)) return res.status(429).send("Too many wrong codes. Please wait a few minutes and try again.");
    if (!safeEqual(req.body.code || "", w.unlock_code)) { recordFailure(key); return renderExperience(req, res, w, { locked: true, wrong: true }); }
    req.session.unlocked = [...(req.session.unlocked || []), "s:" + w.slug];
    req.session.save(() => res.redirect(`/s/${encodeURIComponent(w.slug)}`));
  } catch (e) { next(e); }
});
module.exports = router;
