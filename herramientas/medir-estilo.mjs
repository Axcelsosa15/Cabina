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
/* CON Y SIN SEMILLA. Sembrar no amplía la cobertura de forma monótona: el
   playbook y la idea de test/semilla.json hacen medible `.cards .card` (0 -> 2)
   y a la vez SUSTITUYEN sus estados vacíos, con lo que `.empty` baja de 7 a 5
   instancias visibles a 1366px y desaparece el único `padding-top: 20px` que
   tenía. Consolidar `.empty` midiendo sólo con semilla sería consolidar una
   regla que no se puede ver — el mismo error que sembrar venía a evitar, con el
   signo cambiado. test/vacios.mjs ya corre los dos modos; esto hace lo mismo.
   Uso: node medir-estilo.mjs <salida.json> [--sin-semilla] */
const sinSemilla = process.argv.includes('--sin-semilla');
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
async function escenario(etqTema, prefs, densidad, ancho, claveDada) {
  const clave = claveDada || `${etqTema}·${densidad}·${ancho}`;
  const ctx = await b.newContext({ viewport: { width: ancho, height: 900 } });
  const pg = await ctx.newPage();
  await pg.addInitScript(([p, d, s]) => {
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ ...p, density: d }));
    if (s) localStorage.setItem('cabina-mnq:v1', s);
  }, [prefs, densidad, sinSemilla ? null : SEMILLA]);
  await pg.goto(BASE);
  await pg.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000 });
  const acc = {};
  for (const t of TABS) {
    /* La activacion NO se puede tragar. A 390px el bloque movil oculta doce de
       las dieciseis pestanas en favor del menu «Mas»: el clic falla, y si el
       fallo se ignora la pestana no se activa, ningun descendiente tiene
       offsetParent y la primitiva sale con CERO instancias. Medido: a 390px se
       activaban 4 de 16. Un diff de antes/despues habria dicho «sin
       diferencias» sobre CSS que nunca se midio -- el peor fallo posible en un
       instrumento. A 834 y 1366 se activan las 16.
       Asi que: se intenta el clic, que es la via real del usuario; si no activa,
       se enruta por hash (`hashchange` -> showTab, app.js:3001), que a 390px
       activa las doce; y si tampoco, se LANZA. Un escenario que no puede medir
       una pestana debe fallar a gritos, no callar. */
    const activa = async () => pg.waitForFunction(x => {
      const el = document.querySelector(`.tab[data-tab="${x}"]`);
      return el && el.classList.contains('active');
    }, t, { timeout: 6000 }).then(() => true).catch(() => false);
    await pg.click(`[data-tab="${t}"]`, { timeout: 3000 }).catch(() => {});
    let viva = await activa();
    if (!viva) {
      await pg.evaluate(x => { location.hash = x; }, t);
      viva = await activa();
    }
    if (!viva) throw new Error(`[${clave}] la pestana «${t}» no se activo ni por clic ni por hash: la medicion seria ciega para ella`);
    await asentado(pg, Object.values(PRIM).map(([s]) => `.tab[data-tab="${t}"] ${s}`).join(', ')).catch(() => {});
    const r = await pg.evaluate(([tab, prim]) => {
      const raiz = document.querySelector(`.tab[data-tab="${tab}"]`);
      const res = {};
      if (!raiz) return res;
      for (const [nombre, [sel, props]] of Object.entries(prim)) {
        res[nombre] = [];
        res[nombre + ' ·oculta'] = [];
        let els = [];
        try { els = raiz.querySelectorAll(sel); } catch (_) { continue; }
        for (const el of els) {
          /* SE MIDEN TAMBIÉN LAS OCULTAS, en un cubo aparte. Filtrarlas sin más
             dejaba la cobertura en una fracción: a 1366px `.tile` tiene 27
             instancias y sólo 4 visibles — las otras 23 viven en secciones
             plegadas, y la consolidación del tile se verificó sobre 4 de 27 sin
             que nadie lo dijera. Una sección plegada se despliega en cuanto el
             usuario la abre, así que su cascada es tan real como la demás.
             VISIBILIDAD: `checkVisibility()`, no `offsetParent`. Medido en
             Chromium 158: un nodo dentro de un <details> CERRADO devuelve
             `offsetParent` no nulo y un rect de 335x100 — geometría guardada de
             cuando estuvo abierto. El motor ya no lo oculta con `display`, lo
             salta con `content-visibility: hidden`, y `offsetParent` no mira
             eso; al revés miente también con `position: fixed`, donde es null
             aunque el nodo se vea. `checkVisibility()` acierta en los dos.
             Van en otro cubo porque `getComputedStyle` de un nodo oculto
             resuelve lo especificado y no lo usado (una anchura sale `auto`, no
             en px): mezclarlos inventaría divergencias que no existen. */
          const oculta = !el.checkVisibility();
          if (!oculta) {
            const q = el.getBoundingClientRect();
            if (!q.width || !q.height) continue;
          }
          const cs = getComputedStyle(el);
          const fila = {};
          for (const p of props) fila[p] = cs.getPropertyValue(p);
          res[oculta ? nombre + ' ·oculta' : nombre].push(fila);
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
  /* Un cubo ·oculta sin instancias no es información: se quita para que el JSON
     y el recuento de primitivas no se dupliquen con vacíos. */
  for (const k of Object.keys(acc)) if (!Object.keys(acc[k]).length) delete acc[k];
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
  resumen.push([`oscuro·${d}·1366·dens`, await escenario('oscuro', TEMAS[0][1], d, 1366, `oscuro·${d}·1366·dens`)]);
}

/* CONTROL DE DETERMINISMO, GRATIS. `oscuro·balanced·1366` se mide dos veces en
   cada invocación: una en el bucle de anchos y otra aquí, con la densidad por
   defecto. Antes las dos compartían clave y la segunda sobrescribía a la
   primera en silencio — de ahí que el resumen dijera nueve escenarios y el JSON
   tuviera ocho. Con claves distintas, esa repetición es un control: si las dos
   pasadas de la MISMA configuración no coinciden, el instrumento no es
   reproducible y ningún diff de antes/después prueba nada. Se dice aquí, en
   cada corrida, en lugar de descubrirlo persiguiendo un delta fantasma. */
{
  const x = out['oscuro·balanced·1366'], y = out['oscuro·balanced·1366·dens'];
  const difs = [];
  if (x && y) {
    for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) {
      const px = x[k] || {}, py = y[k] || {};
      for (const p of new Set([...Object.keys(px), ...Object.keys(py)])) {
        if (JSON.stringify(px[p] || null) !== JSON.stringify(py[p] || null)) difs.push(`${k}·${p}`);
      }
    }
  }
  console.log(`\nDETERMINISMO (dos pasadas de oscuro·balanced·1366): ${difs.length ? `❌ ${difs.length} difieren -> ${difs.slice(0, 12).join(', ')}${difs.length > 12 ? ' …' : ''}` : '✅ idénticas'}`);
}

await b.close();
srv.close();
writeFileSync(salida, JSON.stringify(out, null, 1));
console.log(`\nescrito ${salida}`);
console.log(`\nMODO: ${sinSemilla ? 'SIN semilla (arranque en vacio)' : 'con semilla (test/semilla.json)'}`);
console.log('\nDIVERGENCIAS por escenario (propiedad con más de un valor computado):');
for (const [k, d] of resumen) console.log(`  ${k}: ${d.length ? d.join(', ') : 'ninguna'}`);
