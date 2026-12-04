/* CabinaPQC · la firma POST-CUÁNTICA de los respaldos. ML-DSA, FIPS 204.
 * window.CabinaPQC en navegador; globalThis.CabinaPQC tras un import en Node.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 * QUÉ PROBLEMA RESUELVE, Y CUÁL NO.
 *
 * El respaldo ya llevaba un sello: `checksum`, un FNV-1a de 32 bits sobre el
 * JSON canónico. Su propio comentario en app.js dice lo que es —«detecta DAÑO
 * ACCIDENTAL —truncamiento, codificación, un editor que reescribe— no
 * manipulación»— porque cualquiera que edite el fichero puede recalcularlo. Eso
 * no es un defecto del FNV: una huella sin llave no puede hacer más.
 *
 * Esto es la pieza que faltaba: una FIRMA. El respaldo sale firmado con una
 * llave privada que vive en este navegador y no sale de él, así que un número
 * cambiado a mano rompe la firma y no hay forma de recalcularla sin la llave.
 *
 * POR QUÉ POST-CUÁNTICA Y NO ECDSA. Un respaldo de este diario es un archivo
 * LARGO: se guarda para dentro de años. Una firma hecha con curva elíptica deja
 * de significar nada el día que exista una máquina cuántica con suficientes
 * qubits lógicos, porque la llave privada se deriva de la pública (Shor), y
 * entonces el archivo de 2026 se puede reescribir y re-firmar en 2040 sin que
 * nada lo delate. ML-DSA —Dilithium, estandarizado como FIPS 204— no tiene esa
 * puerta. Para un sello cuyo valor está en durar, es la única elección que no
 * caduca por diseño.
 *
 * LO QUE ESTO NO ES, Y HAY QUE DECIRLO PORQUE UN SELLO QUE PROMETE MÁS DE LO
 * QUE DA ES PEOR QUE NINGUNO:
 *
 *   · NO cifra nada. El respaldo sigue siendo JSON legible. Esto firma, no
 *     oculta: quien tenga el fichero lee todo lo que hay dentro.
 *   · NO hace post-cuántico el TRANSPORTE. El TLS hacia GitHub Pages y hacia
 *     Supabase lo negocia el navegador, no esta página, y el token de la cuenta
 *     lo firma Supabase en su servidor. Nada de eso se decide aquí.
 *   · Una firma VÁLIDA de una llave DESCONOCIDA no prueba autoría de nadie:
 *     cualquiera puede generar una llave y firmar lo que quiera. Prueba sólo
 *     que el fichero no cambió DESPUÉS de firmarse. Lo que convierte eso en
 *     «es mío» es que la llave pública esté en la lista de confiables de esta
 *     cabina, y por eso `verifica` devuelve tres estados distintos para tres
 *     cosas distintas en vez de un verde único.
 *   · La llave privada y la lista de confiables viven en el IndexedDB de ESTE
 *     navegador. Borrar los datos del sitio las borra. Los respaldos viejos
 *     siguen verificándose como íntegros; lo que se pierde es el «y es tuyo».
 *   · NO BLOQUEA una importación. Igual que el checksum: lo que no cuadre sale
 *     en la vista previa, antes de teclear IMPORTAR. Bloquear convertiría la
 *     única vía de recuperación en una puerta cerrada.
 *
 * DÓNDE NO ESTÁ DISPONIBLE. `crypto.subtle` pide contexto seguro, y ML-DSA es
 * reciente: hay navegadores al día que no lo traen, y la página también se abre
 * como fichero suelto. En los dos casos `disponible()` devuelve false y la
 * cabina lo DICE —«no se puede comprobar»— en vez de pintar un verde vacío. El
 * checksum FNV sigue ahí para esos casos y no se ha tocado.
 */
(function (root) {
  'use strict';

  /* Los tres niveles de FIPS 204. La lista es un ALLOWLIST para verificar: un
     respaldo dice con qué algoritmo se firmó y se usa ESE, no el de hoy, para
     que una copia de hace años siga comprobándose cuando el valor por defecto
     haya subido. Lo que no esté aquí no se intenta: `alg_desconocido` es una
     respuesta, pasarle una cadena cualquiera a WebCrypto no lo es. */
  const ALGS = Object.freeze(['ML-DSA-44', 'ML-DSA-65', 'ML-DSA-87']);
  /* ML-DSA-65 —nivel 3 de NIST— y no el 44: la diferencia de tamaño son 900
     bytes de llave y 900 de firma sobre un fichero que suele medir cientos de
     KB (megas con las capturas dentro), así que el coste es ruido y el margen
     no. */
  const ALG = 'ML-DSA-65';
  const DB = 'cabina-pqc', TIENDA = 'llaves', PROPIA = 'propia', CONFIABLES = 'confiables';
  /* Cuántas llaves ajenas se recuerdan. Una lista sin tope la hace crecer cada
     importación de un fichero firmado por otro, y el día que importe
     cualquier cosa la lista deja de significar «las que elegí». */
  const MAX_CONFIABLES = 32;
  /* EL TAMAÑO DE LA PÚBLICA DE CADA NIVEL, en bytes, según FIPS 204. No es
     decoración: es lo que permite RECHAZAR una llave pegada a mano antes de
     guardarla, y además deducir de qué nivel es sin pedirle a nadie que lo
     elija. `confia` no validaba NADA —hacía String(pub) y al IndexedDB— así que
     pegar cualquier texto metía basura en la lista de confianza, y una lista de
     confianza con basura dentro deja de poder leerse como «las que elegí». */
  const PUB_BYTES = Object.freeze({ 'ML-DSA-44': 1312, 'ML-DSA-65': 1952, 'ML-DSA-87': 2592 });
  /* UNA pública, UNA forma. `atob` IGNORA los espacios en blanco, así que una
     llave que llegue troceada en líneas —copiada de un correo, por ejemplo—
     VERIFICA perfectamente en `verifica`, pero no coincidía con su propia copia
     guardada, porque la lista de confiables se compara con `===` sobre la
     cadena. El resultado era que una firma se leía bien y aun así no se podía
     confiar en su llave: se escribía CONFIAR y la cabina contestaba que no
     pudo. Se normaliza aquí, y TODO el módulo usa esta forma: confia, olvida,
     huellaDe, y la búsqueda de `verifica`. */
  const normPub = pub => (typeof pub === 'string' ? pub.replace(/\s+/g, '') : '');
  /* De qué nivel es esta pública, o null si no es ninguna. Se mide por LONGITUD
     en bytes, que es lo único que distingue a las tres sin WebCrypto: no prueba
     que la llave sea válida criptográficamente —eso lo dirá `verifica` al
     importarla— y se dice así en vez de venderlo como verificación. */
  function algDePub(pub) {
    const t = normPub(pub);
    if (!t) return null;
    /* base64 estricto DESPUÉS de normalizar: lo que no lo sea no llega a atob. */
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(t)) return null;
    let u;
    try { u = deB64(t); } catch (e) { return null; }
    for (const a of ALGS) if (PUB_BYTES[a] === u.length) return a;
    return null;
  }

  function sub() {
    try { return (root.crypto && root.crypto.subtle) || null; } catch (e) { return null; }
  }
  const b64 = buf => {
    const u = new Uint8Array(buf); let s = '';
    for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return root.btoa(s);
  };
  const deB64 = txt => {
    const s = root.atob(String(txt)), u = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    return u;
  };
  const bytes = txt => new root.TextEncoder().encode(String(txt));

  /* ¿Trae este navegador el algoritmo? Se responde GENERANDO una llave, no
     mirando una tabla de versiones: lo que decide es si la operación funciona
     aquí y ahora. El resultado se recuerda porque generar una llave ML-DSA no
     es gratis y esto se pregunta en cada exportación. */
  const cache = new Map();
  async function disponible(alg) {
    const a = ALGS.includes(alg) ? alg : ALG;
    if (cache.has(a)) return cache.get(a);
    let ok = false;
    const s = sub();
    if (s) {
      try { await s.generateKey({ name: a }, false, ['sign', 'verify']); ok = true; }
      catch (e) { ok = false; }
    }
    cache.set(a, ok);
    return ok;
  }

  /* ── IndexedDB ────────────────────────────────────────────────────────────
     La llave privada se guarda como CryptoKey NO EXTRAÍBLE: IndexedDB la
     clona estructuralmente y la devuelve usable, pero `exportKey` falla sobre
     ella. Así ningún código de esta página —ni nada que se inyecte en ella—
     puede sacar el material de la llave y firmar en otro sitio. El precio es
     que la llave no se puede copiar a otro dispositivo, y se asume: cada
     cabina firma con la suya y las ajenas se declaran confiables a mano. */
  function abre() {
    return new Promise((res, rej) => {
      if (!root.indexedDB) return rej(new Error('sin_indexeddb'));
      let p;
      try { p = root.indexedDB.open(DB, 1); } catch (e) { return rej(e); }
      p.onupgradeneeded = () => {
        const d = p.result;
        if (!d.objectStoreNames.contains(TIENDA)) d.createObjectStore(TIENDA, { keyPath: 'id' });
      };
      p.onsuccess = () => res(p.result);
      p.onerror = () => rej(p.error || new Error('indexeddb'));
      p.onblocked = () => rej(new Error('indexeddb_bloqueado'));
    });
  }
  function tx(db, modo, fn) {
    return new Promise((res, rej) => {
      let t;
      try { t = db.transaction(TIENDA, modo); } catch (e) { return rej(e); }
      let salida;
      t.oncomplete = () => res(salida);
      t.onerror = () => rej(t.error || new Error('tx'));
      t.onabort = () => rej(t.error || new Error('tx_abortada'));
      const pedir = req => new Promise((r, j) => { req.onsuccess = () => r(req.result); req.onerror = () => j(req.error); });
      Promise.resolve(fn(t.objectStore(TIENDA), pedir)).then(v => { salida = v; }, rej);
    });
  }
  async function leeReg(id) {
    let db;
    try { db = await abre(); } catch (e) { return null; }
    try { return await tx(db, 'readonly', (st, pedir) => pedir(st.get(id))); }
    catch (e) { return null; }
    finally { try { db.close(); } catch (e) { /* cerrada ya */ } }
  }
  async function guardaReg(reg) {
    const db = await abre();
    try { await tx(db, 'readwrite', (st, pedir) => pedir(st.put(reg))); return true; }
    finally { try { db.close(); } catch (e) { /* cerrada ya */ } }
  }

  /* La huella de una llave pública, para que un humano pueda comparar dos
     llaves sin leer 1952 bytes de base64. SHA-256 y los 4 primeros bytes: ocho
     caracteres, suficiente para distinguir las llaves que una persona maneja y
     declaradamente insuficiente como identificador criptográfico. */
  async function huellaDe(pub) {
    const s = sub();
    if (!s) return null;
    try {
      const d = await s.digest('SHA-256', deB64(normPub(pub)));
      const u = new Uint8Array(d); let out = '';
      for (let i = 0; i < 4; i++) out += ('0' + u[i].toString(16)).slice(-2);
      return out;
    } catch (e) { return null; }
  }

  /* La identidad de ESTA cabina. Se crea la primera vez que se firma y no se
     vuelve a crear: si ya hay una guardada se devuelve esa, aunque el
     algoritmo por defecto haya cambiado. Cambiar de llave en silencio dejaría
     los respaldos anteriores firmados por una llave «desconocida», que es
     justo la alarma que esto existe para que signifique algo. */
  let enVuelo = null;
  async function identidad() {
    if (enVuelo) return enVuelo;
    enVuelo = (async () => {
      const hay = await leeReg(PROPIA);
      if (hay && hay.priv && hay.pub && ALGS.includes(hay.alg)) {
        return { alg: hay.alg, pub: hay.pub, priv: hay.priv, creada: hay.creada || null, huella: await huellaDe(hay.pub) };
      }
      const s = sub();
      if (!s || !(await disponible(ALG))) return null;
      let par, pub;
      try {
        par = await s.generateKey({ name: ALG }, false, ['sign', 'verify']);
        pub = b64(await s.exportKey('raw-public', par.publicKey));
      } catch (e) { return null; }
      const reg = { id: PROPIA, alg: ALG, priv: par.privateKey, pub, creada: new Date().toISOString() };
      try { await guardaReg(reg); } catch (e) {
        /* Sin IndexedDB —modo privado en algunos navegadores— la llave vive
           sólo en esta pestaña. Se firma igual: el respaldo de hoy queda
           firmado y comprobable por sí mismo. Lo que no habrá es continuidad
           con el de mañana, y la lista de confiables lo dirá al importarlo. */
      }
      /* La propia entra en confiables desde el primer momento, porque si no, el
         primer respaldo que esta cabina firme se leería al reimportarlo como
         «firmado por una llave que no conoces». */
      await confia(pub, 'esta cabina', reg.alg).catch(() => { });
      return { alg: reg.alg, pub, priv: par.privateKey, creada: reg.creada, huella: await huellaDe(pub) };
    })();
    try { return await enVuelo; } finally { enVuelo = null; }
  }

  async function confiables() {
    const r = await leeReg(CONFIABLES);
    return (r && Array.isArray(r.lista)) ? r.lista.slice() : [];
  }
  /* Devuelve true si quedó guardada. RECHAZA —false, sin lanzar— lo que no sea
     una pública de uno de los tres niveles: antes aceptaba cualquier cadena. El
     `alg` que se pasa es una PISTA (viene del respaldo); si contradice a la
     longitud manda la longitud, porque un fichero ajeno puede decir lo que
     quiera y los bytes no. */
  async function confia(pub, etiqueta, alg) {
    if (!pub) return false;
    const t = normPub(pub);
    const real = algDePub(t);
    if (!real) return false;
    const lista = await confiables();
    const i = lista.findIndex(k => k && normPub(k.pub) === t);
    const reg = { pub: t, etiqueta: String(etiqueta || 'sin nombre').slice(0, 80),
      alg: real, visto: new Date().toISOString() };
    /* LLENA ES LLENA, y antes no lo era. Hacía `unshift` y luego
       `slice(0, MAX_CONFIABLES)`, así que al llegar la 33ª llave se CAÍA la que
       llevaba más tiempo en la lista —la más establecida— y la función
       devolvía true. Un módulo cuyo único valor es que la lista signifique «las
       llaves que elegí» no puede des-elegir una en silencio: eso convierte un
       `propia` en `ajena` sin que nadie lo pida, que es la alarma que esto
       existe para que signifique algo. Se niega y quien llama lo cuenta. */
    if (i < 0 && lista.length >= MAX_CONFIABLES) return false;
    if (i >= 0) lista[i] = Object.assign({}, lista[i], reg); else lista.unshift(reg);
    try { await guardaReg({ id: CONFIABLES, lista: lista.slice(0, MAX_CONFIABLES) }); return true; }
    catch (e) { return false; }
  }
  /* Devuelve true si REALMENTE había algo que olvidar. Antes devolvía true
     siempre, así que `olvida('basura')` contestaba que sí y la pantalla decía
     «Llave olvidada» sobre una llave que nunca estuvo. Es el mismo defecto que
     el resto del módulo evita: contestar por el resultado que se esperaba y no
     por el que hubo. */
  async function olvida(pub) {
    const t = normPub(pub);
    const antes = await confiables();
    const lista = antes.filter(k => k && normPub(k.pub) !== t);
    if (lista.length === antes.length) return false;
    try { await guardaReg({ id: CONFIABLES, lista }); return true; } catch (e) { return false; }
  }
  /* LA PÚBLICA DE ESTA CABINA, SIN CREAR NINGUNA. `identidad()` MINTA una llave
     si no hay, y por eso el panel no podía llamarla: abrir una pantalla no debe
     darte una identidad. La consecuencia fue que el panel identificaba su propia
     llave por la ETIQUETA —la cadena «esta cabina»— mientras `verifica` lo hace
     bien, comparando la pública. Una identidad basada en una etiqueta miente en
     cuanto algo escribe esa etiqueta en otra llave. Esto lee y no escribe. */
  async function miPublica() {
    const hay = await leeReg(PROPIA).catch(() => null);
    if (!hay || !hay.pub || !ALGS.includes(hay.alg)) return null;
    return { alg: hay.alg, pub: normPub(hay.pub), creada: hay.creada || null };
  }

  /* Firma un mensaje ya canonicalizado. Devuelve null —y no lanza— cuando no se
     puede firmar: el respaldo tiene que salir igual. Un diario sin firmar es
     recuperable; un diario que no se pudo descargar porque falló el sello, no. */
  async function firma(mensaje) {
    const s = sub();
    if (!s) return null;
    const yo = await identidad();
    if (!yo || !yo.priv) return null;
    try {
      const sig = await s.sign({ name: yo.alg }, yo.priv, bytes(mensaje));
      return { alg: yo.alg, pub: yo.pub, sig: b64(sig), firmadoEn: new Date().toISOString() };
    } catch (e) { return null; }
  }

  /* Comprueba la firma de un respaldo. SIETE respuestas, porque son siete
     situaciones distintas y juntarlas en «válida / inválida» obligaría a la
     pantalla a mentir en cinco de ellas:
     ┌──────────────────┬──────────────────────────────────────────────────────┐
     │ sin_firma        │ copia anterior a esto. No es un error.               │
     │ no_disponible    │ este navegador no trae el algoritmo. NO se sabe.     │
     │ alg_desconocido  │ la copia dice un algoritmo que esto no implementa.   │
     │ malformada       │ el campo `firma` existe pero no tiene forma de firma.│
     │ rota             │ la firma NO cuadra: el contenido cambió al firmarse. │
     │ ajena            │ cuadra, pero la llave no está en tus confiables:     │
     │                  │ íntegra desde que se firmó, autoría SIN PROBAR.      │
     │ propia           │ cuadra y la llave es una que esta cabina conoce.     │
     └──────────────────┴──────────────────────────────────────────────────────┘ */
  async function verifica(mensaje, fir) {
    if (!fir || typeof fir !== 'object') return { estado: 'sin_firma' };
    const alg = String(fir.alg || '');
    if (!ALGS.includes(alg)) return { estado: 'alg_desconocido', alg: alg.slice(0, 24) };
    if (typeof fir.pub !== 'string' || typeof fir.sig !== 'string' || !fir.pub || !fir.sig) {
      return { estado: 'malformada', alg };
    }
    const s = sub();
    if (!s || !(await disponible(alg))) return { estado: 'no_disponible', alg };
    let pub, sig;
    try { pub = deB64(fir.pub); sig = deB64(fir.sig); }
    catch (e) { return { estado: 'malformada', alg }; }
    let ok = false;
    try {
      const k = await s.importKey('raw-public', pub, { name: alg }, true, ['verify']);
      ok = await s.verify({ name: alg }, k, sig, bytes(mensaje));
    } catch (e) {
      /* Una llave del tamaño equivocado, o un base64 que decodifica a basura,
         hace fallar `importKey`. Eso es una firma mal formada, no una rota: la
         diferencia importa porque «rota» acusa de manipulación. */
      return { estado: 'malformada', alg };
    }
    const huella = await huellaDe(fir.pub);
    if (!ok) return { estado: 'rota', alg, huella };
    /* Se compara y se DEVUELVE la forma normalizada, no la del fichero: lo que
       salga de aquí va derecho a `confia`, y las dos tienen que hablar de la
       misma cadena o se confiará en una llave que luego no se encuentra. */
    const pubN = normPub(fir.pub);
    const lista = await confiables();
    const conocida = lista.find(k => k && normPub(k.pub) === pubN);
    const yo = await leeReg(PROPIA);
    /* TU PROPIA LLAVE ES TUYA, ESTÉ O NO EN LA LISTA. Esto dependía de
       encontrarla en confiables, y entra ahí al crearse —pero desde que `confia`
       se NIEGA con la lista llena en vez de desalojar a la más vieja, una lista
       de 32 ajenas dejaría la propia fuera y tus propios respaldos se leerían
       como «de una llave que nunca has visto». Comparar contra el registro
       guardado no necesita la lista para nada, y es lo correcto además de lo
       robusto: la lista dice en quién confías, no quién eres. */
    const esMia = !!(yo && yo.pub && normPub(yo.pub) === pubN);
    /* `pub` VIAJA EN EL RESULTADO. La huella de 4 bytes sirve para que un humano
       compare dos llaves de un vistazo; NO sirve para identificar una llave en
       `confia` ni en `olvida`, porque son 32 bits y dos llaves distintas pueden
       compartirlos. Quien ofrezca «confiar en esta llave» necesita la llave, no
       su resumen, o acabaría confiando en otra. */
    if (conocida || esMia) {
      return { estado: 'propia', alg, huella, pub: pubN,
        etiqueta: (conocida && conocida.etiqueta) || 'esta cabina',
        estaCabina: esMia, firmadoEn: fir.firmadoEn || null };
    }
    return { estado: 'ajena', alg, huella, pub: pubN, firmadoEn: fir.firmadoEn || null };
  }

  /* El texto que ve la persona, junto al del checksum y nunca en su lugar.
     Vive aquí y no en app.js para que el estado y su frase no puedan
     divergir: una pantalla que dijera «firma válida» para `ajena` sería el
     mismo fallo que esta cabina lleva media base de código evitando. */
  function explica(v, en) {
    const e = (v && v.estado) || 'sin_firma';
    const h = v && v.huella ? ' (' + v.huella + ')' : '';
    if (en) return ({
      sin_firma: 'Signature: this backup predates signing, so authorship cannot be checked.',
      no_disponible: 'Signature: this browser has no ML-DSA, so the signature CANNOT be checked here. It is neither valid nor invalid — it is unknown.',
      alg_desconocido: 'Signature: the file claims an algorithm this version does not implement, so it cannot be checked.',
      malformada: 'Signature: the field is there but malformed, so it cannot be checked.',
      rota: 'WARNING · THE POST-QUANTUM SIGNATURE DOES NOT MATCH' + h + '. The content changed after it was signed. It can still be imported, but nothing in this file is vouched for.',
      ajena: 'Signature: valid, from a key you have never seen' + h + '. The file is intact since it was signed — but anyone can make a key, so this does NOT prove who wrote it.',
      propia: 'Signature: valid, from ' + ((v && v.etiqueta) || 'a key you trust') + h + (v && v.estaCabina ? ' — this very browser.' : '.'),
    })[e] || '';
    return ({
      sin_firma: 'Firma: esta copia es anterior a la firma, así que no se puede comprobar de quién viene.',
      no_disponible: 'Firma: este navegador no trae ML-DSA, así que la firma NO se puede comprobar aquí. No es válida ni inválida: es desconocida.',
      alg_desconocido: 'Firma: el archivo dice un algoritmo que esta versión no implementa, así que no se puede comprobar.',
      malformada: 'Firma: el campo está, pero no tiene forma de firma, así que no se puede comprobar.',
      rota: 'ATENCIÓN · LA FIRMA POST-CUÁNTICA NO CUADRA' + h + '. El contenido cambió después de firmarse. Se puede importar igual, pero nada de este archivo está avalado.',
      ajena: 'Firma: válida, de una llave que nunca has visto' + h + '. El archivo está íntegro desde que se firmó — pero cualquiera puede crear una llave, así que esto NO prueba quién lo escribió.',
      propia: 'Firma: válida, de ' + ((v && v.etiqueta) || 'una llave que conoces') + h + (v && v.estaCabina ? ' — este mismo navegador.' : '.'),
    })[e] || '';
  }

  root.CabinaPQC = Object.freeze({ ALGS, ALG, MAX_CONFIABLES, PUB_BYTES,
    disponible, identidad, miPublica, firma, verifica, explica, huellaDe,
    algDePub, confiables, confia, olvida });
})(typeof window !== 'undefined' ? window : globalThis);
