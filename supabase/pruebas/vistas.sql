-- LA PRUEBA DE LA FASE 3: las vistas de analítica aíslan y cuadran.
--
-- Mismo patrón que trades.sql: dos usuarios de usar y tirar (A y B)
-- DENTRO de una transacción que termina SIEMPRE con un error a propósito;
-- el veredicto viaja en el mensaje y no queda nada en la base.
--
-- Lo que se demuestra: (1) security_invoker de verdad — B no ve ni una
-- fila de A en ninguna vista y el anónimo no puede ni leer; (2) paridad
-- vista vs cálculo directo sobre trades (equity acumulado final = suma
-- de PnL, expectancy por setup/hora y resumen mensual al centavo).
--
-- Correr en el editor SQL del proyecto «cabina» (o con execute_sql), o en
-- local vía test/db.mjs. Resultado esperado, exacto:
--
--   RESULTADO A_equity_dias=4 A_equity_final=300.00 B_ve_equity=0
--             B_ve_setup=0 B_ve_hora=0 B_ve_mensual=0 B_ve_cuentas=0
--             anonimo_bloqueado=true paridad_equity=true
--             setup_atema_exp=75.00 setup_atema_pf=5.5000
--             hora9_exp=75.00 mensual_pnl=300.00 mensual_ops=5
--             racha_verde=2 racha_roja=1 reglas_rotas=1
--             cuenta_ops=5 cuenta_pnl=300.00 A_intacto=5
--
-- Cualquier otro número es una fuga (security_invoker roto) o una
-- paridad rota: no se sigue de fase.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  n int; res text := '';
  bloqueado boolean;
  v numeric; w numeric;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-a@cabina.invalid', now(), now()),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-b@cabina.invalid', now(), now());

  -- A: 5 operaciones cerradas (hora civil ET entre paréntesis), 4 días,
  -- 2 setups, 1 cuenta. Equity: 22→150, 23→250, 24→225, 28→300.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.accounts (source_path, cuenta_id, name, status, size)
  values ('settings/main#accounts/prop-1', 'prop-1', '50K', 'fondeada', 50000);
  insert into public.trades (source_path, fecha, instrumento, direccion, contratos, pnl, r, setup, cuenta_id)
  values
    ('trades/t1', '2026-12-22T14:45:00Z', 'MNQ', 'long',  2,  200.00,  2.0000, 'at-ema',  'prop-1'),  -- 09:45 ET
    ('trades/t2', '2026-12-22T14:50:00Z', 'MNQ', 'long',  1,  -50.00, -0.5000, 'at-ema',  'prop-1'),  -- 09:50 ET
    ('trades/t3', '2026-12-23T15:15:00Z', 'MGC', 'short', 1,  100.00,  1.0000, 'ruptura', 'prop-1'),  -- 10:15 ET
    ('trades/t4', '2026-12-24T15:20:00Z', 'MNQ', 'long',  1,  -25.00, -0.2500, 'ruptura', 'prop-1'),  -- 10:20 ET
    ('trades/t5', '2026-12-28T16:00:00Z', 'MNQ', 'long',  1,   75.00,  0.7500, 'at-ema',  'prop-1');  -- 11:00 ET
  insert into public.days (source_path, fecha, resultado, operaciones, regla_rota, cerrada)
  values
    ('days/2026-12-22', '2026-12-22', 150.00, 2, false, true),
    ('days/2026-12-23', '2026-12-23', 100.00, 1, false, true),
    ('days/2026-12-24', '2026-12-24', -25.00, 1, true,  true),
    ('days/2026-12-28', '2026-12-28',  75.00, 1, false, true);

  select count(*) into n from public.equity_diaria;
  res := res || 'A_equity_dias=' || n || ' ';
  select pnl_acumulado into v from public.equity_diaria order by dia desc limit 1;
  res := res || 'A_equity_final=' || v || ' ';

  -- B no ve nada de A en ninguna vista (security_invoker + RLS).
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.equity_diaria;    res := res || 'B_ve_equity='   || n || ' ';
  select count(*) into n from public.expectancy_setup; res := res || 'B_ve_setup='    || n || ' ';
  select count(*) into n from public.expectancy_hora;  res := res || 'B_ve_hora='     || n || ' ';
  select count(*) into n from public.resumen_mensual;  res := res || 'B_ve_mensual='  || n || ' ';
  select count(*) into n from public.cuentas_resumen;  res := res || 'B_ve_cuentas='  || n || ' ';

  -- Sin sesión: ni leer.
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  bloqueado := false;
  begin
    select count(*) into n from public.equity_diaria;
  exception when insufficient_privilege then bloqueado := true;
  end;
  res := res || 'anonimo_bloqueado=' || bloqueado || ' ';

  -- A otra vez: paridad vista vs cálculo directo sobre la tabla.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  select pnl_acumulado into v from public.equity_diaria order by dia desc limit 1;
  select sum(pnl) into w from public.trades where pnl is not null;
  res := res || 'paridad_equity=' || (v = w) || ' ';

  select expectancy_pnl, profit_factor into v, w
    from public.expectancy_setup where setup = 'at-ema';
  res := res || 'setup_atema_exp=' || v || ' setup_atema_pf=' || w || ' ';

  select expectancy_pnl into v from public.expectancy_hora where hora_et = 9;
  res := res || 'hora9_exp=' || v || ' ';

  select pnl_total, operaciones into v, n
    from public.resumen_mensual where mes = '2026-12-01';
  res := res || 'mensual_pnl=' || v || ' mensual_ops=' || n || ' ';
  select racha_verde_max into n from public.resumen_mensual where mes = '2026-12-01';
  res := res || 'racha_verde=' || n || ' ';
  select racha_roja_max into n from public.resumen_mensual where mes = '2026-12-01';
  res := res || 'racha_roja=' || n || ' ';
  select reglas_rotas into n from public.resumen_mensual where mes = '2026-12-01';
  res := res || 'reglas_rotas=' || n || ' ';

  select operaciones, pnl_total into n, v
    from public.cuentas_resumen where cuenta_id = 'prop-1';
  res := res || 'cuenta_ops=' || n || ' cuenta_pnl=' || v || ' ';

  select count(*) into n from public.trades;
  res := res || 'A_intacto=' || n;

  raise exception 'RESULTADO %', res;
end $$;
