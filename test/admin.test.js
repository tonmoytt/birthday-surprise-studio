// Legacy birthday studio + admin (Step 1 behaviours must keep working).
const H = require("./helpers"); H.setupEnv(); const ok = H.reporter();
(async () => {
  const fake = H.makeFake(await H.seedFromMigrations()); const app = H.loadApp(fake); const T = fake.tables;
  const server = app.listen(0, async () => {
    const base = "http://127.0.0.1:" + server.address().port; let n = 100; const ip = () => "10.1.0." + ++n;
    try {
      const guest = H.client(base, ip());
      let r = await guest.get("/admin"); ok("/admin without login redirects to login", r.status === 302 && r.loc === "/admin/login");
      let t0 = await guest.csrf("/admin/login"); ok("admin login page carries CSRF token", !!t0);
      r = await guest.post("/admin/login", { username: "admin", password: "Str0ng-Test-Pass-9271" }); ok("admin login without CSRF -> 403", r.status === 403);
      r = await guest.post("/admin/login", { _csrf: t0, username: "admin", password: "wrong" }); ok("wrong admin password -> 401", r.status === 401);
      const brute = H.client(base, "10.1.9.9"); const tb = await brute.csrf("/admin/login"); let last;
      for (let i = 0; i < 6; i++) last = await brute.post("/admin/login", { _csrf: tb, username: "admin", password: "bad" + i });
      ok("admin login rate-limited after repeated failures (429)", last.status === 429);
      const a = H.client(base, ip()); const ta = await a.csrf("/admin/login");
      r = await a.post("/admin/login", { _csrf: ta, username: "admin", password: "Str0ng-Test-Pass-9271" }); ok("correct admin credentials -> /admin", r.status === 302 && r.loc === "/admin");
      r = await a.get("/admin"); ok("admin dashboard loads", r.status === 200 && r.text.includes("Surprise dashboard"));
      const tok = await a.csrf("/admin/new");
      const evil = "</script><script>window.__pwned=1</script>";
      const form = { _csrf: tok, recipient: "Megh", sender: "Me", letter: "Letter " + evil, intro: "hello", balloon_message_1: evil, gift_message: "gift", cloudinary_photos: JSON.stringify([{ url: "https://res.cloudinary.com/democloud/image/upload/v1/a.jpg" }, { url: "https://evil.example/x.jpg" }, { url: "https://res.cloudinary.com/othercloud/image/upload/v1/b.jpg" }]) };
      r = await a.post("/admin/new", { ...form, _csrf: "bad" }); ok("create without CSRF rejected", r.status === 403);
      r = await a.post("/admin/new", form); ok("create legacy birthday works", r.status === 302); const row = T.birthdays[0];
      ok("only our Cloudinary photos kept", row.photos.length === 1 && row.photos[0].url.includes("/democloud/"));
      r = await a.get("/admin/cloudinary-signature?kind=image"); const sig = JSON.parse(r.text); ok("signature endpoint signs formats", r.status === 200 && /^[a-f0-9]{40}$/.test(sig.signature));
      r = await a.get("/admin/cloudinary-signature?kind=exe"); ok("unknown upload kind -> 400", r.status === 400);
      r = await guest.get("/admin/cloudinary-signature?kind=image"); ok("signature requires admin", r.status === 302);
      r = await H.client(base, ip()).get("/b/" + row.slug); ok("/b/:slug (old links) still render", r.status === 200 && r.text.includes("Happy Birthday"));
      ok("XSS break-out neutralised", !r.text.includes("</script><script>window.__pwned") && r.text.includes("\\u003c/script\\u003e"));
      r = await a.post("/admin/" + row.id + "/edit", { _csrf: tok, recipient: "Megh", letter: "TOP-SECRET-LETTER", unlock_code: "1234" }); ok("edit works", r.status === 302);
      const v = H.client(base, ip()); r = await v.get("/b/" + row.slug); const tv = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
      ok("locked page leaks neither letter nor code", !r.text.includes("TOP-SECRET-LETTER") && !r.text.includes("1234"));
      r = await v.post("/b/" + row.slug + "/unlock", { _csrf: tv, code: "0000" }); ok("wrong unlock code -> 401", r.status === 401);
      r = await v.post("/b/" + row.slug + "/unlock", { _csrf: tv, code: "1234" }); r = await v.get("/b/" + row.slug); ok("right code unlocks for that visitor only", r.text.includes("TOP-SECRET-LETTER") && !(await H.client(base, ip()).get("/b/" + row.slug)).text.includes("TOP-SECRET-LETTER"));
      r = await a.post("/admin/" + row.id + "/edit", { _csrf: tok, recipient: "  " }); ok("edit with empty recipient -> 400", r.status === 400);
      r = await a.get("/admin/abc/edit"); ok("non-numeric id -> 404", r.status === 404);
      r = await a.post("/admin/" + row.id + "/delete", {}); ok("delete without CSRF rejected", r.status === 403 && T.birthdays.length === 1);
      r = await a.post("/admin/" + row.id + "/delete", { _csrf: tok }); ok("delete with CSRF works", T.birthdays.length === 0);
    } catch (e) { console.log("ERROR", e); process.exit(1); }
    server.close(); ok.done();
  });
})();
