-- FASE 1 DE CRECIMIENTO: trades relacionales (espejo de cabina_docs).
--
-- QUÉ ES. Una tabla `public.trades` que espeja los documentos `trades/<id>`
-- de tipo futuros. La app SIGUE leyendo y escribiendo `cabina_docs`; esta
-- tabla es aditiva: nada la lee todavía (Fase 3) y borrarla no pierde nada,
-- porque la fuente de verdad sigue siendo el documento. El espejo se llena
-- con `herramientas/backfill-trades.mjs` (idempotente, dry-run por defecto)
-- y, cuando se cablee, con la doble escritura diseñada en
-- `supabase/README.md` (apagada por defecto tras flag).
--
-- IDEMPOTENCIA. `source_path` es la ruta del documento (`trades/<id>`) y es
-- única por usuario: re-correr el backfill actualiza la misma fila en vez de
-- duplicarla (`on conflict (user_id, source_path) do update`). Sin esto, cada
-- corrida del backfill inflaría el conteo y la paridad sería imposible.
--
-- PNL Y R DERIVADOS. En el documento, `pnl` es opcional y la R no se guarda:
-- los deriva el motor (`QE.calcularTradeApp`). Las columnas `pnl`/`r` de aquí
-- guardan ese valor DERIVADO al momento de espejar, redondeado a centavo /
-- 4 decimales, para que la paridad contra la app sea comprobable al centavo.
-- Si el motor cambia su cálculo, se re-corre el backfill y las filas se
-- actualizan: por eso el espejo nunca es la fuente de verdad.
--
-- PRIVACIDAD. La misma que cabina_docs: RLS activada y forzada, cuatro
-- políticas `auth.uid() = user_id`, anónimo sin ningún permiso. Ver
-- supabase/pruebas/trades.sql.
--
-- REAPLICABLE. Como la migración OCC, esta tiene que poder aplicarse dos
-- veces sin romperse (el dueño la aplica a mano): `if not exists` en tabla e
-- índices, políticas recreadas con drop previo, trigger recreado.
-- test/db.mjs aplica la última migración dos veces y lo exige.

-- gen_random_uuid() es núcleo desde Postgres 13: no hace falta pgcrypto.
create table if not exists public.trades (
  id          uuid        not null default gen_random_uuid(),
  user_id     uuid        not null default auth.uid() references auth.users(id) on delete cascade,
  -- Ruta del documento espejado: la clave de idempotencia del backfill.
  source_path text        not null,
  -- Instante de entrada: `date` + `time` del documento, hora civil de
  -- America/New_York convertida a instante por el backfill.
  fecha       timestamptz not null,
  instrumento text        not null,
  direccion   text        not null,
  contratos   numeric     not null,
  entrada     numeric,
  salida      numeric,
  -- Derivados por el motor al espejar (ver cabecera). Nulos si la operación
  -- sigue abierta o el motor no puede calcularla: nunca un 0 inventado.
  pnl         numeric(14,2),
  r           numeric(10,4),
  -- `setupId` del documento (id del playbook), no el nombre: el nombre puede
  -- cambiar y la historia no debe reescribirse.
  setup       text,
  cuenta_id   text,
  tags        text[]      not null default '{}',
  notas       text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  primary key (id),
  constraint trades_source_path_unico unique (user_id, source_path),
  constraint trades_source_path_forma check (source_path ~ '^trades/[A-Za-z0-9_.~:@+-]+$'),
  constraint trades_direccion check (direccion in ('long', 'short')),
  constraint trades_contratos_positivos check (contratos > 0)
);

create index if not exists trades_user_fecha       on public.trades (user_id, fecha);
create index if not exists trades_user_setup       on public.trades (user_id, setup);
create index if not exists trades_user_instrumento on public.trades (user_id, instrumento);

alter table public.trades enable row level security;
alter table public.trades force row level security;

-- Nadie sin sesión toca la tabla, ni siquiera con la clave pública.
revoke all on public.trades from anon, public;
grant select, insert, update, delete on public.trades to authenticated;

drop policy if exists trades_leer_lo_mio   on public.trades;
drop policy if exists trades_crear_lo_mio  on public.trades;
drop policy if exists trades_cambiar_lo_mio on public.trades;
drop policy if exists trades_borrar_lo_mio on public.trades;
create policy trades_leer_lo_mio on public.trades
  for select to authenticated using ((select auth.uid()) = user_id);
create policy trades_crear_lo_mio on public.trades
  for insert to authenticated with check ((select auth.uid()) = user_id);
create policy trades_cambiar_lo_mio on public.trades
  for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy trades_borrar_lo_mio on public.trades
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Sellos del servidor, como en cabina_docs: created_at no se reescribe,
-- updated_at lo pone la base y user_id no cambia de dueño en un update.
create or replace function public.trades_sello() returns trigger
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
drop trigger if exists trades_sello on public.trades;
create trigger trades_sello before insert or update on public.trades
  for each row execute function public.trades_sello();
revoke execute on function public.trades_sello() from public, anon, authenticated;

-- ROLLBACK (manual, con el sí del dueño; no pierde data: la fuente sigue
-- siendo cabina_docs):
--   drop table public.trades;
--   drop function public.trades_sello();
