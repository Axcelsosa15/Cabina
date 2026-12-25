/* FASE 3: vistas de analítica + API propia — migración, comparador de
   paridad y Edge Functions. Postgres real (security_invoker, RLS,
   paridad SQL) lo corre test/db.mjs con supabase/pruebas/vistas.sql.
   Aquí: la migración declara lo que promete, la analítica desde
   documentos y desde filas coincide al centavo, y las funciones leen
   con el JWT del usuario sin secretos en el repo. */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { analiticaDesdeDocs, analiticaDesdeFilas, comparaParidad } from '../supabase/comparador-paridad.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

console.log('\n═══ 1 · la migración declara las 5 vistas con security_invoker ═══');
const migs = readdirSync(join(raiz, 'supabase', 'migrations')).filter(f => f.endsWith('.sql')).sort();
const mig = migs.find(f => f.endsWith('_vistas_analitica.sql'));
ok(!!mig, 'existe la migración de Fase 3', mig);
ok(migs.indexOf(mig) + 1 === migs.findIndex(f => f.endsWith('_fase4_producto.sql')), 'y va justo antes de la de Fase 4 (orden cronológico)', mig);
const sql = mig ? readFileSync(join(raiz, 'supabase', 'migrations', mig), 'utf8') : '';
const vistas = ['equity_diaria', 'expectancy_setup', 'expectancy_hora', 'resumen_mensual', 'cuentas_resumen'];
for (const v of vistas) {
  ok(new RegExp(`create or replace view public\\.${v}\\s+with \\(security_invoker = true\\)`).test(sql),
     `${v}: vista reaplicable con security_invoker`);
  ok(sql.includes(`revoke all on public.${v} from anon, public`), `${v}: anónimo sin permisos`);
  ok(sql.includes(`grant select on public.${v} to authenticated`), `${v}: authenticated sólo SELECT`);
}
ok(!/security_definer/.test(sql), 'ninguna vista security_definer (saltaría la RLS)');
ok((sql.match(/at time zone 'America\/New_York'/g) || []).length >= 4, 'día y hora civiles ET, como el diario');
ok(/pnl is not null/.test(sql), 'sólo cerradas: PnL nulo fuera, nunca 0 inventado');
ok(/left join public\.trades/.test(sql), 'cuentas_resumen: cuenta sin operaciones sigue existiendo');
ok(!/service_role|SUPABASE_|eyJ/.test(sql), 'sin credenciales en la migración');
ok(/ROLLBACK/.test(sql) && /drop view/.test(sql), 'rollback documentado en la migración');

console.log('\n═══ 2 · comparador: documentos vs filas, al centavo ═══');
/* Fixture: las mismas 5 operaciones de supabase/pruebas/vistas.sql.
   Documentos con pnl manual y stop que da la R de la fila; filas
   escritas a mano como las dejaría el espejo. */
/* Stop a 50 pts con 1 contrato MNQ ($2/pt) = riesgo $100: la R del
   motor (PnL/riesgo) da 2 / -0.5 / 1 / -0.25 / 0.75, como en las filas. */
const doc = (date, time, direction, pnl, setupId) => ({
  type: 'futuros', date, time, instrument: 'MNQ', direction, qty: 1,
  entry: 21000, exit: direction === 'short' ? 20950 : 21050,
  stop: direction === 'short' ? 21050 : 20950,
  pnl, setupId, accountId: 'prop-1',
});
const docs = {
  'trades/t1': doc('2026-12-22', '09:45', 'long', 200, 'at-ema'),
  'trades/t2': doc('2026-12-22', '09:50', 'long', -50, 'at-ema'),
  'trades/t3': doc('2026-12-23', '10:15', 'short', 100, 'ruptura'),
  'trades/t4': doc('2026-12-24', '10:20', 'long', -25, 'ruptura'),
  'trades/t5': doc('2026-12-28', '11:00', 'long', 75, 'at-ema'),
};
const diasDocs = {
  'days/2026-12-22': { date: '2026-12-22', result: 150, trades: 2, closed: true },
  'days/2026-12-23': { date: '2026-12-23', result: 100, trades: 1, closed: true },
  'days/2026-12-24': { date: '2026-12-24', result: -25, trades: 1, broke: true, closed: true },
  'days/2026-12-28': { date: '2026-12-28', result: 75, trades: 1, closed: true },
};
const fila = (fecha, pnl, r, setup) => ({ fecha, pnl, r, setup, cuenta_id: 'prop-1' });
const filas = [
  fila('2026-12-22T14:45:00Z', 200, 2, 'at-ema'),
  fila('2026-12-22T14:50:00Z', -50, -0.5, 'at-ema'),
  fila('2026-12-23T15:15:00Z', 100, 1, 'ruptura'),
  fila('2026-12-24T15:20:00Z', -25, -0.25, 'ruptura'),
  fila('2026-12-28T16:00:00Z', 75, 0.75, 'at-ema'),
];
const diasFilas = [
  { fecha: '2026-12-22', regla_rota: false },
  { fecha: '2026-12-23', regla_rota: false },
  { fecha: '2026-12-24', regla_rota: true },
  { fecha: '2026-12-28', regla_rota: false },
];
const desdeDocs = analiticaDesdeDocs(docs, diasDocs);
const desdeFilas = analiticaDesdeFilas(filas, diasFilas);
const par = comparaParidad(desdeDocs, desdeFilas);
ok(par.cuadra === true, 'documentos y filas dan la misma analítica', JSON.stringify(par.difieren));
ok(desdeFilas.equity_diaria.length === 4 &&
   desdeFilas.equity_diaria[3].pnl_acumulado === 300, 'equity: 4 días, acumulado final $300.00');
const atema = desdeFilas.expectancy_setup.find(s => s.clave === 'at-ema');
ok(atema && atema.expectancy_pnl === 75 && atema.profit_factor === 5.5 && atema.expectancy_r === 0.75,
   'expectancy at-ema: $75.00, PF 5.5, R 0.75', JSON.stringify(atema));
const hora9 = desdeFilas.expectancy_hora.find(h => h.clave === 9);
ok(hora9 && hora9.expectancy_pnl === 75 && hora9.operaciones === 2, 'hora 9 ET: expectancy $75.00 en 2 ops');
const mes = desdeFilas.resumen_mensual[0];
ok(mes && mes.mes === '2026-12-01' && mes.pnl_total === 300 && mes.operaciones === 5 &&
   mes.racha_verde_max === 2 && mes.racha_roja_max === 1 && mes.reglas_rotas === 1,
   'mensual dic: $300.00, 5 ops, rachas 2/1, 1 regla rota', JSON.stringify(mes));
const roto = comparaParidad(desdeDocs,
  analiticaDesdeFilas(filas.map((f, i) => i === 0 ? { ...f, pnl: 200.01 } : f), diasFilas));
ok(roto.cuadra === false && roto.difieren.length === 4,
   'un centavo en una fila rompe las 4 secciones', roto.difieren.join(','));

console.log('\n═══ 3 · Edge Functions: JWT del usuario, formato del export, sin secretos ═══');
const compartido = join(raiz, 'supabase', 'functions', '_shared', 'recap.ts');
ok(existsSync(compartido), 'existe _shared/recap.ts');
const ts = existsSync(compartido) ? readFileSync(compartido, 'utf8') : '';
for (const fn of ['recap-semanal', 'export-agente']) {
  const p = join(raiz, 'supabase', 'functions', fn, 'index.ts');
  ok(existsSync(p) && /Deno\.serve\(handler/.test(readFileSync(p, 'utf8')),
     `${fn}: Deno.serve con el handler compartido (sin desplegar)`);
}
ok(/Authorization/.test(ts) && /Bearer/.test(ts), 'exige el JWT del usuario');
ok(/apikey: anon/.test(ts) && /Deno\.env\.get\("SUPABASE_ANON_KEY"\)/.test(ts),
   'clave pública del entorno de la plataforma, no del repo');
ok(!/service_role|SUPABASE_SERVICE|eyJ[A-Za-z0-9_-]{20,}/.test(ts),
   'sin clave de servicio ni tokens en el código');
for (const seccion of ['tipo: recap-semanal', '## Resumen', '## Operaciones', '## Días', '## Datos crudos', 'cabina-semana-']) {
  ok(ts.includes(seccion), `formato «Exportar semana para agente»: ${seccion}`);
}
ok(/rest\/v1\/trades\?/.test(ts) || /"trades\?select=/.test(ts), 'lee la tabla trades vía PostgREST');
ok(/Content-Disposition/.test(ts), 'export-agente descarga con nombre de archivo');

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
