const H = require("./helpers"); H.setupEnv({ VAPID_PUBLIC_KEY: "BPublicKeyXXXX", VAPID_PRIVATE_KEY: "privXXXX", SMTP_URL: "smtp://test" }); const ok = H.reporter();
(async () => {
  const fake = H.makeFake(await H.seedFromMigrations()); const app = H.loadApp(fake); const T = fake.tables;
  const server = app.listen(0, async () => {
    const base = "http://127.0.0.1:" + server.address().port; let n = 0; const ip = () => "10.5.0." + ++n;
    async function login(email, name) { const u = fake.addUser(email, "password123", name); const c = H.client(base, ip()); const t = await c.csrf("/login"); await c.post("/login", { _csrf: t, email, password: "password123" }); return { c, u }; }
    const day = (d) => new Date(Date.now() + d * 864e5).toLocaleDateString("en-CA", { timeZone: "Asia/Dhaka" });
    try {
      const guest = H.client(base, ip()); let r = await guest.get("/my-reminders"); ok("guest /my-reminders -> login", r.status === 302 && r.loc.startsWith("/login"));
      r = await guest.post("/api/cron/reminders", {}); ok("cron without secret -> 401", r.status === 401);
      const A = await login("a@t.dev", "Alice"), B = await login("b@t.dev", "Bob");
      r = await A.c.get("/my-reminders"); ok("reminder dashboard loads for user", r.status === 200 && r.text.includes("Add a reminder") && r.text.includes("Enable notifications"));
      let tok = await A.c.csrf("/my-reminders");
      const form = { _csrf: tok, title: "Christmas Day", date: day(10), time: "09:00", timezone: "Asia/Dhaka", occasion_type: "Christmas", repeat_rule: "yearly", note: "Buy gifts", notify_push: "on", notify_email: "on", alarm: "on" };
      r = await A.c.post("/my-reminders", { ...form, _csrf: "bad" }); ok("create without CSRF -> 403", r.status === 403);
      r = await A.c.post("/my-reminders", { ...form, date: day(-3), repeat_rule: "none" }); ok("one-off in the past is rejected", r.status === 200 && r.text.includes("already in the past"));
      r = await A.c.post("/my-reminders", { ...form, timezone: "Mars/Base" }); ok("unknown time zone rejected", r.text.includes("Unknown time zone"));
      r = await A.c.post("/my-reminders", { ...form, title: "" }); ok("empty title rejected", r.text.includes("give the reminder a title"));
      r = await A.c.post("/my-reminders", form); ok("create reminder -> saved", r.status === 302 && T.reminders.length === 1);
      const rem = T.reminders[0]; ok("owner_id is the logged-in user (not taken from the form)", rem.owner_id === A.u.id);
      ok("9:00 Asia/Dhaka stored as 03:00 UTC", new Date(rem.remind_at).toISOString().slice(11, 16) === "03:00");
      ok("next_fire_at scheduled", !!rem.next_fire_at && rem.status === "active");
      r = await A.c.get("/my-reminders"); ok("appears under Upcoming", r.text.includes("Christmas Day") && r.text.includes("Upcoming"));
      r = await B.c.get("/my-reminders"); ok("another user does not see it", !r.text.includes("Buy gifts") && !r.text.includes("Xmas"));
      const tb = await B.c.csrf("/my-reminders");
      r = await B.c.post(`/my-reminders/${rem.id}/delete`, { _csrf: tb }); ok("other user cannot delete it", T.reminders.length === 1);
      r = await B.c.post(`/my-reminders/${rem.id}/edit`, { ...form, _csrf: tb, title: "pwned" }); ok("other user cannot edit it (404)", r.status === 404 && rem.title === "Christmas Day");
      r = await B.c.get(`/my-reminders/${rem.id}.ics`); ok("other user cannot download its .ics", r.status === 404);
      r = await A.c.get(`/my-reminders/${rem.id}.ics`); ok(".ics has event, yearly repeat and alarms", r.status === 200 && /BEGIN:VEVENT/.test(r.text) && /RRULE:FREQ=YEARLY/.test(r.text) && /BEGIN:VALARM/.test(r.text) && /SUMMARY:Christmas Day/.test(r.text) && /text\/calendar/.test(r.headers.get("content-type")));
      r = await A.c.post(`/my-reminders/${rem.id}/edit`, { ...form, _csrf: tok, title: "Xmas morning" }); ok("edit works", r.status === 302 && rem.title === "Xmas morning");
      r = await A.c.post(`/my-reminders/${rem.id}/toggle`, { _csrf: tok, field: "status" }); ok("pause", rem.status === "disabled");
      r = await A.c.post(`/my-reminders/${rem.id}/toggle`, { _csrf: tok, field: "status" }); ok("resume re-schedules", rem.status === "active" && !!rem.next_fire_at);
      r = await A.c.post(`/my-reminders/${rem.id}/toggle`, { _csrf: tok, field: "alarm" }); ok("alarm switch toggles", rem.alarm === false); await A.c.post(`/my-reminders/${rem.id}/toggle`, { _csrf: tok, field: "alarm" });
      // push subscription
      const jh = { "content-type": "application/json", "x-csrf-token": tok };
      r = await A.c.post("/api/push/subscribe", { endpoint: "http://insecure", keys: {} }, jh); ok("bad subscription rejected", r.status === 400);
      r = await A.c.post("/api/push/subscribe", { endpoint: "https://push.test/alive", keys: { p256dh: "p", auth: "a" } }, jh); ok("subscription stored for the user", r.status === 200 && T.push_subscriptions.some((s) => s.owner_id === A.u.id));
      await A.c.post("/api/push/subscribe", { endpoint: "https://push.test/gone", keys: { p256dh: "p", auth: "a" } }, jh);
      r = await A.c.post("/api/push/test", {}, jh); ok("test push reaches the device", JSON.parse(r.text).ok === true && fake.log.push.some((p) => p.payload.title.includes("Test")));
      // ---- scheduler ----
      const soon = (extra) => ({ id: require("crypto").randomUUID(), owner_id: A.u.id, title: "Due now", note: "n", occasion_type: "Custom", remind_at: new Date(Date.now() - 6e4).toISOString(), timezone: "Asia/Dhaka", repeat_rule: "none", notify_push: true, notify_email: true, alarm: true, status: "active", next_fire_at: new Date(Date.now() - 6e4).toISOString(), ...extra });
      await A.c.post("/api/push/subscribe", { endpoint: "https://push.test/gone2", keys: { p256dh: "p", auth: "a" } }, jh);
      const one = soon({}), yearly = soon({ title: "Yearly due", repeat_rule: "yearly" }); T.reminders.push(one, yearly); fake.log.push.length = 0;
      const cron = { authorization: "Bearer cron-secret-123" };
      r = await guest.req("GET", "/api/cron/reminders", null, { authorization: "Bearer wrong" }); ok("cron with wrong secret -> 401", r.status === 401);
      r = await guest.req("GET", "/api/cron/reminders", null, cron); const run1 = JSON.parse(r.text);
      ok("cron delivers due reminders (push + email + in-app)", r.status === 200 && run1.due === 2 && fake.log.emails.length === 2 && T.notifications.length === 2, JSON.stringify(run1));
      ok("expired subscription (410) is removed", !T.push_subscriptions.some((s) => s.endpoint.includes("gone")) && run1.expiredSubs >= 1);
      ok("one-off becomes done; yearly moves to next year", one.status === "done" && one.next_fire_at === null && yearly.status === "active" && new Date(yearly.next_fire_at) > new Date());
      const pushed = fake.log.push.length; r = await guest.req("GET", "/api/cron/reminders", null, cron);
      ok("second cron run sends NOTHING again (no duplicates)", JSON.parse(r.text).due === 0 && fake.log.push.length === pushed && fake.log.emails.length === 2);
      const dup = soon({ title: "Race" }); T.reminders.push(dup); const [x, y] = await Promise.all([guest.req("GET", "/api/cron/reminders", null, cron), guest.req("GET", "/api/cron/reminders", null, cron)]);
      ok("two simultaneous cron runs still deliver once", fake.log.emails.filter((m) => /Race/.test(m.subject)).length === 1, String(fake.log.emails.filter((m) => /Race/.test(m.subject)).length));
      // ---- notification buttons (signed token) ----
      const p = fake.log.push.find((q) => q.payload.id === one.id).payload;
      r = await guest.post("/r/snooze", { id: one.id, t: "forged" }, { "content-type": "application/json" }); ok("forged snooze token -> 403", r.status === 403);
      r = await guest.post("/r/dismiss", { id: one.id, t: p.snooze.t }, { "content-type": "application/json" }); ok("token for another action is refused", r.status === 403);
      r = await guest.post("/r/snooze", p.snooze, { "content-type": "application/json" }); ok("valid snooze token reschedules +10 min", r.status === 200 && one.status === "active" && Math.abs(new Date(one.next_fire_at) - Date.now() - 600000) < 5000);
      r = await guest.post("/r/dismiss", p.dismiss, { "content-type": "application/json" }); ok("dismiss cancels the snooze (one-off -> done)", r.status === 200 && one.status === "done");
      r = await A.c.post(`/my-reminders/${rem.id}/snooze`, { minutes: "15" }, { "x-csrf-token": tok, accept: "application/json" }).catch(() => ({})); 
      r = await A.c.post(`/my-reminders/${rem.id}/delete`, { _csrf: tok }); ok("owner can delete", !T.reminders.some((q) => q.id === rem.id));
      r = await A.c.get("/my-reminders"); ok("history lists completed reminders", r.text.includes("History") && r.text.includes("Due now"));
      r = await guest.get("/sw.js"); ok("service worker served (no-cache)", r.status === 200 && /addEventListener\('push'/.test(r.text) && /no-cache/.test(r.headers.get("cache-control")));
      r = await guest.get("/icons/icon-512.png"); ok("PWA icons served", r.status === 200);
    } catch (e) { console.log("ERROR", e); process.exit(1); }
    server.close(); ok.done();
  });
})();
