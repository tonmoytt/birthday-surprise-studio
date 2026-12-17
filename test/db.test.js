// Tests the SQL migrations + Row Level Security inside a real Postgres engine (PGlite). No network, no secrets.
const { PGlite } = require("@electric-sql/pglite"); const fs = require("fs"), path = require("path");
let pass = 0, fail = 0; const ok = (n, c, x = "") => { c ? pass++ : fail++; console.log((c ? "PASS " : "FAIL ") + n + (c ? "" : "  " + x)); };
(async () => {
  const db = new PGlite();
  await db.exec(`
    create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
    create schema auth;
    create table auth.users (id uuid primary key default gen_random_uuid(), email text, raw_user_meta_data jsonb default '{}'::jsonb);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    grant usage on schema public, auth to anon, authenticated, service_role;
    create table public.birthdays (id bigint generated always as identity primary key, slug text unique, recipient text);
    insert into public.birthdays (slug, recipient) values ('old-1','Old Friend');
    alter table public.birthdays enable row level security;`);
  const dir = path.join(__dirname, "..", "supabase", "migrations");
  for (const f of fs.readdirSync(dir).sort()) { await db.exec(fs.readFileSync(path.join(dir, f), "utf8")); }
  for (const f of fs.readdirSync(dir).sort()) { await db.exec(fs.readFileSync(path.join(dir, f), "utf8")); } // second run = idempotent
  ok("migrations run twice without error (idempotent)", true);
  const q = async (sql, params = []) => (await db.query(sql, params)).rows;
  const as = async (role, uid, fn) => { await db.exec(`set role ${role}; select set_config('request.jwt.claim.sub','${uid || ""}',false);`); try { return await fn(); } finally { await db.exec("reset role"); } };
  const tryq = async (sql, params) => { try { const r = await db.query(sql, params); return { ok: true, rows: r.rows, n: r.affectedRows }; } catch (e) { return { ok: false, err: e.message }; } };

  const [{ n: cats }] = await q("select count(*)::int n from public.categories"); ok("10 categories seeded", cats === 10, cats);
  const subs = await q("select count(*)::int n from public.subcategories where parent_id is null"); ok("level-1 subcategories seeded (>=40)", subs[0].n >= 40, subs[0].n);
  const teach = await q("select s.slug from public.subcategories s join public.subcategories p on p.id=s.parent_id where p.slug='teachers-day' order by s.sort_order"); ok("Teachers' Day has its own styles (not Valentine ones)", teach.map(x => x.slug).join() === "thank-teacher,student-tribute,respect-dua", teach.map(x => x.slug).join());
  const engines = await q("select distinct engine_key from public.templates order by 1"); ok("10 distinct experience engines in templates", engines.length === 10, engines.map(e => e.engine_key).join());
  const bn = await q("select count(*)::int n from public.categories where name_bn is not null and name_bn <> ''"); ok("all categories have Bangla names", bn[0].n === 10);
  ok("legacy birthdays table untouched", (await q("select recipient from public.birthdays"))[0].recipient === "Old Friend");

  const A = (await q("insert into auth.users (email) values ('a@test.dev') returning id"))[0].id, B = (await q("insert into auth.users (email) values ('b@test.dev') returning id"))[0].id, ADM = (await q("insert into auth.users (email) values ('admin@test.dev') returning id"))[0].id;
  ok("profile auto-created on signup (trigger)", (await q("select count(*)::int n from public.profiles"))[0].n === 3);
  await db.query("update public.profiles set role='admin' where id=$1", [ADM]);

  // anon
  await as("anon", null, async () => {
    ok("anon CAN read active categories", (await q("select count(*)::int n from public.categories"))[0].n === 10);
    ok("anon cannot read surprises", !(await tryq("select * from public.surprises")).ok);
    ok("anon cannot read reminders", !(await tryq("select * from public.reminders")).ok);
    ok("anon cannot write categories", !(await tryq("update public.categories set name_en='x'")).ok);
  });
  // A creates data
  await as("authenticated", A, async () => {
    ok("A can create own surprise", (await tryq("insert into public.surprises (slug, owner_id, recipient, engine_key) values ('a-1',$1,'R','eid')", [A])).ok);
    ok("A can create own reminder", (await tryq("insert into public.reminders (owner_id,title,remind_at) values ($1,'Christmas Day','2026-12-25T03:00:00Z')", [A])).ok);
    ok("A cannot create a surprise owned by B", !(await tryq("insert into public.surprises (slug, owner_id, recipient) values ('x-1',$1,'R')", [B])).ok);
    ok("A cannot change own role to admin", !(await tryq("update public.profiles set role='admin' where id=$1", [A])).ok);
    ok("A can rename self", (await tryq("update public.profiles set display_name='Alice' where id=$1", [A])).ok);
    ok("A cannot read reminder_deliveries", !(await tryq("select * from public.reminder_deliveries")).ok);
    ok("A cannot edit the catalogue", (await tryq("update public.categories set name_en='hacked'")).n === 0);
  });
  // B tries to touch A's data
  const aSurprise = (await q("select id from public.surprises where slug='a-1'"))[0].id, aRem = (await q("select id from public.reminders limit 1"))[0].id;
  await as("authenticated", B, async () => {
    ok("B sees none of A's surprises", (await q("select count(*)::int n from public.surprises"))[0].n === 0);
    ok("B sees none of A's reminders", (await q("select count(*)::int n from public.reminders"))[0].n === 0);
    ok("B cannot read A's surprise by id", (await q("select * from public.surprises where id=$1", [aSurprise])).length === 0);
    ok("B cannot update A's surprise", (await tryq("update public.surprises set recipient='pwn' where id=$1", [aSurprise])).n === 0);
    ok("B cannot delete A's reminder", (await tryq("delete from public.reminders where id=$1", [aRem])).n === 0);
    ok("B cannot see A's profile", (await q("select count(*)::int n from public.profiles"))[0].n === 1);
    ok("B cannot hijack: insert reminder for A", !(await tryq("insert into public.reminders (owner_id,title,remind_at) values ($1,'x',now())", [A])).ok);
  });
  ok("A's data intact after B's attacks", (await q("select recipient from public.surprises where id=$1", [aSurprise]))[0].recipient === "R" && (await q("select count(*)::int n from public.reminders"))[0].n === 1);
  await as("authenticated", ADM, async () => {
    ok("admin (by DB role) can read all surprises", (await q("select count(*)::int n from public.surprises"))[0].n === 1);
    ok("admin can edit catalogue", (await tryq("update public.categories set sort_order=sort_order where slug='eid'")).n === 1);
  });
  console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
