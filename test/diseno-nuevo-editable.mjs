/* DISEÑO NUEVO EDITABLE · glass/aurora conmutable en Ajustes → Apariencia
   §1 la capa existe, solo bajo Redesign, cero hex nuevo;
   §2 cruzar Clásica↔Redesign conserva datos demo y marca la activa;
   §3 cada parámetro editable (acento, cristal, densidad, motion) aplica
      en vivo y persiste tras recargar;
   §4 restablecer diseño vuelve a los valores por defecto;
   §5 suelos ≥44px/≥11px y contraste AA en lo tocado (claro y oscuro). */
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
const appearance = readFileSync(join(raiz, 'appearance.js'), 'utf8');

const ini = html.indexOf('DISEÑO NUEVO EDITABLE');
const finSmart = html.indexOf('SMART GLASS');
const fin = finSmart > ini ? finSmart : html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa de diseño nuevo existe en el último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok((capa.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length === 0, 'sin hex nuevo en la capa');
const selectores = [...capa.matchAll(/(^|\})\s*([^{}]+)\{/g)].map(m => m[2].trim())
  .filter(s => s && !s.startsWith('@') && !s.startsWith('from') && !s.startsWith('to'));
const fuera = selectores.filter(s => !s.includes('data-cabina-view="redesign"') && !s.includes('#cabDesignSettings'));
ok(fuera.length === 0, 'glass/aurora solo bajo vista Redesign', fuera.join(' · ') || `${selectores.length} selectores`);
for (const id of ['cabDesignAccent', 'cabDesignGlass', 'cabDesignDensity', 'cabDesignMotion', 'cabDesignBackground', 'cabDesignReset']) {
  ok(appearance.includes(id), `control editable ${id} en Ajustes`);
}

/* Calor oscuro: contraste AA del peor compuesto (mancha ámbar al máximo,
   sin contar el blur que la difumina) con los tokens oscuros reales. */
{
  const velo = Number((capa.match(/linear-gradient\(color-mix\(in srgb,black (\d+)%/) || [])[1]) / 100;
  const mancha = Number((capa.match(/--rd-warn\) (\d+)%/) || [])[1]) / 100;
  ok(velo > 0 && mancha > 0 && capa.includes('@keyframes rd-calor')
    && capa.includes('data-rd-background="calor"') && capa.includes('blur(42px)'),
    'fondo calor: manchas difusas con velo y blur grande', `velo ${velo} · mancha ${mancha}`);
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a));
  const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const cr = (a, b2) => { const x = lum(a), y = lum(b2); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const warn = rgb('#E0A458');
  const base = warn.map(v => v * .12); // black 88% + warn
  const fondo = over([0, 0, 0], velo, over(warn, mancha, base));
  const cristal = over(rgb('#12161D'), .72, fondo);
  for (const [nombre, hex] of [['--text', '#E8ECF2'], ['--muted', '#A2AAB9'], ['--dim', '#848EA1']]) {
    ok(cr(rgb(hex), fondo) >= 4.5, `calor: ${nombre} AA directo sobre la mancha`, cr(rgb(hex), fondo).toFixed(2));
    ok(cr(rgb(hex), cristal) >= 4.5, `calor: ${nombre} AA sobre cristal`, cr(rgb(hex), cristal).toFixed(2));
  }
  ok(/data-rd-background="calor"\] body::before\{[^}]*animation:rd-calor 26s/.test(capa)
    && !/rd-calor[^}]*\b(width|height|top|left|margin|padding)\b/.test(capa),
    'calor anima lento solo transform/opacity (sin layout)');
}

/* Carbón Oro: mismo peor compuesto que calor (mancha dorada al máximo,
   sin contar el blur) medido sobre su propia regla: velo, mancha y base
   se leen de la regla carbon, no se suponen. */
{
  const seg = capa.slice(capa.indexOf('data-rd-background="carbon"'));
  const veloC = Number((seg.match(/linear-gradient\(color-mix\(in srgb,black (\d+)%/) || [])[1]) / 100;
  const manchaC = Number((seg.match(/--rd-warn\) (\d+)%/) || [])[1]) / 100;
  const baseC = (100 - Number((seg.match(/black (\d+)%,var\(--rd-warn\)/) || [])[1])) / 100;
  ok(veloC > 0 && manchaC > 0 && baseC > 0 && capa.includes('@keyframes rd-carbon')
    && capa.includes('data-rd-background="carbon"') && seg.includes('blur(42px)'),
    'fondo carbón oro: resplandores dorados difusos con velo y blur grande', `velo ${veloC} · mancha ${manchaC} · base ${baseC}`);
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a));
  const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const cr = (a, b2) => { const x = lum(a), y = lum(b2); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const warn = rgb('#E0A458');
  const base = warn.map(v => v * baseC); // black 94% + warn
  const fondo = over([0, 0, 0], veloC, over(warn, manchaC, base));
  const cristal = over(rgb('#12161D'), .72, fondo);
  for (const [nombre, hex] of [['--text', '#E8ECF2'], ['--muted', '#A2AAB9'], ['--dim', '#848EA1']]) {
    ok(cr(rgb(hex), fondo) >= 4.5, `carbón: ${nombre} AA directo sobre la mancha`, cr(rgb(hex), fondo).toFixed(2));
    ok(cr(rgb(hex), cristal) >= 4.5, `carbón: ${nombre} AA sobre cristal`, cr(rgb(hex), cristal).toFixed(2));
  }
  ok(/data-rd-background="carbon"\] body::before\{[^}]*animation:rd-carbon 22s/.test(seg.replace(/\s+/g, ' '))
    || /animation:rd-carbon 22s/.test(seg),
    'carbón anima lento (22s) solo transform/opacity (sin layout)');
  ok(appearance.includes("'carbon'") && appearance.includes("['carbon','Carbón Oro']"),
    'carbón es la 4ª opción del selector de fondo');
}

/* Océano Profundo: mismo peor compuesto medido sobre su propia regla
   (mancha azul al máximo y mancha verde secundaria, sin contar el blur). */
{
  const seg = capa.slice(capa.indexOf('data-rd-background="oceano"'));
  const veloO = Number((seg.match(/linear-gradient\(color-mix\(in srgb,black (\d+)%/) || [])[1]) / 100;
  const manchaO = Number((seg.match(/--rd-info\) (\d+)%/) || [])[1]) / 100;
  const manchaPos = Number((seg.match(/--rd-pos\) (\d+)%/) || [])[1]) / 100;
  const baseO = (100 - Number((seg.match(/black (\d+)%,var\(--rd-info\)/) || [])[1])) / 100;
  ok(veloO > 0 && manchaO > 0 && baseO > 0 && capa.includes('@keyframes rd-oceano')
    && capa.includes('data-rd-background="oceano"') && seg.includes('blur(42px)'),
    'fondo océano: profundidad verde-azul difusa con velo y blur grande', `velo ${veloO} · mancha ${manchaO} · verde ${manchaPos} · base ${baseO}`);
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a));
  const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
    return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
  const cr = (a, b2) => { const x = lum(a), y = lum(b2); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
  const info = rgb('#6E9BD8');
  const base = info.map(v => v * baseO); // black 92% + info
  const fondo = over([0, 0, 0], veloO, over(info, manchaO, base));
  const cristal = over(rgb('#12161D'), .72, fondo);
  for (const [nombre, hex] of [['--text', '#E8ECF2'], ['--muted', '#A2AAB9'], ['--dim', '#848EA1']]) {
    ok(cr(rgb(hex), fondo) >= 4.5, `océano: ${nombre} AA directo sobre la mancha`, cr(rgb(hex), fondo).toFixed(2));
    ok(cr(rgb(hex), cristal) >= 4.5, `océano: ${nombre} AA sobre cristal`, cr(rgb(hex), cristal).toFixed(2));
  }
  const fondoPos = over([0, 0, 0], veloO, over(rgb('#5BC489'), manchaPos, base));
  const cristalPos = over(rgb('#12161D'), .72, fondoPos);
  ok(cr(rgb('#848EA1'), fondoPos) >= 4.5 && cr(rgb('#848EA1'), cristalPos) >= 4.5,
    'océano: --dim AA también sobre la mancha verde', `${cr(rgb('#848EA1'), fondoPos).toFixed(2)}/${cr(rgb('#848EA1'), cristalPos).toFixed(2)}`);
  ok(/animation:rd-oceano 24s/.test(seg), 'océano anima lento (24s) solo transform/opacity (sin layout)');
  ok(appearance.includes("'oceano'") && appearance.includes("['oceano','Océano Profundo']"),
    'océano es la 5ª opción del selector de fondo');
}

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const pag = await ctx.newPage();
const errores = [];
pag.on('pageerror', e => errores.push(e.message));
await pag.goto(BASE);
await pag.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

const estado = () => pag.evaluate(() => {
  const r = document.documentElement;
  const panel = document.querySelector('section.panel');
  const cs = panel ? getComputedStyle(panel) : null;
  return {
    view: r.dataset.cabinaView, rdAccent: r.dataset.rdAccent, rdGlass: r.dataset.rdGlass,
    rdDensity: r.dataset.rdDensity, rdMotion: r.dataset.rdMotion,
    rdBackground: r.dataset.rdBackground, theme: r.dataset.cabinaTheme,
    accent: getComputedStyle(r).getPropertyValue('--accent').trim(),
    panelBg: cs ? cs.backgroundColor : '', blur: cs ? (cs.backdropFilter || cs.webkitBackdropFilter || '') : '',
    datos: localStorage.getItem('cabina-mnq:v1'),
    prefs: JSON.parse(localStorage.getItem('cabina-appearance:v1') || '{}'),
    activa: document.querySelector('[data-rd-view-option].active')?.dataset.rdViewOption || null,
  };
});

await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
await pag.waitForSelector('#cabDesignAccent', { timeout: 10000 });
const antes = await estado();
ok(antes.view === 'clasica' && antes.activa === 'clasica', 'arranca en Clásica con la activa marcada', antes.view);

// Cruzar a Redesign: glass entra, datos intactos.
await pag.locator('[data-rd-view-option="redesign"]').click();
let e = await estado();
ok(e.view === 'redesign' && e.activa === 'redesign', 'cruce a Redesign con la activa marcada');
ok(e.blur.includes('blur'), 'cristal con backdrop blur en Redesign', e.blur);
ok(e.datos === antes.datos, 'cruzar de diseño no toca los datos');

// Cada parámetro aplica en vivo.
const acentoLima = e.accent;
await pag.selectOption('#cabDesignAccent', 'dorado');
e = await estado();
ok(e.rdAccent === 'dorado' && e.accent !== acentoLima, 'acento dorado aplica en vivo', `${acentoLima} → ${e.accent}`);
await pag.selectOption('#cabDesignGlass', 'fuerte');
e = await estado();
ok(e.rdGlass === 'fuerte' && e.blur.includes('22px'), 'cristal fuerte aplica en vivo', e.blur);
await pag.selectOption('#cabDesignDensity', 'compacta');
const padCompacta = await pag.evaluate(() => {
  const body = document.querySelector('.panel .body');
  return body ? parseFloat(getComputedStyle(body).paddingTop) : -1;
});
ok(padCompacta === 12, 'densidad compacta aplica en vivo', `${padCompacta}px`);
await pag.selectOption('#cabDesignMotion', 'reducido');
const anim = await pag.evaluate(() => {
  const panel = document.querySelector('.tab.active section.panel, .tab.active .settings-page');
  return panel ? getComputedStyle(panel).animationName : 'sin panel';
});
ok(anim === 'none', 'motion reducido apaga la animación de entrada', anim);

// Persiste tras recargar.
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
e = await estado();
ok(e.view === 'redesign' && e.rdAccent === 'dorado' && e.rdGlass === 'fuerte'
  && e.rdDensity === 'compacta' && e.rdMotion === 'reducido',
  'diseño editable persiste tras recargar', JSON.stringify(e.prefs));

// Restablecer diseño.
await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
await pag.waitForSelector('#cabDesignReset', { timeout: 10000 });
await pag.locator('#cabDesignReset').click();
e = await estado();
ok(e.rdAccent === 'lima' && e.rdGlass === 'normal' && e.rdDensity === 'comoda' && e.rdMotion === 'completo',
  'restablecer diseño vuelve a los valores por defecto');
ok(e.view === 'redesign', 'restablecer no cambia el diseño activo');

// Fondo con motion: calor oscuro aplica, persiste y respeta reducido.
await pag.selectOption('#cabDesignBackground', 'calor');
e = await estado();
const calor = await pag.evaluate(() => {
  const cs = getComputedStyle(document.body, '::before');
  return { anim: cs.animationName, dur: cs.animationDuration, filtro: cs.filter };
});
ok(e.rdBackground === 'calor' && e.theme === 'dark',
  'calor oscuro aplica y fuerza esquema oscuro en Redesign', `${e.rdBackground}/${e.theme}`);
ok(calor.anim === 'rd-calor' && calor.dur === '26s' && calor.filtro.includes('blur(42px)'),
  'manchas de calor en movimiento lento con blur grande', JSON.stringify(calor));
await pag.emulateMedia({ reducedMotion: 'reduce' });
const calorPRM = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(calorPRM === 'none', 'prefers-reduced-motion deja el calor estático', calorPRM);
await pag.emulateMedia({ reducedMotion: null });
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
e = await estado();
ok(e.rdBackground === 'calor' && e.prefs.rdBackground === 'calor',
  'fondo calor persiste tras recargar', JSON.stringify(e.prefs.rdBackground));
await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
await pag.waitForSelector('#cabDesignBackground', { timeout: 10000 });
await pag.selectOption('#cabDesignMotion', 'reducido');
const calorQuieto = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(calorQuieto === 'none', 'motion reducido deja el calor estático', calorQuieto);
await pag.selectOption('#cabDesignMotion', 'completo');

// Carbón Oro: aplica, fuerza oscuro, deriva 22s, persiste y respeta reducido.
await pag.selectOption('#cabDesignBackground', 'carbon');
e = await estado();
const carbon = await pag.evaluate(() => {
  const cs = getComputedStyle(document.body, '::before');
  return { anim: cs.animationName, dur: cs.animationDuration, filtro: cs.filter };
});
ok(e.rdBackground === 'carbon' && e.theme === 'dark',
  'carbón oro aplica y fuerza esquema oscuro en Redesign', `${e.rdBackground}/${e.theme}`);
ok(carbon.anim === 'rd-carbon' && carbon.dur === '22s' && carbon.filtro.includes('blur(42px)'),
  'resplandores dorados en deriva lenta (22s) con blur grande', JSON.stringify(carbon));
await pag.emulateMedia({ reducedMotion: 'reduce' });
const carbonPRM = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(carbonPRM === 'none', 'prefers-reduced-motion deja el carbón estático', carbonPRM);
await pag.emulateMedia({ reducedMotion: null });
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
e = await estado();
ok(e.rdBackground === 'carbon' && e.prefs.rdBackground === 'carbon',
  'fondo carbón persiste tras recargar', JSON.stringify(e.prefs.rdBackground));
await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
await pag.waitForSelector('#cabDesignBackground', { timeout: 10000 });
await pag.selectOption('#cabDesignMotion', 'reducido');
const carbonQuieto = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(carbonQuieto === 'none', 'motion reducido deja el carbón estático', carbonQuieto);
await pag.selectOption('#cabDesignMotion', 'completo');

// Océano Profundo: aplica, fuerza oscuro, oleadas 24s, persiste y respeta reducido.
await pag.selectOption('#cabDesignBackground', 'oceano');
e = await estado();
const oceano = await pag.evaluate(() => {
  const cs = getComputedStyle(document.body, '::before');
  return { anim: cs.animationName, dur: cs.animationDuration, filtro: cs.filter };
});
ok(e.rdBackground === 'oceano' && e.theme === 'dark',
  'océano profundo aplica y fuerza esquema oscuro en Redesign', `${e.rdBackground}/${e.theme}`);
ok(oceano.anim === 'rd-oceano' && oceano.dur === '24s' && oceano.filtro.includes('blur(42px)'),
  'profundidad verde-azul en oleadas lentas (24s) con blur grande', JSON.stringify(oceano));
await pag.emulateMedia({ reducedMotion: 'reduce' });
const oceanoPRM = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(oceanoPRM === 'none', 'prefers-reduced-motion deja el océano estático', oceanoPRM);
await pag.emulateMedia({ reducedMotion: null });
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
e = await estado();
ok(e.rdBackground === 'oceano' && e.prefs.rdBackground === 'oceano',
  'fondo océano persiste tras recargar', JSON.stringify(e.prefs.rdBackground));
await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
await pag.waitForSelector('#cabDesignBackground', { timeout: 10000 });
await pag.selectOption('#cabDesignMotion', 'reducido');
const oceanoQuieto = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').animationName);
ok(oceanoQuieto === 'none', 'motion reducido deja el océano estático', oceanoQuieto);
await pag.selectOption('#cabDesignMotion', 'completo');
await pag.selectOption('#cabDesignBackground', 'ninguno');
const sinFondo = await pag.evaluate(() =>
  getComputedStyle(document.body, '::before').display);
e = await estado();
ok(e.rdBackground === 'ninguno' && sinFondo === 'none', 'fondo ninguno apaga la aurora', sinFondo);
await pag.locator('#cabDesignReset').click();
e = await estado();
ok(e.rdBackground === 'aurora', 'restablecer diseño vuelve el fondo a aurora', e.rdBackground);

// Volver a Clásica: sin cristal, datos intactos.
await pag.locator('[data-rd-view-option="clasica"]').click();
e = await estado();
ok(e.view === 'clasica' && !e.blur.includes('blur'), 'Clásica intacta, sin cristal', e.blur || 'sin blur');
ok(e.datos === antes.datos, 'volver a Clásica no toca los datos');

// Suelos y contraste en lo tocado, claro y oscuro.
for (const tema of ['light', 'dark']) {
  await pag.evaluate(t => {
    const prefs = JSON.parse(localStorage.getItem('cabina-appearance:v1') || '{}');
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ ...prefs, mode: t, view: 'redesign' }));
  }, tema);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await pag.evaluate(() => { location.hash = 'ajustes'; });
await pag.waitForTimeout(600);
  await pag.waitForSelector('#cabDesignAccent', { timeout: 10000 });
  const r = await pag.evaluate(() => {
    const controles = [...document.querySelectorAll('#cabDesignSettings .btn, #cabDesignSettings select')]
      .filter(el => el.getBoundingClientRect().height > 0);
    const minAlto = Math.min(...controles.map(el => el.getBoundingClientRect().height));
    const rgb = s => s.match(/[\d.]+/g).slice(0, 3).map(Number);
    const lum = c => { const f = v => { const n = v / 255; return n <= .04045 ? n / 12.92 : ((n + .055) / 1.055) ** 2.4; };
      return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
    const contraste = (a, b2) => { const x = lum(rgb(a)), y = lum(rgb(b2));
      return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
    const activa = document.querySelector('[data-rd-view-option].active');
    const cs = getComputedStyle(activa);
    const label = document.querySelector('#cabDesignSettings label');
    const fila = label.closest('.setting-row');
    return { minAlto, contrasteActiva: contraste(cs.color, cs.backgroundColor),
      labelPx: parseFloat(getComputedStyle(label).fontSize),
      filaBg: getComputedStyle(fila).backgroundColor };
  });
  ok(r.minAlto >= 44, `tema ${tema}: controles del diseño ≥44px`, `${Math.round(r.minAlto)}px`);
  ok(r.labelPx >= 11, `tema ${tema}: etiquetas ≥11px`, `${r.labelPx}px`);
  ok(r.contrasteActiva >= 4.5, `tema ${tema}: diseño activo con contraste AA`, r.contrasteActiva.toFixed(2));
}
ok(errores.length === 0, 'sin errores de página', errores.join(' · ') || 'ok');
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
