/* Navegación Bitácora × Cabina · rutas nuevas, alias de hash y journal en Operaciones. */
import { chromium } from 'playwright';
import { arrancada, quieto, SEMILLA } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const errs = [];

const tabs = ['cabina', 'futuros', 'calendario', 'diario', 'edge', 'estadisticas', 'correlaciones', 'insights'];
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1400, height: 1000 } });
const page = await ctx.newPage();
page.on('pageerror', e => errs.push(e.message));

await page.addInitScript(`try{localStorage.setItem('cabina-mnq:v1', ${JSON.stringify(SEMILLA)});}catch(e){}`);
await page.goto('file://' + process.cwd() + '/../index.html');
await arrancada(page, '.tabbtn');

for (const tab of tabs) {
  await page.evaluate(t => document.querySelector('#tabnav .tabbtn[data-tab="' + t + '"]').click(), tab);
  await quieto(page);
  const active = await page.evaluate(() => document.querySelector('.tab.active')?.dataset.tab);
  ok(active === tab, `tab ${tab} activo`, active);
}

await page.evaluate(() => { location.hash = 'analitica'; });
await quieto(page);
ok(await page.evaluate(() => document.querySelector('.tab.active')?.dataset.tab === 'edge'), 'hash #analitica → Analítica (edge)');

await page.evaluate(() => { location.hash = 'operaciones'; });
await quieto(page);
const ops = await page.evaluate(() => ({
  tab: document.querySelector('.tab.active')?.dataset.tab,
  view: document.querySelector('.ftview.active')?.dataset?.v,
  rows: document.querySelectorAll('#jrTable tbody tr[data-id]').length,
  q: !!document.querySelector('#ftQ'),
}));
ok(ops.tab === 'futuros', 'hash #operaciones → pestaña Operaciones (futuros)', ops.tab);
ok(ops.view === 'diario', 'Operaciones abre en la tabla (diario)', ops.view);
ok(ops.rows > 0, 'la tabla del journal tiene filas', String(ops.rows));
ok(ops.q, 'hay búsqueda global en Operaciones');

ok(errs.length === 0, 'sin errores JS', errs.join(' | ') || 'ninguno');
await ctx.close();
await b.close();

console.log(fallos.length ? `\nFAIL bitacora-nav · ${fallos.length} fallos` : '\nPASS bitacora-nav · ' + (tabs.length + 5) + ' comprobaciones');
process.exitCode = fallos.length ? 1 : 0;