/* Pestañas con datos demo en móvil: sin desborde, controles ≥44px y sin
   texto <11px fuera de excepciones, en las 16 pestañas (auditoría UI/UX
   22 dic 2026, tercera tanda). Antes: sortth 16px, estcats 31px, seg 34px,
   subpestañas 35px, study-filter 40px, invest 41-42px, pdtog 11px.
   Cuarta tanda: en Operaciones el select de cuenta salía «todas las cuer…»
   (texto de 124,5px en 118px útiles a 390px); se mide el texto seleccionado
   contra el hueco real del select, porque en un <select> scrollWidth no
   delata el truncado. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { arrancada, quieto } from './espera.mjs';
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();
let fallos = 0;
const ok = (v, s) => { console.log(`  ${v ? '✅' : '❌'} ${s}`); if (!v) fallos++; };
const TABS = ['cabina', 'futuros', 'calendario', 'diario', 'edge', 'estadisticas',
  'correlaciones', 'insights', 'historial', 'estudio', 'playbook', 'cuentas',
  'invest', 'ideas', 'calc', 'ajustes'];
const EXC = ['tabbtn', 'study-kind', 'study-state', 'study-tag'];
try {
  for (const dark of [false, true]) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light' });
    await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
    if (dark) await ctx.addInitScript(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: 'dark', accent: 'default', custom: '#1d4ed8', atmosphere: 'noche' })));
    const p = await ctx.newPage();
    await p.goto(base);
    await arrancada(p, null);
    /* Navegación móvil real (Clásica): dock con cabina/futuros/edge/
       calendario + «Más» (cuentas/invest/estudio/ajustes); el resto vive
       en #sectionNav dentro de su sección padre (SECCIONES en app.js).
       La versión anterior buscaba todo en «Más» y se colgaba en diario. */
    const PADRE = { historial: 'futuros', diario: 'futuros', estadisticas: 'edge',
      correlaciones: 'edge', insights: 'edge', playbook: 'estudio', ideas: 'estudio', calc: 'estudio' };
    async function ir(tab) {
      const destino = PADRE[tab] || tab;
      if (await p.locator(`#tabnav [data-tab="${destino}"]`).isVisible().catch(() => false))
        await p.locator(`#tabnav [data-tab="${destino}"]`).click();
      else { await p.locator('#mobileMoreBtn').click(); await p.locator(`#mobileMoreOv [data-mobile-more-tab="${destino}"]`).click(); }
      await quieto(p);
      if (PADRE[tab]) {
        await p.locator(`#sectionNav [data-section-tab="${tab}"]`).click();
        await quieto(p);
      }
      await p.waitForTimeout(650); // la animación de entrada escala la pestaña
    }
    await ir('ajustes');
    await p.locator('#settingsTabPrefs').click();
    await p.locator('#demoToggle').click();
    await p.locator('#settingsDemoEnter').click();
    await quieto(p);
    const tabs = dark ? ['cabina', 'futuros', 'historial', 'edge', 'cuentas'] : TABS;
    for (const tab of tabs) {
      await ir(tab);
      const r = await p.evaluate((exc) => {
        const vis = e => { const b = e.getBoundingClientRect(), cs = getComputedStyle(e);
          return b.width > 0 && b.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
        const root = document.querySelector('.tab.active');
        const bajos = [], chicos = [];
        for (const e of root.querySelectorAll('*')) {
          if (!vis(e)) continue;
          if (e.matches('button, a[href], select, summary, input:not([type=checkbox]):not([type=radio]):not([type=hidden])')) {
            const h = e.getBoundingClientRect().height;
            if (h < 43.5) bajos.push(`${Math.round(h)}px ${e.tagName}.${String(e.className).split(' ')[0]} "${e.textContent.trim().slice(0, 16)}"`);
          }
          if ([...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) {
            const fs = parseFloat(getComputedStyle(e).fontSize);
            if (fs > 0 && fs < 11 && !exc.some(c => e.classList?.contains(c)) && !e.closest('.study-step'))
              chicos.push(`${fs}px ${e.tagName}.${String(e.className).split(' ')[0]}`);
          }
        }
        return { overflow: document.documentElement.scrollWidth - innerWidth, bajos, chicos };
      }, EXC);
      ok(r.overflow <= 1 && r.bajos.length === 0 && r.chicos.length === 0,
        `390px ${dark ? 'oscuro ' : ''}demo · ${tab}: sin desborde, controles ≥44px, texto ≥11px${r.bajos.length || r.chicos.length ? ' — ' + [...r.bajos, ...r.chicos].slice(0, 4).join(' · ') : ''}`);
      if (tab === 'futuros') {
        const s = await p.evaluate(() => {
          const mide = id => {
            const e = document.getElementById(id), cs = getComputedStyle(e);
            const texto = e.options[e.selectedIndex]?.textContent ?? '';
            const cv = document.createElement('canvas').getContext('2d');
            cv.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
            return { texto, textoPx: cv.measureText(texto).width,
              util: e.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) };
          };
          return { cuenta: mide('ftAcct'), periodo: mide('ftRange'),
            overflow: document.documentElement.scrollWidth - innerWidth };
        });
        ok(s.cuenta.textoPx <= s.cuenta.util && s.periodo.textoPx <= s.periodo.util && s.overflow <= 1,
          `390px ${dark ? 'oscuro ' : ''}demo · futuros: «${s.cuenta.texto}» cabe entero en el select de cuenta (${Math.round(s.cuenta.textoPx)}px de texto en ${Math.round(s.cuenta.util)}px útiles; período ${Math.round(s.periodo.textoPx)}/${Math.round(s.periodo.util)}px)`);
      }
    }
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}
if (fallos) process.exit(1);
