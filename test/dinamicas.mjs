/* CabinaDinamicas: riesgo vivo, veredicto, notificaciones y cierre.
 * Módulo puro: sin datos devuelve nulls, nunca cifras inventadas.
 * Fechas: 2026-12-21 es lunes, 2026-12-25 viernes; diciembre en ET es
 * UTC-5, así que 14:00Z = 9:00 ET. */
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
await import(pathToFileURL(join(here, '..', 'dinamicas.js')).href);
const D = globalThis.CabinaDinamicas;
const failed = [];
let count = 0;
function ok(value, title) {
  count++;
  console.log('  ' + (value ? '✅' : '❌') + ' ' + title);
  if (!value) failed.push(title);
}
const ids = avisos => avisos.map(a => a.id);

const settingsBase = {
  rules: { maxLoss: 500, maxLosses: 3 },
  checks: [{ id: 'plan', label: 'Plan escrito' }, { id: 'riesgo', label: 'Riesgo definido' }],
};
const daysListo = { '2026-12-21': { checks: { plan: true, riesgo: true } } };
const daysIncompleto = { '2026-12-21': { checks: { plan: true, riesgo: false } } };
const LUNES_9ET = '2026-12-21T14:00:00Z';

/* ── Sin datos / sin límite ─────────────────────────────────────── */
ok(!!D && D.VERSION === '1.0.0', 'API determinista y versionada');
const vacio = D.snapshot({ settings: {}, days: {}, trades: [], now: LUNES_9ET });
ok(vacio.fecha === '2026-12-21' && vacio.pnlHoy === 0 && vacio.perdidaHoy === 0,
  'sin datos: fecha ET de hoy y PnL en cero');
ok(vacio.limiteDiario === null && vacio.riesgoRestante === null &&
   vacio.pctLimite === null && vacio.riesgoSugerido === null,
  'sin límite configurado: nulls, no se inventa un límite');
ok(vacio.expectancyReciente === null && vacio.factorAdaptativo === 1 &&
   vacio.rachaPerdidas === 0 && vacio.rachaDiasVerdes === 0,
  'sin operaciones: expectancy null y factor 1');
ok(vacio.checklist.total === 0 && vacio.cuentasPriorizadas.length === 0,
  'sin checklist ni cuentas: listas vacías, no errores');
ok(vacio.proximaKillZone.nombre === 'NY PM' &&
   vacio.proximaKillZone.inicioET === '13:30' &&
   vacio.proximaKillZone.minutosFaltan === 270,
  'lunes 9:00 ET: próxima kill zone NY PM 13:30 en 270 min');
const veredictoSinLimite = D.puedeOperar({ snapshot: vacio, riesgo: 50 });
ok(veredictoSinLimite.puede && veredictoSinLimite.nivel === 'precaucion' &&
   veredictoSinLimite.riesgoRestanteTras === null,
  'sin límite: precaución explícita, riesgo restante tras en null');

/* ── Límite alcanzado ───────────────────────────────────────────── */
const tradesLimite = [
  { fecha: '2026-12-21T09:35:00-05:00', pnl: -300, setup: 'AT-EMA' },
  { fecha: '2026-12-21T10:05:00-05:00', pnl: -200, setup: 'AT-EMA' },
];
const snapLimite = D.snapshot({
  settings: settingsBase, days: daysListo, trades: tradesLimite, now: '2026-12-21T16:00:00Z',
});
ok(snapLimite.pnlHoy === -500 && snapLimite.perdidaHoy === 500 &&
   snapLimite.pctLimite === 1 && snapLimite.riesgoRestante === 0 &&
   snapLimite.riesgoSugerido === 0,
  'límite alcanzado: pctLimite 1, restante y sugerido en cero');
const noOperar = D.puedeOperar({ snapshot: snapLimite, riesgo: 10, setup: 'AT-EMA' });
ok(!noOperar.puede && noOperar.nivel === 'no' &&
   noOperar.mensajes.some(m => /Límite diario alcanzado/.test(m)),
  'límite alcanzado: puedeOperar dice no con la cifra');
ok(ids(D.reglasNotificacion({
  snapshot: snapLimite, ahoraET: { hora: 11, min: 0 },
})).join() === 'limite-100',
  'límite alcanzado: solo limite-100, no limite-80 a la vez');
ok(ids(D.reglasNotificacion({
  snapshot: snapLimite, ahoraET: { hora: 18, min: 0 },
})).join() === 'limite-100',
  'silencio nocturno: limite-100 sí atraviesa');

/* ── 80% del límite y tope del riesgo sugerido ──────────────────── */
const snap80 = D.snapshot({
  settings: settingsBase, days: daysListo, now: '2026-12-21T16:00:00Z',
  trades: [{ fecha: '2026-12-21', time: '09:35', pnl: -400, setup: 'AT-EMA' }],
});
ok(snap80.pctLimite === 0.8 && snap80.riesgoRestante === 100 &&
   snap80.riesgoSugerido === 50,
  'pctLimite 0.8: sugerido topado a min(restante, 10% del límite) = 50');
ok(ids(D.reglasNotificacion({
  snapshot: snap80, ahoraET: { hora: 11, min: 0 },
})).join() === 'limite-80', 'cruce del 80%: aviso limite-80');
ok(D.reglasNotificacion({
  snapshot: snap80, anterior: snap80, ahoraET: { hora: 11, min: 1 },
}).length === 0, 'anterior ya sobre el 80%: no se re-dispara limite-80');
ok(D.reglasNotificacion({
  snapshot: snap80, anterior: ['limite-80'], ahoraET: { hora: 11, min: 1 },
}).length === 0, 'id ya enviado por el llamante: deduplicado');

/* ── 2 pérdidas seguidas y expectancy negativa ──────────────────── */
const snapRacha = D.snapshot({
  settings: settingsBase, days: daysListo, now: '2026-12-21T16:00:00Z',
  trades: [
    { fecha: '2026-12-21T09:35:00-05:00', pnl: -100, setup: 'AT-EMA' },
    { fecha: '2026-12-21T10:05:00-05:00', pnl: -100, setup: 'AT-EMA' },
  ],
});
ok(snapRacha.rachaPerdidas === 2 && snapRacha.factorAdaptativo === 0.5 &&
   snapRacha.riesgoSugerido === 150,
  '2 pérdidas seguidas hoy: factor 0.5 y sugerido mitad del restante');
ok(snapRacha.porque.some(p => /2 pérdidas seguidas/.test(p)),
  'el porqué nombra la racha con su cifra');
const previas = [15, 16, 17, 18].map(d => ({
  fecha: `2026-12-${d}T09:35:00-05:00`, pnl: -10, setup: 'AT-EMA',
}));
const snapFactor = D.snapshot({
  settings: settingsBase, days: daysListo, now: '2026-12-21T16:00:00Z',
  trades: [...previas,
    { fecha: '2026-12-21T09:35:00-05:00', pnl: -100, setup: 'AT-EMA' },
    { fecha: '2026-12-21T10:05:00-05:00', pnl: -100, setup: 'AT-EMA' }],
});
ok(snapFactor.expectancyReciente < 0 && snapFactor.factorAdaptativo === 0.375,
  'expectancy reciente negativa: x0.75 adicional sobre el x0.5 de la racha');
const veredictoRacha = D.puedeOperar({ snapshot: snapRacha, riesgo: 100 });
ok(veredictoRacha.puede && veredictoRacha.nivel === 'precaucion' &&
   veredictoRacha.riesgoRestanteTras === 200,
  'factor < 1: precaución, pero no bloqueo (maxLosses es 3)');
const snapMaxPerdidas = D.snapshot({
  settings: { ...settingsBase, rules: { maxLoss: 500, maxLosses: 2 } },
  days: daysListo, now: '2026-12-21T16:00:00Z',
  trades: [
    { fecha: '2026-12-21T09:35:00-05:00', pnl: -100 },
    { fecha: '2026-12-21T10:05:00-05:00', pnl: -100 },
  ],
});
ok(D.puedeOperar({ snapshot: snapMaxPerdidas, riesgo: 50 }).nivel === 'no',
  'racha alcanza maxLosses: no operar');

/* ── Checklist listo/incompleto y kill zone ─────────────────────── */
const snapKzListo = D.snapshot({
  settings: settingsBase, days: daysListo, trades: [], now: '2026-12-21T18:20:00Z',
});
const snapKzIncompleto = D.snapshot({
  settings: settingsBase, days: daysIncompleto, trades: [], now: '2026-12-21T18:20:00Z',
});
ok(snapKzListo.proximaKillZone.minutosFaltan === 10 &&
   snapKzListo.checklist.hechos === 2 && snapKzListo.checklist.faltan.length === 0,
  '13:20 ET checklist listo: NY PM en 10 min, nada falta');
ok(snapKzIncompleto.checklist.hechos === 1 &&
   snapKzIncompleto.checklist.faltan.join() === 'Riesgo definido',
  'checklist incompleto: faltan nombra el paso sin marcar');
ok(!ids(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 13, min: 20 },
})).includes('killzone'),
  'kill zone en 10 min con checklist listo y sin noticia: silencio');
const avisoKz = D.reglasNotificacion({
  snapshot: snapKzIncompleto, ahoraET: { hora: 13, min: 20 },
});
ok(ids(avisoKz).includes('killzone') &&
   avisoKz.find(a => a.id === 'killzone').cuerpo.includes('Riesgo definido'),
  'kill zone en 10 min con checklist incompleto: aviso con lo que falta');
const snapLondres = D.snapshot({
  settings: settingsBase, days: daysIncompleto, trades: [], now: '2026-12-21T06:45:00Z',
});
ok(snapLondres.proximaKillZone.nombre === 'Londres' &&
   snapLondres.proximaKillZone.minutosFaltan === 15,
  '1:45 ET: Londres en 15 min');
ok(D.reglasNotificacion({
  snapshot: snapLondres, ahoraET: { hora: 1, min: 45 },
}).length === 0,
  'silencio fuera de 2:00-17:00 ET: ni killzone ni noticia a la 1:45');
const veredictoChecklist = D.puedeOperar({ snapshot: snapKzIncompleto, riesgo: 50 });
ok(veredictoChecklist.nivel === 'precaucion' &&
   veredictoChecklist.mensajes.some(m => /Checklist incompleto: 1\/2/.test(m)),
  'checklist incompleto: precaución con la cifra');

/* ── Noticia de alto impacto ────────────────────────────────────── */
ok(ids(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 10, min: 0 }, noticiaAltaImpacto: true,
})).includes('noticia'), 'noticia de alto impacto en horario: aviso noticia');
ok(ids(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 13, min: 20 }, noticiaAltaImpacto: true,
})).includes('killzone'),
  'kill zone en 10 min con noticia: aviso aunque el checklist esté listo');
ok(!ids(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 18, min: 0 }, noticiaAltaImpacto: true,
})).includes('noticia'), 'noticia fuera de horario: silencio');
ok(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 10, min: 0 },
  noticiaAltaImpacto: true, reglasActivas: ['limite-80'],
}).length === 0, 'reglasActivas filtra los avisos apagados');

/* ── Cierre de sesión (notificación) ────────────────────────────── */
ok(ids(D.reglasNotificacion({
  snapshot: snapRacha, ahoraET: { hora: 16, min: 45 },
})).includes('cierre'), '16:45 ET con operaciones hoy: aviso de cierre');
ok(!ids(D.reglasNotificacion({
  snapshot: snapRacha, ahoraET: { hora: 16, min: 0 },
})).includes('cierre'), '16:00 ET: todavía no es ventana de cierre');
ok(!ids(D.reglasNotificacion({
  snapshot: snapKzListo, ahoraET: { hora: 16, min: 45 },
})).includes('cierre'), 'sin operaciones hoy: no hay aviso de cierre');

/* ── Cuenta cerca del DD ────────────────────────────────────────── */
const snapCuentas = D.snapshot({
  settings: {
    ...settingsBase,
    accounts: [
      { id: 'eval', name: 'Evaluación', firm: 'Prop', size: 50000, dd: 2000,
        target: 3000, total: -1400, best: 500, status: 'activa' },
      { id: 'fondeada', name: 'Fondeada', firm: 'Prop', size: 50000, dd: 2000,
        target: 3000, total: 0, best: 0, status: 'activa' },
      { id: 'quemada', name: 'Quemada', dd: 2000, target: 3000,
        total: -2000, best: 0, status: 'perdida' },
      { id: 'sin-datos', name: 'Sin datos', status: 'activa' },
    ],
  },
  days: daysListo, trades: [], now: LUNES_9ET,
});
const cuentas = snapCuentas.cuentasPriorizadas;
ok(cuentas.length === 3 && cuentas.every(c => c.id !== 'quemada'),
  'cuentas vivas: la perdida no entra en la priorización');
ok(cuentas[0].id === 'eval' && cuentas[0].colchon === 100 &&
   cuentas[0].distanciaDD === 100 && cuentas[0].distanciaPayout === 4400 &&
   cuentas[0].prioridad === 1 && /drawdown/.test(cuentas[0].motivo),
  'cuenta cerca del DD: colchón dd-(best-total)=100 y prioridad 1');
ok(cuentas[cuentas.length - 1].id === 'sin-datos' &&
   cuentas[cuentas.length - 1].colchon === null &&
   cuentas[cuentas.length - 1].distanciaPayout === null,
  'cuenta sin campos: nulls y última en prioridad, sin cifras inventadas');

/* ── Setup con expectancy negativa en la franja ─────────────────── */
const historialNegativo = [14, 15, 16, 17, 18, 21].map(d => ({
  fecha: `2026-12-${d}T09:35:00-05:00`, pnl: -50, setupId: 'AT-EMA', rReal: -1,
}));
const snapLimpio = D.snapshot({
  settings: settingsBase, days: daysListo, trades: [], now: LUNES_9ET,
});
const veredictoSetup = D.puedeOperar({
  snapshot: snapLimpio, riesgo: 50, setup: 'AT-EMA', franjaHora: 9,
  trades: historialNegativo,
  reglasATEMA: { setups: ['AT-EMA'], maxLosses: 3 },
});
ok(veredictoSetup.historialSetupFranja.n === 6 &&
   veredictoSetup.historialSetupFranja.expectancy === -50 &&
   veredictoSetup.historialSetupFranja.pnl === -300,
  'historial setup/franja: n, expectancy y PnL de las 6 operaciones');
ok(veredictoSetup.puede && veredictoSetup.nivel === 'precaucion' &&
   veredictoSetup.mensajes.some(m => /expectancy/.test(m) && /6 operaciones/.test(m)),
  'expectancy negativa con n>=5: precaución con la cifra en el mensaje');
const veredictoOk = D.puedeOperar({
  snapshot: snapLimpio, riesgo: 50, setup: 'AT-EMA', franjaHora: 10,
  trades: historialNegativo,
});
ok(veredictoOk.nivel === 'ok' && veredictoOk.historialSetupFranja.n === 0,
  'otra franja sin historial negativo: ok');
ok(D.puedeOperar({ snapshot: snapLimpio, riesgo: 600 }).nivel === 'no',
  'riesgo mayor que el restante: no operar');

/* ── Formas de entrada: objeto, role, racha de días verdes ──────── */
const snapObjeto = D.snapshot({
  settings: {
    rules: [{ role: 'maxLoss', value: 500 }, { role: 'maxLosses', value: 3 }],
    checks: { plan: true, riesgo: true },
  },
  days: {},
  trades: {
    a: { date: '2026-12-18', time: '09:35', pnl: 120, setupId: 'AT-EMA', rReal: 1.2 },
    b: { fecha: '2026-12-21T09:35:00-05:00', pnl: 80, setup: 'AT-EMA' },
  },
  now: '2026-12-21T16:00:00Z',
});
ok(snapObjeto.limiteDiario === 500 && snapObjeto.maxLosses === 3 &&
   snapObjeto.pnlHoy === 80 && snapObjeto.checklist.hechos === 2,
  'trades como objeto y rules con role: se leen igual');
ok(snapObjeto.rachaDiasVerdes === 2,
  'racha de días verdes salta el fin de semana (viernes + lunes)');

/* ── cierreSesion con evidencia ─────────────────────────────────── */
const cierre = D.cierreSesion({
  snapshot: snapRacha,
  tradesHoy: [
    { fecha: '2026-12-21T09:35:00-05:00', pnl: -200, setup: null },
    { fecha: '2026-12-21T10:05:00-05:00', pnl: 50, setup: 'AT-EMA', riesgo: 300 },
  ],
});
ok(/Fuera de setup: 1 operaciones/.test(cierre.fugaPrincipal) &&
   /playbook/.test(cierre.accionManana) && /2 operaciones/.test(cierre.resumen),
  'cierre: fuga principal fuera de setup con su cifra y acción de mañana');
const cierreSobredimension = D.cierreSesion({
  snapshot: snapRacha,
  tradesHoy: [
    { fecha: '2026-12-21T09:35:00-05:00', pnl: -180, setup: 'AT-EMA', riesgo: 300 },
  ],
});
ok(/Sobredimensión/.test(cierreSobredimension.fugaPrincipal),
  'cierre: riesgo sobre el sugerido se nombra sobredimensión');
const cierreVacio = D.cierreSesion({ snapshot: vacio, tradesHoy: [] });
ok(cierreVacio.fugaPrincipal === null &&
   /sin operaciones/.test(cierreVacio.resumen) &&
   /límite diario/.test(cierreVacio.accionManana),
  'cierre sin operaciones: sin fuga inventada, acción sobre el límite');

/* ── snapshotContrato: la forma que se publica ────────────────────── */
const snapContratoBase = D.snapshot({
  settings: settingsBase, days: daysIncompleto, trades: tradesLimite,
  now: '2026-12-21T16:00:00Z',
});
const contrato = D.snapshotContrato(snapContratoBase, {
  noticias: [
    { hora: '8:30', titulo: 'CPI', impacto: 'alto' },
    { hora: 'sin-hora', titulo: 'Basura' },
    { hora: '10:00' },
    'no-es-objeto',
  ],
});
ok(contrato.checklist.done === contrato.checklist.hechos &&
   contrato.checklist.total === 2 && contrato.checklistCompleto === false,
  'contrato: checklist traducido a {done,total} para las reglas push');
ok(contrato.estado === 'limite' && contrato.operacionesHoy > 0,
  'contrato: tradesLimite agota el límite (pct 1) → estado limite');
const contratoActivo = D.snapshotContrato(D.snapshot({
  settings: settingsBase, days: daysListo,
  trades: [{ fecha: '2026-12-21T09:35:00-05:00', pnl: -50, setup: 'AT-EMA' }],
  now: '2026-12-21T16:00:00Z',
}), {});
ok(contratoActivo.estado === 'activa' && contratoActivo.operacionesHoy === 1,
  'contrato: con operaciones hoy y límite sin agotar el estado es activa');
ok(contrato.noticias.length === 2 && contrato.noticias[0].titulo === 'CPI' &&
   contrato.noticias[1].titulo === 'Noticia',
  'contrato: noticias saneadas (hora legible, título por defecto), basura fuera');
ok(contrato.fecha === snapContratoBase.fecha &&
   contrato.riesgoRestante === snapContratoBase.riesgoRestante &&
   Array.isArray(contrato.cuentasPriorizadas),
  'contrato: conserva las cifras del motor sin recalcular');
const contratoLimite = D.snapshotContrato(
  { ...snapContratoBase, pctLimite: 1.2 }, {});
ok(contratoLimite.estado === 'limite' && contratoLimite.noticias.length === 0,
  'contrato: límite alcanzado → estado limite; sin noticias no se inventan');
const contratoVacio = D.snapshotContrato(null, null);
ok(contratoVacio.estado === 'preparacion' && contratoVacio.pnlHoy === null &&
   contratoVacio.checklist.total === 0,
  'contrato vacío: preparación y nulls, nunca cifras inventadas');

const original = JSON.stringify({ settingsBase, tradesLimite });
D.snapshot({ settings: settingsBase, days: daysListo, trades: tradesLimite, now: LUNES_9ET });
ok(JSON.stringify({ settingsBase, tradesLimite }) === original,
  'snapshot no muta sus entradas');

console.log('\nfallos: ' + failed.length);
if (failed.length) process.exit(1);
console.log('PASS dinamicas · ' + count + ' afirmaciones');
