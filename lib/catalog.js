// Database-driven catalogue helpers (categories -> subcategories -> templates). Public, active rows only.
const { admin } = require("./core");
const must = ({ data, error }) => { if (error) throw error; return data; };
const getCategories = async () => must(await admin.from("categories").select("*").eq("is_active", true).order("sort_order", { ascending: true })) || [];
const getCategory = async (slug) => must(await admin.from("categories").select("*").eq("slug", slug).eq("is_active", true).maybeSingle());
const getSubcategory = async (categoryId, slug) => must(await admin.from("subcategories").select("*").eq("category_id", categoryId).eq("slug", slug).eq("is_active", true).maybeSingle());
async function getSubcategories(categoryId, parentId = null) {
  let q = admin.from("subcategories").select("*").eq("category_id", categoryId).eq("is_active", true);
  q = parentId ? q.eq("parent_id", parentId) : q.is("parent_id", null);
  return must(await q.order("sort_order", { ascending: true })) || [];
}
async function getTemplatesFor(subcategoryId) { return must(await admin.from("templates").select("*").eq("subcategory_id", subcategoryId).eq("is_active", true).order("sort_order", { ascending: true })) || []; }
async function getTemplatesForCategory(categoryId) { return must(await admin.from("templates").select("*").eq("category_id", categoryId).eq("is_active", true).order("sort_order", { ascending: true })) || []; }
const getRecentTemplates = async (n = 6) => must(await admin.from("templates").select("*").eq("is_active", true).order("id", { ascending: false }).limit(n)) || [];
const getTemplate = async (slug) => must(await admin.from("templates").select("*").eq("slug", slug).eq("is_active", true).maybeSingle());
const getCategoryById = async (id) => must(await admin.from("categories").select("*").eq("id", id).maybeSingle());
module.exports = { getCategories, getCategory, getSubcategory, getSubcategories, getTemplatesFor, getTemplatesForCategory, getRecentTemplates, getTemplate, getCategoryById };
