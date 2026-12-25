-- FASE 4 DE CRECIMIENTO: producto respetable.
--
-- QUÉ ES. Tres piezas aditivas, ninguna cambia cómo lee o escribe la app hoy:
--
--   1. `public.preferences`: una fila por usuario con la apariencia que hoy
--      vive solo en localStorage (`cabina-appearance:v1`): vista
--      Clásica/Redesign, densidad, tema (modo) y tamaño de texto. Es la
--      base del sync multi-dispositivo; el cableado cliente va tras flag
--      apagado por defecto (`preferencias-sync.js`, ver supabase/README.md).
--      La fuente de verdad local sigue siendo localStorage hasta que el
--      flag se encienda y la puerta de conflicto dos-dispositivos pase.
--
--   2. `public.client_errors`: observabilidad mínima. El cliente puede
--      INSERTAR sus errores y LEER los suyos (panel de salud); no puede
--      actualizarlos ni borrarlos: un registro de errores editable por el
--      mismo cliente que los produce no sirve como evidencia. Sin datos de
--      trading: mensaje, ruta y versión, con topes de longitud.
--
--   3. Bucket `capturas`: YA EXISTE (20260930120000_capturas_por_usuario,
--      aplicado en producción). Aquí solo se reafirma reaplicable: bucket
--      privado con los mismos límites y las mismas tres políticas por
--      carpeta `<user_id>/...`, recreadas con drop previo para que esta
--      migración pueda correrse dos veces. Sin política de UPDATE, como
--      antes: una captura no se reescribe, se borra y se sube otra.
--      Las URLs de lectura son FIRMADAS y temporales, generadas por el
--      cliente con su sesión (`storage.from('capturas')
--      .createSignedUrl('<user_id>/<id>', 3600)`); nunca URL pública.
--      No hace falta ningún paso de dashboard: el bucket y sus políticas
--      se crean por SQL, como ya demostró la migración de septiembre.
--
-- PRIVACIDAD. La misma que el resto: RLS activada y forzada, políticas
-- `auth.uid() = user_id`, anónimo sin ningún permiso.
-- Ver supabase/pruebas/fase4-producto.sql.
--
-- REAPLICABLE. `if not exists` en tablas e índices, políticas recreadas con
-- drop previo, triggers recreados, bucket con on conflict. test/db.mjs
-- aplica la última migración dos veces y lo exige.

-- ─── 1 · preferences ────────────────────────────────────────────────────────
create table if not exists public.preferences (
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  vista      text        not null default 'clasica',
  densidad   text        not null default 'balanced',
  tema       text        not null default 'light',
  texto      text        not null default 'normal',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id),
  constraint preferences_vista    check (vista in ('clasica', 'redesign')),
  constraint preferences_densidad check (densidad in ('compact', 'balanced', 'comfortable')),
  constraint preferences_tema     check (tema in ('light', 'dark', 'system')),
  constraint preferences_texto    check (texto in ('small', 'normal', 'large'))
);

alter table public.preferences enable row level security;
alter table public.preferences force row level security;

revoke all on public.preferences from anon, public;
grant select, insert, update, delete on public.preferences to authenticated;

drop policy if exists preferences_leer_lo_mio    on public.preferences;
drop policy if exists preferences_crear_lo_mio   on public.preferences;
drop policy if exists preferences_cambiar_lo_mio on public.preferences;
drop policy if exists preferences_borrar_lo_mio  on public.preferences;
create policy preferences_leer_lo_mio on public.preferences
  for select to authenticated using ((select auth.uid()) = user_id);
create policy preferences_crear_lo_mio on public.preferences
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy preferences_cambiar_lo_mio on public.preferences
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy preferences_borrar_lo_mio on public.preferences
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Sello del servidor: updated_at lo pone la base (es el reloj del conflicto
-- entre dispositivos; el del cliente no manda), created_at no se reescribe
-- y user_id no cambia de dueño.
create or replace function public.preferences_sello() returns trigger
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
drop trigger if exists preferences_sello on public.preferences;
create trigger preferences_sello before insert or update on public.preferences
  for each row execute function public.preferences_sello();
revoke execute on function public.preferences_sello() from public, anon, authenticated;

-- ─── 2 · client_errors ──────────────────────────────────────────────────────
create table if not exists public.client_errors (
  id         uuid        not null default gen_random_uuid(),
  user_id    uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  mensaje    text        not null,
  ruta       text,
  version    text,
  created_at timestamptz not null default now(),
  primary key (id),
  constraint client_errors_mensaje check (char_length(mensaje) between 1 and 2000),
  constraint client_errors_ruta    check (ruta is null or char_length(ruta) <= 500),
  constraint client_errors_version check (version is null or char_length(version) <= 100)
);

create index if not exists client_errors_user_fecha
  on public.client_errors (user_id, created_at desc);

alter table public.client_errors enable row level security;
alter table public.client_errors force row level security;

-- Solo insertar y leer lo propio. Sin grant de update/delete: ni siquiera
-- el dueño puede reescribir su registro de errores.
revoke all on public.client_errors from anon, public;
grant select, insert on public.client_errors to authenticated;

drop policy if exists client_errors_leer_lo_mio  on public.client_errors;
drop policy if exists client_errors_crear_lo_mio on public.client_errors;
create policy client_errors_leer_lo_mio on public.client_errors
  for select to authenticated using ((select auth.uid()) = user_id);
create policy client_errors_crear_lo_mio on public.client_errors
  for insert to authenticated with check ((select auth.uid()) = user_id);

create or replace function public.client_errors_sello() returns trigger
  language plpgsql set search_path = '' as $$
begin
  new.created_at := now();
  return new;
end $$;
drop trigger if exists client_errors_sello on public.client_errors;
create trigger client_errors_sello before insert on public.client_errors
  for each row execute function public.client_errors_sello();
revoke execute on function public.client_errors_sello() from public, anon, authenticated;

-- ─── 3 · bucket capturas (reafirmación reaplicable) ──────────────────────────
-- Mismos valores que 20260930120000. `on conflict do update` solo reafirma
-- privado/límites: si alguien lo hubiera puesto público en el panel, esta
-- migración lo devuelve a privado, que es el estado que el repo promete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('capturas', 'capturas', false, 20971520,
        array['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists capturas_leer_lo_mio   on storage.objects;
drop policy if exists capturas_subir_lo_mio  on storage.objects;
drop policy if exists capturas_borrar_lo_mio on storage.objects;
create policy capturas_leer_lo_mio on storage.objects
  for select to authenticated
  using (bucket_id = 'capturas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy capturas_subir_lo_mio on storage.objects
  for insert to authenticated
  with check (bucket_id = 'capturas' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy capturas_borrar_lo_mio on storage.objects
  for delete to authenticated
  using (bucket_id = 'capturas' and (storage.foldername(name))[1] = (select auth.uid())::text);
-- Sin política de UPDATE, como desde septiembre.

-- ROLLBACK (manual, con el sí del dueño; no pierde data de trading: la
-- apariencia sigue en localStorage y las capturas NO se tocan):
--   drop table public.preferences;
--   drop function public.preferences_sello();
--   drop table public.client_errors;
--   drop function public.client_errors_sello();
--   -- El bucket capturas y sus políticas son de la migración de
--   -- septiembre: no se revierten aquí.
