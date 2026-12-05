# Pruebas

Conducen la app real en Chromium (Playwright) contra `index.html`: abren la página,
meten operaciones por el formulario y leen lo que sale en pantalla. `correr.mjs` las
lanza una por proceso y da en rojo tanto un código de salida ≠ 0 como cualquier `❌`
en la salida.

```sh
npm test               # todas
npm test cuentas       # las que empiezan por «cuentas»
npm run compuerta      # todas + la tabla de la cadena (CI)
```

## Qué vigila cada una

| archivo | |
|---|---|
| `capa.mjs` | Cabina y Futuros dan el mismo número para las mismas magnitudes |
| `capa2.mjs` | guardián sin navegador: una sola definición de cada cálculo, motor incrustado = bundle, cero `window.claude` |
| `equivalencia.mjs` | la tarjeta de cuenta contra el motor, y los dieciséis números dorados de antes de consolidar; fees fuera del saldo |
| `invariantes.mjs` | relaciones que valen para cualquier entrada (largo y corto simétricos, suelo ≤ saldo inicial, …) y módulos fuente = bundle vivo en la app |
| `edge.mjs` | cada fórmula de Métricas / Edge contra la cuenta hecha a mano |
| `radiografia.mjs` | la Radiografía no repite Sharpe ni caída máxima, y mide sobre el capital real |
| `prop.mjs` | el contrato de la firma por cuenta |
| `versiones.mjs` | el contrato de la firma **versionado**: la vigencia por fecha, y que una cuenta anclada a la v1 no cambie cuando aparece la v2 |
| `versiones-ui.mjs` | el panel del editor: crear versión sin mutar la que rige, anclar/soltar, cuenta plana y ancla perdida |
| `signos.mjs` | la cantidad y la comisión son magnitudes: un menos en «Comisiones $» no suma dinero, y el journal y Métricas dan el mismo número |
| `errores.mjs` | las cuatro categorías de error |
| `tesis.mjs` · `inv2.mjs` | tesis por jugada · rendimiento de una inversión |
| `rapido.mjs` | el registro rápido acaba en el mismo registro que el editor |
| `aviso.mjs` | precios fuera de la rejilla de ticks, stop del lado equivocado |
| `vivo2.mjs` · `vivo3.mjs` · `vivo4.mjs` | ningún número rancio tras crear, editar o borrar |
| `borrar.mjs` | borrado en masa y deshacer |
| `cmd.mjs` · `ui.mjs` · `vista.mjs` | paleta de comandos · estados vacíos · nada se sale de la pantalla |
| `primer.mjs` | el primer arranque: una cabina neutral, sin datos de nadie |
| `bienvenida.mjs` | el primer arranque **pide la cuenta**: invita una vez, deja seguir sin cuenta y no vuelve a preguntar |
| `guardado.mjs` | lo que la cabina dice cuando **no** pudo guardar |
| `sync.mjs` | diez escenarios: tras cada escritura, Cabina y Futuros dan el mismo número sin recargar |
| `cuentas.mjs` | login, sesión, token caducado, escritura con el `user_id` correcto |
| `capturas.mjs` | subir, ver, aislar, borrar y respaldar capturas del bucket privado |
| `capturas-locales.mjs` | sin cuenta: adjuntar, recargar desde IndexedDB, respaldar y borrar capturas locales |
| `importar.mjs` | la frontera de importación de **respaldos**: nada de basura dentro, nada legítimo perdido |
| `mapeador.mjs` | importar un **CSV del bróker** (fase 1 de `docs/IMPORTAR.md`): la columna elegida se lee por esa columna, lo ilegible no entra, nada se escribe antes de la vista previa, y lo importado no se juzga como si hubiera tenido un plan |
| `barras.mjs` | derivar el **MAE y el MFE de una operación desde un CSV de barras OHLC** (F1 de `docs/PLAN_BARRAS_EXCURSION.md`): el huso se declara y el mismo fichero en otra zona NO cuadra, un fichero fuera de la rejilla del tick no entra, una operación sin hora no tiene ventana, lo escrito a mano no se pisa, y la vista previa no escribe nada |
| `barras-ui.mjs` | la **puerta del CSV de barras dentro del editor**: vive en el editor que ya hay y no abre un segundo diálogo, los desplegables empiezan en «— ninguna —», el huso declarado cambia el resultado en pantalla, y pulsar rellena los dos campos **sin escribir en el almacén** — guardar sigue siendo el botón de guardar |
| `integridad.mjs` | los sellos del respaldo: una copia truncada o dañada no pasa por entera |
| `sello.mjs` | un documento viejo no pisa uno nuevo, ni en la configuración ni en una ficha |
| `conflicto.mjs` | dos dispositivos sobre el mismo documento: el que llega tarde no pisa y ve conflicto; el diálogo enseña las dos versiones y no elige |
| `sesion-modelo.mjs` | sin navegador: la tabla de transiciones de la sesión, las versiones del plan (reducir aplica, relajar propone), el límite que no se levanta cambiando la regla, y cierre/reapertura con historial |
| `sesion-flujo.mjs` | lo mismo recorrido en la app: la cuenta de la sesión no sigue al filtro, el límite sobrevive a subir la regla y a recargar, se puede registrar lo ocurrido en límite, teclado a 390 px, días heredados y sesión abierta del día anterior |
| `cola-timeout.mjs` | la respuesta que se pierde DESPUÉS de que la base escribió: editar, crear y borrar no duplican ni levantan un conflicto contra la propia escritura; si escribió otro dispositivo, sí |
| `respaldo-sesion.mjs` | ida y vuelta entera: sesión con dos versiones del plan y una operación, exportada con el botón e importada en un navegador vacío, comparada documento a documento |
| `layout-datos.mjs` | guardar, cancelar y restablecer la distribución dejan `cabina-mnq:v1` byte a byte igual; unas preferencias de vista rotas (JSON truncado, panel retirado, tipos equivocados) no impiden arrancar |
| `diagnostico.mjs` | el diagnóstico de Ajustes y su exportación sin nombres, notas ni importes |
| `db.mjs` | **arranca un Postgres de verdad**, aplica las migraciones del repositorio y corre las pruebas SQL (concurrencia, aislamiento, capturas). Salta y lo dice si la máquina no tiene servidor |
| `seguridad.mjs` | un solo `fetch`, a la nube; clave publicable; imágenes filtradas |
| `servida.mjs` · `humo.mjs` | la página servida por HTTP, como en Pages |
| `lanzamiento.mjs` | lo mínimo para que alguien que no es el autor pueda usarla |

## Herramientas (no son pruebas)

| | |
|---|---|
| `correr.mjs` | el runner |
| `compuerta.mjs` | la tabla PASS / FAIL / UNKNOWN de la cadena entera |
| `nube-doble.mjs` | el doble de Supabase: auth, `cabina_docs` con RLS, bucket `capturas`, fallos a propósito (incluido `pierdeRespuesta`: aplica la escritura y pierde la respuesta) |
| `espera.mjs` | esperar a una condición, no al reloj |

El motor tiene sus propias pruebas en `engine/quant/quant.test.js` (sin navegador).
