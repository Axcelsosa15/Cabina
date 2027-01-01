/* CabinaDinamicasUI · «¿Puedo operar?» + tarjeta Dinámicas + publicación.
 *
 * Capa de interfaz: no calcula dinero ni toca los datos de trading. Lo
 * único que escribe es SU propio resumen de sesión (cabina_snapshot) en
 * la cuenta del dueño, con su sesión, y solo cuando hay sesión y datos:
 * es la publicación que alimenta widgets y avisos. La sesión la renueva
 * app.js (su única dueña); aquí solo se lee y, si caducó, se dice.
 * Si window.CabinaDinamicas (el motor, otro módulo) no existe, esta capa no
 * inyecta nada: sin motor no hay veredicto que mostrar y un botón huérfano
 * sería un Frankenstein. Si el motor existe pero no devuelve un veredicto
 * reconocible, se muestra una estimación local transparente, etiquetada
 * como tal, derivada de las reglas que el propio usuario guardó.
 *
 * Datos, en este orden, siempre de solo lectura:
 *   1. Lo que la app exponga en window (CabinaData / CABINA_STATE), si existe.
 *   2. La copia local `cabina-mnq:v1` ({ settings, days, trades, playbooks }).
 * Con cuenta en la nube esa copia puede estar vacía o atrasada respecto a
 * Supabase: la tarjeta lo dice y degrada a «sin datos», nunca inventa.
 *
 * Enganche (lo hace la integración, no este archivo): dos <script> antes de
 * app.js, motor primero:
 *   <script src="./dinamicas.js"></script>
 *   <script src="./dinamicas-ui.js"></script>
 * La inyección espera al DOM y reintenta unos segundos por si el motor
 * cargara después; montar dos veces es no-op. API: CabinaDinamicasUI
 * { VERSION, mount, unmount, refresh, open, close }.
 *
 * La tarjeta de Ajustes trae además el generador de llaves VAPID de los
 * avisos push: el par se genera en el aparato con WebCrypto, la pública
 * queda en su campo y la privada se muestra una sola vez, sin guardarse
 * en storage, red ni documentos (docs/DINAMICAS.md, paso 2).
 *
 * Estilo: tokens de la app (--surface/--line/--text/--accent…), sobrio en
 * Clásica; en Redesign (html[data-cabina-view="redesign"]) la misma tarjeta
 * pasa a glass translúcido. Sin colores propios salvo fallbacks de token.
 */
(function (root) {
  'use strict';
  const VERSION = '1.0.0';
  const LS_KEY = 'cabina-mnq:v1';
  const IDS = { style: 'cdinStyle', fab: 'cdinFab', panel: 'cdinPanel',
    card: 'cdinCard', more: 'cdinMoreBtn', vapidBtn: 'cdinVapidBtn',
    vapidPub: 'cdinVapidPub', vapidPriv: 'cdinVapidPriv',
    vapidPrivWrap: 'cdinVapidPrivWrap', vapidMsg: 'cdinVapidMsg' };
  const FRANJAS = [
    ['ahora', 'Ahora mismo'],
    ['pre', 'Pre-apertura (antes de 9:30 ET)'],
    ['apertura', 'Apertura (9:30–11:00 ET)'],
    ['media-manana', 'Media mañana (11:00–12:00 ET)'],
    ['mediodia', 'Mediodía (12:00–14:00 ET)'],
    ['tarde', 'Tarde (14:00–16:00 ET)'],
    ['cierre', 'Cierre / fuera de sesión'],
  ];
  // Métodos del motor que esta capa sabe llamar, en orden de preferencia.
  const METODOS = ['puedeOperar', 'puedoOperar', 'veredicto', 'evaluar', 'evaluate',
    'assess', 'decidir', 'check'];
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  const obj = x => x && typeof x === 'object' && !Array.isArray(x) ? x : null;

  /* ── Hora ET ──────────────────────────────────────────────────────────
   * La ventana operativa y las fechas de operaciones viven en ET; el reloj
   * del navegador puede estar en otra zona y no debe rejuzgar el día. */
  function ahoraET(now) {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'America/New_York', year: 'numeric', month: '2-digit',
        day: '2-digit', hour: '2-digit', minute: '2-digit',
        hourCycle: 'h23', weekday: 'short',
      }).formatToParts(now || new Date());
      const p = {};
      for (const part of parts) p[part.type] = part.value;
      const dow = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 }[p.weekday];
      return { fecha: p.year + '-' + p.month + '-' + p.day,
        minutos: Number(p.hour) * 60 + Number(p.minute), dow };
    } catch (e) { return null; }
  }
  function franjaDe(minutos) {
    if (minutos < 570) return 'pre';
    if (minutos < 660) return 'apertura';
    if (minutos < 720) return 'media-manana';
    if (minutos < 840) return 'mediodia';
    if (minutos < 960) return 'tarde';
    return 'cierre';
  }

  /* ── Lectura de datos (nunca escritura) ─────────────────────────────── */
  let cacheRaw = null, cacheData = null;
  function leerLocal() {
    let raw = null;
    try { raw = root.localStorage && root.localStorage.getItem(LS_KEY); }
    catch (e) { return null; }
    if (!raw) return null;
    if (raw === cacheRaw) return cacheData;
    try {
      const parsed = obj(JSON.parse(raw));
      cacheRaw = raw; cacheData = parsed;
      return parsed;
    } catch (e) { return null; }
  }
  function leerDatos() {
    const expuesto = obj(root.CabinaData) || obj(root.CABINA_STATE);
    if (expuesto && (expuesto.settings || expuesto.trades || expuesto.days))
      return { datos: expuesto, fuente: 'window' };
    const local = leerLocal();
    if (local) return { datos: local, fuente: 'local' };
    return { datos: null, fuente: 'ninguna' };
  }
  const lista = x => Array.isArray(x) ? x : obj(x) ? Object.values(x) : [];

  /* ── Nube de Dinámicas (Supabase del dueño, su sesión) ─────────────
   * Misma URL y clave pública que app.js (la clave es publicable; la
   * seguridad la pone RLS con auth.uid()). La sesión vive en
   * localStorage 'cabina-sesion:v1' y la renueva app.js: aquí NO se
   * renueva (dos renovadores gastarían el refresh por turnos). Sin
   * sesión o caducada, cada acción degrada con su motivo, sin inventar. */
  const NUBE_URL = 'https://lazniuuedlhqomfyykvf.supabase.co';
  const NUBE_CLAVE = 'sb_publishable_bVnEXWKwvIAnmJ5BfIup3w_B9_7HWAf';
  const SES_KEY = 'cabina-sesion:v1';
  function sesLee() {
    try {
      const s = obj(JSON.parse(root.localStorage.getItem(SES_KEY) || 'null'));
      return s && s.at && s.uid ? s : null;
    } catch (e) { return null; }
  }
  async function nubeFetch(ruta, opt) {
    const o = opt || {};
    const ses = sesLee();
    if (!ses) return { ok: false, status: 0, error: 'sin-sesion', json: null };
    let r, j = null;
    try {
      r = await root.fetch(NUBE_URL + ruta, {
        method: o.method || 'GET',
        headers: Object.assign({
          apikey: NUBE_CLAVE,
          Authorization: 'Bearer ' + ses.at,
          'Content-Type': 'application/json',
        }, o.headers || {}),
        body: o.body == null ? undefined : JSON.stringify(o.body),
      });
      const txt = await r.text();
      try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = null; }
    } catch (e) {
      return { ok: false, status: 0, error: 'sin-conexion', json: null };
    }
    if (r.status === 401) return { ok: false, status: 401, error: 'sesion-caducada', json: j };
    return { ok: r.ok, status: r.status,
      error: r.ok ? null : (j && (j.code || j.error || j.message)) || ('http-' + r.status),
      json: j };
  }
  /* Snapshot publicable: motor + traducción de contrato. Las noticias
   * salen del día de hoy si la app las guarda ahí; si no, lista vacía. */
  function construirContrato(datos) {
    const motor = obj(root.CabinaDinamicas);
    if (!motor || typeof motor.snapshot !== 'function' ||
        typeof motor.snapshotContrato !== 'function' || !datos) return null;
    const snap = motor.snapshot({
      settings: datos.settings, days: datos.days, trades: datos.trades,
    });
    const diaHoy = datos.days && typeof datos.days === 'object'
      ? (Array.isArray(datos.days)
        ? datos.days.find(d => d && (d.fecha || d.date) === snap.fecha)
        : datos.days[snap.fecha]) : null;
    const noticias = (diaHoy && diaHoy.noticias) ||
      (datos.settings && datos.settings.noticias) || [];
    const contrato = motor.snapshotContrato(snap, { noticias });
    // Los widgets enseñan la edad del dato con esta hora de publicación.
    contrato.publicadoEn = new Date().toISOString();
    return contrato;
  }
  let ultimaPublicacion = null; // { ok, cuando: Date, error }
  async function publicarSnapshot() {
    const ses = sesLee();
    if (!ses) { ultimaPublicacion = { ok: false, error: 'sin-sesion' }; return ultimaPublicacion; }
    const { datos } = leerDatos();
    const contrato = construirContrato(datos);
    if (!contrato || !contrato.fecha) {
      ultimaPublicacion = { ok: false, error: 'sin-datos' }; return ultimaPublicacion;
    }
    const up = await nubeFetch('/rest/v1/cabina_snapshot', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: { user_id: ses.uid, snapshot: contrato },
    });
    if (!up.ok) { ultimaPublicacion = { ok: false, error: up.error }; return ultimaPublicacion; }
    ultimaPublicacion = { ok: true, cuando: new Date(), error: null };
    // Cruces de límite tras publicar: la función decide y deduplica.
    nubeFetch('/functions/v1/sesion-push', {
      method: 'POST', body: { modo: 'cruces', user_id: ses.uid },
    }).catch(() => {});
    return ultimaPublicacion;
  }
  /* ── Tokens del widget ────────────────────────────────────────────
   * El token se genera aquí (≥32 bytes aleatorios), se muestra UNA vez
   * y a la base solo sube su sha256 hex: cabina_tokens ni acepta otra
   * cosa (su constraint rechaza el token en claro). Revocar = sellar
   * revoked_at; el grant del cliente solo permite esa columna. */
  const b64urlDe = bytes => {
    let s = '';
    for (const b of bytes) s += String.fromCharCode(b);
    return root.btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  };
  async function sha256hex(textoPlano) {
    const buf = await root.crypto.subtle.digest('SHA-256',
      new root.TextEncoder().encode(textoPlano));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }
  async function generarToken() {
    if (!sesLee()) return { ok: false, error: 'sin-sesion' };
    const bytes = new Uint8Array(32);
    root.crypto.getRandomValues(bytes);
    const token = b64urlDe(bytes);
    const hash = await sha256hex(token);
    const r = await nubeFetch('/rest/v1/cabina_tokens', {
      method: 'POST', headers: { Prefer: 'return=minimal' },
      body: { token_hash: hash },
    });
    return r.ok ? { ok: true, token } : { ok: false, error: r.error };
  }
  async function listarTokens() {
    const r = await nubeFetch(
      '/rest/v1/cabina_tokens?select=id,created_at,revoked_at&order=created_at.desc&limit=10');
    return r.ok && Array.isArray(r.json) ? { ok: true, tokens: r.json }
      : { ok: false, error: r.error || 'sin-datos' };
  }
  async function revocarToken(id) {
    const r = await nubeFetch('/rest/v1/cabina_tokens?id=eq.' +
      encodeURIComponent(id), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: { revoked_at: new Date().toISOString() },
    });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }

  /* ── Diagnóstico de activación ────────────────────────────────────
   * Estado por pieza, leído de la propia cuenta; jamás valores de
   * secretos: de la función solo se enseña su respuesta (que ya nombra
   * faltantes sin valores). El reloj pg_cron no se puede leer desde el
   * cliente: se dice, y su evidencia indirecta es el historial. */
  let ultimaPrueba = null; // { cuando, respuesta } de sesion-push
  async function probarFuncion() {
    const ses = sesLee();
    if (!ses) return { ok: false, error: 'sin-sesion' };
    const r = await nubeFetch('/functions/v1/sesion-push', {
      method: 'POST', body: { modo: 'prueba', user_id: ses.uid },
    });
    ultimaPrueba = { cuando: new Date(), respuesta: r.json || { error: r.error } };
    return { ok: r.ok, respuesta: ultimaPrueba.respuesta };
  }
  async function diagnostico() {
    const ses = sesLee();
    const salida = { sesion: !!ses, snapshot: null, tokens: null,
      suscripciones: null, prueba: ultimaPrueba };
    if (!ses) return salida;
    const s = await nubeFetch('/rest/v1/cabina_snapshot?select=updated_at,snapshot');
    if (s.ok && Array.isArray(s.json) && s.json.length) {
      const fila = s.json[0];
      const edadMin = Math.max(0, Math.round(
        (Date.now() - new Date(fila.updated_at).getTime()) / 60000));
      salida.snapshot = { actualizadoHaceMin: edadMin,
        fecha: fila.snapshot && fila.snapshot.fecha || null };
    } else if (s.ok) salida.snapshot = { actualizadoHaceMin: null, fecha: null };
    const t = await listarTokens();
    if (t.ok) salida.tokens = t.tokens.filter(x => !x.revoked_at).length;
    const sub = await nubeFetch(
      '/rest/v1/cabina_push_subscriptions?select=id&limit=20');
    if (sub.ok && Array.isArray(sub.json)) salida.suscripciones = sub.json.length;
    return salida;
  }
  function textoPrueba(p) {
    if (!p) return 'Función de avisos: sin probar todavía (usa «Probar avisos»).';
    const r = p.respuesta || {};
    if (r.error === 'faltan-secretos-vapid') {
      return 'Función desplegada, faltan secretos: ' +
        (Array.isArray(r.faltan) ? r.faltan.join(', ') : '') +
        '. Créalos en Supabase → Edge Functions → Secrets (la privada, nunca por chat).';
    }
    if (r.error === 'vapid-invalido') {
      return 'Función desplegada, secreto mal formado: ' + (r.campo || '') +
        '. Regenera el par y vuelve a crear ese secreto.';
    }
    if (r.error === 'sin-suscripcion') {
      return 'Función y secretos correctos; este aparato aún no tiene suscripción: activa los avisos en este aparato.';
    }
    if (typeof r.enviadas === 'number') {
      return 'Función correcta: prueba enviada a ' + r.enviadas + ' aparato(s).';
    }
    return 'Función respondió: ' + (r.error || 'respuesta sin detalle') + '.';
  }

  /* ── Simulador de avisos ──────────────────────────────────────────
   * «Qué avisaría hoy» sin enviar nada: el motor evalúa el snapshot
   * actual. Las vistas previas por regla se generan con el MISMO motor
   * y entradas sintéticas mínimas (p. ej. pérdida al 100% del límite),
   * así el texto que se enseña es el que saldría, con tus cifras. */
  function horaETTexto() {
    const et = ahoraET();
    if (!et) return null;
    return String(Math.floor(et.minutos / 60)).padStart(2, '0') + ':' +
      String(et.minutos % 60).padStart(2, '0');
  }
  function simularAhora(datos) {
    const motor = obj(root.CabinaDinamicas);
    const contrato = construirContrato(datos);
    if (!motor || typeof motor.reglasNotificacion !== 'function' || !contrato)
      return null;
    const noticia = (contrato.noticias || [])[0] || null;
    const avisos = motor.reglasNotificacion({
      snapshot: contrato, ahoraET: horaETTexto(),
      noticiaAltaImpacto: noticia
        ? { titulo: noticia.titulo, hora: noticia.hora } : null,
    });
    return { contrato, avisos };
  }
  function previewsReglas(datos) {
    const motor = obj(root.CabinaDinamicas);
    const contrato = construirContrato(datos);
    if (!motor || typeof motor.reglasNotificacion !== 'function' || !contrato)
      return [];
    const lim = contrato.limiteDiario;
    const conPnl = pnl => ({ ...contrato, pnlHoy: pnl,
      perdidaHoy: Math.max(0, -pnl),
      pctLimite: lim ? Math.max(0, -pnl) / lim : null,
      riesgoRestante: lim ? Math.max(0, lim - Math.max(0, -pnl)) : null });
    const intentos = [
      { id: 'limite-100', cuando: 'Si tu pérdida llega al 100% del límite',
        entrada: lim ? { snapshot: conPnl(-lim), ahoraET: '10:00' } : null },
      { id: 'limite-80', cuando: 'Si tu pérdida llega al 80% del límite',
        entrada: lim ? { snapshot: conPnl(-0.8 * lim), ahoraET: '10:00' } : null },
      { id: 'killzone', cuando: 'Al abrir una Kill Zone con checklist incompleto o noticia cerca',
        entrada: { snapshot: { ...contrato,
            checklist: { hechos: 0, total: Math.max(1, contrato.checklist.total || 1), faltan: contrato.checklist.faltan },
            proximaKillZone: { nombre: 'NY AM', inicioET: '08:30', minutosFaltan: 10 } },
          ahoraET: '10:00' } },
      { id: 'noticia', cuando: 'Con una noticia de alto impacto hoy',
        entrada: { snapshot: contrato, ahoraET: '10:00',
          noticiaAltaImpacto: { titulo: (contrato.noticias[0] || {}).titulo || 'Noticia', hora: (contrato.noticias[0] || {}).hora || '08:30' } } },
      { id: 'cierre', cuando: 'A 15 minutos del cierre de tu ventana',
        entrada: { snapshot: { ...contrato, operacionesHoy: Math.max(1, contrato.operacionesHoy || 0) }, ahoraET: '16:45' } },
    ];
    const salida = [];
    for (const intento of intentos) {
      if (!intento.entrada) {
        salida.push({ id: intento.id, cuando: intento.cuando, aviso: null,
          motivo: 'Sin límite diario configurado: esta regla no tiene cifra contra la que disparar.' });
        continue;
      }
      const avisos = motor.reglasNotificacion(intento.entrada);
      const aviso = avisos.find(a => a.id === intento.id) ||
        (intento.id === 'killzone' ? avisos.find(a => a.id === 'killzone') : null);
      salida.push({ id: intento.id, cuando: intento.cuando,
        aviso: aviso || null,
        motivo: aviso ? null : 'Con tus datos actuales el motor no la dispararía ni en el ejemplo.' });
    }
    return salida;
  }

  /* ── Historial de avisos y cierre del día ─────────────────────────
   * El historial sale de cabina_notificaciones_enviadas (el cliente
   * solo puede LEER lo suyo: regla y fecha; la hora exacta no se
   * guarda, así que no se inventa). El cierre lo calcula el motor
   * (cierreSesion) con los trades de hoy en su forma local. */
  async function historialHoy() {
    const et = ahoraET();
    if (!et) return { ok: false, error: 'sin-hora' };
    const r = await nubeFetch('/rest/v1/cabina_notificaciones_enviadas' +
      '?select=regla,fecha&fecha=eq.' + encodeURIComponent(et.fecha) +
      '&order=regla.asc');
    return r.ok && Array.isArray(r.json) ? { ok: true, avisos: r.json }
      : { ok: false, error: r.error || 'sin-datos' };
  }
  function cierreDeHoy(datos) {
    const motor = obj(root.CabinaDinamicas);
    if (!motor || typeof motor.cierreSesion !== 'function' ||
        typeof motor.snapshot !== 'function' || !datos) return null;
    const snap = motor.snapshot({
      settings: datos.settings, days: datos.days, trades: datos.trades,
    });
    const tradesHoy = lista(datos.trades).filter(t => {
      if (!t || typeof t !== 'object') return false;
      const f = t.fecha || t.date || '';
      return String(f).slice(0, 10) === snap.fecha;
    });
    return { snap, cierre: motor.cierreSesion({ snapshot: snap, tradesHoy }) };
  }

  /* ── Suscripción Web Push de este aparato ─────────────────────────
   * La clave pública VAPID la genera el dueño (generador de la tarjeta)
   * y se pega aquí o se lee de su campo si ya está. Suscribirse crea o
   * actualiza SU fila en cabina_push_subscriptions (endpoint único por
   * aparato) con los interruptores por regla de este aparato. */
  const REGLAS_PUSH = [
    ['limite-80', 'Límite diario al 80%'],
    ['limite-100', 'Límite diario alcanzado'],
    ['killzone', 'Kill Zone con checklist incompleto o noticia'],
    ['noticia', 'Noticia de alto impacto'],
    ['cierre', 'Cierre de sesión'],
  ];
  function bytesDeB64url(textoPlano) {
    if (typeof textoPlano !== 'string' || !/^[A-Za-z0-9_-]+$/.test(textoPlano)) return null;
    let b64 = textoPlano.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    try {
      const bin = root.atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) { return null; }
  }
  const clavePublicaValida = v => {
    const b = bytesDeB64url(v);
    return !!(b && b.length === 65 && b[0] === 4);
  };
  let endpointPropio = null;
  async function suscribirPush(clavePublica, reglas) {
    if (!sesLee()) return { ok: false, error: 'sin-sesion' };
    if (!clavePublicaValida(clavePublica))
      return { ok: false, error: 'clave-publica-invalida' };
    if (!('Notification' in root) || !('serviceWorker' in (root.navigator || {})) ||
        !('PushManager' in root))
      return { ok: false, error: 'navegador-sin-push' };
    const permiso = await root.Notification.requestPermission();
    if (permiso !== 'granted') return { ok: false, error: 'permiso-denegado' };
    let sub;
    try {
      const reg = await root.navigator.serviceWorker.ready;
      sub = await reg.pushManager.getSubscription() ||
        await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: bytesDeB64url(clavePublica),
        });
    } catch (e) { return { ok: false, error: 'suscripcion-fallida' }; }
    const j = sub.toJSON();
    if (!j || !j.endpoint || !j.keys || !j.keys.p256dh || !j.keys.auth)
      return { ok: false, error: 'suscripcion-incompleta' };
    endpointPropio = j.endpoint;
    const r = await nubeFetch('/rest/v1/cabina_push_subscriptions', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates' },
      body: { endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
        reglas: reglas || {}, zona_horaria: 'America/New_York' },
    });
    return r.ok ? { ok: true, endpoint: j.endpoint }
      : { ok: false, error: r.error };
  }
  async function guardarReglasPush(reglas) {
    if (!endpointPropio) return { ok: false, error: 'sin-suscripcion-local' };
    const r = await nubeFetch('/rest/v1/cabina_push_subscriptions?endpoint=eq.' +
      encodeURIComponent(endpointPropio), {
      method: 'PATCH', headers: { Prefer: 'return=minimal' },
      body: { reglas },
    });
    return r.ok ? { ok: true } : { ok: false, error: r.error };
  }
  const TEXTO_ERROR_PUSH = {
    'sin-sesion': 'Inicia sesión en Cabina para activar los avisos.',
    'clave-publica-invalida': 'La clave pública no tiene el formato VAPID (65 bytes): genérala en la tarjeta y pega la pública.',
    'navegador-sin-push': 'Este navegador no ofrece Web Push aquí. En iPhone hace falta Cabina instalada en pantalla de inicio (iOS 16.4+).',
    'permiso-denegado': 'Permiso de notificaciones denegado: actívalo en los ajustes del navegador o del sistema.',
    'suscripcion-fallida': 'El navegador no completó la suscripción; vuelve a intentarlo.',
    'suscripcion-incompleta': 'La suscripción llegó sin claves; vuelve a intentarlo.',
  };

  let ultimoDisparo = 0;
  function publicarSiToca() {
    const ahoraMs = Date.now();
    if (ahoraMs - ultimoDisparo < 60000) return;
    ultimoDisparo = ahoraMs;
    publicarSnapshot().then(pintarEstado).catch(() => {});
  }
  function regla(settings, role) {
    const rules = settings && Array.isArray(settings.rules) ? settings.rules : [];
    const r = rules.find(x => x && x.role === role);
    return r && finite(Number(r.value)) && Number(r.value) > 0 ? Number(r.value) : null;
  }
  /* Signo de una operación cerrada sin tocar el cálculo de dinero de la app:
   * solo dirección × (salida − entrada). Sin salida no hay signo. */
  function signo(t) {
    if (!t || !finite(Number(t.entry)) || t.exit == null || !finite(Number(t.exit)))
      return 0;
    const d = Number(t.exit) - Number(t.entry);
    if (d === 0) return 0;
    return (t.direction === 'short' ? -d : d) > 0 ? 1 : -1;
  }
  function resumenHoy(datos, fecha) {
    const trades = lista(datos && datos.trades)
      .filter(t => t && t.date === fecha)
      .sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')));
    let rachaPerdidas = 0;
    for (let i = trades.length - 1; i >= 0; i--) {
      const s = signo(trades[i]);
      if (s < 0) rachaPerdidas++;
      else if (s > 0) break;
    }
    return { operaciones: trades.length, rachaPerdidas,
      cerradas: trades.filter(t => signo(t) !== 0).length };
  }

  /* ── Veredicto ────────────────────────────────────────────────────────
   * Normaliza lo que devuelva el motor a { nivel, titulo, motivos, origen }
   * con nivel ∈ si | precaucion | no | sindatos. Formas aceptadas: string,
   * { ok|puede|permitido|allowed: bool } o { nivel|verdict|estado|decision }
   * con sinónimos es/en; motivos en motivos|reasons|razones|detalle. */
  function nivelDe(v) {
    if (typeof v === 'boolean') return v ? 'si' : 'no';
    const s = String(v == null ? '' : v).toLowerCase().trim();
    if (['si', 'sí', 'ok', 'verde', 'permitido', 'allowed', 'go', 'operar'].includes(s)) return 'si';
    if (['no', 'rojo', 'bloqueado', 'blocked', 'stop', 'no-operar', 'no operar'].includes(s)) return 'no';
    if (['precaucion', 'precaución', 'warn', 'warning', 'amarillo', 'caution', 'cuidado'].includes(s)) return 'precaucion';
    if (['sindatos', 'sin-datos', 'insufficient', 'unknown'].includes(s)) return 'sindatos';
    return null;
  }
  const TITULOS = { si: 'Puedes operar', precaucion: 'Opera con precaución',
    no: 'No operes', sindatos: 'Sin datos suficientes' };
  function normaliza(raw) {
    if (typeof raw === 'string' || typeof raw === 'boolean') {
      const nivel = nivelDe(raw);
      return nivel ? { nivel, titulo: TITULOS[nivel], motivos: [] } : null;
    }
    const r = obj(raw);
    if (!r) return null;
    let nivel = nivelDe(r.nivel != null ? r.nivel
      : r.verdict != null ? r.verdict
      : r.estado != null ? r.estado : r.decision);
    if (!nivel) {
      const bool = [r.ok, r.puede, r.permitido, r.allowed].find(x => typeof x === 'boolean');
      nivel = nivelDe(bool);
    }
    if (!nivel) return null;
    const motivosRaw = r.mensajes || r.motivos || r.reasons || r.razones || r.detalle || r.detail;
    const motivos = (Array.isArray(motivosRaw) ? motivosRaw : motivosRaw ? [motivosRaw] : [])
      .map(m => typeof m === 'string' ? m
        : obj(m) ? String(m.texto || m.text || m.motivo || m.reason || '') : '')
      .filter(Boolean).slice(0, 6);
    return { nivel,
      titulo: String(r.titulo || r.title || r.mensaje || TITULOS[nivel]).slice(0, 120),
      motivos };
  }
  function veredictoMotor(ctx) {
    const motor = obj(root.CabinaDinamicas);
    if (!motor) return null;
    for (const nombre of METODOS) {
      if (typeof motor[nombre] !== 'function') continue;
      try {
        const v = normaliza(motor[nombre](ctx));
        if (v) return Object.assign(v, { origen: 'motor' });
      } catch (e) { /* un motor que lanza no debe romper la cabina */ }
      return null; // método presente pero sin veredicto útil: no probar otros
    }
    return null;
  }
  /* Estimación local de reserva: solo reglas que el usuario ya guardó
   * (pérdida máxima, pérdidas seguidas, ventana) y conteos de hoy. No
   * estima PnL ni sustituye al motor; se etiqueta como estimación. */
  function veredictoLocal(ctx) {
    const { datos, riesgo, setupId, franja, et } = ctx;
    if (!datos || (!datos.settings && !datos.trades))
      return { nivel: 'sindatos', titulo: TITULOS.sindatos, origen: 'local',
        motivos: ['No hay copia local de tus datos en este navegador. ' +
          'Con cuenta en la nube, Dinámicas necesita que la app exponga los datos.'] };
    const motivos = [];
    let nivel = 'si';
    const sube = n => { if (n === 'no' || nivel !== 'no') nivel = n; };
    const maxLoss = regla(datos.settings, 'maxLoss');
    const maxLosses = regla(datos.settings, 'maxLosses');
    const hoy = resumenHoy(datos, et ? et.fecha : '');
    if (maxLosses && hoy.rachaPerdidas >= maxLosses) {
      sube('no');
      motivos.push('Llevas ' + hoy.rachaPerdidas + ' pérdidas seguidas hoy; ' +
        'tu regla cierra el día en ' + maxLosses + '.');
    }
    if (riesgo != null && maxLoss) {
      if (riesgo > maxLoss) {
        sube('no');
        motivos.push('El riesgo ($' + riesgo + ') supera tu pérdida máxima ' +
          'del día ($' + maxLoss + ').');
      } else if (riesgo > maxLoss / 2) {
        sube('precaucion');
        motivos.push('El riesgo es más de la mitad de tu pérdida máxima ' +
          'del día ($' + maxLoss + '): una pérdida deja poco margen.');
      }
    } else if (riesgo == null) {
      sube('precaucion');
      motivos.push('Escribe el riesgo en dólares para juzgar el tamaño.');
    }
    const win = datos.settings && obj(datos.settings.window);
    if (win && finite(Number(win.start)) && finite(Number(win.end)) && et) {
      const franjaReal = franja === 'ahora' ? franjaDe(et.minutos) : franja;
      const dentro = Array.isArray(win.days) && win.days.includes(et.dow) &&
        et.minutos >= Number(win.start) && et.minutos < Number(win.end);
      if (franja === 'ahora' && !dentro) {
        sube('precaucion');
        motivos.push('Ahora estás fuera de tu ventana operativa guardada.');
      } else if (franjaReal === 'cierre' || franjaReal === 'pre') {
        sube('precaucion');
        motivos.push('Esa franja está fuera de la sesión principal.');
      }
    }
    if (!setupId) {
      sube('precaucion');
      motivos.push('Sin setup elegido: si no sabes qué buscas, no hay operación.');
    }
    if (hoy.operaciones > 0)
      motivos.push('Hoy llevas ' + hoy.operaciones + ' operación(es) registrada(s)' +
        (hoy.rachaPerdidas ? ', racha de ' + hoy.rachaPerdidas + ' pérdida(s).' : '.'));
    if (!motivos.length)
      motivos.push('Nada en tus reglas guardadas bloquea esta operación.');
    return { nivel, titulo: TITULOS[nivel], motivos, origen: 'local' };
  }
  function evaluar(entrada) {
    const { datos, fuente } = leerDatos();
    const et = ahoraET();
    const ctx = {
      riesgo: entrada.riesgo, risk: entrada.riesgo,
      setupId: entrada.setupId || null, setup: entrada.setupId || null,
      franja: entrada.franja, band: entrada.franja,
      fechaET: et ? et.fecha : null, minutosET: et ? et.minutos : null,
      ahora: new Date().toISOString(),
      settings: datos ? datos.settings || null : null,
      days: datos ? datos.days || null : null,
      trades: datos ? datos.trades || null : null,
      playbooks: datos ? datos.playbooks || null : null,
      fuente, datos, et,
      franjaHora: et ? Math.floor(et.minutos / 60) : null,
      snapshot: (root.CabinaDinamicas && typeof root.CabinaDinamicas.snapshot === 'function' && datos) ? root.CabinaDinamicas.snapshot({ settings: datos.settings, days: datos.days, trades: datos.trades }) : null,
    };
    return { veredicto: veredictoMotor(ctx) || veredictoLocal(ctx), fuente, et,
      snapshot: ctx.snapshot };
  }

  /* ── Llaves VAPID ───────────────────────────────────────────────────────
   * El par de los avisos push se genera AQUÍ, en el aparato del dueño,
   * con WebCrypto (ECDSA P-256, como el generador del panel): la pública
   * es el punto sin comprimir (65 bytes en base64url) que el navegador
   * usa para suscribirse y que va al secreto VAPID_PUBLIC_KEY; la
   * privada es el escalar del JWK (32 bytes en base64url), el formato
   * que acepta web-push y que valida sesion-push. La privada NO se
   * guarda: vive solo en la memoria de esta página y en el campo que la
   * muestra una sola vez; al recargar, desaparece. Generar no activa
   * nada: los secretos se crean en Supabase (docs/DINAMICAS.md). */
  function b64urlDeBytes(bytes) {
    let bin = '';
    for (const b of bytes) bin += String.fromCharCode(b);
    return root.btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function bytesDeB64url(texto) {
    if (typeof texto !== 'string' || !/^[A-Za-z0-9_-]+$/.test(texto)) return null;
    let b64 = texto.replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4) b64 += '=';
    try {
      const bin = root.atob(b64);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    } catch (e) { return null; }
  }
  /* El formato exacto que la función sesion-push comprueba antes de
   * enviar: pública de 65 bytes con el prefijo 0x04 del punto sin
   * comprimir y privada de 32 bytes. Lo que no lo cumple no se enseña
   * como si sirviera. */
  function formatoVapid(par) {
    const pub = par ? bytesDeB64url(par.publica) : null;
    const priv = par ? bytesDeB64url(par.privada) : null;
    return !!(pub && pub.length === 65 && pub[0] === 4 &&
      priv && priv.length === 32);
  }
  async function generarVapid(subtle) {
    const cripto = subtle || (root.crypto && root.crypto.subtle);
    if (!cripto) throw new Error('este navegador no ofrece WebCrypto; ' +
      'abre Cabina por https o desde el icono instalado y vuelve a intentarlo.');
    const par = await cripto.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pubCruda = new Uint8Array(await cripto.exportKey('raw', par.publicKey));
    const jwk = await cripto.exportKey('jwk', par.privateKey);
    const claves = { publica: b64urlDeBytes(pubCruda),
      privada: jwk && jwk.d ? String(jwk.d) : '' };
    if (!formatoVapid(claves))
      throw new Error('el par generado no pasó la comprobación de formato; inténtalo de nuevo.');
    return claves;
  }

  /* ── Estilos: SOLO tokens del sistema (radios de las escalas base,
     de controles y --rd-; sombras --sh-2, --cab-shadow-card y
     --rd-glass-shadow; blur del cristal --rd-glass-blur). Antes esta
     hoja hablaba otro idioma: radios, sombras y blur escritos a mano,
     fuera de toda escala. ── */
  const CSS = `
.cdin-fab{position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 88px);
  z-index:var(--rd-z-dock,80);min-height:48px;min-width:44px;padding:0 18px;
  border-radius:var(--r-pill);border:1px solid var(--line-strong,var(--line,#2c3442));
  background:var(--surface,#12161d);color:var(--text,#e8ecf2);
  font:600 14px/1 var(--font-ui,system-ui,sans-serif);cursor:pointer;
  box-shadow:var(--cab-shadow-card)}
.cdin-fab:hover{border-color:var(--accent,#4fb3a0)}
.cdin-panel{position:fixed;right:16px;bottom:calc(env(safe-area-inset-bottom,0px) + 148px);
  z-index:var(--rd-z-sheet,120);width:min(360px,calc(100vw - 32px));
  max-height:min(72vh,640px);overflow:auto;padding:16px;border-radius:var(--cab-card-radius);
  border:1px solid var(--line,#1e2531);background:var(--surface,#12161d);
  color:var(--text,#e8ecf2);font:400 14px/1.45 var(--font-ui,system-ui,sans-serif);
  font-variant-numeric:tabular-nums;box-shadow:var(--sh-2)}
.cdin-panel[hidden]{display:none}
.cdin-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.cdin-head h2{margin:0;font-size:16px}
.cdin-close{min-width:44px;min-height:44px;border:0;border-radius:var(--cab-control-radius);
  background:transparent;color:var(--muted,#a2aab9);font-size:20px;cursor:pointer}
.cdin-field{display:grid;gap:6px;margin-top:12px}
.cdin-field label{font-size:12px;font-weight:600;color:var(--muted,#a2aab9)}
.cdin-field input,.cdin-field select{min-height:44px;width:100%;box-sizing:border-box;
  padding:0 12px;border-radius:var(--cab-control-radius);
  border:1px solid var(--control-border,var(--line-strong,#2c3442));
  background:var(--control-bg,var(--surface-2,#181d26));
  color:var(--control-text,var(--text,#e8ecf2));font:inherit}
.cdin-verdict{margin-top:16px;padding:12px;border-radius:var(--r-lg);
  border:1px solid var(--line,#1e2531);background:var(--surface-2,#181d26)}
.cdin-verdict[data-nivel="si"]{border-color:var(--positive,#5bc489);
  background:var(--good-soft,rgba(91,196,137,.13))}
.cdin-verdict[data-nivel="precaucion"]{border-color:var(--warning,#e0a458);
  background:var(--warn-soft,rgba(224,164,88,.15))}
.cdin-verdict[data-nivel="no"]{border-color:var(--negative,#e26959);
  background:var(--bad-soft,rgba(224,96,79,.13))}
.cdin-verdict h3{margin:0 0 6px;font-size:15px}
.cdin-verdict ul{margin:0;padding-left:18px;color:var(--muted,#a2aab9);font-size:13px}
.cdin-origen{margin:10px 0 0;font-size:11px;color:var(--dim,var(--muted,#848ea1))}
.cdin-sec{margin-top:16px;padding-top:12px;border-top:1px solid var(--line,#1e2531)}
.cdin-sec h3{margin:0 0 8px;font-size:14px}
.cdin-tokrow{display:flex;align-items:center;justify-content:space-between;gap:12px;
  padding:8px 0;border-bottom:1px solid var(--line,#1e2531);font-size:13px}
.cdin-tokrow button{min-height:44px;padding:0 12px;border-radius:var(--cab-control-radius);
  border:1px solid var(--line-strong,var(--line,#2c3442));background:transparent;
  color:var(--text,#e8ecf2);cursor:pointer;font:600 13px/1 var(--font-ui,system-ui,sans-serif)}
.cdin-tokrow button:hover{border-color:var(--accent,#4fb3a0)}
.cdin-regla{display:flex;align-items:center;gap:10px;min-height:44px;font-size:13px;cursor:pointer}
.cdin-regla input{width:20px;height:20px;accent-color:var(--accent,#4fb3a0)}
.cdin-chips{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.cdin-chips button{min-height:44px;padding:0 14px;border-radius:var(--cab-control-radius);
  border:1px solid var(--accent,#4fb3a0);background:var(--accent-soft,rgba(79,179,160,.13));
  color:var(--text,#e8ecf2);cursor:pointer;font:600 13px/1 var(--font-ui,system-ui,sans-serif)}
.cdin-chips button[disabled]{opacity:.45;cursor:default}
.cdin-card{margin-top:16px;padding:16px;border-radius:var(--cab-card-radius);
  border:1px solid var(--line,#1e2531);background:var(--surface,#12161d);
  color:var(--text,#e8ecf2);font:400 14px/1.45 var(--font-ui,system-ui,sans-serif);
  font-variant-numeric:tabular-nums}
.cdin-card h2{margin:0 0 6px;font-size:16px}
.cdin-card p{margin:0 0 12px;color:var(--muted,#a2aab9)}
.cdin-open{min-height:44px;padding:0 16px;border-radius:var(--cab-control-radius);cursor:pointer;
  border:1px solid var(--accent,#4fb3a0);background:var(--accent-soft,rgba(79,179,160,.13));
  color:var(--text,#e8ecf2);font:600 14px/1 var(--font-ui,system-ui,sans-serif)}
.cdin-vapid{margin-top:16px;padding-top:12px;border-top:1px solid var(--line,#1e2531)}
.cdin-vapid h3{margin:0 0 6px;font-size:14px}
.cdin-vapid p{margin:0 0 10px;color:var(--muted,#a2aab9);font-size:13px}
.cdin-vapid .cdin-field{margin-top:10px}
.cdin-vapid-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.cdin-copy{min-height:44px;padding:0 14px;border-radius:var(--cab-control-radius);cursor:pointer;
  border:1px solid var(--control-border,var(--line-strong,#2c3442));
  background:var(--control-bg,var(--surface-2,#181d26));
  color:var(--control-text,var(--text,#e8ecf2));font:600 13px/1 var(--font-ui,system-ui,sans-serif)}
.cdin-copy:hover{border-color:var(--accent,#4fb3a0)}
.cdin-copy:disabled,.cdin-open:disabled{opacity:.55;cursor:wait}
.cdin-vapid-msg{margin:10px 0 0!important;font-size:13px;color:var(--muted,#a2aab9)}
.cdin-vapid-msg[data-tipo="error"]{color:var(--negative,#e26959)}
.cdin-fab:focus-visible,.cdin-close:focus-visible,.cdin-open:focus-visible,
.cdin-copy:focus-visible,
.cdin-field input:focus-visible,.cdin-field select:focus-visible,
.cdin-chips button:focus-visible,.cdin-tokrow button:focus-visible,
.cdin-regla input:focus-visible{
  outline:2px solid var(--accent,#4fb3a0);outline-offset:2px}
html[data-cabina-view="redesign"] .cdin-fab,
html[data-cabina-view="redesign"] .cdin-panel,
html[data-cabina-view="redesign"] .cdin-card{
  background:color-mix(in srgb,var(--surface,#12161d) 72%,transparent);
  -webkit-backdrop-filter:blur(var(--rd-glass-blur)) saturate(1.35);
  backdrop-filter:blur(var(--rd-glass-blur)) saturate(1.35);border-radius:var(--rd-radius-lg);
  box-shadow:var(--rd-glass-shadow)}
html[data-cabina-view="redesign"] .cdin-verdict{border-radius:var(--rd-radius-md)}
@media (min-width:900px){.cdin-fab{bottom:24px}.cdin-panel{bottom:84px}}
/* En Cabina el acceso pertenece a las acciones existentes del encabezado.
   No debe tapar cifras ni botones del journal mientras el panel está cerrado.
   La posición flotante queda únicamente como fallback si falta el ancla. */
#tbSecondary .cdin-fab{position:static;min-height:44px;min-width:44px;
  box-shadow:none;backdrop-filter:none;-webkit-backdrop-filter:none;
  white-space:nowrap}
/* Si aparece Resolver conflicto, el encabezado puede tener menos ancho que
   sus acciones. No permitir que el texto de un control encogido se pinte
   (y reciba clics) sobre el botón vecino. La fila se adapta sin ocultar Cuenta. */
@media (min-width:701px){
  #tbSecondary:has(>.cdin-fab){flex:0 0 auto}
  #tbSecondary .cdin-fab{flex:0 0 auto;min-width:max-content}
}
@media (min-width:1280px){
  .topbar:has(#tbSecondary>.cdin-fab){height:auto}
  .topbar:has(#tbSecondary>.cdin-fab) .clock,
  .topbar:has(#tbSecondary>.cdin-fab) .tb-actions{flex-wrap:wrap}
}
@media (prefers-reduced-motion:reduce){
  .cdin-fab,.cdin-panel,.cdin-card{transition:none!important;animation:none!important}}`;

  /* ── DOM ────────────────────────────────────────────────────────────── */
  let els = null, elsTok = null, elsSim = null, elsCierre = null,
    ultimoFoco = null, temporizador = null;
  function pintarHistorial(box, h) {
    if (!box) return;
    box.replaceChildren();
    if (!h.ok) {
      box.append(el('p', 'cdin-origen',
        'Historial sin leer (' + (h.error || 'error') + '): hace falta sesión y conexión.'));
      return;
    }
    if (!h.avisos.length) {
      box.append(el('p', 'cdin-origen',
        'Hoy no se ha enviado ningún aviso todavía: salen al cruzar tu límite, ' +
        'en las Kill Zones y al cierre, o cuando quieras con «Probar avisos» en la tarjeta.'));
      return;
    }
    for (const a of h.avisos) {
      const fila = el('div', 'cdin-tokrow');
      fila.append(el('span', null, a.regla),
        el('span', null, 'enviado hoy · ' + a.fecha));
      box.append(fila);
    }
  }
  function pintarCierre() {
    if (!elsCierre) return;
    const { datos } = leerDatos();
    const r = cierreDeHoy(datos);
    elsCierre.ciBox.replaceChildren();
    if (!r) {
      elsCierre.ciBox.append(el('p', 'cdin-origen',
        'Sin motor o sin datos: el cierre no se inventa.'));
      return;
    }
    elsCierre.ciBox.append(el('p', 'cdin-origen', r.cierre.resumen));
    if (r.cierre.fugaPrincipal)
      elsCierre.ciBox.append(el('p', 'cdin-origen',
        'Fuga principal: ' + r.cierre.fugaPrincipal));
    elsCierre.ciBox.append(el('p', 'cdin-origen',
      'Mañana: ' + r.cierre.accionManana));
  }
  function pintarSimulador(box, kzLinea) {
    const { datos } = leerDatos();
    const sim = simularAhora(datos);
    if (kzLinea) {
      const kz = sim && sim.contrato.proximaKillZone;
      kzLinea.textContent = kz
        ? 'Próxima Kill Zone: ' + kz.nombre + ' · ' + kz.inicioET + ' ET · ' +
          (kz.minutosFaltan <= 0 ? 'abriendo ahora' : 'en ' + kz.minutosFaltan + ' min')
        : 'Sin próxima Kill Zone calculable con tus datos.';
    }
    if (!box) return;
    box.replaceChildren();
    if (!sim) {
      box.append(el('p', 'cdin-origen',
        'Sin motor o sin datos: no se puede simular sin inventar.'));
      return;
    }
    box.append(el('p', 'cdin-origen', sim.avisos.length
      ? 'Ahora mismo dispararía ' + sim.avisos.length + ' aviso(s) (simulación, no se envía nada):'
      : 'Ahora mismo no dispararía ningún aviso con tu snapshot actual.'));
    for (const a of sim.avisos) {
      const fila = el('div', 'cdin-tokrow');
      const txt = el('span', null, a.titulo + ' — ' + a.cuerpo);
      fila.append(txt);
      box.append(fila);
    }
    box.append(el('p', 'cdin-origen', 'Así se vería cada aviso (con tus cifras):'));
    for (const p of previewsReglas(datos)) {
      const fila = el('div', 'cdin-tokrow');
      const txt = el('span', null, p.aviso
        ? p.cuando + ': «' + p.aviso.titulo + ' — ' + p.aviso.cuerpo + '»'
        : p.cuando + ': ' + (p.motivo || ''));
      fila.append(txt);
      box.append(fila);
    }
  }
  async function pintarTokens() {
    if (!elsTok) return;
    const r = await listarTokens();
    elsTok.tokLista.replaceChildren();
    if (!r.ok) {
      elsTok.tokMsg.textContent = 'Tokens: sin sesión o sin conexión (' +
        (r.error || 'error') + ').';
      return;
    }
    if (!r.tokens.length) {
      elsTok.tokMsg.textContent = 'Aún no tienes tokens del widget.';
      return;
    }
    elsTok.tokMsg.textContent = '';
    for (const t of r.tokens) {
      const fila = el('div', 'cdin-tokrow');
      const cuando = new Date(t.created_at);
      const txt = el('span', null,
        'Token del ' + cuando.toLocaleDateString('es') + ' · ' +
        (t.revoked_at ? 'revocado' : 'vigente'));
      fila.append(txt);
      if (!t.revoked_at) {
        const rev = el('button', null, 'Revocar');
        rev.type = 'button';
        rev.addEventListener('click', async () => {
          rev.disabled = true;
          const rr = await revocarToken(t.id);
          if (!rr.ok) elsTok.tokMsg.textContent =
            'No se pudo revocar (' + (rr.error || 'error') + ').';
          pintarTokens();
        });
        fila.append(rev);
      }
      elsTok.tokLista.append(fila);
    }
  }
  const doc = () => root.document;
  function el(tag, cls, texto) {
    const n = doc().createElement(tag);
    if (cls) n.className = cls;
    if (texto != null) n.textContent = texto;
    return n;
  }
  function campo(id, etiqueta, control) {
    const wrap = el('div', 'cdin-field');
    const label = el('label', null, etiqueta);
    label.htmlFor = id;
    control.id = id;
    wrap.append(label, control);
    return wrap;
  }
  function construir() {
    const d = doc();
    const style = el('style'); style.id = IDS.style; style.textContent = CSS;

    const fab = el('button', 'cdin-fab', '¿Puedo operar?');
    fab.id = IDS.fab; fab.type = 'button';
    fab.setAttribute('aria-haspopup', 'dialog');
    fab.setAttribute('aria-expanded', 'false');
    fab.setAttribute('aria-controls', IDS.panel);

    const panel = el('section', 'cdin-panel');
    panel.id = IDS.panel; panel.hidden = true;
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'cdinTitle');
    const head = el('div', 'cdin-head');
    const title = el('h2', null, '¿Puedo operar?'); title.id = 'cdinTitle';
    const close = el('button', 'cdin-close', '×');
    close.type = 'button'; close.setAttribute('aria-label', 'Cerrar Dinámicas');
    head.append(title, close);

    const riesgo = el('input');
    riesgo.type = 'number'; riesgo.min = '0'; riesgo.step = 'any';
    riesgo.inputMode = 'decimal'; riesgo.placeholder = 'Ej. 50';
    const setup = el('select');
    const franja = el('select');
    for (const [valor, texto] of FRANJAS) {
      const o = el('option', null, texto); o.value = valor; franja.append(o);
    }
    const verdict = el('div', 'cdin-verdict');
    verdict.setAttribute('role', 'status');
    verdict.setAttribute('aria-live', 'polite');
    const vTitle = el('h3'); const vList = el('ul'); const vOrigen = el('p', 'cdin-origen');
    verdict.append(vTitle, vList, vOrigen);

    const secTok = el('div', 'cdin-sec');
    const tokH = el('h3', null, 'Widget (Scriptable)');
    const tokBtn = el('button', 'cdin-open', 'Generar token del widget');
    tokBtn.type = 'button';
    const tokUna = el('div', 'cdin-field'); tokUna.hidden = true;
    const tokInput = el('input');
    tokInput.type = 'text'; tokInput.readOnly = true;
    tokInput.setAttribute('aria-label', 'Token del widget, se muestra una sola vez');
    const tokNota = el('p', 'cdin-origen',
      'Se muestra una sola vez: cópialo ahora a Scriptable. En Cabina solo queda su huella (sha256).');
    tokUna.append(tokInput, tokNota);
    const tokMsg = el('p', 'cdin-origen');
    const tokLista = el('div');
    secTok.append(tokH, tokBtn, tokUna, tokMsg, tokLista);
    tokBtn.addEventListener('click', async () => {
      tokBtn.disabled = true;
      const r = await generarToken();
      tokBtn.disabled = false;
      if (r.ok) {
        tokInput.value = r.token; tokUna.hidden = false; tokMsg.textContent = '';
        pintarTokens();
      } else {
        tokMsg.textContent = 'No se pudo generar (' + (r.error || 'error') +
          '): hace falta sesión iniciada en Cabina.';
      }
    });

    const secPush = el('div', 'cdin-sec');
    const puH = el('h3', null, 'Avisos en este aparato');
    const pubInput = el('input');
    pubInput.type = 'text'; pubInput.id = 'cdinVapidPubLocal';
    pubInput.placeholder = 'Clave pública VAPID (la del generador de la tarjeta)';
    pubInput.autocomplete = 'off';
    const toggles = {};
    const reglasBox = el('div');
    for (const [idRegla, etiqueta] of REGLAS_PUSH) {
      const lab = el('label', 'cdin-regla');
      const chk = el('input'); chk.type = 'checkbox'; chk.checked = true;
      chk.addEventListener('change', async () => {
        const reglas = {};
        for (const [k] of REGLAS_PUSH) reglas[k] = toggles[k].checked;
        const r = await guardarReglasPush(reglas);
        if (!r.ok && r.error !== 'sin-suscripcion-local')
          pushMsg.textContent = 'No se guardó el interruptor (' + r.error + ').';
      });
      toggles[idRegla] = chk;
      lab.append(chk, el('span', null, etiqueta));
      reglasBox.append(lab);
    }
    const pushBtn = el('button', 'cdin-open', 'Activar avisos en este aparato');
    pushBtn.type = 'button';
    const pushMsg = el('p', 'cdin-origen');
    pushBtn.addEventListener('click', async () => {
      pushBtn.disabled = true;
      const campoGen = doc().getElementById('cdinVapidPub');
      const clave = (pubInput.value || '').trim() ||
        (campoGen && campoGen.value ? campoGen.value.trim() : '');
      const reglas = {};
      for (const [k] of REGLAS_PUSH) reglas[k] = toggles[k].checked;
      const r = await suscribirPush(clave, reglas);
      pushBtn.disabled = false;
      pushMsg.textContent = r.ok
        ? 'Avisos activados en este aparato. Usa «Probar avisos» en la tarjeta para ver uno de prueba.'
        : (TEXTO_ERROR_PUSH[r.error] || 'No se pudo activar (' + (r.error || 'error') + ').');
    });
    secPush.append(puH,
      campo('cdinVapidPubLocal', 'Clave pública VAPID', pubInput),
      reglasBox, pushBtn, pushMsg);

    const secAvisos = el('div', 'cdin-sec');
    const avH = el('h3', null, 'Avisos de sesión');
    const kzLinea = el('p', 'cdin-origen'); kzLinea.id = 'cdinKz';
    const simBtn = el('button', 'cdin-open', 'Qué avisaría hoy');
    simBtn.type = 'button';
    const simBox = el('div'); simBox.id = 'cdinSim';
    simBtn.addEventListener('click', () => pintarSimulador(simBox, kzLinea));
    secAvisos.append(avH, kzLinea, simBtn, simBox);

    const secCierre = el('div', 'cdin-sec');
    const ciH = el('h3', null, 'Cierre de hoy');
    const ciBox = el('div'); ciBox.id = 'cdinCierre';
    const histBtn = el('button', 'cdin-open', 'Avisos enviados hoy');
    histBtn.type = 'button';
    const histBox = el('div'); histBox.id = 'cdinHist';
    histBtn.addEventListener('click', async () => {
      histBtn.disabled = true;
      const h = await historialHoy();
      histBtn.disabled = false;
      pintarHistorial(histBox, h);
    });
    secCierre.append(ciH, ciBox, histBtn, histBox);

    const chips = el('div', 'cdin-chips'); chips.id = 'cdinChips';
    for (const pctChip of [25, 50, 100]) {
      const b = el('button', null, pctChip + '% del sugerido');
      b.type = 'button'; b.disabled = true;
      b.dataset.pct = String(pctChip);
      b.addEventListener('click', () => {
        const sug = ultimoSugerido;
        if (sug == null) return;
        riesgo.value = String(Math.round(sug * pctChip) / 100);
        refresh();
      });
      chips.append(b);
    }

    panel.append(head,
      campo('cdinRiesgo', 'Riesgo de esta operación (USD)', riesgo),
      chips,
      campo('cdinSetup', 'Setup', setup),
      campo('cdinFranja', 'Franja', franja),
      verdict, secTok, secPush, secAvisos, secCierre);
    elsTok = { tokLista, tokMsg };
    elsSim = { simBox, kzLinea };
    elsCierre = { ciBox };

    fab.addEventListener('click', () => {
      if (!panel.hidden) { closePanel(); return; }
      // En móvil, el mismo acceso vive en Más acciones; cerrar el menú antes
      // de abrir y devolver el foco a su disparador, no a un botón oculto.
      const secondary = fab.closest('#tbSecondary');
      const more = d.getElementById('tbMoreBtn');
      if (secondary && secondary.classList.contains('is-open') && more) {
        more.click();
        open(more);
      } else open(fab);
    });
    close.addEventListener('click', closePanel);
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') { e.stopPropagation(); closePanel(); }
    });
    for (const control of [riesgo, setup, franja])
      control.addEventListener('input', programarRefresh),
      control.addEventListener('change', programarRefresh);

    d.head.append(style);
    const secondary = d.getElementById('tbSecondary');
    if (secondary) {
      fab.classList.add('editbtn');
      secondary.prepend(fab);
      d.body.append(panel);
    } else d.body.append(fab, panel);
    els = { style, fab, panel, riesgo, setup, franja, verdict, vTitle, vList, vOrigen };
    inyectarEnAjustesYMas();
    refresh();
    // Publicación del snapshot: al montar, al volver a la app y cada
    // 5 minutos (con throttle de 60 s entre disparos). Sin sesión no
    // reintenta en bucle: el estado lo dice en la tarjeta.
    publicarSiToca();
    root.addEventListener('focus', publicarSiToca);
    if (d.addEventListener) d.addEventListener('visibilitychange', () => {
      if (!d.hidden) publicarSiToca();
    });
    setInterval(publicarSiToca, 5 * 60000);
  }
  /* Sección «Llaves VAPID» de la tarjeta de Ajustes. Sus mensajes y
   * errores viven en su propio renglón, junto a la sección: ninguna
   * acción de aquí espera al refresco del veredicto ni a la red. La
   * privada queda solo en `vapidPrivada` (memoria de la página) y en el
   * campo que la muestra; no pasa por storage, red ni documentos. */
  let vapidPrivada = null;
  function seccionVapid() {
    const wrap = el('div', 'cdin-vapid');
    const h = el('h3', null, 'Llaves VAPID · avisos push');
    const p = el('p', null, 'Genera el par aquí mismo, en tu aparato. ' +
      'La pública queda en su campo: es la del secreto VAPID_PUBLIC_KEY ' +
      'y la que este navegador usa para suscribirse. La privada se ' +
      'muestra una sola vez: cópiala directo al secreto ' +
      'VAPID_PRIVATE_KEY de Supabase. Cabina no la guarda en ningún sitio.');
    const btn = el('button', 'cdin-open', 'Generar llaves');
    btn.type = 'button'; btn.id = IDS.vapidBtn;
    const pub = el('input');
    pub.readOnly = true; pub.id = IDS.vapidPub;
    pub.placeholder = 'Se rellena al generar';
    pub.autocomplete = 'off';
    const filaPub = el('div', 'cdin-vapid-row');
    const copiarPub = el('button', 'cdin-copy', 'Copiar pública');
    copiarPub.type = 'button';
    filaPub.append(copiarPub);
    const privWrap = el('div'); privWrap.id = IDS.vapidPrivWrap; privWrap.hidden = true;
    const priv = el('input');
    priv.type = 'password'; priv.readOnly = true; priv.id = IDS.vapidPriv;
    priv.autocomplete = 'off';
    const filaPriv = el('div', 'cdin-vapid-row');
    const copiarPriv = el('button', 'cdin-copy', 'Copiar privada');
    copiarPriv.type = 'button';
    const verPriv = el('button', 'cdin-copy', 'Mostrar');
    verPriv.type = 'button'; verPriv.setAttribute('aria-pressed', 'false');
    filaPriv.append(copiarPriv, verPriv);
    privWrap.append(
      campo(IDS.vapidPriv, 'Clave privada VAPID · una sola vez', priv), filaPriv);
    const msg = el('p', 'cdin-vapid-msg');
    msg.id = IDS.vapidMsg;
    msg.setAttribute('role', 'status');
    msg.setAttribute('aria-live', 'polite');
    const decir = (texto, esError) => {
      msg.textContent = texto;
      if (esError) msg.dataset.tipo = 'error'; else delete msg.dataset.tipo;
    };
    async function copiar(input, valor, nombre) {
      if (!valor) {
        decir('Todavía no hay ' + nombre + ': pulsa «Generar llaves» primero.', true);
        return;
      }
      try {
        if (root.navigator && root.navigator.clipboard &&
            root.navigator.clipboard.writeText) {
          await root.navigator.clipboard.writeText(valor);
        } else {
          input.focus(); input.select();
          if (!doc().execCommand || !doc().execCommand('copy')) throw new Error('sin portapapeles');
        }
        decir(nombre + ' copiada. Pégala en su secreto de Supabase.', false);
      } catch (e) {
        decir('No se pudo copiar sola: toca el campo de la ' + nombre +
          ', selecciona todo y cópiala a mano.', true);
      }
    }
    copiarPub.addEventListener('click', () => copiar(pub, pub.value, 'clave pública'));
    copiarPriv.addEventListener('click', () => copiar(priv, vapidPrivada, 'clave privada'));
    verPriv.addEventListener('click', () => {
      const mostrar = priv.type === 'password';
      priv.type = mostrar ? 'text' : 'password';
      verPriv.textContent = mostrar ? 'Ocultar' : 'Mostrar';
      verPriv.setAttribute('aria-pressed', mostrar ? 'true' : 'false');
    });
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      decir('Generando el par en este aparato…', false);
      try {
        const claves = await generarVapid();
        vapidPrivada = claves.privada;
        pub.value = claves.publica;
        priv.value = claves.privada;
        priv.type = 'password';
        verPriv.textContent = 'Mostrar';
        verPriv.setAttribute('aria-pressed', 'false');
        privWrap.hidden = false;
        decir('Par generado y con el formato comprobado. Copia ahora la ' +
          'privada al secreto VAPID_PRIVATE_KEY y la pública a ' +
          'VAPID_PUBLIC_KEY; crea también VAPID_SUBJECT con «mailto:» y ' +
          'tu correo. Si recargas sin copiar la privada, genera otro par.', false);
      } catch (e) {
        vapidPrivada = null;
        priv.value = '';
        privWrap.hidden = true;
        decir('No se pudo generar: ' +
          (e && e.message ? e.message : 'error inesperado.'), true);
      } finally { btn.disabled = false; }
    });
    wrap.append(h, p, btn,
      campo(IDS.vapidPub, 'Clave pública VAPID', pub), filaPub, privWrap, msg);
    return wrap;
  }
  /* Tarjeta en Ajustes y acceso en Más: anclas existentes, sin tocar su
   * navegación. Si un ancla no está (otra vista/versión), se omite esa
   * pieza y queda el botón flotante; nunca se fuerza el DOM ajeno. */
  function inyectarEnAjustesYMas() {
    const d = doc();
    const shell = d.querySelector('.tab[data-tab="ajustes"] .settings-shell');
    if (shell && !d.getElementById(IDS.card)) {
      const card = el('section', 'cdin-card'); card.id = IDS.card;
      const h = el('h2', null, 'Dinámicas');
      const p = el('p', null, 'Antes de entrar: riesgo, setup y franja ' +
        'contra tus reglas guardadas y lo que llevas hoy.');
      const btn = el('button', 'cdin-open', '¿Puedo operar?');
      btn.type = 'button'; btn.addEventListener('click', open);
      const estado = el('p', 'cdin-origen'); estado.id = 'cdinEstado';
      const diagBtn = el('button', 'cdin-open', 'Revisar activación');
      diagBtn.type = 'button'; diagBtn.id = 'cdinDiagBtn';
      const pruebaBtn = el('button', 'cdin-open', 'Probar avisos');
      pruebaBtn.type = 'button'; pruebaBtn.id = 'cdinPruebaBtn';
      const diagBox = el('div'); diagBox.id = 'cdinDiag';
      diagBtn.addEventListener('click', async () => {
        diagBtn.disabled = true;
        const d = await diagnostico();
        diagBtn.disabled = false;
        pintarDiag(diagBox, d);
      });
      pruebaBtn.addEventListener('click', async () => {
        pruebaBtn.disabled = true;
        await probarFuncion();
        pruebaBtn.disabled = false;
        pintarDiag(diagBox, await diagnostico());
      });
      card.append(h, p, btn, estado, diagBtn, pruebaBtn, diagBox, seccionVapid());
      shell.append(card);
      pintarEstado();
    }
    const grid = d.querySelector('#mobileMoreOv .mobile-more-grid');
    if (grid && !d.getElementById(IDS.more)) {
      const btn = el('button', null, 'Dinámicas');
      btn.id = IDS.more; btn.type = 'button';
      btn.addEventListener('click', () => {
        const cerrar = d.querySelector('#mobileMoreOv [data-mobile-more-close]');
        if (cerrar) cerrar.click();
        open(d.getElementById('mobileMoreBtn'));
      });
      grid.append(btn);
    }
  }
  function pintarEstado() {
    const n = doc() && doc().getElementById('cdinEstado');
    if (!n) return;
    if (!sesLee()) {
      n.textContent = 'Widgets y avisos: inicia sesión en Cabina para publicar tu snapshot.';
      return;
    }
    if (!ultimaPublicacion) {
      n.textContent = 'Widgets y avisos: publicando tu snapshot…';
      return;
    }
    if (ultimaPublicacion.ok) {
      n.textContent = 'Snapshot publicado ' +
        ultimaPublicacion.cuando.toLocaleTimeString('es', {
          hour: '2-digit', minute: '2-digit' }) +
        ': widgets y avisos leen tus cifras de hoy.';
      return;
    }
    const motivo = {
      'sin-datos': 'aún no hay datos de hoy en este aparato: abre tu sesión y registra tu primera operación o tu checklist',
      'sesion-caducada': 'tu sesión caducó: vuelve a entrar en Cabina y se publica solo',
      'sin-conexion': 'sin conexión ahora: se reintenta al volver a la app',
    }[ultimaPublicacion.error] ||
      'error ' + (ultimaPublicacion.error || 'desconocido') +
      ': revisa el diagnóstico de activación aquí abajo';
    n.textContent = 'Snapshot sin publicar: ' + motivo + '.';
  }
  function pintarDiag(box, d) {
    if (!box) return;
    box.replaceChildren();
    const fila = (etiqueta, valor) => {
      const row = el('div', 'cdin-tokrow');
      row.append(el('span', null, etiqueta), el('span', null, valor));
      box.append(row);
    };
    fila('Sesión de Cabina', d.sesion ? 'Iniciada' : 'Sin iniciar: inicia sesión para activar');
    fila('Snapshot publicado', !d.sesion ? '—'
      : d.snapshot == null ? 'Sin leer (sin conexión)'
      : d.snapshot.fecha == null ? 'Todavía ninguno: abre Cabina con sesión y vuelve a revisar'
      : 'Sí, de ' + d.snapshot.fecha + ' (hace ' + d.snapshot.actualizadoHaceMin + ' min)');
    fila('Tokens del widget', !d.sesion ? '—'
      : d.tokens == null ? 'Sin leer' : d.tokens + ' vigente(s)');
    fila('Aparatos con avisos', !d.sesion ? '—'
      : d.suscripciones == null ? 'Sin leer' : String(d.suscripciones));
    const p = el('p', 'cdin-origen', textoPrueba(d.prueba));
    box.append(p);
    box.append(el('p', 'cdin-origen',
      'Reloj de avisos (pg_cron): no se puede leer desde la app; su evidencia es el historial de avisos enviados.'));
  }
  function poblarSetups(datos) {
    const actual = els.setup.value;
    const playbooks = lista(datos && datos.playbooks)
      .filter(p => p && p.id && (p.name || p.title)).slice(0, 60);
    els.setup.replaceChildren();
    const sin = el('option', null, 'Sin setup / otro'); sin.value = '';
    els.setup.append(sin);
    for (const p of playbooks) {
      const o = el('option', null, String(p.name || p.title));
      o.value = String(p.id);
      els.setup.append(o);
    }
    if ([...els.setup.options].some(o => o.value === actual)) els.setup.value = actual;
  }
  let ultimoSugerido = null;
  function refresh() {
    if (!els) return null;
    const { datos } = leerDatos();
    poblarSetups(datos);
    const riesgoRaw = els.riesgo.value.trim();
    const riesgo = riesgoRaw === '' ? null : Number(riesgoRaw);
    const { veredicto, fuente, snapshot } = evaluar({
      riesgo: finite(riesgo) && riesgo >= 0 ? riesgo : null,
      setupId: els.setup.value || null,
      franja: els.franja.value || 'ahora',
    });
    ultimoSugerido = snapshot && finite(Number(snapshot.riesgoSugerido))
      ? Number(snapshot.riesgoSugerido) : null;
    const chipsN = doc().getElementById('cdinChips');
    if (chipsN) for (const b of chipsN.querySelectorAll('button')) {
      b.disabled = ultimoSugerido == null;
      if (ultimoSugerido != null) {
        const monto = Math.round(ultimoSugerido * Number(b.dataset.pct)) / 100;
        b.textContent = b.dataset.pct + '% · $' + monto.toLocaleString('en-US');
      }
    }
    els.verdict.dataset.nivel = veredicto.nivel;
    els.vTitle.textContent = veredicto.titulo;
    els.vList.replaceChildren(...veredicto.motivos.map(m => el('li', null, m)));
    els.vOrigen.textContent =
      (veredicto.origen === 'motor' ? 'Veredicto del motor Dinámicas'
        : 'Estimación local desde tus reglas guardadas (el motor no devolvió veredicto)') +
      ' · datos: ' + (fuente === 'window' ? 'expuestos por la app'
        : fuente === 'local' ? 'copia local de este navegador'
        : 'sin copia local en este navegador') +
      '. El veredicto solo lee; lo único que se publica es tu snapshot de sesión.';
    return veredicto;
  }
  function programarRefresh() {
    clearTimeout(temporizador);
    temporizador = setTimeout(refresh, 120);
  }
  function open(opener) {
    if (!els) return;
    ultimoFoco = opener && typeof opener.focus === 'function' ? opener : doc().activeElement;
    els.panel.hidden = false;
    els.fab.setAttribute('aria-expanded', 'true');
    refresh();
    pintarTokens();
    if (elsSim) pintarSimulador(elsSim.simBox, elsSim.kzLinea);
    pintarCierre();
    els.riesgo.focus();
  }
  function closePanel() {
    if (!els) return;
    els.panel.hidden = true;
    els.fab.setAttribute('aria-expanded', 'false');
    const visible = n => n && n.isConnected && n.getClientRects().length > 0;
    if (visible(ultimoFoco) && ultimoFoco.focus) ultimoFoco.focus();
    else if (visible(els.fab)) els.fab.focus();
    else {
      const more = doc().getElementById('tbMoreBtn');
      if (visible(more)) more.focus();
    }
  }
  function mount() {
    if (els || !doc() || !doc().body) return !!els;
    if (!obj(root.CabinaDinamicas)) return false;
    construir();
    return true;
  }
  function unmount() {
    vapidPrivada = null;
    if (!els) return;
    for (const id of Object.values(IDS)) {
      const n = doc().getElementById(id);
      if (n) n.remove();
    }
    els = null;
  }
  /* Arranque: espera DOM + motor (por si el orden de scripts cambia), con
   * tope; si el motor nunca llega, no se inyecta nada. */
  function arranque() {
    if (mount()) return;
    let intentos = 0;
    const reloj = setInterval(() => {
      if (mount() || ++intentos >= 20) clearInterval(reloj);
    }, 250);
  }
  if (typeof root.document !== 'undefined') {
    if (root.document.readyState === 'loading')
      root.document.addEventListener('DOMContentLoaded', arranque);
    else arranque();
  }
  root.CabinaDinamicasUI = Object.freeze({
    VERSION, mount, unmount, refresh, open, close: closePanel,
    publicarSnapshot,
    _evaluar: evaluar, _normaliza: normaliza, _construirContrato: construirContrato,
    _tokens: { generarToken, listarTokens, revocarToken },
    _diagnostico: diagnostico, _probarFuncion: probarFuncion, _textoPrueba: textoPrueba,
    _simularAhora: simularAhora, _previewsReglas: previewsReglas,
    _historialHoy: historialHoy, _cierreDeHoy: cierreDeHoy,
    _push: { suscribirPush, guardarReglasPush, clavePublicaValida, REGLAS_PUSH },
    _vapid: Object.freeze({ generar: generarVapid, formato: formatoVapid,
      bytesDeB64url }),
  });
})(typeof globalThis !== 'undefined' ? globalThis : window);
