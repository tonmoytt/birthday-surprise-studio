-- OPTIONAL, run once in the Supabase SQL Editor AFTER deploying. Gives minute-level reminders on the FREE Vercel plan.
-- 1) Dashboard -> Database -> Extensions: enable "pg_cron" and "pg_net".
-- 2) Replace the two placeholders below, then run.
select cron.schedule(
  'bss-reminders-every-minute', '* * * * *',
  $$ select net.http_post(
       url     := 'https://YOUR-SITE.vercel.app/api/cron/reminders',
       headers := jsonb_build_object('Authorization', 'Bearer YOUR_CRON_SECRET', 'Content-Type', 'application/json'),
       body    := '{}'::jsonb) $$);
-- To stop it later:  select cron.unschedule('bss-reminders-every-minute');
