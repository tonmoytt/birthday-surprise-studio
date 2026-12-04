require("dotenv").config();
const express = require("express");
const session = require("express-session");
const multer = require("multer");
const Database = require("better-sqlite3");
const bcrypt = require("bcryptjs");
const { nanoid } = require("nanoid");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;
const UPLOAD_DIR = path.join(ROOT, "uploads");
const DATA_DIR = path.join(ROOT, "data");
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, "birthdays.sqlite"));
db.pragma("journal_mode = WAL");
db.exec(`
CREATE TABLE IF NOT EXISTS birthdays (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 slug TEXT UNIQUE NOT NULL,
 recipient TEXT NOT NULL,
 sender TEXT DEFAULT '',
 birthday TEXT DEFAULT '',
 unlock_code TEXT DEFAULT '',
 intro TEXT DEFAULT '',
 letter TEXT DEFAULT '',
 final_message TEXT DEFAULT '',
 photos TEXT DEFAULT '[]',
 audio TEXT DEFAULT '',
 video TEXT DEFAULT '',
 created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
`);

// Additive migration: keep existing birthday records intact.
const birthdayColumns = db.prepare("PRAGMA table_info(birthdays)").all().map(c => c.name);
if (!birthdayColumns.includes("balloon_messages")) {
  db.exec("ALTER TABLE birthdays ADD COLUMN balloon_messages TEXT DEFAULT '[]'");
}
if (!birthdayColumns.includes("gift_message")) {
  db.exec("ALTER TABLE birthdays ADD COLUMN gift_message TEXT DEFAULT ''");
}

app.set("view engine", "ejs");
app.set("views", path.join(ROOT, "views"));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(ROOT, "public")));
app.use("/uploads", express.static(UPLOAD_DIR));
app.use(session({
 secret: process.env.SESSION_SECRET || "development-only-change-me",
 resave: false, saveUninitialized: false,
 cookie: { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" }
}));

const allowed = {
 image: new Set(["image/jpeg","image/png","image/webp","image/gif"]),
 audio: new Set(["audio/mpeg","audio/mp3","audio/wav","audio/ogg","audio/mp4","audio/aac","audio/x-m4a"]),
 video: new Set(["video/mp4","video/webm","video/quicktime"])
};
const storage = multer.diskStorage({
 destination: (req, file, cb) => cb(null, UPLOAD_DIR),
 filename: (req, file, cb) => {
   const ext = path.extname(file.originalname).toLowerCase().replace(/[^.a-z0-9]/g, "");
   cb(null, `${Date.now()}-${nanoid(8)}${ext}`);
 }
});
const upload = multer({
 storage, limits: { fileSize: 100 * 1024 * 1024, files: 30 },
 fileFilter: (req, file, cb) => {
   const ok = [...allowed.image, ...allowed.audio, ...allowed.video].includes(file.mimetype);
   cb(ok ? null : new Error("Unsupported file type"), ok);
 }
});
function auth(req,res,next) {
 if (req.session && req.session.admin) return next();
 return res.redirect("/admin/login");
}
function removeFile(url) {
 if (!url) return;
 const name = path.basename(url);
 const p = path.join(UPLOAD_DIR, name);
 if (p.startsWith(UPLOAD_DIR) && fs.existsSync(p)) fs.unlinkSync(p);
}
function getBirthday(slug) { return db.prepare("SELECT * FROM birthdays WHERE slug=?").get(slug); }
function parsePhotos(row) {
 try { return JSON.parse(row.photos || "[]"); } catch { return []; }
}
function parseBalloonMessages(row) {
 try { const values = JSON.parse(row.balloon_messages || "[]"); return Array.from({length:5}, (_,i) => String(values[i] || "")); } catch { return ["", "", "", "", ""]; }
}
app.get("/", (req,res) => res.render("home"));
app.get("/admin", auth, (req,res) => {
 const rows = db.prepare("SELECT * FROM birthdays ORDER BY id DESC").all();
 res.render("dashboard", { rows });
});
app.get("/admin/login", (req,res) => res.render("login", { error: "" }));
app.post("/admin/login", (req,res) => {
 const userOk = req.body.username === (process.env.ADMIN_USER || "admin");
 const passOk = req.body.password === (process.env.ADMIN_PASSWORD || "ChangeThisPassword123!");
 if (userOk && passOk) { req.session.admin = true; return res.redirect("/admin"); }
 res.status(401).render("login", { error: "Username or password is incorrect." });
});
app.post("/admin/logout", auth, (req,res) => req.session.destroy(() => res.redirect("/admin/login")));
app.get("/admin/new", auth, (req,res) => res.render("editor", { item: null, photos: [] }));
app.post("/admin/new", auth, upload.fields([{name:"photos",maxCount:25},{name:"audio",maxCount:1},{name:"video",maxCount:1}]), (req,res) => {
 const b = req.body;
 if (!b.recipient || !b.recipient.trim()) return res.status(400).send("Recipient name is required. Go back and try again.");
 const photos = (req.files.photos || []).map(f => ({url:`/uploads/${f.filename}`, caption:"A sweet memory"}));
 const audio = req.files.audio?.[0] ? `/uploads/${req.files.audio[0].filename}` : "";
 const video = req.files.video?.[0] ? `/uploads/${req.files.video[0].filename}` : "";
 const slug = `${b.recipient.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,24) || "surprise"}-${nanoid(6)}`;
 db.prepare(`INSERT INTO birthdays (slug,recipient,sender,birthday,unlock_code,intro,letter,final_message,photos,audio,video,balloon_messages,gift_message)
 VALUES (@slug,@recipient,@sender,@birthday,@unlock_code,@intro,@letter,@final_message,@photos,@audio,@video,@balloon_messages,@gift_message)`).run({
 slug, recipient:b.recipient.trim(), sender:b.sender||"", birthday:b.birthday||"", unlock_code:b.unlock_code||"",
 intro:b.intro||"", letter:b.letter||"", final_message:b.final_message||"",
 photos:JSON.stringify(photos), audio, video,
 balloon_messages:JSON.stringify(Array.from({length:5}, (_,i) => (b[`balloon_message_${i+1}`] || "").trim())),
 gift_message:(b.gift_message || "").trim()
 });
 res.redirect("/admin");
});
app.get("/admin/:id/edit", auth, (req,res) => {
 const item = db.prepare("SELECT * FROM birthdays WHERE id=?").get(req.params.id);
 if (!item) return res.status(404).send("Not found");
 res.render("editor", { item, photos:parsePhotos(item) });
});
app.post("/admin/:id/edit", auth, upload.fields([{name:"photos",maxCount:25},{name:"audio",maxCount:1},{name:"video",maxCount:1}]), (req,res) => {
 const item = db.prepare("SELECT * FROM birthdays WHERE id=?").get(req.params.id);
 if (!item) return res.status(404).send("Not found");
 const b = req.body;
 let photos = parsePhotos(item);
 const remove = Array.isArray(b.remove_photos) ? b.remove_photos : (b.remove_photos ? [b.remove_photos] : []);
 photos = photos.filter((p,i) => { if (remove.includes(String(i))) { removeFile(p.url); return false; } return true; });
 photos = photos.map((p,i) => ({...p, caption:(b[`caption_${i}`] || p.caption)}));
 for (const f of (req.files.photos || [])) photos.push({url:`/uploads/${f.filename}`,caption:"A sweet memory"});
 let audio = item.audio, video = item.video;
 if (req.files.audio?.[0]) { removeFile(audio); audio=`/uploads/${req.files.audio[0].filename}`; }
 if (req.files.video?.[0]) { removeFile(video); video=`/uploads/${req.files.video[0].filename}`; }
 if (b.remove_audio === "yes") { removeFile(audio); audio=""; }
 if (b.remove_video === "yes") { removeFile(video); video=""; }
 db.prepare(`UPDATE birthdays SET recipient=?,sender=?,birthday=?,unlock_code=?,intro=?,letter=?,final_message=?,photos=?,audio=?,video=?,balloon_messages=?,gift_message=? WHERE id=?`).run(
 b.recipient,b.sender||"",b.birthday||"",b.unlock_code||"",b.intro||"",b.letter||"",b.final_message||"",JSON.stringify(photos),audio,video,JSON.stringify(Array.from({length:5}, (_,i) => (b[`balloon_message_${i+1}`] || "").trim())),(b.gift_message || "").trim(),item.id
 );
 res.redirect("/admin");
});
app.post("/admin/:id/delete", auth, (req,res) => {
 const item = db.prepare("SELECT * FROM birthdays WHERE id=?").get(req.params.id);
 if (item) {
   parsePhotos(item).forEach(p=>removeFile(p.url)); removeFile(item.audio); removeFile(item.video);
   db.prepare("DELETE FROM birthdays WHERE id=?").run(item.id);
 }
 res.redirect("/admin");
});
app.get("/b/:slug", (req,res) => {
 const item = getBirthday(req.params.slug);
 if (!item) return res.status(404).render("notfound");
 res.render("birthday", { item, photos:parsePhotos(item), balloonMessages:parseBalloonMessages(item) });
});
app.use((err,req,res,next) => {
 console.error(err.message);
 res.status(400).send("Upload failed: " + err.message + ". Check file type and 100 MB per-file limit.");
});
app.listen(PORT, () => console.log(`Birthday Surprise Studio running at http://localhost:${PORT}`));
