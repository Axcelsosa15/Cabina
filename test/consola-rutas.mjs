/* Cada ruta, en local y sin cuenta, sin errores de consola ni peticiones rotas.

   Las pestañas que ya no están en la barra se abren por su hash viejo.
   Un fallo de fuente de Google no cuenta: este entorno no resuelve ese host. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';

const RUTAS = ['cabina', 'futuros', 'historial', 'diario', 'calendario', 'edge', 'estadisticas', 'correlaciones', 'insights', 'cuentas', 'invest', 'estudio', 'playbook', 'ideas', 'calc', 'ajustes'];
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const ruido = u => /fonts\.(gstatic|googleapis)|favicon\.ico|apple-touch-icon/i.test(u || '');

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function recorre(nombre, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  if (init) await ctx.addInitScript(init);
  const page = await ctx.newPage();
  const errores = [];
  const peticiones = [];
  page.on('pageerror', e => errores.push(e.message));
  /* El texto del error de recurso no trae la URL; la trae location(). Sin
     esto, el fallo de la fuente de Google (ruido declarado arriba) contaba
     como error de consola en entornos con proxy. */
  page.on('console', msg => { if (msg.type() === 'error' && !ruido(msg.location()?.url)) errores.push(msg.text()); });
  page.on('requestfailed', req => { if (!ruido(req.url())) peticiones.push(req.url() + ' ' + (req.failure()?.errorText || '')); });
  page.on('response', res => {
    const u = res.url();
    if (res.status() >= 400 && u.startsWith(base) && !ruido(u)) peticiones.push(res.status() + ' ' + u);
  });
  for (const ruta of RUTAS) {
    await page.goto(base + '#' + ruta, { waitUntil: 'load' });
    await page.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, ruta, { timeout: 15000 });
  }
  ok(errores.length === 0, nombre + ' · cero errores de consola en las dieciséis rutas', errores.slice(0, 4).join(' | '));
  ok(peticiones.length === 0, nombre + ' · cero peticiones rotas', peticiones.slice(0, 4).join(' | '));
  await ctx.close();
  return page;
}

try {
  await recorre('sin cuenta', null);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.addInitScript(() => localStorage.setItem('cabina:bienvenida:v1', '1'));
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  page.on('console', msg => { if (msg.type() === 'error' && !ruido(msg.location()?.url)) errores.push(msg.text()); });
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.locator('#tabnav .tabbtn[data-tab="futuros"]').click();
  await page.locator('#ftNew').click();
  await page.locator('#ov').waitFor({ state: 'visible' });
  await page.locator('#edCancel').click();
  await page.locator('#quickBtn').click();
  await page.locator('#quickOv').waitFor({ state: 'visible' });
  await page.locator('#qkClose').click();
  await page.locator('#tabnav .tabbtn[data-tab="cabina"]').click();
  await page.locator('#addAcct').click();
  await page.locator('#ef_name').waitFor({ state: 'visible' });
  await page.locator('#edCancel').click();
  await page.locator('#viewPrefsOpen').click();
  await page.locator('#viewPrefs').waitFor({ state: 'visible' });
  await page.locator('#viewPrefsDone').click();
  await page.locator('#tabnav .tabbtn[data-tab="ajustes"]').click();
  await page.locator('#settingsTabPrefs').click();
  ok(errores.length === 0, 'local · alta, registro, vista y ajustes sin error', errores.slice(0, 3).join(' | '));
  await ctx.close();

  const movil = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await movil.addInitScript(() => localStorage.setItem('cabina:bienvenida:v1', '1'));
  const mp = await movil.newPage();
  const mErr = [];
  mp.on('pageerror', e => mErr.push(e.message));
  mp.on('console', msg => { if (msg.type() === 'error' && !ruido(msg.location()?.url)) mErr.push(msg.text()); });
  await mp.goto(base + '#cuentas', { waitUntil: 'load' });
  await mp.waitForFunction(() => document.querySelector('.tab.active')?.dataset.tab === 'cuentas');
  await mp.locator('[data-open-account]').click();
  await mp.locator('#ef_name').waitFor({ state: 'visible' });
  await mp.locator('#edCancel').click();
  await mp.locator('#quickBtn').click();
  await mp.locator('#qkClose').click();
  await mp.evaluate(() => { location.hash = 'futuros'; });
  await mp.waitForFunction(() => document.querySelector('.tab.active')?.dataset.tab === 'futuros');
  ok(mErr.length === 0, 'local en el teléfono · alta y registro sin error', mErr.slice(0, 3).join(' | '));
  await movil.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exit(1); }
