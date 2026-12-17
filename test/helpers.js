// Test helpers: in-memory fake of supabase-js (tables + auth), real seed data from the SQL migrations (via PGlite), HTTP client with cookie jar.
const path = require("path"), fs = require("fs"), Module = require("module"), crypto = require("crypto");
function setupEnv(extra = {}) {
  Object.assign(process.env, { VERCEL: "1", NODE_ENV: "test", SESSION_SECRET: "test-secret-test-secret-test-secret!!", ADMIN_USER: "admin", ADMIN_PASSWORD: "Str0ng-Test-Pass-9271", CLOUDINARY_CLOUD_NAME: "democloud", CLOUDINARY_API_KEY: "k", CLOUDINARY_API_SECRET: "s", SUPABASE_URL: "https://x.supabase.co", SUPABASE_SECRET_KEY: "x", SUPABASE_ANON_KEY: "y", BASE_URL: "http://localhost:3000", CRON_SECRET: "cron-secret-123" }, extra);
  delete process.env.SESSION_DATABASE_URL;
}
async function seedFromMigrations() {
  const { PGlite } = require("@electric-sql/pglite"); const db = new PGlite();
  await db.exec(`create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select null::uuid $$;`);
  const dir = path.join(__dirname, "..", "supabase", "migrations");
  for (const f of fs.readdirSync(dir).sort()) await db.exec(fs.readFileSync(path.join(dir, f), "utf8"));
  const out = {}; for (const t of ["categories", "subcategories", "templates"]) out[t] = (await db.query(`select * from public.${t} order by id`)).rows;
  return out;
}
function makeFake(seed = {}) {
  const tables = { birthdays: [], surprises: [], profiles: [], reminders: [], push_subscriptions: [], notifications: [], saved_occasions: [], reminder_deliveries: [], categories: [], subcategories: [], templates: [], ...JSON.parse(JSON.stringify(seed)) };
  const ids = {}; const users = []; const sessions = new Map(); const codes = new Map(); const log = { emails: [], push: [] };
  const nid = (t) => (ids[t] = (ids[t] || 1000) + 1);
  function from(t) {
    const st = { op: "select", f: [], payload: null, single: false, lim: null, ord: null, wantRows: false };
    const b = {
      select() { st.wantRows = true; return b; },
      eq(c, v) { st.f.push((r) => String(r[c]) === String(v)); return b; }, neq(c, v) { st.f.push((r) => String(r[c]) !== String(v)); return b; },
      is(c, v) { st.f.push((r) => (v === null ? r[c] == null : r[c] === v)); return b; },
      in(c, vs) { st.f.push((r) => vs.map(String).includes(String(r[c]))); return b; },
      lte(c, v) { st.f.push((r) => r[c] != null && new Date(r[c]) <= new Date(v)); return b; }, gte(c, v) { st.f.push((r) => r[c] != null && new Date(r[c]) >= new Date(v)); return b; },
      not(c, op, v) { if (op === "is") st.f.push((r) => (v === null ? r[c] != null : r[c] !== v)); return b; },
      or() { return b; },
      order(c, o) { st.ord = [c, !(o && o.ascending === false)]; return b; }, limit(n) { st.lim = n; return b; },
      maybeSingle() { st.single = "maybe"; return b; }, single() { st.single = "one"; return b; },
      insert(p) { st.op = "insert"; st.payload = p; return b; }, update(p) { st.op = "update"; st.payload = p; return b; }, delete() { st.op = "delete"; return b; },
      upsert(p, o) { st.op = "upsert"; st.payload = p; st.onConflict = o && o.onConflict; return b; },
      then(res, rej) { try { res(run()); } catch (e) { rej(e); } },
    };
    const match = (r) => st.f.every((fn) => fn(r));
    function run() {
      const rows = tables[t];
      if (st.op === "insert" || st.op === "upsert") {
        const arr = Array.isArray(st.payload) ? st.payload : [st.payload]; const made = [];
        for (const p of arr) {
          if (st.op === "upsert" && st.onConflict) { const ex = rows.find((r) => st.onConflict.split(",").every((k) => r[k] === p[k])); if (ex) { Object.assign(ex, p); made.push(ex); continue; } }
          if (t === "reminder_deliveries" && rows.some((r) => r.reminder_id === p.reminder_id && String(r.fire_at) === String(p.fire_at) && r.channel === p.channel)) return { data: null, error: { message: "duplicate delivery", code: "23505" } };
          for (const k of ["slug", "endpoint"]) if (p[k] && rows.some((r) => r[k] === p[k])) return { data: null, error: { message: `duplicate key ${k}`, code: "23505" } };
          const row = { ...(t === "reminders" ? { id: crypto.randomUUID(), status: "active", repeat_rule: "none" } : { id: nid(t) }), created_at: new Date().toISOString(), ...(["surprises", "categories", "subcategories", "templates"].includes(t) ? { is_active: true } : {}), ...p }; rows.push(row); made.push(row);
        }
        return { data: st.wantRows ? (st.single ? made[0] : made) : null, error: null };
      }
      if (st.op === "update") { const hit = rows.filter(match); hit.forEach((r) => Object.assign(r, st.payload)); return { data: st.wantRows ? (st.single ? hit[0] || null : hit) : null, error: null }; }
      if (st.op === "delete") { const hit = rows.filter(match); tables[t] = rows.filter((r) => !match(r)); return { data: st.wantRows ? hit : null, error: null }; }
      let out = rows.filter(match);
      if (st.ord) { const [c, asc] = st.ord; out = out.slice().sort((a, b2) => (a[c] > b2[c] ? 1 : a[c] < b2[c] ? -1 : 0) * (asc ? 1 : -1)); } else out = out.slice().reverse();
      if (st.lim != null) out = out.slice(0, st.lim);
      if (st.single) return { data: out[0] || null, error: null };
      return { data: out, error: null };
    }
    return b;
  }
  const mkSession = (u) => { const at = "at-" + crypto.randomBytes(8).toString("hex"), rt = "rt-" + crypto.randomBytes(8).toString("hex"); sessions.set(at, u.id); sessions.set(rt, u.id); return { access_token: at, refresh_token: rt, expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id: u.id, email: u.email } }; };
  const addUser = (email, password, name) => { const u = { id: crypto.randomUUID(), email, password, name }; users.push(u); tables.profiles.push({ id: u.id, email, display_name: name || email.split("@")[0], role: "user" }); return u; };
  const auth = {
    async signUp({ email, password, options }) { if (users.find((u) => u.email === email)) return { data: {}, error: { message: "User already registered" } }; const u = addUser(email, password, options?.data?.full_name); return { data: { user: u, session: fake.confirmEmail ? null : mkSession(u) }, error: null }; },
    async signInWithPassword({ email, password }) { const u = users.find((x) => x.email === email && x.password === password); return u ? { data: { session: mkSession(u), user: u }, error: null } : { data: {}, error: { message: "Invalid login credentials" } }; },
    admin: { async updateUserById(id, attrs) { const u = users.find((x) => x.id === id); if (!u) return { data: null, error: { message: 'no user' } }; if (attrs.password) u.password = attrs.password; return { data: { user: u }, error: null }; } },
    async getUser(token) { const id = sessions.get(token); const u = users.find((x) => x.id === id); return u ? { data: { user: { id: u.id, email: u.email } }, error: null } : { data: {}, error: { message: "invalid jwt" } }; },
    async refreshSession({ refresh_token }) { const id = sessions.get(refresh_token); const u = users.find((x) => x.id === id); return u ? { data: { session: mkSession(u) }, error: null } : { data: {}, error: { message: "bad refresh" } }; },
    async resetPasswordForEmail(email) { fake.log.resets = (fake.log.resets || []); fake.log.resets.push(email); return { data: {}, error: null }; },
    async signInWithOAuth({ options }) { return { data: { url: "https://accounts.google.test/auth?redirect=" + encodeURIComponent(options.redirectTo) }, error: null }; },
    async exchangeCodeForSession(code) { const email = codes.get(code); if (!email) return { data: {}, error: { message: "bad code" } }; let u = users.find((x) => x.email === email) || addUser(email, null, "Google User"); return { data: { session: mkSession(u) }, error: null }; },
  };
  const fake = { from, auth, tables, users, addUser, codes, log, confirmEmail: false, expire(token) { /* force refresh path */ } };
  return fake;
}
function loadApp(fake) {
  const orig = Module._load;
  Module._load = function (req, ...a) {
    if (req === "@supabase/supabase-js") return { createClient: () => fake };
    if (req === "nodemailer") return { createTransport() { return { async sendMail(m) { fake.log.emails.push(m); return { messageId: "x" }; } }; } };
    if (req === "web-push") return { setVapidDetails() {}, async sendNotification(sub, payload) { fake.log.push.push({ sub, payload: JSON.parse(payload) }); if (sub.endpoint.includes("gone")) { const e = new Error("gone"); e.statusCode = 410; throw e; } return { statusCode: 201 }; } };
    return orig.call(this, req, ...a);
  };
  for (const k of Object.keys(require.cache)) if (!k.includes("node_modules") && !k.includes(`${path.sep}test${path.sep}`)) delete require.cache[k];
  return require(path.join(__dirname, "..", "server.js"));
}
function jar() { const c = {}; return { set(r) { for (const s of (r.headers.getSetCookie?.() || [])) { const [kv, ...attrs] = s.split(";"); const i = kv.indexOf("="); const v = kv.slice(i + 1); if (/expires=Thu, 01 Jan 1970/i.test(attrs.join(";")) || v === "") delete c[kv.slice(0, i)]; else c[kv.slice(0, i)] = v; } }, header() { return Object.entries(c).map(([k, v]) => k + "=" + v).join("; "); }, has: (k) => k in c }; }
function client(base, ip) {
  const j = jar();
  const api = { j, async req(method, url, body, headers = {}) {
    const h = { cookie: j.header(), ...(ip ? { "x-forwarded-for": ip } : {}), ...headers }; let payload;
    if (body instanceof FormData) payload = body; else if (body && h["content-type"] === "application/json") payload = JSON.stringify(body); else if (body) { h["content-type"] = "application/x-www-form-urlencoded"; payload = new URLSearchParams(body).toString(); }
    const r = await fetch(base + url, { method, headers: h, body: payload, redirect: "manual" }); j.set(r); return { r, status: r.status, loc: r.headers.get("location"), text: await r.text(), headers: r.headers };
  }, get: (u, h) => api.req("GET", u, null, h), post: (u, b, h) => api.req("POST", u, b, h),
  async csrf(url) { const { text } = await api.get(url); return (text.match(/name="_csrf" value="([^"]+)"/) || [])[1]; } };
  return api;
}
function reporter() { let pass = 0, fail = 0; const ok = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); }; ok.done = () => { console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0); }; return ok; }
module.exports = { setupEnv, seedFromMigrations, makeFake, loadApp, client, reporter };
