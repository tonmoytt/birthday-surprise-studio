-- 002_seed_catalogue.sql : 10 categories, subcategories (English + Bangla) and one starter template per leaf.
-- Idempotent. Admin can edit/disable/reorder everything later from the admin panel.

insert into public.categories (slug, name_en, name_bn, description_en, description_bn, icon, sort_order, theme) values
 ('birthday','Birthday Wishes','জন্মদিনের শুভেচ্ছা','Balloons, cake and a surprise they will never forget.','বেলুন, কেক আর অবাক করা সারপ্রাইজ।','🎂',1,'{"accent":"#ff4f8b","bg":"#fff2f7"}'),
 ('eid','Eid Mubarak Wishes','ঈদের শুভেচ্ছা','A moonlit Eid greeting with lanterns and dua.','চাঁদ, ফানুস আর দোয়াভরা ঈদের শুভেচ্ছা।','🌙',2,'{"accent":"#0f7a5c","bg":"#0b1f2a"}'),
 ('new-year','New Year Wishes','নতুন বছরের শুভেচ্ছা','Countdown, fireworks and fresh beginnings.','কাউন্টডাউন, আতশবাজি আর নতুন শুরু।','🎆',3,'{"accent":"#f5b700","bg":"#0a0a1f"}'),
 ('anniversary','Wedding Anniversary Wishes','বিবাহবার্ষিকীর শুভেচ্ছা','A timeless story of two people, told beautifully.','দুজনের ভালোবাসার গল্প, সুন্দর করে বলা।','💍',4,'{"accent":"#b8860b","bg":"#1a0f14"}'),
 ('valentine','Valentine''s Day Wishes','ভালোবাসা দিবসের শুভেচ্ছা','Hearts, roses and a love letter.','হৃদয়, গোলাপ আর ভালোবাসার চিঠি।','💌',5,'{"accent":"#e11d48","bg":"#fff1f2"}'),
 ('newborn','Newborn Baby Wishes','নবজাতক শিশুর আগমনের শুভেচ্ছা','Soft clouds and gentle blessings for the little one.','ছোট্ট সোনার জন্য নরম মেঘ আর আশীর্বাদ।','👶',6,'{"accent":"#7cc4e8","bg":"#f4fbff"}'),
 ('special-day','Special Day Wishes','বিশেষ দিনের শুভেচ্ছা','Friendship, Teachers'', Mother''s, Father''s Day and more.','বন্ধুত্ব, শিক্ষক, মা ও বাবা দিবসসহ আরও অনেক।','🎉',7,'{"accent":"#8b5cf6","bg":"#faf5ff"}'),
 ('congratulations','Congratulations & New Beginnings','অভিনন্দন ও নতুন শুরুর শুভেচ্ছা','Celebrate a new job, degree or big win.','নতুন চাকরি, ডিগ্রি বা বড় সাফল্য উদযাপন করুন।','🏆',8,'{"accent":"#f59e0b","bg":"#fffbeb"}'),
 ('islamic','Islamic & Religious Wishes','ধর্মীয় শুভেচ্ছা','Ramadan, Hajj, Umrah and heartfelt dua.','রমজান, হজ, ওমরাহ ও আন্তরিক দোয়া।','🕌',9,'{"accent":"#047857","bg":"#f0fdf4"}'),
 ('get-well','Get Well Soon & Encouragement','সুস্থতা ও সাহস জোগানোর শুভেচ্ছা','Warm words for someone who needs strength today.','যার আজ সাহস দরকার তার জন্য উষ্ণ কিছু কথা।','🌱',10,'{"accent":"#16a34a","bg":"#f7fee7"}')
on conflict (slug) do nothing;

-- level-1 subcategories: (category, slug, en, bn, order)
with s(cat, slug, en, bn, ord) as (values
 ('birthday','funny','Funny Birthday Wishes','মজার জন্মদিনের শুভেচ্ছা',1),
 ('birthday','romantic','Romantic (BF/GF)','প্রেমিক বা প্রেমিকার জন্য',2),
 ('birthday','family-friends','Family & Friends','পরিবার ও বন্ধুদের জন্য',3),
 ('birthday','dua','Dua & Blessings','দোয়া ও শুভকামনা',4),
 ('eid','funny','Funny Eid Wishes','মজার ঈদের শুভেচ্ছা',1),
 ('eid','romantic','Romantic Eid Wishes (BF/GF)','প্রিয় মানুষটির জন্য',2),
 ('eid','family-friends','Family & Friends Eid Wishes','পরিবার ও বন্ধুদের জন্য',3),
 ('eid','dua','Dua & Blessings','দোয়া ও বরকতের শুভেচ্ছা',4),
 ('new-year','funny','Funny New Year Wishes','মজার নতুন বছরের শুভেচ্ছা',1),
 ('new-year','romantic','Romantic New Year Wishes (BF/GF)','প্রিয় মানুষের জন্য',2),
 ('new-year','friends-family','Friends & Family Wishes','বন্ধু ও পরিবারের জন্য',3),
 ('new-year','dua','Dua & Best Wishes','দোয়া ও শুভকামনা',4),
 ('anniversary','romantic-couple','Romantic Couple Wishes','রোমান্টিক দম্পতির শুভেচ্ছা',1),
 ('anniversary','sweet-emotional','Sweet & Emotional Wishes','মধুর ও আবেগময় শুভেচ্ছা',2),
 ('anniversary','funny','Funny Anniversary Wishes','মজার বিবাহবার্ষিকীর শুভেচ্ছা',3),
 ('anniversary','dua','Dua & Blessings','দোয়া ও বরকতের শুভেচ্ছা',4),
 ('valentine','romantic','Romantic (BF/GF)','প্রেমিক বা প্রেমিকার জন্য',1),
 ('valentine','cute-sweet','Cute & Sweet Wishes','মিষ্টি ও আদুরে শুভেচ্ছা',2),
 ('valentine','funny','Funny Valentine''s Wishes','মজার ভালোবাসা দিবসের শুভেচ্ছা',3),
 ('valentine','special-someone','Special Someone Wishes','বিশেষ মানুষের জন্য',4),
 ('newborn','baby-boy','Baby Boy Wishes','ছেলে শিশুর শুভেচ্ছা',1),
 ('newborn','baby-girl','Baby Girl Wishes','মেয়ে শিশুর শুভেচ্ছা',2),
 ('newborn','congrats-parents','Congratulations to Parents','নতুন বাবা-মাকে অভিনন্দন',3),
 ('newborn','dua','Dua & Blessings','দোয়া ও আশীর্বাদ',4),
 ('special-day','friendship-day','Friendship Day','বন্ধুত্ব দিবস',1),
 ('special-day','childrens-day','Children''s Day','শিশু দিবস',2),
 ('special-day','teachers-day','Teachers'' Day','শিক্ষক দিবস',3),
 ('special-day','christmas','Christmas','বড়দিন',4),
 ('special-day','mothers-day','Mother''s Day','মা দিবস',5),
 ('special-day','fathers-day','Father''s Day','বাবা দিবস',6),
 ('special-day','womens-day','International Women''s Day','আন্তর্জাতিক নারী দিবস',7),
 ('special-day','other-special-day','Other Special Days','অন্যান্য বিশেষ দিন',8),
 ('congratulations','new-job','New Job Wishes','নতুন চাকরির শুভেচ্ছা',1),
 ('congratulations','graduation','Graduation Wishes','গ্র্যাজুয়েশনের শুভেচ্ছা',2),
 ('congratulations','success','Success & Achievement','সাফল্য ও অর্জন',3),
 ('congratulations','business-promotion','New Business & Promotion','নতুন ব্যবসা ও পদোন্নতি',4),
 ('islamic','ramadan','Ramadan Wishes','রমজানের শুভেচ্ছা',1),
 ('islamic','hajj','Hajj Mubarak','হজ মোবারক',2),
 ('islamic','umrah','Umrah Mubarak','ওমরাহ মোবারক',3),
 ('islamic','dua-islamic','Dua & Islamic Greetings','দোয়া ও ইসলামিক শুভেচ্ছা',4),
 ('get-well','get-well','Get Well Soon','সুস্থতার শুভকামনা',1),
 ('get-well','best-of-luck','Best of Luck','শুভকামনা',2),
 ('get-well','stay-strong','Stay Strong','সাহস রাখো',3),
 ('get-well','motivational','Motivational Wishes','অনুপ্রেরণার শুভেচ্ছা',4)
)
insert into public.subcategories (category_id, slug, name_en, name_bn, sort_order)
select c.id, s.slug, s.en, s.bn, s.ord from s join public.categories c on c.slug = s.cat
on conflict (category_id, slug) do nothing;

-- level-2 styles under each Special Day occasion (so Teachers' Day shows teacher styles, not Valentine ones)
with st(parent, slug, en, bn, ord) as (values
 ('friendship-day','funny-friends','Funny Friends','মজার বন্ধুত্বের শুভেচ্ছা',1),
 ('friendship-day','best-friend','Best Friend Forever','সেরা বন্ধুর জন্য',2),
 ('friendship-day','memories','Memories Together','একসাথে কাটানো স্মৃতি',3),
 ('childrens-day','little-one','For My Little One','আমার ছোট্ট সোনার জন্য',1),
 ('childrens-day','fun-play','Fun & Play','খেলা ও আনন্দ',2),
 ('childrens-day','kids-blessings','Blessings for Kids','শিশুদের জন্য দোয়া',3),
 ('teachers-day','thank-teacher','Thank You Teacher','শিক্ষককে ধন্যবাদ',1),
 ('teachers-day','student-tribute','Student''s Tribute','ছাত্রছাত্রীর শ্রদ্ধা',2),
 ('teachers-day','respect-dua','Respect & Dua','শ্রদ্ধা ও দোয়া',3),
 ('christmas','merry-christmas','Merry Christmas','শুভ বড়দিন',1),
 ('christmas','family-christmas','Family Christmas','পরিবারের বড়দিন',2),
 ('christmas','funny-christmas','Funny Christmas','মজার বড়দিন',3),
 ('mothers-day','thank-mom','Thank You Mom','মাকে ধন্যবাদ',1),
 ('mothers-day','love-mom','Love for Mom','মায়ের জন্য ভালোবাসা',2),
 ('mothers-day','dua-mom','Dua for Mom','মায়ের জন্য দোয়া',3),
 ('fathers-day','thank-dad','Thank You Dad','বাবাকে ধন্যবাদ',1),
 ('fathers-day','hero-dad','Hero Dad','আমার হিরো বাবা',2),
 ('fathers-day','dua-dad','Dua for Dad','বাবার জন্য দোয়া',3),
 ('womens-day','respect-honor','Respect & Honor','সম্মান ও শ্রদ্ধা',1),
 ('womens-day','inspiring-women','Inspiring Women','অনুপ্রেরণার নারী',2),
 ('womens-day','gratitude','Thank You','কৃতজ্ঞতা',3),
 ('other-special-day','heartfelt','Heartfelt Wishes','আন্তরিক শুভেচ্ছা',1),
 ('other-special-day','funny','Funny Wishes','মজার শুভেচ্ছা',2),
 ('other-special-day','simple-sweet','Simple & Sweet','সহজ ও মিষ্টি',3)
)
insert into public.subcategories (category_id, parent_id, slug, name_en, name_bn, sort_order)
select p.category_id, p.id, st.slug, st.en, st.bn, st.ord
from st join public.subcategories p on p.slug = st.parent
join public.categories c on c.id = p.category_id and c.slug = 'special-day'
on conflict (category_id, slug) do nothing;

-- one starter template per leaf subcategory; each category maps to its own experience engine
insert into public.templates (slug, name_en, name_bn, category_id, subcategory_id, engine_key, theme, sections, sort_order)
select c.slug || '-' || sc.slug, sc.name_en, sc.name_bn, c.id, sc.id,
  case c.slug when 'new-year' then 'newyear' when 'special-day' then 'special' when 'congratulations' then 'congrats'
              when 'get-well' then 'getwell' else c.slug end,
  jsonb_build_object('variant', coalesce(par.slug, sc.slug), 'style', sc.slug),
  case c.slug
    when 'birthday' then '["opening","balloons","cake","memories","letter","finale"]'
    when 'eid' then '["moon","greeting","dua","memories","message","finale"]'
    when 'new-year' then '["countdown","fireworks","wishes","memories","message"]'
    when 'anniversary' then '["opening","timeline","memories","letter","celebration","finale"]'
    when 'valentine' then '["hearts","roses","giftbox","memories","letter","finale"]'
    when 'newborn' then '["welcome","name","parents","blessings","finale"]'
    when 'special-day' then '["opening","message","memories","finale"]'
    when 'congratulations' then '["opening","achievement","message","finale"]'
    when 'islamic' then '["opening","greeting","dua","finale"]'
    else '["opening","message","finale"]' end::jsonb,
  sc.sort_order
from public.subcategories sc join public.categories c on c.id = sc.category_id
left join public.subcategories par on par.id = sc.parent_id
where not exists (select 1 from public.subcategories ch where ch.parent_id = sc.id)
on conflict (slug) do nothing;

-- extra: dedicated First Anniversary template
insert into public.templates (slug, name_en, name_bn, category_id, subcategory_id, engine_key, theme, sections, sort_order)
select 'anniversary-first', 'First Anniversary', 'প্রথম বিবাহবার্ষিকী', c.id, sc.id, 'anniversary', '{"variant":"first"}',
  '["opening","first-meeting","timeline","memories","letter","celebration","finale"]'::jsonb, 0
from public.categories c join public.subcategories sc on sc.category_id = c.id and sc.slug = 'romantic-couple' where c.slug = 'anniversary'
on conflict (slug) do nothing;
