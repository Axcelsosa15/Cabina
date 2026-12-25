/* Suelo tipográfico: texto legible mínimo 11px desktop / 11.5px móvil.
   Auditoría UI/UX 22 dic 2026: Inicio tenía .rst a 9.5px y secciones del
   sidebar a 10px en desktop, meta de 10.5px en móvil. Excepciones densas
   explícitas: badges de Estudio, contador de pestaña y navegación móvil
   de solo icono (font-size 0). */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { arrancada } from './espera.mjs';
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const browser = await chromium.launch();
let fallos = 0;
const ok = (v, s) => { console.log(`  ${v ? '✅' : '❌'} ${s}`); if (!v) fallos++; };
const EXCEPCIONES = ['tabbtn', 'study-kind', 'study-state', 'study-tag'];
async function mide(vp) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 700, isMobile: vp.width < 700 });
  await ctx.route('**/*', r => r.request().url().startsWith(`http://127.0.0.1:${srv.address().port}/`) ? r.continue() : r.abort());
  const p = await ctx.newPage();
  await p.goto(`http://127.0.0.1:${srv.address().port}/`);
  await arrancada(p, null);
  const r = await p.evaluate((exc) => {
    const chicos = [];
    for (const e of document.querySelectorAll('body *')) {
      if (![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
      const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
      if (!b.width || !b.height || cs.visibility === 'hidden' || cs.display === 'none') continue;
      const fs = parseFloat(cs.fontSize);
      if (fs > 0 && fs < 11 && !exc.some(c => e.classList?.contains(c))) chicos.push(`${fs}px ${e.tagName}.${e.className} "${e.textContent.trim().slice(0, 24)}"`);
    }
    return { chicos, overflow: document.documentElement.scrollWidth - innerWidth };
  }, EXCEPCIONES);
  await ctx.close();
  return r;
}
try {
  const movil = await mide({ width: 390, height: 844 });
  ok(movil.chicos.length === 0, `390px · sin texto visible <11px fuera de excepciones (${movil.chicos.slice(0, 3).join(' · ') || 'ninguno'})`);
  ok(movil.overflow <= 1, '390px · no desborda la página');
  const desk = await mide({ width: 1440, height: 900 });
  ok(desk.chicos.length === 0, `1440px · sin texto visible <11px fuera de excepciones (${desk.chicos.slice(0, 3).join(' · ') || 'ninguno'})`);
  ok(desk.overflow <= 1, '1440px · no desborda la página');
} finally {
  await browser.close();
  srv.close();
}
if (fallos) process.exit(1);
