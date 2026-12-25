/* REDESIGN PR6 · ESTADOS HONESTOS ÚNICOS
   §1 capa PR6 en el último <style>, sin hex, suelos ≥11px, cubre vacío,
      demo, avisos con acción, banners, alertas y error/sin conexión;
   §2 demo 390px claro/oscuro × Clásica/Redesign: demobar real visible con
      acción ≥44px y contraste ≥4.5:1, vacío real (.vacio/.empty/.lab-empty)
      con patrón de tarjeta, y presentación de error de sync medida sobre
      #saveState/#footerStore con la clase .nosave que pone app.js
      (conflicto/backend/sin conexión/cargando comparten esa clase).
      Sin desborde en ningún caso. */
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
const ini = html.indexOf('REDESIGN PR6');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR6 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
for (const sel of ['.vacio', '.empty', '.lab-empty', '.study-empty', '.demobar', '.cuentabar',
  '.closed-banner', '.preview-alert', '.settings-alert', '.save-state.nosave', '#footerStore.nosave'])
  ok(capa.includes(sel), `cubre ${sel}`);
ok((capa.match(/var\(--rd-/g) || []).length >= 15, 'consume tokens --rd-*');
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

const mide = p => p.evaluate(() => {
  const vis = e => e && e.getBoundingClientRect().height > 0 && getComputedStyle(e).display !== 'none';
  const lum = rgb => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number)
      .map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
    return .2126 * r + .7152 * g + .0722 * b;
  };
  const contraste = e => {
    if (!e) return -1;
    /* Compone los fondos con alfa (soft) sobre sus ancestros hasta uno opaco. */
    const capas = []; let n = e;
    while (n) {
      const c = getComputedStyle(n).backgroundColor.match(/[\d.]+/g)?.map(Number);
      if (c && (c[3] ?? 1) > 0) capas.push(c);
      if (c && (c[3] ?? 1) >= 1) break;
      n = n.parentElement;
    }
    let bg = [255, 255, 255];
    for (const c of capas.reverse()) { const a = c[3] ?? 1; bg = bg.map((v, i) => c[i] * a + v * (1 - a)); }
    const [a, b] = [lum(getComputedStyle(e).color), lum(`rgb(${bg.join(',')})`)].sort((x, y) => y - x);
    return (a + .05) / (b + .05);
  };
  const demo = document.querySelector('#demoBar');
  const demoBtn = demo?.querySelector('.editbtn');
  const vacio = [...document.querySelectorAll('.vacio, .empty, .lab-empty, .study-empty')].find(vis);
  const cs = vacio ? getComputedStyle(vacio) : null;
  /* La clase .nosave es la que app.js pone en conflicto, backend
     incompatible, sesión caducada, sin guardar, sin conexión, pendientes
     y cargando datos; se aplica aquí solo para medir su presentación. */
  const ss = document.querySelector('#saveState');
  const fs = document.querySelector('#footerStore');
  ss.classList.add('nosave'); fs.classList.add('nosave');
  const r = {
    demoVis: vis(demo), demoBtnH: demoBtn ? demoBtn.getBoundingClientRect().height : -1,
    demoContraste: contraste(demo?.querySelector('span')), demoFs: demo ? parseFloat(getComputedStyle(demo).fontSize) : -1,
    vacioCls: vacio?.className || '', vacioBorde: cs?.borderTopStyle || '',
    vacioRadio: cs ? parseFloat(cs.borderTopLeftRadius) : -1,
    vacioFs: cs ? parseFloat(cs.fontSize) : -1, vacioContraste: contraste(vacio),
    ssContraste: contraste(ss), ssFs: parseFloat(getComputedStyle(ss).fontSize),
    fsContraste: contraste(fs), fsFs: parseFloat(getComputedStyle(fs).fontSize),
    overflow: document.documentElement.scrollWidth - innerWidth,
  };
  ss.classList.remove('nosave'); fs.classList.remove('nosave');
  return r;
});

for (const dark of [false, true]) for (const view of ['clasica', 'redesign']) {
  const { ctx, p, ir } = await sesion(dark, view);
  const t = `${dark ? 'oscuro' : 'claro'}/${view}`;
  await ir('cabina');
  const r = await mide(p);
  ok(r.demoVis && r.demoBtnH >= 44, `390px ${t}: demobar real visible, acción ≥44px`, `${Math.round(r.demoBtnH)}px`);
  ok(r.demoFs >= 11 && r.demoContraste >= 4.5, `390px ${t}: demo legible ≥11px y contraste ≥4.5:1`,
    `${r.demoFs}px · ${r.demoContraste.toFixed(2)}`);
  ok(r.vacioCls && r.vacioBorde === 'dashed' && r.vacioRadio > 0, `390px ${t}: vacío real con patrón único`,
    `.${r.vacioCls} · borde ${r.vacioBorde} · radio ${r.vacioRadio}px`);
  ok(r.vacioFs >= 11 && r.vacioContraste >= 4.5, `390px ${t}: vacío legible y contraste ≥4.5:1`,
    `${r.vacioFs}px · ${r.vacioContraste.toFixed(2)}`);
  ok(r.ssFs >= 11 && r.ssContraste >= 4.5 && r.fsFs >= 11 && r.fsContraste >= 4.5,
    `390px ${t}: error/sin conexión (.nosave) legible y contraste ≥4.5:1`,
    `rótulo ${r.ssFs}px/${r.ssContraste.toFixed(2)} · pie ${r.fsFs}px/${r.fsContraste.toFixed(2)}`);
  ok(r.overflow <= 1, `390px ${t}: sin desborde`, `${r.overflow}px`);
  await ctx.close();
}

await browser.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
