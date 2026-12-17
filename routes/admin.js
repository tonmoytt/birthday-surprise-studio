// Admin area: dashboard (all wishes incl. device + unlock code), catalogue management, users/roles. Guarded by requireAdmin on every route.
const express = require("express");
const { admin, clip, requireAdmin, siteUrl } = require("../lib/core");
const { ENGINES } = require("../experiences/registry");
const { removeCloudAsset } = require("../lib/uploads");
const router = express.Router();
router.use(requireAdmin);
const must = ({ data, error }) => { if (error) throw error; return data; };
const run = async (q) => must(await q);
const slugRe = /^[a-z0-9][a-z0-9-]{1,59}$/;
const flashOf = (q) => ({ ok: q.ok ? String(q.ok).slice(0, 200) : "", err: q.err ? String(q.err).slice(0, 300) : "" });
const back = (res, base, kind, msg) => res.redirect(`${base}?${kind}=${encodeURIComponent(msg)}`);

/* ---------------- dashboard ---------------- */
router.get("/", async (req, res, next) => {
  try {
    let setup = false; const safe = async (q) => { try { return must(await q); } catch (e) { setup = true; return []; } }; // new tables missing => still show the classic list
    const [surprises, legacy, cats, templates, profiles] = await Promise.all([
      safe(admin.from("surprises").select("id,slug,recipient,engine_key,category_id,owner_id,device_label,unlock_code,created_at").order("created_at", { ascending: false }).limit(2000)),
      run(admin.from("birthdays").select("*").order("id", { ascending: false })), safe(admin.from("categories").select("id,name_en,icon").order("sort_order", { ascending: true })),
      safe(admin.from("templates").select("id,is_active")), safe(admin.from("profiles").select("id,email,display_name,role,created_at").order("created_at", { ascending: false }))]);
    const catName = Object.fromEntries((cats || []).map((c) => [c.id, c])); const who = Object.fromEntries((profiles || []).map((p) => [p.id, p.email || p.display_name]));
    const base = siteUrl(req);
    const wishes = [
      ...(surprises || []).map((s) => ({ kind: "new", id: s.id, slug: s.slug, recipient: s.recipient, occasion: (catName[s.category_id] || {}).name_en || (ENGINES[s.engine_key] || {}).label || s.engine_key, icon: (catName[s.category_id] || {}).icon || "🎁",
        creator: s.owner_id ? `Account: ${who[s.owner_id] || "user"}` : `Guest device: ${s.device_label || "unknown"}`, code: s.unlock_code || "", created: s.created_at, url: `${base}/s/${s.slug}` })),
      ...(legacy || []).map((b) => ({ kind: "legacy", id: b.id, slug: b.slug, recipient: b.recipient, occasion: "Birthday (classic)", icon: "🎂", creator: "Admin studio (classic)", code: b.unlock_code || "", created: b.created_at, url: `${base}/b/${b.slug}` }))
    ].sort((a, b) => new Date(b.created) - new Date(a.created));
    const perCat = {}; wishes.forEach((w) => { perCat[w.occasion] = (perCat[w.occasion] || 0) + 1; });
    const activity = [...wishes.slice(0, 8).map((w) => ({ at: w.created, text: `New ${w.occasion} wish for ${w.recipient}`, by: w.creator })), ...(profiles || []).slice(0, 5).map((p) => ({ at: p.created_at, text: "New account", by: p.email || p.display_name }))].sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 10);
    res.render("admin/home", { wishes, total: wishes.length, perCat: Object.entries(perCat).sort((a, b) => b[1] - a[1]), tplTotal: (templates || []).length, tplActive: (templates || []).filter((t) => t.is_active).length, users: (profiles || []).length, activity, flash: flashOf(req.query), section: "home", setup });
  } catch (e) { next(e); }
});
router.post("/wishes/:id/delete", async (req, res, next) => {
  try {
    if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).render("notfound");
    const row = must(await admin.from("surprises").select("*").eq("id", req.params.id).maybeSingle());
    if (row) {
      const { error } = await admin.from("surprises").delete().eq("id", row.id); if (error) throw error;
      const m = row.media || {}; for (const p of m.photos || []) await removeCloudAsset(p.url, p.publicId); if (m.audio) await removeCloudAsset(m.audio.url, m.audio.publicId, "video"); if (m.video) await removeCloudAsset(m.video.url, m.video.publicId, "video");
    }
    back(res, "/admin", "ok", "Wish deleted.");
  } catch (e) { next(e); }
});

/* ---------------- catalogue (categories / subcategories / templates) ---------------- */
const T = (key, label, o = {}) => ({ key, label, type: "text", ...o });
const ENT = {
  categories: { title: "Categories", bn: "ক্যাটাগরি", table: "categories", scope: null, refs: [["surprises", "category_id"]], fields: [T("slug", "Slug (url)", { req: 1 }), T("name_en", "English name", { req: 1 }), T("name_bn", "Bangla name", { req: 1 }), T("description_en", "Description (EN)"), T("description_bn", "Description (বাংলা)"), T("icon", "Icon (emoji)"), T("image_url", "Image URL"), T("theme", "Theme JSON", { type: "json", def: "{}" }), T("is_active", "Active", { type: "bool" })] },
  subcategories: { title: "Subcategories", bn: "সাবক্যাটাগরি", table: "subcategories", scope: "category_id", refs: [["surprises", "subcategory_id"]], fields: [T("category_id", "Category", { type: "select", from: "categories", req: 1 }), T("parent_id", "Parent (optional)", { type: "select", from: "subcategories", optional: 1 }), T("slug", "Slug", { req: 1 }), T("name_en", "English name", { req: 1 }), T("name_bn", "Bangla name", { req: 1 }), T("description_en", "Description (EN)"), T("description_bn", "Description (বাংলা)"), T("is_active", "Active", { type: "bool" })] },
  templates: { title: "Templates", bn: "টেমপ্লেট", table: "templates", scope: "category_id", refs: [["surprises", "template_id"]], fields: [T("slug", "Slug", { req: 1 }), T("name_en", "English name", { req: 1 }), T("name_bn", "Bangla name"), T("category_id", "Category", { type: "select", from: "categories", req: 1 }), T("subcategory_id", "Subcategory", { type: "select", from: "subcategories", optional: 1 }), T("engine_key", "Experience engine", { type: "select", from: "engines", req: 1 }), T("theme", "Theme JSON (variant, colours…)", { type: "json", def: "{}" }), T("sections", "Sections JSON (order)", { type: "json", def: "[]" }), T("animation", "Animation JSON", { type: "json", def: "{}" }), T("preview_image", "Preview image URL"), T("is_active", "Active", { type: "bool" })] },
};
async function options(from) {
  if (from === "engines") return Object.values(ENGINES).map((e) => ({ v: e.key, l: `${e.key} — ${e.label}` }));
  if (from === "categories") return (must(await admin.from("categories").select("id,name_en").order("sort_order", { ascending: true })) || []).map((c) => ({ v: c.id, l: c.name_en }));
  return (must(await admin.from("subcategories").select("id,name_en,category_id").order("category_id", { ascending: true })) || []).map((c) => ({ v: c.id, l: `${c.name_en} (#${c.id})` }));
}
function readFields(cfg, b) {
  const row = {}; const errors = [];
  for (const f of cfg.fields) {
    const raw = b[f.key];
    if (f.type === "bool") row[f.key] = raw === "on";
    else if (f.type === "json") { try { const v = JSON.parse(raw || f.def); if (typeof v !== "object" || v === null) throw 0; row[f.key] = v; } catch { errors.push(`${f.label} must be valid JSON.`); } }
    else if (f.type === "select") { const v = clip(raw, 40); if (!v) { if (f.req) errors.push(`${f.label} is required.`); else row[f.key] = null; } else if (f.from === "engines") { if (!ENGINES[v]) errors.push("Unknown experience engine."); else row[f.key] = v; } else if (/^\d{1,18}$/.test(v)) row[f.key] = Number(v); else errors.push(`${f.label} is invalid.`); }
    else { const v = clip(raw, f.key.startsWith("description") || f.key === "image_url" || f.key === "preview_image" ? 500 : 120); if (f.req && !v) errors.push(`${f.label} is required.`); row[f.key] = v || null; if (f.key === "slug" && v && !slugRe.test(v)) errors.push("Slug may use a–z, 0–9 and hyphens only."); if (f.req && f.key !== "slug" && v) row[f.key] = v; }
  }
  return { row, errors };
}
router.get("/:entity(categories|subcategories|templates)", async (req, res, next) => {
  try {
    const cfg = ENT[req.params.entity]; const rows = must(await admin.from(cfg.table).select("*").order(cfg.scope ? cfg.scope : "sort_order", { ascending: true }).order("sort_order", { ascending: true })) || [];
    const opts = {}; for (const f of cfg.fields) if (f.type === "select") opts[f.from] = await options(f.from);
    const filter = req.query.cat && /^\d+$/.test(req.query.cat) ? Number(req.query.cat) : null;
    res.render("admin/catalogue", { entity: req.params.entity, cfg, rows: filter && cfg.scope ? rows.filter((r) => r.category_id === filter) : rows, opts, cats: opts.categories || await options("categories"), filter, flash: flashOf(req.query), section: req.params.entity });
  } catch (e) { next(e); }
});
router.post("/:entity(categories|subcategories|templates)", async (req, res, next) => {
  try {
    const cfg = ENT[req.params.entity]; const base = `/admin/${req.params.entity}`; const { row, errors } = readFields(cfg, req.body);
    if (errors.length) return back(res, base, "err", errors.join(" "));
    const last = must(await admin.from(cfg.table).select("sort_order").order("sort_order", { ascending: false }).limit(1)); row.sort_order = ((last && last[0] && last[0].sort_order) || 0) + 1;
    const { error } = await admin.from(cfg.table).insert(row); if (error) return back(res, base, "err", /duplicate|23505/i.test(error.message + error.code) ? "That slug is already used." : error.message);
    back(res, base, "ok", "Created.");
  } catch (e) { next(e); }
});
router.post("/:entity(categories|subcategories|templates)/:id", async (req, res, next) => {
  try {
    const cfg = ENT[req.params.entity]; const base = `/admin/${req.params.entity}`; if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).render("notfound");
    const { row, errors } = readFields(cfg, req.body); if (errors.length) return back(res, base, "err", errors.join(" "));
    const { error } = await admin.from(cfg.table).update(row).eq("id", req.params.id); if (error) return back(res, base, "err", /duplicate|23505/i.test(error.message + error.code) ? "That slug is already used." : error.message);
    back(res, base, "ok", "Saved.");
  } catch (e) { next(e); }
});
router.post("/:entity(categories|subcategories|templates)/:id/toggle", async (req, res, next) => {
  try { const cfg = ENT[req.params.entity]; if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).render("notfound"); const r = must(await admin.from(cfg.table).select("id,is_active").eq("id", req.params.id).maybeSingle()); if (!r) return res.status(404).render("notfound");
    await admin.from(cfg.table).update({ is_active: !r.is_active }).eq("id", r.id); back(res, `/admin/${req.params.entity}`, "ok", r.is_active ? "Disabled (hidden from the public site)." : "Enabled."); } catch (e) { next(e); }
});
router.post("/:entity(categories|subcategories|templates)/:id/move", async (req, res, next) => {
  try {
    const cfg = ENT[req.params.entity]; if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).render("notfound"); const dir = req.body.dir === "up" ? -1 : 1;
    const me = must(await admin.from(cfg.table).select("*").eq("id", req.params.id).maybeSingle()); if (!me) return res.status(404).render("notfound");
    let q = admin.from(cfg.table).select("id,sort_order"); if (cfg.scope) q = q.eq(cfg.scope, me[cfg.scope]); const all = (must(await q.order("sort_order", { ascending: true })) || []).sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
    const i = all.findIndex((r) => r.id === me.id), j = i + dir; if (j >= 0 && j < all.length) { [all[i], all[j]] = [all[j], all[i]]; for (let k = 0; k < all.length; k++) if (all[k].sort_order !== k + 1) await admin.from(cfg.table).update({ sort_order: k + 1 }).eq("id", all[k].id); }
    res.redirect(`/admin/${req.params.entity}${req.body.cat ? "?cat=" + encodeURIComponent(req.body.cat) : ""}`);
  } catch (e) { next(e); }
});
router.post("/:entity(categories|subcategories|templates)/:id/delete", async (req, res, next) => {
  try {
    const cfg = ENT[req.params.entity]; const base = `/admin/${req.params.entity}`; if (!/^\d{1,18}$/.test(req.params.id)) return res.status(404).render("notfound");
    for (const [tbl, col] of cfg.refs) { const used = must(await admin.from(tbl).select("id").eq(col, req.params.id).limit(1)); if (used && used.length) return back(res, base, "err", "Wishes already use this item, so it can't be deleted. Disable it instead (it will be hidden from the public site)."); }
    const { error } = await admin.from(cfg.table).delete().eq("id", req.params.id); if (error) throw error; back(res, base, "ok", "Deleted.");
  } catch (e) { next(e); }
});

/* ---------------- users & roles ---------------- */
router.get("/users", async (req, res, next) => {
  try {
    const profiles = must(await admin.from("profiles").select("*").order("created_at", { ascending: false })) || []; const surprises = must(await admin.from("surprises").select("id,owner_id").limit(5000)) || [];
    const counts = {}; surprises.forEach((s) => { if (s.owner_id) counts[s.owner_id] = (counts[s.owner_id] || 0) + 1; });
    res.render("admin/users", { profiles: profiles.map((p) => ({ ...p, wishes: counts[p.id] || 0 })), me: req.user ? req.user.id : null, flash: flashOf(req.query), section: "users" });
  } catch (e) { next(e); }
});
router.post("/users/:id/role", async (req, res, next) => {
  try {
    const id = req.params.id; const role = req.body.role === "admin" ? "admin" : "user"; if (!/^[0-9a-f-]{36}$/i.test(id)) return res.status(404).render("notfound");
    if (req.user && req.user.id === id) return back(res, "/admin/users", "err", "You can't change your own role.");
    const { error } = await admin.from("profiles").update({ role }).eq("id", id); if (error) throw error; back(res, "/admin/users", "ok", role === "admin" ? "Now an admin." : "Now a normal user.");
  } catch (e) { next(e); }
});
module.exports = router;
