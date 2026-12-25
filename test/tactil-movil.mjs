/* Área táctil móvil: botones y checklist se tocan con el dedo, no con pinzas.
   Auditoría UI/UX 22 dic 2026: en 390px había controles de 32-40px y
   checkboxes de 18-23px en el flujo diario. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { arrancada } from './espera.mjs';
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
let fallos = 0;
const ok = (v, s) => { console.log(`  ${v ? '✅' : '❌'} ${s}`); if (!v) fallos++; };
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${srv.address().port}/`) ? r.continue() : r.abort());
  const p = await ctx.newPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await arrancada(p, null);
  const altos = await p.evaluate(() => {
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    const sel = '.btn, .editbtn, .seschip, .icon';
    return [...document.querySelectorAll(sel)].filter(vis).map(e => Math.round(e.getBoundingClientRect().height));
  });
  ok(altos.length > 0 && altos.every(h => h >= 44), `390px · botones visibles ≥44px (mínimo ${Math.min(...altos)}px, ${altos.length} controles)`);
  const checks = await p.evaluate(() => {
    const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
    return [...document.querySelectorAll('.check input[type="checkbox"]')].filter(vis)
      .map(e => Math.round(e.getBoundingClientRect().width));
  });
  ok(checks.every(w => w >= 24), `390px · checkboxes del checklist ≥24px (${checks.length} visibles)`);
  ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), '390px · no desborda la página');
} finally {
  await browser.close();
  srv.close();
}
if (fallos) process.exit(1);
