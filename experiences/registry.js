// Every occasion "engine": its form fields, media support and view. Adding an occasion = add an entry here
// + a view in views/experiences/ (+ optional css/js in public/exp/) + a template row in the database.
const { clip, safeJson } = require("../lib/core");
const text = (key, en, bn, o = {}) => ({ key, type: "text", en, bn, max: 120, ...o });
const area = (key, en, bn, o = {}) => ({ key, type: "textarea", en, bn, max: 1500, ...o });
const date = (key, en, bn, o = {}) => ({ key, type: "date", en, bn, ...o });
const msgs = (key, en, bn, count, o = {}) => ({ key, type: "messages", en, bn, count, max: 240, ...o });
const ms = (key, en, bn, count) => ({ key, type: "milestones", en, bn, count });
const FINAL = area("final_message", "Final message", "শেষ বার্তা", { max: 1500, hint: "Shown at the very end." });

const ENGINES = {
  birthday: { label: "Birthday", recipient: ["Birthday person's name", "জন্মদিনের মানুষটির নাম"], media: { photos: true, audio: true, video: true }, fields: [
    date("birthday", "Birthday date (for the countdown)", "জন্মদিনের তারিখ"), area("intro", "Opening message", "শুরুর বার্তা", { max: 500 }),
    msgs("balloons", "Balloon messages (one per balloon)", "বেলুনের বার্তা", 5), area("letter", "Personal letter", "ব্যক্তিগত চিঠি", { max: 6000 }), FINAL, area("gift_message", "Gift box message", "উপহারের বার্তা", { max: 500 })] },
  eid: { label: "Eid Mubarak", recipient: ["Who is this Eid greeting for?", "ঈদের শুভেচ্ছা কার জন্য?"], media: { photos: true, audio: true, video: false }, fields: [
    area("intro", "Eid greeting", "ঈদের শুভেচ্ছা", { max: 500 }), area("dua", "Dua", "দোয়া", { max: 800, hint: "Arabic, Bangla or English." }),
    msgs("wishes", "Lantern wishes (tap a lantern to read)", "ফানুসের শুভেচ্ছা", 3), area("message", "Personal message", "ব্যক্তিগত বার্তা", { max: 3000 }), FINAL] },
  newyear: { label: "New Year", recipient: ["Who is this for?", "কার জন্য?"], media: { photos: true, audio: true, video: false }, fields: [
    text("year", "New year (e.g. 2027)", "নতুন বছর", { max: 4 }), date("target_date", "Countdown to (date)", "কাউন্টডাউনের তারিখ"), area("intro", "Opening line", "শুরুর কথা", { max: 500 }),
    msgs("wishes", "Wishes & resolutions for the year", "নতুন বছরের শুভকামনা", 5), area("message", "Personal message", "ব্যক্তিগত বার্তা", { max: 3000 }), FINAL] },
  anniversary: { label: "Anniversary", recipient: ["Your partner's name", "সঙ্গীর নাম"], media: { photos: true, audio: true, video: true }, fields: [
    date("date", "Anniversary / wedding date", "বিবাহের তারিখ"), text("years", "Which anniversary? (e.g. 1st, 10th)", "কত তম বার্ষিকী"),
    area("first_meeting", "How you first met", "প্রথম দেখা", { max: 1500 }), ms("milestones", "Special moments (timeline)", "বিশেষ মুহূর্ত", 4),
    area("letter", "Love letter", "ভালোবাসার চিঠি", { max: 6000 }), FINAL] },
  valentine: { label: "Valentine's Day", recipient: ["Your special someone's name", "প্রিয় মানুষের নাম"], media: { photos: true, audio: true, video: false }, fields: [
    area("intro", "Opening line", "শুরুর কথা", { max: 500 }), msgs("reasons", "Reasons I love you", "কেন ভালোবাসি", 5), area("secret_message", "Secret message (inside the rose)", "গোলাপের ভেতরের গোপন কথা", { max: 800 }),
    area("gift_message", "Gift box message", "উপহারের বার্তা", { max: 500 }), area("letter", "Love letter", "ভালোবাসার চিঠি", { max: 6000 }), FINAL] },
  newborn: { label: "Newborn Baby", recipient: ["Parents' / family name", "বাবা-মা / পরিবারের নাম"], media: { photos: true, audio: true, video: false }, fields: [
    text("baby_name", "Baby's name", "শিশুর নাম", { required: true, max: 60 }), date("birth_date", "Date of birth", "জন্মতারিখ"), text("details", "Details (e.g. 3.2 kg · 10:15 AM)", "বিস্তারিত", { max: 80 }),
    area("intro", "Welcome message", "স্বাগত বার্তা", { max: 600 }), area("parents_message", "Message to the parents", "বাবা-মায়ের জন্য বার্তা", { max: 1500 }), area("dua", "Dua & blessings", "দোয়া ও আশীর্বাদ", { max: 800 }), FINAL] },
  special: { label: "Special Day", recipient: ["Who is this for?", "কার জন্য?"], media: { photos: true, audio: true, video: false }, fields: [
    area("intro", "Opening line", "শুরুর কথা", { max: 500 }), msgs("wishes", "Little notes (tap to open)", "ছোট ছোট বার্তা", 3), area("message", "Main message", "মূল বার্তা", { max: 3000 }), FINAL] },
  congrats: { label: "Congratulations", recipient: ["Who are you congratulating?", "কাকে অভিনন্দন?"], media: { photos: true, audio: true, video: false }, fields: [
    text("achievement", "What did they achieve?", "কী অর্জন করেছেন?", { required: true, max: 140 }), area("intro", "Opening line", "শুরুর কথা", { max: 500 }),
    msgs("wishes", "Cheers (one per card)", "অভিনন্দন বার্তা", 3), area("message", "Personal message", "ব্যক্তিগত বার্তা", { max: 3000 }), FINAL] },
  islamic: { label: "Islamic & Religious", recipient: ["Who is this greeting for?", "কার জন্য শুভেচ্ছা?"], media: { photos: true, audio: true, video: false }, fields: [
    area("intro", "Greeting", "শুভেচ্ছা", { max: 500 }), area("dua_arabic", "Dua (Arabic)", "দোয়া (আরবি)", { max: 800 }), area("dua_translation", "Meaning / translation", "অর্থ", { max: 800 }),
    area("message", "Personal message", "ব্যক্তিগত বার্তা", { max: 3000 }), FINAL] },
  getwell: { label: "Get Well & Encouragement", recipient: ["Who needs some strength?", "কাকে সাহস দিতে চান?"], media: { photos: true, audio: true, video: false }, fields: [
    area("intro", "Opening line", "শুরুর কথা", { max: 500 }), msgs("reasons", "Things to hold on to", "যে কথাগুলো মনে রেখো", 5), area("message", "Personal message", "ব্যক্তিগত বার্তা", { max: 3000 }), FINAL] },
};
for (const [k, e] of Object.entries(ENGINES)) e.key = k;

// Special Day occasions (derived from the template's subcategory parent) -> motif used by the "special" engine
const SPECIAL = {
  "friendship-day": { emoji: "🤝", motifs: ["🤝", "⭐", "💛", "🌈"], font: "Baloo", bg: "#fff7e0", ink: "#4a3b00", accent: "#f59e0b", style: "bunting" },
  "childrens-day": { emoji: "🪁", motifs: ["🪁", "🎈", "🧸", "⭐"], font: "Baloo", bg: "#e8f7ff", ink: "#0b3a5b", accent: "#38bdf8", style: "playful" },
  "teachers-day": { emoji: "📚", motifs: ["📚", "✏️", "🍎", "🌟"], font: "chalk", bg: "#1f3d33", ink: "#f4f1e6", accent: "#f9d56e", style: "chalkboard" },
  "christmas": { emoji: "🎄", motifs: ["❄️", "🎄", "⭐", "🎁"], font: "serif", bg: "#0f2a1e", ink: "#fdf6e3", accent: "#e11d48", style: "snow" },
  "mothers-day": { emoji: "🌸", motifs: ["🌸", "🌷", "💐", "🤍"], font: "serif", bg: "#fff1f5", ink: "#5a2a3c", accent: "#ec4899", style: "petals" },
  "fathers-day": { emoji: "👔", motifs: ["⭐", "🛡️", "👔", "🏅"], font: "sans", bg: "#0f1d33", ink: "#eaf1ff", accent: "#60a5fa", style: "badge" },
  "womens-day": { emoji: "💜", motifs: ["💜", "🌺", "✨", "🦋"], font: "serif", bg: "#f5eafe", ink: "#3b1a57", accent: "#a855f7", style: "petals" },
  "other-special-day": { emoji: "🎉", motifs: ["🎉", "✨", "💫", "🎊"], font: "sans", bg: "#f6f0ff", ink: "#2b2146", accent: "#8b5cf6", style: "playful" },
};

const monthDay = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "");
function readContent(engine, body) {
  const out = {}; const errors = [];
  for (const f of engine.fields) {
    const k = "f_" + f.key;
    if (f.type === "text" || f.type === "textarea") out[f.key] = clip(body[k], f.max || 500);
    else if (f.type === "date") out[f.key] = monthDay(clip(body[k], 10));
    else if (f.type === "messages") out[f.key] = Array.from({ length: f.count }, (_, i) => clip(body[`${k}_${i + 1}`], f.max || 240));
    else if (f.type === "milestones") out[f.key] = Array.from({ length: f.count }, (_, i) => ({ date: clip(body[`${k}_${i + 1}_date`], 40), title: clip(body[`${k}_${i + 1}_title`], 80), text: clip(body[`${k}_${i + 1}_text`], 400) })).filter((m) => m.title || m.text);
    if (f.required && !out[f.key]) errors.push(`${f.en} is required.`);
  }
  return { content: out, errors };
}
module.exports = { ENGINES, SPECIAL, readContent, safeJson };
