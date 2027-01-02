/* Etapa 2 · Resumen y journal al nivel de un diario de pago.
   Mide lo que el plan pide: títulos distintos de las dos curvas, P&L + curva +
   calendario en 900 px de Resumen a 1440, cifras que no contradicen Analítica,
   columnas de lectura fijadas, tabla que no desborda a 390, y una operación
   abierta que se distingue sin leer la nota. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { construirCurva } from '../engine/quant/curve.js';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

// Pure regression: same account engine, dated flows, all selected accounts,
// zero opening balance (known), and only the requested date window.
{
  const app = readFileSync(new URL('../app.js',import.meta.url),'utf8');
  const helper = app.slice(app.indexOf('  function resumenEquity('),app.indexOf('  function renderEquityCuenta('));
  const ctx = {QE:{construirCurva}}; runInNewContext(helper,ctx);
  const a = {id:'a',size:1000,total:-1000,ledger:[{kind:'deposit',date:'2026-01-02',amount:100},{kind:'payout',date:'2026-01-04',amount:20}]};
  const b = {id:'b',size:500,total:0,ledger:[]};
  const trades = [{accountId:'a',date:'2026-01-03',pnlEff:50}];
  const all = ctx.resumenEquity([a,b],trades,{desde:'',hasta:''});
  ok(all.capital===500 && all.eq===630 && JSON.stringify(all.pts.map(p=>p.v))==='[500,600,650,630]','equity completa respeta fechas y cuenta sin operaciones');
  const zero = ctx.resumenEquity([a],trades,{desde:'',hasta:''});
  ok(zero.capital===0 && zero.eq===130,'saldo de apertura cero conocido no oculta curva');
  const window = ctx.resumenEquity([a,b],trades,{desde:'2026-01-03',hasta:'2026-01-03'});
  ok(window.capital===600 && window.eq===650,'rango usa apertura real y no adelanta retiro');
}

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function demo(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: 'light', accent: 'default' }));
    localStorage.setItem('cabina:bienvenida:v1', '1');
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="ajustes"]').click());
  await page.locator('#settingsTabPrefs').click();
  await page.locator('#demoToggle').click();
  await page.locator('#settingsDemoEnter').click();
  await page.waitForFunction(() => document.body.classList.contains('demo'));
  return { ctx, page, errors };
}

const dinero = s => {
  const m = String(s || '').replace(/−/g, '-').match(/-?\$?\s*-?[\d,]+(?:\.\d+)?/);
  return m ? Number(m[0].replace(/[$,\s]/g, '')) : NaN;
};

try {
  const desk = await demo(1440, 900);
  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await desk.page.locator('#ftSeg [data-v="resumen"]').click();
  await desk.page.locator('#eqChart').waitFor();
  await desk.page.locator('#eqAcctChart').waitFor();
  await desk.page.evaluate(() => window.scrollTo(0, 0));

  const lectura = await desk.page.evaluate(() => {
    const view = document.querySelector('.ftview[data-v="resumen"]');
    const start = view.getBoundingClientRect().top + scrollY;
    const pnl = [...document.querySelectorAll('#ftTiles .tile')].find(t => /P&L neto/.test(t.querySelector('.lab')?.textContent || ''));
    const curve = document.getElementById('eqWrap');
    const cal = document.getElementById('resCal');
    const brk = document.getElementById('resBreak');
    const box = el => {
      const r = el.getBoundingClientRect();
      return { top: r.top + scrollY, bottom: r.bottom + scrollY, h: r.height };
    };
    const folds = [...view.querySelectorAll('details')].filter(d => d.contains(cal) || d.contains(brk));
    return {
      titles: [...view.querySelectorAll('.cab-futures-charts-primary h2')].map(h => h.textContent.trim()),
      pnl: pnl?.querySelector('.v')?.textContent.trim(),
      start,
      pnlBox: pnl ? box(pnl) : null,
      curveBox: curve ? box(curve) : null,
      calBox: cal ? box(cal) : null,
      calVisible: !!(cal && cal.getClientRects().length && cal.querySelector('.d')),
      brkVisible: !!(brk && brk.getClientRects().length && brk.querySelector('h3')),
      brkHeads: [...(brk?.querySelectorAll('h3') || [])].map(h => h.textContent.trim()),
      foldsAround: folds.length,
      acctTicks: [...document.querySelectorAll('#eqAcctChart .grid text')].slice(0, 3).map(t => t.textContent.trim()),
      pnlTicks: [...document.querySelectorAll('#eqChart .grid text')].slice(0, 3).map(t => t.textContent.trim()),
    };
  });

  ok(lectura.titles[0] === 'P&L neto desde cero' && lectura.titles[1] === 'Equity de la cuenta',
    'las dos curvas de Resumen se distinguen por el título', lectura.titles.join(' | '));
  ok(lectura.pnlTicks.some(t => /\$0|-\$/.test(t) || t === '$0'),
    'la curva de P&L neto arranca en la escala del cero', lectura.pnlTicks.join(' | '));
  const baseCuentas = await desk.page.evaluate(() => FUT.accounts().reduce((sum,a)=>sum+(Number(a.size)||0)+(Number(a.total)||0),0));
  ok(lectura.acctTicks.some(t => Math.abs(dinero(t)-baseCuentas) < 5000),
    'la equity de la cuenta usa la escala del saldo', lectura.acctTicks.join(' | '));
  ok(lectura.calVisible && lectura.brkVisible && lectura.foldsAround === 0,
    'calendario y desglose se ven sin abrir pliegues', JSON.stringify({ cal: lectura.calVisible, brk: lectura.brkHeads }));
  const peorSetup = await desk.page.evaluate(() => {
    const rows = [...document.querySelectorAll('#resBreak > div')].find(d => d.querySelector('h3')?.textContent === 'Por setup');
    return [...(rows?.querySelectorAll('li b') || [])].map(b => b.textContent.trim());
  });
  ok(peorSetup.some(v => v.startsWith('-') || v.startsWith('−')),
    'el desglose de setup enseña también dónde se perdió', peorSetup.join(' | '));
  ok(['Por setup', 'Por hora', 'Por dirección'].every(x => lectura.brkHeads.includes(x)),
    'el desglose visible cubre setup, hora y dirección', lectura.brkHeads.join(' | '));

  const span = Math.max(lectura.pnlBox.bottom, lectura.curveBox.bottom, lectura.calBox.bottom) - lectura.start;
  ok(span <= 900, '1440px · P&L neto, curva y calendario caben en 900 px de Resumen', String(Math.round(span)));
  // La demo cambia de mes con el reloj. Probar también la altura máxima del calendario.
  const seisSemanas = await desk.page.evaluate(() => {
    const cal = document.querySelector('#resCal');
    const view = cal.closest('.ftview');
    let pasos = 0;
    while (cal.querySelectorAll('.w').length < 6 && pasos < 12) {
      document.querySelector('#resCalPrev').click();
      pasos++;
    }
    const alto = cal.getBoundingClientRect().bottom - view.getBoundingClientRect().top;
    const semanas = cal.querySelectorAll('.w').length;
    for (let i = 0; i < pasos; i++) document.querySelector('#resCalNext').click();
    return { alto, semanas };
  });
  ok(seisSemanas.semanas === 6 && seisSemanas.alto <= 900,
    '1440px · también caben los meses de seis semanas', JSON.stringify(seisSemanas));

  const resumenPnl = dinero(lectura.pnl);
  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="edge"]').click());
  await desk.page.locator('#mxChart').waitFor();
  const analitica = await desk.page.evaluate(() => {
    const ticks = [...document.querySelectorAll('#mxChart .grid text')].map(t => t.textContent.trim());
    const start = ticks.find(t => /^\$/.test(t));
    return { ticks: ticks.slice(0, 4), start, meta: document.getElementById('mxCurvaMeta')?.textContent || '' };
  });
  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await desk.page.locator('#ftSeg [data-v="resumen"]').click();
  const eqMeta = await desk.page.locator('#eqAcctMeta').textContent();
  const ahora = dinero((eqMeta || '').split('ahora')[1] || '');
  const desde = dinero((eqMeta || '').split('desde')[1] || '');
  const totalFlujos = await desk.page.evaluate(() => FUT.accounts().flatMap(a=>a.ledger||[]).reduce((sum,e)=>sum+(e.kind==="deposit"?Math.abs(e.amount):e.kind==="payout"?-Math.abs(e.amount):0),0));
  ok(Math.abs((ahora - desde) - resumenPnl - totalFlujos) < 0.05,
    'la equity termina en capital + P&L de cuentas + flujos reales',
    JSON.stringify({ resumenPnl, desde, ahora, delta: ahora - desde }));
  const journalPnl = await desk.page.evaluate(() => FUT.filtered({ rango: 'all', acct: '' }).filter(t => t.pnlEff != null).reduce((s, t) => s + t.pnlEff, 0));
  ok(Math.abs(journalPnl - resumenPnl) < 0.05,
    'Analítica y Resumen hablan del mismo resultado neto',
    JSON.stringify({ journalPnl, resumenPnl, analitica }));

  await desk.page.locator('#ftSeg [data-v="diario"]').click();
  await desk.page.locator('#jrTable tbody tr[data-id]').first().waitFor();
  const pines = await desk.page.evaluate(() => {
    const ths = [...document.querySelectorAll('#jrTable th.user-column-pinned')];
    return ths.map(th => th.textContent.replace(/\s+/g, ' ').trim());
  });
  ok(['Fecha', 'Instr.', 'Dir', 'P&L'].every(lbl => pines.some(p => p.startsWith(lbl))),
    'la tabla fija fecha, instrumento, dirección y P&L', pines.join(' | '));

  const pinnedStay = await desk.page.evaluate(() => {
    const wrap = document.getElementById('jrTable');
    wrap.scrollLeft = 240;
    const fecha = [...document.querySelectorAll('#jrTable th.user-column-pinned')][0];
    const r = fecha.getBoundingClientRect();
    const wr = wrap.getBoundingClientRect();
    return { left: Math.round(r.left), wrapLeft: Math.round(wr.left), sticky: getComputedStyle(fecha).position };
  });
  ok(pinnedStay.sticky === 'sticky' && Math.abs(pinnedStay.left - pinnedStay.wrapLeft) <= 2,
    'al desplazar la tabla, la fecha fijada sigue a la vista', JSON.stringify(pinnedStay));

  // Preferences created by an older build: a stored pin must not disappear
  // when the user unpins one of the new defaults.
  const legacy = await desk.page.evaluate(() => {
    const table = document.querySelector('#jrTable table');
    const panel = table.closest('.panel, .study-panel');
    const tables = [...table.closest('.tab').querySelectorAll('table')];
    const tableKey = table.id || (panel?.id ? panel.id + ':table:' + [...panel.querySelectorAll('table')].indexOf(table) : 'futuros:table:' + tables.indexOf(table));
    const headers = [...table.querySelectorAll('thead th')];
    const hour = headers.find(h => h.textContent.trim() === 'Hora').dataset.colKey;
    const date = headers.find(h => h.textContent.trim().startsWith('Fecha')).dataset.colKey;
    const key = 'cabina-view-prefs:v1';
    localStorage.setItem(key, JSON.stringify({columns:{futuros:{[tableKey]:{pinned:[hour]}}}}));
    dispatchEvent(new StorageEvent('storage',{key}));
    return {tableKey,hour,date};
  });
  await desk.page.click('#viewPrefsOpen');
  const group = desk.page.locator(`#viewPrefsList .view-prefs-table-group[data-view-tab="futuros"][data-view-table-key="${legacy.tableKey}"]`);
  await group.locator('input[aria-label^="Fijar columna Fecha"]').uncheck();
  await desk.page.locator('#viewPrefsDone').click();
  const guard = await desk.page.evaluate(({hour,date}) => {
    const pins = [...document.querySelectorAll('#jrTable th.user-column-pinned')].map(th=>th.dataset.colKey);
    return {hour: pins.includes(hour), date: pins.includes(date), pins};
  }, legacy);
  ok(guard.hour && !guard.date, 'personalizar los pines conserva los pines anteriores de la persona', JSON.stringify(guard));
  await desk.page.locator('#jrTable tbody tr[data-id] td.act [data-act="edit"]').first().click();
  await desk.page.locator('#ef_exit').waitFor();
  await desk.page.locator('#ef_exit').fill('');
  await desk.page.locator('#edSave').click();
  await desk.page.locator('#jrTable tr.jr-trade-open').first().waitFor();
  const dist = await desk.page.evaluate(() => {
    const open = document.querySelector('#jrTable tr.jr-trade-open');
    const closed = [...document.querySelectorAll('#jrTable tbody tr[data-id]')].find(tr => !tr.classList.contains('jr-trade-open'));
    const cs = el => getComputedStyle(el);
    return {
      openChip: !!open.querySelector('.jr-open-chip'),
      openBg: cs(open).backgroundColor,
      closedBg: cs(closed).backgroundColor,
      openShadow: cs(open).boxShadow,
      closedShadow: cs(closed).boxShadow,
    };
  });
  ok(dist.openChip && dist.openBg !== dist.closedBg,
    'una operación abierta se distingue de una cerrada sin leer la nota', JSON.stringify(dist));
  await desk.page.locator('#ftSeg [data-v="resumen"]').click();
  await desk.page.locator('#resCal button.d[data-date]').nth(10).click();
  const dia = await desk.page.evaluate(() => ({
    view: document.querySelector('.ftview.active')?.dataset.v,
    day: document.getElementById('dayTitle')?.textContent || '',
  }));
  ok(dia.view === 'diario', 'tocar un día del calendario de Resumen abre el journal de ese día', JSON.stringify(dia));
  ok(desk.errors.length === 0, 'cero errores de aplicación en escritorio', desk.errors.join(' | '));
  await desk.ctx.close();

  const movil = await demo(390, 844);
  await movil.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await movil.page.locator('#ftSeg [data-v="resumen"]').click();
  await movil.page.locator('#resCal button.d').first().waitFor();
  const calendarioMovil = await movil.page.evaluate(() => {
    const controles = [...document.querySelectorAll('#resCalPanel button')];
    return document.documentElement.scrollWidth <= innerWidth && controles.every(el => {
      const r = el.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44;
    });
  });
  ok(calendarioMovil, '390px · calendario sin desborde y controles de al menos 44 px');
  await movil.page.locator('#ftSeg [data-v="diario"]').click();
  await movil.page.locator('#jrTable tbody tr[data-id]').first().waitFor();
  const mov = await movil.page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth + 1,
    scrollW: document.documentElement.scrollWidth,
    innerW: innerWidth,
    tableScroll: document.getElementById('jrTable').scrollWidth,
    tableClient: document.getElementById('jrTable').clientWidth,
  }));
  ok(!mov.overflow, '390px · la tabla no desborda el documento', JSON.stringify(mov));
  ok(movil.errors.length === 0, 'cero errores de aplicación en el teléfono', movil.errors.join(' | '));
  await movil.ctx.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
