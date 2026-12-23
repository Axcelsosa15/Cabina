/* EL SISTEMA VISUAL ES UNO, Y LAS OCHO PESTAÑAS LO COMPARTEN.
   ─────────────────────────────────────────────────────────────────────────────
   QUÉ AFIRMA ESTE ARCHIVO, Y POR QUÉ ASÍ.

   El rediseño pedía que CABINA se sienta como UNA aplicación: la misma primitiva
   —un panel, un botón, un campo, una cabecera de tabla— tiene que verse igual en
   cualquier pestaña. Eso no se comprueba mirando capturas: se comprueba
   preguntando al navegador por el estilo COMPUTADO de TODAS las instancias
   visibles de cada primitiva, en todas las pestañas y con datos, y exigiendo UN
   SOLO valor por propiedad. Si hay dos, hay dos sistemas.

   POR QUÉ «TODAS LAS INSTANCIAS» Y NO «LA PRIMERA DE CADA PESTAÑA». El primer
   intento comparaba la primera coincidencia por pestaña y daba divergencias que
   no existían: en METRICAS/EDGE la primera `.btn` es `.primary` y en CABINA no,
   así que comparaba un botón de acento contra uno llano. Medir mal produce
   defectos imaginarios, y perseguirlos habría «arreglado» cosas que estaban
   bien.

   LO QUE ESTE ARCHIVO ENCONTRÓ CUANDO SE ESCRIBIÓ (y ya está arreglado):

     · La tabla de desglose de ESTUDIO se montaba con estilos en línea y SIN
       `class="t"`, así que se quedaba fuera del sistema de tablas: cabeceras en
       #b7c4d0 a 10px con 0.075em contra #A2AAB9 a 10.5px con 0.1em del resto, y
       celdas con borde #26313c contra #1E2531. Las 40 cabeceras de las ocho
       pestañas ahora dan un solo valor en cada propiedad.
     · Los tres niveles de color de texto no existían por un comentario de CSS
       sin cerrar. Eso lo vigila `tokens.mjs`; aquí se nota porque sin ellos
       media aplicación computa el mismo color y la jerarquía desaparece.

   LAS EXCEPCIONES SE NOMBRAN, NO SE IGNORAN. Una excepción sin motivo escrito es
   una grieta por la que entra el siguiente desajuste:

     · LOS CALENDARIOS. Los dos paneles de calendario llevan `padding:12px` en
       línea en vez de los 16/17px del resto: la rejilla del mes necesita el
       ancho, y es una razón óptica declarada, igual que la escala de espacio del
       propio sistema permite. Son dos, y coinciden entre sí.
     · EL COLOR DE UN BORDE QUE NO SE DIBUJA. Una celda con
       `border-bottom-width: 0` computa el color heredado, que no se ve. Se
       midió: las 328 celdas con borde de 1px tienen TODAS el mismo color; los
       otros cinco valores estaban todos sobre bordes de 0px. Comparar sin
       filtrar por ancho inventa cinco divergencias invisibles.
     · EL TILE, QUE SON DOS PRIMITIVAS. Dentro de un grupo de métricas vale
       18/18 px y fuera de uno 12/16. Es una regla con contexto
       (`index.html:3839`), decidida viendo las capturas de las dos opciones en
       el PR 1-A′, y `--panel-space` la hace seguir la densidad. Se escribe en
       dos selectores en vez de en una excepción con dos valores: así cada
       primitiva sigue exigiendo UN valor, que es lo que vigila esta prueba.
     · LO QUE SIGUE OCULTO DESPUÉS DE ABRIR LA PESTAÑA. Los tiles de
       Inversiones sólo aparecen con posiciones (`app.js:14582` oculta
       `#ivOverview` sin datos). Se miden en un cubo `·oculta` aparte, porque
       en un nodo oculto `getComputedStyle` resuelve los valores especificados
       y no los usados. Cada cubo exige un solo valor por su cuenta; mezclarlos
       inventaría divergencias.
     · LAS VARIANTES SEMÁNTICAS. `.chip.inv` es azul y `.chip.fut` es teal porque
       significan inversión y futuros; `td.r.pos` y `td.r.neg` llevan el color de
       la ganancia y de la pérdida. Eso es el sistema haciendo su trabajo, no
       rompiéndose, así que las primitivas se eligen con selectores que excluyen
       la variante y el color semántico se queda fuera de la comparación.

   SABOTAJES CORRIDOS, al pie del archivo. */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEMILLA, asentado } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
/* LAS ONCE. Esta lista, la de `vista`, la de `idioma` y la de `seguridad` se
   escriben a mano, y cada una se quedó corta en su momento: `estudio` faltaba
   desde que se creó, `cuentas` desde el ciclo de vida, `historial` desde que
   las dos familias se juntaron en una tabla. Añadir una pestaña es venir a las
   cuatro; que haya que venir es la señal, no la molestia. */
const TABS = ['cabina', 'futuros', 'cuentas', 'edge', 'invest', 'historial', 'playbook', 'ideas', 'estudio', 'calc', 'ajustes', 'calendario', 'diario', 'estadisticas', 'correlaciones', 'insights'];

/* nombre → [selector, propiedades]. El selector excluye las variantes
   semánticas; `.panel .body` excluye los calendarios por su contenedor. */
const PRIM = {
  'panel':             ['section.panel', ['border-top-color', 'border-top-left-radius']],
  'cabecera de panel': ['.panel > header', ['border-bottom-color']],
  'titulo de panel':   ['.panel > header h2', ['font-size', 'letter-spacing', 'color']],
  'cuerpo de panel':   ['.panel:not(:has(.cal)) > .body', ['padding-top', 'padding-left']],
  /* EL TILE SON DOS PRIMITIVAS, NO UNA CON EXCEPCIÓN. Medido en el PR 1-A′:
     dentro de un grupo de métricas vale 18/18 px (`index.html:3839`, que sigue
     `--panel-space` y por tanto la densidad) y fuera de uno vale 12/16. No es
     un desajuste: es una regla con contexto, y se decidió conservarla viendo
     las capturas de las dos opciones. Escribirla en DOS selectores es lo que
     mantiene vivo el invariante «un valor por primitiva»; una excepción con
     dos valores en una sola fila lo apagaría justo donde hace falta. El mismo
     patrón que `.panel:not(:has(.cal)) > .body` usa para los calendarios. */
  'tile de metricas':  [':is(.metric-overview,.metric-grid) > .tile', ['padding-top', 'padding-left']],
  'tile suelto':       ['.tile:not(:is(.metric-overview,.metric-grid) > .tile)', ['padding-top', 'padding-left']],
  'boton primario':    ['.btn.primary:not(.sm):not(.gated)', ['background-image', 'color']],
  'campo numerico':    ['input[type=number]', ['border-top-left-radius', 'min-height', 'background-color']],
  'desplegable':       ['select', ['border-top-left-radius']],
  'cabecera de tabla': ['th', ['color', 'font-size', 'letter-spacing']],
  'celda con borde':   ['td', ['border-bottom-color']],
  'estado vacio':      ['.empty', ['border-top-color', 'border-top-left-radius', 'color']],
};

/* SERVIA EL HTML PARA CUALQUIER RUTA. Con la aplicación dentro del documento
   daba igual; desde que la página pide `./app.js`, el navegador recibía HTML
   donde esperaba un script, lo rechazaba por MIME y la página no arrancaba.
   `sirvePublicado` sirve lo que sube Pages —leído del propio workflow— y 404
   para lo demás, que es lo que hace útil a estas pruebas. */
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;

const b = await chromium.launch();
const pag = await (await b.newContext({ viewport: { width: 1500, height: 1000 } })).newPage();
await pag.goto(BASE);
await pag.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

/* primitiva → propiedad → valor → [quién] */
const mapa = {};
for (const t of TABS) {
  await pag.evaluate(t => document.querySelector('#tabnav .tabbtn[data-tab="' + t + '"]').click(), t);
  /* Al DATO, no al reloj: la pestaña está lista cuando su panel está activo. */
  await pag.waitForFunction(x => {
    const el = document.querySelector(`.tab[data-tab="${x}"]`);
    return el && el.classList.contains('active');
  }, t, { timeout: 10000 });
  /* UNA CLASE YA CAMBIADA NO ES UNA TRANSICION YA TERMINADA.
     `.tab.active` se pone de golpe, pero los elementos que hay debajo llevan
     `transition`, asi que medir aqui lee colores A MEDIO INTERPOLAR. No es
     teorico: CI reporto `rgb(12,18,24)` en los campos numericos, un valor que
     NO ESTA en la hoja de estilo -- estan #0c1219 (12,18,25) y #0c1118
     (12,17,24) --, o sea un punto entre los dos. Verde aqui y rojo en CI, que
     es mas rapida y cae dentro de la transicion.
     Ya paso una vez y se arreglo quitando UNA fuente de perturbacion (las
     escrituras de `dataset` de la capa de idioma, ver index.html). Eso dejo la
     carrera en pie: cualquier cambio que mueva el reloj del arranque la vuelve
     a destapar, y volvio con una pestaña nueva. Se espera a las animaciones de
     los PROPIOS elementos que se van a muestrear, que es lo que `asentado`
     hace y lo que `vacios.mjs` ya hacia con el mismo sintoma.

     ESTA RAMA LLEVABA SU PROPIO ARREGLO DE LA MISMA CARRERA —muestrear dos
     veces separadas por un fotograma hasta que el valor dejara de moverse— y
     al fusionar se queda el de `main`: espera a las animaciones de los
     elementos concretos en vez de sondear, el ayudante vive en `espera.mjs`
     donde `vacios.mjs` ya lo usa, y dos arreglos de una misma carrera son
     exactamente la clase de duplicado que este repositorio persigue. */
  /* UNA PESTAÑA ACTIVA NO ES UNA PESTAÑA MOSTRANDO SUS PRIMITIVAS. Con el
     predicado de visibilidad arreglado se vio lo que `offsetParent` tapaba:
     esta prueba medía CERO tiles visibles en las 16 pestañas, porque los 27
     viven detrás de un pliegue o de una vista que hay que elegir. Contaba los
     plegados como visibles y por eso parecía medirlos. Así que la pestaña se
     abre de verdad antes de muestrear: se elige la vista que trae las
     métricas y se despliegan sus `<details>`. Lo que siga oculto después de
     esto es lo que el usuario no puede ver sin más datos, y va a su cubo. */
  await pag.evaluate(async x => {
    const raiz = document.querySelector(`.tab[data-tab="${x}"]`);
    if (!raiz) return;
    const seg = raiz.querySelector('.seg button[data-v="resumen"]');
    if (seg && !seg.classList.contains('on')) seg.click();
    for (const d of raiz.querySelectorAll('details')) {
      if (!d.open) { d.open = true; d.dispatchEvent(new Event('toggle')); }
    }
  }, t);
  await asentado(pag, Object.values(PRIM).map(([sel]) => `.tab[data-tab="${t}"] ${sel}`).join(', '));
  const r = await pag.evaluate(([tab, PRIM]) => {
    const raiz = document.querySelector(`.tab[data-tab="${tab}"]`);
    const out = {};
    for (const [nombre, [sel, props]] of Object.entries(PRIM)) {
      out[nombre] = [];
      if (!raiz) continue;
      for (const el of raiz.querySelectorAll(sel)) {
        /* `offsetParent` NO ES UNA PRUEBA DE VISIBILIDAD, y esta prueba llevaba
           midiendo con él. Medido en Chromium 158: dentro de un `<details>`
           CERRADO devuelve no nulo y `getBoundingClientRect` devuelve la
           geometría guardada de cuando estuvo abierto, porque el motor ya no
           lo oculta con `display` sino que lo salta con
           `content-visibility: hidden`, que `offsetParent` no mira. Y miente
           al revés con `position: fixed`, donde es `null` aunque el nodo se
           vea. `checkVisibility()` acierta en los dos casos. */
        const oculta = !el.checkVisibility();
        /* MEDIR SÓLO LO VISIBLE ES UN INVARIANTE A MEDIAS, y ya dio falsa
           seguridad: el PR 1-A partió en dos el padding del tile y esta prueba
           salió verde porque los 23 tiles afectados viven en secciones
           plegadas. El usuario los ve en cuanto despliega, así que cuentan.
           Van en un cubo APARTE y nunca mezclados con los visibles: en un nodo
           oculto `getComputedStyle` resuelve los valores ESPECIFICADOS, no los
           usados, y comparar las dos clases inventa divergencias. Cada cubo
           exige por su cuenta un solo valor por propiedad. */
        const q = el.getBoundingClientRect();
        if (!oculta && (!q.width || !q.height)) continue;
        const cs = getComputedStyle(el);
        /* El color de un borde que no se dibuja no es un valor del sistema. */
        if (nombre === 'celda con borde' && parseFloat(cs.borderBottomWidth) === 0) continue;
        out[nombre].push({
          oculta,
          id: `${el.tagName.toLowerCase()}${el.className ? '.' + String(el.className).trim().split(/\s+/).slice(0, 2).join('.') : ''}`,
          v: Object.fromEntries(props.map(p => [p, cs.getPropertyValue(p)])),
        });
      }
    }
    return out;
  }, [t, PRIM]);
  for (const [nombre, lista] of Object.entries(r)) {
    for (const { id, v, oculta } of lista) {
      const cubo = oculta ? `${nombre} ·oculta` : nombre;
      mapa[cubo] = mapa[cubo] || {};
      for (const [p, val] of Object.entries(v)) {
        mapa[cubo][p] = mapa[cubo][p] || {};
        (mapa[cubo][p][val] = mapa[cubo][p][val] || []).push(`${t}·${id}`);
      }
    }
  }
}
await b.close(); srv.close();

console.log('\n═══ UNA SOLA DEFINICIÓN DE CADA PRIMITIVA EN LAS OCHO PESTAÑAS ═══');
for (const [base, [, props]] of Object.entries(PRIM)) for (const cubo of [false, true]) {
  const nombre = cubo ? `${base} ·oculta` : base;
  const vistas = mapa[nombre] || {};
  const total = vistas[props[0]] ? Object.values(vistas[props[0]]).flat().length : 0;
  /* Cero instancias OCULTAS no es un defecto: lo normal es que una primitiva
     no tenga ninguna detrás de un pliegue. Cero VISIBLES sí: es que la prueba
     no midió nada, y eso ya pasó una vez en este repositorio con siete pruebas
     sobre un fichero viejo. */
  if (!total) {
    if (!cubo) ok(false, `${nombre}: hay instancias que medir`, 'NINGUNA instancia visible en ninguna pestaña, ni con la semilla');
    continue;
  }
  const malas = props.filter(p => Object.keys(vistas[p] || {}).length > 1);
  ok(malas.length === 0, `${nombre.padEnd(26)} un solo valor en cada propiedad`,
     malas.length
       ? malas.map(p => `${p}: ` + Object.entries(vistas[p]).sort((a, z) => z[1].length - a[1].length)
           .map(([v, q]) => `${q.length}× ${v.slice(0, 34)} (${q[0]})`).join(' ≠ ')).join(' | ')
       : `${total} instancias · ${props.join(', ')}`);
}

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);

/* SABOTAJES (15/10/2026). Cada uno rojo por su propia aserción, con exit 1, y al
   restaurar el fichero la prueba volvió a verde con un diff vacío. Los mensajes
   son los que imprimió de verdad:

   1 · devolver la tabla de ESTUDIO a sus estilos en línea y sin `class="t"`
         ❌ cabecera de tabla
              color:         34× rgb(162, 170, 185) ≠ 6× rgb(183, 196, 208)
              font-size:     34× 10.5px             ≠ 6× 10px
              letter-spacing:34× 1.05px             ≠ 6× 0.75px

   2 · dar a los paneles de UNA pestaña otro radio
         ❌ panel
              border-top-left-radius: 31× 14px ≠ 4× 4px (calc·section.panel)
       Y una lección que vale más que el sabotaje: el primer intento NO hizo
       nada. La regla se insertó al PRINCIPIO de la capa unificada, y
       `.tab[data-tab="calc"] .panel` tiene la misma especificidad que
       `.tab:not([data-tab="estudio"]) .panel`, que va después y por tanto gana.
       La prueba salió verde con razón: el valor computado no había cambiado. Un
       sabotaje que no cambia lo que mide no demuestra que la prueba sirva, sólo
       que el sabotaje era inerte — y ésa es justo la confusión que este
       repositorio persigue en los verdes. Repetido al FINAL de la capa, donde sí
       gana, la fila se puso roja.

   3 · quitar la exclusión de los calendarios del selector de `cuerpo de panel`
         ❌ cuerpo de panel
              padding-top:  32× 16px ≠ 1× 12px
              padding-left: 32× 17px ≠ 1× 12px
       Es el sabotaje que prueba que la excepción está donde dice estar: si
       alguien la borra creyéndola de adorno, la prueba se lo dice.

   SABOTAJES DEL CUBO OCULTO (05/12/2026), los dos con los mensajes que imprimió:

   4 · dar otro padding a `.metric-overview > .tile`
         ❌ tile de metricas
              padding-top: 7× 18px (futuros·div.tile) ≠ 3× 27px (futuros·div.tile)
         ❌ tile de metricas ·oculta
              padding-top: 7× 18px (invest·div.tile)  ≠ 3× 27px (invest·div.tile)

   5 · dar otro padding SÓLO a `#ivSecondaryTiles .tile`, que nunca se ve con
       esta semilla porque Inversiones no tiene posiciones
         ✅ tile de metricas           10 instancias
         ❌ tile de metricas ·oculta
              padding-top: 7× 27px (invest·div.tile) ≠ 3× 18px (invest·div.tile)
         exit 1
       Éste es el que justifica el cubo. El defecto no toca ni una instancia
       visible, y es exactamente la clase de regresión que el PR 1-A introdujo
       y que esta prueba dejó pasar en verde: 23 tiles cambiados de padding,
       todos detrás de un pliegue. Sin el cubo oculto, el sabotaje 5 sale
       verde y la prueba no sirve para el suelo que el PR 1-C va a mover. */
