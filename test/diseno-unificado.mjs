/* DISEÑO UNIFICADO · un solo lenguaje visual en Redesign.
   Diagnóstico que originó esta suite: cinco capas (PR1–PR10, Diseño
   editable #214, Smart Glass #217, Pulido #223, Sidebar #222) más el
   CSS inyectado de Dinámicas definían las mismas superficies con
   valores distintos — dos definiciones de cristal en conflicto para
   .card/.tile (blur contra sin blur), dos sombras de cristal, radios
   de tarjeta partidos entre 14px y 10px sin criterio (.acct se medía
   a 8px en Inicio y .cu-card a 14px en Cuentas), la curva
   cubic-bezier(.22,1,.36,1) suelta contra --rd-ease, y Dinámicas con
   radios 999/14/10/12/18/16px, sombras rgba y blur(18px) saturate(160%).
   §1 el sistema está declarado en tokens (PR1) y ninguna regla
      Redesign usa radios/sombras/blur literales fuera de él;
   §2 un solo dueño por superficie: el cristal con blur lo define
      Smart Glass y las tarjetas comparten UN radio (--rd-radius-md);
   §3 Dinámicas habla el mismo idioma (solo tokens);
   §4 en vivo a 390px: radios medidos iguales entre pantallas, blur
      solo donde toca, contraste AA, sin desborde ni errores, en
      claro/oscuro/calor; Clásica sin cristal; reduced-motion. */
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
const din = readFileSync(join(raiz, 'dinamicas-ui.js'), 'utf8');

/* ── §1 · sistema declarado y sin literales fuera de él ───────────── */
const ini = html.indexOf('REDESIGN PR1');
const fin = html.indexOf('</style>', ini);
const capaCruda = html.slice(ini, fin);
const capa = capaCruda.replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(capaCruda.includes('SISTEMA UNIFICADO'), 'el sistema unificado está declarado en la capa de tokens');
for (const t of ['--rd-glass-blur-shell', '--rd-edge-light', '--rd-shadow-primary',
  '--rd-radius-md', '--rd-radius-card', '--rd-radius-lg', '--rd-glass-shadow']) {
  ok(new RegExp(t.replace(/-/g, '\\-') + '\\s*:').test(capa), `token del sistema ${t}`);
}
const reglas = [...capa.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
  .map(m => ({ sel: m[1].trim(), cuerpo: m[2] }))
  .filter(r => r.sel.includes('data-cabina-view="redesign"'));
const radiosLit = reglas.flatMap(r => [...r.cuerpo.matchAll(/border-radius:\s*([^;]+)/g)]
  .filter(m => !m[1].trim().startsWith('var(')).map(m => `${r.sel.slice(0, 40)} → ${m[1].trim()}`));
ok(radiosLit.length === 0, 'ningún radio literal en reglas Redesign: todos salen de --rd-radius-*',
  radiosLit.join(' · ') || `${reglas.length} reglas`);
const sombrasLit = reglas.flatMap(r => [...r.cuerpo.matchAll(/box-shadow:\s*([^;]+)/g)]
  .filter(m => { const v = m[1].trim(); return v !== 'none' && v !== 'none !important'
    && (v.includes('color-mix') || v.includes('rgba')); })
  .map(m => `${r.sel.slice(0, 40)} → ${m[1].trim().slice(0, 50)}`));
ok(sombrasLit.length === 0, 'ninguna sombra Redesign con color-mix/rgba suelto: todas son var(--rd-*)',
  sombrasLit.join(' · ') || 'todas por token');
const blurs = reglas.flatMap(r => [...r.cuerpo.matchAll(/backdrop-filter:\s*([^;]+)/g)]
  .map(m => ({ sel: r.sel, v: m[1].trim() })));
const blurFuera = blurs.filter(b => b.v !== 'none' && !b.v.includes('var(--rd-glass-blur')
  && !b.sel.includes('.traza-sheet'));
ok(blurFuera.length === 0, 'todo blur Redesign sale de --rd-glass-blur (shell: --rd-glass-blur-shell)',
  blurFuera.map(b => `${b.sel.slice(0, 40)} → ${b.v}`).join(' · ') || 'solo tokens');
ok(blurs.filter(b => b.sel.includes('.traza-sheet')).every(b => b.v === 'blur(6px)'),
  'única excepción de blur: el velo .traza-sheet a 6px (fondo de hoja, no superficie)');
const curvas = reglas.filter(r => r.cuerpo.includes('cubic-bezier(.22,1,.36,1)') || r.cuerpo.includes('.45s') || r.cuerpo.includes('.35s'));
ok(curvas.length === 0, 'motion único: sin la curva .22,1,.36,1 ni duraciones .45s/.35s sueltas en Redesign',
  curvas.map(r => r.sel.slice(0, 40)).join(' · ') || 'todo --rd-motion/--rd-ease');

/* ── §2 · un solo dueño por superficie ────────────────────────────── */
const duenosPanel = reglas.filter(r => r.sel.includes('section.panel')
  && /background:/.test(r.cuerpo) && /backdrop-filter:/.test(r.cuerpo));
ok(duenosPanel.length === 1, 'section.panel cristal lo define UNA sola regla (Smart Glass)',
  `${duenosPanel.length} regla(s)`);
const cardConBlur = reglas.filter(r => /(^|,)\s*html\[data-cabina-view="redesign"\] \.card\s*$/.test(r.sel)
  && /backdrop-filter:\s*blur/.test(r.cuerpo));
ok(cardConBlur.length === 0, '.card sin blur: la definición en conflicto de la capa Diseño desapareció');
const TARJETAS = ['.acct', '.cu-card', '.errcat', '.coach-card', '.insight-card',
  '.study-card', '.journal-entry', '.bkcard', '.rs-panel', '.rulec', '.tile',
  '.lab-kpi', '.study-stat', '.study-flash', '.traza-esc-card'];
const conRadioCard = reglas.filter(r => /border-radius:\s*var\(--rd-radius-card\)/.test(r.cuerpo)
  && TARJETAS.some(t => r.sel.includes(t)));
ok(conRadioCard.length === 0, 'ninguna tarjeta usa --rd-radius-card: ese peldaño es solo de paneles',
  conRadioCard.map(r => r.sel.slice(0, 50)).join(' · ') || 'tarjetas a --rd-radius-md');

/* ── §3 · Dinámicas en el mismo idioma ────────────────────────────── */
const dinCSS = din.replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(!/border-radius:\s*\d/.test(dinCSS) && !/box-shadow:\s*0\s/.test(dinCSS)
  && !dinCSS.includes('blur(18px)') && !dinCSS.includes('saturate(160%)'),
  'dinamicas-ui.js: sin radios, sombras ni blur literales');
for (const t of ['var(--r-pill)', 'var(--cab-card-radius)', 'var(--cab-control-radius)',
  'var(--r-lg)', 'var(--sh-2)', 'var(--cab-shadow-card)',
  'var(--rd-glass-blur)', 'var(--rd-glass-shadow)', 'var(--rd-radius-lg)', 'var(--rd-radius-md)']) {
  ok(din.includes(t), `dinamicas-ui.js usa ${t}`);
}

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
const mide = sel => pag.evaluate(s => {
  const el = [...document.querySelectorAll('.tab.active ' + s)]
    .find(e => e.getBoundingClientRect().height > 0 && e.checkVisibility());
  if (!el) return null;
  const cs = getComputedStyle(el);
  return { radio: cs.borderTopLeftRadius, blur: cs.backdropFilter || 'none',
    sombra: cs.boxShadow, alto: el.getBoundingClientRect().height };
}, sel);
const sonda = token => pag.evaluate(t => {
  const d = document.createElement('div');
  d.style.borderRadius = `var(${t})`;
  document.body.appendChild(d);
  const v = getComputedStyle(d).borderTopLeftRadius;
  d.remove();
  return v;
}, token);

const radioMd = await sonda('--rd-radius-md');
const radioCard = await sonda('--rd-radius-card');
await ir('cabina');
const acct = await mide('.acct');
ok(acct && acct.radio === radioMd && acct.blur === 'none',
  'Inicio: .acct con el radio único de tarjeta y sin blur', acct && `r=${acct.radio} (md=${radioMd})`);
const panel = await mide('section.panel');
/* FASE 3 (plan v2 §7.7 y decisión D13): en móvil el glass vive solo en
   el shell y los paneles de datos van sólidos — el panel conserva su
   radio y su fondo de cristal, sin desenfoque. El presupuesto lo mide
   test/fase3-blur.mjs (≤3 capas simultáneas a 390px). */
ok(panel && panel.radio === radioCard && panel.blur === 'none',
  'Inicio: panel con radio de panel y sólido en móvil (glass solo en el shell, F3)', panel && `r=${panel.radio} · ${panel.blur}`);
for (const tab of ['futuros', 'estadisticas', 'calc', 'ajustes']) {
  await ir(tab);
  const des = await pag.evaluate(() =>
    document.documentElement.scrollWidth - document.documentElement.clientWidth);
  ok(des <= 0, `${tab}: sin desborde a 390px`, `${des}px`);
}
await ir('cuentas');
const cu = await mide('.cu-card');
ok(cu && cu.radio === radioMd && cu.radio === (acct && acct.radio),
  'Cuentas: .cu-card con el MISMO radio que .acct de Inicio (antes 14px contra 8px)',
  cu && `r=${cu.radio}`);
const chip = await mide('.chip');
ok(chip && chip.radio === '999px', 'Cuentas: chip en el peldaño pill', chip && `r=${chip.radio}`);
let primario = null;
for (const tab of ['cuentas', 'cabina', 'calc', 'futuros']) {
  await ir(tab);
  primario = await pag.evaluate(() => {
    const el = [...document.querySelectorAll('.tab.active .btn.primary')]
      .find(e => e.getBoundingClientRect().height > 0 && e.checkVisibility());
    return el ? getComputedStyle(el).boxShadow : null;
  });
  if (primario) break;
}
ok(primario && primario !== 'none', 'botón primario visible con la sombra del sistema (--rd-shadow-primary)',
  primario && primario.slice(0, 50));

/* Contraste AA del panel en claro y en calor oscuro. */
const contrastePanel = () => pag.evaluate(() => {
  const el = [...document.querySelectorAll('.tab.active section.panel')]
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
});
for (const [nombre, prefs] of [
  ['claro', { mode: 'light', view: 'redesign', rdBackground: 'aurora' }],
  ['calor', { mode: 'light', view: 'redesign', rdBackground: 'calor' }],
]) {
  await pag.evaluate(p => localStorage.setItem('cabina-appearance:v1', JSON.stringify(p)), prefs);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await ir('cuentas');
  const c = await contrastePanel();
  ok(c && c >= 4.5, `tema ${nombre}: panel contraste AA tras la unificación`, c && c.toFixed(2));
}

/* Clásica intacta: la tarjeta de cuenta sin cristal. */
await pag.evaluate(() => localStorage.setItem('cabina-appearance:v1',
  JSON.stringify({ mode: 'dark', view: 'clasica', rdBackground: 'aurora' })));
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await ir('cuentas');
const cuClasica = await mide('.cu-card');
ok(cuClasica && cuClasica.blur === 'none', 'Clásica: .cu-card sin cristal (vista intacta)',
  cuClasica && (cuClasica.blur || 'sin blur'));
ok(errores.length === 0, 'sin errores de página', errores.join(' · ') || 'ok');

/* Reduced-motion: la entrada de paneles se apaga. */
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
  const p = document.querySelector('.tab.active section.panel');
  return p ? getComputedStyle(p).animationName : 'sin panel';
});
ok(rm === 'none', 'reduced-motion: entrada de paneles apagada', rm);
await ctxRM.close();
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
