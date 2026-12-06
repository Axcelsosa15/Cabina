/* T07 · EDITOR COMPLETO: cambio de filtro con el formulario abierto.

   Abrir «Nueva operación», congelar la cuenta del formulario, cambiar el filtro
   global a otra cuenta y guardar: el destino sigue siendo el del formulario,
   no el del filtro. Con sesión activa, la referencia al plan sólo se pone si
   la cuenta del formulario coincide con la del plan. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { CONFIG_PRUEBA, arrancada, quieto, siembra, enDisco } from './espera.mjs';

const HOY = '2026-09-17';
const AHORA = Date.parse(HOY + 'T14:00:00Z');
const CLAVE = 'cabina-mnq:v1';
const fallos = [], errores = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const origen = `http://127.0.0.1:${srv.address().port}`;
const nav = await chromium.launch();

const datos = () => {
  const settings = structuredClone(CONFIG_PRUEBA);
  settings.meta = Object.assign({}, settings.meta, { acct: 'prop25' });
  return { settings, trades: {}, days: {} };
};

async function abrir() {
  const ctx = await nav.newContext({ viewport: { width: 1320, height: 950 } });
  await ctx.route('**/*', route => {
    const u = route.request().url();
    return u.startsWith(origen + '/') || /^(data:|blob:)/.test(u) ? route.continue() : route.abort();
  });
  await ctx.addInitScript(({ ahora }) => {
    const RealDate = Date;
    let tic = 0;
    window.Date = class extends RealDate {
      constructor(...args) { super(...(args.length ? args : [ahora])); }
      static now() { return ahora + (tic++); }
    };
  }, { ahora: AHORA });
  const p = await ctx.newPage();
  p.on('pageerror', e => errores.push(e.message));
  await siembra(p, origen + '/', datos());
  await arrancada(p);
  await p.waitForSelector('#sesEstado');
  return { ctx, p };
}

try {
  console.log('\n═══ T07 · editor abierto: el filtro no cambia el destino ═══');
  const { ctx, p } = await abrir();

  await p.locator('#sesAcct').selectOption('prop25');
  await enDisco(p, d => d?.settings?.meta?.acct === 'prop25');
  await p.locator('[data-ses-act="iniciar"]').click();
  await enDisco(p, d => d?.days?.[HOY]?.sesion?.estado === 'activa');
  ok(/Activa/.test(await p.locator('#sesEstado').innerText()), 'sesión activa en prop25');

  await p.click('.tabbtn[data-tab="futuros"]'); await quieto(p);
  await p.click('#ftNew');
  await p.waitForSelector('#ef_accountId', { timeout: 5000 });
  const cuentaForm = await p.inputValue('#ef_accountId');
  ok(cuentaForm === 'prop25', 'el editor abre con la cuenta de trabajo', cuentaForm);

  await p.evaluate(() => window.FUT.setSelectedAccount('prop50'));
  await quieto(p);
  ok(await p.evaluate(() => FUT.selectedAccountId()) === 'prop50', 'el filtro global pasó a prop50');
  ok(await p.inputValue('#ef_accountId') === 'prop25',
    'con el formulario abierto, la cuenta del editor NO sigue al filtro',
    await p.inputValue('#ef_accountId'));

  await p.fill('#ef_instrument', 'MNQ');
  await p.fill('#ef_entry', '21000');
  await p.fill('#ef_exit', '20980');
  await p.fill('#ef_pnl', '-40');
  await p.click('#edSave');
  await enDisco(p, d => Object.keys(d?.trades || {}).length === 1);

  const trade = await p.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k));
    return Object.values(d.trades || {})[0] || null;
  }, CLAVE);
  ok(trade && trade.accountId === 'prop25',
    'al guardar, el destino es el del formulario (prop25), no el del filtro',
    trade && trade.accountId);
  ok(trade && trade.sessionRef && trade.sessionRef.day === HOY,
    'y lleva sessionRef porque coincide con la cuenta del plan',
    JSON.stringify(trade && trade.sessionRef));

  console.log('\n═══ T07 · cuenta distinta al plan: sin sessionRef inventado ═══');
  await p.click('#ftNew');
  await p.waitForSelector('#ef_accountId');
  await p.selectOption('#ef_accountId', 'prop50');
  await p.fill('#ef_instrument', 'MNQ');
  await p.fill('#ef_entry', '21100');
  await p.fill('#ef_exit', '21120');
  await p.fill('#ef_pnl', '40');
  await p.click('#edSave');
  await enDisco(p, d => Object.keys(d?.trades || {}).length === 2);
  const otra = await p.evaluate(k => {
    const d = JSON.parse(localStorage.getItem(k));
    return Object.values(d.trades || {}).find(t => t.accountId === 'prop50') || null;
  }, CLAVE);
  ok(otra && !otra.sessionRef,
    'operación en otra cuenta: se guarda, sin atribuirla al plan por adivinación',
    JSON.stringify(otra && { accountId: otra.accountId, sessionRef: otra.sessionRef || null }));

  ok(errores.length === 0, 'sin errores de página', errores.join(' | ') || 'ninguno');
  await ctx.close();
} finally {
  await nav.close();
  await new Promise(r => srv.close(r));
}

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
