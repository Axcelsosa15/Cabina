/* DETALLE RONDA 2 · cierres de la ronda 1 y nitidez, medidos.
   §1 lo dejado fuera: .cmd gana el anillo de hoja por tokens (su
      sombra base --sh-2 !important es (0,1,0); la regla Redesign
      (0,2,1) !important manda sin tocar su identidad oscura) y la
      cabecera .cu-card-head gana divisor del sistema;
   §2 Arena y Menta bajo el sistema: glint + gradiente + edge-light
      medidos en KPI sólido y tarjeta de cuenta, contraste AA de
      panel/KPI/cuenta en ambos temas;
   §3 zonas con estilo propio: el grupo viejo de atmósferas entra
      al cristal (medido antes: sombra none) y su marcada deja el
      borde doble (1px + anillo 1px) por la sombra de hoja; la
      cabecera de día jr suma el gradiente sólido; el lightbox
      gana el marco de hoja; Estudio se mide contra el suelo de
      11px (notas, pies y etiquetas ya lo cumplen por la regla
      global de tipografía y las reglas Redesign de Pulido);
   §4 nitidez: filas KPI igualadas en altura (Δ≤1px por fila),
      iconos centrados con el texto (|dy|≤1px), sin desborde en
      las seis pantallas y sin errores. */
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

/* ── §0 · disciplina de la capa nueva ─────────────────────────────── */
const ini = html.indexOf('DETALLE RONDA 2');
/* FASE 3: la capa del kit (F3) cierra ahora el <style>; la disciplina de
   esta suite manda sobre la capa RONDA 2, así que su corte termina donde
   empieza la capa siguiente. Antes el corte llegaba a </style> porque
   RONDA 2 era la última capa: el invariante no cambia, cambia el límite. */
const finF3 = html.indexOf('FASE 3 · KIT', ini);
const capa = html.slice(ini, finF3 > 0 ? finF3 : html.indexOf('</style>', ini)).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok(ini > 0, 'la capa DETALLE RONDA 2 existe al final del último <style>');
ok(!/#[0-9a-fA-F]{3,8}\b/.test(capa), 'capa RONDA 2: cero hex nuevo');
ok(!capa.includes('blur(') && !capa.includes('backdrop-filter'), 'capa RONDA 2: cero blur nuevo');
ok(!/border-radius\s*:/.test(capa), 'capa RONDA 2: ningún radio declarado');
const sombras = [...capa.matchAll(/box-shadow:\s*([^;]+);/g)].map(m => m[1].trim());
ok(sombras.length > 0 && sombras.every(v => v.startsWith('var(--rd-')),
  'capa RONDA 2: toda sombra es un token --rd-*', sombras.join(' · ').slice(0, 80));
ok(capa.includes('.cmd{'), '§1: la regla de .cmd está en la capa');
ok(capa.includes('.cu-card-head{'), '§1: la regla de .cu-card-head está en la capa');

/* ── harness ──────────────────────────────────────────────────────── */
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
async function pagina(prefs) {
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const pag = await ctx.newPage();
  const errores = [];
  pag.on('pageerror', e => errores.push(e.message));
  await pag.goto(BASE);
  await pag.evaluate(([t, p]) => {
    localStorage.setItem('cabina-mnq:v1', t);
    localStorage.setItem('cabina-appearance:v1', JSON.stringify(p));
  }, [SEMILLA, prefs]);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  return { ctx, pag, errores };
}
const irA = pag => async tab => {
  await pag.evaluate(t => { location.hash = '#' + t; }, tab);
  await quieto(pag); await pag.waitForTimeout(250);
};
const contrasteDe = pag => sel => pag.evaluate(s => {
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
const BASE_PREFS = { mode: 'dark', view: 'redesign', accent: 'default', custom: '#1d4ed8', atmosphere: 'noche', rdBackground: 'aurora' };

/* ── §1 y §3/§4 en oscuro ─────────────────────────────────────────── */
{
  const { ctx, pag, errores } = await pagina(BASE_PREFS);
  const go = irA(pag);
  for (const tab of ['cabina', 'futuros', 'estadisticas', 'cuentas', 'calc', 'ajustes']) {
    await go(tab);
    const des = await pag.evaluate(() =>
      document.documentElement.scrollWidth - document.documentElement.clientWidth);
    ok(des <= 0, `${tab}: sin desborde a 390px`, `${des}px`);
  }
  /* §1 · .cmd con anillo de hoja */
  await pag.click('#cmdOpen');
  await pag.waitForTimeout(400);
  const cmd = await pag.evaluate(() => { const cs = getComputedStyle(document.querySelector('.cmd'));
    return { sombra: cs.boxShadow }; });
  ok(cmd.sombra.includes('0px 0px 0px 1px'), '§1 .cmd: anillo fino de hoja presente', cmd.sombra.slice(-50));
  ok(cmd.sombra.includes('inset'), '§1 .cmd: la sombra de cristal acompaña al anillo (no lo sustituye)');
  await pag.keyboard.press('Escape'); await pag.waitForTimeout(200);
  /* §1 · divisor en la cabecera de la tarjeta de cuenta */
  await go('cuentas');
  const head = await pag.evaluate(() => { const el = document.querySelector('.tab.active .cu-card-head');
    if (!el) return null; const cs = getComputedStyle(el);
    return { bb: cs.borderBottomWidth, estilo: cs.borderBottomStyle, pb: parseFloat(cs.paddingBottom) }; });
  ok(head && head.bb === '1px' && head.estilo === 'solid' && head.pb > 0,
    '§1 .cu-card-head: divisor de 1px del sistema con aire bajo la cabecera',
    head && `${head.bb} ${head.estilo}, padding-bottom ${head.pb}px`);
  /* §3 · atmósferas: cristal en el grupo viejo y marcada sin borde doble */
  await go('ajustes');
  const atm = await pag.evaluate(() => {
    const out = {};
    for (const el of document.querySelectorAll('.tab.active .atmosphere')) {
      const cs = getComputedStyle(el);
      out[el.querySelector('input')?.value] = { sombra: cs.boxShadow, marcada: !!el.querySelector('input:checked') };
    } return out;
  });
  ok(atm.calma && atm.calma.sombra !== 'none' && atm.calma.sombra.includes('inset'),
    '§3 atmósfera vieja (calma): acabado de cristal, ya no sombra none', atm.calma && atm.calma.sombra.slice(0, 40));
  const marcada = Object.entries(atm).find(([, v]) => v.marcada);
  ok(marcada && marcada[1].sombra.includes('0px 0px 0px 1px') && marcada[1].sombra.includes('inset'),
    '§3 atmósfera marcada: anillo + cristal (sombra de hoja), sin el borde doble seco',
    marcada && `${marcada[0]}: ${marcada[1].sombra.slice(0, 40)}`);
  ok(marcada && (marcada[1].sombra.match(/0px 0px 0px 1px/g) || []).length === 1,
    '§3 atmósfera marcada: un solo anillo de 1px (nada apilado)');
  /* §3 · lightbox con marco de hoja */
  const lb = await pag.evaluate(() => { const cs = getComputedStyle(document.querySelector('.lightbox img'));
    return { sombra: cs.boxShadow }; });
  ok(lb.sombra.includes('0px 0px 0px 1px'), '§3 lightbox: la imagen lleva el marco de hoja (anillo del sistema)');
  /* §3 · jr: cabecera de día con el gradiente sólido */
  await go('futuros');
  const dia = await pag.evaluate(() => { const el = document.querySelector('#jrTable .jr-dia');
    return el ? getComputedStyle(el).backgroundImage : null; });
  ok(dia && dia.includes('linear-gradient'), '§3 jr-dia: gradiente sólido como los demás sólidos', dia && dia.slice(0, 40));
  /* §4 · alturas KPI por fila e iconos centrados */
  const filas = async (tab, sel) => {
    await go(tab);
    return pag.evaluate(s => {
      const els = [...document.querySelectorAll('.tab.active ' + s)].filter(e => e.checkVisibility());
      const porFila = {};
      for (const e of els) { const r = e.getBoundingClientRect();
        (porFila[Math.round(r.top)] ||= []).push(r.height); }
      return Object.values(porFila).map(hs => Math.max(...hs) - Math.min(...hs));
    }, sel);
  };
  for (const [tab, sel] of [['cabina', '.tile'], ['cabina', '.lab-kpi'], ['cuentas', '.kpis>div']]) {
    const deltas = await filas(tab, sel);
    ok(deltas.length > 0 && deltas.every(d => d <= 1),
      `§4 ${tab} ${sel}: alturas igualadas por fila (Δ≤1px)`, `Δ máx ${Math.max(...deltas).toFixed(1)}px en ${deltas.length} filas`);
  }
  const iconos = await pag.evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll('#cmdOpen, #sidebarToggle, .tab.active button')) {
      const svg = el.querySelector('svg'); if (!svg || !el.checkVisibility()) continue;
      const r = el.getBoundingClientRect(), s = svg.getBoundingClientRect();
      if (!r.height || !s.height) continue;
      out.push(Math.abs((s.top + s.height / 2) - (r.top + r.height / 2)));
    } return out;
  });
  ok(iconos.length > 0 && iconos.every(d => d <= 1),
    '§4 iconos: centro del svg alineado con el del control (|dy|≤1px)',
    `${iconos.length} controles, dy máx ${Math.max(...iconos).toFixed(1)}px`);
  ok(errores.length === 0, 'sin errores de página', errores.join(' · ') || 'ok');
  await ctx.close();
}

/* ── §3 · Estudio contra el suelo de 11px ─────────────────────────── */
{
  const { ctx, pag } = await pagina(BASE_PREFS);
  const go = irA(pag);
  await go('estudio');
  const est = await pag.evaluate(() => {
    const q = s => { const el = [...document.querySelectorAll('.tab.active ' + s)].find(e => e.checkVisibility());
      return el ? parseFloat(getComputedStyle(el).fontSize) : null; };
    return { note: q('.study-note'), foot: q('.study-card-foot'),
      label: q('.study-field label'), kind: q('.study-kind'), tag: q('.study-tag') };
  });
  ok(est.note !== null && est.note >= 11, '§3 Estudio: .study-note (texto real) ≥11px', est.note && `${est.note}px`);
  ok(est.label === null || est.label >= 11, '§3 Estudio: etiquetas de campo ≥11px', est.label && `${est.label}px`);
  ok(est.kind === null || est.kind >= 11, '§3 Estudio: insignia .study-kind medida', est.kind && `${est.kind}px`);
  ok(est.tag === null || est.tag >= 11, '§3 Estudio: insignia .study-tag medida', est.tag && `${est.tag}px`);
  await ctx.close();
}

/* ── §2 · Arena y Menta ───────────────────────────────────────────── */
for (const tema of ['arena', 'menta']) {
  const { ctx, pag, errores } = await pagina({ ...BASE_PREFS, mode: 'light', atmosphere: tema });
  const go = irA(pag);
  await go('cuentas');
  const m = await pag.evaluate(() => {
    const els = [...document.querySelectorAll('.tab.active .kpis>div')].filter(e => e.checkVisibility());
    const kpi = els[1] ? getComputedStyle(els[1]) : null;
    const cu = [...document.querySelectorAll('.tab.active .cu-card')].find(e => e.checkVisibility());
    const cucs = cu ? getComputedStyle(cu) : null;
    return { kpiImg: kpi && kpi.backgroundImage, kpiSombra: kpi && kpi.boxShadow,
      cuImg: cucs && cucs.backgroundImage };
  });
  ok(m.kpiImg && m.kpiImg.includes('radial-gradient') && m.kpiImg.includes('linear-gradient'),
    `§2 ${tema}: KPI sólido con glint + gradiente tonal`, m.kpiImg && m.kpiImg.slice(0, 40));
  ok(m.kpiSombra && m.kpiSombra.includes('inset'),
    `§2 ${tema}: KPI sólido con edge-light (luz superior inset)`);
  ok(m.cuImg && m.cuImg.includes('radial-gradient'),
    `§2 ${tema}: tarjeta de cuenta con brillo de esquina`);
  const contra = contrasteDe(pag);
  for (const [sel, nombre] of [['section.panel', 'panel'], ['.kpis>div', 'KPI'], ['.cu-card', 'cuenta']]) {
    const c = await contra(sel);
    ok(c !== null && c >= 4.5, `§2 ${tema}: contraste AA de ${nombre}`, c && c.toFixed(2));
  }
  ok(errores.length === 0, `§2 ${tema}: sin errores de página`, errores.join(' · ') || 'ok');
  await ctx.close();
}

await b.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
