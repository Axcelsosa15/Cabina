-- FASE 3 DE CRECIMIENTO: lecturas desde tablas (vistas de analítica).
--
-- QUÉ ES. Vistas de sólo lectura sobre los espejos de Fase 1/2 (`trades`,
-- `days`, `accounts`): equity diaria, expectancy por setup y por hora ET,
-- resumen mensual con rachas y resumen por cuenta. La app SIGUE leyendo
-- `cabina_docs`; nada lee estas vistas todavía en producción. Son la
-- preparación para que la analítica pase a SQL (Fase 3) sin cambiar la
-- fuente de verdad: si una vista sale mal, se borra y no se pierde nada.
--
-- PRIVACIDAD. `security_invoker = true` en todas: la vista se ejecuta con
-- los permisos y la RLS de quien consulta, no del dueño de la vista. Sin
-- esto, una vista en Postgres corre como su dueño y saltaría la RLS de
-- las tablas — exactamente la fuga que las pruebas de aislamiento cazan.
-- Anónimo sin ningún permiso; `authenticated` sólo SELECT.
-- Ver supabase/pruebas/vistas.sql.
--
-- FECHA CIVIL ET. El día de una operación es su fecha civil de
-- America/New_York, la misma clave que archiva `days/<fecha>` y que usa
-- la exportación semanal. `fecha` guarda el instante; aquí se convierte
-- con `at time zone 'America/New_York'` antes de agrupar.
--
-- SÓLO CERRADAS. PnL nulo = operación abierta o no calculable: queda
-- fuera de la analítica, nunca cuenta como 0.
--
-- REAPLICABLE. `create or replace view` + revoke/grant repetibles: correr
-- la migración dos veces no rompe nada (test/db.mjs aplica la última dos
-- veces y lo exige).

-- ── Equity diaria: PnL por día civil ET y acumulado ─────────────────────
create or replace view public.equity_diaria
  with (security_invoker = true) as
select
  user_id,
  (fecha at time zone 'America/New_York')::date as dia,
  count(*)::int                                  as operaciones,
  round(sum(pnl), 2)                             as pnl_dia,
  round(sum(sum(pnl)) over (
    partition by user_id
    order by (fecha at time zone 'America/New_York')::date
  ), 2)                                          as pnl_acumulado
from public.trades
where pnl is not null
group by user_id, (fecha at time zone 'America/New_York')::date;

-- ── Expectancy por setup ─────────────────────────────────────────────────
create or replace view public.expectancy_setup
  with (security_invoker = true) as
select
  user_id,
  coalesce(setup, '(sin setup)')                       as setup,
  count(*)::int                                        as operaciones,
  count(*) filter (where pnl > 0)::int                 as ganadoras,
  round(avg(case when pnl > 0 then 1 else 0 end), 4)   as winrate,
  round(sum(pnl), 2)                                   as pnl_total,
  round(avg(pnl), 2)                                   as expectancy_pnl,
  round(avg(r), 4)                                     as expectancy_r,
  case when sum(pnl) filter (where pnl < 0) < 0
       then round(sum(pnl) filter (where pnl > 0)
                  / abs(sum(pnl) filter (where pnl < 0)), 4)
  end                                                  as profit_factor
from public.trades
where pnl is not null
group by user_id, coalesce(setup, '(sin setup)');

-- ── Expectancy por hora ET ───────────────────────────────────────────────
create or replace view public.expectancy_hora
  with (security_invoker = true) as
select
  user_id,
  extract(hour from (fecha at time zone 'America/New_York'))::int as hora_et,
  count(*)::int                                        as operaciones,
  count(*) filter (where pnl > 0)::int                 as ganadoras,
  round(avg(case when pnl > 0 then 1 else 0 end), 4)   as winrate,
  round(sum(pnl), 2)                                   as pnl_total,
  round(avg(pnl), 2)                                   as expectancy_pnl,
  round(avg(r), 4)                                     as expectancy_r,
  case when sum(pnl) filter (where pnl < 0) < 0
       then round(sum(pnl) filter (where pnl > 0)
                  / abs(sum(pnl) filter (where pnl < 0)), 4)
  end                                                  as profit_factor
from public.trades
where pnl is not null
group by user_id, extract(hour from (fecha at time zone 'America/New_York'));

-- ── Resumen mensual con rachas de días ───────────────────────────────────
-- Rachas sobre días civiles CON PnL (equity_diaria), días calendario
-- consecutivos: una racha verde de 2 es lunes y martes en verde; si el
-- miércoles no se operó, la racha se corta (gaps-and-islands por fecha).
create or replace view public.resumen_mensual
  with (security_invoker = true) as
with dias as (
  select
    user_id,
    dia,
    pnl_dia,
    date_trunc('month', dia)::date as mes,
    case when pnl_dia > 0 then 'verde' when pnl_dia < 0 then 'roja' else 'plano' end as signo,
    dia - (row_number() over (
      partition by user_id, date_trunc('month', dia),
                   case when pnl_dia > 0 then 'verde' when pnl_dia < 0 then 'roja' else 'plano' end
      order by dia
    ))::int as isla
  from public.equity_diaria
),
rachas as (
  select user_id, mes,
    coalesce(max(largo) filter (where signo = 'verde'), 0)::int as racha_verde_max,
    coalesce(max(largo) filter (where signo = 'roja'), 0)::int  as racha_roja_max
  from (
    select user_id, mes, signo, count(*) as largo
    from dias group by user_id, mes, signo, isla
  ) i
  group by user_id, mes
),
ops as (
  select
    user_id,
    date_trunc('month', (fecha at time zone 'America/New_York'))::date as mes,
    count(*)::int                                        as operaciones,
    count(distinct (fecha at time zone 'America/New_York')::date)::int as dias_operados,
    round(avg(case when pnl > 0 then 1 else 0 end), 4)   as winrate,
    round(sum(pnl), 2)                                   as pnl_total,
    round(avg(pnl), 2)                                   as expectancy_pnl,
    round(avg(r), 4)                                     as expectancy_r
  from public.trades
  where pnl is not null
  group by user_id, date_trunc('month', (fecha at time zone 'America/New_York'))
),
diario as (
  select
    user_id,
    date_trunc('month', fecha)::date as mes,
    count(*)::int                    as dias_registrados,
    count(*) filter (where regla_rota)::int as reglas_rotas
  from public.days
  group by user_id, date_trunc('month', fecha)
)
select
  o.user_id,
  o.mes,
  o.operaciones,
  o.dias_operados,
  o.winrate,
  o.pnl_total,
  o.expectancy_pnl,
  o.expectancy_r,
  r.racha_verde_max,
  r.racha_roja_max,
  coalesce(d.dias_registrados, 0) as dias_registrados,
  coalesce(d.reglas_rotas, 0)     as reglas_rotas
from ops o
join rachas r on r.user_id = o.user_id and r.mes = o.mes
left join diario d on d.user_id = o.user_id and d.mes = o.mes;

-- ── Resumen por cuenta (accounts ⋈ trades) ───────────────────────────────
-- La cuenta existe aunque no tenga operaciones espejadas: left join, y
-- los agregados de trades salen 0/nulos honestos, nunca inventados.
create or replace view public.cuentas_resumen
  with (security_invoker = true) as
select
  a.user_id,
  a.cuenta_id,
  a.name,
  a.status,
  a.size,
  count(t.id) filter (where t.pnl is not null)::int as operaciones,
  round(coalesce(sum(t.pnl), 0), 2)                 as pnl_total,
  round(avg(t.pnl), 2)                              as expectancy_pnl
from public.accounts a
left join public.trades t
  on t.user_id = a.user_id and t.cuenta_id = a.cuenta_id
group by a.user_id, a.cuenta_id, a.name, a.status, a.size;

-- Nadie sin sesión lee las vistas; con sesión, sólo SELECT y la RLS de
-- las tablas manda vía security_invoker.
revoke all on public.equity_diaria from anon, public;
revoke all on public.expectancy_setup from anon, public;
revoke all on public.expectancy_hora from anon, public;
revoke all on public.resumen_mensual from anon, public;
revoke all on public.cuentas_resumen from anon, public;
grant select on public.equity_diaria to authenticated;
grant select on public.expectancy_setup to authenticated;
grant select on public.expectancy_hora to authenticated;
grant select on public.resumen_mensual to authenticated;
grant select on public.cuentas_resumen to authenticated;

-- ROLLBACK (manual, con el sí del dueño; no pierde data: las vistas no
-- guardan nada y la fuente sigue siendo cabina_docs):
--   drop view public.cuentas_resumen, public.resumen_mensual,
--             public.expectancy_hora, public.expectancy_setup,
--             public.equity_diaria;
