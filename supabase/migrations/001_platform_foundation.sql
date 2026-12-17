-- 001_platform_foundation.sql  (additive only: the existing public.birthdays table is NOT touched)
-- Run in Supabase → SQL Editor. Safe to run more than once.

-- ============ profiles (one row per Supabase Auth user) ============
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  email text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);

create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, display_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles p where p.id = auth.uid() and p.role = 'admin')
$$;

-- ============ catalogue (database-driven categories / subcategories / templates) ============
create table if not exists public.categories (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name_en text not null, name_bn text not null,
  description_en text, description_bn text,
  icon text, image_url text,
  theme jsonb not null default '{}'::jsonb,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.subcategories (
  id bigint generated always as identity primary key,
  category_id bigint not null references public.categories(id) on delete cascade,
  parent_id bigint references public.subcategories(id) on delete cascade, -- Special Day: occasion -> style
  slug text not null,
  name_en text not null, name_bn text not null,
  description_en text, description_bn text,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (category_id, slug)
);
create table if not exists public.templates (
  id bigint generated always as identity primary key,
  slug text not null unique,
  name_en text not null, name_bn text,
  category_id bigint not null references public.categories(id) on delete cascade,
  subcategory_id bigint references public.subcategories(id) on delete set null,
  engine_key text not null,                         -- which experience engine renders it
  theme jsonb not null default '{}'::jsonb,         -- palette, fonts, variant, music
  sections jsonb not null default '[]'::jsonb,      -- ordered section list (each can be optional)
  animation jsonb not null default '{}'::jsonb,
  preview_image text,
  is_active boolean not null default true,
  sort_order int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists templates_category_idx on public.templates(category_id, is_active);

-- ============ surprises (every wish made on the platform) ============
create table if not exists public.surprises (
  id bigint generated always as identity primary key,
  slug text not null unique,
  owner_id uuid references auth.users(id) on delete set null,   -- logged-in creator
  device_id text,                                                -- guest creator (random cookie token)
  device_label text,                                             -- e.g. "Android · Chrome"
  template_id bigint references public.templates(id) on delete set null,
  category_id bigint references public.categories(id) on delete set null,
  subcategory_id bigint references public.subcategories(id) on delete set null,
  engine_key text not null default 'birthday',
  recipient text not null,
  sender text,
  unlock_code text,
  content jsonb not null default '{}'::jsonb,   -- texts: intro, letter, final message, balloon messages ...
  media jsonb not null default '{}'::jsonb,     -- photos[], audio, video (Cloudinary URLs)
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists surprises_owner_idx on public.surprises(owner_id);
create index if not exists surprises_device_idx on public.surprises(device_id);
create index if not exists surprises_created_idx on public.surprises(created_at desc);

-- ============ reminders ============
create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  note text,
  occasion_type text,
  remind_at timestamptz not null,                 -- first fire time (UTC instant)
  timezone text not null default 'Asia/Dhaka',    -- IANA zone, used for repeats
  repeat_rule text not null default 'none' check (repeat_rule in ('none','daily','weekly','monthly','yearly')),
  notify_push boolean not null default true,
  notify_email boolean not null default false,
  alarm boolean not null default true,
  status text not null default 'active' check (status in ('active','done','disabled')),
  next_fire_at timestamptz,                       -- server schedule pointer
  snoozed_until timestamptz,
  last_fired_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists reminders_due_idx on public.reminders(next_fire_at) where status = 'active';
create index if not exists reminders_owner_idx on public.reminders(owner_id, remind_at);

create table if not exists public.reminder_deliveries (   -- server only: blocks duplicate sends
  id bigint generated always as identity primary key,
  reminder_id uuid not null references public.reminders(id) on delete cascade,
  fire_at timestamptz not null,
  channel text not null check (channel in ('push','email')),
  sent_at timestamptz not null default now(),
  unique (reminder_id, fire_at, channel)
);
create table if not exists public.push_subscriptions (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null, auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create table if not exists public.notifications (
  id bigint generated always as identity primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  reminder_id uuid references public.reminders(id) on delete set null,
  title text not null, body text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_owner_idx on public.notifications(owner_id, created_at desc);
create table if not exists public.saved_occasions (
  owner_id uuid not null references auth.users(id) on delete cascade,
  template_id bigint not null references public.templates(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (owner_id, template_id)
);

-- ============ Row Level Security ============
alter table public.profiles enable row level security;
alter table public.categories enable row level security;
alter table public.subcategories enable row level security;
alter table public.templates enable row level security;
alter table public.surprises enable row level security;
alter table public.reminders enable row level security;
alter table public.reminder_deliveries enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.notifications enable row level security;
alter table public.saved_occasions enable row level security;

-- grants: private tables are never exposed to anon
revoke all on public.profiles, public.surprises, public.reminders, public.reminder_deliveries, public.push_subscriptions, public.notifications, public.saved_occasions from anon;
revoke all on public.reminder_deliveries from authenticated;
-- The server uses the Supabase service role for trusted reads/writes. Do not
-- rely on project-wide default privileges: newly created tables may lack them.
grant all privileges on public.profiles, public.categories, public.subcategories, public.templates, public.surprises, public.reminders, public.reminder_deliveries, public.push_subscriptions, public.notifications, public.saved_occasions to service_role;
grant usage, select on all sequences in schema public to service_role;
grant select on public.categories, public.subcategories, public.templates to anon, authenticated;
grant select on public.profiles to authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;     -- role can NEVER be changed by a user
grant select, insert, update, delete on public.surprises, public.reminders, public.push_subscriptions, public.notifications, public.saved_occasions to authenticated;
grant insert, update, delete on public.categories, public.subcategories, public.templates to authenticated; -- gated by is_admin() policies

-- catalogue: everyone reads active rows, only admins write
drop policy if exists catalogue_read on public.categories;       create policy catalogue_read on public.categories for select using (is_active or public.is_admin());
drop policy if exists catalogue_read on public.subcategories;    create policy catalogue_read on public.subcategories for select using (is_active or public.is_admin());
drop policy if exists catalogue_read on public.templates;        create policy catalogue_read on public.templates for select using (is_active or public.is_admin());
drop policy if exists catalogue_admin on public.categories;      create policy catalogue_admin on public.categories for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists catalogue_admin on public.subcategories;   create policy catalogue_admin on public.subcategories for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists catalogue_admin on public.templates;       create policy catalogue_admin on public.templates for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- profiles
drop policy if exists profiles_self_read on public.profiles;   create policy profiles_self_read on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_self_update on public.profiles; create policy profiles_self_update on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

-- owner-only tables
drop policy if exists surprises_owner on public.surprises;   create policy surprises_owner on public.surprises for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists surprises_admin_read on public.surprises; create policy surprises_admin_read on public.surprises for select to authenticated using (public.is_admin());
drop policy if exists reminders_owner on public.reminders;   create policy reminders_owner on public.reminders for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists push_owner on public.push_subscriptions; create policy push_owner on public.push_subscriptions for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists notif_owner on public.notifications;   create policy notif_owner on public.notifications for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
drop policy if exists saved_owner on public.saved_occasions; create policy saved_owner on public.saved_occasions for all to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
-- reminder_deliveries and the legacy birthdays table: RLS on, no policies => only the server (service key) can touch them.
