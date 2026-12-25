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
const fin = html.lastIndexOf('</style>');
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
  '.chip', '.btn', '.sesbar', '.menu', '.cmd', 'table.t th'];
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
    const esPanel = sel === 'section.panel' || sel === '.sesbar' || sel === '.settings-page';
    ok(esPanel ? m.blur.includes('blur') : !m.blur.includes('blur'),
      `${tab}: ${sel} ${esPanel ? 'cristal con blur' : 'cristal/sólido sin blur'}`, m.blur || 'sin blur');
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
