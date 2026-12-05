# La firma post-cuántica de los respaldos

ML-DSA (FIPS 204) sobre el JSON del respaldo. Qué es, qué no es, y por qué está
exactamente aquí y no en otro sitio.

Código: [`pqc.js`](../pqc.js) · integración: `bkFirma`, `bkMensajeFirma`,
`bkVerificaFirma`, `bkFirmaNota` en `app.js` · pruebas:
[`test/firma-pqc.mjs`](../test/firma-pqc.mjs).

## Lo que había, y el agujero que dejaba

El respaldo ya llevaba dos sellos, probados en `test/integridad.mjs`:

| | qué caza |
|---|---|
| `counts` | el **truncamiento**, y dice cuántos registros faltan |
| `checksum` | FNV-1a de 32 bits sobre el JSON canónico: el **byte cambiado** que no mueve ningún recuento |

Y el comentario del propio `checksum` en `app.js` declaraba su límite desde el
primer día: *«detecta DAÑO ACCIDENTAL —truncamiento, codificación, un editor que
reescribe— no manipulación»*. No es un defecto del FNV. **Una huella sin llave no
puede hacer más:** no hay secreto, así que quien edite el fichero recalcula la
huella y la copia vuelve a «cuadrar».

Ese agujero es reproducible en cuatro líneas, y la §4 de `test/firma-pqc.mjs` lo
abre a propósito:

```js
const forjada = JSON.parse(txt);
forjada.trades.t1.exit = 99999;        // un P&L distinto
forjada.checksum = checksumDe(forjada); // y el FNV recalculado para que cuadre
// → la cabina anterior a esto decía: «Integridad: el archivo cuadra».
```

La prueba **exige** que ese `checksum` falsificado siga colando —porque es lo que
el FNV puede hacer y fingir otra cosa sería mentir— y que la firma lo cace.

## Por qué post-cuántica, y no ECDSA

Esto es lo único que hace la elección del algoritmo algo más que una etiqueta.

Un respaldo de este diario es un **archivo largo**: se guarda para dentro de
años, y su valor está precisamente en que siga significando algo entonces. Una
firma ECDSA o Ed25519 deja de significar nada el día que exista una máquina
cuántica con suficientes qubits lógicos: el algoritmo de Shor deriva la llave
privada de la pública, y entonces el respaldo de 2026 se puede reescribir y
**re-firmar** en 2040 sin que nada lo delate. El fichero firmado hoy quedaría
indefenso retroactivamente.

ML-DSA —Dilithium, estandarizado como **FIPS 204** en agosto de 2024— no tiene
esa puerta: su seguridad está en problemas de retículos, no en el logaritmo
discreto. Para un sello cuyo único valor es durar, es la elección que no caduca
por diseño.

**ML-DSA-65** (nivel 3 de NIST) y no el 44: la diferencia son 1.952 bytes de
llave pública y 3.309 de firma, sobre un fichero que mide cientos de KB —megas
con las capturas dentro—. El coste es ruido; el margen no.

## Lo que esto NO es

Va primero y en su propia sección porque **un sello que promete más de lo que da
es peor que ninguno**, que es la regla que gobierna el resto del fichero.

- **No cifra nada.** El respaldo sigue siendo JSON legible. Esto firma, no
  oculta: quien tenga el fichero lee todo lo que hay dentro.
- **No hace post-cuántico el transporte.** El TLS hacia GitHub Pages y hacia
  Supabase lo negocia el navegador, y el token de la cuenta lo firma Supabase en
  su servidor. Nada de eso se decide en esta página, y nada de esto lo cambia.
  Ver *Lo que sigue estando fuera*, abajo.
- **Una firma válida de una llave desconocida no prueba autoría de nadie.**
  Cualquiera puede generar una llave y firmar lo que quiera. Prueba sólo que el
  fichero no cambió *después* de firmarse. Lo que convierte eso en «es mío» es
  que la llave esté en los confiables de esta cabina — y por eso `verifica`
  devuelve siete estados y no un verde.
- **No bloquea una importación.** Ni en el peor caso. Igual que el checksum: lo
  que no cuadre sale en la vista previa, antes de teclear IMPORTAR. El respaldo
  es la única vía de recuperación y una puerta cerrada sería peor que un aviso.
  La §8 de la prueba exige que los seis casos lleguen a la vista previa.
- **No es una auditoría inviolable** de lo que operaste. Firma el *fichero*, no
  la verdad de lo que hay dentro: quien tiene la llave puede firmar cualquier
  número que escriba.

## Los siete estados

Son siete porque son siete situaciones distintas, y juntarlas en «válida /
inválida» obligaría a la pantalla a mentir en cinco de ellas. El texto lo
redacta `CabinaPQC.explica`, no `app.js`, para que el estado y su frase no
puedan divergir.

| estado | qué significa | ¿aviso en rojo? |
|---|---|---|
| `sin_firma` | copia anterior a esto. **No es un error** | no |
| `no_disponible` | este navegador no trae ML-DSA. **No se sabe** — ni válida ni inválida | no |
| `alg_desconocido` | la copia dice un algoritmo fuera del allowlist | no |
| `malformada` | el campo está pero no tiene forma de firma | no |
| `rota` | la firma **no cuadra**: el contenido cambió después de firmarse | **sí** |
| `ajena` | cuadra, llave desconocida: íntegra, autoría **sin probar** | no |
| `propia` | cuadra y la llave es una que esta cabina conoce | no |

`rota` sube al aviso en rojo y `ajena` **no**, y la diferencia no es de grado:
«rota» dice que el contenido cambió, y «ajena» sólo dice que la llave no la
conoces, que es lo **normal** al restaurar en un navegador nuevo. Pintar las dos
de rojo enseñaría a la persona a ignorar el rojo.

Nada ilegible se llama `rota`: acusar de manipulación lo que sólo no se puede
leer es afirmar lo que no se puede demostrar (§7 de la prueba).

## Cómo se encadenan los tres sellos

En un solo sentido, y a propósito:

```
checksum  cubre  los datos                        (no a sí mismo, ni counts, ni firma)
firma     cubre  los datos + checksum + counts    (todo menos a sí misma)
```

Así que **la firma avala también el checksum**: cambiar un número y recalcular el
FNV para que cuadre rompe la firma. Eso es el agujero cerrado.

El mensaje que se firma y el que se verifica salen de **la misma función**
(`bkMensajeFirma`). Si el exportador y el importador canonicalizaran por caminos
distintos, toda firma válida se leería como rota y nadie sabría por qué.

Se verifica sobre `raw` —el JSON tal como llegó— y no sobre el paquete
reconstruido, por lo mismo que el checksum: `bkMap` repara y descarta registros,
así que el paquete reconstruido ya no es el fichero que se firmó.

## La llave

- **Privada:** `CryptoKey` **no extraíble** en el IndexedDB de este navegador
  (`cabina-pqc` › `llaves` › `propia`). IndexedDB la clona y la devuelve usable,
  pero `exportKey` falla sobre ella en los cuatro formatos. La §9 de la prueba lo
  exige, y exige también que siga firmando: cerrada, no inútil.
- **Cuándo nace, de verdad:** la primera vez que la cabina **escribe** un
  respaldo, no la primera vez que tú pulsas Exportar. Son distintas: la
  migración al motor nuevo toma una copia de seguridad *antes de tocar nada*, y
  esa copia va firmada como cualquier otra, así que en el primer arranque tras
  actualizar la llave puede nacer sin que nadie haya pedido un respaldo. Es
  deliberado —ese fichero es exactamente el archivo largo que el sello
  protege— pero conviene decirlo, porque la pantalla decía «se crea al exportar
  tu primer respaldo» y era falso. Lo que **no** la crea es abrir la pantalla de
  llaves: mirar no es pedir una identidad, y la §11 de la prueba lo mide
  contando antes y después de abrir el panel.
- **El precio, asumido:** la llave **no se puede copiar a otro dispositivo**.
  Cada cabina firma con la suya. Un respaldo del teléfono restaurado en el
  portátil se lee como `ajena` — íntegro, de una llave que ese navegador no
  conoce. Es correcto y es lo que dice la pantalla.
- **Si se borran los datos del sitio** se pierden la llave y los confiables. Los
  respaldos viejos **siguen verificándose como íntegros**; lo que se pierde es el
  «y es tuyo».
- **No se rota en silencio.** Si ya hay una llave guardada se usa esa, aunque el
  algoritmo por defecto haya subido: cambiar de llave sola dejaría los respaldos
  anteriores firmados por una llave «desconocida», que es justo la alarma que
  esto existe para que signifique algo.
- **Confiables:** hasta 32, en el mismo IndexedDB. La propia entra al crearse —si
  no, el primer respaldo de esta cabina se leería al reimportarlo como firmado
  por un desconocido—. Una lista sin tope crecería con cada importación hasta
  dejar de significar «las que elegí».

### Añadir una llave a mano, y la validación que faltaba

Esto estaba en «qué queda pendiente» con el argumento de que «pegar 1952 bytes
a mano no es una interfaz». El argumento era malo: sin esa vía, dos cabinas de
la misma persona no pueden reconocerse hasta que una le pasa un respaldo a la
otra, y eso es justo el momento en que menos ganas hay de andar importando.

Ahora está, plegada bajo la lista (Datos → «Firma de los respaldos» → «Añadir
una llave a mano»), y al lado va el botón que copia **tu** pública, porque sin
poder leer la tuya la de enfrente no tiene nada que pegar. El camino normal
sigue siendo la vista previa de una importación, con el respaldo delante: ahí se
ve *qué* firma esa llave antes de decidir, y aquí no. Está escrito en la propia
pantalla.

**Lo que apareció al construirlo, y era peor que el hueco:** `confia()` no
validaba **nada**. Hacía `String(pub)` y al IndexedDB, así que cualquier cadena
entraba en la lista de confianza. Con el único camino siendo un respaldo la
llave venía siempre de `exportKey`, así que no había cómo colar basura; con un
campo de texto, sí. Y una lista de confianza con basura dentro deja de poder
leerse como «las que elegí», que es lo único que convierte una firma válida en
«es mía».

`algDePub(pub)` resuelve las dos cosas con una medida: la **longitud en bytes**
de la pública, que en FIPS 204 vale 1312 / 1952 / 2592 para los niveles 44 / 65
/ 87. No se le pide a nadie que elija el nivel —se deduce— y lo que no mida una
de esas tres cosas no se guarda. Los tres tamaños están **medidos** contra
`crypto.subtle.exportKey('raw-public')` en Chromium 158, no copiados de memoria:
si estuvieran mal, la validación nueva rechazaría la llave propia y rompería la
firma entera. La §16 de la prueba los comprueba en el navegador.

Lo que `algDePub` **no** hace, y conviene decirlo: no prueba que la llave sea
válida criptográficamente. Mide una longitud. Lo otro lo dirá `verifica` al
importarla, y si la llave es basura del tamaño correcto el resultado será que
ninguna firma le cuadra, que es la respuesta honesta.

El `alg` que llega desde un respaldo se trata como una **pista**: si contradice
a la longitud manda la longitud, porque un fichero ajeno puede decir lo que
quiera y los bytes no.

Dos negativas más, escritas porque «no se pudo» sobre una pantalla de confianza
no le sirve a nadie: la etiqueta `esta cabina` está **reservada** —es con la que
el panel identifica la llave propia, y dársela a una ajena haría que la pantalla
dijera que esta cabina firma con una llave que no tiene— y pegar dos veces la
misma llave dice con qué nombre ya estaba en vez de duplicarla.

**Y en un navegador sin ML-DSA el formulario sale desactivado**, con el motivo
escrito: añadir una llave ahí se guardaría y no compraría nada, porque ninguna
firma se puede comprobar. Un botón que parece hacer algo y no lo hace es
exactamente lo que este módulo dice que no se construye.

## Lo que encontró el chequeo de seguridad, y no una prueba

Las cuatro cosas de abajo salieron de **leer el módulo entero** después de
construir el formulario de añadir llaves. Ninguna la destapó una prueba: tres
estaban desde el primer commit de `pqc.js` y la cuarta la introdujo el arreglo
de la segunda. Se dejan escritas porque el valor de un chequeo está en lo que
encontró, no en que se hiciera. La §17 de la prueba las mide todas.

### 1 · Una pública con espacios verificaba y no se podía confiar

`atob` **ignora** los espacios en blanco, así que una llave copiada de un correo
—troceada en líneas— pasaba `verifica` perfectamente. Pero la lista de
confiables se compara con `===` sobre la cadena, así que esa misma llave no
coincidía con su propia copia guardada: se escribía `CONFIAR`, la cabina
contestaba *«NO se pudo guardar la confianza»*, y no había nada roto que
arreglar. Una firma que se lee bien y cuya llave no se puede confiar.

Arreglo: `normPub()` quita el espacio en blanco en **un** sitio, y todo el
módulo habla de esa forma —`confia`, `olvida`, `huellaDe`, y la búsqueda y el
`pub` que devuelve `verifica`—. Una pública, una forma.

### 2 · La lista llena desalojaba a la más vieja, en silencio, y decía que sí

`confia` hacía `unshift` y luego `slice(0, 32)`, **devolviendo `true`**. Al
llegar la 33ª llave caía la que llevaba más tiempo en la lista —la más
establecida, probablemente la de tu otro dispositivo— y sus respaldos pasaban de
`propia` a `ajena` sin que nadie lo pidiera. Un módulo cuyo único valor es que
la lista signifique *«las llaves que elegí»* no puede des-elegir una en
silencio: eso es justo la alarma que esto existe para que signifique algo.

Arreglo: llena es llena. Se niega y devuelve `false`; quien llama lo cuenta.
Re-confiar en una que ya está sigue valiendo, porque renombrar no es añadir.

### 3 · Tu propia llave dependía de estar en la lista —y esto lo creé yo

Consecuencia directa del arreglo anterior, y el ejemplo de por qué un arreglo se
revisa igual que el código que arregla: `verifica` reconocía la llave propia
porque la encontraba en confiables, donde entra al crearse. Con `confia`
negándose con la lista llena, 32 llaves ajenas dejarían la propia fuera y **tus
propios respaldos se leerían como «de una llave que nunca has visto»**.

Arreglo: se compara contra el registro guardado, que no necesita la lista para
nada. La lista dice en quién confías; no quién eres.

### 4 · El panel identificaba su propia llave por una cadena de texto

La pantalla buscaba `etiqueta === "esta cabina"`. Una identidad basada en un
nombre miente en cuanto algo escribe ese nombre en otra llave —y el formulario
nuevo es exactamente «algo que escribe nombres»—. `verifica` ya lo hacía bien,
comparando la pública; el panel no podía, porque la única forma de leer la
llave propia era `identidad()`, que **minta una** si no hay, y abrir una
pantalla no debe darte una identidad.

Arreglo: `miPublica()`, que lee el registro y no escribe. Devuelve `alg`, `pub` y
`creada`, y **nada más**: la privada no asoma por la superficie nueva, y la §17
lo comprueba campo por campo. La etiqueta pasa a ser lo que debía haber sido
siempre: texto para leer. Como cinturón, `esta cabina` queda reservada en el
formulario.

### Y lo que se revisó y estaba bien

- **Qué cubre la firma:** `bkMensajeFirma` toma **todos** los campos del paquete
  menos `firma` —`version`, `exportedAt`, `source`, `settings`, `days`, todas las
  colecciones, `checksum` y `counts`—. No hay campo fuera del mensaje firmado, así
  que no hay nada que cambiar sin romperla.
- **La canonicalización:** claves ordenadas y pasadas por `JSON.stringify` —así
  que una clave no puede disfrazarse de valor— y `undefined` fuera. Las
  colisiones teóricas (dos `Date` distintas → `{}`, `NaN` e `Infinity` → `null`)
  **no pueden darse**: todo pasa por `clone()`, que es un viaje por JSON, y el
  lado que importa viene de `JSON.parse`. Sólo llegan valores JSON planos.
- **Ningún `innerHTML`** en el código nuevo: el panel se construye con nodos y
  `textContent`, que es la regla que este repositorio ya se puso tras el #154.

## Dónde no está disponible

`crypto.subtle` pide **contexto seguro**, y ML-DSA en WebCrypto es reciente: hay
navegadores al día que no lo traen, y esta página también se abre como fichero
suelto (`file://`). En los dos casos:

- al exportar, el respaldo **sale igual** y sin el campo `firma`, y el panel lo
  **dice**: «SIN firmar: este navegador no trae ML-DSA-65. La copia es válida,
  sólo que no lleva firma.» Un diario sin firmar se recupera; uno que no se pudo
  descargar porque falló el sello, no.
- al importar, el estado es `no_disponible` y se dice que **no se puede
  comprobar**, que no es lo mismo que que esté bien.

El `checksum` FNV sigue ahí para esos casos y **no se ha tocado**: funciona sin
contexto seguro y sin WebCrypto, que es por lo que se eligió.

### Y esto hoy no es el caso raro, es el común

Conviene decirlo sin adornos, porque es la lectura honesta de todo lo anterior.
«Hay navegadores al día que no lo traen» se quedaba corto: el Chromium que trae
Playwright 1.63 —el que corre las pruebas en CI— contesta **false a los tres
niveles**:

```
{"ML-DSA-44":false,"ML-DSA-65":false,"ML-DSA-87":false}
```

Así que para la mayoría de los navegadores de hoy este sello **no hace nada**.
Y donde no hace nada, el único sello que queda es una huella sin llave, con lo
cual **el agujero de la sección «El agujero que cierra» sigue abierto ahí**:
cambiar un número y recalcular el FNV cuela, y la cabina dice «el archivo
cuadra». No es una regresión ni una sorpresa — es lo que significa que el
checksum no sea criptográfico — pero prometer lo contrario sería exactamente el
sello que promete más de lo que da.

Lo que esta firma es, entonces: una garantía **a futuro**, que empieza a valer
en cada navegador el día que trae ML-DSA, y que mientras tanto no estorba. Lo
que **no** es: protección contra manipulación para el usuario medio de hoy. Esa
distinción está medida, no supuesta: `test/firma-pqc.mjs` corre los dos caminos
y su §1b deja por escrito que sin ML-DSA la falsificación sigue colando.

## Lo que sigue estando fuera, y no lo arregla esto

Decirlo es parte del trabajo, porque «Cabina tiene criptografía post-cuántica» se
lee fácilmente como más de lo que es:

| superficie | estado | de quién depende |
|---|---|---|
| Respaldo en reposo (el fichero) | **firmado, ML-DSA-65** | de esta página |
| TLS a GitHub Pages | híbrido PQ **si el navegador y el CDN lo negocian** | del navegador y de GitHub |
| TLS a Supabase | igual, y no se decide aquí | del navegador y de Supabase |
| Token de sesión (JWT) | lo firma Supabase en su servidor | de Supabase |
| Datos en la base | **en claro** para el servidor; el aislamiento es RLS, no cifrado | de la base |
| Contenido del respaldo | **en claro**: esto firma, no cifra | — |

Cifrar el documento de extremo a extremo con ML-KEM (FIPS 203) sería la pieza
siguiente y es un cambio de otro tamaño: el navegador de Chromium 158 expone
ML-DSA en WebCrypto pero **no** ML-KEM por `generateKey`, y una cabina que cifre
lo que sube pierde la recuperación por correo —si se pierde la llave, se pierde
el diario—. No está hecho y no está prometido.

## Qué queda pendiente

- **Confiables entre dispositivos.** Viven en el IndexedDB de cada navegador y no
  viajan con la cuenta. Meterlos en `settings` los sincronizaría, con el cuidado
  de que una lista que llega *dentro* de un respaldo no puede avalarse a sí misma.
- **ML-KEM** para el cifrado, con lo dicho arriba.
