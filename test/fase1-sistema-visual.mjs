/* FASE 1 · SISTEMA VISUAL ÚNICO (reconstrucción, plan v2 §6–§8)
   §1 un solo bloque <style> con las escalas de tokens completas;
   §2 C4 eliminada: cero Geist en index.html / appearance.js / app.js;
   §3 tipografía: tabular global, cero con barra en mono, --rd-t-hero
      en uso, line-height solo desde token en la capa F1;
   §4 motor LCH: temas generados con AA medido (texto/UI) y tema
      Contraste a 7:1, generable desde (base, acento, suelo);
   §5 migración: una preferencia guardada ANTES de la fase abre igual
      después, y el diseño editable escribe tokens --rd-*;
   §6 foco unificado --rd-focus por teclado, distinto del activo. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const appearance = readFileSync(join(raiz, 'appearance.js'), 'utf8');
const appjs = readFileSync(join(raiz, 'app.js'), 'utf8');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? 'PASS' : 'FAIL'} ${t}${d ? '   ' + d : ''}`); if (!c) fallos.push(t); };

/* §1 · bloque único y escalas */
ok((html.match(/<style\b/g) || []).length === 1, 'un solo bloque <style>');
ok(html.includes('<style id="cabina-sistema-visual">'), 'el bloque único es cabina-sistema-visual');
const TOKENS = ['--rd-t-display', '--rd-t-hero', '--rd-t-th', '--rd-lh-display', '--rd-lh-dato', '--rd-lh-body',
  '--rd-sp-1', '--rd-sp-2', '--rd-sp-3', '--rd-sp-4', '--rd-sp-5', '--rd-sp-6',
  '--rd-radius-sheet', '--rd-radius-full', '--rd-shadow-0', '--rd-shadow-3',
  '--rd-z-sticky', '--rd-z-nav', '--rd-z-dock', '--rd-z-sheet', '--rd-z-modal', '--rd-z-toast',
  '--rd-motion-fast', '--rd-motion-base', '--rd-motion-slow', '--rd-ease-out',
  '--rd-bp-sm', '--rd-bp-md', '--rd-bp-lg', '--rd-focus'];
const faltan = TOKENS.filter(t => !new RegExp(t.replace(/[-]/g, '\\-') + '\\s*:').test(html));
ok(faltan.length === 0, 'escalas §6/§7 completas como tokens', faltan.join(' · ') || `${TOKENS.length} tokens`);

/* §2 · Geist fuera */
for (const [nombre, src] of [['index.html', html], ['appearance.js', appearance], ['app.js', appjs]])
  ok(!/Geist/.test(src), `cero Geist en ${nombre}`);

/* §3 · tipografía disciplinada */
ok(/body\s*\{\s*font-variant-numeric:\s*tabular-nums/.test(html), 'tabular-nums global en body (#71)');
ok(/"zero" 1/.test(html), 'cero con barra ("zero") en mono (#72)');
ok(/\.tile:first-child \.v[^{]*\{[^}]*font-size:\s*var\(--rd-t-hero\)/.test(html) || /lab-kpi:first-child \.v\s*\{[^}]*var\(--rd-t-hero\)/.test(html) || html.includes('font-size: var(--rd-t-hero)'), 'rol --rd-t-hero en uso (#74)');
const iniF1 = html.indexOf('FASE 1 · SISTEMA VISUAL ÚNICO');
const capaF1 = html.slice(iniF1, html.indexOf('</style>', iniF1));
ok(!/line-height:\s*[0-9]/.test(capaF1), 'line-height solo desde token en la capa F1 (#75)');

/* §4–§6 · navegador */
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const lum = c => { const x = c.map(v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; }); return .2126 * x[0] + .7152 * x[1] + .0722 * x[2]; };
const ratio = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };

const server = sirvePublicado(html);
await new Promise(r => server.listen(0, '127.0.0.1', r));
const url = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errores = [];
  page.on('pageerror', e => errores.push(e.message));
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForTimeout(600);

  const motor = await page.evaluate(() => window.CabinaTemas ? {
    temas: window.CabinaTemas.temas,
    gen45: window.CabinaTemas.generar('#14213d', '#ff6b5b', 4.5),
    gen7: window.CabinaTemas.generar('#14213d', '#ff6b5b', 7),
    oklch: window.CabinaTemas.oklch('#ff0000')
  } : null);
  ok(!!motor, 'motor LCH expuesto (window.CabinaTemas)');
  if (motor) {
    ok(Math.abs(motor.oklch.l - .62796) < .01 && Math.abs(motor.oklch.c - .25768) < .01, 'conversión OKLCH correcta (rojo puro)', JSON.stringify(motor.oklch));
    for (const [nombre, t] of Object.entries(motor.temas)) {
      const suelo = nombre === 'contraste' ? 7 : 4.5;
      for (const fondo of ['bg', 'surface', 'surface2']) for (const tinta of ['text', 'muted']) {
        const r = ratio(t[tinta], t[fondo]);
        console.log(`  INFO ratio ${nombre} ${tinta}/${fondo}: ${r.toFixed(2)}:1`);
        ok(r >= suelo, `${nombre}: ${tinta} sobre ${fondo} ≥ ${suelo}:1`, r.toFixed(2) + ':1');
      }
      const ra = ratio(t.accent, t.surface2);
      console.log(`  INFO ratio ${nombre} accent/surface2: ${ra.toFixed(2)}:1`);
      ok(ra >= 3, `${nombre}: acento (UI) sobre surface2 ≥ 3:1`, ra.toFixed(2) + ':1');
    }
    ok(ratio(motor.gen45.text, motor.gen45.surface2) >= 4.5, 'generar(base, acento, 4.5) cumple AA');
    ok(ratio(motor.gen7.text, motor.gen7.surface2) >= 7, 'generar(base, acento, 7) cumple 7:1');
  }

  /* §5 · migración de preferencia previa a la fase */
  const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx2.addInitScript(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify({
    mode: 'dark', accent: 'teal', custom: '#1d4ed8', atmosphere: 'forest', font: 'system', text: 'large',
    density: 'compact', view: 'redesign', rdAccent: 'dorado', rdGlass: 'fuerte', rdDensity: 'compacta', rdMotion: 'reducido', rdBackground: 'aurora'
  })));
  const p2 = await ctx2.newPage();
  await p2.goto(url, { waitUntil: 'domcontentloaded' });
  await p2.waitForTimeout(600);
  const mig = await p2.evaluate(() => {
    const r = document.documentElement, cs = getComputedStyle(r);
    return { tema: r.dataset.cabinaVisualTheme, rdAccent: r.dataset.rdAccent, rdGlass: r.dataset.rdGlass,
      motion: cs.getPropertyValue('--rd-motion-fast').trim(), densidad: cs.getPropertyValue('--rd-density-panel').trim(),
      contrasteRadio: !!document.querySelector('input[name="cabAtmosphere"][value="contraste"]') };
  });
  ok(mig.tema === 'forest' && mig.rdAccent === 'dorado' && mig.rdGlass === 'fuerte', 'preferencia previa abre igual (tema/acento/cristal)', JSON.stringify(mig));
  ok(mig.motion === '0ms', 'diseño editable escribe token de motion (--rd-motion-fast=0ms)', mig.motion);
  ok(mig.densidad === '12px', 'diseño editable escribe token de densidad (--rd-density-panel=12px)', mig.densidad);
  ok(mig.contrasteRadio, 'tema Contraste seleccionable en Ajustes');

  /* tema Contraste aplicado */
  const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  await ctx3.addInitScript(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify({ atmosphere: 'contraste' })));
  const p3 = await ctx3.newPage();
  await p3.goto(url, { waitUntil: 'domcontentloaded' });
  await p3.waitForTimeout(600);
  const con = await p3.evaluate(() => ({ tema: document.documentElement.dataset.cabinaVisualTheme, bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() }));
  ok(con.tema === 'contraste' && con.bg === '#000000', 'tema Contraste aplicado (bg #000000)', JSON.stringify(con));

  /* §6 · foco por teclado */
  await page.bringToFront();
  let foco = null;
  for (let i = 0; i < 14 && !foco; i++) {
    await page.keyboard.press('Tab');
    foco = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const cs = getComputedStyle(el);
      return cs.outlineStyle === 'solid' && parseFloat(cs.outlineWidth) >= 2 ? { tag: el.tagName, cls: el.className && el.className.baseVal !== undefined ? '' : String(el.className).slice(0, 40), sombra: cs.boxShadow } : null;
    });
  }
  ok(!!foco, 'foco visible unificado por teclado (outline 2px + anillo)', foco ? JSON.stringify(foco) : 'sin foco visible en 14 Tabs');
  const activo = await page.evaluate(() => {
    const el = document.querySelector('.tabbtn.active');
    if (!el) return null;
    const cs = getComputedStyle(el);
    return { outline: cs.outlineStyle, bg: cs.backgroundColor };
  });
  ok(!activo || activo.outline === 'none', 'foco ≠ activo: la pestaña activa sin foco no lleva anillo', activo ? JSON.stringify(activo) : 'sin .tabbtn.active');
  ok(errores.length === 0, 'sin errores JS', errores.join(' | '));
} finally {
  await browser.close();
  server.close();
}
console.log(fallos.length ? `\n${fallos.length} fallos` : '\nfase1-sistema-visual OK');
process.exit(fallos.length ? 1 : 0);
