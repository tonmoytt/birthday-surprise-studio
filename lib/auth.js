// Login / register / Google / logout. Uses Supabase Auth (one system, no duplicate accounts).
const express = require("express");
const { admin, anon, clip, safeNext, siteUrl, isBlocked, recordFailure, csrfCheck, pickSession, getDeviceId, loadProfile, safeEqual } = require("./core");
const router = express.Router();

const sessionStorage = (req) => { req.session.sbAuth = req.session.sbAuth || {}; return {
  getItem: (k) => (k in req.session.sbAuth ? req.session.sbAuth[k] : null),
  setItem: (k, v) => { req.session.sbAuth[k] = v; }, removeItem: (k) => { delete req.session.sbAuth[k]; } }; };

async function claimDeviceWishes(req, userId) { // wishes made as a guest on this device now belong to the account
  const dev = getDeviceId(req); if (!dev) return;
  await admin.from("surprises").update({ owner_id: userId }).eq("device_id", dev).is("owner_id", null);
}
function startSession(req, res, session, next) {
  const nextUrl = safeNext(req.session.nextUrl || req.body?.next || req.query?.next);
  req.session.regenerate(async (err) => {
    if (err) return res.status(500).send("Could not start your session.");
    try {
      req.session.sb = pickSession(session);
      const userId = session.user && session.user.id; if (userId) await claimDeviceWishes(req, userId);
      const prof = userId ? await loadProfile(userId) : {};
      const dest = nextUrl || (prof.role === "admin" ? "/admin" : "/dashboard");
      req.session.save(() => res.redirect(dest));
    } catch (e) { next(e); }
  });
}
router.use(["/login", "/register", "/logout", "/auth", "/forgot"], csrfCheck);
router.get("/login", (req, res) => (req.user ? res.redirect(req.user.role === "admin" ? "/admin" : "/dashboard") : res.render("auth/login", { error: "", next: safeNext(req.query.next), notice: req.query.registered ? "Account created. Please log in." : "" })));
router.get("/register", (req, res) => (req.user ? res.redirect("/dashboard") : res.render("auth/register", { error: "", next: safeNext(req.query.next) })));

router.post("/login", async (req, res, next) => {
  try {
    const identity = clip(req.body.email, 254); const email = identity.toLowerCase(); const password = String(req.body.password || "");
    const key = `ulogin:${req.ip}`;
    if (isBlocked(key, 10, 15 * 60 * 1000)) return res.status(429).render("auth/login", { error: "Too many attempts. Please wait 15 minutes.", next: "", notice: "" });
    // The site-owner admin may use their configured username here; regular accounts still use email.
    if (!identity.includes("@")) {
      const adminUser = process.env.ADMIN_USER || "admin";
      const adminPass = process.env.ADMIN_PASSWORD || "";
      const weakAdminPasswords = new Set(["change-this-to-a-strong-password", "ChangeThisPassword123!", "admin", "password", "12345678"]);
      if (adminPass && !(process.env.NODE_ENV === "production" && weakAdminPasswords.has(adminPass)) && safeEqual(identity, adminUser) && safeEqual(password, adminPass)) {
        return req.session.regenerate((err) => {
          if (err) return res.status(500).send("Could not start your admin session.");
          req.session.admin = true;
          req.session.save((saveErr) => saveErr ? res.status(500).send("Could not save your admin session.") : res.redirect("/admin"));
        });
      }
      recordFailure(key);
      return res.status(401).render("auth/login", { error: "Username or password is incorrect.", next: safeNext(req.body.next), notice: "" });
    }
    const { data, error } = await anon().auth.signInWithPassword({ email, password });
    if (error || !data || !data.session) { recordFailure(key); return res.status(401).render("auth/login", { error: "Email or password is incorrect (or the email is not confirmed yet).", next: safeNext(req.body.next), notice: "" }); }
    startSession(req, res, data.session, next);
  } catch (e) { next(e); }
});
router.post("/register", async (req, res, next) => {
  try {
    const email = clip(req.body.email, 254).toLowerCase(); const password = String(req.body.password || ""); const name = clip(req.body.name, 80);
    const fail = (error) => res.status(400).render("auth/register", { error, next: safeNext(req.body.next) });
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail("Please enter a valid email address.");
    if (password.length < 8) return fail("Password must be at least 8 characters.");
    if (isBlocked(`reg:${req.ip}`, 10, 60 * 60 * 1000)) return res.status(429).send("Too many sign-ups from this network. Try again later.");
    recordFailure(`reg:${req.ip}`);
    const { data, error } = await anon(sessionStorage(req)).auth.signUp({ email, password, options: { data: { full_name: name }, emailRedirectTo: `${siteUrl(req)}/auth/callback` } });
    if (error) return fail(/registered|exists/i.test(error.message) ? "This email already has an account. Try logging in, or use Google." : "Could not create the account. " + error.message);
    if (data && data.session) return startSession(req, res, data.session, next);
    return res.render("auth/notice", { title: "Check your email", message: "We sent a confirmation link to " + email + ". Open it in this same browser, then log in." });
  } catch (e) { next(e); }
});
router.get("/auth/google", async (req, res, next) => {
  try {
    req.session.nextUrl = safeNext(req.query.next);
    const { data, error } = await anon(sessionStorage(req)).auth.signInWithOAuth({ provider: "google", options: { redirectTo: `${siteUrl(req)}/auth/callback`, skipBrowserRedirect: true } });
    if (error || !data || !data.url) return res.status(503).render("auth/notice", { title: "Google login unavailable", message: "Google login is not configured yet. Please use email and password." });
    req.session.save(() => res.redirect(data.url));
  } catch (e) { next(e); }
});
router.get("/auth/callback", async (req, res, next) => {
  try {
    const code = String(req.query.code || "");
    if (!code) return res.redirect("/login");
    const { data, error } = await anon(sessionStorage(req)).auth.exchangeCodeForSession(code);
    if (error || !data || !data.session) return res.status(400).render("auth/notice", { title: "Link expired", message: "That login link is invalid or was opened in a different browser. Please log in again." });
    startSession(req, res, data.session, next);
  } catch (e) { next(e); }
});
router.get("/forgot", (req, res) => res.render("auth/forgot", { error: "", sent: false }));
router.post("/forgot", async (req, res, next) => { // always answers the same way, so it never reveals whether an email has an account
  try {
    const email = clip(req.body.email, 254).toLowerCase(); const key = `forgot:${req.ip}`;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).render("auth/forgot", { error: "Please enter a valid email address.", sent: false });
    if (isBlocked(key, 5, 60 * 60 * 1000)) return res.status(429).render("auth/forgot", { error: "Too many requests. Please try again later.", sent: false });
    recordFailure(key); req.session.nextUrl = "/settings";
    await anon(sessionStorage(req)).auth.resetPasswordForEmail(email, { redirectTo: `${siteUrl(req)}/auth/callback` }).catch(() => null);
    req.session.save(() => res.render("auth/forgot", { error: "", sent: true }));
  } catch (e) { next(e); }
});
router.post("/logout", (req, res) => req.session.destroy(() => res.redirect("/")));
module.exports = router;
