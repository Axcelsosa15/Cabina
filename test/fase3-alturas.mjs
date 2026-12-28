/* FASE 3 · T31 AUDITOR DE ALTURAS DE VACÍOS (plan v2 §9 Fase 3, F3-T4)
   Todo estado vacío sale del patrón K10: altura acotada, guía breve y
   CTA dentro de la caja. Este auditor recorre las 16 pestañas con la
   cuenta recién abierta (sin semilla: el primer arranque de un
   desconocido) y mide cada vacío visible (.vacio del helper, .ui-empty,
   p.empty): ninguno puede superar el presupuesto de 240px, y si trae
   botón, el botón vive dentro de la caja del vacío. El caso que lo
   destapó: Cuentas enseñaba una tarjeta altísima casi vacía con solo
   «Sin cuentas registradas» (síntoma S7). */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const PRESUPUESTO = 240;
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const TABS = ['cabina', 'futuros', 'calendario', 'diario', 'edge', 'estadisticas', 'correlaciones', 'insights', 'historial', 'estudio', 'playbook', 'cuentas', 'invest', 'ideas', 'calc', 'ajustes'];

const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
const pag = await ctx.newPage();
await pag.goto(BASE);
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
/* Bienvenida/guía inicial fuera: el auditor mide vacíos, no el tour. */
await pag.evaluate(() => {
  document.querySelectorAll('.ov.open, .modal.open, [role="dialog"]').forEach(el => {
    const btn = el.querySelector('[data-close], .x, button');
    if (btn && /saltar|omitir|empezar|entendido|cerrar/i.test(btn.textContent || '')) btn.click();
  });
});

let totalVacios = 0;
const porTab = {};
for (const tab of TABS) {
  await pag.evaluate(t => { location.hash = t; }, tab);
  await pag.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, tab, { timeout: 5000 }).catch(() => {});
  await pag.waitForTimeout(150);
  const med = await pag.evaluate(() => {
    const vis = el => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; };
    return [...document.querySelectorAll('.tab.active .vacio, .tab.active .ui-empty, .tab.active p.empty')]
      .filter(vis)
      .map(el => {
        const r = el.getBoundingClientRect();
        const btn = el.querySelector('button, a.btn');
        const br = btn ? btn.getBoundingClientRect() : null;
        return { h: Math.round(r.height), txt: (el.textContent || '').trim().slice(0, 42),
          ctaDentro: !br || (br.top >= r.top - 1 && br.bottom <= r.bottom + 1) };
      });
  });
  porTab[tab] = med;
  totalVacios += med.length;
  const mal = med.filter(m => m.h > PRESUPUESTO || !m.ctaDentro);
  ok(mal.length === 0, `T31 ${tab}: ${med.length} vacío(s) dentro del presupuesto de ${PRESUPUESTO}px`,
    mal.length ? JSON.stringify(mal) : (med.length ? `máx ${Math.max(...med.map(m => m.h))}px` : 'sin vacíos visibles'));
}
ok(totalVacios >= 6, 'T31: el auditor encontró vacíos que medir en el primer arranque', `${totalVacios} en 16 pestañas`);
const cuentas = porTab.cuentas || [];
ok(cuentas.length > 0 && cuentas.every(m => m.h <= PRESUPUESTO),
  'T31/S7: el vacío de Cuentas ya no es una tarjeta altísima', JSON.stringify(cuentas.map(m => m.h)));
await ctx.close();
await b.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ fase3-alturas todo verde');
process.exit(fallos.length ? 1 : 0);
