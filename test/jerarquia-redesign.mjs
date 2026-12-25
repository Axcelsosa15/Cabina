/* REDESIGN PR5 · JERARQUÍA HÉROE / CONTEXTO / ACCIÓN
   §1 capa PR5 en el último <style>, sin hex, suelos ≥11px;
   §2 demo 390px claro/oscuro × Clásica/Redesign en Inicio, Operaciones,
      Analítica y Cuentas: héroe (--rd-t-2xl) > contexto (--rd-t-lg),
      título de pantalla dominante, acción primaria ≥44px, contraste
      ≥4.5:1 de héroe y contexto, sin desborde. */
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
const ini = html.indexOf('REDESIGN PR5');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR5 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(capa.includes('.deck-t') && capa.includes(':first-child') && capa.includes('.btn.primary'),
  'cubre título, héroe y acción primaria');
ok((capa.match(/var\(--rd-/g) || []).length >= 10, 'consume tokens --rd-*');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();

async function sesion(dark, view) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: dark ? 'dark' : 'light' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await ctx.addInitScript(([d, v]) => localStorage.setItem('cabina-appearance:v1',
    JSON.stringify({ mode: d ? 'dark' : 'light', accent: 'default', custom: '#1d4ed8', atmosphere: d ? 'noche' : 'default', view: v })), [dark, view]);
  const p = await ctx.newPage();
  await p.goto(base);
  await arrancada(p, null);
  const ir = async tab => { await p.evaluate(t => { location.hash = '#' + t; }, tab); await quieto(p); await p.waitForTimeout(500); };
  await ir('ajustes');
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  return { ctx, p, ir };
}

const mide = (p, tab) => p.evaluate(t => {
  const root = document.querySelector(`.tab[data-tab="${t}"]`);
  const vis = e => e && e.getBoundingClientRect().height > 0;
  const grupo = root.querySelector('.tiles, .kpis, .lab-kpis');
  const hero = grupo?.querySelector(':scope > :first-child .v');
  const ctxV = grupo?.querySelector(':scope > :nth-child(2) .v');
  const ctxLab = grupo?.querySelector(':scope > :nth-child(2) .lab, :scope > :nth-child(2) .k');
  const deck = root.querySelector('.deck-t');
  const primary = [...root.querySelectorAll('.btn.primary')].find(vis);
  const lum = rgb => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number)
      .map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const contraste = e => {
    if (!e) return -1;
    let bg = getComputedStyle(e).backgroundColor, n = e;
    while ((bg === 'transparent' || /rgba\(0, 0, 0, 0\)/.test(bg)) && n.parentElement) { n = n.parentElement; bg = getComputedStyle(n).backgroundColor; }
    const [a, b] = [lum(getComputedStyle(e).color), lum(bg)].sort((x, y) => y - x);
    return (a + .05) / (b + .05);
  };
  const fs = e => e ? parseFloat(getComputedStyle(e).fontSize) : -1;
  return {
    heroFs: fs(hero), ctxFs: fs(ctxV), deckFs: fs(deck),
    heroTxt: hero?.textContent.replace(/\s+/g, ' ').trim().slice(0, 30),
    primaryH: primary ? primary.getBoundingClientRect().height : -1,
    heroContraste: contraste(hero), ctxContraste: contraste(ctxLab),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
}, tab);

for (const dark of [false, true]) for (const view of ['clasica', 'redesign']) {
  const { ctx, p, ir } = await sesion(dark, view);
  const t = `${dark ? 'oscuro' : 'claro'}/${view}`;
  for (const tab of ['cabina', 'futuros', 'cuentas']) {
    await ir(tab);
    const r = await mide(p, tab);
    ok(r.heroFs >= 27 && r.ctxFs > 0 && r.heroFs > r.ctxFs, `390px ${t} ${tab}: héroe domina al contexto`,
      `héroe ${r.heroFs}px «${r.heroTxt}» · contexto ${r.ctxFs}px`);
    ok(r.deckFs >= 27, `390px ${t} ${tab}: título de pantalla dominante`, `${r.deckFs}px`);
    ok(r.heroContraste >= 4.5 && r.ctxContraste >= 4.5, `390px ${t} ${tab}: contraste ≥4.5:1`,
      `héroe ${r.heroContraste.toFixed(2)} · contexto ${r.ctxContraste.toFixed(2)}`);
    ok(r.overflow <= 1, `390px ${t} ${tab}: sin desborde`, `${r.overflow}px`);
    if (tab !== 'cuentas') ok(r.primaryH >= 44, `390px ${t} ${tab}: acción primaria ≥44px`, `${Math.round(r.primaryH)}px`);
  }
  await ir('edge');
  const r = await mide(p, 'edge');
  ok(r.deckFs >= 27 && r.primaryH >= 44 && r.overflow <= 1, `390px ${t} edge: título, acción y sin desborde`,
    `título ${r.deckFs}px · primaria ${Math.round(r.primaryH)}px · desborde ${r.overflow}px`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
