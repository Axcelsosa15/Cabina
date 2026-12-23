/* Columnas: orden, ancho y fijado no tocan datos; v1 (array de ocultas) sigue válido. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? ' · ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'));
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://127.0.0.1:${srv.address().port}/`, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

  await page.evaluate(s => document.querySelector(s).click(), ".tabbtn[data-tab=\"calc\"]");
  await page.click('#viewPrefsOpen');
  await page.waitForSelector('#viewPrefs:not([hidden])');
  const group = page.locator('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]').first();
  ok(await group.count() === 1, 'hay un grupo de columnas de Calculadora');
  const firstLabel = group.locator('.view-prefs-column-item').first();
  const firstName = (await firstLabel.locator('span').first().textContent() || '').trim();
  ok(!!firstName, 'la primera columna tiene nombre', firstName);

  const down = firstLabel.locator('button[aria-label^="Bajar columna"]');
  ok(await down.count() === 1, 'hay control de bajar columna');
  await down.click();
  await page.waitForFunction(() => {
    const prefs = JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}');
    const tables = prefs.columns?.calc || {};
    return Object.values(tables).some(v => v && typeof v === 'object' && Array.isArray(v.order) && v.order.length > 1);
  });
  const afterOrder = await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}');
    return Object.values(prefs.columns?.calc || {}).find(v => v && v.order)?.order || [];
  });
  ok(afterOrder.length > 1, 'reordenar guarda order en preferencias', JSON.stringify(afterOrder.slice(0, 4)));

  await page.locator('#viewPrefsDone').click();
  const headerOrder = await page.evaluate(() => {
    const table = document.querySelector('.tab[data-tab="calc"] table');
    const row = table?.tHead?.rows?.[0] || table?.querySelector('tr');
    return Array.from(row?.cells || []).filter(c => c.tagName === 'TH').map(th => th.textContent.replace(/\s+/g, ' ').trim());
  });
  ok(headerOrder[0] !== firstName || headerOrder[1] === firstName,
    'la tabla refleja el nuevo orden', JSON.stringify(headerOrder.slice(0, 3)));

  await page.click('#viewPrefsOpen');
  const pin = page.locator('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]').first()
    .locator('input[aria-label^="Fijar columna"]').first();
  await pin.check();
  await page.locator('#viewPrefsDone').click();
  const pinned = await page.evaluate(() => {
    const th = document.querySelector('.tab[data-tab="calc"] table th.user-column-pinned');
    return th ? { text: th.textContent.replace(/\s+/g, ' ').trim(), sticky: getComputedStyle(th).position === 'sticky' } : null;
  });
  ok(!!pinned && pinned.sticky, 'fijar deja la columna sticky', JSON.stringify(pinned));

  await page.click('#viewPrefsOpen');
  const width = page.locator('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]').first()
    .locator('input.view-prefs-col-width').first();
  await width.fill('160');
  await width.dispatchEvent('change');
  await page.locator('#viewPrefsDone').click();
  const widthPx = await page.evaluate(() => {
    const th = document.querySelector('.tab[data-tab="calc"] table th');
    return th ? Math.round(th.getBoundingClientRect().width) : 0;
  });
  ok(widthPx >= 150 && widthPx <= 180, 'el ancho pedido se aplica en la tabla', String(widthPx));

  const naturalAfterReorder = headerOrder; // ["Aportado","Año",...]
  const tradesBefore = await page.evaluate(() => FUT.trades().length);
  await page.click('#viewPrefsOpen');
  await page.click('#viewPrefsReset');
  await page.locator('#viewPrefsDone').click();
  ok(await page.evaluate(() => FUT.trades().length) === tradesBefore, 'restaurar columnas no toca operaciones');
  const prefsAfter = await page.evaluate(() => JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}'));
  ok(!prefsAfter.columns?.calc || !Object.values(prefsAfter.columns.calc || {}).some(v => v && v.order),
    'restaurar limpia orden de columnas de la pestaña');
  const restoredHeaders = await page.evaluate(() => {
    const table = document.querySelector('.tab[data-tab="calc"] table');
    const row = table?.tHead?.rows?.[0] || table?.querySelector('tr');
    return Array.from(row?.cells || []).filter(c => c.tagName === 'TH').map(th => th.textContent.replace(/\s+/g, ' ').trim());
  });
  ok(restoredHeaders[0] === firstName,
    'restaurar recupera el orden natural de columnas', JSON.stringify({ firstName, restored: restoredHeaders.slice(0, 3), was: naturalAfterReorder.slice(0, 3) }));

  // order guardado con claves fantasma / faltantes: reconciliar y permitir mover.
  // Tras Reset, columns.calc está vacío: hay que sembrar con la tableKey del diálogo.
  await page.click('#viewPrefsOpen');
  const seeded = await page.evaluate(() => {
    const group = document.querySelector('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]');
    const tableKey = group?.dataset.viewTableKey;
    const ths = Array.from(document.querySelectorAll('.tab[data-tab="calc"] table th'));
    const real = ths.map(th => th.dataset.colKey).filter(Boolean);
    if (!tableKey || real.length < 2) return { ok: false, tableKey, real: real.length };
    const prefs = JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}');
    prefs.columns = prefs.columns || {};
    prefs.columns.calc = prefs.columns.calc || {};
    prefs.columns.calc[tableKey] = {
      hidden: [],
      order: ['fantasma:99', real[1], 'otra:88'],
      widths: {},
      pinned: []
    };
    localStorage.setItem('cabina-view-prefs:v1', JSON.stringify(prefs));
    return { ok: true, tableKey, order: prefs.columns.calc[tableKey].order };
  });
  ok(seeded.ok && seeded.order?.includes('fantasma:99'),
    'se siembra un order obsoleto con clave fantasma', JSON.stringify(seeded));
  await page.locator('#viewPrefsDone').click();
  await page.click('#viewPrefsOpen');
  const staleDown = page.locator('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]').first()
    .locator('button[aria-label^="Bajar columna"]').first();
  await staleDown.click();
  const reconciled = await page.evaluate(() => {
    const tables = Object.values(JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}').columns?.calc || {});
    const order = (tables.find(v => v && v.order) || {}).order || [];
    return { hasGhost: order.includes('fantasma:99'), len: order.length, first: order[0], order };
  });
  ok(!reconciled.hasGhost && reconciled.len >= 2,
    'mover con order obsoleto reconcilia claves fantasma', JSON.stringify(reconciled));  await page.locator('#viewPrefsDone').click();
  await page.click('#viewPrefsOpen');
  await page.click('#viewPrefsReset');
  await page.locator('#viewPrefsDone').click();
  // Compatibilidad: ocultar sin orden/ancho/fijar sigue guardando array v1.
  await page.click('#viewPrefsOpen');
  const hideToggle = page.locator('#viewPrefsList .view-prefs-table-group[data-view-tab="calc"]').first()
    .locator('input[aria-label^="Mostrar columna"]').first();
  const hideName = await hideToggle.getAttribute('aria-label');
  await hideToggle.uncheck();
  const rawHidden = await page.evaluate(() => {
    const tables = Object.values(JSON.parse(localStorage.getItem('cabina-view-prefs:v1') || '{}').columns?.calc || {});
    return tables.find(v => Array.isArray(v)) || null;
  });
  ok(Array.isArray(rawHidden) && rawHidden.length > 0, 'ocultar sin avanzadas conserva el formato array v1', JSON.stringify(rawHidden));
  await page.locator('#viewPrefsDone').click();
  await page.reload({ waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await page.evaluate(s => document.querySelector(s).click(), ".tabbtn[data-tab=\"calc\"]");
  await page.waitForTimeout(300);
  const stillHidden = await page.evaluate((label) => {
    const name = String(label || '').replace(/^Mostrar columna\s+/, '');
    const ths = Array.from(document.querySelectorAll('.tab[data-tab="calc"] table th'));
    const th = ths.find(el => el.textContent.replace(/\s+/g, ' ').trim() === name);
    return !!(th && th.classList.contains('user-column-hidden'));
  }, hideName);
  ok(stillHidden, 'un array v1 de columnas ocultas sigue aplicándose tras recargar', hideName);
  ok(errors.length === 0, 'sin errores de página: ' + errors.join(' | '));
} finally {
  await browser.close();
  srv.close();
}
console.log(`\n  fallos: ${fallos.length}`);
process.exitCode = fallos.length ? 1 : 0;
