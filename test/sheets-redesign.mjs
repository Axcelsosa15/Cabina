/* REDESIGN PR8 · ESCALA Z + SHEETS/MODALES UNIFICADOS
   §1 capa PR8 en el último <style>, sin hex, escala --rd-z-* completa y
      aplicada a nav/dock/sheet/modal/lightbox/toast;
   §2 demo 390px claro/oscuro × Clásica/Redesign: orden z medido
      nav<dock<sheet<modal<lightbox<toast, sheet Más y modal rápido
      abiertos de verdad sobre el dock, presentación unificada
      (radio/sombra/borde), contraste ≥4.5:1, sin desborde. */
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
const ini = html.indexOf('REDESIGN PR8');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR8 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
for (const t of ['--rd-z-sticky', '--rd-z-nav', '--rd-z-dock', '--rd-z-sheet', '--rd-z-modal', '--rd-z-lightbox', '--rd-z-toast'])
  ok(capa.includes(t + ':'), `define ${t}`);
for (const sel of ['.tabnav', '#mobileMoreOv', '.ov', '.study-modal', '.view-prefs', '.lightbox', '.papelera', '.break-notice', '.mobile-more-sheet'])
  ok(capa.includes(sel), `cubre ${sel}`);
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
  await p.evaluate(() => { location.hash = '#ajustes'; });
  await quieto(p); await p.waitForTimeout(500);
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  return { ctx, p };
}

for (const dark of [false, true]) for (const view of ['clasica', 'redesign']) {
  const { ctx, p } = await sesion(dark, view);
  const tag = `${dark ? 'oscuro' : 'claro'}/${view}`;
  const z = await p.evaluate(() => {
    const gz = s => { const e = document.querySelector(s); return e ? parseInt(getComputedStyle(e).zIndex) : NaN; };
    return { nav: gz('#navGroupBar'), dock: gz('#tabnav'), sheet: gz('#mobileMoreOv'),
      modal: gz('#quickOv'), lightbox: gz('.lightbox'), toast: gz('#breakNotice') };
  });
  ok(z.nav < z.dock && z.dock < z.sheet && z.sheet < z.modal && z.modal < z.lightbox && z.lightbox < z.toast,
    `${tag}: orden z nav<dock<sheet<modal<lightbox<toast`, JSON.stringify(z));
  /* Sheet Más abierto de verdad sobre el dock */
  await p.evaluate(() => { location.hash = '#cabina'; });
  await quieto(p); await p.waitForTimeout(400);
  const mas = p.locator('#mobileMoreBtn');
  if (await mas.isVisible().catch(() => false)) {
    await mas.click(); await p.waitForTimeout(400);
    const m = await p.evaluate(() => {
      const sh = document.querySelector('.mobile-more-sheet');
      const r = sh.getBoundingClientRect(), cs = getComputedStyle(sh);
      const encima = document.elementFromPoint(r.left + r.width / 2, r.top + 30);
      return { visible: r.height > 0, dentro: sh.contains(encima), radio: parseFloat(cs.borderTopLeftRadius),
        sombra: cs.boxShadow !== 'none', desborde: document.documentElement.scrollWidth - innerWidth };
    });
    ok(m.visible && m.dentro, `${tag}: sheet Más visible y encima del dock`);
    ok(m.radio >= 12 && m.sombra, `${tag}: sheet con radio y sombra unificados`, `${m.radio}px`);
    ok(m.desborde <= 0, `${tag}: sin desborde con sheet abierto`, `${m.desborde}px`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  } else ok(view === 'redesign', `${tag}: sin botón Más (dock por flujo)`);
  /* Modal rápido abierto de verdad */
  await p.locator('#quickBtn').click(); await p.waitForTimeout(500);
  const q = await p.evaluate(() => {
    const ov = document.querySelector('#quickOv'), qk = ov.querySelector('.qk');
    const r = qk.getBoundingClientRect(), cs = getComputedStyle(qk);
    const lum = rgb => { const [a, b, c] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number)
      .map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; });
      return .2126 * a + .7152 * b + .0722 * c; };
    const [x, y] = [lum(cs.color), lum(cs.backgroundColor)].sort((a, b) => b - a);
    const btn = qk.querySelector('button');
    return { abierto: getComputedStyle(ov).display !== 'none' && r.height > 0,
      contraste: (x + .05) / (y + .05), btnH: btn ? btn.getBoundingClientRect().height : 0,
      desborde: document.documentElement.scrollWidth - innerWidth };
  });
  ok(q.abierto, `${tag}: modal rápido abierto sobre dock/sheet`);
  ok(q.contraste >= 4.5, `${tag}: contraste modal ≥4.5:1`, q.contraste.toFixed(2));
  ok(q.btnH >= 44, `${tag}: botón modal ≥44px`, `${Math.round(q.btnH)}px`);
  ok(q.desborde <= 0, `${tag}: sin desborde con modal abierto`, `${q.desborde}px`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
