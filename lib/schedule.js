// Time-zone aware reminder scheduling (no external date library).
function parts(date, tz) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}
function offsetMs(date, tz) { const p = parts(date, tz); return Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi, p.s) - Math.floor(date.getTime() / 1000) * 1000; }
function zonedToUtc(y, mo, d, h, mi, tz) {
  const guess = Date.UTC(y, mo - 1, d, h, mi);
  let t = guess - offsetMs(new Date(guess), tz);
  const off2 = offsetMs(new Date(t), tz);
  t = guess - off2;
  return new Date(t);
}
const daysIn = (y, mo) => new Date(Date.UTC(y, mo, 0)).getUTCDate();
function isValidTz(tz) { try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; } }
// next occurrence strictly after `after` (null if a one-off is already in the past)
function nextFire(remindAt, tz, repeat, after = new Date()) {
  const first = new Date(remindAt);
  if (repeat === "none" || !repeat) return first > after ? first : null;
  const lp = parts(first, tz);
  const at = (k) => {
    if (repeat === "daily") return zonedToUtc(lp.y, lp.mo, lp.d + k, lp.h, lp.mi, tz);
    if (repeat === "weekly") return zonedToUtc(lp.y, lp.mo, lp.d + 7 * k, lp.h, lp.mi, tz);
    if (repeat === "monthly") { const m0 = lp.mo - 1 + k, y = lp.y + Math.floor(m0 / 12), m = ((m0 % 12) + 12) % 12 + 1; return zonedToUtc(y, m, Math.min(lp.d, daysIn(y, m)), lp.h, lp.mi, tz); }
    const y = lp.y + k; return zonedToUtc(y, lp.mo, Math.min(lp.d, daysIn(y, lp.mo)), lp.h, lp.mi, tz);
  };
  const diffMs = after - first; const day = 86400000;
  let k = diffMs <= 0 ? 0 : Math.max(0, Math.floor(diffMs / ({ daily: day, weekly: 7 * day, monthly: 28 * day, yearly: 365 * day }[repeat])) - 1);
  for (let i = 0; i < 800; i++, k++) { const c = at(k); if (c > after) return c; }
  return null;
}
function ymdHmToUtc(dateStr, timeStr, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr || ""), t = /^(\d{2}):(\d{2})$/.exec(timeStr || "");
  if (!m || !t || !isValidTz(tz)) return null;
  const y = +m[1], mo = +m[2], d = +m[3], h = +t[1], mi = +t[2];
  if (mo < 1 || mo > 12 || d < 1 || d > daysIn(y, mo) || h > 23 || mi > 59) return null;
  return zonedToUtc(y, mo, d, h, mi, tz);
}
const icsEsc = (s) => String(s || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsDate = (d) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
function fold(line) { const out = []; let s = line; while (s.length > 74) { out.push(s.slice(0, 74)); s = " " + s.slice(74); } out.push(s); return out.join("\r\n"); }
function reminderToIcs(r, baseUrl = "") {
  const start = new Date(r.remind_at), end = new Date(start.getTime() + 15 * 60000);
  const rrule = { daily: "FREQ=DAILY", weekly: "FREQ=WEEKLY", monthly: "FREQ=MONTHLY", yearly: "FREQ=YEARLY" }[r.repeat_rule];
  const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Birthday Surprise Studio//Reminders//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH", "BEGIN:VEVENT",
    `UID:${r.id}@birthday-surprise-studio`, `DTSTAMP:${icsDate(new Date())}`, `DTSTART:${icsDate(start)}`, `DTEND:${icsDate(end)}`, `SUMMARY:${icsEsc(r.title)}`];
  if (r.note) lines.push(`DESCRIPTION:${icsEsc(r.note)}`);
  if (baseUrl) lines.push(`URL:${baseUrl}/my-reminders`);
  if (rrule) lines.push(`RRULE:${rrule}`);
  lines.push("BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc(r.title)}`, "TRIGGER:PT0S", "END:VALARM", "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${icsEsc("Tomorrow: " + r.title)}`, "TRIGGER:-P1D", "END:VALARM", "END:VEVENT", "END:VCALENDAR");
  return lines.map(fold).join("\r\n") + "\r\n";
}
module.exports = { zonedToUtc, nextFire, ymdHmToUtc, isValidTz, reminderToIcs, parts };
