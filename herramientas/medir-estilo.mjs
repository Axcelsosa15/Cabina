/* AYUDA DE MIGRACIÓN · no es una prueba.
   Captura el estilo COMPUTADO efectivo de cada primitiva en las 16 pestañas,
   en varios anchos, los dos temas y las tres densidades. Se corre ANTES y
   DESPUÉS de colapsar declaraciones duplicadas: el diff debe ser vacío salvo
   donde el cambio sea intencionado.
   Uso: node medir-estilo.mjs <salida.json> */
import { chromium } from 'playwright';
import { sirvePublicado } from '../test/publicado.mjs';
import { SEMILLA, asentado } from '../test/espera.mjs';
import { writeFileSync } from 'node:fs';

const salida = process.argv[2];
if (!salida) { console.error('falta la ruta de salida'); process.exit(2); }

const TABS = ['cabina','futuros','cuentas','edge','invest','historial','playbook','ideas','estudio','calc','ajustes','calendario','diario','estadisticas','correlaciones','insights'];

/* nombre → [selector, props]. Incluye LO QUE sistema.mjs NO mira:
   el valor del KPI, su etiqueta, la rejilla de tiles y las tarjetas. */
const PRIM = {
  'tile':            ['.tile', ['padding-top','padding-left','background-color','border-bottom-color']],
  'tile valor':      ['.tile .v', ['font-size','font-weight','font-family','letter-spacing','color','font-variant-numeric']],
  'tile etiqueta':   ['.tile .k, .tile .l', ['font-size','font-weight','font-family','color']],
  'tile sub':        ['.tile .s', ['font-size','font-weight','color']],
  'rejilla tiles':   ['.tiles', ['gap','background-color','border-top-left-radius']],
  'labkpi':          ['.lab-kpi', ['padding-top','padding-left','background-color','border-top-left-radius','border-top-color']],
  'labkpi valor':    ['.lab-kpi .v', ['font-size','font-weight','font-family','letter-spacing','color','font-variant-numeric']],
  'labkpi etiqueta': ['.lab-kpi .k', ['font-size','font-weight','font-family','color','text-transform','letter-spacing']],
  'rejilla labkpis': ['.lab-kpis', ['gap','grid-template-columns']],
  'mo tile':         ['.metric-overview .tile, .metric-grid .tile', ['padding-top','padding-left','background-color','border-left-width']],
  'mo valor':        ['.metric-overview .tile .v, .metric-grid .tile .v', ['font-size','font-weight','font-family','letter-spacing']],
  'qec valor':       ['.qec .qv', ['font-size','font-weight','font-family','letter-spacing']],
  'tarjeta':         ['.cards .card', ['padding-top','background-color','border-top-color','border-top-left-radius']],
  'panel':           ['section.panel', ['border-top-color','border-top-left-radius','background-color']],
  'cabecera panel':  ['.panel > header', ['padding-top','padding-left','border-bottom-color']],
  'titulo panel':    ['.panel > header h2', ['font-size','letter-spacing','color','font-weight']],
  'cuerpo panel':    ['.panel:not(:has(.cal)) > .body', ['padding-top','padding-left']],
  'barra herram':    ['.toolbar', ['padding-top','padding-left','gap']],
  'segmentado':      ['.seg button', ['border-top-left-radius','font-size']],
  'estado vacio':    ['.empty', ['border-top-color','border-top-left-radius','color','padding-top']],
  'cabecera tabla':  ['th', ['color','font-size','letter-spacing']],
  'celda':           ['td', ['border-bottom-color','padding-top','font-size']],
};

const TEMAS = [
  ['oscuro', { mode: 'dark', accent: 'teal', density: 'balanced' }],
  ['claro',  { mode: 'light', accent: 'teal', density: 'balanced' }],
];
const DENSIDADES = ['compact', 'balanced', 'comfortable'];
const ANCHOS = [390, 834, 1366];

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const out = {};

/* Un escenario = tema × densidad × ancho. Para cada uno, el conjunto de
   valores DISTINTOS que toma cada propiedad de cada primitiva, con cuántas
   instancias lo toman. Si una propiedad tiene dos valores, hay dos sistemas. */
async function escenario(etqTema, prefs, densidad, ancho) {
  const clave = `${etqTema}·${densidad}·${ancho}`;
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 } });
  const pg = await ctx.newPage();
  await pg.addInitScript(([p, d, s]) => {
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ ...p, density: d }));
    localStorage.setItem('cabina-mnq:v1', s);
  }, [prefs, densidad, SEMILLA]);
  await pg.goto(BASE);
  await pg.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000 });
  const acc = {};
  for (const t of TABS) {
    await pg.click(`[data-tab="${t}"]`).catch(() => {});
    await pg.waitForFunction(x => {
      const el = document.querySelector(`.tab[data-tab="${x}"]`);
      return el && el.classList.contains('active');
    }, t, { timeout: 12000 }).catch(() => {});
    await asentado(pg, Object.values(PRIM).map(([s]) => `.tab[data-tab="${t}"] ${s}`).join(', ')).catch(() => {});
    const r = await pg.evaluate(([tab, prim]) => {
      const raiz = document.querySelector(`.tab[data-tab="${tab}"]`);
      const res = {};
      if (!raiz) return res;
      for (const [nombre, [sel, props]] of Object.entries(prim)) {
        res[nombre] = [];
        let els = [];
        try { els = raiz.querySelectorAll(sel); } catch (_) { continue; }
        for (const el of els) {
          if (!el.offsetParent) continue;
          const q = el.getBoundingClientRect();
          if (!q.width || !q.height) continue;
          const cs = getComputedStyle(el);
          const fila = {};
          for (const p of props) fila[p] = cs.getPropertyValue(p);
          res[nombre].push(fila);
        }
      }
      return res;
    }, [t, PRIM]);
    for (const [nombre, filas] of Object.entries(r)) {
      acc[nombre] ??= {};
      for (const fila of filas) {
        for (const [p, v] of Object.entries(fila)) {
          acc[nombre][p] ??= {};
          acc[nombre][p][v] = (acc[nombre][p][v] || 0) + 1;
        }
      }
    }
  }
  out[clave] = acc;
  await ctx.close();
  const divergentes = Object.entries(acc).flatMap(([n, ps]) =>
    Object.entries(ps).filter(([, vs]) => Object.keys(vs).length > 1).map(([p, vs]) => `${n}·${p}=${Object.keys(vs).length}`));
  console.log(`  ${clave}  primitivas=${Object.keys(acc).length}  propiedades con >1 valor: ${divergentes.length}`);
  return divergentes;
}

const resumen = [];
for (const [etq, prefs] of TEMAS) {
  for (const ancho of ANCHOS) {
    resumen.push([`${etq}·balanced·${ancho}`, await escenario(etq, prefs, 'balanced', ancho)]);
  }
}
/* Densidad: un solo ancho y tema basta para ver si el ajuste MUEVE algo. */
for (const d of DENSIDADES) {
  resumen.push([`oscuro·${d}·1366`, await escenario('oscuro', TEMAS[0][1], d, 1366)]);
}

await b.close();
srv.close();
writeFileSync(salida, JSON.stringify(out, null, 1));
console.log(`\nescrito ${salida}`);
console.log('\nDIVERGENCIAS por escenario (propiedad con más de un valor computado):');
for (const [k, d] of resumen) console.log(`  ${k}: ${d.length ? d.join(', ') : 'ninguna'}`);
