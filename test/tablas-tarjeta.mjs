/* REDESIGN PR4 · TABLAS A TARJETAS EN MÓVIL
   §1 capa PR4 en el último <style>, sin hex, suelos ≥11px;
   §2 390px demo claro/oscuro: Operaciones (jr-cards) e Historial
      (#histWrap) como tarjetas, sin desborde ni scroll horizontal,
      datos visibles, botones ≥44px;
   §3 1440px: ambas vuelven a tabla (display table/table-row). */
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
const ini = html.indexOf('REDESIGN PR4');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR4 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(/@media \(max-width: 700px\)/.test(capa), 'tarjetas solo bajo 700px');
ok(capa.includes('#histWrap') && capa.includes('jr-cards'), 'cubre Historial y Operaciones');
ok((capa.match(/var\(--rd-/g) || []).length >= 8, 'consume tokens --rd-*');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();

async function sesion(viewport, dark) {
  const ctx = await browser.newContext({ viewport, hasTouch: viewport.width < 700, isMobile: viewport.width < 700, colorScheme: dark ? 'dark' : 'light' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  if (dark) await ctx.addInitScript(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: 'dark', accent: 'default', custom: '#1d4ed8', atmosphere: 'noche' })));
  const p = await ctx.newPage();
  await p.goto(base);
  await arrancada(p, null);
  const ir = async tab => {
    if (await p.locator(`#tabnav [data-tab="${tab}"]`).isVisible().catch(() => false)) await p.locator(`#tabnav [data-tab="${tab}"]`).click();
    else await p.evaluate(t => { location.hash = '#' + t; }, tab);
    await quieto(p); await p.waitForTimeout(650);
  };
  await ir('ajustes');
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  return { ctx, p, ir };
}

const mide = p => p.evaluate(() => {
  const q = s => document.querySelector(s);
  const info = (wrapSel, rowSel) => {
    const wrap = q(wrapSel), row = q(rowSel);
    if (!wrap || !row) return null;
    const btns = [...wrap.querySelectorAll('tbody button')].filter(b => b.getBoundingClientRect().height > 0);
    return {
      display: getComputedStyle(row).display,
      tableDisplay: getComputedStyle(row.closest('table')).display,
      scrollH: wrap.scrollWidth - wrap.clientWidth,
      texto: row.textContent.replace(/\s+/g, ' ').trim().slice(0, 80),
      btnMin: btns.length ? Math.min(...btns.map(b => b.getBoundingClientRect().height)) : -1,
      radio: parseFloat(getComputedStyle(row).borderTopLeftRadius),
    };
  };
  return {
    ops: info('#jrTable', '#jrTable table.jr-cards tr[data-id]'),
    hist: info('#histWrap', '#histWrap table.t tr[data-date]'),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
});

for (const dark of [false, true]) {
  const { ctx, p, ir } = await sesion({ width: 390, height: 844 }, dark);
  await ir('futuros');
  let r = await mide(p);
  const t = dark ? 'oscuro' : 'claro';
  ok(r.ops && r.ops.display === 'grid' && r.ops.radio > 0, `390px ${t}: Operaciones es tarjeta`, r.ops && `${r.ops.display} radio ${r.ops.radio}px`);
  ok(r.ops && r.ops.scrollH <= 1 && r.overflow <= 1, `390px ${t}: Operaciones sin scroll horizontal ni desborde`, r.ops && `scroll ${r.ops.scrollH}px · doc ${r.overflow}px`);
  ok(r.ops && r.ops.texto.length > 10, `390px ${t}: Operaciones enseña datos`, r.ops && r.ops.texto);
  await ir('cabina');
  r = await mide(p);
  ok(r.hist && r.hist.display === 'grid' && r.hist.radio > 0, `390px ${t}: Historial es tarjeta`, r.hist && `${r.hist.display} radio ${r.hist.radio}px`);
  ok(r.hist && r.hist.scrollH <= 1 && r.overflow <= 1, `390px ${t}: Historial sin scroll horizontal ni desborde`, r.hist && `scroll ${r.hist.scrollH}px · doc ${r.overflow}px`);
  ok(r.hist && /\$|—/.test(r.hist.texto) && r.hist.texto.length > 10, `390px ${t}: Historial enseña datos`, r.hist && r.hist.texto);
  ok(r.hist && (r.hist.btnMin < 0 || r.hist.btnMin >= 43.5), `390px ${t}: botones Historial ≥44px`, r.hist && `${Math.round(r.hist.btnMin)}px`);
  await ctx.close();
}

{
  const { ctx, p, ir } = await sesion({ width: 1440, height: 900 }, false);
  await ir('futuros');
  let r = await mide(p);
  ok(r.ops && r.ops.tableDisplay === 'table' && r.ops.display === 'table-row', '1440px: Operaciones vuelve a tabla', r.ops && `${r.ops.tableDisplay}/${r.ops.display}`);
  await ir('cabina');
  r = await mide(p);
  ok(r.hist && r.hist.tableDisplay === 'table' && r.hist.display === 'table-row', '1440px: Historial vuelve a tabla', r.hist && `${r.hist.tableDisplay}/${r.hist.display}`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
