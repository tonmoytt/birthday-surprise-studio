// Server-side scheduler: finds due reminders, delivers them once (push + email + in-app), then advances the schedule.
const { admin } = require("./core");
const { nextFire } = require("./schedule");
const { sendPush, sendEmail } = require("./notify");
const tokens = require("./tokens");
const fmt = (d, tz) => new Date(d).toLocaleString("en-GB", { timeZone: tz, dateStyle: "full", timeStyle: "short" });
async function claim(reminderId, fireAt, channel) { // unique (reminder, fire time, channel): the first caller wins, so nothing is ever sent twice
  const { error } = await admin.from("reminder_deliveries").insert({ reminder_id: reminderId, fire_at: fireAt, channel });
  if (!error) return true; if (error.code === "23505") return false; throw error;
}
function payloadFor(r, base) {
  const id = r.id; const ttl = 60 * 60 * 24;
  return { title: `⏰ ${r.title}`, body: r.note || "Your reminder is here.", tag: `rem-${id}`, id, alarm: !!r.alarm, url: `${base}/my-reminders?alarm=${id}`,
    snooze: { id, t: tokens.sign([id, "snooze"], ttl) }, dismiss: { id, t: tokens.sign([id, "dismiss"], ttl) } };
}
async function runDue(now = new Date(), base = process.env.BASE_URL || "") {
  const out = { due: 0, push: 0, email: 0, inapp: 0, skipped: 0, expiredSubs: 0, errors: 0 };
  const { data: due, error } = await admin.from("reminders").select("*").eq("status", "active").lte("next_fire_at", now.toISOString()).order("next_fire_at", { ascending: true }).limit(200);
  if (error) throw error;
  for (const r of due || []) {
    out.due++;
    try {
      const fireAt = r.next_fire_at; const payload = payloadFor(r, base);
      if (r.notify_push) {
        if (await claim(r.id, fireAt, "push")) {
          const { data: subs } = await admin.from("push_subscriptions").select("*").eq("owner_id", r.owner_id);
          for (const s of subs || []) { const res = await sendPush(s, payload); if (res.ok) out.push++; else if (res.gone) { await admin.from("push_subscriptions").delete().eq("id", s.id); out.expiredSubs++; } else out.errors++; }
        } else out.skipped++;
      }
      if (r.notify_email) {
        if (await claim(r.id, fireAt, "email")) {
          const { data: prof } = await admin.from("profiles").select("email").eq("id", r.owner_id).maybeSingle();
          if (prof && prof.email) { const res = await sendEmail({ to: prof.email, title: r.title, note: r.note, when: fmt(fireAt, r.timezone), url: `${base}/my-reminders` }); res.ok ? out.email++ : out.errors++; }
        } else out.skipped++;
      }
      await admin.from("notifications").insert({ owner_id: r.owner_id, reminder_id: r.id, title: r.title, body: r.note || fmt(fireAt, r.timezone) }); out.inapp++;
      const next = nextFire(r.remind_at, r.timezone, r.repeat_rule, now);
      await admin.from("reminders").update(next ? { last_fired_at: now.toISOString(), next_fire_at: next.toISOString(), snoozed_until: null } : { last_fired_at: now.toISOString(), next_fire_at: null, snoozed_until: null, status: "done" }).eq("id", r.id);
    } catch (e) { out.errors++; console.error("reminder failed", r.id, e.message); }
  }
  return out;
}
module.exports = { runDue, payloadFor };
