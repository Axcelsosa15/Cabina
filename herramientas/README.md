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

Si el ganador que imprime no explica el valor computado, **la sonda está mal, no
el navegador**: arréglala antes de seguir.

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

**Cero instancias no significa «regla muerta».** Puede significar que la semilla
no tiene ese dato. Confundir las dos cosas lleva a borrar CSS que sí pinta.

```
node herramientas/donde-viven.mjs ".cards .card,.empty"
```

## Protocolos que aplican

- **21** — no se mide compartiendo máquina. Un rojo en esas condiciones es una
  medición inválida, no un fallo: se repite en limpio.
- **14** — los recuentos de aserciones de un informe los da el runner, no la
  lectura del código.
