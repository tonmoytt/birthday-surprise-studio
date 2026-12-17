// Signed, expiring tokens (HMAC with SESSION_SECRET). Used for one-tap "Snooze / Dismiss" buttons inside push notifications,
// where the service worker has no session cookie to prove who is asking.
const crypto = require("crypto");
const secret = () => process.env.SESSION_SECRET || "local-development-only-change-this-secret";
const mac = (s) => crypto.createHmac("sha256", secret()).update(s).digest("hex");
function sign(parts, ttlSec) { const exp = Math.floor(Date.now() / 1000) + ttlSec; const body = [...parts, exp].join("."); return `${body}.${mac(body)}`; }
function verify(token, parts) {
  const bits = String(token || "").split("."); if (bits.length !== parts.length + 2) return false;
  const sig = bits.pop(); const body = bits.join("."); const want = mac(body);
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return false;
  if (parts.some((p, i) => bits[i] !== String(p))) return false;
  return Number(bits[bits.length - 1]) > Math.floor(Date.now() / 1000);
}
module.exports = { sign, verify };
