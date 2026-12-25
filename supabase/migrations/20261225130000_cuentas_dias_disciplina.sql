-- FASE 2 DE CRECIMIENTO: cuentas, días y disciplina relacionales.
--
-- QUÉ ES. Cuatro tablas espejo aditivas; la app SIGUE leyendo/escribiendo
-- `cabina_docs` y nada lee estas tablas todavía (Fase 3). Borrarlas no
-- pierde nada: la fuente de verdad sigue siendo el documento.
--
-- MAPEO DOCUMENTO → TABLA (verificado por grep en app.js/labs.js, 25 dic):
--   settings/main .accounts[]  → public.accounts
--     Las cuentas prop NO son colección: viven dentro del documento único
--     settings/main. source_path = 'settings/main#accounts/<id>'.
--   days/<fecha>               → public.days       (source_path = ruta)
--   journal/<id>               → public.lessons    (source_path = ruta)
--     No existe colección lessons: la lección es el campo `lesson` de cada
--     entrada de diario (coerceJournal en labs.js). La tabla espeja la
--     entrada entera; el nombre sigue el plan (lessons = diario/lecciones).
--   ideas/<id>                 → public.ideas      (source_path = ruta)
-- risk/ y scenarios/ son escenarios guardados de calculadora, NO cuentas:
-- quedan fuera de esta fase a propósito.
--
-- IDEMPOTENCIA, PRIVACIDAD, REAPLICABLE: mismo patrón que la Fase 1
-- (trades): source_path único por usuario, RLS activada y forzada, cuatro
-- políticas auth.uid() = user_id, anónimo revocado, trigger sello.
-- Pruebas: supabase/pruebas/cuentas-dias.sql. Llenado:
-- supabase/backfill-fase2.mjs (dry-run por defecto, paridad reportada).
-- Doble escritura diseñada y NO cableada: ver supabase/README.md.

create table if not exists public.accounts (
  id          uuid        not null default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  source_path text        not null,
  cuenta_id   text        not null,
  firm        text        not null default '',
  name        text        not null default '',
  kind        text        not null default '',
  status      text        not null default 'evaluacion',
  size        numeric(14,2) not null default 0,
  dd          numeric(14,2) not null default 0,
  target      numeric(14,2) not null default 0,
  total       numeric(14,2) not null default 0,
  best        numeric(14,2) not null default 0,
  limite      numeric     not null default 50,
  dd_kind     text        not null default 'trailing_lock',
  trail_base  text        not null default 'intradia',
  rules       jsonb       not null default '{}'::jsonb,
  rulesets    jsonb       not null default '[]'::jsonb,
  ruleset_id  text        not null default '',
  ledger      jsonb       not null default '[]'::jsonb,
  burned_on   date,
  lesson      text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (id),
  constraint accounts_source_path_unico unique (user_id, source_path),
  constraint accounts_source_path_forma check (source_path ~ '^settings/main#accounts/[A-Za-z0-9_.~:@+-]+$'),
  constraint accounts_status check (status in ('evaluacion','fondeada','payout_pendiente','payout_aprobado','quemada','pausada','archivada')),
  constraint accounts_dd_kind check (dd_kind in ('trailing_lock','trailing','estatico')),
  constraint accounts_trail_base check (trail_base in ('intradia','cierre'))
);

create index if not exists accounts_user_status on public.accounts (user_id, status);
create index if not exists accounts_user_cuenta on public.accounts (user_id, cuenta_id);

alter table public.accounts enable row level security;
alter table public.accounts force row level security;
revoke all on public.accounts from anon, public;
grant select, insert, update, delete on public.accounts to authenticated;
drop policy if exists accounts_leer_lo_mio   on public.accounts;
drop policy if exists accounts_crear_lo_mio  on public.accounts;
drop policy if exists accounts_cambiar_lo_mio on public.accounts;
drop policy if exists accounts_borrar_lo_mio on public.accounts;
create policy accounts_leer_lo_mio on public.accounts
  for select to authenticated using ((select auth.uid()) = user_id);
create policy accounts_crear_lo_mio on public.accounts
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy accounts_cambiar_lo_mio on public.accounts
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy accounts_borrar_lo_mio on public.accounts
  for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.accounts_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  else
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists accounts_sello on public.accounts;
create trigger accounts_sello before insert or update on public.accounts
  for each row execute function public.accounts_sello();
revoke execute on function public.accounts_sello() from public, anon, authenticated;

create table if not exists public.days (
  id          uuid        not null default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  source_path text        not null,
  fecha          date        not null,
  resultado      numeric(14,2),
  operaciones    integer,
  regla_rota     boolean     not null default false,
  cerrada        boolean     not null default false,
  resultado_manual boolean   not null default false,
  nota           text        not null default '',
  checks         jsonb       not null default '{}'::jsonb,
  checks_by      jsonb       not null default '{}'::jsonb,
  levels         jsonb       not null default '{}'::jsonb,
  pre            jsonb,
  pres           jsonb       not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (id),
  constraint days_source_path_unico unique (user_id, source_path),
  constraint days_source_path_forma check (source_path ~ '^days/[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  constraint days_operaciones check (operaciones is null or operaciones >= 0)
);

create index if not exists days_user_fecha on public.days (user_id, fecha);

alter table public.days enable row level security;
alter table public.days force row level security;
revoke all on public.days from anon, public;
grant select, insert, update, delete on public.days to authenticated;
drop policy if exists days_leer_lo_mio   on public.days;
drop policy if exists days_crear_lo_mio  on public.days;
drop policy if exists days_cambiar_lo_mio on public.days;
drop policy if exists days_borrar_lo_mio on public.days;
create policy days_leer_lo_mio on public.days
  for select to authenticated using ((select auth.uid()) = user_id);
create policy days_crear_lo_mio on public.days
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy days_cambiar_lo_mio on public.days
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy days_borrar_lo_mio on public.days
  for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.days_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  else
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists days_sello on public.days;
create trigger days_sello before insert or update on public.days
  for each row execute function public.days_sello();
revoke execute on function public.days_sello() from public, anon, authenticated;

create table if not exists public.lessons (
  id          uuid        not null default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  source_path text        not null,
  fecha       date,
  mood        text        not null default 'Neutral',
  title       text        not null default '',
  body        text        not null default '',
  lesson      text        not null default '',
  trade_ids   text[]      not null default '{}',
  study_id    text        not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (id),
  constraint lessons_source_path_unico unique (user_id, source_path),
  constraint lessons_source_path_forma check (source_path ~ '^journal/[A-Za-z0-9_.~:@+-]+$')
);

create index if not exists lessons_user_fecha on public.lessons (user_id, fecha);

alter table public.lessons enable row level security;
alter table public.lessons force row level security;
revoke all on public.lessons from anon, public;
grant select, insert, update, delete on public.lessons to authenticated;
drop policy if exists lessons_leer_lo_mio   on public.lessons;
drop policy if exists lessons_crear_lo_mio  on public.lessons;
drop policy if exists lessons_cambiar_lo_mio on public.lessons;
drop policy if exists lessons_borrar_lo_mio on public.lessons;
create policy lessons_leer_lo_mio on public.lessons
  for select to authenticated using ((select auth.uid()) = user_id);
create policy lessons_crear_lo_mio on public.lessons
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy lessons_cambiar_lo_mio on public.lessons
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy lessons_borrar_lo_mio on public.lessons
  for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.lessons_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  else
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists lessons_sello on public.lessons;
create trigger lessons_sello before insert or update on public.lessons
  for each row execute function public.lessons_sello();
revoke execute on function public.lessons_sello() from public, anon, authenticated;

create table if not exists public.ideas (
  id          uuid        not null default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  source_path text        not null,
  name          text        not null default '',
  status        text        not null default 'idea',
  category      text        not null default '',
  market        text        not null default '',
  risk          text        not null default 'medio',
  capital       numeric(14,2),
  tiempo_semana numeric(8,2),
  return_exp    text        not null default '',
  how           text        not null default '',
  why           text        not null default '',
  requirements  text        not null default '',
  kill_criteria text        not null default '',
  source        text        not null default '',
  next_step     text        not null default '',
  notes         text        not null default '',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (id),
  constraint ideas_source_path_unico unique (user_id, source_path),
  constraint ideas_source_path_forma check (source_path ~ '^ideas/[A-Za-z0-9_.~:@+-]+$'),
  constraint ideas_status check (status in ('idea','investigando','probando','activa','descartada')),
  constraint ideas_risk check (risk in ('bajo','medio','alto','extremo'))
);

create index if not exists ideas_user_status on public.ideas (user_id, status);

alter table public.ideas enable row level security;
alter table public.ideas force row level security;
revoke all on public.ideas from anon, public;
grant select, insert, update, delete on public.ideas to authenticated;
drop policy if exists ideas_leer_lo_mio   on public.ideas;
drop policy if exists ideas_crear_lo_mio  on public.ideas;
drop policy if exists ideas_cambiar_lo_mio on public.ideas;
drop policy if exists ideas_borrar_lo_mio on public.ideas;
create policy ideas_leer_lo_mio on public.ideas
  for select to authenticated using ((select auth.uid()) = user_id);
create policy ideas_crear_lo_mio on public.ideas
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy ideas_cambiar_lo_mio on public.ideas
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy ideas_borrar_lo_mio on public.ideas
  for delete to authenticated using ((select auth.uid()) = user_id);
create or replace function public.ideas_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
    new.created_at := old.created_at;
    new.updated_at := now();
  else
    new.created_at := coalesce(new.created_at, now());
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists ideas_sello on public.ideas;
create trigger ideas_sello before insert or update on public.ideas
  for each row execute function public.ideas_sello();
revoke execute on function public.ideas_sello() from public, anon, authenticated;

-- ROLLBACK (manual, con el sí del dueño; no pierde data: la fuente sigue
-- siendo cabina_docs):
--   drop table public.accounts, public.days, public.lessons, public.ideas;
--   drop function public.accounts_sello(), public.days_sello(),
--                 public.lessons_sello(), public.ideas_sello();
