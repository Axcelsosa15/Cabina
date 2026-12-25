/* FASE 1: espejo relacional de trades — migración, mapeo y dry-run.
   La parte de Postgres real (RLS, idempotencia, paridad en SQL) la corre
   test/db.mjs contra un servidor local con supabase/pruebas/trades.sql.
   Aquí: que la migración declara lo que promete, que el mapeo documento→
   fila es el de la app (mismo motor, hora ET, omitidos honestos) y que el
   backfill sin credenciales no toca la red ni escribe nada. */
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mapeaTrade, paridad, instanteET } from '../supabase/backfill-trades.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

console.log('\n═══ 1 · la migración declara RLS, índices y unicidad ═══');
const migs = readdirSync(join(raiz, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort();
const mig = migs.find(f => f.endsWith('_trades_relacionales.sql'));
ok(!!mig, 'existe la migración de trades', mig);
const sql = mig ? readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8') : '';
ok(/create table if not exists public\.trades/.test(sql), 'tabla reaplicable (if not exists)');
ok(/unique \(user_id, source_path\)/.test(sql), 'unicidad (user_id, source_path): la idempotencia');
for (const idx of ['trades_user_fecha', 'trades_user_setup', 'trades_user_instrumento']) {
  ok(sql.includes(`create index if not exists ${idx}`), `índice ${idx}`);
}
ok(/enable row level security/.test(sql) && /force row level security/.test(sql), 'RLS activada y forzada');
for (const op of ['select', 'insert', 'update', 'delete']) {
  ok(new RegExp(`for ${op} to authenticated`).test(sql), `política ${op} solo autenticado`);
}
ok((sql.match(/auth\.uid\(\)\) = user_id/g) || []).length >= 4, 'las políticas atan auth.uid() = user_id');
ok(/revoke all on public\.trades from anon, public/.test(sql), 'anónimo sin ningún permiso');
ok(/references auth\.users\(id\) on delete cascade/.test(sql), 'user_id referencia auth.users con cascada');
ok(/direccion in \('long', 'short'\)/.test(sql), 'dirección cerrada a long/short');
ok(!/service_role|SUPABASE_|eyJ/.test(sql), 'sin credenciales en la migración');

console.log('\n═══ 2 · mapeo documento → fila (fixture, mismo motor que la app) ═══');
const doc = {
  type: 'futuros', date: '2026-12-22', time: '09:45', instrument: 'MNQ',
  direction: 'long', qty: 2, entry: 21000, exit: 21042.5, stop: 20990,
  setupId: 'at-ema', accountId: 'prop-1', tags: ['a-ny'], notes: 'ruptura',
};
const fila = mapeaTrade('trades/t1', doc);
ok(fila && fila.source_path === 'trades/t1', 'source_path es la ruta del documento');
ok(fila.fecha === '2026-12-22T14:45:00.000Z', '09:45 ET de diciembre = 14:45Z (EST)', fila.fecha);
ok(instanteET('2026-07-15', '09:45') === '2026-07-15T13:45:00.000Z', '09:45 ET de julio = 13:45Z (EDT)');
ok(fila.pnl === 170, 'PnL derivado por el motor: 42.5 pts × $2 × 2 contratos', fila.pnl);
ok(fila.r === 4.25, 'R derivada: 42.5 / 10 de stop', fila.r);
ok(fila.setup === 'at-ema' && fila.cuenta_id === 'prop-1', 'setupId y accountId viajan tal cual');
const manual = mapeaTrade('trades/t2', { ...doc, pnl: 175.5 });
ok(manual.pnl === 175.5, 'pnl manual del documento gana sobre el calculado', manual.pnl);
ok(mapeaTrade('trades/t3', { type: 'inversion', date: '2026-12-22' }) === null, 'inversiones no se espejan');
ok(mapeaTrade('trades/t4', { ...doc, direction: '?' }) === null, 'dirección inválida no inventa fila');
ok(mapeaTrade('trades/t5', { ...doc, date: '' }) === null, 'sin fecha no inventa fila');
const abierta = mapeaTrade('trades/t6', { ...doc, exit: null });
ok(abierta && abierta.pnl === null, 'operación abierta: pnl nulo, nunca 0 inventado', abierta && abierta.pnl);

console.log('\n═══ 3 · paridad al centavo ═══');
const filas = [fila, mapeaTrade('trades/t2', { ...doc, pnl: -50 })];
const p0 = paridad(filas, []);
ok(p0.cuadra === false && p0.faltan.length === 2 && p0.pnlDocumentos === 120, 'tabla vacía: faltan 2, PnL 120', JSON.stringify(p0));
const p1 = paridad(filas, filas.map(f => ({ source_path: f.source_path, pnl: f.pnl })));
ok(p1.cuadra === true, 'espejo completo cuadra');
const p2 = paridad(filas, [{ source_path: 'trades/t1', pnl: 170.01 }, { source_path: 'trades/t2', pnl: -50 }]);
ok(p2.cuadra === false && p2.difieren.length === 1, 'un centavo de diferencia rompe la paridad');

console.log('\n═══ 4 · dry-run sin credenciales: ni red ni escritura ═══');
const env = { ...process.env };
delete env.SUPABASE_URL; delete env.SUPABASE_ANON_KEY; delete env.SUPABASE_ACCESS_TOKEN;
const r = spawnSync(process.execPath, [join(raiz, 'supabase', 'backfill-trades.mjs')], { encoding: 'utf8', env });
ok(r.status === 2, 'sin entorno sale con código 2', `status=${r.status}`);
ok(/Nada se leyó ni se escribió/.test(r.stderr + r.stdout), 'y lo dice sin imprimir secretos');
const script = readFileSync(join(raiz, 'supabase', 'backfill-trades.mjs'), 'utf8');
ok(/process\.argv\.includes\('--apply'\)/.test(script) && /DRY-RUN/.test(script), 'dry-run por defecto, --apply explícito');
ok(!/SUPABASE_SERVICE_ROLE|eyJ[A-Za-z0-9_-]{20,}/.test(script), 'sin clave service_role ni tokens en el script');

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
