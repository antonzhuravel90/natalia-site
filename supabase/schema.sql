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

-- ---------- доступи: який email має який продукт ----------
create table if not exists public.grants (
  id          bigserial primary key,
  email       text not null check (email = lower(trim(email)) and email like '%@%'),
  product_id  text not null references public.products(id) on delete cascade on update cascade,
  note        text default '',
  created_at  timestamptz not null default now(),
  unique (email, product_id)
);
alter table public.grants enable row level security;
create index if not exists grants_email_idx on public.grants(email);

-- email поточного користувача (лише підтверджений, якщо підтвердження увімкнене)
create or replace function public.my_email() returns text
language sql stable security definer set search_path = public, auth as $$
  select lower(u.email) from auth.users u
   where u.id = auth.uid() and u.email_confirmed_at is not null
$$;

create or replace function public.owns_product(pid text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.grants g where g.product_id = pid and g.email = public.my_email())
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
  using (email = public.my_email() or public.is_admin());
drop policy if exists "grants: admin write" on public.grants;
create policy "grants: admin write" on public.grants for all
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists "content: read" on public.site_content;
create policy "content: read" on public.site_content for select using (true);
drop policy if exists "content: admin write" on public.site_content;
create policy "content: admin write" on public.site_content for all
  using (public.is_admin()) with check (public.is_admin());

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
drop trigger if exists products_touch on public.products;
create trigger products_touch before update on public.products for each row execute function public.touch_updated_at();
drop trigger if exists content_touch on public.site_content;
create trigger content_touch before update on public.site_content for each row execute function public.touch_updated_at();

-- список зареєстрованих клієнтів для адмінки
create or replace function public.admin_list_users()
returns table (email text, created_at timestamptz, last_sign_in_at timestamptz, confirmed boolean, products text[])
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if not public.is_admin() then raise exception 'not allowed'; end if;
  return query
    select lower(u.email)::text, u.created_at, u.last_sign_in_at, (u.email_confirmed_at is not null),
           coalesce(array(select g.product_id from public.grants g where g.email = lower(u.email) order by g.product_id), '{}')
      from auth.users u order by u.created_at desc;
end $$;

revoke all on function public.admin_list_users() from public, anon;
grant execute on function public.admin_list_users() to authenticated;
grant execute on function public.is_admin() to anon, authenticated;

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
