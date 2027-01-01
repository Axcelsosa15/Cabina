/* DETALLE · esquinas con luz y sólidos con acabado.
   Pasada de detalle sobre el sistema UNIFICADO (#226): no es un
   sistema nuevo, son derivados de los mismos tokens --rd-*.
   §1 los tokens de detalle existen y nacen de los del sistema
      (--rd-solid-shadow abre con --rd-edge-light; el gradiente y el
      brillo nacen de --rd-glass-edge y --rd-accent);
   §2 la capa de detalle no introduce hex, ni blur, ni radios: toda
      sombra es var(--rd-*) y los radios son los de la escala;
   §3 Smart Glass aplica el acabado a los sólidos (gradiente tonal +
      sombra completa) y la capa reparte glint/anillo/velo/padding;
   §4 en vivo a 390px: padding único de tarjeta medido en tres
      pantallas, glint en cuenta/KPI, anillo en diálogo, velo en
      encabezado de panel, contraste AA, suelos, sin desborde en las
      seis pantallas, Clásica sin detalle y reduced-motion apagado. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { SEMILLA, quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');

/* ── §1 · tokens de detalle, derivados del sistema ────────────────── */
for (const t of ['--rd-solid-grad', '--rd-solid-shadow', '--rd-solid-shadow-press',
  '--rd-corner-glint', '--rd-sheet-shadow', '--rd-head-sheen']) {
  ok(new RegExp(t.replace(/-/g, '\\-') + '\\s*:').test(html), `token de detalle ${t}`);
}
const defSolid = html.match(/--rd-solid-shadow:([^;]+);/);
ok(defSolid && defSolid[1].trim().startsWith('var(--rd-edge-light)'),
  '--rd-solid-shadow abre con --rd-edge-light (la luz de esquina es del sistema)',
  defSolid && defSolid[1].trim().slice(0, 40));
const defGrad = html.match(/--rd-solid-grad:([\s\S]+?);/);
ok(defGrad && defGrad[1].includes('var(--rd-glass-edge)'),
  '--rd-solid-grad nace de --rd-glass-edge: responde al cristal editable');
const defGlint = html.match(/--rd-corner-glint:([\s\S]+?);/);
ok(defGlint && defGlint[1].includes('var(--rd-accent)'),
  '--rd-corner-glint nace de --rd-accent: responde al acento editable');

/* ── §2 · la capa de detalle no trae hex, blur ni radios ──────────── */
const iniTok = html.indexOf('Detalle de esquinas y acabado sólido');
const finTok = html.indexOf('/* Cristal con blur', iniTok);
const zonaTok = html.slice(iniTok, finTok);
ok(iniTok > 0 && !/#[0-9a-fA-F]{3,8}\b/.test(zonaTok),
  'tokens de detalle: cero hex nuevo');
const ini = html.indexOf('DETALLE · esquinas con luz');
/* FASE 3: la capa del kit (F3) cierra ahora el <style>; la disciplina de
   esta suite manda sobre la capa DETALLE, así que su corte termina donde
   empieza la capa siguiente. Antes el corte llegaba a </style> porque
   DETALLE era la última capa: el invariante no cambia, cambia el límite. */
const finF3 = html.indexOf('FASE 3 · KIT', ini);
const fin = finF3 > 0 ? finF3 : html.indexOf('</style>', ini);
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(ini > 0, 'la capa DETALLE existe al final del último <style>');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(capa), 'capa DETALLE: cero hex nuevo');
ok(!capa.includes('blur(') && !capa.includes('backdrop-filter'),
  'capa DETALLE: cero blur nuevo (el detalle no cuesta rendimiento)');
ok(!/border-radius\s*:/.test(capa),
  'capa DETALLE: ningún radio declarado; mandan los de la escala unificada');
const sombras = [...capa.matchAll(/box-shadow:\s*([^;]+);/g)].map(m => m[1].trim());
ok(sombras.length > 0 && sombras.every(v => v.startsWith('var(--rd-')),
  'capa DETALLE: toda sombra es un token --rd-*', sombras.join(' · ').slice(0, 80));

/* ── §3 · reparto del detalle por zona ────────────────────────────── */
ok(html.includes('box-shadow:var(--rd-solid-shadow)'),
  'Smart Glass: sólidos principales con la sombra completa del sistema');
ok(html.includes('background-image:var(--rd-solid-grad)'),
  'Smart Glass: sólidos con el gradiente tonal');
ok(/\.acct,\s*html\[data-cabina-view="redesign"\] \.cu-card\{\s*background-image:var\(--rd-corner-glint\)/.test(capa),
  'esquinas: brillo de acento en tarjetas de cuenta (.acct/.cu-card)');
ok(capa.includes('background-image:var(--rd-corner-glint),var(--rd-solid-grad)'),
  'esquinas: el KPI suma brillo + gradiente, no los cambia');
ok(capa.includes('box-shadow:var(--rd-sheet-shadow) !important'),
  'esquinas: hojas/diálogos con --rd-sheet-shadow (anillo luminoso)');
ok(capa.includes('background-image:var(--rd-head-sheen)'),
  'encabezados de panel con el velo de luz --rd-head-sheen');
ok(capa.includes('padding:var(--rd-space-3) var(--rd-space-4)'),
  'pulido: un solo padding de tarjeta de contenido (--rd-space-3 × --rd-space-4)');
ok(capa.includes('box-shadow:var(--rd-solid-shadow-press)'),
  'sólidos tocables: sombra de pulsado --rd-solid-shadow-press');

/* ── §4 · en vivo a 390px ─────────────────────────────────────────── */
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pag = await ctx.newPage();
const errores = [];
pag.on('pageerror', e => errores.push(e.message));
await pag.goto(BASE);
await pag.evaluate(t => {
  localStorage.setItem('cabina-mnq:v1', t);
  localStorage.setItem('cabina-appearance:v1', JSON.stringify(
    { mode: 'dark', view: 'redesign', rdBackground: 'aurora' }));
}, SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
const ir = async tab => {
  await pag.evaluate(t => { location.hash = '#' + t; }, tab);
  await quieto(pag); await pag.waitForTimeout(300);
};
const visible = sel => pag.evaluate(s => {
  const el = [...document.querySelectorAll('.tab.active ' + s)]
    .find(e => e.getBoundingClientRect().height > 0 && e.checkVisibility());
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { pad: cs.padding, bgImg: cs.backgroundImage, sombra: cs.boxShadow,
    alto: el.getBoundingClientRect().height, fuente: parseFloat(cs.fontSize) };
}, sel);
const contrasteDe = sel => pag.evaluate(s => {
  const el = [...document.querySelectorAll('.tab.active ' + s)]
    .find(e => e.getBoundingClientRect().height > 0 && e.checkVisibility());
  if (!el) return null;
  const cs = getComputedStyle(el);
  const rgba = str => { const m = str.match(/[\d.]+/g); if (!m) return null;
    const n = m.map(Number);
    return str.startsWith('color(') ? [...n.slice(0, 3).map(v => v * 255), n.length > 3 ? n[3] : 1] : n; };
  const fp = rgba(getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1];
  const bg = rgba(cs.backgroundColor);
  const comp = bg && bg.length > 3 && bg[3] < 1
    ? bg.slice(0, 3).map((v, i) => v * bg[3] + fp[i] * (1 - bg[3])) : (bg || [255, 255, 255]).slice(0, 3);
  const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const tx = rgba(cs.color).slice(0, 3);
  const x = lum(tx), y = lum(comp);
  return (Math.max(x, y) + .05) / (Math.min(x, y) + .05);
}, sel);

for (const tab of ['cabina', 'futuros', 'estadisticas', 'cuentas', 'calc', 'ajustes']) {
  await ir(tab);
  const des = await pag.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(des <= 0, `${tab}: sin desborde a 390px con el detalle`, `${des}px`);
}
await ir('cabina');
const tile = await visible('.tile');
ok(tile && tile.pad === '12px 16px', 'Inicio: .tile con el padding único 12×16', tile && tile.pad);
const labkpi = await visible('.lab-kpi');
ok(labkpi && labkpi.pad === '12px 16px', 'Inicio: .lab-kpi con el mismo padding', labkpi && labkpi.pad);
const coach = await visible('.coach-card');
ok(coach && coach.pad === '12px 16px', 'Inicio: .coach-card alineada (antes 14×16 por regla con ID)', coach && coach.pad);
await ir('cuentas');
const cu = await visible('.cu-card');
ok(cu && cu.pad === '12px 16px', 'Cuentas: .cu-card con el padding único', cu && cu.pad);
ok(cu && cu.bgImg.includes('radial-gradient'),
  'Cuentas: brillo de esquina (radial) en la tarjeta de cuenta', cu && cu.bgImg.slice(0, 40));
const kpis = await pag.evaluate(() => [...document.querySelectorAll('.tab.active .kpis>div')]
  .filter(e => e.checkVisibility()).map(e => { const cs = getComputedStyle(e);
    return { bgImg: cs.backgroundImage, sombra: cs.boxShadow }; }));
ok(kpis.length >= 2, 'Cuentas: grupo KPI medible', `${kpis.length} celdas`);
ok(kpis[1] && kpis[1].bgImg.includes('radial-gradient') && kpis[1].bgImg.includes('linear-gradient'),
  'KPI sólido: brillo de esquina + gradiente tonal a la vez');
ok(kpis[1] && kpis[1].sombra.includes('inset') && kpis[1].sombra.split(',').length >= 3,
  'KPI sólido: sombra completa (luz superior + filete inferior + tarjeta)',
  kpis[1] && kpis[1].sombra.slice(0, 60));
ok(kpis[0] && kpis[0].sombra.includes('3px'),
  'KPI héroe: conserva su filete de acento de 3px (PR5, deliberado)');
const head = await pag.evaluate(() => {
  const el = document.querySelector('.tab.active section.panel>header');
  return el ? getComputedStyle(el).backgroundImage : null;
});
ok(head && head.includes('linear-gradient'),
  'encabezado de panel con el velo de luz superior', head && head.slice(0, 40));
const dlg = await pag.evaluate(() => {
  const el = document.querySelector('.study-dialog') || document.querySelector('.modal-card');
  return el ? getComputedStyle(el).boxShadow : null;
});
ok(dlg && dlg.includes('0px 0px 0px 1px'),
  'diálogo: anillo fino luminoso de 1px sobre su sombra', dlg && dlg.slice(-40));
const btn = await visible('.btn');
ok(btn && btn.alto >= 43.99, 'suelo táctil: botón ≥44px con el acabado', btn && `${btn.alto.toFixed(1)}px`);
const chip = await visible('.chip');
ok(chip && chip.fuente >= 11, 'suelo tipográfico: chip ≥11px', chip && `${chip.fuente}px`);
const cKpi = await contrasteDe('.kpis>div');
ok(cKpi && cKpi >= 4.5, 'KPI sólido: contraste AA del texto tras el gradiente', cKpi && cKpi.toFixed(2));

/* El detalle responde al cristal editable: suave contra fuerte
   cambia el gradiente medido (nace de --rd-glass-edge). */
const gradEn = async g => {
  await pag.evaluate(v => document.documentElement.setAttribute('data-rd-glass', v), g);
  await pag.waitForTimeout(120);
  const m = await visible('.kpis>div');
  return m && m.bgImg;
};
const gSuave = await gradEn('suave');
const gFuerte = await gradEn('fuerte');
ok(gSuave && gFuerte && gSuave !== gFuerte && gFuerte.includes('linear-gradient'),
  'el acabado sólido responde al cristal editable (suave ≠ fuerte)');
await pag.evaluate(() => document.documentElement.removeAttribute('data-rd-glass'));

/* Contraste AA en claro sobre panel y KPI. */
await pag.evaluate(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify(
  { mode: 'light', view: 'redesign', rdBackground: 'aurora' })));
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await ir('cuentas');
const cPanel = await contrasteDe('section.panel');
ok(cPanel && cPanel >= 4.5, 'tema claro: panel contraste AA con el velo', cPanel && cPanel.toFixed(2));
const cKpiClaro = await contrasteDe('.kpis>div');
ok(cKpiClaro && cKpiClaro >= 4.5, 'tema claro: KPI sólido contraste AA', cKpiClaro && cKpiClaro.toFixed(2));

/* Clásica intacta: sin brillo ni gradiente de detalle. */
await pag.evaluate(() => localStorage.setItem('cabina-appearance:v1', JSON.stringify(
  { mode: 'dark', view: 'clasica', rdBackground: 'aurora' })));
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await ir('cuentas');
const cuClasica = await visible('.cu-card');
ok(cuClasica && cuClasica.bgImg === 'none', 'Clásica: .cu-card sin brillo de esquina (vista intacta)',
  cuClasica && cuClasica.bgImg);
ok(errores.length === 0, 'sin errores de página', errores.join(' · ') || 'ok');

/* Reduced-motion: las transiciones nuevas también se apagan. */
const ctxRM = await b.newContext({ viewport: { width: 390, height: 844 },
  hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
const pagRM = await ctxRM.newPage();
await pagRM.goto(BASE);
await pagRM.evaluate(t => {
  localStorage.setItem('cabina-mnq:v1', t);
  localStorage.setItem('cabina-appearance:v1', JSON.stringify(
    { mode: 'dark', view: 'redesign', rdBackground: 'aurora' }));
}, SEMILLA);
await pagRM.reload();
await pagRM.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
const rm = await pagRM.evaluate(() => {
  const el = document.querySelector('.seg') || document.querySelector('.section-tab');
  return el ? getComputedStyle(el).transitionDuration : 'sin control';
});
ok(rm === '0s', 'reduced-motion: transición de .seg/.section-tab apagada', rm);
await ctxRM.close();
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
