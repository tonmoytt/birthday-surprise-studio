// End-to-end: guest (device) creation, ownership, claiming on login, unlock, admin dashboard / catalogue / users.
const H = require("./helpers"); H.setupEnv(); const ok = H.reporter();
const UA_PHONE = "Mozilla/5.0 (Linux; Android 13; SM-G991B) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const UA_PC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0";
(async () => {
  const seed = await H.seedFromMigrations(); const fake = H.makeFake(seed); const app = H.loadApp(fake); const T = fake.tables;
  const server = app.listen(0, async () => {
    const base = "http://127.0.0.1:" + server.address().port; let n = 0; const ip = () => "10.6.0." + ++n;
    const mk = (ua) => { const c = H.client(base, ip()); const g = c.get, p = c.post; c.get = (u, h) => g(u, { "user-agent": ua, ...h }); c.post = (u, b, h) => p(u, b, { "user-agent": ua, ...h }); return c; };
    try {
      const phone = mk(UA_PHONE), pc = mk(UA_PC);
      // ---------- guest creates a wish (no login) ----------
      let r = await phone.get("/create/eid-funny"); ok("create form opens for a guest", r.status === 200 && r.text.includes("Eid greeting") && r.text.includes("ঈদের শুভেচ্ছা"));
      let tok = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
      const body = { _csrf: tok, recipient: "Nusrat", sender: "Tanvir", unlock_code: "4321", f_intro: "Eid greeting </script><script>window.__x=1</script>", f_dua: "Dua text", f_wishes_1: "wish one", f_message: "PRIVATE-MESSAGE",
        media_photos: JSON.stringify([{ url: "https://res.cloudinary.com/democloud/image/upload/v1/p.jpg" }, { url: "https://evil.test/x.jpg" }]) };
      r = await phone.post("/create/eid-funny", { ...body, recipient: "" }); ok("recipient is required", r.status === 400 && r.text.includes("recipient"));
      r = await phone.post("/create/eid-funny", { ...body, _csrf: "bad" }); ok("create without CSRF -> 403", r.status === 403);
      r = await phone.post("/preview/eid-funny", body); ok("preview renders the real experience, nothing saved", r.status === 200 && r.text.includes("Eid") && T.surprises.length === 0);
      r = await phone.post("/create/eid-funny", body); ok("guest can create -> share page", r.status === 302 && /^\/s\/[^/]+\/share$/.test(r.loc), r.status + " " + r.loc);
      const w = T.surprises[0]; ok("wish tied to the device, no account", !w.owner_id && !!w.device_id && w.engine_key === "eid");
      ok("device label detected (Android model + browser)", w.device_label === "Android SM-G991B · Chrome" || /Android.*Chrome/.test(w.device_label), w.device_label);
      ok("only our Cloudinary photos stored", w.media.photos.length === 1);
      r = await phone.get(r.loc); ok("share page shows link + WhatsApp + edit", r.status === 200 && r.text.includes("/s/" + w.slug) && r.text.includes("wa.me"));
      r = await mk(UA_PC).get("/s/" + w.slug + "/share"); ok("another device cannot open the owner share page (404)", r.status === 404);
      // ---------- recipient opens the link ----------
      const rec = mk(UA_PC); r = await rec.get("/s/" + w.slug); const tr = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
      ok("secret-code wish is locked and leaks nothing", r.status === 200 && r.text.includes("secret code") && !r.text.includes("PRIVATE-MESSAGE") && !r.text.includes("4321"));
      r = await rec.post("/s/" + w.slug + "/unlock", { _csrf: tr, code: "0000" }); ok("wrong code -> 401", r.status === 401);
      await rec.post("/s/" + w.slug + "/unlock", { _csrf: tr, code: "4321" }); r = await rec.get("/s/" + w.slug);
      ok("right code opens the Eid experience", r.text.includes("PRIVATE-MESSAGE") && r.text.includes("Eid Mubarak"));
      ok("XSS in user text is neutralised", !r.text.includes("</script><script>window.__x") );
      // ---------- ownership ----------
      r = await phone.get("/my-experiences"); ok("device sees its own wish in My Wishes", r.status === 200 && r.text.includes("Nusrat"));
      r = await pc.get("/my-experiences"); ok("a different device does NOT see it", r.status === 200 && !r.text.includes("Nusrat"));
      r = await pc.get("/edit/" + w.slug); ok("a different device cannot open edit (404)", r.status === 404);
      r = await pc.post("/wishes/" + w.slug + "/delete", { _csrf: await pc.csrf("/create/eid-funny") }); ok("a different device cannot delete it", r.status === 404 && T.surprises.length === 1);
      r = await phone.get("/edit/" + w.slug); tok = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1]; ok("owner can open edit with values filled", r.status === 200 && r.text.includes("Nusrat"));
      r = await phone.post("/edit/" + w.slug, { ...body, _csrf: tok, recipient: "Nusrat J", f_message: "EDITED" }); ok("owner can edit", r.status === 302 && T.surprises[0].recipient === "Nusrat J" && T.surprises[0].content.message === "EDITED");
      // ---------- claim on login ----------
      const u = fake.addUser("tan@t.dev", "password123", "Tanvir"); let t2 = await phone.csrf("/login");
      r = await phone.post("/login", { _csrf: t2, email: "tan@t.dev", password: "password123" }); ok("logging in claims this device's wishes", T.surprises[0].owner_id === u.id);
      r = await phone.get("/my-experiences"); ok("wish now listed under the account", r.text.includes("Nusrat J"));
      const fresh = mk(UA_PHONE); const f2 = fake.addUser("other@t.dev", "password123", "Other"); const t3 = await fresh.csrf("/login"); await fresh.post("/login", { _csrf: t3, email: "other@t.dev", password: "password123" });
      r = await fresh.get("/my-experiences"); ok("another account does not see it", !r.text.includes("Nusrat"));
      r = await fresh.get("/edit/" + w.slug); ok("another account cannot edit it", r.status === 404);
      r = await phone.get("/upload-signature?kind=image"); ok("upload signature available to creators", r.status === 200 && /^[a-f0-9]{40}$/.test(JSON.parse(r.text).signature));
      // second wish by a guest on the PC (so admin sees device label)
      r = await pc.get("/create/anniversary-first"); tok = (r.text.match(/name="_csrf" value="([^"]+)"/) || [])[1];
      await pc.post("/create/anniversary-first", { _csrf: tok, recipient: "Mim", f_years: "1st", f_letter: "love", unlock_code: "9999" }); ok("anniversary wish created by a guest PC", T.surprises.length === 2);
      // ---------- admin ----------
      const guest = mk(UA_PC); r = await guest.get("/admin/categories"); ok("guest cannot open admin catalogue", r.status === 302 && r.loc === "/admin/login");
      r = await phone.get("/admin"); ok("normal user gets 403 on /admin", r.status === 403);
      r = await phone.get("/admin/users"); ok("normal user cannot see users list", r.status === 403);
      r = await phone.post("/admin/users/" + u.id + "/role", { _csrf: tok, role: "admin" }); ok("normal user cannot promote self", r.status === 403 || r.status === 302 && r.loc === "/admin/login");
      const boss = fake.addUser("boss@t.dev", "bosspass123", "Boss"); T.profiles.find((p) => p.id === boss.id).role = "admin"; const adm = mk(UA_PC); const t4 = await adm.csrf("/login"); await adm.post("/login", { _csrf: t4, email: "boss@t.dev", password: "bosspass123" });
      T.birthdays.push({ id: 7, slug: "old-friend-abc", recipient: "Old Friend", unlock_code: "1111", photos: [], balloon_messages: [], created_at: "2026-01-01T00:00:00Z" });
      r = await adm.get("/admin"); ok("admin dashboard lists ALL wishes (new + classic)", r.status === 200 && r.text.includes("Nusrat J") && r.text.includes("Mim") && r.text.includes("Old Friend"));
      ok("dashboard shows secret codes, links and creator/device", r.text.includes("4321") && r.text.includes("9999") && r.text.includes("1111") && r.text.includes("/s/" + w.slug) && r.text.includes("/b/old-friend-abc") && r.text.includes("Guest device: Windows · Edge") && r.text.includes("Account: tan@t.dev"));
      ok("dashboard shows stats and per-category counts", r.text.includes("Total wishes") && r.text.includes("Eid Mubarak Wishes") && r.text.includes("Templates active"));
      ok("normal /s pages show NO admin-review wording to recipients", !(await mk(UA_PC).get("/s/" + T.surprises[1].slug)).text.includes("admin"));
      r = await adm.get("/s/" + T.surprises[1].slug); ok("admin can open a code-locked wish without the code", r.status === 200 && r.text.includes("love"));
      let ta = await adm.csrf("/admin/categories");
      r = await adm.get("/admin/categories"); ok("category manager lists 10 seeded categories (EN+BN)", r.status === 200 && r.text.includes("জন্মদিনের শুভেচ্ছা") && (r.text.match(/class="adm-row/g) || []).length === 10);
      r = await adm.post("/admin/categories", { _csrf: ta, slug: "ramadan-special", name_en: "Ramadan Special", name_bn: "রমজান স্পেশাল", icon: "🌙", theme: "{}", is_active: "on" }); ok("create category", r.status === 302 && r.loc.includes("ok=") && T.categories.some((c) => c.slug === "ramadan-special"));
      r = await adm.post("/admin/categories", { _csrf: ta, slug: "BAD SLUG", name_en: "x", name_bn: "x", theme: "{}" }); ok("bad slug rejected", r.loc.includes("err="));
      r = await adm.post("/admin/categories", { _csrf: ta, slug: "ramadan-special", name_en: "dup", name_bn: "dup", theme: "{}" }); ok("duplicate slug rejected", r.loc.includes("err="));
      r = await adm.post("/admin/categories", { _csrf: ta, slug: "bad-json", name_en: "x", name_bn: "x", theme: "{oops" }); ok("invalid JSON rejected", r.loc.includes("err="));
      const nc = T.categories.find((c) => c.slug === "ramadan-special"); const before = nc.sort_order;
      r = await adm.post("/admin/categories/" + nc.id, { _csrf: ta, slug: "ramadan-special", name_en: "Ramadan Specials", name_bn: "রমজান", theme: "{}", is_active: "on" }); ok("edit category", T.categories.find((c) => c.id === nc.id).name_en === "Ramadan Specials");
      r = await adm.post("/admin/categories/" + nc.id + "/move", { _csrf: ta, dir: "up" }); ok("reorder moves it up", T.categories.find((c) => c.id === nc.id).sort_order < before);
      r = await adm.post("/admin/categories/" + nc.id + "/toggle", { _csrf: ta }); ok("disable hides it from the public site", T.categories.find((c) => c.id === nc.id).is_active === false && !(await mk(UA_PC).get("/explore")).text.includes("Ramadan Specials"));
      await adm.post("/admin/categories/" + nc.id + "/toggle", { _csrf: ta }); ok("enable shows it again", (await mk(UA_PC).get("/explore")).text.includes("Ramadan Specials"));
      const eidCat = T.categories.find((c) => c.slug === "eid"); r = await adm.post("/admin/categories/" + eidCat.id + "/delete", { _csrf: ta }); ok("category with wishes cannot be deleted (disable instead)", r.loc.includes("err=") && T.categories.some((c) => c.id === eidCat.id));
      r = await adm.post("/admin/categories/" + nc.id + "/delete", { _csrf: ta }); ok("unused category can be deleted", !T.categories.some((c) => c.id === nc.id));
      r = await adm.get("/admin/templates"); ok("template manager lists templates with preview links", r.status === 200 && r.text.includes("/demo/birthday-funny") && r.text.includes("engine_key"));
      r = await adm.post("/admin/templates", { _csrf: ta, slug: "eid-gold", name_en: "Eid Gold", name_bn: "ঈদ গোল্ড", category_id: String(eidCat.id), subcategory_id: "", engine_key: "eid", theme: '{"variant":"gold"}', sections: "[]", animation: "{}", is_active: "on" }); ok("create template", r.loc.includes("ok=") && T.templates.some((t) => t.slug === "eid-gold"));
      r = await adm.post("/admin/templates", { _csrf: ta, slug: "bad-engine", name_en: "x", category_id: String(eidCat.id), engine_key: "nope", theme: "{}", sections: "[]", animation: "{}" }); ok("unknown engine rejected", r.loc.includes("err="));
      r = await mk(UA_PC).get("/c/eid"); ok("new template can be used publicly right away (create form)", (await mk(UA_PC).get("/create/eid-gold")).status === 200);
      r = await adm.get("/admin/subcategories"); ok("subcategory manager works", r.status === 200 && r.text.includes("Funny Birthday Wishes"));
      r = await adm.get("/admin/users"); ok("users list shows roles", r.status === 200 && r.text.includes("boss@t.dev") && r.text.includes("Make admin"));
      r = await adm.post("/admin/users/" + u.id + "/role", { _csrf: ta, role: "admin" }); ok("admin can promote a user", T.profiles.find((p) => p.id === u.id).role === "admin");
      r = await adm.post("/admin/users/" + boss.id + "/role", { _csrf: ta, role: "user" }); ok("admin cannot demote themselves", T.profiles.find((p) => p.id === boss.id).role === "admin");
      r = await adm.post("/admin/wishes/" + T.surprises[1].id + "/delete", { _csrf: "bad" }); ok("admin delete needs CSRF", r.status === 403);
      r = await adm.post("/admin/wishes/" + T.surprises[1].id + "/delete", { _csrf: ta }); ok("admin can delete any wish", T.surprises.length === 1);
      r = await adm.get("/admin/new"); ok("classic birthday editor still available to admin", r.status === 200);
    } catch (e) { console.log("ERROR", e); process.exit(1); }
    server.close(); ok.done();
  });
})();
