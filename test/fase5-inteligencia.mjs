/* FASE 5: inteligencia sobre data real — coach de patrones, Monte Carlo
   sobre R real y recap @sesionabierta_ desde filas de tablas.
   Fixture sintético con fugas plantadas de cifra conocida: cada patrón
   tiene que encontrar exactamente sus operaciones (evidencia trazable),
   el Monte Carlo tiene que ser reproducible por semilla y el recap no
   puede inventar cifras de mercado. */
import '../inteligencia.js';
const I = globalThis.CabinaInteligencia;

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

/* Fixture: diciembre 2026 (EST, UTC-5). 09:45 ET = 14:45Z, 13:00 ET = 18:00Z.
   - 3 fuera de plan (sin setup): −120 −80 −100 = −300
   - 3 revenge (≤30 min tras pérdida): −60 −70 −50 = −180
   - franja 13:00 ET: 3 operaciones −90 −110 −100 (expectancy −100)
   - base sana at-ema 09:45: +150 +150 +150 −75 (R +1 +1 +1 −0.5) y más
     para Monte Carlo (≥10 R). */
const T = (id, fecha, pnl, extra = {}) => ({
  source_path: `trades/${id}`, fecha, instrumento: 'MNQ', direccion: 'long',
  contratos: 1, pnl, r: pnl / 150, setup: 'at-ema', tags: [], ...extra,
});
const trades = [
  // base sana
  T('s1', '2026-12-14T14:45:00Z', 150), T('s2', '2026-12-15T14:45:00Z', 150),
  T('s3', '2026-12-16T14:45:00Z', 150), T('s4', '2026-12-17T14:45:00Z', -75),
  T('s5', '2026-12-18T14:45:00Z', 150), T('s6', '2026-12-21T14:45:00Z', 150),
  T('s7', '2026-12-22T14:45:00Z', -75), T('s8', '2026-12-23T14:45:00Z', 150),
  // fuera de plan
  T('f1', '2026-12-14T15:30:00Z', -120, { setup: null }),
  T('f2', '2026-12-15T15:30:00Z', -80, { setup: null }),
  T('f3', '2026-12-16T15:30:00Z', -100, { setup: null }),
  // revenge: pérdida 10:00 ET, reentrada 10:15 ET (mismo día)
  T('p1', '2026-12-17T16:00:00Z', -75), T('r1', '2026-12-17T16:15:00Z', -60),
  T('p2', '2026-12-18T16:00:00Z', -75), T('r2', '2026-12-18T16:15:00Z', -70),
  T('p3', '2026-12-21T16:00:00Z', -75), T('r3', '2026-12-21T16:15:00Z', -50),
  // franja 13:00 ET
  T('h1', '2026-12-14T18:00:00Z', -90), T('h2', '2026-12-15T18:00:00Z', -110),
  T('h3', '2026-12-16T18:00:00Z', -100),
  T('s9', '2026-12-14T14:40:00Z', 150), T('s10', '2026-12-15T14:40:00Z', 150),
  T('s11', '2026-12-16T14:40:00Z', 150), T('s12', '2026-12-17T14:40:00Z', 150),
  T('s13', '2026-12-18T14:40:00Z', 150), T('s14', '2026-12-21T14:40:00Z', 150),
  // abierta: no cuenta en ningún patrón
  T('a1', '2026-12-23T15:00:00Z', null),
];
const dia = (f, resultado, checks, regla = false) => ({
  source_path: `days/${f}`, fecha: f, resultado, checks, regla_rota: regla,
});
const days = [
  dia('2026-12-14', 100, { a: true, b: true }), dia('2026-12-15', 200, { a: true, b: true }),
  dia('2026-12-16', 150, { a: true, b: true }),
  dia('2026-12-17', -50, { a: true, b: false }, true),
  dia('2026-12-18', -100, { a: false, b: false }),
  dia('2026-12-21', 0, { a: true, b: false }),
];

console.log('\n═══ 1 · coach: cada fuga con su cifra y su evidencia ═══');
{
  const { operaciones, patrones } = I.coach(trades, days);
  ok(operaciones === 26, 'cuenta solo cerradas (la abierta fuera)', operaciones);
  const por = id => patrones.find(p => p.id === id);
  ok(por('fuera-de-plan')?.pnl === -300 && por('fuera-de-plan')?.n === 3,
     'fuera de plan: 3 operaciones, −$300', por('fuera-de-plan')?.pnl);
  ok(JSON.stringify(por('fuera-de-plan')?.evidencia) === '["trades/f1","trades/f2","trades/f3"]',
     'evidencia trazable a trades concretos');
  ok(por('revenge')?.pnl === -180 && por('revenge')?.n === 3,
     'revenge ≤30 min tras pérdida: 3 operaciones, −$180', por('revenge')?.pnl);
  ok(por('franja-costosa')?.expectancy === -100 && por('franja-costosa')?.n === 3,
     'peor franja ET: expectancy −$100', por('franja-costosa')?.titulo);
  const ck = por('checklist');
  ok(ck?.detalle.completos.mediaDia === 150 && ck?.detalle.incompletos.mediaDia === -50,
     'checklist completo +$150/día vs incompleto −$50/día');
  ok(patrones[0].id === 'fuera-de-plan', 'ordenado: la fuga más cara primero');
  const sinMuestra = I.coach(trades.slice(0, 5), []);
  ok(sinMuestra.patrones.length === 0, 'sin muestra mínima no inventa patrones');
}

console.log('\n═══ 2 · Monte Carlo sobre R real, semilla reproducible ═══');
{
  const a = I.monteCarlo(trades, { colchonR: 10 });
  const b = I.monteCarlo(trades, { colchonR: 10 });
  ok(a.n === 26 && a.caminos === 10000 && a.horizonte === 100, '10.000 caminos × 100 operaciones', a.n);
  ok(JSON.stringify(a.finalR) === JSON.stringify(b.finalR) && a.probRuina === b.probRuina,
     'misma semilla = mismo resultado', `mediana ${a.finalR.mediana}R`);
  ok(a.finalR.p5 < a.finalR.mediana && a.finalR.mediana < a.finalR.p95,
     'percentiles ordenados', `p5 ${a.finalR.p5} · p95 ${a.finalR.p95}`);
  ok(a.probRuina >= 0 && a.probRuina <= 100 && a.probPositivo > 50,
     'prob. ruina con colchón 10R y prob. positivo', `ruina ${a.probRuina}% · positivo ${a.probPositivo}%`);
  const ajustado = I.monteCarlo(trades, { colchonR: 3 });
  ok(ajustado.probRuina > a.probRuina, 'colchón menor = más ruina', `${ajustado.probRuina}% > ${a.probRuina}%`);
  const soloSetup = I.monteCarlo(trades, { setup: 'at-ema' });
  ok(soloSetup.n === 23 && soloSetup.probRuina === null, 'por setup y sin colchón no promete ruina', soloSetup.n);
  ok(I.monteCarlo(trades.slice(0, 5)).error === 'muestra-insuficiente',
     'menos de 10 R: se niega, no simula humo');
}

console.log('\n═══ 3 · recap @sesionabierta_ desde tablas, sin inventar mercado ═══');
{
  const r = I.recapSesion(trades, days, { titulo: 'Recap de la semana' });
  // PnL total fixture: base 1650 −300 fuera −225 pérdidas previas −180 revenge −300 franja = 645
  ok(r.cifras.pnl === 645 && r.cifras.operaciones === 26, 'cifras del fixture exactas', r.cifras.pnl);
  ok(r.laminas.length === 5 && r.laminas[0].includes('26 operaciones'), '5 láminas con titular directo');
  ok(r.caption.includes('#SesionAbierta') && r.caption.includes('¿Tu semana fue de plan'),
     'caption con pregunta y hashtags de la marca');
  ok(r.caption.includes('fuga fuera de plan') && r.cifras.reglasRotas === 1,
     'nombra la fuga más cara y la regla rota');
  ok(!/PCE|Fed|Nasdaq-100 \+|27,/.test(r.caption + r.laminas.join(' ')),
     'ninguna cifra de mercado inventada');
  ok(I.recapSesion([], []).error === 'sin-operaciones', 'sin operaciones no genera recap');
  ok(I.recapSesion(trades, days, { demo: true }).caption.includes('demostración'),
     'demo etiquetado como demo');
}

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
