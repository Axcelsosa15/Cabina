-- LA PRUEBA DE LA FASE 2: cuentas, días, lecciones e ideas aíslan,
-- son idempotentes y cuadran con los documentos.
--
-- Mismo patrón que trades.sql: dos usuarios de usar y tirar (A y B) DENTRO
-- de una transacción que termina SIEMPRE con un error a propósito; el
-- veredicto viaja en el mensaje y no queda nada en la base.
--
-- Correr en el editor SQL del proyecto «cabina» (o con execute_sql), o en
-- local vía test/db.mjs. Resultado esperado, exacto:
--
--   RESULTADO A_cuentas=1 A_dias=2 A_lecciones=1 A_ideas=1
--             B_lee_cuentas=0 B_lee_dias=0 B_modifica=0 B_borra=0
--             B_escribe_como_A_bloqueado=true anonimo_bloqueado=true
--             idempotente_dias=2 idempotente_resultado=75.50
--             paridad_dias=true paridad_resultado=true paridad_cuentas=true
--             A_intacto=5
--
-- Cualquier otro número es una fuga o una paridad rota: no se sigue de fase.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  n int; m int; res text := '';
  bloqueado boolean;
  suma_docs numeric; suma_tabla numeric; n_docs int; n_tabla int;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-a@cabina.invalid', now(), now()),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'prueba-b@cabina.invalid', now(), now());

  -- A tiene documentos y su espejo (como lo dejaría el backfill).
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.cabina_docs (path, data) values
    ('settings/main', '{"accounts":[{"id":"prop-1","firm":"Firma","name":"50K","status":"fondeada","size":50000}]}'),
    ('days/2026-12-22', '{"date":"2026-12-22","result":125.50,"trades":2,"broke":false,"closed":true,"note":"bien"}'),
    ('days/2026-12-23', '{"date":"2026-12-23","result":-50.00,"trades":1,"broke":true,"closed":true,"note":"revenge"}'),
    ('journal/j1', '{"date":"2026-12-23","mood":"Frustrado","title":"Revenge","lesson":"Pausa tras perder"}'),
    ('ideas/i1', '{"name":"Vender puts","status":"investigando","risk":"medio","capital":3000}');
  insert into public.accounts (source_path, cuenta_id, firm, name, status, size)
  values ('settings/main#accounts/prop-1', 'prop-1', 'Firma', '50K', 'fondeada', 50000);
  insert into public.days (source_path, fecha, resultado, operaciones, regla_rota, cerrada, nota)
  values ('days/2026-12-22', '2026-12-22', 125.50, 2, false, true, 'bien'),
         ('days/2026-12-23', '2026-12-23', -50.00, 1, true, true, 'revenge');
  insert into public.lessons (source_path, fecha, mood, title, lesson)
  values ('journal/j1', '2026-12-23', 'Frustrado', 'Revenge', 'Pausa tras perder');
  insert into public.ideas (source_path, name, status, risk, capital)
  values ('ideas/i1', 'Vender puts', 'investigando', 'medio', 3000);
  select count(*) into n from public.accounts; res := res || 'A_cuentas=' || n || ' ';
  select count(*) into n from public.days;     res := res || 'A_dias=' || n || ' ';
  select count(*) into n from public.lessons;  res := res || 'A_lecciones=' || n || ' ';
  select count(*) into n from public.ideas;    res := res || 'A_ideas=' || n || ' ';

  -- B intenta todo contra lo de A, en las cuatro tablas.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.accounts; res := res || 'B_lee_cuentas=' || n || ' ';
  select count(*) into n from public.days;     res := res || 'B_lee_dias=' || n || ' ';
  m := 0;
  update public.accounts set size = 1; get diagnostics n = row_count; m := m + n;
  update public.days set resultado = 1; get diagnostics n = row_count; m := m + n;
  update public.lessons set lesson = 'x'; get diagnostics n = row_count; m := m + n;
  update public.ideas set name = 'x'; get diagnostics n = row_count; m := m + n;
  res := res || 'B_modifica=' || m || ' ';
  m := 0;
  delete from public.accounts; get diagnostics n = row_count; m := m + n;
  delete from public.days; get diagnostics n = row_count; m := m + n;
  delete from public.lessons; get diagnostics n = row_count; m := m + n;
  delete from public.ideas; get diagnostics n = row_count; m := m + n;
  res := res || 'B_borra=' || m || ' ';
  bloqueado := false;
  begin
    insert into public.days (user_id, source_path, fecha)
    values (a, 'days/2026-12-24', '2026-12-24');
  exception when others then bloqueado := true;
  end;
  res := res || 'B_escribe_como_A_bloqueado=' || bloqueado || ' ';

  -- Sin sesión: ni leer ninguna de las cuatro.
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  bloqueado := true;
  begin select count(*) into n from public.accounts; bloqueado := false;
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.days; bloqueado := false;
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.lessons; bloqueado := false;
  exception when insufficient_privilege then null; end;
  begin select count(*) into n from public.ideas; bloqueado := false;
  exception when insufficient_privilege then null; end;
  res := res || 'anonimo_bloqueado=' || bloqueado || ' ';

  -- A re-corre el backfill de días: idempotente, el resultado nuevo gana.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.days (source_path, fecha, resultado, operaciones, regla_rota, cerrada, nota)
  values ('days/2026-12-22', '2026-12-22', 125.50, 2, false, true, 'bien')
  on conflict (user_id, source_path) do update
    set resultado = excluded.resultado, operaciones = excluded.operaciones,
        regla_rota = excluded.regla_rota, cerrada = excluded.cerrada, nota = excluded.nota;
  select count(*), coalesce(sum(resultado), 0) into n, suma_tabla from public.days;
  res := res || 'idempotente_dias=' || n || ' idempotente_resultado=' || suma_tabla || ' ';

  -- Paridad contra los documentos: días (conteo y resultado) y cuentas.
  select count(*), coalesce(sum((data->>'result')::numeric), 0)
    into n_docs, suma_docs from public.cabina_docs where coll = 'days';
  select count(*), coalesce(sum(resultado), 0) into n_tabla, suma_tabla from public.days;
  res := res || 'paridad_dias=' || (n_docs = n_tabla) || ' ';
  res := res || 'paridad_resultado=' || (suma_docs = suma_tabla) || ' ';
  select jsonb_array_length(data->'accounts') into n_docs
    from public.cabina_docs where path = 'settings/main';
  select count(*) into n_tabla from public.accounts;
  res := res || 'paridad_cuentas=' || (n_docs = n_tabla) || ' ';

  select (select count(*) from public.accounts) + (select count(*) from public.days)
       + (select count(*) from public.lessons) + (select count(*) from public.ideas) into n;
  res := res || 'A_intacto=' || n;

  raise exception 'RESULTADO %', res;
end $$;
