-- =====================================================================
--  QR KOD İLE ONLINE YOKLAMA - Supabase veritabanı şeması
--  Supabase panelinde: SQL Editor > New query > bu dosyanın tamamını
--  yapıştırın > RUN. (Tekrar çalıştırılabilir.)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1) TABLOLAR
-- ---------------------------------------------------------------------

-- Yönetici (admin) kullanıcılar. Supabase Auth'ta oluşturulan kullanıcı
-- buraya eklenmedikçe admin paneline erişemez.
create table if not exists public.admins (
  user_id    uuid primary key references auth.users(id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);

-- Toplantılar (konum, mesafe ve tarih admin tarafından girilir)
create table if not exists public.meetings (
  id           uuid primary key default gen_random_uuid(),
  title        text not null,
  meeting_date date not null,
  start_time   time,                 -- yoklama başlangıç saati (boşsa gün boyu)
  end_time     time,                 -- yoklama bitiş saati   (boşsa gün boyu)
  place_name   text,                 -- yer / adres bilgisi (katılımcıya gösterilir)
  latitude     double precision not null check (latitude  between -90  and 90),
  longitude    double precision not null check (longitude between -180 and 180),
  radius_m     integer not null default 300 check (radius_m between 10 and 50000),
  is_active    boolean not null default true,
  created_at   timestamptz not null default now()
);

-- Yoklama kayıtları
create table if not exists public.attendance (
  id          bigint generated always as identity primary key,
  meeting_id  uuid not null references public.meetings(id) on delete cascade,
  full_name   text not null,
  phone       text not null,        -- 10 hane, başında 0 olmadan: 5XXXXXXXXX
  district    text,
  school      text not null,
  latitude    double precision,
  longitude   double precision,
  accuracy_m  double precision,
  distance_m  double precision,
  user_agent  text,
  created_at  timestamptz not null default now(),
  -- AYNI TELEFON NUMARASI AYNI TOPLANTIYA BİRDEN FAZLA KEZ GİRİŞ YAPAMAZ
  constraint attendance_meeting_phone_unique unique (meeting_id, phone)
);

create index if not exists attendance_meeting_idx on public.attendance (meeting_id, created_at desc);

-- AYNI CİHAZ (tarayıcı) AYNI TOPLANTIYA BİRDEN FAZLA KAYIT YAPAMAZ
-- (eski kurulumlar için sütun sonradan eklenir)
alter table public.attendance add column if not exists device_id text;
create unique index if not exists attendance_meeting_device_unique
  on public.attendance (meeting_id, device_id) where device_id is not null;

-- ---------------------------------------------------------------------
-- 2) YARDIMCI FONKSİYONLAR
-- ---------------------------------------------------------------------

create or replace function public.is_admin()
returns boolean
language sql stable security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- İki koordinat arası mesafe (metre) - Haversine
create or replace function public.distance_m(lat1 double precision, lon1 double precision,
                                             lat2 double precision, lon2 double precision)
returns double precision
language sql immutable
as $$
  select 2 * 6371000 * asin(sqrt(
           power(sin(radians(lat2 - lat1) / 2), 2) +
           cos(radians(lat1)) * cos(radians(lat2)) *
           power(sin(radians(lon2 - lon1) / 2), 2)
         ));
$$;

-- ---------------------------------------------------------------------
-- 3) GÜVENLİK (Row Level Security)
--    Katılımcılar tablolara doğrudan erişemez; yalnızca aşağıdaki
--    fonksiyonlar üzerinden kayıt yapabilir. Kayıtları yalnızca admin görür.
-- ---------------------------------------------------------------------

alter table public.admins     enable row level security;
alter table public.meetings   enable row level security;
alter table public.attendance enable row level security;

drop policy if exists "admin kendi kaydini gorur" on public.admins;
create policy "admin kendi kaydini gorur" on public.admins
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "admin toplantilari yonetir" on public.meetings;
create policy "admin toplantilari yonetir" on public.meetings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "admin yoklamayi gorur" on public.attendance;
create policy "admin yoklamayi gorur" on public.attendance
  for select to authenticated using (public.is_admin());

drop policy if exists "admin yoklama siler" on public.attendance;
create policy "admin yoklama siler" on public.attendance
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- 4) KATILIMCI TARAFI FONKSİYONLARI (herkese açık)
-- ---------------------------------------------------------------------

-- Toplantı bilgisini döndürür (koordinatları göstermeden).
-- p_id boşsa: bugünkü / en yakın aktif toplantı.
drop function if exists public.get_meeting_public(uuid);
create or replace function public.get_meeting_public(p_id uuid default null)
returns table (id uuid, title text, meeting_date date, start_time time, end_time time,
               place_name text, radius_m integer, is_active boolean, today date, now_time time)
language plpgsql stable security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Europe/Istanbul')::date;
  v_now   time := (now() at time zone 'Europe/Istanbul')::time;
begin
  if p_id is not null then
    return query
      select m.id, m.title, m.meeting_date, m.start_time, m.end_time, m.place_name,
             m.radius_m, m.is_active, v_today, v_now
      from public.meetings m where m.id = p_id;
  else
    return query
      select m.id, m.title, m.meeting_date, m.start_time, m.end_time, m.place_name,
             m.radius_m, m.is_active, v_today, v_now
      from public.meetings m
      where m.is_active
      order by (m.meeting_date < v_today), abs(m.meeting_date - v_today), m.created_at desc
      limit 1;
  end if;
end;
$$;

-- Yoklama kaydı. Tüm kontroller SUNUCUDA yapılır:
--   * toplantı aktif mi, tarih bugün mü, saat aralığında mı
--   * telefon numarası geçerli mi
--   * katılımcı belirlenen mesafe içinde mi
--   * aynı telefon numarası / aynı cihaz daha önce kayıt olmuş mu
drop function if exists public.submit_attendance(uuid, text, text, text, text, double precision, double precision, double precision, text);
drop function if exists public.submit_attendance(uuid, text, text, text, text, double precision, double precision, double precision, text, text);
create or replace function public.submit_attendance(
  p_meeting_id uuid,
  p_full_name  text,
  p_phone      text,
  p_district   text,
  p_school     text,
  p_lat        double precision,
  p_lng        double precision,
  p_accuracy   double precision default null,
  p_user_agent text default null,
  p_device_id  text default null
)
returns json
language plpgsql volatile security definer
set search_path = public
as $$
declare
  m        public.meetings%rowtype;
  v_today  date := (now() at time zone 'Europe/Istanbul')::date;
  v_now    time := (now() at time zone 'Europe/Istanbul')::time;
  v_phone  text;
  v_name   text := btrim(regexp_replace(coalesce(p_full_name, ''), '\s+', ' ', 'g'));
  v_school text := btrim(regexp_replace(coalesce(p_school, ''), '\s+', ' ', 'g'));
  v_dist   double precision;
  v_id     bigint;
  v_device text := nullif(left(btrim(coalesce(p_device_id, '')), 64), '');
  v_constraint text;
begin
  select * into m from public.meetings where id = p_meeting_id;
  if not found then
    return json_build_object('ok', false, 'code', 'no_meeting', 'message', 'Toplantı bulunamadı.');
  end if;
  if not m.is_active then
    return json_build_object('ok', false, 'code', 'closed', 'message', 'Bu toplantı için yoklama kapalıdır.');
  end if;
  if m.meeting_date <> v_today then
    return json_build_object('ok', false, 'code', 'wrong_date',
      'message', 'Yoklama yalnızca toplantı gününde (' || to_char(m.meeting_date, 'DD.MM.YYYY') || ') alınabilir.');
  end if;
  if m.start_time is not null and v_now < m.start_time then
    return json_build_object('ok', false, 'code', 'too_early',
      'message', 'Yoklama saat ' || to_char(m.start_time, 'HH24:MI') || ' itibarıyla başlayacaktır.');
  end if;
  if m.end_time is not null and v_now > m.end_time then
    return json_build_object('ok', false, 'code', 'too_late',
      'message', 'Yoklama saat ' || to_char(m.end_time, 'HH24:MI') || ' itibarıyla sona ermiştir.');
  end if;

  -- Ad soyad / okul kontrolü
  if length(v_name) < 5 or position(' ' in v_name) = 0 or length(v_name) > 100 then
    return json_build_object('ok', false, 'code', 'bad_name', 'message', 'Lütfen adınızı ve soyadınızı eksiksiz yazınız.');
  end if;
  if length(v_school) < 3 or length(v_school) > 200 then
    return json_build_object('ok', false, 'code', 'bad_school', 'message', 'Lütfen görev yaptığınız okulun adını yazınız.');
  end if;

  -- Telefon: rakam dışını at, başındaki 90 / 0'ı kaldır -> 5XXXXXXXXX
  v_phone := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  if length(v_phone) = 12 and left(v_phone, 2) = '90' then v_phone := substr(v_phone, 3); end if;
  if length(v_phone) = 11 and left(v_phone, 1) = '0'  then v_phone := substr(v_phone, 2); end if;
  if v_phone !~ '^5[0-9]{9}$' then
    return json_build_object('ok', false, 'code', 'bad_phone',
      'message', 'Geçerli bir cep telefonu numarası giriniz (05XX XXX XX XX).');
  end if;

  -- Konum kontrolü
  if p_lat is null or p_lng is null then
    return json_build_object('ok', false, 'code', 'no_location', 'message', 'Konum bilgisi alınamadı.');
  end if;
  v_dist := public.distance_m(m.latitude, m.longitude, p_lat, p_lng);
  if v_dist > m.radius_m then
    return json_build_object('ok', false, 'code', 'too_far', 'distance', round(v_dist),
      'message', 'Toplantı alanının dışındasınız. Toplantı yerine uzaklığınız yaklaşık '
                 || case when v_dist >= 1000 then replace(round((v_dist / 1000)::numeric, 1)::text, '.', ',') || ' km'
                         else round(v_dist)::text || ' m' end
                 || ' (izin verilen: ' || m.radius_m || ' m).');
  end if;

  -- Cihaz kodu zorunlu (uygulama her tarayıcıda otomatik üretir)
  if v_device is null or length(v_device) < 16 then
    return json_build_object('ok', false, 'code', 'no_device',
      'message', 'Cihaz bilgisi alınamadı. Lütfen sayfayı yenileyip tekrar deneyin.');
  end if;

  -- Önce telefon numarası (kişi kendi telefonundan tekrar denerse bu mesajı görsün)
  if exists (select 1 from public.attendance where meeting_id = m.id and phone = v_phone) then
    return json_build_object('ok', false, 'code', 'duplicate',
      'message', 'Bu telefon numarası ile bu toplantı için daha önce yoklama kaydı yapılmıştır.');
  end if;

  -- Kayıt (aynı telefon numarası veya aynı cihaz ikinci kez kaydedilemez)
  begin
    insert into public.attendance (meeting_id, full_name, phone, district, school,
                                   latitude, longitude, accuracy_m, distance_m, user_agent, device_id)
    values (m.id, v_name, v_phone, nullif(btrim(coalesce(p_district, '')), ''), v_school,
            p_lat, p_lng, p_accuracy, round(v_dist::numeric, 1), left(p_user_agent, 300), v_device)
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'attendance_meeting_device_unique' then
      return json_build_object('ok', false, 'code', 'device_used',
        'message', 'Bu cihazdan bu toplantı için daha önce yoklama kaydı yapılmıştır. '
                   || 'Her katılımcı yoklamayı kendi telefonundan vermelidir.');
    end if;
    return json_build_object('ok', false, 'code', 'duplicate',
      'message', 'Bu telefon numarası ile bu toplantı için daha önce yoklama kaydı yapılmıştır.');
  end;

  return json_build_object('ok', true, 'id', v_id, 'distance', round(v_dist),
                           'message', 'Yoklama kaydınız başarıyla alındı.');
end;
$$;

-- Tablo yetkileri (yeni Supabase projeleri bunları otomatik vermez).
-- Giriş yapmış kullanıcıya verilir; hangi satırları görebileceğini yukarıdaki
-- RLS kuralları belirler (admins tablosunda olmayan hiçbir şey göremez).
grant usage on schema public to anon, authenticated;
grant select on public.admins to authenticated;
grant select, insert, update, delete on public.meetings to authenticated;
grant select, delete on public.attendance to authenticated;

-- Fonksiyon yetkileri
revoke all on function public.submit_attendance(uuid, text, text, text, text, double precision, double precision, double precision, text, text) from public;
revoke all on function public.get_meeting_public(uuid) from public;
grant execute on function public.submit_attendance(uuid, text, text, text, text, double precision, double precision, double precision, text, text) to anon, authenticated;
grant execute on function public.get_meeting_public(uuid) to anon, authenticated;
grant execute on function public.is_admin() to authenticated;

-- =====================================================================
-- 5) ADMIN EKLEME  (kullanıcıyı Authentication > Users bölümünde
--    oluşturduktan sonra aşağıdaki satırı kendi e-postanızla çalıştırın)
-- =====================================================================
-- insert into public.admins (user_id, email)
--   select id, email from auth.users where email = 'ornek@meb.gov.tr'
--   on conflict do nothing;
