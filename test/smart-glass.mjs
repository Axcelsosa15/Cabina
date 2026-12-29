/* SMART GLASS · sistema único de panel en todo el proyecto (Redesign).
   §1 la capa existe, solo bajo Redesign, cero hex nuevo;
   §2 en varias pestañas las superficies comparten cristal/sólido:
      panel con blur, tarjetas repetidas sin blur, detalles sólidos;
   §3 contraste AA medido en claro, oscuro y calor oscuro;
   §4 suelos ≥44px/≥11px y sin desborde a 390px; Clásica intacta. */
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

const ini = html.indexOf('/* ══ SMART GLASS');
const finSidebar = html.indexOf('/* ══ SIDEBAR UI');
const fin = finSidebar > ini ? finSidebar : html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa smart glass existe en el último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok((capa.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length === 0, 'sin hex nuevo en la capa');
const selectores = [...capa.matchAll(/(^|\})\s*([^{}]+)\{/g)].map(m => m[2].trim())
  .filter(s => s && !s.startsWith('@'));
const fuera = selectores.flatMap(s => s.split(',').map(x => x.trim()))
  .filter(s => s && !s.includes('data-cabina-view="redesign"'));
ok(fuera.length === 0, 'smart glass solo bajo vista Redesign', fuera.join(' · ') || `${selectores.length} reglas`);
const superficies = ['section.panel', '.acct', '.cu-card', '.errcat', '.coach-card',
  '.insight-card', '.study-card', '.journal-entry', '.kpis>div', '.metric',
  '.chip', '.btn', '.sesbar', '.menu', '.cmd', 'table.t th',
  '.deck', '.study-stat', '.study-flash', '.study-searchrow', '.study-filter',
  '.study-tag', '.study-state', '.study-field input', '.jr-dia',
  '.cab-theme-art', '.section-tab:active', '.btn:disabled'];
const unificadas = superficies.filter(sel => capa.includes(sel));
ok(unificadas.length === superficies.length,
  `superficies unificadas en la capa (${unificadas.length}/${superficies.length})`,
  superficies.filter(sel => !capa.includes(sel)).join(' · ') || 'todas');
ok(capa.includes('--rd-glass-bg') && capa.includes('--rd-solid-bg')
  && capa.includes('backdrop-filter:none'),
  'cristal con variables únicas y blur solo donde rinde');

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
    { mode: 'light', view: 'redesign', rdBackground: 'aurora' }));
}, SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

const ir = async tab => {
  await pag.evaluate(t => { location.hash = '#' + t; }, tab);
  await quieto(pag); await pag.waitForTimeout(350);
};
/* Mide una superficie: fondo, borde, radio, blur y contraste de su texto
   contra el fondo compuesto sobre el fondo de página (aprox. honesta:
   el cristal se compone sobre --bg, no sobre la mancha más clara). */
const mide = sel => pag.evaluate(s => {
  const el = [...document.querySelectorAll(s)]
    .find(e => e.getBoundingClientRect().height > 0 && e.checkVisibility());
  if (!el) return null;
  const cs = getComputedStyle(el);
  const rgba = str => {
    const m = str.match(/[\d.]+/g); if (!m) return null;
    const nums = m.map(Number);
    return str.startsWith('color(')
      ? [...nums.slice(0, 3).map(v => v * 255), nums.length > 3 ? nums[3] : 1]
      : nums;
  };
  const fondoPagina = rgba(getComputedStyle(document.body).backgroundColor) || [255, 255, 255, 1];
  const bg = rgba(cs.backgroundColor);
  const compuesto = bg && bg.length > 3 && bg[3] < 1
    ? bg.slice(0, 3).map((v, i) => v * bg[3] + fondoPagina[i] * (1 - bg[3]))
    : (bg || [255, 255, 255]).slice(0, 3);
  const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const texto = rgba(cs.color).slice(0, 3);
  const x = lum(texto), y = lum(compuesto);
  return {
    bg: cs.backgroundColor, borde: cs.borderTopWidth + ' ' + cs.borderTopColor,
    radio: cs.borderTopLeftRadius,
    blur: cs.backdropFilter || cs.webkitBackdropFilter || '',
    contraste: (Math.max(x, y) + .05) / (Math.min(x, y) + .05),
    alto: el.getBoundingClientRect().height,
    fuente: parseFloat(cs.fontSize),
  };
}, sel);

for (const [tab, sels] of [
  ['cabina', ['section.panel', '.sesbar', '.tile', '.acct']],
  ['futuros', []],
  ['cuentas', ['.cu-card', '.kpis > div', '.traza-esc-card']],
  ['ajustes', ['.settings-page']],
]) {
  await ir(tab);
  for (const sel of sels) {
    const m = await mide(sel);
    if (!m) { ok(false, `${tab}: ${sel} presente para medir`); continue; }
    /* FASE 3 (F3-T7 · #69): en móvil el blur vive solo en el shell
       (.sesbar, topbar, dock, hojas); los paneles conservan el fondo de
       cristal SIN desenfoque. Antes esta suite exigía blur en cada panel
       y una vista apilaba 5+ capas simultáneas: ese es el presupuesto que
       la Fase 3 cerró y que test/fase3-blur.mjs mide (≤3 por vista). */
    const esShell = sel === '.sesbar';
    const esPanel = sel === 'section.panel' || sel === '.settings-page';
    ok(esShell ? m.blur.includes('blur') : !m.blur.includes('blur'),
      `${tab}: ${sel} ${esShell ? 'cristal con blur (shell)' : esPanel ? 'cristal sin blur (panel, presupuesto F3)' : 'cristal/sólido sin blur'}`, m.blur || 'sin blur');
    ok(/^[13]px/.test(m.borde) && parseFloat(m.radio) > 0,
      `${tab}: ${sel} borde luminoso y radio del sistema`, `${m.borde} · r=${m.radio}`);
    ok(m.contraste >= 4.5, `${tab}: ${sel} contraste AA`, m.contraste.toFixed(2));
  }
  const desborde = await pag.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(desborde <= 0, `${tab}: sin desborde a 390px`, `${desborde}px`);
}

/* Detalles sólidos y suelos en Cuentas (chips, botones, inputs). */
await ir('cuentas');
for (const sel of ['.chip', '.btn', '.traza-campo input']) {
  const m = await mide(sel);
  if (!m) { ok(false, `detalle sólido ${sel} presente`); continue; }
  ok(m.contraste >= 4.5, `detalle sólido ${sel} contraste AA`, m.contraste.toFixed(2));
  if (sel !== '.chip') ok(m.alto >= 43.99, /* subpíxel de rect */ `detalle sólido ${sel} ≥44px`, `${m.alto.toFixed(2)}px`);
  ok(m.fuente >= 11, `detalle sólido ${sel} texto ≥11px`, `${m.fuente}px`);
}
const kpiK = await mide('.kpis .k');
ok(kpiK && kpiK.fuente >= 11, 'micro-etiqueta kpi ≥11px en Redesign', kpiK && `${kpiK.fuente}px`);

/* Contraste en oscuro y calor oscuro sobre el panel. */
for (const [nombre, prefs] of [
  ['oscuro', { mode: 'dark', view: 'redesign', rdBackground: 'aurora' }],
  ['calor', { mode: 'light', view: 'redesign', rdBackground: 'calor' }],
]) {
  await pag.evaluate(p => localStorage.setItem('cabina-appearance:v1', JSON.stringify(p)), prefs);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await ir('cuentas');
  const m = await mide('section.panel');
  ok(m && m.contraste >= 4.5, `tema ${nombre}: panel contraste AA`, m && m.contraste.toFixed(2));
  const c = await mide('.cu-card');
  ok(c && c.contraste >= 4.5, `tema ${nombre}: tarjeta de cuenta contraste AA`, c && c.contraste.toFixed(2));
}

/* Pulido: deck = tira de navegación unificada; en Redesign su divisor
   y su título heredan los tokens del sistema (la hero oscura antigua
   es CSS muerto bajo la capa de navegación, no se resucita). */
await ir('cabina');
const deck = await pag.evaluate(() => {
  const d = document.querySelector('.tab[data-tab="cabina"] .deck');
  if (!d) return null;
  const tmp = document.createElement('div');
  tmp.style.color = 'var(--rd-text)';
  document.body.appendChild(tmp);
  const esperado = getComputedStyle(tmp).color;
  tmp.remove();
  const cs = getComputedStyle(d);
  const t = d.querySelector('.deck-t');
  return { fondo: cs.backgroundColor, radio: cs.borderTopLeftRadius,
    titulo: t ? parseFloat(getComputedStyle(t).fontSize) : 0,
    colorT: t ? getComputedStyle(t).color : '', esperado };
});
ok(deck && deck.fondo === 'rgba(0, 0, 0, 0)' && deck.radio === '0px',
  'deck: tira de navegación intacta (sin caja de cristal encima)',
  deck && `${deck.fondo} · r=${deck.radio}`);
ok(deck && deck.colorT === deck.esperado && deck.titulo >= 11,
  'deck: título con el token --rd-text y ≥11px',
  deck && `${deck.colorT} · ${deck.titulo}px`);

/* Pulido: Estudio — buscador sólido, filtros ≥44px/≥11px, stat cristal. */
await ir('estudio');
const busca = await mide('.study-searchrow');
ok(busca && !busca.blur.includes('blur') && parseFloat(busca.radio) > 0,
  'estudio: buscador sólido del sistema', busca && (busca.blur || 'sin blur'));
const filtro = await mide('.study-filter');
ok(filtro && filtro.alto >= 43.99, 'estudio: filtro ≥44px', filtro && `${filtro.alto.toFixed(2)}px`);
ok(filtro && filtro.fuente >= 11, 'estudio: filtro texto ≥11px', filtro && `${filtro.fuente}px`);
const tarjeta = await mide('.study-card');
ok(tarjeta && parseFloat(tarjeta.radio) > 0 && tarjeta.contraste >= 4.5,
  'estudio: tarjeta con radio del sistema y contraste AA',
  tarjeta && `r=${tarjeta.radio} · ${tarjeta.contraste.toFixed(2)}`);
const tag = await mide('.study-tag');
if (tag) ok(tag.fuente >= 11, 'estudio: etiqueta ≥11px', `${tag.fuente}px`);

/* Pulido: journal móvil — fila jr-cards con superficie del sistema. */
await ir('futuros');
const jr = await pag.evaluate(() => {
  const tr = [...document.querySelectorAll('#jrTable table.jr-cards tr[data-id]')]
    .find(e => e.getBoundingClientRect().height > 0);
  if (!tr) return null;
  const cs = getComputedStyle(tr);
  const dia = document.querySelector('#jrTable .jr-dia');
  return { bg: cs.backgroundColor, borde: cs.borderTopWidth,
    diaBg: dia ? getComputedStyle(dia).backgroundColor : '' };
});
ok(jr && jr.bg !== 'rgba(0, 0, 0, 0)' && jr.bg !== 'transparent',
  'journal móvil: fila jr-card con superficie del sistema', jr && jr.bg);
ok(jr && jr.diaBg !== 'rgba(0, 0, 0, 0)' && jr.diaBg !== 'transparent',
  'journal móvil: cabecera de día sólida', jr && jr.diaBg);

/* Pulido: preview de tema — marco del sistema, arte con su paleta. */
await ir('ajustes');
const prev = await pag.evaluate(() => {
  const art = document.querySelector('.cab-theme-card .cab-theme-art');
  if (!art) return null;
  return { arte: getComputedStyle(art).backgroundColor,
    radio: getComputedStyle(art).borderTopLeftRadius };
});
ok(prev && prev.arte === 'rgb(11, 11, 12)',
  'preview de tema: el arte conserva su paleta propia', prev && prev.arte);
ok(prev && parseFloat(prev.radio) > 0,
  'preview de tema: arte con radio del sistema', prev && `r=${prev.radio}`);
/* Al elegir una tarjeta, el anillo de selección es el del sistema. */
await pag.locator('.cab-theme-card').first().click();
await pag.waitForTimeout(250);
const anillo = await pag.evaluate(() => {
  const c = document.querySelector('.cab-theme-card:has(input:checked)');
  if (!c) return null;
  const tmp = document.createElement('div');
  tmp.style.border = '1px solid var(--rd-accent)';
  document.body.appendChild(tmp);
  const acento = getComputedStyle(tmp).borderTopColor;
  tmp.remove();
  const cs = getComputedStyle(c);
  return { borde: cs.borderTopColor, acento, sombra: cs.boxShadow };
});
ok(anillo && anillo.borde === anillo.acento && anillo.sombra !== 'none',
  'preview de tema: selección con acento y anillo del sistema',
  anillo && `${anillo.borde} · ${anillo.sombra.slice(0, 40)}`);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

/* Pulido: fluidez — la entrada de pestaña usa el token único de motion
   y el estado disabled es uniforme. */
await ir('cuentas');
const motion = await pag.evaluate(() => {
  const p = document.querySelector('.tab.active section.panel');
  if (!p) return null;
  const cs = getComputedStyle(p);
  const btn = document.querySelector('.tab.active .btn:not(:disabled)');
  let dis = null;
  if (btn) { btn.disabled = true; const b = getComputedStyle(btn);
    dis = { op: b.opacity, cur: b.cursor }; btn.disabled = false; }
  return { nombre: cs.animationName, dur: cs.animationDuration,
    ease: cs.animationTimingFunction, dis };
});
ok(motion && motion.nombre === 'rd-design-rise' && motion.dur === '0.18s',
  'fluidez: entrada de pestaña re-temporizada al token --rd-motion',
  motion && `${motion.nombre} · ${motion.dur}`);
ok(motion && motion.ease.includes('cubic-bezier(0.2, 0.8, 0.2, 1)'),
  'fluidez: easing único --rd-ease', motion && motion.ease);
ok(motion && motion.dis && motion.dis.op === '0.55' && motion.dis.cur === 'not-allowed',
  'estados: disabled uniforme (opacidad y cursor)',
  motion && motion.dis && `${motion.dis.op} · ${motion.dis.cur}`);

/* Pulido: prefers-reduced-motion apaga la entrada y el scroll suave. */
const ctxRM = await b.newContext({ viewport: { width: 390, height: 844 },
  hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
const pagRM = await ctxRM.newPage();
await pagRM.goto(BASE);
await pagRM.evaluate(t => {
  localStorage.setItem('cabina-mnq:v1', t);
  localStorage.setItem('cabina-appearance:v1', JSON.stringify(
    { mode: 'light', view: 'redesign', rdBackground: 'aurora' }));
}, SEMILLA);
await pagRM.reload();
await pagRM.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
const rm = await pagRM.evaluate(() => {
  const p = document.querySelector('.tab.active section.panel');
  return { anim: p ? getComputedStyle(p).animationName : 'sin panel',
    scroll: getComputedStyle(document.documentElement).scrollBehavior };
});
ok(rm.anim === 'none' && rm.scroll === 'auto',
  'fluidez: reduced-motion sin entrada ni scroll suave', `${rm.anim} · ${rm.scroll}`);
await ctxRM.close();

/* Clásica intacta: sin cristal en la tarjeta de cuenta. */
await pag.evaluate(() => localStorage.setItem('cabina-appearance:v1',
  JSON.stringify({ mode: 'light', view: 'clasica', rdBackground: 'calor' })));
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await ir('cuentas');
const clasica = await mide('.cu-card');
ok(clasica && !clasica.blur.includes('blur'), 'Clásica sin smart glass', clasica && (clasica.blur || 'sin blur'));
const calorClasica = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(calorClasica === 'none', 'calor no entra en Clásica', calorClasica);

ok(errores.length === 0, 'sin errores de página', errores.join(' · ') || 'ok');
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
