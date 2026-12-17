// Personal area: dashboard, profile, my wishes (guest = this device only), notifications, settings.
const express = require("express");
const { admin, asUser, clip, requireUser, csrfCheck, siteUrl } = require("../lib/core");
const { listMine } = require("../lib/wishes");
const { ENGINES } = require("../experiences/registry");
const router = express.Router();
const mine = (req) => asUser(req.session.sb.access_token);

const GROUPS = [["birthday", "My Birthday Surprises", "আমার জন্মদিনের সারপ্রাইজ"], ["anniversary", "My Anniversary Experiences", "আমার বিবাহবার্ষিকীর অভিজ্ঞতা"]];
function groupWishes(rows) {
  const used = new Set(); const groups = [];
  for (const [key, en, bn] of GROUPS) { const items = rows.filter((r) => r.engine_key === key); items.forEach((r) => used.add(r.id)); if (items.length) groups.push({ en, bn, items }); }
  const rest = rows.filter((r) => !used.has(r.id)); if (rest.length) groups.push({ en: "My Other Wishes", bn: "আমার অন্যান্য শুভেচ্ছা", items: rest });
  return groups;
}
const view = (rows, req) => rows.map((w) => ({ ...w, url: `${siteUrl(req)}/s/${w.slug}`, label: (ENGINES[w.engine_key] || {}).label || w.engine_key }));

router.use(["/profile", "/settings", "/my-notifications", "/saved", "/dashboard"], csrfCheck);
router.get("/dashboard", requireUser, async (req, res, next) => {
  try {
    const wishes = await listMine(req); const db = mine(req);
    const { data: reminders } = await db.from("reminders").select("*").eq("owner_id", req.user.id).eq("status", "active").order("next_fire_at", { ascending: true }).limit(5);
    const { data: notes } = await db.from("notifications").select("*").eq("owner_id", req.user.id).is("read_at", null);
    const { data: saved } = await db.from("saved_occasions").select("*").eq("owner_id", req.user.id);
    let savedTemplates = []; if (saved && saved.length) { const { data: t } = await admin.from("templates").select("*").in("id", saved.map((s) => s.template_id)); savedTemplates = t || []; }
    res.render("dashboard/index", { wishes: view(wishes.slice(0, 4), req), total: wishes.length, reminders: reminders || [], unread: (notes || []).length, saved: savedTemplates });
  } catch (e) { next(e); }
});
router.get("/my-experiences", async (req, res, next) => {
  try { const rows = view(await listMine(req), req); res.render("dashboard/wishes", { groups: groupWishes(rows), guest: !req.user, total: rows.length, flash: req.query.deleted ? "Wish deleted." : "" }); } catch (e) { next(e); }
});
router.get("/profile", requireUser, async (req, res) => res.render("dashboard/profile", { saved: false, error: "" }));
router.post("/profile", requireUser, async (req, res, next) => {
  try {
    const name = clip(req.body.display_name, 80); if (!name) return res.status(400).render("dashboard/profile", { saved: false, error: "Please enter a name." });
    const { error } = await mine(req).from("profiles").update({ display_name: name }).eq("id", req.user.id); if (error) throw error;
    req.session.user = null; res.locals.user = { ...req.user, name }; res.render("dashboard/profile", { saved: true, error: "" });
  } catch (e) { next(e); }
});
router.get("/settings", requireUser, (req, res) => res.render("dashboard/settings", { msg: "", error: "" }));
router.post("/settings/password", requireUser, async (req, res, next) => {
  try {
    const pw = String(req.body.password || ""); if (pw.length < 8 || pw !== req.body.confirm) return res.status(400).render("dashboard/settings", { msg: "", error: "Passwords must match and be at least 8 characters." });
    const { error } = await admin.auth.admin.updateUserById(req.user.id, { password: pw }); if (error) throw error;
    res.render("dashboard/settings", { msg: "Password updated.", error: "" });
  } catch (e) { next(e); }
});
router.get("/my-notifications", requireUser, async (req, res, next) => {
  try {
    const db = mine(req); const { data } = await db.from("notifications").select("*").eq("owner_id", req.user.id).order("created_at", { ascending: false }).limit(50);
    await db.from("notifications").update({ read_at: new Date().toISOString() }).eq("owner_id", req.user.id).is("read_at", null);
    res.render("dashboard/notifications", { notes: data || [] });
  } catch (e) { next(e); }
});
router.post("/saved/:slug", requireUser, async (req, res, next) => {
  try {
    const { data: t } = await admin.from("templates").select("id,slug").eq("slug", req.params.slug).eq("is_active", true).maybeSingle(); if (!t) return res.status(404).render("notfound");
    const db = mine(req); const { data: ex } = await db.from("saved_occasions").select("*").eq("owner_id", req.user.id).eq("template_id", t.id).maybeSingle();
    if (ex) await db.from("saved_occasions").delete().eq("owner_id", req.user.id).eq("template_id", t.id); else await db.from("saved_occasions").insert({ owner_id: req.user.id, template_id: t.id });
    res.redirect(`/create/${t.slug}?saved=${ex ? 0 : 1}`);
  } catch (e) { next(e); }
});
module.exports = router;
