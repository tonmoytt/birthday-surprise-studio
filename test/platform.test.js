const H = require("./helpers"); H.setupEnv(); const ok = H.reporter();
(async () => {
  const seed = await H.seedFromMigrations(); const fake = H.makeFake(seed); const app = H.loadApp(fake);
  const server = app.listen(0, async () => {
    const base = "http://127.0.0.1:" + server.address().port; let n = 0; const ip = () => "10.0.0." + ++n;
    try {
      const g = H.client(base, ip());
      // ---------- public site ----------
      let r = await g.get("/");
      ok("public homepage renders (not the admin panel)", r.status === 200 && r.text.includes("Every occasion") && !r.text.includes("Open Admin Studio"));
      ok("homepage lists all 10 categories from the database", ["Birthday Wishes", "Eid Mubarak Wishes", "Get Well Soon &amp; Encouragement", "জন্মদিনের শুভেচ্ছা"].every((s) => r.text.includes(s)));
      ok("guest sees Log in / Sign up", r.text.includes("/login") && r.text.includes("/register"));
      ok("homepage has footer admin-review notice", r.text.includes("reviewed by the site admin"));
      r = await g.get("/c/birthday"); ok("category page shows 4 subcategories with Bangla", r.status === 200 && r.text.includes("Funny Birthday Wishes") && r.text.includes("মজার জন্মদিনের শুভেচ্ছা") && r.text.includes("Dua &amp; Blessings"));
      r = await g.get("/c/birthday/funny"); ok("subcategory page shows its template(s)", r.status === 200 && r.text.includes("/create/birthday-funny"));
      r = await g.get("/c/special-day/teachers-day"); ok("Special Day > Teachers' Day shows teacher styles only", r.text.includes("Thank You Teacher") && !r.text.includes("Valentine") && !r.text.includes("Thank You Mom"));
      r = await g.get("/c/special-day/teachers-day/thank-teacher"); ok("style page lists templates", r.status === 200 && r.text.includes("/create/special-day-thank-teacher"));
      r = await g.get("/c/nope"); ok("unknown category -> custom 404", r.status === 404 && r.text.includes("html"));
      r = await g.get("/privacy"); ok("privacy page discloses admin review", r.text.includes("administrator can view wishes"));
      r = await g.get("/manifest.webmanifest"); ok("PWA manifest served", r.status === 200 && r.text.includes("Surprise Studio"));
      // ---------- route protection ----------
      r = await g.get("/dashboard"); ok("guest /dashboard -> redirect to login", r.status === 302 && r.loc.startsWith("/login"));
      r = await g.get("/admin"); ok("guest /admin -> redirect to admin login", r.status === 302 && r.loc === "/admin/login");
      // ---------- register / login ----------
      const u1 = H.client(base, ip()); let t = await u1.csrf("/register");
      r = await u1.post("/register", { _csrf: t, email: "alice@test.dev", password: "short", name: "Alice" }); ok("weak password rejected", r.status === 400);
      r = await u1.post("/register", { _csrf: "bad", email: "alice@test.dev", password: "password123" }); ok("register without CSRF -> 403", r.status === 403);
      r = await u1.post("/register", { _csrf: t, email: "alice@test.dev", password: "password123", name: "Alice" }); ok("register (email confirm off) logs in -> /dashboard", r.status === 302 && r.loc === "/dashboard", r.status + " " + r.loc);
      ok("account + profile row created with role 'user'", fake.tables.profiles.find((p) => p.email === "alice@test.dev")?.role === "user");
      r = await u1.get("/login"); ok("logged-in user visiting /login is redirected to dashboard", r.status === 302 && r.loc === "/dashboard");
      r = await u1.get("/admin"); ok("normal user cannot open /admin (403)", r.status === 403 && r.text.includes("admin"));
      r = await u1.get("/admin/new"); ok("normal user cannot open admin editor", r.status === 403);
      const aliceTok = u1.j.header(); ok("auth tokens are not exposed in cookies (only session id)", !/at-|rt-/.test(aliceTok));
      // logout
      t = await u1.csrf("/"); r = await u1.post("/logout", { _csrf: t }); r = await u1.get("/dashboard"); ok("logout ends session", r.status === 302 && r.loc.startsWith("/login"));
      // email login
      const u2 = H.client(base, ip()); t = await u2.csrf("/login");
      ok("login form accepts admin usernames as well as email addresses", (await u2.get("/login")).text.includes("Email or admin username"));
      const adminNameClient = H.client(base, ip()); const adminNameCsrf = await adminNameClient.csrf("/login");
      r = await adminNameClient.post("/login", { _csrf: adminNameCsrf, email: "admin", password: process.env.ADMIN_PASSWORD }); ok("configured admin username logs in from shared login page", r.status === 302 && r.loc === "/admin", r.status + " " + r.loc);
      r = await u2.post("/login", { _csrf: t, email: "alice@test.dev", password: "wrong" }); ok("wrong password -> 401", r.status === 401);
      r = await u2.post("/login", { _csrf: t, email: "alice@test.dev", password: "password123", next: "/explore" }); ok("login honours safe ?next", r.status === 302 && r.loc === "/explore", r.loc);
      t = await u2.csrf("/login"); const bad = H.client(base, ip()); const tb = await bad.csrf("/login");
      r = await bad.post("/login", { _csrf: tb, email: "alice@test.dev", password: "password123", next: "//evil.com" }); ok("open-redirect via next is blocked", r.status === 302 && r.loc === "/dashboard", r.loc);
      // google
      const gg = H.client(base, ip()); r = await gg.get("/auth/google"); ok("Google login redirects to provider", r.status === 302 && r.loc.startsWith("https://accounts.google.test/"));
      fake.codes.set("goodcode", "alice@test.dev");
      r = await gg.get("/auth/callback?code=goodcode"); ok("Google callback with same verified email links to the SAME account (no duplicate)", r.status === 302 && fake.users.filter((u) => u.email === "alice@test.dev").length === 1 && fake.tables.profiles.filter((p) => p.email === "alice@test.dev").length === 1);
      r = await gg.get("/auth/callback?code=forged"); ok("forged Google code rejected", r.status === 400);
      // admin by DB role
      const adm = fake.addUser("boss@test.dev", "bosspass123", "Boss"); fake.tables.profiles.find((p) => p.id === adm.id).role = "admin";
      const ac = H.client(base, ip()); t = await ac.csrf("/login"); r = await ac.post("/login", { _csrf: t, email: "boss@test.dev", password: "bosspass123" }); ok("admin-role user logs in -> /admin", r.status === 302 && r.loc === "/admin");
      r = await ac.get("/admin"); ok("admin-role user can open admin dashboard", r.status === 200 && r.text.includes("Surprise dashboard"));
      // privilege tampering
      r = await u2.req("POST", "/settings", { _csrf: await u2.csrf("/dashboard"), role: "admin" }).catch(() => ({})); r = await u2.get("/admin"); ok("cannot become admin by sending role=admin", r.status === 403);
      // role revoked in DB takes effect immediately for /admin
      fake.tables.profiles.find((p) => p.id === adm.id).role = "user"; r = await ac.get("/admin"); ok("revoked admin loses /admin access immediately", r.status === 403);
      // forgot password
      { const fp = H.client(base, ip()); let tt = await fp.csrf("/forgot"); let rr = await fp.post("/forgot", { _csrf: tt, email: "alice@test.dev" }); ok("forgot password sends a reset (same answer for any email)", rr.status === 200 && rr.text.includes("reset link is on its way") && (fake.log.resets || []).includes("alice@test.dev"));
        rr = await fp.post("/forgot", { _csrf: tt, email: "nobody@test.dev" }); ok("unknown email gets the identical answer (no account leak)", rr.status === 200 && rr.text.includes("reset link is on its way"));
        rr = await fp.post("/forgot", { _csrf: "bad", email: "a@b.co" }); ok("forgot without CSRF -> 403", rr.status === 403); }
    } catch (e) { console.log("ERROR", e); process.exit(1); }
    server.close(); ok.done();
  });
})();
