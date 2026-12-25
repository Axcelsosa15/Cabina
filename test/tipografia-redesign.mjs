/* REDESIGN PR2 · TIPOGRAFÍA Y DENSIDAD
   Verifica la capa PR2 al final del último <style>:
   §1 escala modular --rd-t-* 11/12.5/14/16/20/28 declarada y aplicada;
   §2 tabular-nums en datos (tile/KPI/reloj/tablas/inputs numéricos);
   §3 densidad compact/comfortable conmuta vía body[data-density]
      (mecanismo existente de appearance.js) y cambia el aire medido;
   §4 suelos en claro y oscuro móvil: texto ≥11px en la capa y
      objetivo táctil ≥44px también en densidad compacta. */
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

const ini = html.indexOf('REDESIGN PR2');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR2 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');

const ESCALA = { '--rd-t-xs': '11px', '--rd-t-sm': '12.5px', '--rd-t-md': '14px',
  '--rd-t-lg': '16px', '--rd-t-xl': '20px', '--rd-t-2xl': '28px' };
for (const [token, valor] of Object.entries(ESCALA)) {
  ok(new RegExp(`${token}:\\s*${valor.replace('.', '\\.')}`).test(capa),
    `escala ${token} = ${valor}`);
  ok((capa.match(new RegExp(`var\\(${token}\\)`, 'g')) || []).length >= 1,
    `${token} se aplica en la capa`);
}
ok(/font-variant-numeric:\s*tabular-nums/.test(capa), 'tabular-nums declarado en la capa');
for (const sel of ['.tile .v', '.kpis .v', '.clock .time', 'table td']) {
  ok(capa.includes(sel), `tabular cubre ${sel}`);
}
ok(/body\[data-density="compact"\]/.test(capa), 'densidad compacta definida');
ok(/body\[data-density="comfortable"\]/.test(capa), 'densidad cómoda definida');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const pag = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
await pag.goto(BASE);
await pag.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

for (const tema of ['claro', 'oscuro']) {
  if (tema === 'oscuro') await pag.evaluate(() => document.documentElement.setAttribute('data-cabina-theme', 'dark'));
  const r = await pag.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const escala = ['--rd-t-xs','--rd-t-sm','--rd-t-md','--rd-t-lg','--rd-t-xl','--rd-t-2xl']
      .map(n => cs.getPropertyValue(n).trim());
    const tile = document.querySelector('.tile .v, .lab-kpi .v, .kpis .v');
    const reloj = document.querySelector('.clock .time');
    const btn = [...document.querySelectorAll('.btn')].find(el => el.getBoundingClientRect().height > 0);
    const panelBody = document.querySelector('.panel .body');
    const aire = () => panelBody ? parseFloat(getComputedStyle(panelBody).paddingTop) : -1;
    document.body.dataset.density = 'compact';
    const aireCompacta = aire();
    const btnCompacta = btn ? btn.getBoundingClientRect().height : 0;
    document.body.dataset.density = 'comfortable';
    const aireComoda = aire();
    document.body.dataset.density = 'balanced';
    return { escala,
      tabularTile: tile ? getComputedStyle(tile).fontVariantNumeric : 'sin tile',
      tabularReloj: reloj ? getComputedStyle(reloj).fontVariantNumeric : 'sin reloj',
      aireCompacta, aireComoda, btnCompacta,
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(r.escala.join('/') === '11px/12.5px/14px/16px/20px/28px',
    `tema ${tema}: escala resuelve 11/12.5/14/16/20/28`, r.escala.join('/'));
  ok(/tabular-nums/.test(r.tabularTile), `tema ${tema}: KPI tabular`, r.tabularTile);
  ok(/tabular-nums/.test(r.tabularReloj), `tema ${tema}: reloj tabular`, r.tabularReloj);
  ok(r.aireComoda > r.aireCompacta && r.aireCompacta > 0,
    `tema ${tema}: densidad conmuta el aire`, `compacta ${r.aireCompacta}px · cómoda ${r.aireComoda}px`);
  ok(r.btnCompacta >= 44, `tema ${tema}: botón ≥44px en compacta`, `${Math.round(r.btnCompacta)}px`);
  ok(r.overflow <= 1, `tema ${tema}: sin desborde a 390px`, `${r.overflow}px`);
}
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
