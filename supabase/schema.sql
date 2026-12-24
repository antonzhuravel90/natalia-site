-- =====================================================================
--  Сайт Наталі Журавель: кабінет клієнта + адмінка
--  Запустити один раз у Supabase: SQL Editor -> New query -> вставити -> Run.
--  Повторний запуск безпечний (усе через if not exists / or replace).
-- =====================================================================

-- ---------- адміністратори (за id користувача, не за email) ----------
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.admins enable row level security;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid())
$$;

drop policy if exists "admins: see self" on public.admins;
create policy "admins: see self" on public.admins for select
  using (user_id = auth.uid() or public.is_admin());

-- ---------- продукти (крамниця + кабінет) ----------
create table if not exists public.products (
  id            text primary key check (id ~ '^[a-z0-9-]{2,40}$'),  -- slug: yol, svichky
  title         text not null,
  subtitle      text default '',
  badge         text default '',
  description   text default '',
  inside        text[] not null default '{}',      -- «Що всередині»
  price         integer,                           -- грн
  old_price     integer,                           -- закреслена ціна під час акції
  promo_until   timestamptz,                       -- до коли діє акція
  promo_label   text default '',                   -- «акція до 21 грудня»
  price_note    text default 'PDF-книга',          -- підпис під ціною
  cover_url     text default '',
  preview_base  text default '',                   -- папка/URL з p-01.jpg … (уривок)
  preview_pages integer not null default 0,
  page_ratio    numeric not null default 0.707,    -- ширина/висота сторінки
  pages_total   integer,
  file_path     text default '',                   -- шлях до PDF у приватному сховищі products
  hot           boolean not null default false,    -- виділена картка
  sort          integer not null default 100,
  published     boolean not null default true,     -- показувати в крамниці
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
alter table public.products enable row level security;

-- ---------- доступи: хто (пошта, @username у Telegram або телефон) має який продукт ----------
create table if not exists public.grants (
  id          bigserial primary key,
  email       text check (email = lower(trim(email)) and email like '%@%'),
  tg_username text check (tg_username ~ '^[a-z0-9_]{4,32}$'),     -- без @, малими літерами
  phone       text check (phone ~ '^[0-9]{9,15}$'),                -- лише цифри: 380671234567
  tg_id       text,                                                -- заповнюється при першому вході через Telegram, тож зміна @username не забирає доступ
  product_id  text not null references public.products(id) on delete cascade on update cascade,
  note        text default '',
  created_at  timestamptz not null default now(),
  check (num_nonnulls(email, tg_username, phone) = 1),
  unique (email, product_id),
  unique (tg_username, product_id),
  unique (phone, product_id)
);
alter table public.grants enable row level security;
create index if not exists grants_email_idx on public.grants(email);
alter table public.grants add column if not exists tg_id text;
create index if not exists grants_tg_id_idx on public.grants(tg_id);

-- email поточного користувача (лише підтверджений, якщо підтвердження увімкнене)
create or replace function public.my_email() returns text
language sql stable security definer set search_path = public, auth as $$
  select lower(u.email) from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

-- дані входу через Telegram (записує лише серверна функція telegram-login, у app_metadata)
create or replace function public.my_tg() returns text
language sql stable security definer set search_path = public, auth as $$
  select nullif(lower(u.raw_app_meta_data->>'tg_username'), '') from auth.users u where u.id = auth.uid()
$$;
create or replace function public.my_tg_id() returns text
language sql stable security definer set search_path = public, auth as $$
  select nullif(u.raw_app_meta_data->>'tg_id', '') from auth.users u where u.id = auth.uid()
$$;
create or replace function public.my_phone() returns text
language sql stable security definer set search_path = public, auth as $$
  select nullif(regexp_replace(coalesce(u.raw_app_meta_data->>'phone', ''), '[^0-9]', '', 'g'), '') from auth.users u where u.id = auth.uid()
$$;

create or replace function public.owns_product(pid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.grants g where g.product_id = pid
    and (g.email = public.my_email() or g.tg_username = public.my_tg() or g.phone = public.my_phone() or g.tg_id = public.my_tg_id()))
$$;

-- ---------- вміст сайту (послуги, тексти, посилання) ----------
create table if not exists public.site_content (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.site_content enable row level security;

-- ---------- політики доступу ----------
drop policy if exists "products: read" on public.products;
create policy "products: read" on public.products for select
  using (published or public.is_admin() or public.owns_product(id));
drop policy if exists "products: admin write" on public.products;
create policy "products: admin write" on public.products for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "grants: read own" on public.grants;
create policy "grants: read own" on public.grants for select
  using (email = public.my_email() or tg_username = public.my_tg() or phone = public.my_phone() or tg_id = public.my_tg_id() or public.is_admin());
drop policy if exists "grants: admin write" on public.grants;
create policy "grants: admin write" on public.grants for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "content: read" on public.site_content;
create policy "content: read" on public.site_content for select using (true);
drop policy if exists "content: admin write" on public.site_content;
create policy "content: admin write" on public.site_content for all
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
drop trigger if exists content_touch on public.site_content;
create trigger content_touch before update on public.site_content for each row execute function public.touch_updated_at();

-- список зареєстрованих клієнтів для адмінки
drop function if exists public.admin_list_users();
create or replace function public.admin_list_users()
returns table (id uuid, email text, tg_username text, phone text, tg_name text, created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean, products text[], is_admin boolean)
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select u.id, case when u.raw_app_meta_data ? 'tg_id' then null else lower(u.email)::text end,
           nullif(lower(u.raw_app_meta_data->>'tg_username'), ''), nullif(u.raw_app_meta_data->>'phone', ''), nullif(u.raw_app_meta_data->>'tg_name', ''),
           u.created_at, u.last_sign_in_at, (u.email_confirmed_at is not null),
           coalesce(array(select distinct g.product_id from public.grants g where
             g.email = lower(u.email)
             or (g.tg_username is not null and g.tg_username = lower(u.raw_app_meta_data->>'tg_username'))
             or (g.phone is not null and g.phone = u.raw_app_meta_data->>'phone')
             or (g.tg_id is not null and g.tg_id = u.raw_app_meta_data->>'tg_id')
             order by g.product_id), '{}'),
           exists(select 1 from public.admins a where a.user_id = u.id)
      from auth.users u order by u.created_at desc;
end $$;

revoke all on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.is_admin() to anon, authenticated;
revoke all on function public.my_tg() from anon;
revoke all on function public.my_phone() from anon;
revoke all on function public.my_tg_id() from anon;

-- ---------- сховище файлів ----------
-- media: публічне (обкладинки, сторінки уривків); products: приватне (повні PDF)
insert into storage.buckets (id, name, public) values ('media', 'media', true)
  on conflict (id) do update set public = true;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('products', 'products', false, 209715200, array['application/pdf'])
  on conflict (id) do update set public = false;

drop policy if exists "media: admin write" on storage.objects;
create policy "media: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_admin());
drop policy if exists "media: admin update" on storage.objects;
create policy "media: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_admin());
drop policy if exists "media: admin delete" on storage.objects;
create policy "media: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_admin());

-- PDF лежить як products/<id продукту>/<файл>.pdf ; читати може адмін або власник продукту
drop policy if exists "products: owner read" on storage.objects;
create policy "products: owner read" on storage.objects for select to authenticated
  using (bucket_id = 'products' and (public.is_admin() or public.owns_product((storage.foldername(name))[1])));
drop policy if exists "products: admin write" on storage.objects;
create policy "products: admin write" on storage.objects for insert to authenticated
  with check (bucket_id = 'products' and public.is_admin());
drop policy if exists "products: admin update" on storage.objects;
create policy "products: admin update" on storage.objects for update to authenticated
  using (bucket_id = 'products' and public.is_admin());
drop policy if exists "products: admin delete" on storage.objects;
create policy "products: admin delete" on storage.objects for delete to authenticated
  using (bucket_id = 'products' and public.is_admin());

-- ---------- права ролей на Data API ----------
-- Нові проєкти Supabase більше не дають anon/authenticated прав на таблиці автоматично.
-- Тут лише «двері»; що саме видно і що можна змінювати, вирішують правила RLS вище.
grant usage on schema public to anon, authenticated;
grant select on public.products, public.site_content, public.grants to anon, authenticated;
grant insert, update, delete on public.products, public.site_content, public.grants to authenticated;
grant usage, select on sequence public.grants_id_seq to authenticated;
revoke all on public.admins from anon, authenticated;
grant execute on function public.is_admin(), public.my_email(), public.my_tg(), public.my_tg_id(),
  public.my_phone(), public.owns_product(text) to anon, authenticated;
revoke execute on function public.admin_list_users() from anon, public;
grant execute on function public.admin_list_users() to authenticated;
grant all on public.products, public.site_content, public.grants, public.admins to service_role;
grant usage, select on sequence public.grants_id_seq to service_role;
