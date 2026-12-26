/* REDESIGN PR7 · BREAKPOINTS ÚNICOS + CONTAINER QUERIES
   §1 capa PR7 en el último <style>: escala --rd-bp-* 700/1024/1280,
      todo @media de la capa usa solo literales de la escala, container
      query rd-panel presente, sin hex, ningún font-size < 11px;
   §2 demo claro/oscuro × Clásica/Redesign a 360/390/700/768/1024/1440
      en Inicio, Analítica y Cuentas: sin desborde de página ni recorte
      visible (fuera de contenedores con scroll propio), y la rejilla
      .tiles responde al panel: 2 columnas en móvil, 3 a 700px de
      viewport (antes 2 de 312px), 4 en escritorio. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { arrancada, quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const ini = html.indexOf('REDESIGN PR7');
const fin = html.indexOf('REDESIGN PR8');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR7 existe dentro del último <style>');
const capa = html.slice(html.lastIndexOf('/*', ini), fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(capa.includes('--rd-bp-sm: 700px') && capa.includes('--rd-bp-md: 1024px') && capa.includes('--rd-bp-lg: 1280px'),
  'escala única declarada 700/1024/1280');
const literales = [...capa.matchAll(/@media[^{]*?(\d+(?:\.\d+)?)px/g)].map(m => +m[1]);
ok(literales.length > 0 && literales.every(v => [700, 701, 1024, 1280].includes(v)),
  'todo @media de la capa usa solo la escala', literales.join(' · ') || 'sin @media');
ok(capa.includes('@container rd-panel') && capa.includes(':has(> .tiles)'),
  'container query sobre el panel con rejilla');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();
const ANCHOS = [360, 390, 700, 768, 1024, 1440];

async function sesion(dark, view) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 900 }, colorScheme: dark ? 'dark' : 'light' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await ctx.addInitScript(([d, v]) => localStorage.setItem('cabina-appearance:v1',
    JSON.stringify({ mode: d ? 'dark' : 'light', accent: 'default', custom: '#1d4ed8', atmosphere: d ? 'noche' : 'default', view: v })), [dark, view]);
  const p = await ctx.newPage();
  await p.goto(base);
  await arrancada(p, null);
  const ir = async tab => { await p.evaluate(t => { location.hash = '#' + t; }, tab); await quieto(p); await p.waitForTimeout(400); };
  await ir('ajustes');
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  return { ctx, p, ir };
}

const mide = (p, tab) => p.evaluate(t => {
  const root = document.querySelector(`.tab[data-tab="${t}"]`);
  let recorte = 0, peor = '';
  for (const e of root.querySelectorAll('*')) {
    const b = e.getBoundingClientRect();
    if (b.width > 0 && b.right > innerWidth + 1 && getComputedStyle(e).position !== 'fixed') {
      let n = e.parentElement, scroll = false;
      while (n && n !== root) {
        const ox = getComputedStyle(n).overflowX;
        if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') { scroll = true; break; }
        n = n.parentElement;
      }
      if (!scroll) { recorte++; if (!peor) peor = e.className.toString().slice(0, 40) + ' r=' + Math.round(b.right); }
    }
  }
  const tiles = root.querySelector('.tiles');
  const cols = tiles && tiles.getBoundingClientRect().height > 0
    ? getComputedStyle(tiles).gridTemplateColumns.split(' ').length : -1;
  const tileW = tiles?.children[0] ? Math.round(tiles.children[0].getBoundingClientRect().width) : -1;
  return { overflow: document.documentElement.scrollWidth - innerWidth, recorte, peor, cols, tileW };
}, tab);

for (const dark of [false, true]) for (const view of ['clasica', 'redesign']) {
  const { ctx, p, ir } = await sesion(dark, view);
  const t = `${dark ? 'oscuro' : 'claro'}/${view}`;
  for (const tab of ['cabina', 'edge', 'cuentas']) {
    await ir(tab);
    for (const w of ANCHOS) {
      await p.setViewportSize({ width: w, height: 900 });
      await p.waitForTimeout(130);
      const r = await mide(p, tab);
      ok(r.overflow <= 1 && r.recorte === 0, `${w}px ${t} ${tab}: sin desborde ni recorte visible`,
        `desborde ${r.overflow}px · recorte ${r.recorte}${r.peor ? ' ' + r.peor : ''}`);
      if (tab === 'cabina') {
        if (w <= 390) ok(r.cols === 2, `${w}px ${t} cabina: .tiles en 2 columnas`, `${r.cols} columnas · tile ${r.tileW}px`);
        else if (w === 700) ok(r.cols === 3 && r.tileW < 260, `${w}px ${t} cabina: .tiles en 3 columnas (antes 2 de 312px)`, `${r.cols} columnas · tile ${r.tileW}px`);
        else ok(r.cols >= 3 && r.tileW >= 130 && r.tileW <= 280, `${w}px ${t} cabina: .tiles responde al panel, tile sano`, `${r.cols} columnas · tile ${r.tileW}px`);
      }
    }
  }
  await ctx.close();
}

await browser.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
