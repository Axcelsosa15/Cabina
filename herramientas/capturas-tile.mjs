/* AYUDA DE MIGRACIÓN · no es una prueba.
   Captura las dos opciones de padding del tile para decidir mirando (PR 1-A′).

   El PR 1-A convirtió UN valor en DOS sin que se viera: los tiles visibles
   siguen a 12/16px y los que viven en secciones plegadas pasaron a 18/18px,
   porque al quitar el `:not([data-tab="estudio"])` la regla del tile quedó
   empatada en (0,2,0) con `:is(.metric-overview,.metric-grid) > :is(.tile,.qec)`
   (index.html:3839), que va después y gana con `var(--panel-space)`.

   Aquí no se edita index.html. El estado «unificado» se fuerza EN TIEMPO DE
   EJECUCIÓN con addStyleTag, que es una maqueta, no una propuesta de parche:
   lo único que tiene que reproducir es el píxel que se va a juzgar.

   Las posiciones de Inversiones se siembran por la puerta de la app
   (`INV.createPosition`, app.js:14254) y no en test/semilla.json: la semilla la
   comparten las 137 suites y no se mueve por una captura.

   Uso: node herramientas/capturas-tile.mjs <directorio-de-salida> */
import { chromium } from 'playwright';
import { sirvePublicado } from '../test/publicado.mjs';
import { SEMILLA, asentado } from '../test/espera.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.argv[2];
if (!dir) { console.error('falta el directorio de salida'); process.exit(2); }
mkdirSync(dir, { recursive: true });

/* 12/16px es lo que declara `.tab .tile` (var(--s3) var(--s4)) y lo que pintan
   hoy los cuatro tiles visibles. Forzarlo en todos es «un solo valor». */
const UNIFICADO = `
  .tab .tile, .metric-overview .tile, .metric-grid .tile,
  :is(.metric-overview,.metric-grid) > :is(.tile,.qec) {
    padding: 12px 16px !important;
  }`;

/* Los tiles de cada pestana viven en dos sitios distintos, y esa es la
   pregunta: #ftTiles es un grupo de metricas (metric-overview + metric-grid),
   #ftStreaks no lo es. */
const CAJAS = { futuros: ['ftTiles', 'ftStreaks'], invest: ['ivTiles', 'ivSecondaryTiles'] };
const ESTADOS = [['actual', null], ['unificado', UNIFICADO]];
const TEMAS = [['oscuro', 'dark'], ['claro', 'light']];
const ANCHOS = [1366, 390];

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const hechas = [];

/* Un tile oculto no se puede fotografiar: hay que abrir lo que lo esconde.
   Operaciones: la vista «Resumen» no es la de por defecto (setFtView, app.js:9033)
   y además groupMetrics (app.js:4418) deja el <details> CERRADO.
   Inversiones: #ivOverview nace `hidden` y sólo se desoculta con datos
   (app.js:14582), de ahí la siembra.
   Se abren TODOS los <details>, no sólo los `.ui-disclosure`: los tres tiles
   de #ftStreaks viven dentro de `details.discipline-results`, y con ese cerrado
   Chromium 158 los daba por visibles (ver la nota de visibilidad más abajo). */
async function abre(pg, tab) {
  await pg.evaluate(x => { location.hash = x; }, tab);
  await pg.waitForFunction(x => {
    const el = document.querySelector(`.tab[data-tab="${x}"]`);
    return el && el.classList.contains('active');
  }, tab, { timeout: 6000 });
  if (tab === 'futuros') await pg.click('#ftSeg button[data-v="resumen"]', { timeout: 4000 });
  const abiertos = await pg.evaluate(x => {
    const raiz = document.querySelector(`.tab[data-tab="${x}"]`);
    const ds = [...raiz.querySelectorAll('details')];
    ds.forEach(d => { if (!d.open) { d.open = true; d.dispatchEvent(new Event('toggle')); } });
    return ds.length;
  }, tab);
  await asentado(pg, `.tab[data-tab="${tab}"] .tile`).catch(() => {});
  return abiertos;
}

for (const [etqEstado, css] of ESTADOS) {
  for (const [etqTema, mode] of TEMAS) {
    for (const ancho of ANCHOS) {
      const ctx = await b.newContext({ viewport: { width: ancho, height: 1600 }, deviceScaleFactor: 2 });
      const pg = await ctx.newPage();
      await pg.addInitScript(([m, s]) => {
        localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: m, accent: 'teal', density: 'balanced' }));
        localStorage.setItem('cabina-mnq:v1', s);
      }, [mode, SEMILLA]);
      await pg.goto(BASE);
      await pg.waitForFunction(() => typeof window.INV !== 'undefined', null, { timeout: 25000 });
      /* Dos posiciones y nada más: lo justo para que hasData sea cierto. */
      await pg.evaluate(() => {
        INV.createPosition({ asset: 'VOO', market: 'etfs', qty: 12, entry: 410, current: 498, date: '2025-02-10' });
        INV.createPosition({ asset: 'BTC', market: 'cripto', qty: 0.25, entry: 61000, current: 92000, date: '2025-05-02' });
      });
      if (css) await pg.addStyleTag({ content: css });
      for (const tab of ['futuros', 'invest']) {
        const abiertos = await abre(pg, tab);
        const medida = await pg.evaluate(x => {
          const els = [...document.querySelectorAll(`.tab[data-tab="${x}"] .tile`)];
          const vals = {};
          for (const el of els) {
  /* VISIBILIDAD: `checkVisibility()`, no `offsetParent`.
               Medido en Chromium 158: un nodo dentro de un <details> CERRADO devuelve
               `offsetParent` no nulo y un getBoundingClientRect de 335x100 -- geometria
               guardada de cuando estuvo abierto. El motor ya no lo oculta con `display`,
               lo salta con `content-visibility: hidden` en ::details-content, y
               `offsetParent` no mira eso. Resultado: los tres tiles de #ftStreaks se
               contaban como VISIBLES con un padding que nadie esta viendo. `offsetParent`
               tambien miente al reves, con `position: fixed`, donde es null aunque el nodo
               se vea. `checkVisibility()` acierta en los dos casos. */
            if (!el.checkVisibility()) continue;
            const cs = getComputedStyle(el);
            const k = `${cs.paddingTop}/${cs.paddingLeft}`;
            vals[k] = (vals[k] || 0) + 1;
          }
          return { visibles: els.filter(e => e.checkVisibility()).length, total: els.length, vals };
        }, tab);
        const f = join(dir, `${tab}-${etqEstado}-${etqTema}-${ancho}.png`);
        await pg.locator(`.tab[data-tab="${tab}"]`).screenshot({ path: f }).catch(async () => {
          await pg.screenshot({ path: f, fullPage: true });
        });
        /* La pestana entera mide miles de pixeles de alto: comparar dos
           paddings ahi es imposible. Se recorta ademas cada contenedor de
           tiles, que es lo unico que la decision mira. */
        for (const id of CAJAS[tab]) {
          /* Recorte por caja medida, no `locator.screenshot`: ese espera a que
             el nodo quede quieto dos fotogramas y #ftStreaks nunca lo queda
             (se repinta solo), asi que agotaba el tiempo y se perdia justo el
             contenedor que NO es grupo de metricas -- el termino de comparacion
             de toda la decision. */
          /* El recorte va en coordenadas de la VENTANA y sin fullPage: con
             fullPage Chromium reajusta el viewport, la pagina se reordena y las
             coordenadas tomadas antes apuntan a otra cosa -- #ftStreaks salia
             fotografiando el panel de al lado. Por eso la ventana es alta:
             para que el contenedor quepa entero sin fullPage. */
          /* `el.scrollIntoView()` no mueve nada aqui: el scroll no lo lleva la
             ventana, asi que scrollY se queda en 0 y #ftStreaks, a y=1945, cae
             fuera de cualquier recorte. Lo hace Playwright, que scrollea el
             contenedor que toque. */
          await pg.locator(`#${id}`).scrollIntoViewIfNeeded({ timeout: 5000 })
            .catch(e => { console.log(`     ⚠ no se pudo traer #${id} a la vista: ${String(e).split('\n')[0]}`); });
          const caja = await pg.evaluate(i => {
            const el = document.getElementById(i);
            if (!el || !el.checkVisibility()) return null;
            const r = el.getBoundingClientRect();
            const x = Math.max(0, r.x - 8), y = Math.max(0, r.y - 8);
            return {
              x, y,
              width: Math.min(r.width + 16, innerWidth - x),
              height: Math.min(r.height + 16, innerHeight - y),
              completa: r.height + 16 <= innerHeight,
            };
          }, id);
          if (!caja) { console.log(`     ⚠ #${id} no esta visible: sin recorte`); continue; }
          if (!caja.completa) console.log(`     ⚠ #${id} no cabe en la ventana: el recorte va cortado`);
          await pg.screenshot({ path: join(dir, `caja-${id}-${etqEstado}-${etqTema}-${ancho}.png`), clip: { x: caja.x, y: caja.y, width: caja.width, height: caja.height }, animations: 'disabled' })
            .catch(e => { console.log(`     ⚠ recorte #${id} fallo: ${String(e).split('\n')[0]}`); });
        }
        hechas.push({ f, tab, estado: etqEstado, tema: etqTema, ancho, abiertos, ...medida });
        console.log(`  ${tab}·${etqEstado}·${etqTema}·${ancho}  details=${abiertos}  tiles=${medida.visibles}/${medida.total}  padding=${JSON.stringify(medida.vals)}`);
      }
      await ctx.close();
    }
  }
}

await b.close();
srv.close();

/* La captura sola no prueba nada: si el estado «unificado» no deja UN solo
   padding en los tiles visibles, la maqueta no es la maqueta y la decisión se
   tomaría sobre una imagen falsa. */
const malas = hechas.filter(h => h.estado === 'unificado' && Object.keys(h.vals).length !== 1);
console.log(`\n${hechas.length} capturas en ${dir}`);
if (malas.length) {
  console.log(`❌ ${malas.length} capturas «unificado» con más de un padding: la maqueta no unifica`);
  for (const m of malas) console.log(`   ${m.f}  ${JSON.stringify(m.vals)}`);
  process.exitCode = 1;
} else {
  console.log('✅ el estado «unificado» deja un solo padding en cada captura');
}
