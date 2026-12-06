/* CabinaBackupReminder · recordatorio de copia de seguridad.
 * Modelo puro: no DOM, almacenamiento, red, temporizadores ni reloj implícito.
 * El adaptador pasa el instante, el registro de la última copia y los recuentos
 * de ahora. Aquí no se lee un reloj ni un `localStorage`: así las siete
 * decisiones de abajo se pueden fijar sin navegador.
 *
 * POR QUÉ EXISTE. En un producto local-first, borrar los datos del navegador
 * borra todo, y la copia existía sin que nada la recordara: la fecha del último
 * respaldo se escribía y sólo se pintaba DENTRO del diálogo de Ajustes. Quien no
 * lo abre no se entera nunca.
 *
 * LAS TRES REGLAS QUE ESTO NO PUEDE ROMPER
 *
 *   1. LA AUSENCIA SIGNIFICA «NO CONSTA», NO «HACE MUCHO». Sin registro de
 *      copia, `sinceDays` es null y el estado es "sin-registrar". Nunca un cero
 *      ni una antigüedad inventada. Lo que SÍ se puede afirmar en ese caso es
 *      que no hay copia de nada, así que `unbacked` es el total: eso es una
 *      medición, no una suposición.
 *   2. LO QUE NO SE PUEDE MEDIR SALE COMO null CON SU RAZÓN. Un registro viejo
 *      que sólo guardó la fecha no permite restar recuentos: `unbacked` es null
 *      y `unbackedReason` lo dice. Un cero ahí sería indistinguible de «lo
 *      tienes todo copiado», que es la mentira exacta que este módulo existe
 *      para no decir.
 *   3. EL SILENCIO SE PUEDE VACIAR, Y SE RE-ARMA. Una cola que no se puede
 *      vaciar se aprende a ignorar; un aviso que vuelve en cada recarga, igual.
 *      «Ahora no» calla hasta que el trabajo pasa de ese punto.
 *
 * LOS RECUENTOS NO SON LOS DEL SELLO DEL FICHERO, a propósito. `bkSellos`
 * cuenta lo que entró en el JSON —incluidos días que `allDayDocs()` trae de la
 * base y que no están en memoria— y contesta «¿llegó entero el archivo?».
 * Esto contesta otra pregunta, «¿cuánto trabajo no está en ninguna copia?», y
 * la mide sobre las colecciones vivas. Mezclarlas dejaría una diferencia
 * constante que ninguna descarga podría bajar a cero: un aviso imposible de
 * apagar. Las dos fuentes se mantienen separadas y cada una responde lo suyo.
 */
(function (root) {
  'use strict';
  var VERSION = 1;
  /* Los dos umbrales. Diez registros son una sesión de trabajo entera; catorce
     días es el plazo tras el que una pérdida ya duele aunque no hayas operado
     mucho. No son finos: el aviso no tiene que ser óptimo, tiene que existir. */
  var UMBRAL_REGISTROS = 10;
  var UMBRAL_DIAS = 14;
  var DIA_MS = 86400000;
  var SIN_RECUENTOS = 'la copia anterior no anotó recuentos';

  function esObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  /* Un recuento es un entero no negativo y finito. Cualquier otra cosa —NaN,
     negativo, una cadena, Infinity— no se corrige a cero: se descarta, para que
     una clave corrupta no reste de un total que sí es bueno. */
  function recuentos(v) {
    if (!esObj(v)) return null;
    var out = {}, hay = false;
    Object.keys(v).forEach(function (k) {
      var n = typeof v[k] === 'number' ? v[k] : NaN;
      if (Number.isFinite(n) && n >= 0) { out[k] = Math.floor(n); hay = true; }
    });
    return hay ? out : null;
  }
  function total(c) {
    if (!c) return 0;
    return Object.keys(c).reduce(function (s, k) { return s + c[k]; }, 0);
  }
  /* La diferencia se toma SÓLO sobre las claves de ahora, y con suelo en cero.
     Una sección que encogió —porque borraste operaciones— no resta de otra que
     creció: lo borrado no es trabajo sin copiar. */
  function diferencia(ahora, antes) {
    if (!ahora || !antes) return null;
    return Object.keys(ahora).reduce(function (s, k) {
      var viejo = typeof antes[k] === 'number' ? antes[k] : 0;
      return s + Math.max(0, ahora[k] - viejo);
    }, 0);
  }
  function instante(v) {
    if (typeof v === 'number') return Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
    if (typeof v !== 'string' || !v) return null;
    var t = Date.parse(v);
    return Number.isFinite(t) && t >= 0 ? t : null;
  }

  /* Lee un registro guardado en cualquiera de las tres formas que puede tener:
     el JSON nuevo, el JSON como cadena, y la cadena ISO suelta que escribían las
     versiones anteriores. Migración inferencial —se mira la forma, no una
     etiqueta—, que es la que este repositorio ya eligió para todo lo demás. La
     cadena suelta sigue siendo válida: nadie pierde su fecha. */
  function leeSello(raw) {
    var v = raw;
    if (typeof v === 'string') {
      var s = v.trim();
      if (s.charAt(0) === '{') { try { v = JSON.parse(s); } catch (e) { v = s; } }
    }
    if (typeof v === 'string') { var t = instante(v); return t === null ? null : { at: t, counts: null }; }
    if (!esObj(v)) return null;
    var at = instante(v.at);
    if (at === null) return null;
    return { at: at, counts: recuentos(v.counts) };
  }
  /* Lo que se persiste. Vive aquí para que la app no invente la forma por su
     cuenta en dos sitios distintos. */
  function sello(now, counts) {
    var at = instante(now);
    return { v: VERSION, at: at === null ? null : new Date(at).toISOString(), counts: recuentos(counts) || {} };
  }

  function dias(desde, hasta) {
    if (desde === null || hasta === null) return null;
    /* Un registro con fecha futura no se convierte en días negativos ni en un
       cero tranquilizador: no se puede medir el tiempo transcurrido, y se dice.
       Pasa con un reloj que se corrige hacia atrás, el mismo caso que
       CabinaBreakClock resuelve soltando el ancla. */
    if (hasta < desde) return null;
    return Math.floor((hasta - desde) / DIA_MS);
  }

  function evaluate(input) {
    var ctx = esObj(input) ? input : {};
    var now = instante(ctx.now);
    var ahora = recuentos(ctx.counts);
    var last = leeSello(ctx.last);
    var silencio = leeSello(ctx.dismissed);
    var registros = total(ahora);

    var sinceDays = last ? dias(last.at, now) : null;
    var sinceMs = last && sinceDays !== null ? now - last.at : null;

    var unbacked, unbackedReason;
    if (!last) {
      /* Nunca se ha hecho copia: todo está sin copiar, y eso se puede afirmar. */
      unbacked = registros; unbackedReason = null;
    } else if (last.counts) {
      unbacked = diferencia(ahora, last.counts); unbackedReason = null;
      if (unbacked === null) unbackedReason = SIN_RECUENTOS;
    } else {
      unbacked = null; unbackedReason = SIN_RECUENTOS;
    }

    /* El orden importa: los registros son la medida directa y los días sólo el
       sustituto para cuando no hay recuentos que restar. `dueBecause` dice cuál
       de los dos disparó, para que el texto pueda decir la verdad. */
    var dueBecause = null;
    if (unbacked !== null && unbacked >= UMBRAL_REGISTROS) dueBecause = 'registros';
    else if (sinceDays !== null && sinceDays >= UMBRAL_DIAS) dueBecause = 'dias';

    var status = !last ? 'sin-registrar' : dueBecause ? 'atrasado' : 'al-dia';

    /* El silencio se levanta cuando el trabajo pasa del punto en que se pulsó
       «Ahora no». Si el silencio no anotó recuentos sólo queda el plazo; y si
       tampoco se puede medir el plazo, CALLA: molestar a través de un silencio
       que no se sabe medir es peor que esperar a la siguiente señal. */
    var silenced = false;
    if (silencio) {
      var desdeSilencio = silencio.counts ? diferencia(ahora, silencio.counts) : null;
      var diasSilencio = dias(silencio.at, now);
      var creció = desdeSilencio !== null && desdeSilencio >= UMBRAL_REGISTROS;
      var caducó = diasSilencio !== null && diasSilencio >= UMBRAL_DIAS;
      silenced = !creció && !caducó;
    }

    return {
      version: VERSION, status: status,
      sinceMs: sinceMs, sinceDays: sinceDays,
      records: registros, unbacked: unbacked, unbackedReason: unbackedReason,
      dueBecause: dueBecause, silenced: silenced,
      /* Con cero registros no hay nada que copiar, así que no hay nada que
         recordar: un aviso sobre una cabina vacía sólo enseña a ignorar la
         barra antes de que haya datos que perder. */
      shouldRemind: registros > 0 && dueBecause !== null && !silenced,
    };
  }

  root.CabinaBackupReminder = Object.freeze({
    VERSION: VERSION, UMBRAL_REGISTROS: UMBRAL_REGISTROS, UMBRAL_DIAS: UMBRAL_DIAS,
    SIN_RECUENTOS: SIN_RECUENTOS,
    evaluate: evaluate, sello: sello, leeSello: leeSello,
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
