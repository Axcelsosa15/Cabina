/* Regresión de layout del cockpit: Resumen + Futuros.
 * Los puntos de corte son los del diseño; no escribe datos del usuario.
 * Incluido automáticamente en test/correr.mjs y la compuerta de CI. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { conCuentas } from './espera.mjs';

const fallos = [];
const check = (ok, label, detail = '') => {
  console.log('  ' + (ok ? '✅' : '❌') + ' ' + label + (detail ? ' · ' + detail : ''));
  if (!ok) fallos.push(label);
};
const server = sirvePublicado();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
try {
  for (const width of [1500, 820, 390]) {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      reducedMotion: 'reduce'
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      /* Flujo diario: la workstation operativa va abierta bajo la barra.
         KPIs/curva quedan después como contexto. */
      await conCuentas(page);
      await page.goto('http://127.0.0.1:' + server.address().port + '/');
      await page.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
      const opsFold = page.locator('#cabOpsFold');
      check(await opsFold.count() === 1 && await opsFold.getAttribute('open') !== null,
        width + 'px · workstation de Inicio abierta bajo la barra de sesión');
      const orderOk = await page.evaluate(() => {
        const ids = ['sesBar', 'cabOpsFold', 'panelJournal', 'cabEquityPanel'];
        return ids.every(id => document.getElementById(id))
          && ids.every((id, i) => i === 0 || !!(document.getElementById(ids[i - 1]).compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      check(orderOk, width + 'px · barra → operativa → journal → curva');
      const cabina = await page.evaluate(() => {
        const tab = document.querySelector('.tab[data-tab="cabina"]');
        const accts = document.getElementById('panelAccts');
        const checkPanel = document.getElementById('panelCheck');
        const rules = document.getElementById('panelRules');
        const cal = document.getElementById('panelCabCal');
        const visible = element => element && getComputedStyle(element).display !== 'none';
        const radius = checkPanel ? parseFloat(getComputedStyle(checkPanel).borderTopLeftRadius) : 0;
        return {
          active: !!tab?.classList.contains('active'),
          panels: [accts, checkPanel, rules].every(visible) && !!cal && !visible(cal),
          radius,
          checklist: !!document.getElementById('checkList'),
          editingControls: !!document.getElementById('addRule') && !!document.getElementById('addCheck')
        };
      });
      check(cabina.active && cabina.panels && cabina.checklist && cabina.editingControls,
        width + 'px · paneles y controles de Resumen conservados');
      check(cabina.radius === 14,
        width + 'px · superficies de Resumen usan el radio de panel del sistema (14px, plan §7.2)', String(cabina.radius));
      const cabOrder = await page.evaluate(() => {
        /* Resumen del día → preparación → registro → revisión → cuentas/prep/hist. */
        const ids=['jStrip','cabAcct','qtGo','jNote','panelAccts','panelCheck','panelHist','panelRules','panelLevels','panelCabCal'];
        return ids.map(id => document.getElementById(id)).every(Boolean)
          && ids.every((id,i) => i === 0 || !!(document.getElementById(ids[i-1]).compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      check(cabOrder, width + 'px · resumen, prep, registro y revisión en ese orden');
      const statusFits = await page.locator('#jStrip > div').nth(2).locator('.v').evaluate(value => {
        const status = value.textContent;
        value.textContent = '▲ RESTRINGIDA';
        const fits = value.scrollWidth <= value.clientWidth + 1;
        value.textContent = status;
        return fits;
      });
      check(statusFits, width + 'px · el estado RESTRINGIDA cabe dentro de su tarjeta');
      const checkFold = page.locator('.cab-checklist-fold');
      check(await checkFold.count() === 1 && await checkFold.getAttribute('open') !== null,
        width + 'px · checklist accesible y expandida por defecto');
      await checkFold.locator('summary').click();
      check(await checkFold.getAttribute('open') === null &&
        await page.locator('#checkList').count() === 1,
        width + 'px · la checklist se repliega sin borrar sus pasos');
      await checkFold.locator('summary').click();

      await page.locator('#tabnav .tabbtn[data-tab="futuros"]').click();
      await page.locator('#ftSeg [data-v="resumen"]').click();
      await page.locator('#ftTiles .tile').first().waitFor({ timeout: 15000 });
      const metrics = page.locator('#ftTiles > details');
      check(!(await metrics.evaluate(el => el.open)) && await page.locator('#ftTiles .metric-overview > .tile').count() === 3,
        width + 'px · tres cifras principales y detalle secundario cerrado');
      await metrics.locator(':scope > summary').click();
      await page.locator('.cab-more-charts > summary').click();
      const stats = await page.evaluate(() => {
        const tileEls = [...document.querySelectorAll('#ftTiles .tile')];
        const rects = tileEls.map(el => {
          const r = el.getBoundingClientRect();
          return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width };
        });
        const heading = document.querySelector('#qeSec > header h2');
        const charts = ['eqWrap', 'uwWrap', 'dailyWrap', 'rollWrap'].map(id => {
          const el = document.getElementById(id);
          return el ? el.getBoundingClientRect().width : 0;
        });
        const rows = new Set(rects.map(r => Math.round(r.top))).size;
        return {
          active: !!document.querySelector('.tab[data-tab="futuros"]')?.classList.contains('active'),
          count: tileEls.length,
          labels: tileEls.every(el => !!el.querySelector('.lab')?.textContent.trim()),
          rows,
          widthsOK: rects.every(r => r.width > 90 && r.left >= -1 && r.right <= innerWidth + 1),
          chartWidthsOK: charts.every(v => v > 120),
          heading: heading?.textContent.trim(),
          overflow: document.documentElement.scrollWidth > innerWidth + 1
        };
      });
      check(stats.active && stats.count >= 5 && stats.labels,
        width + 'px · KPIs siguen accesibles con sus etiquetas', 'tiles=' + stats.count);
      check(stats.widthsOK && !stats.overflow,
        width + 'px · rejilla sin desbordamiento horizontal', 'rows=' + stats.rows);
      check(stats.chartWidthsOK && stats.heading === 'Radiografía cuantitativa',
        width + 'px · cuatro gráficas y radiografía presentes');
      const futuresOrder = await page.evaluate(() => {
        const ids=['ftTiles','eqWrap','dailyWrap','disciplineFutures','ftStreaks','uwWrap','rollWrap','qeSec'];
        return ids.every((id,i) => i===0 || !!(document.getElementById(ids[i-1]).compareDocumentPosition(document.getElementById(id)) & Node.DOCUMENT_POSITION_FOLLOWING));
      });
      check(futuresOrder, width + 'px · la curva y el resultado diario anteceden al análisis profundo');
      const radiography = page.locator('.cab-analytics-fold');
      check(await radiography.getAttribute('open') === null &&
        await page.locator('#qePanel').count() === 1,
        width + 'px · análisis cerrado por defecto conserva las estadísticas');
      await radiography.locator('summary').click();
      check(errors.length === 0,
        width + 'px · sin errores de JavaScript', errors.slice(0, 3).join(' | '));
    } finally {
      await context.close();
    }
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
console.log('fallos: ' + fallos.length);
if (fallos.length) process.exit(1);
console.log('PASS workspace-ui');
