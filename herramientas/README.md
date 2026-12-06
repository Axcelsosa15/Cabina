# herramientas/ — ayudas de migración de CSS

**No son pruebas.** No las descubre `test/correr.mjs` (que escanea sólo `test/`)
ni las corre la compuerta. Son instrumentos de medida para los PRs que
consolidan CSS: existen porque en este fichero **no se puede verificar un cambio
de cascada leyendo el código**. La especificidad calculada a mano ya falló una
vez, y una regla puede estar escrita, parecer correcta y no pintar nada.

Las tres sirven lo que publica GitHub Pages, igual que las suites
(`test/publicado.mjs`), y siembran el mismo `localStorage` (`test/espera.mjs`).

## `medir-estilo.mjs <salida.json>`

Snapshot del estilo **computado** de 22 primitivas en las 16 pestañas, en 9
escenarios: dos temas × tres anchos (390/834/1366) más las tres densidades.
Escribe un JSON e imprime, por escenario, qué propiedades tienen más de un valor
— es decir, dónde la primitiva aún no tiene una sola definición.

Se corre **antes y después** del cambio y se diffean los dos JSON. El diff debe
estar vacío salvo donde el delta sea intencionado, y entonces se declara en el
PR. Así se vio que el PR #175 cambiaba 8 valores de 648, ni uno por accidente.

Dos cosas que la hacen válida, y por las que no vale una versión «sencilla»:

- **La activación de la pestaña no se puede tragar.** A 390px el bloque móvil
  oculta doce de las dieciséis pestañas en favor del menú «Más»: el clic falla,
  y si el fallo se ignora la pestaña no se activa, ningún descendiente tiene
  `offsetParent`, y la primitiva sale con **cero** instancias. Medido: se
  activaban **4 de 16**. Un diff habría dicho «sin diferencias» sobre CSS que
  nunca se midió. Ahora se intenta el clic (la vía real), si no activa se enruta
  por hash, y si tampoco **se lanza**.
- **Las instancias ocultas también se miden**, en un cubo `·oculta` aparte.
  Filtrarlas dejaba la cobertura en una fracción: `.tile` tiene 27 instancias a
  1366px y sólo 4 visibles. Van en otro cubo porque `getComputedStyle` de un
  nodo oculto resuelve lo especificado y no lo usado, y mezclarlos inventaría
  divergencias.

```
node herramientas/medir-estilo.mjs /tmp/antes.json
# … editar index.html …
node herramientas/medir-estilo.mjs /tmp/despues.json
```

## `quien-gana.mjs "<selector>" "<prop,prop>" [ancho] [tab]`

Sonda CDP (`CSS.getMatchedStylesForNode`). Imprime las reglas que casan con el
nodo **en orden de cascada, con su línea en `index.html`**, cuál gana por
propiedad, y el valor computado de verdad para contrastarlo.

Dos trampas que la sonda ya sortea, y por las que no vale un
`getMatchedStylesForNode` ingenuo:

- CDP lista **todas** las longhand que una regla podría tocar, con valor vacío.
  Contarlas como declaradas hace que señale ganadora a una regla que no declara
  nada de lo preguntado.
- Pero el valor también viene vacío cuando se declara **por atajo**
  (`background: var(--x)` deja `background-color` vacío y pone el valor en
  `shorthandEntries`). Descartar los vacíos sin más la dejaría ciega a los
  atajos, que es como está escrito casi todo el fondo de este fichero.

- Y había un tercer caso: sólo miraba `matchedCSSRules`, nunca `m.inlineStyle`.
  En un nodo con `style="..."` el ganador contradecía al computado. Pasa de
  verdad aquí: `#panelCabCal > .body` lleva `style="padding:12px"`
  (`index.html:5964`) y la sonda atribuía su padding a una regla de hoja. Ahora
  hay cuatro niveles — hoja normal, **en línea** normal, hoja `!important`, en
  línea `!important` — y el ganador sale del nivel más alto.

Si el ganador que imprime no explica el valor computado, **la sonda está mal, no
el navegador**: arréglala antes de seguir. Las tres veces que ha fallado han sido
de esta misma familia: callar en vez de fallar.

```
node herramientas/quien-gana.mjs ".tile .v" "font-size,letter-spacing" 1366 cabina
```

## `donde-viven.mjs "<sel,sel>"`

Cuenta instancias de cada selector por pestaña, preguntándoselo al DOM. Responde
la pregunta que decide si un cambio es seguro: *¿esto existe, y dónde?*

Es lo que demostró que `.tab:not([data-tab="estudio"]) …` no protege nada —
Estudio tiene cero instancias de `.tile`, `.panel`, `.empty` y `.toolbar`, porque
usa `.study-*` en exclusiva — y que `.cards .card` no se podía medir hasta
sembrar un playbook y una idea en `test/semilla.json`.

**Cero instancias no significa «regla muerta».** Hay dos causas distintas de un
cero falso, y las dos llevan a borrar CSS que sí pinta:

1. la semilla no tiene ese dato (lo de `.cards .card`);
2. **el contenido se renderiza sólo con su pestaña activa.** Correlaciones e
   Insights no pueblan su contenido mientras Cabina está activa
   (`app.js:16941`, `20782`). Por eso la herramienta visita y asienta **las 16
   pestañas** antes de contar, enrutando por hash, y lanza si una no activa.
   Escaneando el documento una vez desde la pestaña inicial daban 0; visitándolas
   dan 3 y 1 paneles.

Separa además **total** de **visibles**, porque `medir-estilo.mjs` sólo computa
las visibles en su cubo principal, y saber la diferencia es saber qué parte de
una primitiva queda sin verificar.

```
node herramientas/donde-viven.mjs ".cards .card,.empty"
```

## `capturas-tile.mjs` — las dos opciones de padding del tile, en imagen

Captura Operaciones e Inversiones con todas las secciones desplegadas, a 1366 y
390, en claro y oscuro, en dos estados: tal cual está hoy y con un solo padding
(12/16) forzado en tiempo de ejecución con `addStyleTag`. No edita `index.html`.
Las posiciones de Inversiones se siembran por la puerta de la app
(`INV.createPosition`), no en `test/semilla.json`: la semilla la comparten las
137 suites y no se mueve por una captura.

Comprueba lo que fotografía: si el estado «unificado» no deja **un solo**
padding en los tiles visibles de cada captura, termina en rojo. Una imagen que
no es la maqueta que dice ser es peor que ninguna imagen.

```
node herramientas/capturas-tile.mjs /ruta/de/salida
```

## La trampa de la visibilidad: `offsetParent` miente

Medido en Chromium 158: un nodo dentro de un `<details>` **cerrado** devuelve
`offsetParent` no nulo y un `getBoundingClientRect` de 335×100 — geometría
guardada de cuando estuvo abierto. El motor ya no lo oculta con `display`: lo
salta con `content-visibility: hidden`, y `offsetParent` no mira eso.
`offsetParent` miente también al revés, con `position: fixed`, donde es `null`
aunque el nodo se vea.

Consecuencia concreta: los tres tiles de `#ftStreaks` se contaban como visibles
con un padding que nadie estaba viendo. Las tres herramientas usan ahora
`el.checkVisibility()`, que acierta en los dos casos. Cualquier medición tomada
antes de este cambio tiene el cubo «visible» contaminado y hay que repetirla.

## Protocolos que aplican

- **21** — no se mide compartiendo máquina. Un rojo en esas condiciones es una
  medición inválida, no un fallo: se repite en limpio.
- **14** — los recuentos de aserciones de un informe los da el runner, no la
  lectura del código.
