# Modelo de datos

Un almacén de documentos. Cada documento tiene una ruta `colección/id` y un objeto
JSON. Es el mismo modelo con cuenta y sin ella; sólo cambia dónde se guarda.

## Documentos

| ruta | qué es |
|---|---|
| `settings/main` | la configuración: pre-sesión, reglas duras, cuentas de prop firm, parámetros |
| `days/<AAAA-MM-DD>` | una sesión del día: checklist, niveles, resultado, notas, pre-sesiones |
| `trades/<id>` | una operación de futuros (`type: "futuros"`) o de inversión |
| `playbooks/<id>` | un setup, con sus condiciones y capturas de ejemplo |
| `tesis/<id>` | una tesis por jugada |
| `positions/<id>` · `watch/<id>` · `markets/<id>` · `scenarios/<id>` · `risk/<id>` | cartera de inversiones |
| `ideas/<id>` | formas de hacer dinero |

Las colecciones son `COLLS` en `index.html`, más `settings` y `days`.

### `settings/main`

`normalize()` es la única puerta de entrada: todo lo que llega (base, respaldo,
versión vieja) pasa por ahí.

- `meta` — título y parámetros sueltos. `meta.mx` guarda los de Métricas/Edge;
  `meta.acct` la cuenta seleccionada.
- `checks[]` — la pre-sesión: `{ id, t, s, gate }`.
- `window` — **la ventana operativa**: `{ start, end, days[] }`. `start` y `end` en
  minutos desde medianoche ET; `days` son los días de la semana en que se puede
  entrar (`0` = domingo). Es la regla del usuario, no un hecho del mercado: la tabla
  `SESSIONS` (Asia, Londres, NY AM, Lunch…) no se mueve con ella y la sesión de una
  operación no cambia nunca. Lo que sí sigue a la ventana es el permiso de la
  pre-sesión y la señal `fuera_ventana`, que significa «fuera de la ventana que TÚ
  pusiste»: cambiarla **rejuzga** las operaciones viejas con la regla de hoy. Si
  algún día hace falta no rejuzgar el pasado, se versiona por fecha de vigencia como
  `accounts[].rulesets[]`. Por defecto `{ 510, 660, [1,2,3,4,5] }` — 8:30–11:00 AM ET
  de lunes a viernes, que es lo que estaba fijo en el código. **Su ausencia significa
  «nunca se tocó»** y se lee como el defecto sin escribir nada encima (protocolo 17);
  una lista de días **vacía** sí se respeta: es una pausa deliberada. Una ventana
  invertida no se guarda y la cabina dice qué choca. Prueba: `test/ventana.mjs`.
- `rules[]` — reglas duras: `{ id, kind: "num"|"fixed", role, value, … }`. `role`
  (`maxLoss`, `maxGain`, `maxContracts`, `maxLosses`, `instrument`) es lo que lee la app.
- `updatedAt` — el sello de la última edición. Lo pone `persistSettings` **al pedir
  la escritura**, no al escribirla: entre las dos hay 500 ms de `debounce`, y una
  lectura que entre en ese hueco traería el documento de antes del cambio. Un
  documento con sello más bajo no pisa a uno con sello más alto (ver
  [MULTIUSUARIO.md](MULTIUSUARIO.md)).
- `accounts[]` — cuentas de prop firm: `size`, `dd`, `ddKind`
  (`estatico`/`trailing`/`trailing_lock`), `trailBase`, `limit` (consistencia %),
  `target`, `status`, `total`/`best` (ganancia previa escrita a mano), `ledger[]`
  (`deposit` / `payout` / `fee`) y `rules` (el contrato de la firma).
  **Las fees no mueven el balance**: se pagan fuera de la cuenta.
- `accounts[].rulesets[]` y `accounts[].rulesetId` — **el contrato de la firma,
  versionado**. Ver abajo.
- `accounts[].burnedOn` y `accounts[].lesson` — **el ciclo de vida de una cuenta
  quemada**, y son los dos únicos campos que la pestaña de Cuentas pregunta.
  `burnedOn` es la fecha en que se quemó: un hecho que la app no puede derivar,
  porque una cuenta puede quemarse un día sin operaciones registradas. `lesson`
  es texto libre y **no entra en ningún cálculo**: es la versión del usuario, y
  se pinta etiquetada como tal al lado de la autopsia derivada.

  **Los dos tienen tres estados, no dos** (protocolo 17): ausente — la cuenta es
  anterior al campo—, presente y vacío — pasó por el editor y no se escribió— y
  escrito. No son lo mismo y la pestaña los dice distinto, así que `normalize`
  los conserva **sólo si la cuenta los trae** (`soloSiEsta`): nombrarlos de la
  forma obvia, `String(a.burnedOn || "")`, le escribiría `""` a todas las cuentas
  de un respaldo viejo y borraría la diferencia. Y el guardado del editor los
  quita si la cuenta no los tenía y siguen vacíos, porque **abrir no es tocar**.

  **Lo que NO hay es un campo «por qué se quemó».** El por qué se deriva de las
  operaciones de esa cuenta con el clasificador de [ERRORES.md](ERRORES.md); un
  desplegable de motivos lo rellenaría el acusado cuando ya sabe la sentencia.
  Y **la fecha de compra tampoco es un campo**: es el primer movimiento de tipo
  `fee` del `ledger`. Sin ninguno no se sabe, y no se rellena con la fecha de la
  primera operación — eso contesta otra pregunta. Probado en `test/ciclo.mjs`.

#### Lo que deriva la pestaña de Cuentas

Nada de esto se persiste; todo sale de `accounts[]`, de su `ledger` y de las
operaciones. Fachada: `FUT.ciclo`, `FUT.ciclos`, `FUT.autopsia`,
`FUT.patronQuemadas`, `FUT.economia`.

| | de dónde sale |
|---|---|
| la caja | `ledger`: lo cobrado (`payout`) menos lo pagado (`fee`), de todas las cuentas. **Sin un solo `fee` apuntado, lo pagado es UNKNOWN y el neto no se calcula** — un `$0` ahí sería una afirmación falsa que además sale a favor |
| cuánto duró | del primer al último día **operado**, no de la compra a la quema |
| la autopsia | `FUT.clasificaErrores(cuenta)`, el mismo clasificador de ERRORES.md |
| cuánto del agujero es tuyo | lo perdido en operaciones de categoría 2 y 3 contra el resto. Es lo que separa «me falta disciplina» de «me falta sistema» |
| el patrón | en **cuántas cuentas quemadas** aparece cada señal, no cuántas veces: cien «sin stop» en una cuenta son un mal día largo, no un patrón |

### Versiones del contrato de una firma

Las prop firms cambian sus reglas y no avisan. Con un solo objeto de reglas,
actualizarlo juzgaba el historial entero con las reglas de hoy: una operación de
marzo de 8 contratos, dentro del tope de 10 que regía entonces, aparecía «pasada de
tamaño» porque en septiembre la firma bajó el tope a 2.

La estructura es **FIRMA → TIPO DE CUENTA → VERSIÓN → FECHA DE VIGENCIA → REGLAS**.
La firma y el tipo ya son `a.firm` y `a.kind`, así que no se duplican:

```
accounts[].rulesets[] = [{ id, version, from: "AAAA-MM-DD", rules{}, url, notes, verifiedAt }]
accounts[].rulesetId  = la versión a la que ESTA cuenta está anclada
```

`reglasDe(cuenta, fecha)` es la única resolución, y dice **por qué**:

| `origen` | qué rige |
|---|---|
| `anclada` | la versión de `rulesetId`, siempre, también fuera de su vigencia |
| `por_fecha` | la última cuya `from` ya había empezado en esa fecha |
| `ancla_perdida` | `rulesetId` apunta a una versión que no existe → cae a `a.rules` y **se dice**; no se cae a «la que diga la fecha», que es el fallo que el ancla existe para impedir |
| `sin_version_vigente` | hay versiones pero ninguna vigente en esa fecha → `a.rules` |
| `contrato_plano` | la cuenta no tiene versiones → `a.rules`, el comportamiento de siempre |

Una cuenta abierta bajo la v1 **no cambia** cuando aparece la v2. Añadir una versión
no toca ninguna cuenta ni ningún ancla. Una `from` que no es una fecha queda vacía, y
entonces esa versión sólo se alcanza anclándola a mano.

Una cuenta sin `rulesets` se comporta exactamente como antes: no hay nada que migrar.
El editor de cuenta lee y escribe **el contrato que rige**, no `a.rules`, porque con
versiones `a.rules` ya no gobierna nada. Fachada: `FUT.rulesets`, `FUT.rulesetFor`,
`FUT.addRuleset`, `FUT.pinRuleset`. En **Editar cuenta → El contrato de la firma** el
panel de versiones lista, ancla/suelta y crea una versión nueva sin mutar la que
rige; probado en `test/versiones.mjs` y `test/versiones-ui.mjs`.

### `trades/<id>` (futuros)

`date`, `time`, `accountId`, `instrument`, `direction`, `qty`, `entry`, `stop`,
`target`, `exit`, `exitTime`, `exitWhy`, `fees`, `mae`, `mfe`, `setupId`, `plan`,
`invalida`, `quality`, `tags`, `notes`, `images[]`, `source`,
`executionIds[]`, `executionLedger[]`, y opcionalmente `exitDate`.

- `pnl` es opcional: si está, **gana** sobre el calculado (es un hecho reportado).
- El P&L, la R y el riesgo **no se guardan**: los deriva el motor al leer.
- `qty` y `fees` son **magnitudes, no cantidades con signo**. La dirección la dice
  `direction`, no el signo de la cantidad; y una comisión es un coste, nunca un cobro.
  El motor las resuelve (`QE.contratosDe`, y `Math.abs` sobre la comisión), publica
  `contratos` y `comisiones` ya resueltos, y deja un aviso
  (`CANTIDAD_NEGATIVA`, `COMISION_NEGATIVA`) cuando ha tenido que corregir. Ninguna
  pestaña vuelve a resolverlos: Métricas/Edge lo hacía y no coincidía.
- `source`: `quick_add`, `manual` o ausente (anterior al campo: no se sabe).
- `executionIds[]` y `executionLedger[]`: metadatos de operaciones importadas
  desde un CSV de ejecuciones. La primera lista evita reimportar ejecuciones ya
  consumidas; la segunda conserva cada fill asignado a la operación (`role`, lado,
  cantidad asignada, precio, comisión, fecha/hora, ID del bróker y huella). Las
  operaciones cerradas guardan la entrada y todos sus cierres parciales; las
  abiertas conservan su entrada. No sustituyen el cálculo de P&L del motor.
- `exitDate`: fecha de la última ejecución de salida cuando la operación se cierra
  en una fecha distinta a la entrada.

### `days/<fecha>`

`{ date, checks, checksBy, levels, result, trades, broke, note, closed,
resultManual, pre, pres, updatedAt }`. La fecha es el día **civil** de Nueva York
(`etNow().date`). El trade date CME de índices (rollover 18:00 ET) es distinto:
`CabinaCmeDay` en `trade-date.js`. No sustituye la clave de `days/<fecha>`.

`trades/<id>.brokerTradeDate` (opcional) aparece en futuros registrados a mano
cuando el trade date CME ≠ `date`. No se inventa en importaciones ni en
historial sin hora.

#### `days/<fecha>.sesion` — la sesión operativa

Aditivo. Un día sin este campo es anterior al modelo: se lee como «preparación»,
o «cerrada» si trae `closed: true`, y **leerlo no escribe nada**. `closed` se sigue
escribiendo en cada transición porque es lo que leen el historial, la disciplina y
los clientes anteriores; si un cliente viejo cierra o reabre por su cuenta, manda
`closed` y la barra lo dice («cerrada desde una versión anterior», «reabierta sin
motivo»).

```
sesion = { v, estado, planes[], propuestas[], eventos[], cierres[], pausa, limite }
estado  = preparacion | activa | pausa | limite | cerrada
planes[]     = { v, at, tipo: inicio|reduccion|correccion, motivo, base, cuenta,
                 ventana{start,end,days,tz}, limites{maxLoss,maxGain,maxLosses,maxContracts},
                 instrumentos[], setups[{id,nombre}], checklist{ses,done,total,at,guardada},
                 reglasCuenta{cuenta,rulesetId,origen}, faltantes[] }
propuestas[] = { id, at, campo, de, a, motivo, estado: pendiente|aplicada|descartada }
eventos[]    = { id, at, accion, de, a, motivo, detalle }      (los 200 últimos)
cierres[]    = { at, desde, decision: ""|no_operar, nota, resumen{n,cerradas,pnl,…}, plan, origen }
limite       = { at, regla, limite, valor, alcance, texto, operaciones[], plan }
```

- **El plan se congela al iniciar** con lo configurado en ese momento. Un tope que
  nadie escribió no entra: no se inventa. `faltantes[]` deja constancia de lo que
  no estaba cuando se inició.
- **El límite se evalúa contra el plan, no contra los ajustes de hoy.** Por eso
  subir la regla en Reglas duras a media sesión no lo borra. Sólo lo levanta una
  corrección de datos: con el mismo tope (o uno más estricto), lo registrado ya no
  lo alcanza.
- **Relajar el plan con la sesión abierta no lo cambia**: queda en `propuestas[]`
  y se enseña en la preparación de la sesión siguiente. Una propuesta no modifica
  ninguna regla; se aplica editando la regla.
- `cierres[].resumen` es **histórico**: la foto al cerrar. El resumen de la barra
  es **vivo** y se recalcula; si difieren, la barra enseña los dos.
- `eventos[]` es un historial guardado con el día. **No es una auditoría
  inviolable**: quien puede escribir el documento puede editarlo.
- `days/<fecha>.setupsPlan[]` — ids de playbooks elegidos en preparación; entran
  en el plan al iniciar.

`trades/<id>.sessionRef = { day, plan, estado }` lo llevan sólo las operaciones
de futuros **registradas a mano con una sesión abierta** (editor o registro
rápido). No se rellena hacia atrás ni en lo importado: sin el campo, la relación
con un plan es «desconocida». Se borra si se edita la fecha o la cuenta, igual
que `processRules`. Modelo: `session-state.js`. Pruebas: `test/sesion-modelo.mjs`,
`test/sesion-flujo.mjs`.

### Capturas

En el documento sólo va `{ id, caption, name }`. Con cuenta, la imagen está en el
bucket privado `capturas`, en `<user_id>/<id>`. Sin cuenta, los bytes viven en
IndexedDB (`cabina-capturas`) de este navegador bajo el mismo `id`. Un respaldo con
«meter las capturas dentro» las convierte en `{ data: "data:image/…;base64,…" }`,
que se enseña tal cual. Entrar en una cuenta no migra sola; el botón «Subir lo de este navegador» sí
preserva las capturas locales (sube al bucket con el mismo `id` o las embebe
como `data:` si el bucket falla).

## Supabase

```
cabina_docs (user_id uuid, path text, coll text generada, data jsonb,
             updated_at timestamptz, version integer)
  primary key (user_id, path) · RLS forzada: cada fila sólo para su user_id
  path ~ '^[A-Za-z0-9_.~:@+-]+(/[A-Za-z0-9_.~:@+-]+)+$' · data ≤ 256 KB
  version ≥ 1 · la pone el trigger, NUNCA el cliente

storage bucket «capturas»: privado · 20 MB · png/jpeg/webp/gif
  leer / subir / borrar sólo bajo (storage.foldername(name))[1] = auth.uid()
```

`version` sube en cada UPDATE y es lo que hace posible la escritura condicional:
`PATCH ?path=eq.<p>&version=eq.<la que leí>` toca 1 fila o ninguna, y ninguna
significa que otro dispositivo escribió primero. El cliente sólo puede **decir qué
versión cree que hay**; el número lo decide `cabina_docs_sello`, así que un cliente no
puede volver a last-write-wins ni queriendo. Ver
[MULTIUSUARIO.md](MULTIUSUARIO.md).

Esquema completo en `supabase/migrations/`. Las migraciones se pueden correr contra un
Postgres local con `node test/db.mjs`, que usa `supabase/pruebas/arnes-local.sql` para
crear lo mínimo que Supabase aporta (`auth.users`, `auth.uid()`, `storage.objects`) y
aplica las migraciones **tal cual** — editarlas para que corrieran allí haría que la
prueba dejara de probar lo que se publica.

## Respaldo

Un JSON con `settings`, `days` y cada colección como `{ id: documento }`. Importar
pasa por la misma validación que el resto (`normalize()` y la de colecciones), y
pide teclear `IMPORTAR`.

Tres campos de cabecera, y son tres cosas distintas:

| | |
|---|---|
| `version` | la del **formato del fichero** (hoy 1) |
| `schemaVersion` | la generación del **modelo de datos** del que salió (hoy 1) |
| `counts` · `checksum` | los **sellos de integridad** |

`counts` dice cuántos registros había al exportar, por sección: caza el truncamiento
y dice el número («trades: el archivo dice 5 y se leen 3»). `checksum` es FNV-1a sobre
el JSON con las claves ordenadas en todo el árbol —ordenadas porque el orden de
recorrido de un objeto no es una propiedad del contenido— y caza el byte cambiado que
no mueve ningún recuento.

**La huella no es una firma.** No hay secreto: quien edite el fichero puede
recalcularla. Detecta daño accidental, no manipulación.

**Y no bloquean.** La importación acepta copias editadas a mano y los respaldos
viejos no traen sellos. Lo que no cuadra sale en la **vista previa**, antes de
teclear IMPORTAR, con el número de lo que falta; una copia sin sellos se anuncia como
«no se puede comprobar si llegó entera», que no es lo mismo que decir que está bien.
Bloquear convertiría la única vía de recuperación en una puerta cerrada.

### Por qué NO hay `schemaVersion` en cada documento

Se investigó y la respuesta es que no hace falta. Las migraciones de Cabina son
**inferenciales**: `normalize()`, `migrateDay()` y `migraEstado()` miran la *forma*
del documento, no una etiqueta, y «la ausencia significa algo» (protocolo 17) es una
regla sobre la forma. Funcionan y están probadas sobre todo lo que hay guardado.

Poner una etiqueta en cada documento no quitaría esa inferencia: los documentos que
ya existen no la llevarían, así que habría que inferir igual y se mantendrían **dos**
mecanismos para siempre, con el riesgo de que digan cosas distintas. Lo que sí faltaba
es que una **copia** dijera de qué generación viene, para que un lector futuro sepa
qué infirió quien la escribió. Eso es `schemaVersion` en la cabecera, y es todo lo
que es.
