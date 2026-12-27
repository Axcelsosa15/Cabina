/* FASE 3 · PRESUPUESTO DE BLUR (plan v2 §9 Fase 3, F3-T7 · #69)
   La regla «cristal solo en el shell» se vuelve medible: en móvil
   (390×844) ninguna vista puede tener más de 3 capas simultáneas con
   backdrop-filter activo. Antes de la Fase 3, en Redesign cada
   section.panel desenfocaba, así que una vista con cinco paneles
   apilaba cinco capas. Se mide con los overlays cerrados, en las 16
   pestañas y en las dos vistas (Clásica no usa cristal: debe dar 0). */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { SEMILLA } from './espera.mjs';
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const TABS = ['cabina', 'futuros', 'calendario', 'diario', 'edge', 'estadisticas', 'correlaciones', 'insights', 'historial', 'estudio', 'playbook', 'cuentas', 'invest', 'ideas', 'calc', 'ajustes'];

async function pagina(view) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pag = await ctx.newPage();
  await pag.goto(BASE);
  await pag.evaluate(([s, v]) => {
    localStorage.setItem('cabina-mnq:v1', s);
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ view: v, theme: 'light', mode: 'light' }));
  }, [SEMILLA, view]);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  return [ctx, pag];
}

for (const view of ['redesign', 'clasica']) {
  const [ctx, pag] = await pagina(view);
  let peor = 0, detallePeor = '';
  for (const tab of TABS) {
    await pag.evaluate(t => { location.hash = t; }, tab);
    await pag.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, tab, { timeout: 5000 }).catch(() => {});
    await pag.waitForTimeout(120);
    const capas = await pag.evaluate(() => {
      const conBlur = [];
      document.querySelectorAll('body *').forEach(el => {
        const cs = getComputedStyle(el);
        const bf = cs.backdropFilter || cs.webkitBackdropFilter || 'none';
        if (bf === 'none') return;
        const r = el.getBoundingClientRect();
        if (r.width < 8 || r.height < 8 || cs.display === 'none' || cs.visibility === 'hidden') return;
        conBlur.push(el.id ? `#${el.id}` : el.className.split(' ')[0] || el.tagName);
      });
      return conBlur;
    });
    if (capas.length > peor) { peor = capas.length; detallePeor = `${tab}: ${capas.join(', ')}`; }
    ok(capas.length <= 3, `blur ${view}/${tab}: ≤3 capas simultáneas en móvil`, `${capas.length}${capas.length ? ' · ' + capas.join(', ') : ''}`);
  }
  console.log(`  · peor caso ${view}: ${peor} (${detallePeor})`);
  await ctx.close();
}
await b.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ fase3-blur todo verde');
process.exit(fallos.length ? 1 : 0);
