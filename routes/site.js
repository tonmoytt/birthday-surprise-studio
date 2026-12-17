// Public website: home, browsing (category -> subcategory -> style -> templates), static pages.
const express = require("express");
const cat = require("../lib/catalog");
const router = express.Router();

const catItem = (c) => ({ href: `/c/${c.slug}`, icon: c.icon, en: c.name_en, bn: c.name_bn, desc: c.description_en, descBn: c.description_bn, accent: (c.theme && c.theme.accent) || "#ef8eae" });
const subItem = (c, s, trail = "") => ({ href: `/c/${c.slug}/${trail}${s.slug}`, icon: c.icon, en: s.name_en, bn: s.name_bn, accent: (c.theme && c.theme.accent) || "#ef8eae" });
const tplItem = (c, t) => ({ href: `/create/${t.slug}`, icon: c.icon, en: t.name_en, bn: t.name_bn, desc: "Use this template", accent: (c.theme && c.theme.accent) || "#ef8eae", cta: "Create" });

router.get("/", async (req, res, next) => {
  try {
    let cats; try { cats = await cat.getCategories(); } catch (e) { console.error("Catalogue not available (run the SQL migrations?):", e.message); return res.render("site/home", { categories: [], recent: [], setupNeeded: true }); }
    const byId = Object.fromEntries(cats.map((c) => [c.id, c]));
    const recent = (await cat.getRecentTemplates(6)).filter((t) => byId[t.category_id]).map((t) => tplItem(byId[t.category_id], t));
    res.render("site/home", { categories: cats.map(catItem), recent, setupNeeded: false });
  } catch (e) { next(e); }
});
router.get("/explore", async (req, res, next) => {
  try { res.render("site/browse", { title: "All occasions", bn: "সব উপলক্ষ", crumbs: [], items: (await cat.getCategories()).map(catItem), lead: "Pick an occasion to start your surprise.", leadBn: "একটি উপলক্ষ বেছে নিন।" }); } catch (e) { next(e); }
});
router.get("/c/:cat", async (req, res, next) => {
  try {
    const c = await cat.getCategory(req.params.cat); if (!c) return res.status(404).render("notfound");
    const subs = await cat.getSubcategories(c.id);
    res.render("site/browse", { title: c.name_en, bn: c.name_bn, icon: c.icon, accent: (c.theme && c.theme.accent) || "#ef8eae", crumbs: [{ href: "/explore", t: "All occasions" }], items: subs.map((s) => subItem(c, s)), lead: c.description_en, leadBn: c.description_bn, heading: "Choose a style", headingBn: "একটি ধরন বেছে নিন" });
  } catch (e) { next(e); }
});
async function level(req, res, next, styleSlug) {
  try {
    const c = await cat.getCategory(req.params.cat); if (!c) return res.status(404).render("notfound");
    const sub = await cat.getSubcategory(c.id, req.params.sub); if (!sub) return res.status(404).render("notfound");
    const children = await cat.getSubcategories(c.id, sub.id);
    const accent = (c.theme && c.theme.accent) || "#ef8eae"; const base = { icon: c.icon, accent, bn: sub.name_bn, title: sub.name_en };
    if (styleSlug) {
      const style = children.find((x) => x.slug === styleSlug); if (!style) return res.status(404).render("notfound");
      const tpls = await cat.getTemplatesFor(style.id);
      return res.render("site/browse", { ...base, title: style.name_en, bn: style.name_bn, crumbs: [{ href: "/explore", t: "All occasions" }, { href: `/c/${c.slug}`, t: c.name_en }, { href: `/c/${c.slug}/${sub.slug}`, t: sub.name_en }], items: tpls.map((t) => tplItem(c, t)), heading: "Choose a design", headingBn: "একটি ডিজাইন বেছে নিন", empty: "No designs here yet. Please check back soon." });
    }
    const crumbs = [{ href: "/explore", t: "All occasions" }, { href: `/c/${c.slug}`, t: c.name_en }];
    if (children.length) return res.render("site/browse", { ...base, crumbs, items: children.map((s) => subItem(c, s, `${sub.slug}/`)), heading: "What kind of wish?", headingBn: "কেমন শুভেচ্ছা?" });
    const tpls = await cat.getTemplatesFor(sub.id);
    res.render("site/browse", { ...base, crumbs, items: tpls.map((t) => tplItem(c, t)), heading: "Choose a design", headingBn: "একটি ডিজাইন বেছে নিন", empty: "No designs here yet. Please check back soon." });
  } catch (e) { next(e); }
}
router.get("/c/:cat/:sub", (req, res, next) => level(req, res, next, null));
router.get("/c/:cat/:sub/:style", (req, res, next) => level(req, res, next, req.params.style));
router.get("/privacy", (req, res) => res.render("site/privacy"));
module.exports = router;
