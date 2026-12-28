# Plan de Cabina

Cabina sigue siendo una sola página en JavaScript, sin framework ni build.
El español es la lengua de la interfaz. Los datos viven en el navegador o,
con cuenta, en Supabase, con el esquema que ya está. Este plan no cambia
formatos ni la base.

Cada etapa termina cuando se cumplen sus criterios, medidos, no cuando
«se ve mejor».

## Etapa 1 · Lectura y peso muerto

**Objetivo.** Que el journal y la curva se lean de un vistazo, y que el
repositorio no arrastre un segundo host ni un segundo esquema que nadie usa.

**Entregas.**

- Filas del journal en una línea: fecha, cuenta, setup y precio no se parten
  a media palabra. La lección sí puede partir, por palabras.
- La curva de equity usa el color de ganancia o de pérdida según el tramo.
  El eje de analítica no repite la misma etiqueta cuando el recorrido es
  corto sobre un saldo grande.
- El aviso de demo cabe en una fila en el teléfono y conserva el texto.
- Inicio no dice LISTA en verde si faltan la pérdida máxima, el checklist
  o la pre-sesión. Con el mercado cerrado no salta «Pre-sesión de Asia
  incompleta». El alta de cuenta se numera 01–04 en el orden en que se lee,
  y lo que no es el nombre queda detrás de «Más detalles».
- En el teléfono el cuarto destino del dock es Calendario. Diario sigue
  en Más. El botón primario de registrar es el mismo verde en la barra y
  en las páginas. Los iconos de esta misma página pueden cargarse: `img-src`
  incluye `'self'`.
- Fuera: `netlify.toml`, el esquema Drizzle y las migraciones de Netlify
  Database. No tenían RLS y no los lee la aplicación. El esquema vigente
  sigue en `supabase/migrations`.
- Esta página.

La navegación visible queda en ocho destinos. Las rutas viejas siguen
abriendo su panel: `#estadisticas` es la pestaña Estadísticas dentro de
Analítica, `#historial` y `#diario` viven en Operaciones, y
`#playbook`, `#ideas` y `#calc` viven en Estudio. `#edge?parte=estadisticas`
también llega.

**Lo que era la etapa 2 y ya está aquí.** Ocho destinos en la barra.
Analítica reúne Estadísticas, Correlaciones e Insights. Operaciones reúne
Historial y Diario. Estudio reúne Estrategias, Oportunidades y Calculadora.
Inicio ya no repite el calendario ni el bloque «Preparación» de dentro de
la sesión. La tira de P&L y riesgo restante se conserva: antes de iniciar es
el único sitio de Inicio que lo dice. En el teléfono las operaciones van
agrupadas por día, una fila cada una y el detalle al tocar; el día con más de
una dice cuántas y su total. Ajustes usa el mismo tamaño de título que
el resto.

**Hecho cuando.**

- `test/lectura-visual.mjs` pasa: fila ≤ 72 px a 1440 px; a 390 px, una fila
  por operación, totales del día que cuadran y detalle al tocar; curva en positivo con `--positive`,
  etiquetas de eje únicas, aviso de demo ≤ 64 px a 390 px.
- `test/navegacion-grupos.mjs` pasa: ocho destinos visibles y los hashes
  viejos abren la pestaña nueva.
- `test/cache-publicada.mjs` pasa sin `netlify.toml`.
- `npm test` sale en verde.
- `curl -sI https://www.cabina.site/` sigue respondiendo `server: Vercel`
  con `cache-control: public, max-age=0, must-revalidate`.

## Etapa 2 · Journal y analítica al nivel de un diario de pago

Juntar Analítica, Estadísticas, Correlaciones e Insights, y meter
Historial y Diario dentro de Operaciones, ya está en la etapa 1. Aquí
queda lo que esa unión todavía no responde.

**Objetivo.** Que Operaciones y Analítica respondan, sin salir de la
pantalla, las tres preguntas del día: cuánto llevo, dónde lo gané o lo
perdí, y si el drawdown de la cuenta prop sigue dentro del contrato.

**Entregas.**

- En Resumen, la curva de P&L neto (desde cero) y la de equity de la cuenta
  se distinguen por el título, no sólo por la escala.
- El calendario de P&L y el desglose por setup, hora y dirección quedan
  visibles sin abrir tres pliegues.
- La tabla permite fijar las columnas que se leen siempre (fecha, instrumento,
  dirección, P&L) y el resto sigue en el desplazamiento horizontal.
- Una operación abierta se distingue de una cerrada sin leer la nota.

**Hecho cuando.**

- Con la demo, a 1440 px, P&L neto, curva y calendario caben en los primeros
  900 px de Resumen, medido con `getBoundingClientRect`.
- Ninguna cifra de Resumen contradice la de Analítica para el mismo filtro
  (la compuerta de equivalencia que ya existe sigue en verde).
- A 390 px la tabla no desborda el documento; el desplazamiento es el de
  la tabla.

**Estado.** Cumplido en esta tanda. Resumen titula «P&L neto desde cero» y
«Equity de la cuenta», enseña el calendario y el desglose por setup, hora y
dirección sin pliegues, fija las columnas de lectura y marca la operación
abierta. Lo vigila `test/etapa2-journal.mjs`.

## Etapa 3 · Primer uso

**Objetivo.** Quien abre Cabina por primera vez sabe el siguiente paso:
escribir las reglas, crear o nombrar la cuenta, y registrar una operación
real. Sin datos de relleno.

**Entregas.**

- Inicio, vacío, muestra una sola acción primaria y dice dónde quedarán
  los datos (este navegador, o una cuenta).
- La plantilla de reglas se carga con un botón y se puede borrar entera.
- La guía de tres pasos sigue siendo opcional y no escribe operaciones.

**Hecho cuando.**

- Un navegador virgen, a 390 y a 1440 px, muestra la barra de cuenta y un
  vacío con botón, y el resto de la cabina acepta clics (la prueba de
  bienvenida no puede ponerse roja).
- Completar la guía no crea trades ni cuentas. Ya lo vigila
  `test/experiencia-ui.mjs`; se mantiene.

**Estado.** El vacío de Inicio, el aviso de dónde se guardan los datos y la
plantilla de reglas (carga en un clic y borrado entero) ya están. Lo vigila
`test/etapa3-primer-uso.mjs`. La guía de tres pasos sigue opcional.

## Etapa 4 · Que otra persona pueda vivir en ella

**Objetivo.** Un trader que no es el autor instala la app, entra con su
cuenta y no ve datos ajenos. El inglés cubre lo que la interfaz genera,
no sólo el cromo estático.

**Entregas.**

- Los mensajes que escribe el JavaScript (avisos, errores, vacíos) entran
  en el mismo diccionario que el cromo, o se documenta cuáles quedan en
  español y por qué.
- La instalación en el teléfono se comprueba en un aparato real y el
  resultado pasa de UNKNOWN a una nota con fecha en la compuerta.
- El alta de cuenta contra el proyecto Supabase real se recorre una vez
  y se anota en `docs/COMPARTIR.md` qué faltaba en Site URL y Redirect URLs.

**Hecho cuando.**

- Un segundo usuario de prueba, en el proyecto real, lee 0 filas del
  primero. El SQL de aislamiento ya existe; falta corrida con fecha.
- Cambiar a inglés no reescribe notas, nombres de cuenta ni instrumentos.
  La prueba de idioma sigue en verde y cubre al menos los avisos de
  guardado y de conflicto.

## Etapa 5 · Cobrar, sin mentir el modelo

**Objetivo.** Decidir si Cabina se cobra y, si se cobra, qué es de pago.
La licencia AGPL-3.0 obliga a publicar el código de una versión que se
ofrezca como servicio. El modo local no puede quedar detrás de un pago:
es la copia que funciona sin red y sin cuenta.

**Entregas.**

- Una página, no código, con tres opciones y una recomendación: seguir
  gratis, pago por la sincronización y las capturas, o pago por un
  informe exportable. La recomendación dice qué no se cobra.
- Si se elige pago, el cobro vive fuera de la página estática (un enlace,
  no una pasarela incrustada) y no toca el esquema hasta que haya un
  diseño de la fila que guarda el derecho.

**Hecho cuando.**

- El dueño marca una opción en este documento.
- Ninguna etapa anterior queda bloqueada por esta: se puede no cobrar
  y el producto sigue entero.
