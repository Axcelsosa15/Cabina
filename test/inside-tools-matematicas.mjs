/* Inside tools matemáticas: fórmulas cerradas verificadas a mano y
   composición sobre QuantEngine (sin segundo motor). Datos sintéticos. */
import '../inside-tools.js';
import * as QE from '../engine/quant/index.js';
import { readFileSync } from 'node:fs';

const T = globalThis.CabinaInsideTools;
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`); if (!c) fallos.push(t); };
const near = (a, b, eps = 1e-9) => a != null && Math.abs(a - b) <= eps;

console.log('\n═══ inventario reutilizado, no duplicado ═══');
ok(typeof QE.probabilidadDeRacha === 'function' && typeof QE.simularParametrico === 'function'
  && typeof QE.dimensionar === 'function' && typeof QE.analizarEdge === 'function',
  'QE ya trae racha, ruina paramétrica, dimensionar y edge');
ok(QE.CONTRACTS.MNQ.tickSize === 0.25 && QE.CONTRACTS.MNQ.tickValue === 0.5
  && QE.CONTRACTS.MGC.tickSize === 0.1 && QE.CONTRACTS.MGC.tickValue === 1,
  'specs MNQ/MGC salen de QE.CONTRACTS', 'MNQ 0.25/$0.50 · MGC 0.1/$1.00');

console.log('\n═══ Kelly, break-even y expectancy (casos cerrados) ═══');
const v = T.ventaja({ winRate: 50, payoffR: 2, riskUSD: 200 });
ok(near(v.kellyCompleto, 0.25), 'Kelly WR 50% / payoff 2 = 25%', v.kellyCompleto);
ok(near(v.kellyMedio, 0.125), 'medio Kelly = 12.5%');
ok(near(v.kellyCuarto, 0.0625), 'cuarto Kelly = 6.25%');
ok(near(v.breakEvenWinRate, 1 / 3), 'break-even con b=2 = 33.33%', v.breakEvenWinRate);
ok(near(v.expectancyR, 0.5) && near(v.expectancyUSD, 100), 'expectancy = +0.5R = +$100 a $200 de riesgo');
ok(v.formulas.kelly.includes('f* = p') && v.insumos.winRate === 0.5, 'fórmula e insumos trazables');
const sinVentaja = T.ventaja({ winRate: 30, payoffR: 1, riskUSD: 100 });
ok(sinVentaja.kellyCompleto < 0 && /no operar/.test(sinVentaja.kellyAplicado), 'Kelly negativo dice no operar, no sugiere tamaño');
ok(!!T.ventaja({ winRate: 100, payoffR: 2 }).error && !!T.ventaja({ winRate: 50, payoffR: 0 }).error,
  'extremos inválidos = error honesto');

console.log('\n═══ racha perdedora exacta (QE inyectado) ═══');
const r = T.rachas(QE.probabilidadDeRacha, { winRate: 50, horizon: 100, lengths: [5, 3, 5] });
ok(r.filas.length === 2 && r.filas[0].perdidasSeguidas === 3, 'longitudes deduplicadas y ordenadas');
ok(near(r.filas.find(f => f.perdidasSeguidas === 5).probabilidad, QE.probabilidadDeRacha(0.5, 5, 100)),
  'la probabilidad es la de QE, no una copia');
ok(T.rachas(null, { winRate: 50, horizon: 100, lengths: [5] }).error, 'sin motor de racha no se inventa');

console.log('\n═══ ruina paramétrica (QE inyectado) ═══');
const ruin = T.ruina(QE.simularParametrico, { winRate: 45, payoffR: 2, riskUSD: 150, cushionUSD: 1500, targetUSD: 3000, horizon: 100 });
ok(!ruin.error && ruin.pRuina >= 0 && ruin.pRuina <= 1 && ruin.pObjetivo >= 0, 'ruina y objetivo dentro de [0,1]', `ruina=${ruin.pRuina}`);
ok(near(ruin.insumos.colchonUnidades, 10), 'colchón convertido a unidades de riesgo (1500/150=10R)');
const ruinDirecta = QE.simularParametrico({ acierto: 45, gananciaR: 2, colchonUnidades: 10, objetivoUnidades: 20, maxOperaciones: 100, caminos: 4000 });
ok(near(ruin.pRuina, ruinDirecta.value.pQuemar), 'la ruina es exactamente la de QE.simularParametrico');
ok(!!T.ruina(null, { winRate: 45, payoffR: 2, riskUSD: 1, cushionUSD: 1 }).error, 'sin motor de ruina no se inventa');

console.log('\n═══ drawdown esperado (Monte Carlo sembrado de QE) ═══');
const ddCero = T.drawdownEsperado(QE, { winRate: 50, payoffR: 1, riskUSD: 100, horizon: 3, caminos: 100, semilla: 1 });
ok(!ddCero.error && ddCero.mediaR >= 0 && ddCero.p90R >= ddCero.medianaR, 'percentiles ordenados y no negativos');
/* Camino cerrado con generador inyectado: 4 caminos de 2 ops con payoff 1
   (WW, LW, LL, WL) dan máximos 0, 1, 2, 1 → media 1R. */
const seq = [0.1, 0.1, 0.9, 0.1, 0.9, 0.9, 0.1, 0.9];
let idx = 0;
const qeFalso = { rng: () => () => seq[idx++ % seq.length], cuantil: QE.cuantil };
const ddCerrado = T.drawdownEsperado(qeFalso, { winRate: 50, payoffR: 1, riskUSD: 100, horizon: 2, caminos: 4 });
ok(near(ddCerrado.mediaR, 1) && near(ddCerrado.mediaUSD, 100), 'media de máximos cerrada a mano = 1R = $100', ddCerrado.mediaR);
ok(!!T.drawdownEsperado(null, { winRate: 50, payoffR: 1, riskUSD: 1 }).error, 'sin QE.rng no se inventa');

console.log('\n═══ sizing por riesgo fijo y por volatilidad, en ticks ═══');
const specMNQ = QE.resolveContract('MNQ').value;
/* MNQ: 80 ticks × $0.50 = $40 + $1.50 comisión = $41.50 por contrato;
   con $200 caben floor(200/41.50) = 4 contratos, riesgo real $166. */
const fijo = T.tamanio(QE.dimensionar, QE.resolveContract, { symbol: 'MNQ', riskUSD: 200, stopTicks: 80 });
ok(fijo.contratos === 4 && near(fijo.riesgoReal, 166) && near(fijo.sobrante, 34),
  'MNQ sizing cerrado: 4 contratos, $166 reales', `${fijo.contratos} · ${fijo.riesgoReal}`);
ok(fijo.stopPuntos === 20, '80 ticks MNQ = 20 puntos');
const stopVol = T.stopPorVolatilidad(specMNQ, { volatilidadPuntos: 12, multiplicador: 1.5, bufferTicks: 4 });
ok(stopVol.ticks === 76 && stopVol.puntos === 19 && near(stopVol.riesgoPorContrato, 38),
  'volatilidad 12×1.5=18 pts → 72 ticks + 4 buffer = 76 ticks ($38)', stopVol.ticks);
const specMGC = QE.resolveContract('MGC').value;
const stopMGC = T.stopPorVolatilidad(specMGC, { volatilidadPuntos: 3, multiplicador: 1, bufferTicks: 0 });
ok(stopMGC.ticks === 30 && near(stopMGC.riesgoPorContrato, 30), 'MGC: 3 pts = 30 ticks × $1 = $30');
const tamVol = T.tamanio(QE.dimensionar, QE.resolveContract, { symbol: 'MNQ', riskUSD: 200, stopTicks: stopVol.ticks });
ok(tamVol.contratos === Math.floor(200 / (76 * 0.5 + 1.5)), 'sizing por volatilidad usa el stop en ticks calculado');
ok(!!T.tamanio(QE.dimensionar, QE.resolveContract, { symbol: 'XXX', riskUSD: 100, stopTicks: 10 }).error,
  'contrato desconocido = error del motor, sin adivinar ticks');

console.log('\n═══ panel cableado en Calculadora ═══');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const app = readFileSync(new URL('../app.js', import.meta.url), 'utf8');
ok(html.includes('data-v="tools"') && html.includes('id="calcTools"') && html.includes('id="itForm"'),
  'vista Herramientas dentro de Calculadora');
ok(html.includes('src="./inside-tools.js"'), 'módulo cargado en index.html');
ok(app.includes('renderInsideTools') && app.includes('CabinaInsideTools')
  && app.includes('QE.probabilidadDeRacha') && app.includes('QE.simularParametrico')
  && app.includes('QE.dimensionar'), 'el panel llama a QE y al módulo, sin segundo motor');
ok(app.includes('itDefaults') && app.includes('mxCalc(FUT.filtered({}), P)'),
  'defaults desde el journal completo (mxCalc sobre FUT.filtered)');
ok(/f\* = p/.test(app) && /pBE = 1/.test(app), 'fórmulas visibles en el panel');
const capa = html.slice(html.indexOf('INSIDE TOOLS MATEMÁTICAS'), html.lastIndexOf('</style>'));
ok(!/#[0-9a-fA-F]{3,8}\b/.test(capa.replace(/\/\*[\s\S]*?\*\//g, ' ')), 'sin hex nuevo en la capa del panel');
ok(/#calcTools \.calc-form input[^{]*\{[^}]*min-height: 44px/.test(html)
  && !/#calcTools[^{]*\{[^}]*font-size:(?:[0-9]|10(?:\.\d+)?)px/.test(capa), 'suelos ≥44px y texto ≥11px en el panel');

console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
