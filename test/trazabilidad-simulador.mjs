/* Trazabilidad de cada centavo + simulador de escenarios.
   Modelo puro: trazabilidad.js. Datos sintéticos. */
import '../trazabilidad.js';
import { readFileSync } from 'node:fs';
const T = globalThis.CabinaTraza;

const fallos = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

console.log('\n═══ ventanas civiles ═══');
ok(T.ventana('hoy', '2026-12-24').desde === '2026-12-24', 'hoy = hoy');
const sem = T.ventana('semana', '2026-12-24');
ok(sem.desde === '2026-12-21' && sem.hasta === '2026-12-27', 'semana lunes-domingo', sem.desde + '→' + sem.hasta);
ok(T.ventana('mes', '2026-12-24').hasta === '2026-12-31', 'mes cierra el 31');
ok(T.ventana('mes', '2027-02-10').hasta === '2027-02-28', 'febrero cierra el 28');

const trades = [
  { id: 'a', date: '2026-12-24', time: '09:45', instrument: 'MNQ', direction: 'long', accountId: 'c1', cuenta: 'Prop 50k', pnlEff: 420.10, rReal: 2.8, setup: 'EMA' },
  { id: 'b', date: '2026-12-24', time: '10:30', instrument: 'MGC', direction: 'short', accountId: 'c1', cuenta: 'Prop 50k', pnlEff: -150.25, rReal: -1 },
  { id: 'c', date: '2026-12-23', time: '09:50', instrument: 'MNQ', direction: 'long', accountId: 'c2', cuenta: 'Paper', pnlEff: 230.15, rReal: 1.53 },
  { id: 'd', date: '2026-12-21', time: '11:00', instrument: 'MNQ', direction: 'short', accountId: 'c1', cuenta: 'Prop 50k', pnlEff: -99.99, rReal: -0.67 },
  { id: 'e', date: '2026-12-20', time: '11:00', instrument: 'MNQ', direction: 'long', accountId: 'c1', cuenta: 'Prop 50k', pnlEff: 999 },
  { id: 'f', date: '2026-12-24', time: '12:00', instrument: 'MNQ', direction: 'long', accountId: 'c1', cuenta: 'Prop 50k', pnlEff: null },
];

console.log('\n═══ composición exacta ═══');
const hoy = T.composicion(trades, T.ventana('hoy', '2026-12-24'));
ok(hoy.n === 2 && hoy.sinPnl === 1, 'hoy: 2 con resultado, 1 sin pnl contada aparte');
ok(hoy.totalCentavos === 26985 && hoy.diferenciaCentavos === 0, 'hoy suma $269.85 al centavo', hoy.total);
ok(hoy.porCuenta.length === 1 && hoy.porCuenta[0].centavos === 26985, 'subtotal por cuenta cuadra');
const semana = T.composicion(trades, T.ventana('semana', '2026-12-24'));
ok(semana.n === 4 && semana.totalCentavos === 40001, 'semana suma $400.01 (fuera el domingo previo)', semana.total);
ok(semana.porFecha.reduce((s, x) => s + x.centavos, 0) === semana.totalCentavos, 'subtotales por fecha suman el total');
ok(semana.porCuenta.reduce((s, x) => s + x.centavos, 0) === semana.totalCentavos, 'subtotales por cuenta suman el total');
ok(semana.lineas[0].id === 'd' && semana.lineas.every(l => l.id), 'líneas ordenadas con id para drill-down');
const soloC1 = T.composicion(trades, { desde: '2026-12-21', hasta: '2026-12-27', cuentaId: 'c1' });
ok(soloC1.n === 3 && soloC1.totalCentavos === 16986, 'filtro por cuenta suma $169.86', soloC1.total);

console.log('\n═══ derivadas con fórmula ═══');
const d = T.derivadas(semana);
ok(Math.abs(d.expectancy.valor - 400.01 / 4) < 1e-9, 'expectancy = PnL ÷ cerradas', d.expectancy.valor);
ok(d.expectancy.insumos.operaciones === 4, 'expectancy declara insumos');
ok(Math.abs(d.profitFactor.valor - 650.25 / 250.24) < 1e-9, 'profit factor = ganado ÷ perdido', d.profitFactor.valor);
const sinPerdidas = T.derivadas(T.composicion([trades[0]], {}));
ok(sinPerdidas.profitFactor.valor === null && /no está definido/.test(sinPerdidas.profitFactor.nota),
  'PF sin perdedoras es indefinido, no infinito');

console.log('\n═══ balance trazable ═══');
const bal = T.composicionBalance({ size: 50000, deposits: 0, payouts: 1000, fees: 150 }, soloC1);
ok(bal.totalCentavos === 5000000 + 16986 - 100000 - 15000, 'balance = tamaño + PnL + depósitos − payouts − fees', bal.total);
ok(bal.diferenciaCentavos === 0 && bal.terminos.length === 5, 'términos del balance cuadran');

console.log('\n═══ balance de tarjeta: previa dentro, fees fuera ═══');
/* El balance que pinta acctAgg: tamaño + previa + journal + depósitos
   − payouts; las fees NO salen del saldo de la firma. */
const balTarjeta = T.composicionBalance(
  { size: 25000, base: 620, deposits: 0, payouts: 480, fees: 149, feesEnBalance: false,
    movimientos: [
      { date: '2026-12-01', kind: 'fee', amount: 149, note: 'evaluación' },
      { date: '2026-12-20', kind: 'payout', amount: -480, note: 'retiro' },
    ] }, soloC1);
ok(balTarjeta.totalCentavos === 2500000 + 62000 + 16986 - 48000,
  'balance tarjeta cuadra sin restar fees', balTarjeta.total);
ok(balTarjeta.terminos.some(t => t.concepto === 'Ganancia previa' && t.centavos === 62000),
  'la ganancia previa es un término trazable');
ok(!balTarjeta.terminos.some(t => t.concepto.startsWith('Fees'))
  && balTarjeta.informativo.length === 1 && balTarjeta.informativo[0].centavos === -14900,
  'fees fuera de la suma pero visibles como informativo');
ok(balTarjeta.movimientos.length === 2
  && balTarjeta.movimientos[1].monto === -480 && balTarjeta.movimientos[1].enBalance
  && !balTarjeta.movimientos[0].enBalance,
  'ledger con signo por tipo y marca en/fuera del balance');
ok(bal.terminos.length === 5, 'sin bandera, el contrato histórico no cambia');

console.log('\n═══ simulador de escenarios ═══');
ok(T.escenarios(null, {}).error, 'sin motor no se inventa un número');
/* Doble determinista del contrato QE.simularParametrico (ok/value). */
const simDoble = cfg => ({
  ok: true,
  value: {
    pQuemar: Math.min(1, 1 / cfg.colchonUnidades),
    pPasar: cfg.objetivoUnidades > 0 ? Math.min(1, cfg.colchonUnidades / (cfg.colchonUnidades + cfg.objetivoUnidades)) : null,
    medianaFinal: cfg.maxOperaciones * (cfg.acierto / 100 * cfg.gananciaR - (1 - cfg.acierto / 100)) / 10,
    p05Final: -cfg.colchonUnidades / 2, p95Final: cfg.colchonUnidades,
    esperanzaR: cfg.acierto / 100 * cfg.gananciaR - (1 - cfg.acierto / 100),
  },
});
const esc = T.escenarios(simDoble, { riesgo: 150, acierto: 45, payoffR: 2, operaciones: 100, colchon: 2000, objetivo: 3000 });
ok(esc.escenarios.length === 3, 'tres escenarios comparables');
ok(esc.escenarios.map(e => e.riesgo).join() === '75,150,300', 'riesgos 0.5×/1×/2×');
ok(esc.escenarios[0].pRuina < esc.escenarios[1].pRuina && esc.escenarios[1].pRuina < esc.escenarios[2].pRuina,
  'más riesgo = más ruina, en orden');
ok(esc.escenarios.every(e => e.mediana != null && e.p05 != null && e.p95 != null), 'percentiles en USD por escenario');
ok(T.escenarios(simDoble, { riesgo: 0 }).error, 'parámetros inválidos = error honesto');

console.log('\n═══ suelos en la capa UI ═══');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
ok(/\.traza-cifra\{[^}]*min-height:44px/.test(html), 'cifra tocable ≥44px');
ok(/\.traza-campo input\{min-height:44px/.test(html), 'inputs del simulador ≥44px');
ok(!/\.traza-[^{]*\{[^}]*font-size:(?:[0-9]|10(?:\.\d+)?)px/.test(html), 'sin texto <11px en la capa traza');
ok(html.includes('src="./trazabilidad.js"'), 'módulo cargado en index.html');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
ok(app.includes('data-traza="hoy"') && app.includes('data-traza="filtrado"'), 'cifras clave tocables cableadas');
ok(app.includes('QE.simularParametrico'), 'simulador reutiliza el Monte Carlo del motor');
ok(app.includes('data-traza="balance"') && app.includes('data-traza-cuenta')
  && app.includes('composicionBalance(') && app.includes('feesEnBalance: false'),
  'balances de cuentas individuales tocables con la composición real');
ok(app.includes('trazaTile("P&amp;L semana", "semana"')
  && app.includes('trazaTile("P&amp;L mes", "mes"')
  && app.includes('data-traza-alcance="filtrado"'),
  'semana/mes tocables en Analítica con alcance del filtro');
const capaDiseno = html.slice(html.indexOf('INTEGRACIÓN AL DISEÑO'), html.lastIndexOf('</style>'));
ok(capaDiseno.includes('html[data-cabina-view="redesign"] .traza-card')
  && capaDiseno.includes('html[data-cabina-view="redesign"] .traza-esc-card')
  && capaDiseno.includes('var(--rd-glass-alpha)') && capaDiseno.includes('var(--rd-glass-blur)'),
  'hoja y simulador con glass solo en Redesign');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(capaDiseno.replace(/\/\*[\s\S]*?\*\//g, ' ')),
  'sin hex nuevo en la capa de integración');
ok(/prefers-reduced-motion:reduce/.test(capaDiseno)
  && capaDiseno.includes('data-rd-motion="reducido"'),
  'motion de la integración respeta reducido y prefers-reduced-motion');
ok(/\.traza-cifra\{min-width:44px/.test(html), 'affordance tocable ≥44px de ancho también');

console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
