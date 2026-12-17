// Smart Reminders: CRUD (per-user, RLS-enforced), calendar export, web-push subscriptions, one-tap snooze/dismiss, and the cron endpoint.
const express = require("express");
const { admin, asUser, clip, requireUser, csrfCheck, siteUrl, safeEqual } = require("../lib/core");
const { nextFire, ymdHmToUtc, isValidTz, reminderToIcs } = require("../lib/schedule");
const { runDue } = require("../lib/reminderService");
const { sendPush, pushEnabled, emailEnabled } = require("../lib/notify");
const tokens = require("../lib/tokens");
const router = express.Router();
const REPEATS = ["none", "daily", "weekly", "monthly", "yearly"];
const OCCASIONS = ["Birthday", "Anniversary", "Eid", "New Year", "Valentine's Day", "Christmas", "Friendship Day", "Mother's Day", "Father's Day", "Graduation", "Wedding", "Exam / Interview", "Custom"];
const isId = (s) => /^[0-9a-f-]{36}$/i.test(String(s));
const db = (req) => asUser(req.session.sb.access_token); // user-scoped client: Postgres RLS enforces ownership on every query

router.use(["/my-reminders", "/api/push"], csrfCheck);

function parse(b) {
  const errors = []; const title = clip(b.title, 120); if (!title) errors.push("Please give the reminder a title.");
  const timezone = clip(b.timezone, 60) || "Asia/Dhaka"; if (!isValidTz(timezone)) errors.push("Unknown time zone.");
  const at = ymdHmToUtc(clip(b.date, 10), clip(b.time, 5) || "09:00", timezone); if (!at) errors.push("Please choose a valid date and time.");
  const repeat_rule = REPEATS.includes(b.repeat_rule) ? b.repeat_rule : "none";
  const occasion = OCCASIONS.includes(b.occasion_type) ? b.occasion_type : "Custom";
  const row = { title, note: clip(b.note, 1000), occasion_type: occasion, timezone, repeat_rule, notify_push: b.notify_push === "on", notify_email: b.notify_email === "on", alarm: b.alarm === "on" };
  if (at) {
    const next = nextFire(at, timezone, repeat_rule, new Date());
    if (!next) errors.push("That date and time is already in the past. Pick a future time, or choose a repeat.");
    row.remind_at = at.toISOString(); row.next_fire_at = next ? next.toISOString() : null; row.snoozed_until = null; row.status = "active";
  }
  return { row, errors };
}
const ymd = (d, tz) => new Date(d).toLocaleDateString("en-CA", { timeZone: tz });
const label = (d, tz) => new Date(d).toLocaleString("en-GB", { timeZone: tz, weekday: "short", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
const gcal = (r) => { const s = new Date(r.remind_at), e = new Date(s.getTime() + 15 * 60000), f = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const rr = { daily: "FREQ=DAILY", weekly: "FREQ=WEEKLY", monthly: "FREQ=MONTHLY", yearly: "FREQ=YEARLY" }[r.repeat_rule];
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(r.title)}&dates=${f(s)}/${f(e)}&details=${encodeURIComponent(r.note || "")}${rr ? "&recur=" + encodeURIComponent("RRULE:" + rr) : ""}`; };

async function page(req, res, extra = {}) {
  const { data, error } = await db(req).from("reminders").select("*").eq("owner_id", req.user.id).order("next_fire_at", { ascending: true }); if (error) throw error;
  const now = new Date(); const rows = (data || []).map((r) => ({ ...r, when: label(r.next_fire_at || r.remind_at, r.timezone), last: r.last_fired_at ? label(r.last_fired_at, r.timezone) : "", gcal: gcal(r) }));
  const today = rows.filter((r) => r.status === "active" && r.next_fire_at && ymd(r.next_fire_at, r.timezone) === ymd(now, r.timezone));
  const upcoming = rows.filter((r) => r.status === "active" && r.next_fire_at && !today.includes(r));
  const paused = rows.filter((r) => r.status === "disabled"); const history = rows.filter((r) => r.status === "done" || (r.last_fired_at && !today.includes(r) && !upcoming.includes(r) && r.status !== "disabled"));
  const { data: subs } = await db(req).from("push_subscriptions").select("id").eq("owner_id", req.user.id);
  const edit = req.query.edit && isId(req.query.edit) ? rows.find((r) => r.id === req.query.edit) : null;
  const d = edit ? { ...edit, date: ymd(edit.remind_at, edit.timezone), time: new Date(edit.remind_at).toLocaleTimeString("en-GB", { timeZone: edit.timezone, hour: "2-digit", minute: "2-digit" }) } : { title: "", note: "", occasion_type: "Custom", repeat_rule: "none", timezone: "", date: "", time: "09:00", notify_push: true, notify_email: false, alarm: true };
  res.render("reminders/index", { today, upcoming, paused, history, edit, d, occasions: OCCASIONS, repeats: REPEATS, errors: [], flash: req.query.saved ? "Reminder saved." : req.query.deleted ? "Reminder deleted." : "", subCount: (subs || []).length,
    cfg: { csrf: res.locals.csrfToken, pushReady: pushEnabled(), emailReady: emailEnabled(), alarmId: isId(req.query.alarm) ? req.query.alarm : null, items: rows.filter((r) => r.status === "active" && r.next_fire_at).map((r) => ({ id: r.id, title: r.title, note: r.note, at: r.next_fire_at, alarm: r.alarm })) }, ...extra });
}
router.get("/my-reminders", requireUser, async (req, res, next) => { try { await page(req, res); } catch (e) { next(e); } });
router.post("/my-reminders", requireUser, async (req, res, next) => {
  try {
    const { row, errors } = parse(req.body);
    if (!errors.length) { const { count } = await db(req).from("reminders").select("id", { count: "exact", head: true }).eq("owner_id", req.user.id); if ((count || 0) >= 200) errors.push("You have reached the limit of 200 reminders."); }
    if (errors.length) { req.query.edit = ""; return await page(req, res, { errors, d: { ...req.body, notify_push: req.body.notify_push === "on", notify_email: req.body.notify_email === "on", alarm: req.body.alarm === "on" } }), undefined; }
    const { error } = await db(req).from("reminders").insert({ ...row, owner_id: req.user.id }); if (error) throw error;
    res.redirect("/my-reminders?saved=1");
  } catch (e) { next(e); }
});
router.post("/my-reminders/:id/edit", requireUser, async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).render("notfound");
    const { row, errors } = parse(req.body); if (errors.length) { req.query.edit = req.params.id; return await page(req, res, { errors }), undefined; }
    const { data, error } = await db(req).from("reminders").update(row).eq("id", req.params.id).eq("owner_id", req.user.id).select(); if (error) throw error;
    if (!data || !data.length) return res.status(404).render("notfound");
    res.redirect("/my-reminders?saved=1");
  } catch (e) { next(e); }
});
router.post("/my-reminders/:id/delete", requireUser, async (req, res, next) => {
  try { if (!isId(req.params.id)) return res.status(404).render("notfound"); const { error } = await db(req).from("reminders").delete().eq("id", req.params.id).eq("owner_id", req.user.id); if (error) throw error; res.redirect("/my-reminders?deleted=1"); } catch (e) { next(e); }
});
router.post("/my-reminders/:id/toggle", requireUser, async (req, res, next) => { // switch: active/paused, alarm, notify_push, notify_email
  try {
    if (!isId(req.params.id)) return res.status(404).render("notfound"); const f = String(req.body.field || "");
    const { data: r } = await db(req).from("reminders").select("*").eq("id", req.params.id).eq("owner_id", req.user.id).maybeSingle(); if (!r) return res.status(404).render("notfound");
    let patch;
    if (f === "status") { if (r.status === "active") patch = { status: "disabled" }; else { const n = nextFire(r.remind_at, r.timezone, r.repeat_rule, new Date()); patch = n ? { status: "active", next_fire_at: n.toISOString(), snoozed_until: null } : { status: "done", next_fire_at: null }; } }
    else if (["alarm", "notify_push", "notify_email"].includes(f)) patch = { [f]: !r[f] }; else return res.status(400).send("Unknown switch.");
    const { error } = await db(req).from("reminders").update(patch).eq("id", r.id).eq("owner_id", req.user.id); if (error) throw error; res.redirect("/my-reminders");
  } catch (e) { next(e); }
});
async function snoozeOrDismiss(client, id, action, minutes) {
  const { data: r } = await client.from("reminders").select("*").eq("id", id).maybeSingle(); if (!r) return false; const now = new Date();
  if (action === "snooze") { const at = new Date(now.getTime() + minutes * 60000).toISOString(); await client.from("reminders").update({ next_fire_at: at, snoozed_until: at, status: "active" }).eq("id", id); return true; }
  const n = nextFire(r.remind_at, r.timezone, r.repeat_rule, now); // dismiss: cancel any snooze, go back to the normal schedule
  await client.from("reminders").update(n ? { next_fire_at: n.toISOString(), snoozed_until: null, status: r.status === "disabled" ? "disabled" : "active" } : { next_fire_at: null, snoozed_until: null, status: "done" }).eq("id", id); return true;
}
for (const action of ["snooze", "dismiss"]) {
  router.post(`/my-reminders/:id/${action}`, requireUser, async (req, res, next) => { // from the alarm screen (logged in; RLS applies)
    try { if (!isId(req.params.id)) return res.status(404).json({ ok: false }); const ok = await snoozeOrDismiss(db(req), req.params.id, action, Math.min(60, Math.max(1, parseInt(req.body.minutes, 10) || 10))); res.json({ ok }); } catch (e) { next(e); }
  });
  router.post(`/r/${action}`, express.json(), async (req, res, next) => { // from the notification buttons (no cookie): authorised by a signed, expiring token
    try { const { id, t } = req.body || {}; if (!isId(id) || !tokens.verify(t, [id, action])) return res.status(403).json({ ok: false }); res.json({ ok: await snoozeOrDismiss(admin, id, action, 10) }); } catch (e) { next(e); }
  });
}
router.get("/my-reminders/:id.ics", requireUser, async (req, res, next) => {
  try {
    if (!isId(req.params.id)) return res.status(404).render("notfound");
    const { data: r } = await db(req).from("reminders").select("*").eq("id", req.params.id).eq("owner_id", req.user.id).maybeSingle(); if (!r) return res.status(404).render("notfound");
    res.set({ "Content-Type": "text/calendar; charset=utf-8", "Content-Disposition": `attachment; filename="reminder-${r.id.slice(0, 8)}.ics"` }).send(reminderToIcs(r, siteUrl(req)));
  } catch (e) { next(e); }
});

/* ---- web push ---- */
router.get("/api/push/key", requireUser, (req, res) => res.json({ key: pushEnabled() ? process.env.VAPID_PUBLIC_KEY : null }));
router.post("/api/push/subscribe", requireUser, async (req, res, next) => {
  try {
    const { endpoint, keys } = req.body || {}; if (typeof endpoint !== "string" || !/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !keys || typeof keys.p256dh !== "string" || typeof keys.auth !== "string") return res.status(400).json({ ok: false, error: "Invalid subscription." });
    const { error } = await admin.from("push_subscriptions").upsert({ owner_id: req.user.id, endpoint, p256dh: keys.p256dh.slice(0, 200), auth: keys.auth.slice(0, 100), user_agent: clip(req.get("user-agent"), 200), last_seen_at: new Date().toISOString() }, { onConflict: "endpoint" }); if (error) throw error;
    res.json({ ok: true });
  } catch (e) { next(e); }
});
router.post("/api/push/unsubscribe", requireUser, async (req, res, next) => { try { await db(req).from("push_subscriptions").delete().eq("owner_id", req.user.id).eq("endpoint", String((req.body || {}).endpoint || "")); res.json({ ok: true }); } catch (e) { next(e); } });
router.post("/api/push/test", requireUser, async (req, res, next) => {
  try {
    if (!pushEnabled()) return res.status(503).json({ ok: false, error: "Push is not configured on the server yet (VAPID keys missing)." });
    const { data: subs } = await db(req).from("push_subscriptions").select("*").eq("owner_id", req.user.id); let sent = 0;
    for (const s of subs || []) { const r = await sendPush(s, { title: "🔔 Test notification", body: "Notifications work on this device.", tag: "test", url: `${siteUrl(req)}/my-reminders`, alarm: false }); if (r.ok) sent++; else if (r.gone) await admin.from("push_subscriptions").delete().eq("id", s.id); }
    res.json({ ok: sent > 0, sent, error: sent ? "" : "No active subscription on this account. Tap “Enable notifications” first." });
  } catch (e) { next(e); }
});

/* ---- scheduler (called every minute by Supabase pg_cron / any pinger; daily by Vercel Cron as a safety net) ---- */
router.all("/api/cron/reminders", async (req, res, next) => {
  try {
    const secret = process.env.CRON_SECRET; if (!secret) return res.status(503).json({ ok: false, error: "CRON_SECRET is not set." });
    const got = (req.get("authorization") || "").replace(/^Bearer\s+/i, ""); if (!got || !safeEqual(got, secret)) return res.status(401).json({ ok: false });
    res.set("Cache-Control", "no-store").json({ ok: true, ...(await runDue(new Date(), siteUrl(req))) });
  } catch (e) { next(e); }
});
module.exports = router;
