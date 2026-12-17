// Delivery channels: Web Push (VAPID) and email (SMTP via nodemailer). Both are optional and fail soft.
const nodemailer = require("nodemailer");
let vapidReady = null;
let vapidConfigured = false;
let webpush = null;
let webpushLoad = null;
function initPush() {
  if (vapidReady !== null) return vapidReady;
  const pub = process.env.VAPID_PUBLIC_KEY, priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return (vapidReady = false);
  return (vapidReady = true);
}
async function getWebPush() {
  if (webpush) return webpush;
  if (!webpushLoad) {
    try { webpush = require("web-push"); }
    catch (e) {
      if (e.code !== "ERR_REQUIRE_ESM") throw e;
      webpushLoad = import("web-push").then((m) => (webpush = m.default || m));
    }
  }
  return webpush || webpushLoad;
}
async function configuredWebPush() {
  if (!initPush()) return null;
  const client = await getWebPush();
  if (!vapidConfigured) {
    client.setVapidDetails(process.env.VAPID_SUBJECT || `mailto:${process.env.MAIL_FROM_ADDRESS || "admin@example.com"}`, process.env.VAPID_PUBLIC_KEY, process.env.VAPID_PRIVATE_KEY);
    vapidConfigured = true;
  }
  return client;
}
const pushEnabled = () => initPush();
// returns { ok:true } | { gone:true } (subscription expired: caller deletes it) | { ok:false, error }
async function sendPush(sub, payload) {
  try {
    const client = await configuredWebPush();
    if (!client) return { ok: false, error: "push not configured" };
    await client.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 60 * 60 * 12, urgency: "high" });
    return { ok: true };
  }
  catch (e) { if (e && (e.statusCode === 404 || e.statusCode === 410)) return { gone: true }; return { ok: false, error: (e && e.message) || "push failed" }; }
}
let transport = null;
const emailEnabled = () => !!(process.env.SMTP_URL || process.env.SMTP_HOST);
function getTransport() {
  if (transport) return transport;
  transport = process.env.SMTP_URL ? nodemailer.createTransport(process.env.SMTP_URL)
    : nodemailer.createTransport({ host: process.env.SMTP_HOST, port: Number(process.env.SMTP_PORT || 587), secure: process.env.SMTP_SECURE === "true", auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined });
  return transport;
}
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function sendEmail({ to, title, note, when, url }) {
  if (!emailEnabled()) return { ok: false, error: "email not configured" };
  try {
    await getTransport().sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER || "Surprise Studio <no-reply@example.com>", to, subject: `⏰ Reminder: ${title}`,
      text: `${title}\n${when ? when + "\n" : ""}${note ? "\n" + note + "\n" : ""}\nOpen your reminders: ${url}`,
      html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px;border:1px solid #f1dce5;border-radius:16px"><h2 style="margin:0 0 6px;color:#b84d76">⏰ ${esc(title)}</h2><p style="color:#8d7b84;margin:0 0 12px">${esc(when || "")}</p>${note ? `<p style="white-space:pre-line">${esc(note)}</p>` : ""}<p><a href="${esc(url)}" style="background:#d96e96;color:#fff;padding:10px 18px;border-radius:999px;text-decoration:none;font-weight:bold">Open reminders</a></p></div>` });
    return { ok: true };
  } catch (e) { return { ok: false, error: e.message }; }
}
module.exports = { sendPush, sendEmail, pushEnabled, emailEnabled, initPush };
