# Arquitectura

Una página, sin build, sin framework y sin dependencias de ejecución.

```
index.html                     el documento: HTML + CSS, sin script inline
app.js                         la app, en un IIFE (~20.700 líneas)
  ├─ QuantEngine (incrustado)  todo el cálculo de dinero, riesgo y estadística
  ├─ almacén                   una interfaz, dos sitios donde guardar, y la cola
  └─ cuentas                   login y sesión contra Supabase (fetch, sin librería)
appearance · discipline · session-break · backup-reminder · session-state
  · experience · labs .js        módulos puros que app.js consume (tema, disciplina,
                               recordatorio de pausa, recordatorio de copia, estado
                               de sesión, guía, análisis)

sw.js                          el casco sin conexión (red primero para el código)
manifest.webmanifest           lo que hace instalable la página
icon-*.png                     generados del MISMO dibujo que el favicon
privacidad · terminos · seguridad.html   texto, sin <script>, enlazadas desde el pie
.well-known/security.txt       dónde reportar un fallo (RFC 9116)
engine/quant/*.js              los 12 módulos FUENTE del motor
engine/QuantEngine.bundle.js   generado por `npm run bundle`, se incrusta a mano
supabase/migrations/           el esquema del proyecto «cabina» (tabla + bucket)
supabase/pruebas/              pruebas de aislamiento que corren contra el proyecto real
test/                          pruebas de navegador (Playwright) y guardianes
.github/workflows/             pruebas.yml (CI) · pagina.yml (GitHub Pages)
```

## Una sola fuente para cada cosa

| qué | dónde vive | quién lo vigila |
|---|---|---|
| P&L y R de dinero de una operación | `QE.calcularTradeApp` (motor) · la R **sigue al P&L** | `quant.test.js`, `radiografia` |
| R de precio («¿pasé el stop?») | `QE.rRealApp` (motor) · sólo precios | `quant.test.js` |
| riesgo en $ de una operación | `QE.calcularTradeApp` (motor) | `quant.test.js`, `capa2` |
| curva, pico, suelo, colchón de una cuenta | `QE.construirCurva`, llamado desde `acctAgg` | `equivalencia` |
| drawdown, pérdida diaria, tope de ganancia | `QE.margenDeDrawdown` · `margenDePerdida` · `topeDeGanancia` | `equivalencia` (dorados) |
| consistencia | `QE.evaluarConsistencia` | `equivalencia` |
| veredicto de la cuenta (lista / aviso / bloqueada / quemada) | `evaluateAccountRules` (app) | `cuentas`, `vista` |
| cuántos contratos es una cantidad, y cuánto es una comisión | `QE.contratosDe` y el `Math.abs` de `valuarOperacion` (motor) · las dos son **magnitudes** | `quant.test.js`, `signos` |
| qué reglas de la firma rigen una cuenta en una fecha | `reglasDe` (app) · una sola resolución de versión y ancla | `versiones` |
| si un documento que llega es más nuevo que el que hay | el sello `updatedAt` · `connectDb`, `attachDb`, `subscribeDay` | `sello` |
| si otro dispositivo escribió antes que yo | la columna `version` y el `PATCH` condicionado · `nubeDb().escribe` / `.borra` | `conflicto`, `db`, `concurrencia.sql` |
| con qué versión se queda el usuario en un conflicto | `abreConflicto` · enseña las dos y no elige | `conflicto` |
| si un respaldo llegó entero | `bkSellos` al exportar · `bkVerifica` al importar | `integridad` |
| **si toca hacer copia, y cuánto trabajo no está copiado** | `CabinaBackupReminder.evaluate` (`backup-reminder.js`, puro) · los recuentos los da `bkCuentaActual()` y son los MISMOS que se guardan al exportar, para que descargar siempre apague el aviso | `respaldo-recordatorio` |
| cómo se llega a la exportación desde fuera de Ajustes | `abreExportar()` (app) · la paleta de comandos y la barra de aviso llaman ahí: `showModal()` sobre un diálogo dentro de un panel oculto no pinta nada, y un `click()` directo sobre `#bkExport` se salta la elección de las capturas | `respaldo-recordatorio` |
| edge, Sharpe, drawdown, Monte Carlo | `QE.analizarEdge` · `metricasCurva` · `simularCuenta` | `edge`, `radiografia` |
| **MAE y MFE desde barras OHLC** | `QE.excursionDeBarras` (motor) · los extremos son exactos, y lo que la resolucion de la barra no decide sale con su codigo en `ambiguo` | `quant.test.js` |
| **si un objetivo en R se habria alcanzado** | `QE.objetivoAlcanzable` (motor) · `null` cuando una misma barra contiene stop y objetivo | `quant.test.js` |
| **una hora de pared en una zona IANA** | `QE.instanteEnZona` (motor) · se niega en el salto de primavera y avisa en el de otoño | `quant.test.js` |
| dónde se guarda un dato | `almacen()` con `nubeDb()` o `localDb()` | `guardado`, `primer`, `cuentas` |
| las imágenes | bucket privado `capturas` o IndexedDB `cabina-capturas` sin cuenta | `capturas`, `capturas-locales`, `supabase/pruebas/capturas.sql` |
| en qué estado está la sesión y qué transición vale | `CabinaSession` (`session-state.js`, puro) · `sesionAccion` es la única puerta en la app | `sesion-modelo`, `sesion-flujo` |
| si lo registrado alcanzó un tope del día | `sesionEvalLimite` · P&L y racha de `dayRuleCheck` (motor), comparados con el plan congelado | `sesion-flujo` |
| **qué operaciones entran en un filtro** | `ventanaDe` + `tradeFiltro`, expuestos como `FUT.filtered(spec)` · el preset de rango se **resuelve** a desde/hasta, así que las dos gramáticas de fecha no pueden divergir | `filtros`, `unificado` |
| **cada una de las 160 estadísticas** | una entrada del catálogo `EST` · `estAgrega()` hace UNA pasada y las 160 la leen; `estFila()` la calcula una vez para la pantalla y para el CSV | `estadisticas` |
| **cómo se escribe un CSV** | `tablaCsv(columnas, filas)` · BOM, comillas dobladas, CRLF y cabecera en un solo sitio para las tres exportaciones | `unificado`, `estadisticas`, `emparejado` |
| qué ficheros necesita la página instalada | `CASCO` en `sw.js` · lo copia `pagina.yml` | `pwa`, y la lista se lee del workflow en `test/publicado.mjs` |
| qué se publica en Pages | el paso «Armar lo que se publica» de `pagina.yml` | `pwa` §1, `hojas` §4 |

Futuros, Métricas / Edge y el Historial no filtran por su cuenta: los tres piden
el subconjunto a `FUT.filtered()`. El Historial además es la única pantalla que
mezcla las dos familias (`type: "futuros"` y `"inversion"`), y lo hace pidiendo una
consulta por familia a la misma puerta — no tiene lista propia. Las dos familias NO
comparten el espacio de nombres de las cuentas: los futuros viven en
`state.settings.accounts` y las inversiones en `state.settings.meta.investAccounts`,
así que el mismo id significa cosas distintas y cada fila etiqueta la suya con
`acctLabel()` o `investmentAccountName()` según su tipo.

El catálogo de estadísticas de Métricas tampoco tiene números propios: `renderEdge()`
le pasa la MISMA lista y el MISMO resultado de `mxCalc()` que alimentan la
expectativa, la curva y la tabla operación a operación, y `estAgrega()` hace una
sola pasada de agregación —por día, mes, año y símbolo— que las 160 entradas de
`EST` leen. Añadir una estadística es añadir una línea a ese array; no hay un
segundo sitio donde registrarla. Una entrada que devuelve `null` lleva al lado la
razón escrita, porque un cero en el sitio de un dato ausente es indistinguible de
una medición.

La app no recalcula ningún número del motor. Las funciones de la tarjeta de cuenta
(`ddEngine`, `riskEngine`, `consistency`/`consEngine`, `gainCap`) son adaptadores de
vocabulario: traducen los códigos del motor (`precaucion`) a los que cuelga el CSS
(`caution`) y deciden cómo se pinta una cuenta quemada (colchón 0, no negativo).

## La cadena del motor

```
engine/quant/*.js ──npm run bundle──► QuantEngine.bundle.js ──a mano──► index.html
   quant.test.js                         bundle.mjs --check            capa2 §15
```

`capa2` §15 falla si el bloque incrustado desde `const QE = (function () {` no es
exactamente el bundle. Ver [DEVELOPMENT.md](DEVELOPMENT.md).

## El almacén

Toda la app lee y escribe por `state.db`, que tiene siempre la misma interfaz:

```
doc(ruta).get / set / delete / onSnapshot
collection(nombre)[.orderBy][.limit].get / onSnapshot
escribeVarios(pares) · refresca() · vaciar()
```

Debajo hay uno de dos backends, elegido al arrancar:

| | sin cuenta | con cuenta |
|---|---|---|
| backend | `localDb()` | `nubeDb()` (escritura condicional por `version`) |
| dónde | `localStorage["cabina-mnq:v1"]` (o memoria si no hay) | Supabase, tabla `cabina_docs` |
| contesta | en el acto (síncrono) | por red; los render esperan a `state.listo` |
| entre dispositivos | no | sí, al volver a la pestaña (no en vivo) |
| capturas | IndexedDB `cabina-capturas` (mismo `{ id }` en el documento) | bucket privado `capturas` |

No hay un `if (nube) … else …` en las puertas de escritura: `coll().set`,
`persistSettings` y `persistDay` hablan con `state.db` y nada más.

## Seguridad

- Un solo `fetch` en toda la app, a `NUBE_URL` (el proyecto Supabase). `seguridad.mjs`
  lo cuenta.
- La clave de la página es la **publicable**. Lo que separa a dos usuarios es la RLS:
  `cabina_docs` con RLS forzada por `user_id`, y el bucket `capturas` con cada objeto
  bajo la carpeta `<user_id>/`. Las dos cosas se prueban contra el proyecto real con
  `supabase/pruebas/*.sql`, con un sabotaje que demuestra que la prueba caza la fuga.
- Las imágenes sólo pueden ser `data:image/…` (de un respaldo) o un id del bucket.
  Cualquier otra URL que traiga un respaldo se pinta como caja rechazada y no se
  pide nunca.
- Todo lo que escribe el usuario acaba en `textContent` o pasa por `esc()`.
- Un respaldo lleva un **recuento por sección** y una **huella** del contenido
  (FNV-1a sobre el JSON con las claves ordenadas). Detectan daño accidental
  —truncamiento, un byte cambiado— **no manipulación**: no hay secreto, así que quien
  edite el fichero puede recalcular la huella. No bloquean la importación; lo que no
  cuadra sale en la vista previa con el número de lo que falta.
- CSP en un `<meta>`: `default-src 'none'`, `connect-src` sólo el proyecto Supabase,
  `img-src` sólo `data:` y `blob:`, fuentes de Google como único recurso externo. El
  script de la app es inline, así que la CSP **no** impide que corra código inyectado;
  impide que ese código saque datos a otro sitio. `seguridad.mjs` afirma la política,
  recorre las siete pestañas sin una violación y comprueba que un `fetch` ajeno lo
  para la CSP; `capturas.mjs` hace lo mismo con cuenta e imágenes.

## Publicación

`pagina.yml` despliega `index.html` a GitHub Pages sólo después de que `pruebas`
pase, y al terminar descarga la URL publicada y la compara byte a byte con
`index.html`.
