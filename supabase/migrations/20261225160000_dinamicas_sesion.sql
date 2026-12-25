-- DINÁMICAS DE SESIÓN: snapshot para widgets + Web Push de sesión.
--
-- QUÉ ES. Cuatro tablas aditivas, ninguna cambia cómo lee o escribe la app
-- hoy (la fuente de verdad sigue siendo cabina_docs / localStorage):
--
--   1. `public.cabina_snapshot`: una fila por usuario con el resumen de
--      sesión que la app publica (PnL del día, límite, checklist,
--      noticias, estado). Lo leen la Edge Function `sesion-push` (con
--      service_role) y los widgets de Scriptable (vía RPC con token).
--      Contrato del jsonb: docs/DINAMICAS.md.
--
--   2. `public.cabina_tokens`: tokens de solo-lectura para widgets. Se
--      guarda SOLO el sha256 hex del token, nunca el token: quien lea la
--      tabla no puede reconstruirlo. Revocar = poner `revoked_at`.
--
--   3. `public.cabina_push_subscriptions`: suscripciones Web Push del
--      navegador/PWA (endpoint + claves p256dh/auth de la suscripción,
--      no son secretos del servidor), reglas encendidas por aparato y
--      zona horaria. `endpoint` único: un aparato, una fila.
--
--   4. `public.cabina_notificaciones_enviadas`: registro anti-spam. La
--      clave primaria (user_id, regla, fecha) ES el dedupe: una regla
--      por usuario y día, y el conteo del día da el cupo de 3. Solo la
--      Edge Function (service_role) inserta; el cliente solo lee lo
--      suyo, para que nadie pueda pre-rellenar el registro y silenciar
--      o falsear sus propios avisos.
--
-- RPC `cabina_snapshot_con_token(p_token)`: la única puerta sin sesión.
-- Compara sha256 hex del token recibido contra `cabina_tokens` vigente
-- (sin revocar) y devuelve SOLO el snapshot de su dueño — nunca el
-- user_id ni ninguna otra fila. Token desconocido/revocado = null, sin
-- distinguir el motivo. La seguridad descansa en la entropía del token
-- (≥32 bytes aleatorios, ver docs/DINAMICAS.md), no en la sesión.
--
-- PRIVACIDAD. La misma que el resto: RLS activada y forzada, políticas
-- `auth.uid() = user_id`, anónimo sin permisos de tabla (solo puede
-- ejecutar la RPC, que exige el token).
--
-- REAPLICABLE. `if not exists` en tablas e índices, políticas recreadas
-- con drop previo, triggers y función recreados. Sin aplicar a
-- producción: espera el sí del dueño (docs/DINAMICAS.md).
--
-- ROLLBACK (manual, con el sí del dueño; no pierde data de trading: el
-- snapshot es un resumen republicable y las suscripciones se recrean
-- reactivando los avisos en la app):
--   drop function public.cabina_snapshot_con_token(text);
--   drop table public.cabina_notificaciones_enviadas;
--   drop table public.cabina_push_subscriptions;
--   drop table public.cabina_tokens;
--   drop table public.cabina_snapshot;
--   drop function public.cabina_snapshot_sello();

-- pgcrypto para digest() de la RPC. En Supabase ya viene instalada (en el
-- esquema extensions); en un Postgres local el arnés la crea en public.
-- `if not exists` sin esquema respeta la que ya haya, esté donde esté.
create extension if not exists pgcrypto;

-- ─── 1 · cabina_snapshot ────────────────────────────────────────────────────
create table if not exists public.cabina_snapshot (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  snapshot   jsonb       not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (user_id),
  constraint cabina_snapshot_objeto check (jsonb_typeof(snapshot) = 'object'),
  -- Un resumen de sesión, no un volcado: tope generoso pero finito.
  constraint cabina_snapshot_tamano check (pg_column_size(snapshot) <= 65536)
);

alter table public.cabina_snapshot enable row level security;
alter table public.cabina_snapshot force row level security;

revoke all on public.cabina_snapshot from anon, public;
grant select, insert, update, delete on public.cabina_snapshot to authenticated;

drop policy if exists cabina_snapshot_leer_lo_mio    on public.cabina_snapshot;
drop policy if exists cabina_snapshot_crear_lo_mio   on public.cabina_snapshot;
drop policy if exists cabina_snapshot_cambiar_lo_mio on public.cabina_snapshot;
drop policy if exists cabina_snapshot_borrar_lo_mio  on public.cabina_snapshot;
create policy cabina_snapshot_leer_lo_mio on public.cabina_snapshot
  for select to authenticated using ((select auth.uid()) = user_id);
create policy cabina_snapshot_crear_lo_mio on public.cabina_snapshot
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy cabina_snapshot_cambiar_lo_mio on public.cabina_snapshot
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy cabina_snapshot_borrar_lo_mio on public.cabina_snapshot
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Sello del servidor: updated_at lo pone la base (es la frescura que
-- miran widgets y función; el reloj del cliente no manda) y user_id no
-- cambia de dueño.
create or replace function public.cabina_snapshot_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    new.user_id := old.user_id;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists cabina_snapshot_sello on public.cabina_snapshot;
create trigger cabina_snapshot_sello before insert or update on public.cabina_snapshot
  for each row execute function public.cabina_snapshot_sello();
revoke execute on function public.cabina_snapshot_sello() from public, anon, authenticated;

-- ─── 2 · cabina_tokens ──────────────────────────────────────────────────────
create table if not exists public.cabina_tokens (
  id         uuid        not null default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  token_hash text        not null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  primary key (id),
  constraint cabina_tokens_hash_unico unique (token_hash),
  -- Solo sha256 hex en minúsculas: si el cliente intentara guardar el
  -- token en claro, la constraint lo rechaza antes de persistirlo.
  constraint cabina_tokens_hash_formato check (token_hash ~ '^[0-9a-f]{64}$')
);

create index if not exists cabina_tokens_user
  on public.cabina_tokens (user_id) where revoked_at is null;

alter table public.cabina_tokens enable row level security;
alter table public.cabina_tokens force row level security;

revoke all on public.cabina_tokens from anon, public;
grant select, insert, update, delete on public.cabina_tokens to authenticated;

drop policy if exists cabina_tokens_leer_lo_mio    on public.cabina_tokens;
drop policy if exists cabina_tokens_crear_lo_mio   on public.cabina_tokens;
drop policy if exists cabina_tokens_cambiar_lo_mio on public.cabina_tokens;
drop policy if exists cabina_tokens_borrar_lo_mio  on public.cabina_tokens;
create policy cabina_tokens_leer_lo_mio on public.cabina_tokens
  for select to authenticated using ((select auth.uid()) = user_id);
create policy cabina_tokens_crear_lo_mio on public.cabina_tokens
  for insert to authenticated with check ((select auth.uid()) = user_id);
-- Update solo para revocar (revoked_at); el hash no se reescribe: se
-- revoca y se crea otro token. La política no puede limitar columnas,
-- así que el grant sí: update únicamente sobre revoked_at.
revoke update on public.cabina_tokens from authenticated;
grant update (revoked_at) on public.cabina_tokens to authenticated;
create policy cabina_tokens_cambiar_lo_mio on public.cabina_tokens
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy cabina_tokens_borrar_lo_mio on public.cabina_tokens
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ─── 3 · cabina_push_subscriptions ──────────────────────────────────────────
create table if not exists public.cabina_push_subscriptions (
  id           uuid  not null default gen_random_uuid(),
  user_id      uuid  not null default auth.uid() references auth.users(id) on delete cascade,
  endpoint     text  not null,
  p256dh       text  not null,
  auth         text  not null,
  reglas       jsonb not null default '{}'::jsonb,
  zona_horaria text  not null default 'America/New_York',
  primary key (id),
  constraint cabina_push_endpoint_unico unique (endpoint),
  constraint cabina_push_endpoint check (char_length(endpoint) between 1 and 2048),
  constraint cabina_push_p256dh   check (char_length(p256dh) between 1 and 256),
  constraint cabina_push_auth     check (char_length(auth) between 1 and 256),
  constraint cabina_push_reglas   check (jsonb_typeof(reglas) = 'object'),
  constraint cabina_push_zona     check (char_length(zona_horaria) between 1 and 64)
);

create index if not exists cabina_push_user
  on public.cabina_push_subscriptions (user_id);

alter table public.cabina_push_subscriptions enable row level security;
alter table public.cabina_push_subscriptions force row level security;

revoke all on public.cabina_push_subscriptions from anon, public;
grant select, insert, update, delete on public.cabina_push_subscriptions to authenticated;

drop policy if exists cabina_push_leer_lo_mio    on public.cabina_push_subscriptions;
drop policy if exists cabina_push_crear_lo_mio   on public.cabina_push_subscriptions;
drop policy if exists cabina_push_cambiar_lo_mio on public.cabina_push_subscriptions;
drop policy if exists cabina_push_borrar_lo_mio  on public.cabina_push_subscriptions;
create policy cabina_push_leer_lo_mio on public.cabina_push_subscriptions
  for select to authenticated using ((select auth.uid()) = user_id);
create policy cabina_push_crear_lo_mio on public.cabina_push_subscriptions
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy cabina_push_cambiar_lo_mio on public.cabina_push_subscriptions
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy cabina_push_borrar_lo_mio on public.cabina_push_subscriptions
  for delete to authenticated using ((select auth.uid()) = user_id);

-- ─── 4 · cabina_notificaciones_enviadas ─────────────────────────────────────
create table if not exists public.cabina_notificaciones_enviadas (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  regla   text not null,
  fecha   date not null,
  primary key (user_id, regla, fecha),
  constraint cabina_notif_regla check (char_length(regla) between 1 and 80)
);

alter table public.cabina_notificaciones_enviadas enable row level security;
alter table public.cabina_notificaciones_enviadas force row level security;

-- Solo lectura de lo propio. Sin grant de insert/update/delete para el
-- cliente: escribe únicamente la Edge Function con service_role (que
-- sortea RLS por diseño de la plataforma). Si el cliente pudiera
-- insertar, podría ocupar el cupo del día y silenciarse los avisos.
revoke all on public.cabina_notificaciones_enviadas from anon, public;
grant select on public.cabina_notificaciones_enviadas to authenticated;

drop policy if exists cabina_notif_leer_lo_mio on public.cabina_notificaciones_enviadas;
create policy cabina_notif_leer_lo_mio on public.cabina_notificaciones_enviadas
  for select to authenticated using ((select auth.uid()) = user_id);

-- ─── RPC · snapshot con token (widgets) ─────────────────────────────────────
-- security definer porque el widget no tiene sesión: entra como anon y
-- la función, con los permisos de su dueño, hace la única lectura
-- permitida. search_path incluye extensions y public solo para resolver
-- digest() de pgcrypto esté donde esté instalada; todas las tablas van
-- cualificadas con public. Devuelve el snapshot o null; jamás user_id.
create or replace function public.cabina_snapshot_con_token(p_token text)
  returns jsonb
  language sql
  stable
  security definer
  set search_path = extensions, public
as $$
  select s.snapshot
  from public.cabina_tokens t
  join public.cabina_snapshot s on s.user_id = t.user_id
  where p_token is not null
    and char_length(p_token) between 16 and 512
    and t.revoked_at is null
    and t.token_hash = encode(digest(p_token, 'sha256'), 'hex')
  limit 1
$$;

-- Grants mínimos: fuera public; anon y authenticated pueden ejecutarla
-- (el token es la credencial). Nadie gana acceso a las tablas por esto.
revoke execute on function public.cabina_snapshot_con_token(text) from public;
grant execute on function public.cabina_snapshot_con_token(text) to anon, authenticated;
