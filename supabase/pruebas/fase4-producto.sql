-- LA PRUEBA DE LA FASE 4: preferencias aíslan y son idempotentes,
-- client_errors es append-only para su dueño, y el bucket capturas sigue
-- privado con carpetas por usuario tras la reafirmación.
--
-- Mismo patrón que aislamiento.sql: dos usuarios de usar y tirar (A y B)
-- DENTRO de una transacción que termina SIEMPRE con un error a propósito;
-- el veredicto viaja en el mensaje y no queda nada en la base.
--
-- Correr en el editor SQL del proyecto «cabina» (o con execute_sql), o en
-- local vía test/db.mjs. Resultado esperado, exacto:
--
--   RESULTADO A_prefs=1 B_lee_prefs=0 B_modifica_prefs=0
--             B_escribe_como_A_bloqueado=true B_lee_errores=0
--             B_lee_captura_de_A=0 B_sube_en_carpeta_de_A_bloqueado=true
--             prefs_idempotente=1 prefs_vista=redesign
--             prefs_invalida_bloqueada=true A_errores=1
--             A_no_edita_errores=true A_no_borra_errores=true
--             error_largo_bloqueado=true anonimo_bloqueado=true
--             bucket_privado=true A_intacto=2
--
-- Cualquier otro número es una fuga o una garantía rota: no se sigue.
do $$
declare
  a uuid := gen_random_uuid();
  b uuid := gen_random_uuid();
  n int; m int; res text := '';
  bloqueado boolean;
  v text;
begin
  insert into auth.users (id, instance_id, aud, role, email, created_at, updated_at)
  values (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fase4-a@cabina.invalid', now(), now()),
         (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'fase4-b@cabina.invalid', now(), now());

  -- A guarda sus preferencias y un error de cliente.
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.preferences (vista, densidad, tema, texto)
  values ('redesign', 'compact', 'dark', 'large');
  select count(*) into n from public.preferences;
  res := res || 'A_prefs=' || n || ' ';
  insert into public.client_errors (mensaje, ruta, version)
  values ('TypeError de prueba', '#diario', 'fase4-prueba');
  insert into storage.objects (bucket_id, name, owner_id)
  values ('capturas', a::text || '/c1', a::text);

  -- B intenta todo contra lo de A.
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  select count(*) into n from public.preferences;
  res := res || 'B_lee_prefs=' || n || ' ';
  update public.preferences set vista = 'clasica'; get diagnostics m = row_count;
  res := res || 'B_modifica_prefs=' || m || ' ';
  bloqueado := false;
  begin
    insert into public.preferences (user_id, vista) values (a, 'clasica');
  exception when others then bloqueado := true;
  end;
  res := res || 'B_escribe_como_A_bloqueado=' || bloqueado || ' ';
  select count(*) into n from public.client_errors;
  res := res || 'B_lee_errores=' || n || ' ';
  select count(*) into n from storage.objects where bucket_id = 'capturas';
  res := res || 'B_lee_captura_de_A=' || n || ' ';
  bloqueado := false;
  begin
    insert into storage.objects (bucket_id, name, owner_id)
    values ('capturas', a::text || '/intruso', b::text);
  exception when others then bloqueado := true;
  end;
  res := res || 'B_sube_en_carpeta_de_A_bloqueado=' || bloqueado || ' ';

  -- A re-sincroniza (upsert por user_id): sigue habiendo 1 fila.
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  insert into public.preferences (vista, densidad, tema, texto)
  values ('redesign', 'comfortable', 'dark', 'large')
  on conflict (user_id) do update
    set vista = excluded.vista, densidad = excluded.densidad,
        tema = excluded.tema, texto = excluded.texto;
  select count(*) into n from public.preferences;
  res := res || 'prefs_idempotente=' || n || ' ';
  select vista into v from public.preferences;
  res := res || 'prefs_vista=' || v || ' ';
  bloqueado := false;
  begin
    update public.preferences set vista = 'inventada';
  exception when others then bloqueado := true;
  end;
  res := res || 'prefs_invalida_bloqueada=' || bloqueado || ' ';

  -- client_errors: ni el dueño edita ni borra; mensaje con tope.
  select count(*) into n from public.client_errors;
  res := res || 'A_errores=' || n || ' ';
  bloqueado := false;
  begin
    update public.client_errors set mensaje = 'reescrito';
  exception when others then bloqueado := true;
  end;
  res := res || 'A_no_edita_errores=' || bloqueado || ' ';
  bloqueado := false;
  begin
    delete from public.client_errors;
  exception when others then bloqueado := true;
  end;
  res := res || 'A_no_borra_errores=' || bloqueado || ' ';
  bloqueado := false;
  begin
    insert into public.client_errors (mensaje) values (repeat('x', 2001));
  exception when others then bloqueado := true;
  end;
  res := res || 'error_largo_bloqueado=' || bloqueado || ' ';

  -- Sin sesión: ni leer preferencias.
  perform set_config('role', 'anon', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  bloqueado := false;
  begin
    select count(*) into n from public.preferences;
  exception when insufficient_privilege then bloqueado := true;
  end;
  res := res || 'anonimo_bloqueado=' || bloqueado || ' ';

  -- El bucket sigue privado y lo de A sigue intacto (prefs + error).
  perform set_config('role', 'postgres', true);
  select (not public) into bloqueado from storage.buckets where id = 'capturas';
  res := res || 'bucket_privado=' || coalesce(bloqueado, false) || ' ';
  select (select count(*) from public.preferences where user_id = a)
       + (select count(*) from public.client_errors where user_id = a) into n;
  res := res || 'A_intacto=' || n;

  raise exception 'RESULTADO %', res;
end $$;
