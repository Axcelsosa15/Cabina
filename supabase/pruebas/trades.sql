-- LA PRUEBA DE LA FASE 1: el espejo `trades` aisla, es idempotente y cuadra.
--
-- Mismo patrón que aislamiento.sql: dos usuarios de usar y tirar (A y B)
-- DENTRO de una transacción que termina SIEMPRE con un error a propósito;
-- el veredicto viaja en el mensaje y no queda nada en la base.
--
-- Correr en el editor SQL del proyecto «cabina» (o con execute_sql), o en
-- local vía test/db.mjs. Resultado esperado, exacto:
--
--   RESULTADO A_ve_lo_suyo=2 B_lee_de_A=0 B_modifica_de_A=0 B_borra_de_A=0
--             B_escribe_como_A_bloqueado=true anonimo_bloqueado=true
--             idempotente_filas=2 idempotente_pnl=125.50
--             paridad_conteo=true paridad_pnl=true A_intacto=2
--
-- Cualquier otro número es una fuga o una paridad rota: no se sigue de fase.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  n int; m int; res text := '';
  bloqueado boolean;
  suma_docs numeric; suma_trades numeric; n_docs int; n_trades int;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-a@cabina.invalid', now(), now()),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-b@cabina.invalid', now(), now());

  -- A tiene dos documentos y su espejo (como lo dejaría el backfill).
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.cabina_docs (path, data) values
    ('trades/t1', '{"type":"futuros","date":"2026-12-22","time":"09:45","instrument":"MNQ","direction":"long","qty":2,"pnl":175.50}'),
    ('trades/t2', '{"type":"futuros","date":"2026-12-23","time":"10:15","instrument":"MGC","direction":"short","qty":1,"pnl":-50.00}');
  insert into public.trades (source_path, fecha, instrumento, direccion, contratos, pnl, r, setup, cuenta_id, tags)
  values
    ('trades/t1', '2026-12-22T14:45:00Z', 'MNQ', 'long', 2, 175.50, 1.1700, 'at-ema', 'prop-1', '{a-ny}'),
    ('trades/t2', '2026-12-23T15:15:00Z', 'MGC', 'short', 1, -50.00, -0.5000, 'at-ema', 'prop-1', '{}');
  select count(*) into n from public.trades;
  res := res || 'A_ve_lo_suyo=' || n || ' ';

  -- B intenta todo contra lo de A.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.trades;
  res := res || 'B_lee_de_A=' || n || ' ';
  update public.trades set pnl = 999999; get diagnostics m = row_count;
  res := res || 'B_modifica_de_A=' || m || ' ';
  delete from public.trades; get diagnostics m = row_count;
  res := res || 'B_borra_de_A=' || m || ' ';
  bloqueado := false;
  begin
    insert into public.trades (user_id, source_path, fecha, instrumento, direccion, contratos)
    values (a, 'trades/intruso', now(), 'MNQ', 'long', 1);
  exception when others then bloqueado := true;
  end;
  res := res || 'B_escribe_como_A_bloqueado=' || bloqueado || ' ';

  -- Sin sesión: ni leer.
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  bloqueado := false;
  begin
    select count(*) into n from public.trades;
  exception when insufficient_privilege then bloqueado := true;
  end;
  res := res || 'anonimo_bloqueado=' || bloqueado || ' ';

  -- A re-corre el backfill: mismo source_path, pnl corregido. Idempotente:
  -- sigue habiendo 2 filas y el pnl nuevo gana.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.trades (source_path, fecha, instrumento, direccion, contratos, pnl, r, setup, cuenta_id, tags)
  values ('trades/t1', '2026-12-22T14:45:00Z', 'MNQ', 'long', 2, 175.50, 1.1700, 'at-ema', 'prop-1', '{a-ny}')
  on conflict (user_id, source_path) do update
    set fecha = excluded.fecha, instrumento = excluded.instrumento,
        direccion = excluded.direccion, contratos = excluded.contratos,
        pnl = excluded.pnl, r = excluded.r, setup = excluded.setup,
        cuenta_id = excluded.cuenta_id, tags = excluded.tags;
  select count(*), coalesce(sum(pnl), 0) into n, suma_trades from public.trades;
  res := res || 'idempotente_filas=' || n || ' idempotente_pnl=' || suma_trades || ' ';

  -- Paridad contra los documentos: conteo y PnL al centavo.
  select count(*), coalesce(sum((data->>'pnl')::numeric), 0)
    into n_docs, suma_docs
    from public.cabina_docs where coll = 'trades';
  select count(*), coalesce(sum(pnl), 0) into n_trades, suma_trades from public.trades;
  res := res || 'paridad_conteo=' || (n_docs = n_trades) || ' ';
  res := res || 'paridad_pnl=' || (suma_docs = suma_trades) || ' ';

  select count(*) into n from public.trades;
  res := res || 'A_intacto=' || n;

  raise exception 'RESULTADO %', res;
end $$;
