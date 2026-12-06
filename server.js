require("dotenv").config();

const fs = require("fs");
const express = require("express");
const session = require("express-session");
const PgSession = require("connect-pg-simple")(session);
const { Pool } = require("pg");
const { createClient } = require("@supabase/supabase-js");
const cloudinary = require("cloudinary").v2;
const crypto = require("crypto");
const path = require("path");
const { nanoid } = require("nanoid");

const app = express();
const PORT = process.env.PORT || 3000;

const required = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SESSION_SECRET",
  "SESSION_DATABASE_URL",
  "CLOUDINARY_CLOUD_NAME",
  "CLOUDINARY_API_KEY",
  "CLOUDINARY_API_SECRET"
];

const missing = required.filter((key) => !process.env[key]);

if (missing.length) {
  console.warn("Missing environment variables:", missing.join(", "));
}

const supabase = createClient(
  process.env.SUPABASE_URL || "https://example.supabase.co",
  process.env.SUPABASE_SECRET_KEY || "missing-secret",
  {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false
    }
  }
);

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

const pgPool = process.env.SESSION_DATABASE_URL
  ? new Pool({
      connectionString: process.env.SESSION_DATABASE_URL
        .replace(/[?&]sslmode=[^&]*/i, '')
        .replace(/[?&]$/, ''),
      ssl: {
        ca: fs.readFileSync(
          path.join(__dirname, "certs", "supabase-prod-ca-2021.crt"),
          "utf8"
        ),
        rejectUnauthorized: true
      },
      max: 2,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000
    })
  : null;

if (pgPool) {
  pgPool.on("error", (err) => {
    console.error("PostgreSQL session pool idle connection error:", err.code || err.name, err.message);
  });
}

app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use(session({
  name: "birthday.sid",
  store: pgPool ? new PgSession({ pool: pgPool, tableName: "user_sessions", createTableIfMissing: true, pruneSessionInterval: 15 * 60 }) : undefined,
  secret: process.env.SESSION_SECRET || "local-development-only-change-this-secret",
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 7 * 24 * 60 * 60 * 1000 }
}));

function auth(req, res, next) {
  if (req.session && req.session.admin) return next();
  return res.redirect("/admin/login");
}
function safeJson(value, fallback) {
  try { return typeof value === "string" ? JSON.parse(value) : (value ?? fallback); }
  catch { return fallback; }
}
function parsePhotos(row) { return safeJson(row?.photos, []); }
function parseBalloonMessages(row) {
  const values = safeJson(row?.balloon_messages, []);
  return Array.from({ length: 5 }, (_, i) => String(values[i] || ""));
}
function cloudinaryPublicId(url) {
  if (!url || !String(url).includes("res.cloudinary.com")) return null;
  try {
    const pathname = new URL(url).pathname;
    const marker = "/upload/";
    const after = pathname.slice(pathname.indexOf(marker) + marker.length);
    return after.replace(/^v\d+\//, "").replace(/\.[a-zA-Z0-9]+$/, "");
  } catch { return null; }
}
async function removeCloudAsset(url, publicId, resourceType = "image") {
  const id = publicId || cloudinaryPublicId(url);
  if (!id) return;
  try { await cloudinary.uploader.destroy(id, { resource_type: resourceType, invalidate: true }); }
  catch (err) { console.error("Cloudinary delete failed:", err.message); }
}
async function getBirthday(slug) {
  const { data, error } = await supabase.from("birthdays").select("*").eq("slug", slug).maybeSingle();
  if (error) throw error;
  return data;
}
function getUploadedAssets(body, field) { return safeJson(body[field], []); }
function normalizeAsset(asset, caption = "A sweet memory") {
  if (!asset || typeof asset.url !== "string" || !asset.url.startsWith("https://res.cloudinary.com/")) return null;
  return { url: asset.url, publicId: asset.publicId || cloudinaryPublicId(asset.url), caption: asset.caption || caption };
}
function makeSlug(recipient) {
  return `${recipient.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 24) || "surprise"}-${nanoid(6)}`;
}
function cloudinarySignature(params) {
  const toSign = Object.keys(params).sort().map((key) => `${key}=${params[key]}`).join("&");
  return crypto.createHash("sha1").update(toSign + process.env.CLOUDINARY_API_SECRET).digest("hex");
}

app.get("/", (req, res) => res.render("home"));
app.get("/health", (req, res) => res.json({ ok: true, service: "birthday-surprise-studio" }));
app.get("/admin", auth, async (req, res, next) => {
  try {
    const { data: rows, error } = await supabase.from("birthdays").select("*").order("id", { ascending: false });
    if (error) throw error;
    res.render("dashboard", { rows: rows || [] });
  } catch (err) { next(err); }
});
app.get("/admin/login", (req, res) => res.render("login", { error: "" }));
app.post("/admin/login", (req, res) => {
  const userOk = req.body.username === (process.env.ADMIN_USER || "admin");
  const passOk = req.body.password === (process.env.ADMIN_PASSWORD || "ChangeThisPassword123!");
  if (userOk && passOk) {
    return req.session.regenerate((err) => {
      if (err) return res.status(500).send("Could not start admin session. Check the session database connection.");
      req.session.admin = true;
      req.session.save((saveErr) => saveErr ? res.status(500).send("Could not save admin session.") : res.redirect("/admin"));
    });
  }
  res.status(401).render("login", { error: "Username or password is incorrect." });
});
app.post("/admin/logout", auth, (req, res) => req.session.destroy(() => res.redirect("/admin/login")));
app.get("/admin/cloudinary-signature", auth, (req, res) => {
  if (!process.env.CLOUDINARY_API_SECRET) return res.status(503).json({ error: "Cloudinary is not configured yet." });
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = "birthday-studio";
  const params = { folder, timestamp };
  res.json({ signature: cloudinarySignature(params), timestamp, folder, cloudName: process.env.CLOUDINARY_CLOUD_NAME, apiKey: process.env.CLOUDINARY_API_KEY });
});
app.get("/admin/new", auth, (req, res) => res.render("editor", { item: null, photos: [], balloonMessages: ["", "", "", "", ""] }));
app.post("/admin/new", auth, async (req, res, next) => {
  try {
    const b = req.body;
    if (!b.recipient || !b.recipient.trim()) return res.status(400).send("Recipient name is required. Go back and try again.");
    const photos = getUploadedAssets(b, "cloudinary_photos").map((asset) => normalizeAsset(asset)).filter(Boolean);
    const audioAsset = normalizeAsset(safeJson(b.cloudinary_audio, null));
    const videoAsset = normalizeAsset(safeJson(b.cloudinary_video, null));
    const payload = {
      slug: makeSlug(b.recipient.trim()), recipient: b.recipient.trim(), sender: b.sender || "", birthday: b.birthday || "",
      unlock_code: b.unlock_code || "", intro: b.intro || "", letter: b.letter || "", final_message: b.final_message || "",
      photos, audio: audioAsset?.url || "", video: videoAsset?.url || "",
      balloon_messages: Array.from({ length: 5 }, (_, i) => (b[`balloon_message_${i + 1}`] || "").trim()),
      gift_message: (b.gift_message || "").trim()
    };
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
    let photos = parsePhotos(item);
    const remove = Array.isArray(b.remove_photos) ? b.remove_photos : (b.remove_photos ? [b.remove_photos] : []);
    const removedAssets = photos.filter((p, i) => remove.includes(String(i)));
    photos = photos.map((p, i) => ({ ...p, caption: b[`caption_${i}`] || p.caption })).filter((p, i) => !remove.includes(String(i)));
    const addedPhotos = getUploadedAssets(b, "cloudinary_photos").map((asset) => normalizeAsset(asset)).filter(Boolean);
    photos.push(...addedPhotos);
    let audio = item.audio || "", video = item.video || "";
    if (b.remove_audio === "yes") audio = "";
    if (b.remove_video === "yes") video = "";
    const newAudio = normalizeAsset(safeJson(b.cloudinary_audio, null));
    const newVideo = normalizeAsset(safeJson(b.cloudinary_video, null));
    if (newAudio) audio = newAudio.url;
    if (newVideo) video = newVideo.url;
    const { error: updateError } = await supabase.from("birthdays").update({
      recipient: b.recipient, sender: b.sender || "", birthday: b.birthday || "", unlock_code: b.unlock_code || "",
      intro: b.intro || "", letter: b.letter || "", final_message: b.final_message || "", photos, audio, video,
      balloon_messages: Array.from({ length: 5 }, (_, i) => (b[`balloon_message_${i + 1}`] || "").trim()),
      gift_message: (b.gift_message || "").trim()
    }).eq("id", req.params.id);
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
      for (const photo of parsePhotos(item)) await removeCloudAsset(photo.url, photo.publicId);
      await removeCloudAsset(item.audio, null, "video");
      await removeCloudAsset(item.video, null, "video");
      const { error } = await supabase.from("birthdays").delete().eq("id", item.id);
      if (error) throw error;
    }
    res.redirect("/admin");
  } catch (err) { next(err); }
});
app.get("/b/:slug", async (req, res, next) => {
  try {
    const item = await getBirthday(req.params.slug);
    if (!item) return res.status(404).render("notfound");
    res.render("birthday", { item, photos: parsePhotos(item), balloonMessages: parseBalloonMessages(item) });
  } catch (err) { next(err); }
});
app.use((err, req, res, next) => {
  console.error(err);
  if (res.headersSent) return next(err);
  res.status(500).send("Something went wrong while saving or loading this birthday. Check the Vercel function logs and environment variables.");
});

if (require.main === module || !process.env.VERCEL) {
  app.listen(PORT, () => console.log(`Birthday Surprise Studio running at http://localhost:${PORT}`));
}
module.exports = app;
