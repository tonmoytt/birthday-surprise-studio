// Ownership rules for wishes: a wish belongs to a logged-in account OR (guest) to the device that made it.
const { admin, asUser, getDeviceId } = require("./core");
const ownsWish = (req, w) => !!w && ((req.user && w.owner_id === req.user.id) || (!w.owner_id && !!w.device_id && w.device_id === getDeviceId(req)));
async function listMine(req) {
  if (req.user) { // user-scoped client => Postgres RLS enforces ownership as well as the explicit filter
    const { data, error } = await asUser(req.session.sb.access_token).from("surprises").select("*").eq("owner_id", req.user.id).order("created_at", { ascending: false });
    if (error) throw error; return data || [];
  }
  const dev = getDeviceId(req); if (!dev) return [];
  const { data, error } = await admin.from("surprises").select("*").eq("device_id", dev).is("owner_id", null).order("created_at", { ascending: false });
  if (error) throw error; return data || [];
}
async function getBySlug(slug) { const { data, error } = await admin.from("surprises").select("*").eq("slug", slug).maybeSingle(); if (error) throw error; return data; }
module.exports = { ownsWish, listMine, getBySlug };
const { nanoid } = require("nanoid");
const makeSlug = (recipient) => `${String(recipient).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 20) || "wish"}-${nanoid(8)}`;
module.exports.makeSlug = makeSlug;
