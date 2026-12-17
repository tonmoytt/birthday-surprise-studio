# Surprise Studio v3 — Setup guide (এক নজরে সেটআপ)

Everything below is done by **you** in your own dashboards. Never paste real keys into any chat.
The old `/b/:slug` links and the old `birthdays` table are **not touched**.

## 0. Back up first
- Git: this zip is a new version. Keep your current GitHub `main` untouched; push this to a **new branch** (e.g. `v3`) and let Vercel make a *Preview* deployment first.
- Supabase: Database → Backups (or export the `birthdays` table).

## 1. Database (Supabase → SQL Editor)
Run these two files, in order. They only **add** tables; running them twice is safe.
1. `supabase/migrations/001_platform_foundation.sql`
2. `supabase/migrations/002_seed_catalogue.sql`  (10 categories, 40+ subcategories, 46 templates, English + Bangla)

Then sign up on the website with your own email/Google, and make yourself admin:
```sql
update public.profiles set role = 'admin' where email = 'YOUR_EMAIL_HERE';
```
(The old `ADMIN_USER` / `ADMIN_PASSWORD` login at `/admin/login` keeps working.)

## 2. Login (Supabase → Authentication)
- **Email**: Providers → Email enabled. (Turn "Confirm email" on for production.)
- **Google**: Google Cloud Console → APIs & Services → Credentials → *OAuth client ID* (Web). Authorized redirect URI: `https://<your-project-ref>.supabase.co/auth/v1/callback`. Paste Client ID/Secret into Supabase → Providers → Google.
- Authentication → URL Configuration: *Site URL* = your site, add Redirect URL `https://YOUR-SITE/auth/callback` (and `http://localhost:3000/auth/callback` for local).
- Account linking: Supabase links sign-ins that share the same **verified** email to one account. Test it once (sign up with email, then "Continue with Google" with the same address) and check Authentication → Users shows one user.

## 3. Environment variables (Vercel → Settings → Environment Variables)
Copy the names from `.env.example`. New in v3:
| Name | What |
|---|---|
| `SUPABASE_ANON_KEY` | Supabase → Project Settings → API → publishable (anon) key |
| `CRON_SECRET` | any long random string |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | run `npx web-push generate-vapid-keys` once |
| `SMTP_URL`, `MAIL_FROM` | optional, for email reminders (Gmail app-password / Brevo SMTP) |
| `ADMIN_PASSWORD` | **must be changed** — example values are refused in production |
`BASE_URL` must be your real https address.

## 4. Reminder scheduler (free plan)
- Vercel Hobby cron only runs **once a day**; that is already configured in `vercel.json` as a safety net.
- For minute-level accuracy, **free**: Supabase → Database → Extensions → enable `pg_cron` and `pg_net`, then run `supabase/optional/003_schedule_reminders.sql` (put your site URL and `CRON_SECRET` in it).
- Reminders are delivered **once**: a unique (reminder, time, channel) record prevents duplicates even if two schedulers fire together.

## 5. Deploy
Push the branch → Vercel builds → open the Preview URL → run the checklist:
1. `/` shows the public homepage with 10 categories.
2. Create a wish (no login) → share page → open the link in another browser.
3. Sign up → `/dashboard`; the wish you made earlier on that device is now in "My wishes".
4. `/admin` (your admin account): all wishes with device name, link and secret code.
5. `/my-reminders` → "Enable notifications" → "Send test". Add a reminder 2 minutes ahead.
6. Open an old `/b/<slug>` link.

## Honest limitations
- **Alarm sound**: a website cannot ring when the browser is closed. Closed → you get a *push notification* (system sound) with Snooze/Dismiss. Open → full-screen alarm with sound. For a guaranteed alarm use the **📅 Phone calendar (.ics)** button (your phone's own calendar rings it) — or a native Android app later.
- **iPhone**: web push works only after *Add to Home Screen* (iOS 16.4+).
- Vercel **Hobby is for non-commercial use**; if this becomes a real business you will need a paid plan or another host.
- Login/unlock rate limits are per server instance (best effort on serverless).
- Photos uploaded during a *Preview* that is never saved stay in Cloudinary (small, harmless; clean up occasionally).
- Wishes made without login belong to that **device's cookie**; clearing cookies loses edit access (the link still works). Logging in later claims them.

## Privacy
Admins can view every wish (needed for support/abuse). The footer and `/privacy` say so. Recipients opening a link see nothing about it.

## Rollback
Everything is additive. To remove v3 data: `drop table` the new tables (profiles, categories, subcategories, templates, surprises, reminders, reminder_deliveries, push_subscriptions, notifications, saved_occasions) — the `birthdays` table is untouched. Redeploy the previous Git commit.

## Tests (`npm test`) — 260+ automated checks
Security/CSRF/XSS, admin guards, DB + **Row Level Security with two users** (real Postgres engine), login/Google/forgot-password flows, guest-device ownership, create/edit/delete/unlock, reminders (time zones, repeats, dedupe, push, email, snooze), admin catalogue, and **every one of the 46 template pages executed in a DOM with all steps clicked**.
**Not covered by tests** (needs your real accounts/devices): real Supabase + Google sign-in, real push delivery to a phone, Cloudinary uploads, visual polish and animation smoothness on real phones. Please check those on the Preview URL.
