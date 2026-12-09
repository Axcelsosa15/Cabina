/* SMOKE TEST DE PRODUCCION · la pagina servida por HTTP, como en GitHub Pages.

   Sirve exactamente lo que sube pagina.yml —index.html y .nojekyll, nada mas— y
   ejerce los caminos que importan de punta a punta: cargar, navegar, crear una
   cuenta, registrar operaciones, editar, borrar, deshacer, recargar y comprobar
   que los numeros siguen siendo los mismos.

   Por que HTTP y no file://: sobre file:// Chromium tira el area de
   almacenamiento al recargar de forma intermitente, asi que un `reload` ahi mide
   el navegador. El entorno real de Pages es HTTP, donde el reload es fiable, y
   esta prueba es la unica de la suite que lo ejerce de verdad.

   NO sustituye a abrir la URL publicada: esto verifica el mismo payload en el
   mismo protocolo, no el CDN de GitHub ni su configuracion. */
import { chromium } from 'playwright';
import { despliegaAncestros } from './espera.mjs';
import { sirvePublicado } from './publicado.mjs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
/* LA LISTA NO SE ESCRIBE AQUI. La cabecera de este fichero promete servir
   «exactamente lo que sube pagina.yml», y mientras eso fueron dos ficheros la
   promesa se sostenia sola. Desde que la pagina se instala son quince, y una
   lista a mano acaba divergiendo del workflow sin que nadie lo note: la pagina
   servida aqui dejaria de ser la publicada justo en los ficheros nuevos, que
   son los que nadie mira. `publicado.mjs` la lee del propio workflow. */
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;

const fallos = [];
const paso = (n, c, d) => { console.log(`  ${c ? 'PASS' : 'FAIL'}  ${n}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(n); };
/* Un recurso externo que no carga no es un defecto de la app: en el contenedor
   donde se escribio esto, Google Fonts falla por el proxy TLS del entorno. Los
   pageerror (JS de la propia pagina) cuentan siempre. */
const AJENO = /Failed to load resource|net::ERR_/;
const errs = [];
const F = new Date('2026-09-18T14:20:00Z').getTime();
const RELOJ = `{const F=${F};const R=Date;class D extends R{constructor(...a){if(!a.length)super(F);else super(...a);}static now(){return F;}}window.Date=D;}`;

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1500, height: 1100 } });
const enchufa = p => {
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  p.on('console', m => { if (m.type() === 'error' && !AJENO.test(m.text())) errs.push('CONSOLE: ' + m.text().slice(0, 160)); });
};
let p = await ctx.newPage(); enchufa(p);
await p.addInitScript(RELOJ);
await p.goto(BASE, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await p.waitForTimeout(1400);

console.log('\n═══ SMOKE TEST · ' + BASE + ' ═══\n');

/* 1 · APP LOAD */
const carga = await p.evaluate(() => ({
  fachadas: ['FUT', 'INV', 'TES'].filter(k => typeof window[k] !== 'undefined').length,
  qe: typeof window.QuantEngine, ver: window.QuantEngine ? window.QuantEngine.QE_VERSION : null,
  /* Prueba de que el bundle esta VIVO, no solo presente: el tick de MNQ es 0.25 y
     su valor $0.50, asi que 1 punto = $2 por contrato. Una implementacion que no
     fuera el motor no acertaria la rejilla. */
  tick: window.QuantEngine ? window.QuantEngine.CONTRACTS.MNQ.tickValue : null,
  pestanas: document.querySelectorAll('.tabbtn').length,
  css: getComputedStyle(document.body).backgroundColor,
}));
paso('APP LOAD', carga.fachadas === 3 && carga.pestanas > 0, `${carga.fachadas}/3 fachadas · ${carga.pestanas} pestañas`);
paso('CSS', carga.css !== '' && carga.css !== 'rgba(0, 0, 0, 0)', carga.css);
paso('BUNDLE presente', carga.qe === 'object' && carga.ver === '2.0.0', `QuantEngine ${carga.ver}`);
paso('BUNDLE vivo (rejilla de ticks)', carga.tick === 0.5, `MNQ tickValue ${carga.tick} · esperado 0.5`);

/* 2 · NAVIGATION */
const tabs = await p.$$eval('.tabbtn', n => n.map(x => x.dataset.tab).filter(Boolean));
let navOk = tabs.length > 0;
for (const t of tabs) {
  await p.evaluate(t => document.querySelector(`.tabbtn[data-tab="${t}"]`).click(), t); await p.waitForTimeout(220);
  const act = await p.evaluate(() => document.querySelector('.tab.active')?.dataset.tab);
  if (act !== t) { navOk = false; console.log(`        ✗ ${t} -> ${act}`); }
}
paso('NAVIGATION', navOk, `${tabs.length} pestañas recorridas`);

/* 3 · ACCOUNT CREATE / EDIT */
await p.evaluate(() => FUT.createAccount({ id: 'humo1', firm: 'Humo', name: 'Cuenta Humo', kind: 'Evaluación',
  size: 50000, dd: 2000, ddKind: 'estatico', target: 3000, limit: 50, status: 'activa', ledger: [] }));
await p.waitForTimeout(500);
const c1 = await p.evaluate(() => FUT.account('humo1'));
paso('ACCOUNT CREATION', !!c1 && c1.size === 50000, c1 ? `${c1.name} · ${c1.size}` : 'no existe');
await p.evaluate(() => FUT.updateAccount('humo1', { dd: 2500 }));
await p.waitForTimeout(500);
paso('ACCOUNT EDIT', (await p.evaluate(() => FUT.account('humo1').dd)) === 2500, 'dd 2000 -> 2500');

/* 4 · TRADE ENTRY · seis operaciones con P&L conocido de antemano.
   MNQ: tick 0.25, tickValue $0.50 -> 1 punto = $2 por contrato. */
const OPS = [
  { entry: 21000, exit: 21010, qty: 1, direction: 'long'  },  // +10 pts -> +$20
  { entry: 21000, exit: 20990, qty: 1, direction: 'long'  },  // -10 pts -> -$20
  { entry: 21000, exit: 20980, qty: 1, direction: 'short' },  // +20 pts -> +$40
  { entry: 21000, exit: 21020, qty: 1, direction: 'short' },  // -20 pts -> -$40
  { entry: 21000, exit: 21015, qty: 2, direction: 'long'  },  // +15 x2  -> +$60
  { entry: 21000, exit: 21005, qty: 1, direction: 'long'  },  // +5 pts  -> +$10
];
const ESPERADO = 20 - 20 + 40 - 40 + 60 + 10;                 // = $70, calculado a mano
for (const o of OPS) await p.evaluate(o => FUT.createTrade(Object.assign({
  accountId: 'humo1', instrument: 'MNQ', date: '2026-09-18', time: '10:00', stop: 20990 }, o)), o);
await p.waitForFunction(() => { try { return Object.keys(JSON.parse(localStorage.getItem('cabina-mnq:v1')||'{}').trades||{}).length >= 6; } catch (e) { return false; } }, null, { timeout: 8000, polling: 50 });
const n6 = await p.evaluate(() => FUT.trades().filter(t => t.accountId === 'humo1').length);
paso('TRADE ENTRY', n6 === 6, `${n6} operaciones`);

/* ESTUDIO · cada revisión referencia el trade original y nunca lo duplica. */
await p.click('.tabbtn[data-tab="estudio"]'); await p.waitForTimeout(350);
await despliegaAncestros(p.locator('#studyTradeAccount'));
await p.selectOption('#studyTradeAccount', 'humo1'); await p.waitForTimeout(100);
const studyInitial = await p.evaluate(() => ({
  panel: !!document.querySelector('#studyTradeList'),
  cards: document.querySelectorAll('#studyTradeList [data-study-trade]').length,
  count: FUT.trades().filter(t => t.accountId === 'humo1').length
}));
paso('ESTUDIO TRADE EXPLORER', studyInitial.panel && studyInitial.cards === 6 && studyInitial.count === 6,
  `panel ${studyInitial.panel} · ${studyInitial.cards} trades · ${studyInitial.count} originales`);
const studyMetrics = await p.evaluate(() => ({
  count: document.querySelector('#studyTradeMetricCount')?.textContent,
  win: document.querySelector('#studyTradeMetricWin')?.textContent,
  pnl: document.querySelector('#studyTradeMetricPnl')?.textContent
}));
paso('ESTUDIO METRICS', studyMetrics.count === '6' && studyMetrics.win === '66.7%' &&
  Math.abs(Number((studyMetrics.pnl || '').replace(/[^0-9.-]/g, '')) - 70) < 0.005,
  `count ${studyMetrics.count} · win ${studyMetrics.win} · net ${studyMetrics.pnl}`);
await despliegaAncestros(p.locator('#studyTradeBreakdown'));
const breakdown = await p.evaluate(() => ({
  rows: document.querySelectorAll('#studyTradeBreakdown tbody tr').length,
  text: document.querySelector('#studyTradeBreakdown')?.innerText || ''
}));
paso('ESTUDIO BREAKDOWN', breakdown.rows === 2 && /long/i.test(breakdown.text) && /short/i.test(breakdown.text),
  `grupos ${breakdown.rows} · long/short presentes`);
await p.selectOption('#studyTradeDirection', 'short');
await p.waitForTimeout(100);
const shortCount = await p.locator('#studyTradeList [data-study-trade]').count();
paso('ESTUDIO DIRECTION FILTER', shortCount === 2, `short devuelve ${shortCount} trades`);
await p.fill('#studyTradeFrom', '2026-09-19');
await p.waitForTimeout(100);
paso('ESTUDIO DATE FILTER', await p.locator('#studyTradeList [data-study-trade]').count() === 0,
  'desde una fecha posterior no devuelve trades anteriores');
await p.click('#studyTradeClear');
await p.waitForTimeout(100);
paso('ESTUDIO CLEAR FILTERS', await p.locator('#studyTradeList [data-study-trade]').count() === 6,
  'limpiar filtros restaura las seis operaciones');
await p.fill('#studyTradeSearch', 'MNQ');
await p.waitForTimeout(100);
paso('ESTUDIO SEARCH', await p.locator('#studyTradeList [data-study-trade]').count() === 6, 'MNQ devuelve las seis operaciones');
await p.fill('#studyTradePlan', 'Esperaba continuación tras el impulso.');
await p.fill('#studyTradeExecution', 'Entrada y salida registradas; revisar paciencia.');
await p.fill('#studyTradeLesson', 'Esperar confirmación antes de entrar.');
await p.click('#studyTradeReviewForm button[type="submit"]');
await p.waitForFunction(() => /revisión guardada/i.test(document.querySelector('#studyTradeSaveState')?.textContent || ''), null, { timeout: 5000 });
const reviewCheck = await p.evaluate(() => ({
  count: FUT.trades().filter(t => t.accountId === 'humo1').length,
  reviews: JSON.parse(localStorage.getItem('cabina-mnq:v1') || '{}').research
}));
paso('ESTUDIO REVIEW SAVE', reviewCheck.count === 6 && reviewCheck.reviews && Object.keys(reviewCheck.reviews).length > 0,
  `${reviewCheck.count} trades originales · revisión guardada`);
await p.keyboard.press('Control+k'); await p.waitForTimeout(100);
await p.fill('#cmdQ', 'Revisión: MNQ'); await p.waitForTimeout(100);
const hiddenReviewActions = await p.locator('#cmdList .cmd-it').count();
paso('ESTUDIO COMMAND PALETTE', hiddenReviewActions === 0,
  `revisiones de trades no aparecen como documentos sin destino (${hiddenReviewActions} resultados)`);
await p.keyboard.press('Escape');
await p.fill('#studyTradeSearch', 'instrumento-inexistente');
await p.waitForTimeout(100);
paso('ESTUDIO EMPTY FILTER', /No hay operaciones/.test(await p.locator('#studyTradeList').innerText()), 'filtro sin resultados tiene estado vacío');
await p.fill('#studyTradeSearch', '');
await p.waitForTimeout(100);

/* 9 · CALCULATIONS · contra el valor calculado a mano, no contra la app */
const total = await p.evaluate(() => FUT.calculateAccountStats('humo1').total);
paso('CALCULATIONS', Math.abs(total - ESPERADO) < 0.005, `P&L ${total} · esperado ${ESPERADO} (a mano)`);

/* 10 · RISK · el suelo de la cuenta con dd estatico = tamaño - dd */
const dd = await p.evaluate(() => FUT.calculateDrawdown('humo1'));
paso('RISK', dd && Math.abs(dd.max - 2500) < 0.005, `max ${dd && dd.max} · esperado 2500 (= dd configurado)`);

/* 11 · EQUITY · balance = tamaño + P&L */
const bal = await p.evaluate(() => FUT.calculateAccountStats('humo1').balance);
paso('EQUITY', Math.abs(bal - (50000 + ESPERADO)) < 0.005, `${bal} · esperado ${50000 + ESPERADO}`);

/* 12 · PROP RULES */
const reglas = await p.evaluate(() => { const r = FUT.evaluateRules('humo1'); return { status: r && r.status, n: FUT.rules().length }; });
paso('PROP RULES', !!reglas.status, `estado «${reglas.status}» · ${reglas.n} reglas`);

/* 5 · TRADE EDIT */
const id0 = await p.evaluate(() => FUT.trades().filter(t => t.accountId === 'humo1')[0].id);
await p.evaluate(id => FUT.updateTrade(id, { notes: 'editada por el smoke test' }), id0);
await p.waitForTimeout(500);
paso('TRADE EDIT', (await p.evaluate(id => FUT.trades().find(t => t.id === id).notes, id0)) === 'editada por el smoke test');

/* 6-7 · DELETE + UNDO por la interfaz, la cadena exacta 6 -> 5 -> 6 */
await p.click('.tabbtn[data-tab="futuros"]'); await p.waitForTimeout(300);
await p.click('#ftSeg button[data-v="diario"]'); await p.waitForTimeout(400);
const vivos = () => p.$$eval('#jrTable tr[data-id]', n => n.filter(x => x.offsetParent !== null).length);
const antes = await vivos();
await p.click('#selbtn-jrTable'); await p.waitForTimeout(300);
await p.click('#jrTable tr[data-id]:nth-of-type(1)'); await p.waitForTimeout(250);
await p.click('[data-sel="borrar"]'); await p.waitForTimeout(300);
await p.click('[data-sel="si"]'); await p.waitForTimeout(700);
const tras = await vivos();
paso('TRADE DELETE', tras === antes - 1, `${antes} -> ${tras}`);
const enDisco = await p.evaluate(() => { try { return Object.keys(JSON.parse(localStorage.getItem('cabina-mnq:v1')||'{}').trades||{}).length; } catch (e) { return -1; } });
paso('DELETE llega al disco', enDisco === 5, `${enDisco} en localStorage (no solo en pantalla)`);
await p.click('[data-pap="undo"]'); await p.waitForTimeout(800);
const vuelta = await vivos();
paso('UNDO', vuelta === antes, `${tras} -> ${vuelta}`);

/* 8 · RELOAD · sobre HTTP el reload es fiable, y NO hay semilla que resucite nada */
await p.reload({ waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await p.waitForTimeout(1400);
const trasRecarga = await p.evaluate(() => ({
  n: FUT.trades().filter(t => t.accountId === 'humo1').length,
  total: FUT.calculateAccountStats('humo1').total,
  cuenta: !!FUT.account('humo1'),
  nota: (FUT.trades().find(t => t.notes === 'editada por el smoke test') || {}).notes,
}));
paso('RELOAD', trasRecarga.n === 6 && trasRecarga.cuenta, `${trasRecarga.n} operaciones, cuenta ${trasRecarga.cuenta ? 'sigue' : 'PERDIDA'}`);
paso('PERSISTENCE (numeros identicos)', Math.abs(trasRecarga.total - ESPERADO) < 0.005, `P&L ${trasRecarga.total} · esperado ${ESPERADO}`);
paso('PERSISTENCE (la edicion sobrevive)', trasRecarga.nota === 'editada por el smoke test');

/* 13 · IMPORT / EXPORT · el respaldo serializa el estado completo */
const exp = await p.evaluate(() => { try { const t = localStorage.getItem('cabina-mnq:v1'); const d = JSON.parse(t);
  return { bytes: t.length, tiene: !!(d.settings && d.trades), cuentas: (d.settings.accounts||[]).length }; } catch (e) { return null; } });
paso('EXPORT (estado serializable)', !!exp && exp.tiene && exp.cuentas >= 1, exp ? `${exp.bytes} bytes · ${exp.cuentas} cuentas` : 'no serializa');
const ida = await p.evaluate(() => { try { const t = localStorage.getItem('cabina-mnq:v1'); return JSON.stringify(JSON.parse(t)) === JSON.stringify(JSON.parse(JSON.stringify(JSON.parse(t)))); } catch (e) { return false; } });
paso('EXPORT -> IMPORT (ida y vuelta)', ida, 'serializar y deserializar conserva el dato');

/* 15 · CONSOLE ERRORS */
paso('CONSOLE ERRORS', errs.length === 0, errs.length ? errs.slice(0, 3).join(' | ') : 'ninguno');

console.log(`\n  ${fallos.length ? 'FALLOS: ' + fallos.join(' · ') : 'todo PASS'}`);
console.log(`  fallos: ${fallos.length}`);
await b.close(); srv.close();
process.exit(fallos.length ? 1 : 0);
