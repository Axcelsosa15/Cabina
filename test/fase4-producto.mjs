/* FASE 4: producto respetable — preferencias multi-dispositivo,
   observabilidad append-only, bucket capturas reafirmado e importador
   CSV existente verificado (no se crea otro).
   Postgres real (RLS, políticas storage, idempotencia) lo corre
   test/db.mjs con supabase/pruebas/fase4-producto.sql.
   Aquí: la migración declara lo que promete, la fusión de conflicto
   dos-dispositivos no pierde campos, el reportero de errores respeta
   topes/dedupe/flag, y el importador que ya existe cubre mapeador,
   vista previa (dry-run), cola de revisión y deshacer. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../preferencias-sync.js';
import '../observabilidad.js';
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

console.log('\n═══ 1 · la migración declara preferences + client_errors + capturas ═══');
const migs = readdirSync(join(raiz, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort();
const mig = migs.find(f => f.endsWith('_fase4_producto.sql'));
ok(!!mig, 'existe la migración de Fase 4', mig);
ok(/create table if not exists/.test(readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8'))
  && /drop policy if exists/.test(readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8')),
  'y es reaplicable (test/db.mjs exige idempotencia a la última del orden)', mig);
const sql = mig ? readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8') : '';
for (const tabla of ['preferences', 'client_errors']) {
  ok(new RegExp(`create table if not exists public\\.${tabla}`).test(sql), `${tabla}: tabla reaplicable`);
  ok(sql.includes(`alter table public.${tabla} enable row level security`), `${tabla}: RLS activada`);
  ok(sql.includes(`alter table public.${tabla} force row level security`), `${tabla}: RLS forzada`);
  ok(sql.includes(`revoke all on public.${tabla} from anon, public`), `${tabla}: anónimo sin permisos`);
}
for (const pol of ['preferences_leer_lo_mio', 'preferences_crear_lo_mio', 'preferences_cambiar_lo_mio', 'preferences_borrar_lo_mio']) {
  ok(sql.includes(`drop policy if exists ${pol}`) && sql.includes(`create policy ${pol}`),
     `${pol}: política recreada (reaplicable)`);
}
ok(/primary key \(user_id\)/.test(sql), 'preferences: una fila por usuario (upsert idempotente)');
for (const check of ["vista in ('clasica', 'redesign')",
                     "densidad in ('compact', 'balanced', 'comfortable')",
                     "tema in ('light', 'dark', 'system')",
                     "texto in ('small', 'normal', 'large')"]) {
  ok(sql.includes(check), `preferences check: ${check}`);
}
ok(sql.includes('grant select, insert on public.client_errors to authenticated'),
   'client_errors: authenticated solo SELECT+INSERT (append-only)');
ok(!/^\s*grant\s+[^;]*\b(update|delete)\b[^;]*on public\.client_errors/m.test(sql),
   'client_errors: sin grant de update/delete');
ok(!/create policy client_errors_(cambiar|borrar)/.test(sql),
   'client_errors: sin políticas de update/delete');
ok(/char_length\(mensaje\) between 1 and 2000/.test(sql), 'client_errors: mensaje con tope 2000');
ok(sql.includes('create index if not exists client_errors_user_fecha'),
   'client_errors: índice (user_id, created_at desc) para el panel de salud');
ok(/insert into storage\.buckets/.test(sql) && /'capturas', 'capturas', false/.test(sql),
   'capturas: bucket reafirmado privado');
ok(/on conflict \(id\) do update/.test(sql), 'capturas: reafirmación reaplicable');
for (const pol of ['capturas_leer_lo_mio', 'capturas_subir_lo_mio', 'capturas_borrar_lo_mio']) {
  ok(sql.includes(`drop policy if exists ${pol}   on storage.objects`) ||
     sql.includes(`drop policy if exists ${pol}  on storage.objects`) ||
     sql.includes(`drop policy if exists ${pol} on storage.objects`),
     `${pol}: recreada con drop previo`);
  ok(sql.includes(`create policy ${pol} on storage.objects`), `${pol}: existe`);
}
ok((sql.match(/storage\.foldername\(name\)\)\[1\] = \(select auth\.uid\(\)\)::text/g) || []).length === 3,
   'capturas: las 3 políticas exigen carpeta = user_id');
ok(!/create policy capturas_actualizar/.test(sql), 'capturas: sin UPDATE, como desde septiembre');
ok(/createSignedUrl/.test(sql), 'capturas: URLs firmadas documentadas, nunca públicas');
ok(!/service_role|SUPABASE_|eyJ/.test(sql), 'sin credenciales en la migración');
ok(/ROLLBACK/.test(sql) && /drop table public\.preferences/.test(sql) &&
   /drop table public\.client_errors/.test(sql), 'rollback documentado en la migración');

console.log('\n═══ 2 · la prueba SQL promete el veredicto exacto ═══');
const prueba = readFileSync(join(raiz, 'supabase', 'pruebas', 'fase4-producto.sql'), 'utf8');
ok(/raise exception 'RESULTADO %', res/.test(prueba), 'veredicto viaja en el error, no queda data');
for (const cifra of ['A_prefs=1', 'B_lee_prefs=0', 'prefs_idempotente=1', 'A_errores=1',
                     'A_no_edita_errores=true', 'A_no_borra_errores=true',
                     'anonimo_bloqueado=true', 'bucket_privado=true', 'A_intacto=2']) {
  ok(prueba.includes(cifra), `prueba espera ${cifra}`);
}

console.log('\n═══ 3 · conflicto dos dispositivos: cero pérdida por campo ═══');
const sync = globalThis.CabinaPreferenciasSync;
const base = { vista: 'clasica', densidad: 'balanced', tema: 'light', texto: 'normal' };
{
  // iPhone cambia vista; web cambia densidad. Ninguno pisa al otro.
  const { fusion, conflictos } = sync.fusiona(base,
    { ...base, vista: 'redesign' }, { ...base, densidad: 'compact' });
  ok(fusion.vista === 'redesign' && fusion.densidad === 'compact' && conflictos.length === 0,
     'cambios en campos distintos se combinan sin conflicto');
}
{
  const { fusion, conflictos } = sync.fusiona(base,
    { ...base, tema: 'dark' }, { ...base, tema: 'system' });
  ok(fusion.tema === 'dark' && conflictos.length === 1 && conflictos[0].campo === 'tema',
     'mismo campo distinto: gana local y el conflicto se devuelve, no se traga');
}
{
  const { fusion, conflictos } = sync.fusiona(base,
    { ...base, texto: 'large' }, { ...base, texto: 'large' });
  ok(fusion.texto === 'large' && conflictos.length === 0, 'mismo cambio en los dos: sin conflicto');
}
ok(sync.normaliza({ vista: 'inventada', densidad: null }).vista === 'clasica',
   'valor inválido cae al defecto, como appearance.js');
ok(sync.desdeAppearance({ view: 'redesign', density: 'compact', mode: 'dark', text: 'large' }).tema === 'dark',
   'mapeo appearance→fila (mode↔tema)');
ok(sync.haciaAppearance({ vista: 'redesign', densidad: 'compact', tema: 'dark', texto: 'large' }, { accent: 'blue' }).accent === 'blue',
   'mapeo fila→appearance conserva lo que no viaja (acento)');
ok(sync.activado({}) === false && sync.activado({ meta: {} }) === false &&
   sync.activado({ meta: { syncPreferencias: true } }) === true,
   'flag apagado por defecto, opt-in explícito');
{
  let remoto = { ...base, densidad: 'comfortable' };
  const adaptador = {
    leer: async () => ({ ...remoto }),
    escribir: async fila => { remoto = { ...fila }; },
  };
  const r = await sync.sincroniza({ base, local: { ...base, vista: 'redesign' } }, adaptador);
  ok(r.escribio && remoto.vista === 'redesign' && remoto.densidad === 'comfortable',
     'ronda de sync: escribe la fusión, no pisa el cambio remoto');
  const r2 = await sync.sincroniza(r.estado, adaptador);
  ok(!r2.escribio && r2.conflictos.length === 0, 'segunda ronda sin cambios: no escribe');
  let lanzo = false;
  try {
    await sync.sincroniza({ base, local: base },
      { leer: async () => { throw new Error('sin red'); }, escribir: async () => {} });
  } catch (_) { lanzo = true; }
  ok(lanzo, 'fallo de red lanza: el estado local no se pisa con un error');
}

console.log('\n═══ 4 · observabilidad: topes, dedupe, flag ═══');
const obs = globalThis.CabinaObservabilidad;
ok(obs.filaDeError(new Error('x'.repeat(3000)), {}).mensaje.length === 2000,
   'mensaje recortado a 2000, como la constraint');
ok(obs.rutaSegura('#diario?token=secreto&id=123') === '#diario',
   'ruta sin query: los ids no viajan');
ok(obs.activado({}) === false && obs.activado({ meta: { observabilidad: true } }) === true,
   'flag apagado por defecto');
{
  const filas = [];
  const rep = obs.creaReportero(async f => { filas.push(f); }, { ruta: '#diario', version: 'prueba' });
  ok(await rep.reporta(new Error('boom')) === true, 'primer error sale');
  ok(await rep.reporta(new Error('boom')) === false && filas.length === 1,
     'mismo error en sesión: dedupe, no bucle de escrituras');
  const roto = obs.creaReportero(async () => { throw new Error('sin red'); }, {});
  ok(await roto.reporta(new Error('otro')) === false, 'insertar falla: se traga, nunca rompe la sesión');
  ok(obs.instala({}, async () => {}, {}, { addEventListener: () => {} }) === null,
     'sin flag no se instala ningún listener');
}

console.log('\n═══ 5 · importador CSV: ya existe, no se crea otro ═══');
const rutaApp = [join(raiz, 'app.js'),
                 join(raiz, '..', 'cabina-fase3', 'app.js')].find(p => existsSync(p));
if (!rutaApp) {
  console.log('  — SALTADA  importador: app.js no está en este árbol');
} else {
  const app = readFileSync(rutaApp, 'utf8');
  for (const campo of ['"date"', '"instrument"', '"direction"', '"qty"', '"entry"', '"exit"', '"pnl"']) {
    ok(new RegExp(`\\[${campo},`).test(app), `mapeador cubre ${campo}`);
  }
  ok(/function renderImportar\(\)/.test(app), 'renderImportar existe (mapeador + vista previa)');
  ok(/Lo que va a entrar/.test(app), 'vista previa = dry-run de lo que se escribe');
  ok(/impUndo/.test(app) && /Deshacer la importación/.test(app), 'deshacer la importación existe');
  ok(/cola\.hidden = !importadas/.test(app), 'cola de revisión de importadas existe');
  ok(/ambiguas/.test(app), 'lo ambiguo se pregunta, no se adivina');
}

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
