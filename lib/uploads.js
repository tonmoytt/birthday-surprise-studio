// Cloudinary helpers shared by the admin editor and the public create flow.
const crypto = require("crypto");
const cloudinary = require("cloudinary").v2;
const { clip } = require("./core");
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });

const UPLOAD_FORMATS = { image: "jpg,jpeg,png,webp,gif,heic,heif", audio: "mp3,m4a,aac,wav,ogg,oga,webm,mp4", video: "mp4,mov,webm,m4v,3gp" };
function cloudinaryPublicId(url) {
  if (!url || !String(url).includes("res.cloudinary.com")) return null;
  try { const p = new URL(url).pathname; const after = p.slice(p.indexOf("/upload/") + 8); return after.replace(/^v\d+\//, "").replace(/\.[a-zA-Z0-9]+$/, ""); } catch { return null; }
}
async function removeCloudAsset(url, publicId, resourceType = "image") {
  const id = publicId || cloudinaryPublicId(url); if (!id) return;
  try { await cloudinary.uploader.destroy(id, { resource_type: resourceType, invalidate: true }); } catch (err) { console.error("Cloudinary delete failed:", err.message); }
}
function isOurCloudUrl(url) {
  const cloud = process.env.CLOUDINARY_CLOUD_NAME; const prefix = cloud ? `https://res.cloudinary.com/${cloud}/` : "https://res.cloudinary.com/";
  return typeof url === "string" && url.startsWith(prefix);
}
function normalizeAsset(asset, caption = "A sweet memory") {
  if (!asset || !isOurCloudUrl(asset.url)) return null;
  return { url: asset.url, publicId: asset.publicId || cloudinaryPublicId(asset.url), caption: clip(asset.caption, 200) || caption };
}
function cloudinarySignature(params) {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return crypto.createHash("sha1").update(toSign + process.env.CLOUDINARY_API_SECRET).digest("hex");
}
function signatureFor(kind) {
  if (!UPLOAD_FORMATS[kind]) return null;
  const timestamp = Math.floor(Date.now() / 1000), folder = "birthday-studio", allowed_formats = UPLOAD_FORMATS[kind];
  return { signature: cloudinarySignature({ allowed_formats, folder, timestamp }), timestamp, folder, allowedFormats: allowed_formats, cloudName: process.env.CLOUDINARY_CLOUD_NAME, apiKey: process.env.CLOUDINARY_API_KEY };
}
module.exports = { UPLOAD_FORMATS, cloudinaryPublicId, removeCloudAsset, isOurCloudUrl, normalizeAsset, cloudinarySignature, signatureFor };
