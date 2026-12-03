# Plan · Barras OHLC como fuente de la excursión

> Estado: **F0 y F1 integradas** — motor, lector y pantalla. F2–F4, propuesta.

## El problema, dicho sin adornos

`engine/quant/excursion.js` ya calcula MAE, MFE, uso del stop, captura de la
salida y devoluciones desde 1R. Es el módulo más accionable del motor: es lo
único que contesta *«¿está mi stop donde tiene que estar?»* y *«¿cuánto dejo en
la mesa al salir?»*.

Y casi nunca tiene con qué contestar, porque `mae` y `mfe` son **dos precios que
el usuario teclea a mano, leídos del gráfico, operación por operación**. El
propio código lo reconoce en `app.js` (panel «Ejecución»):

> «no hace falta más análisis, hace falta más registro, y un contador de progreso
> hace más por eso que un gráfico»

El contador de progreso es la decisión correcta mientras el registro sea manual.
Este plan ataca la causa: **derivar la excursión de barras OHLC importadas**, y
dejar el teclado para los casos en que no haya barras.

No se añade ni un `fetch`. Las barras entran por fichero, como ya entra el CSV
de ejecuciones. El invariante de `test/seguridad.mjs` (un solo `fetch` en toda la
app, a `NUBE_URL`) no se toca.

## La decisión de diseño que lo hace viable

**Las barras no se guardan.** Se leen, se derivan los números de esa operación, y
se tiran.

Un año de NQ en barras de 1 minuto son ~350.000 filas. `localStorage` da ~5 MB y
`cabina_docs` no es un almacén de series temporales. Guardarlas convertiría una
app de una página en una base de datos de mercado, con migración, purga y cuota.

En su lugar, el importador recorre las operaciones, para cada una toma la ventana
`[time, exitTime]` del fichero, llama al motor, y escribe **sólo el resultado
derivado** en el documento de la operación. Coste de almacenamiento `O(operaciones)`,
no `O(barras)`. La regla de la casa se mantiene: la app no recalcula ningún
número del motor, y aquí tampoco lo re-deriva en cada render.

## Esquema (aditivo, nada que migrar)

En `trades/<id>`, un campo nuevo:

```
excursion: {
  maePrecio, mfePrecio,        // los mismos dos precios que hoy se teclean
  fuente: "barras" | "manual",
  granularidadSeg,             // 60, 300, …
  barras,                      // cuántas barras cubrieron la ventana
  cobertura: "completa" | "parcial",
  ambiguo: [...codigos],       // qué quedó sin decidir a esta resolución
  huellaFichero, importadoEn
}
```

`mae` y `mfe` sueltos **siguen siendo el contrato** que lee el motor: el resto es
procedencia. Un documento sin `excursion` es anterior al campo y se lee como
`fuente: "manual"` si trae `mae`/`mfe`, y como ausente si no — nunca como cero.

## Los cuatro problemas de verdad

Todo lo demás es fontanería. Estos cuatro deciden si la cifra sirve:

### 1. El orden dentro de la barra no existe

Una barra de 1 minuto da máximo y mínimo, **no en qué orden ocurrieron**. Esto
no afecta a todo igual, y la diferencia hay que respetarla:

| pregunta | a resolución de barra |
|---|---|
| MAE y MFE como extremos de la ventana | **exacto**: el máximo de los máximos no depende del orden |
| MFE *antes de la salida* | exacto salvo en la **barra de salida**; ahí se devuelve un intervalo y se marca `ambiguo` |
| «¿habría tocado un objetivo de 2R?» | **indecidible** si una misma barra contiene stop y objetivo |

Lo indecidible sale con `null` y su razón, como el P&L no realizado. Si el
usuario quiere decidirlo, importa barras más finas: la respuesta mejora con los
datos, no con una suposición.

### 2. El huso horario no se adivina

La operación lleva fecha y hora de Nueva York (`etNow()`). El fichero de barras
viene en hora del exchange, UTC o la local del bróker, y en marzo y noviembre eso
se separa una hora. El mapeador **obliga a declarar el huso**; no hay sniffing.
El alineamiento es por intervalos semiabiertos `[t, t+granularidad)`, en un solo
sitio, con prueba de los dos domingos de cambio de hora.

### 3. El símbolo del fichero no es el de la operación

La operación dice `NQ`; el fichero dice `NQZ2026`, `MNQ1!` o `NQ 03-27`.
`QE.rootOf` resuelve la raíz, pero el emparejamiento se **confirma**, no se
adivina — igual que las columnas del CSV.

Y una validación que ahorra la peor clase de error silencioso: si la escala de
precios del fichero no encaja con el `tickSize` del contrato resuelto, se
**rechaza el fichero**. Un fichero en puntos contra un contrato en ticks produce
un MAE plausible y completamente falso; es el fallo que nadie detecta mirando.

### 4. Lo que ya había escrito a mano no se pisa

Un `mae` manual y uno derivado de barras que no coinciden son un conflicto, no
una actualización. Se enseñan los dos y elige el usuario, con la misma gramática
que `abreConflicto` usa para dos dispositivos. Nunca en silencio.

## Fases

Cada una es integrable por su cuenta y deja el producto en pie.

**F0 · Motor (puro, sin UI). HECHA.** `engine/quant/bars.js`: `instanteEnZona`,
`normalizarBarras`, `ventanaDeBarras`, `excursionDeBarras`, `objetivoAlcanzable`,
y los catálogos `AMBIGUO` y `COBERTURA`. En vez de una sola cifra devuelve **dos
cotas**: la cierta (sólo barras enteramente dentro de la operación) y la posible
(incluyendo los bordes); cuando coinciden no se advierte nada, y cuando no, se
publica `margenMae`/`margenMfe` en precio y el código `barra_parcial`.

Una barra que **empieza** en el instante de salida es entera posterior a la
operación y no entra: el borde de arriba es estricto.

67 comprobaciones nuevas en `quant.test.js` (383 → 450, 0 fallos): los dos
domingos de cambio de hora en `America/New_York` (02:30 del salto se **niega**,
01:30 de la vuelta avisa de que ocurre dos veces), fichero en otra escala de
precios, barra incoherente, duplicada, fuera de la rejilla temporal,
granularidad deducida, huecos contados, corto con los extremos invertidos,
y el contrafactual indecidible cuando stop y objetivo caben en la misma barra.
Bundle regenerado y reincrustado en `app.js`; `capa2 §15` en verde.

**F1 · Importador. LA CAPA PURA, HECHA.** `FUT.barras` —`campos`, `plan`,
`filas`, `ventana`, `previo`— al lado de `FUT.imp` y con sus mismas reglas: tú
dices qué columna es qué, el separador decimal y el orden de fecha se deciden
por columna, lo ambiguo bloquea en vez de elegirse, y lo ilegible no entra y se
dice en qué fila y por qué.

Tres decisiones propias:

- **El huso se declara.** `barras.mjs` lee el MISMO CSV en Nueva York y en UTC
  y exige que una de las dos NO cuadre. Sin esa prueba, un fichero leído con el
  huso equivocado daría un MAE creíble sacado de barras de otra hora del día,
  sin un solo error en pantalla.
- **El instrumento lo dice la operación, no el fichero.** Eso quita del alcance
  la tabla de emparejamiento de símbolos que el plan original pedía, y la
  rejilla del tick comprueba la afirmación: un fichero de otro contrato o en
  otra escala se rechaza entero.
- **Una operación sin hora de entrada o de salida no tiene ventana**, y se dice;
  no se supone el cierre de la sesión ni la medianoche.

38 comprobaciones en `test/barras.mjs`, incluida una que afirma que la vista
previa **no escribe nada**. Un hueco dentro de la ventana no invalida el
fichero —el mercado cierra— pero baja la cobertura a parcial.

**La pantalla, HECHA.** Un bloque plegado dentro del editor de la operación,
al lado de los dos campos que rellena. Dos decisiones:

- **Va dentro del editor, no en un diálogo propio.** El editor es uno solo:
  abrir otro encima robaría una edición a medias, que es justo lo que
  `avisaConflicto` se niega a hacer.
- **No escribe en el almacén.** Rellena los campos de MAE y MFE y nada más;
  guardar sigue siendo el botón de guardar, con su validación y su única puerta
  de escritura. Por eso tampoco puede pisar nada en silencio: el valor viejo
  está delante, en su campo, hasta que alguien pulsa. `barras-ui.mjs` lo afirma
  contando las operaciones del almacén antes y después de pulsar.

La operación se lee del **formulario vivo**, no de la foto de al abrir el
editor: en una operación nueva la foto está vacía, y en una existente no recoge
la hora que acabas de corregir dos campos más arriba. Lo descubrió la prueba de
pantalla, no el lector.

19 comprobaciones en `test/barras-ui.mjs`, de fichero a cifra guardada.

**Lo que sigue sin estar comprobado**, y queda como UNKNOWN en la compuerta: que
un export de barras REAL (TradingView, bróker) se lea como se cree. Los CSV de
las pruebas son sintéticos, y para eso hace falta un fichero de verdad en
`test/fixtures/`.

**Lo que F1 deja fuera a propósito:** la procedencia (`excursion.fuente`,
huella del fichero, granularidad) no se guarda todavía. En este flujo no hace
falta —quien pulsa está viendo las dos cifras y decide— pero F2 la necesita,
porque un relleno retroactivo en lote sí tiene que poder distinguir lo derivado
de lo teclado sin nadie delante.

**F2 · Relleno retroactivo.** Una pasada sobre el histórico con previa por
operación (antes/después, y las que el fichero no cubre, con su razón). Mismo
contrato de deshacer.

**F3 · Lo que se desbloquea.** Con MAE/MFE en la mayoría de las operaciones, el
panel «Ejecución» deja de ser un contador y el intervalo de confianza de
`analizarExcursion` empieza a significar algo. Entra el recorte de stop con su
CI, y el histograma de *cuándo* llega el MFE («tus ganadoras hacen pico a los 7
minutos y las sueltas a los 40»).

**F4 · Laboratorio de salidas.** Contrafactuales sobre la misma ventana: objetivo
fijo en R, trailing por ATR, stop por tiempo. Cada política con su curva y su CI,
y **la celda vacía cuando la barra no permite decidir el orden** — una política
que gana sólo en las operaciones decidibles no gana.

## Qué hay que vigilar

- `test/seguridad.mjs` debe seguir contando **un** `fetch`.
- El tamaño de `trades/<id>` crece unos pocos cientos de bytes; el respaldo JSON
  y su huella (`bkSellos`/`bkVerifica`) tienen que seguir cuadrando.
- Un fichero de barras grande no puede bloquear la pestaña: trocear la lectura
  y rendir el hilo, con el mismo patrón con que `bootstrapCI` acota repeticiones.
- Nuevas pruebas de navegador: `test/barras.mjs` (importador, previa, deshacer) y
  `test/excursion-barras.mjs` (procedencia, conflicto con lo manual, celdas
  vacías con su razón). Las dos a la compuerta.

## Por qué esta y no otra

| alternativa | por qué no primero |
|---|---|
| Precios en vivo / P&L no realizado | rompe el invariante del único `fetch`, añade dependencia de un tercero, y no mejora ninguna decisión pasada |
| Más estadísticas sobre las 160 | el límite ya no es el cálculo; es el dato que falta |
| Partir `app.js` (20.900 líneas) | hace falta, pero no es una función: va en su propio plan |

Esta fase convierte un módulo del motor ya escrito y ya probado en el análisis
más accionable de la app, sin red, sin dependencias y sin tocar un solo invariante.
