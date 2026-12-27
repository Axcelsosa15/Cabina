/* Dinámicas UI: capa de interfaz sin escrituras ni cálculos propios.
 * Aserciones de texto/estructura sobre dinamicas-ui.js + comportamiento del
 * adaptador de veredicto en Node (sin DOM: no debe auto-montar nada). */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const src = readFileSync(join(here, '..', 'dinamicas-ui.js'), 'utf8');
const failed = [];
let count = 0;
function ok(value, title) {
  count++;
  console.log('  ' + (value ? '✅' : '❌') + ' ' + title);
  if (!value) failed.push(title);
}

/* ── Estructura y límites ─────────────────────────────────────────────── */
ok(!/localStorage\.setItem|localStorage\.removeItem|localStorage\.clear/.test(src),
  'nunca escribe en localStorage');
/* AJUSTE dinamicas-publicador: la capa ya no es «sin red». Su único
   tráfico permitido es con la Supabase del dueño y solo por las rutas
   de Dinámicas (su snapshot y la función de avisos), con la sesión que
   app.js mantiene. Eso se exige aquí con la misma dureza que antes se
   exigía la ausencia total de red. */
ok(!/XMLHttpRequest|WebSocket|sendBeacon/.test(src),
  'sin XHR/WebSocket/sendBeacon: solo fetch a su Supabase');
ok(src.includes("const NUBE_URL = 'https://lazniuuedlhqomfyykvf.supabase.co'") &&
   (src.match(/root\.fetch\(/g) || []).length === 1 &&
   src.includes('NUBE_URL + ruta'),
  'un solo punto de fetch y siempre contra NUBE_URL');
ok(src.includes("'/rest/v1/cabina_snapshot'") &&
   src.includes("'/rest/v1/cabina_tokens'") &&
   src.includes("'/rest/v1/cabina_push_subscriptions'") &&
   src.includes("'/functions/v1/sesion-push'") &&
   src.includes("modo: 'cruces'"),
  'rutas permitidas: snapshot, tokens, suscripciones y cruces de sesion-push');
ok(src.includes("const SES_KEY = 'cabina-sesion:v1'") &&
   !/refresh_token/.test(src),
  'lee la sesión de app.js y nunca la renueva (un solo renovador)');
ok(!/\.innerHTML\s*=/.test(src),
  'sin innerHTML: el texto dinámico va por textContent');
ok(src.includes("const LS_KEY = 'cabina-mnq:v1'"),
  'lee la copia local cabina-mnq:v1');
ok(src.includes('root.CabinaDinamicas') && /if \(!obj\(root\.CabinaDinamicas\)\) return false/.test(src),
  'sin window.CabinaDinamicas no inyecta nada');
ok(src.includes('root.CabinaData') && src.includes('root.CABINA_STATE'),
  'prefiere datos expuestos en window si la app los ofrece');

/* ── Accesibilidad y tacto ────────────────────────────────────────────── */
ok(/min-height:48px;min-width:44px/.test(src), 'botón flotante ≥44px');
ok(/\.cdin-close\{min-width:44px;min-height:44px/.test(src), 'cerrar ≥44px');
ok(/\.cdin-field input,\.cdin-field select\{min-height:44px/.test(src),
  'inputs y selects ≥44px');
ok(/\.cdin-open\{min-height:44px/.test(src), 'botón de la tarjeta ≥44px');
ok(src.includes("setAttribute('aria-haspopup', 'dialog')") &&
   src.includes("setAttribute('aria-expanded'") &&
   src.includes("setAttribute('role', 'dialog')") &&
   src.includes("setAttribute('aria-live', 'polite')"),
  'diálogo accesible: haspopup/expanded/role/live');
ok(src.includes("e.key === 'Escape'") && src.includes('ultimoFoco'),
  'Esc cierra y el foco vuelve a quien abrió');
ok(src.includes(':focus-visible') && src.includes('prefers-reduced-motion'),
  'foco visible y respeto a reduced-motion');

/* ── Enganches sin Frankenstein ───────────────────────────────────────── */
ok(src.includes("'.tab[data-tab=\"ajustes\"] .settings-shell'"),
  'tarjeta Dinámicas anclada en Ajustes existente');
ok(src.includes("'#mobileMoreOv .mobile-more-grid'") &&
   src.includes('data-mobile-more-close'),
  'acceso en Más que cierra el overlay con su propio botón');
ok(src.includes('cdinCard') && src.includes('cdinMoreBtn') &&
   /if \(els \|\|/.test(src),
  'montar dos veces es no-op (ids únicos)');
ok(src.includes('¿Puedo operar?') && src.includes('Riesgo de esta operación') &&
   src.includes("'Setup'") && src.includes("'Franja'"),
  'inputs riesgo/setup/franja presentes');

/* ── Clásica sobria / Redesign glass con tokens ───────────────────────── */
ok(src.includes('var(--surface') && src.includes('var(--line') &&
   src.includes('var(--accent') && src.includes('var(--positive') &&
   src.includes('var(--negative') && src.includes('var(--warning'),
  'colores desde tokens de la app, no paleta propia');
/* AJUSTE diseno-unificado: la aserción anterior exigía el literal
   blur(18px), que era la costura misma (Dinámicas con blur/saturación
   fuera del sistema de cristal). La intención —glass solo en Redesign
   y con los tokens del sistema— se exige ahora sobre el token. */
ok(/html\[data-cabina-view="redesign"\] \.cdin-panel/.test(src) &&
   src.includes('backdrop-filter:blur(var(--rd-glass-blur))') && src.includes('color-mix'),
  'glass solo bajo data-cabina-view=redesign');
ok(!/html\[data-cabina-view="clasica"\][^{]*\{[^}]*backdrop-filter/.test(src),
  'Clásica sin blur: tarjeta sólida y sobria');
ok(src.includes('env(safe-area-inset-bottom') && src.includes('--rd-z-dock') &&
   src.includes('--rd-z-sheet'),
  'safe-area y escala z de Redesign con fallback');

/* ── Comportamiento del adaptador (Node, sin DOM) ─────────────────────── */
await import(pathToFileURL(join(here, '..', 'dinamicas-ui.js')).href);
const UI = globalThis.CabinaDinamicasUI;
ok(!!UI && UI.VERSION === '1.0.0' && typeof UI.mount === 'function' &&
   typeof UI.unmount === 'function' && typeof UI.refresh === 'function',
  'API versionada mount/unmount/refresh');
ok(UI.mount() === false, 'sin DOM ni motor, mount degrada a false sin lanzar');

const hoyET = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
}).format(new Date());
const semilla = {
  settings: {
    rules: [
      { id: 'maxloss', role: 'maxLoss', value: 300 },
      { id: 'maxlosses', role: 'maxLosses', value: 3 },
    ],
    window: { start: 0, end: 1440, days: [0, 1, 2, 3, 4, 5, 6] },
  },
  days: {},
  trades: {},
  playbooks: { pb1: { id: 'pb1', name: 'Continuación MNQ' } },
};
let almacen = JSON.stringify(semilla);
globalThis.localStorage = { getItem: k => (k === 'cabina-mnq:v1' ? almacen : null) };
globalThis.CabinaDinamicas = {}; // motor presente, sin método conocido

let r = UI._evaluar({ riesgo: 50, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'si' && r.veredicto.origen === 'local' && r.fuente === 'local',
  'estimación local etiquetada cuando el motor no responde');
r = UI._evaluar({ riesgo: 400, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'no' && r.veredicto.motivos.some(m => m.includes('pérdida máxima')),
  'riesgo sobre la pérdida máxima del día → no operes');
r = UI._evaluar({ riesgo: 200, setupId: null, franja: 'cierre' });
ok(r.veredicto.nivel === 'precaucion' && r.veredicto.motivos.length >= 2,
  'riesgo alto + sin setup + cierre → precaución con motivos');

const conRacha = structuredClone(semilla);
for (let i = 0; i < 3; i++)
  conRacha.trades['t' + i] = { id: 't' + i, date: hoyET, time: '09:3' + i,
    direction: 'long', entry: 21000, exit: 20990 };
almacen = JSON.stringify(conRacha);
r = UI._evaluar({ riesgo: 50, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'no' && r.veredicto.motivos.some(m => m.includes('pérdidas seguidas')),
  'racha de pérdidas de hoy contra la regla maxLosses → no operes');

almacen = null;
r = UI._evaluar({ riesgo: 50, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'sindatos' && r.fuente === 'ninguna',
  'sin copia local degrada a sin datos, sin inventar veredicto');
almacen = '{json roto';
r = UI._evaluar({ riesgo: 50, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'sindatos', 'JSON local ilegible no rompe ni se reescribe');

/* El motor manda cuando responde, en cualquiera de las formas conocidas. */
almacen = JSON.stringify(semilla);
globalThis.CabinaDinamicas = {
  puedoOperar: ctx => ({ nivel: 'precaucion', titulo: 'Motor: espera',
    motivos: ['riesgo ' + ctx.riesgo, 'franja ' + ctx.franja] }),
};
r = UI._evaluar({ riesgo: 75, setupId: 'pb1', franja: 'tarde' });
ok(r.veredicto.origen === 'motor' && r.veredicto.titulo === 'Motor: espera' &&
   r.veredicto.motivos[0] === 'riesgo 75',
  'veredicto del motor con ctx {riesgo, setupId, franja, settings, trades}');
globalThis.CabinaDinamicas = { veredicto: () => false };
r = UI._evaluar({ riesgo: 10, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.nivel === 'no' && r.veredicto.origen === 'motor',
  'booleano del motor se normaliza');
globalThis.CabinaDinamicas = { evaluar: () => { throw new Error('boom'); } };
r = UI._evaluar({ riesgo: 50, setupId: 'pb1', franja: 'apertura' });
ok(r.veredicto.origen === 'local' && r.veredicto.nivel === 'si',
  'motor que lanza no rompe la cabina: cae a estimación local');
ok(UI._normaliza({ verdict: 'blocked', reasons: [{ text: 'x' }] }).nivel === 'no' &&
   UI._normaliza('verde').nivel === 'si' && UI._normaliza({}) === null,
  'normalización de sinónimos es/en y rechazo de formas vacías');

/* ── Publicador de snapshot ───────────────────────────────────────── */
await import(pathToFileURL(join(here, '..', 'dinamicas.js')).href);
const motorReal = globalThis.CabinaDinamicas;
globalThis.CabinaDinamicas = motorReal;
almacen = JSON.stringify(semilla);
const contratoUI = UI._construirContrato(semilla);
ok(!!contratoUI && contratoUI.checklist && typeof contratoUI.checklist.done === 'number' &&
   typeof contratoUI.estado === 'string' && Array.isArray(contratoUI.noticias),
  'contrato desde la UI: checklist {done,total}, estado y noticias presentes');
const pubSinSesion = await UI.publicarSnapshot();
ok(pubSinSesion.ok === false && pubSinSesion.error === 'sin-sesion',
  'sin sesión en localStorage: publicar degrada a sin-sesion, sin red ni invención');

/* ── Tokens del widget ────────────────────────────────────────────── */
const sesionFalsa = JSON.stringify({ at: 'jwt-falso', rt: 'rt-falso', uid: 'uid-1', exp: Date.now() + 3600000 });
globalThis.localStorage = {
  getItem: k => (k === 'cabina-mnq:v1' ? almacen : k === 'cabina-sesion:v1' ? sesionFalsa : null),
};
const llamadas = [];
globalThis.fetch = async (url, opt) => {
  llamadas.push({ url, opt });
  return { ok: true, status: 201, text: async () => '' };
};
const gen = await UI._tokens.generarToken();
ok(gen.ok && typeof gen.token === 'string' && gen.token.length >= 43 &&
   /^[A-Za-z0-9_-]+$/.test(gen.token),
  'token generado: ≥32 bytes en base64url');
const postToken = llamadas.find(l => l.url.includes('/rest/v1/cabina_tokens'));
const cuerpoToken = JSON.parse(postToken.opt.body);
ok(postToken.opt.method === 'POST' && /^[0-9a-f]{64}$/.test(cuerpoToken.token_hash) &&
   !postToken.opt.body.includes(gen.token),
  'a la base sube solo el sha256 hex; el token en claro jamás sale');
ok(postToken.opt.headers.Authorization === 'Bearer jwt-falso',
  'las llamadas van con la sesión del dueño, no con otra credencial');
globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '[{"id":"t1","created_at":"2026-12-26T10:00:00Z","revoked_at":null}]' });
const listaTok = await UI._tokens.listarTokens();
ok(listaTok.ok && listaTok.tokens.length === 1 && listaTok.tokens[0].id === 't1',
  'listar tokens devuelve las filas propias');
let patchTok = null;
globalThis.fetch = async (url, opt) => { patchTok = { url, opt }; return { ok: true, status: 204, text: async () => '' }; };
const revTok = await UI._tokens.revocarToken('t1');
ok(revTok.ok && patchTok.opt.method === 'PATCH' &&
   typeof JSON.parse(patchTok.opt.body).revoked_at === 'string',
  'revocar sella revoked_at (la única columna que el cliente puede tocar)');
delete globalThis.fetch;

/* ── Diagnóstico de activación ────────────────────────────────────── */
ok(UI._textoPrueba({ respuesta: { error: 'faltan-secretos-vapid', faltan: ['VAPID_PRIVATE_KEY'] } })
     .includes('VAPID_PRIVATE_KEY'),
  'diagnóstico: faltan-secretos nombra el secreto, sin pedir su valor');
ok(UI._textoPrueba({ respuesta: { error: 'vapid-invalido', campo: 'VAPID_PUBLIC_KEY' } })
     .includes('VAPID_PUBLIC_KEY') &&
   UI._textoPrueba({ respuesta: { enviadas: 2 } }).includes('2 aparato'),
  'diagnóstico: vapid-invalido nombra el campo; enviadas se lee tal cual');
const rutasDiag = [];
globalThis.fetch = async (url) => {
  rutasDiag.push(url);
  if (url.includes('cabina_snapshot')) return { ok: true, status: 200,
    text: async () => JSON.stringify([{ updated_at: new Date(Date.now() - 5 * 60000).toISOString(), snapshot: { fecha: '2026-12-26' } }]) };
  if (url.includes('cabina_tokens')) return { ok: true, status: 200,
    text: async () => '[{"id":"t1","created_at":"2026-12-26T10:00:00Z","revoked_at":null},{"id":"t2","created_at":"2026-12-25T10:00:00Z","revoked_at":"2026-12-26T09:00:00Z"}]' };
  if (url.includes('cabina_push_subscriptions')) return { ok: true, status: 200,
    text: async () => '[{"id":"s1"}]' };
  return { ok: false, status: 404, text: async () => '{}' };
};
/* ── Simulador de avisos y vistas previas ─────────────────────────── */
globalThis.CabinaDinamicas = motorReal;
const sim = UI._simularAhora(semilla);
ok(!!sim && Array.isArray(sim.avisos) && !!sim.contrato.proximaKillZone,
  'simulador: evalúa el snapshot actual sin enviar nada');
const prevs = UI._previewsReglas(semilla);
ok(prevs.length === 5 && prevs.find(p => p.id === 'limite-100').aviso &&
   prevs.find(p => p.id === 'limite-100').aviso.cuerpo.includes('$300'),
  'vista previa limite-100: texto del motor con la cifra del dueño ($300)');
ok(prevs.find(p => p.id === 'limite-80').aviso &&
   prevs.find(p => p.id === 'killzone').aviso,
  'vistas previas limite-80 y killzone generadas por el motor, no escritas a mano');
const prevSinLimite = UI._previewsReglas({ settings: {}, days: {}, trades: {} });
ok(prevSinLimite.find(p => p.id === 'limite-100').aviso === null &&
   /Sin límite diario/.test(prevSinLimite.find(p => p.id === 'limite-100').motivo),
  'sin límite configurado: la previa lo dice en vez de inventar una cifra');
globalThis.CabinaDinamicas = motorReal;

/* ── Historial y cierre ───────────────────────────────────────────── */
const fetchPrevioHist = globalThis.fetch;
const cierreUI = UI._cierreDeHoy(semilla);
ok(!!cierreUI && typeof cierreUI.cierre.resumen === 'string' &&
   typeof cierreUI.cierre.accionManana === 'string',
  'cierre del día desde el motor: resumen y acción de mañana');
globalThis.fetch = async (url) => url.includes('cabina_notificaciones_enviadas')
  ? { ok: true, status: 200, text: async () => '[{"regla":"limite-80","fecha":"2026-12-26"},{"regla":"cierre","fecha":"2026-12-26"}]' }
  : { ok: false, status: 404, text: async () => '{}' };
const hist = await UI._historialHoy();
ok(hist.ok && hist.avisos.length === 2 && hist.avisos[0].regla === 'limite-80',
  'historial: lee los avisos enviados hoy de la propia cuenta (regla y fecha, sin hora inventada)');
globalThis.fetch = fetchPrevioHist;

/* ── Atajos de tamaño ─────────────────────────────────────────────── */
ok(src.includes("'% del sugerido'") && src.includes("b.dataset.pct") &&
   src.includes('ultimoSugerido'),
  'chips 25/50/100% del riesgo sugerido, con el monto en la etiqueta');
ok(/\.cdin-chips button\{min-height:44px/.test(src),
  'chips con objetivo táctil ≥44px');
const evalSug = UI._evaluar({ riesgo: 10, setupId: 'pb1', franja: 'apertura' });
ok(!!evalSug.snapshot && typeof evalSug.snapshot.riesgoSugerido === 'number',
  'evaluar expone el snapshot para que los chips lean el sugerido del motor');

/* ── Suscripción push ─────────────────────────────────────────────── */
const parTest = await crypto.subtle.generateKey(
  { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const pubTest = Buffer.from(new Uint8Array(
  await crypto.subtle.exportKey('raw', parTest.publicKey))).toString('base64url');
ok(UI._push.clavePublicaValida(pubTest) === true &&
   UI._push.clavePublicaValida('no-es-clave') === false &&
   UI._push.clavePublicaValida(pubTest.slice(0, 40)) === false,
  'clave pública VAPID: solo pasa el punto sin comprimir de 65 bytes');
ok(UI._push.REGLAS_PUSH.length === 5 &&
   UI._push.REGLAS_PUSH.some(([id]) => id === 'limite-100'),
  'interruptores por regla: las cinco reglas de la función');
const sinPush = await UI._push.suscribirPush(pubTest, {});
ok(sinPush.ok === false && sinPush.error === 'navegador-sin-push',
  'sin PushManager (Node): error preciso, no un silencio');
const claveMala = await UI._push.suscribirPush('corta', {});
ok(claveMala.ok === false && claveMala.error === 'clave-publica-invalida',
  'clave mal formada se rechaza antes de pedir permiso');

/* ── Service worker: el aviso se muestra al llegar ────────────────── */
const swSrc = readFileSync(join(here, '..', 'sw.js'), 'utf8');
ok(swSrc.includes("addEventListener('push'") && swSrc.includes('showNotification') &&
   swSrc.includes("addEventListener('notificationclick'") &&
   swSrc.includes('clients.openWindow'),
  'sw.js: listener push que muestra la notificación y click que abre/enfoca Cabina');
ok(!/supabase/.test(swSrc.split("addEventListener('push'")[1].split("addEventListener('fetch'")[0]),
  'el handler push no cachea ni toca la nube: solo muestra y abre');

/* ── Pulido: tacto, foco y errores accionables ────────────────────── */
for (const cls of ['.cdin-fab{', '.cdin-close{', '.cdin-open{',
    '.cdin-tokrow button{', '.cdin-chips button{', '.cdin-regla{']) {
  const bloque = src.split(cls)[1] || '';
  ok(/min-height:4[48]px|min-height:44px/.test(bloque.slice(0, 400)) ||
     /min-width:44px;min-height:44px/.test(bloque.slice(0, 400)),
    'objetivo táctil ≥44px en ' + cls);
}
ok(src.includes('.cdin-chips button:focus-visible') &&
   src.includes('.cdin-tokrow button:focus-visible') &&
   src.includes('.cdin-regla input:focus-visible'),
  'foco visible también en los controles nuevos (chips, revocar, interruptores)');
ok(src.includes('tu sesión caducó: vuelve a entrar en Cabina') &&
   src.includes('se reintenta al volver a la app'),
  'errores del snapshot traducidos a la acción siguiente, no códigos crudos');

const diag = await UI._diagnostico();
ok(diag.sesion === true && diag.snapshot.fecha === '2026-12-26' &&
   diag.snapshot.actualizadoHaceMin >= 4 && diag.tokens === 1 && diag.suscripciones === 1,
  'diagnóstico: sesión, edad del snapshot, tokens vigentes y aparatos, de la propia cuenta');
delete globalThis.fetch;

/* ── Llaves VAPID: generador en la propia Cabina ─────────────────────── */
ok(src.includes('Llaves VAPID') && src.includes('Generar llaves') &&
   src.includes('Clave pública VAPID') && src.includes('Clave privada VAPID'),
  'sección Llaves VAPID con generar, pública y privada en la tarjeta');
ok(src.includes('cdinVapidPub') && src.includes('cdinVapidPriv') &&
   src.includes('cdinVapidMsg') && src.includes('seccionVapid()') &&
   src.includes('seccionVapid())'),
  'la sección vive en la tarjeta Dinámicas de Ajustes, mensajes en su renglón');
ok(src.includes("name: 'ECDSA'") && src.includes("namedCurve: 'P-256'") &&
   src.includes("exportKey('raw'") && src.includes("exportKey('jwk'"),
  'par WebCrypto ECDSA P-256: pública cruda y privada del JWK');
ok(/\.cdin-copy\{min-height:44px/.test(src) && src.includes('.cdin-vapid-msg'),
  'botones de copiar ≥44px y renglón de mensajes de la sección');
ok(!!UI._vapid && typeof UI._vapid.generar === 'function' &&
   typeof UI._vapid.formato === 'function' &&
   typeof UI._vapid.bytesDeB64url === 'function',
  'API de prueba _vapid { generar, formato, bytesDeB64url }');

let escriturasVapid = 0;
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => { escriturasVapid++; },
  removeItem: () => { escriturasVapid++; },
  clear: () => { escriturasVapid++; },
};
const parVapid = await UI._vapid.generar();
ok(escriturasVapid === 0,
  'generar el par no escribe en localStorage: la privada no se persiste');
ok(/^[A-Za-z0-9_-]{87}$/.test(parVapid.publica) &&
   /^[A-Za-z0-9_-]{43}$/.test(parVapid.privada),
  'base64url exacto: pública de 87 caracteres y privada de 43');
const pubBytesVapid = UI._vapid.bytesDeB64url(parVapid.publica);
const privBytesVapid = UI._vapid.bytesDeB64url(parVapid.privada);
ok(pubBytesVapid && pubBytesVapid.length === 65 && pubBytesVapid[0] === 4,
  'la pública decodifica al punto sin comprimir de 65 bytes (prefijo 0x04)');
ok(privBytesVapid && privBytesVapid.length === 32,
  'la privada decodifica al escalar de 32 bytes que valida sesion-push');
ok(UI._vapid.formato(parVapid) === true &&
   UI._vapid.formato({ publica: parVapid.privada, privada: parVapid.publica }) === false &&
   UI._vapid.formato({ publica: 'no-es-base64url!!', privada: '' }) === false &&
   UI._vapid.formato(null) === false,
  'formatoVapid acepta el par y rechaza cruzadas, basura y null');
{
  const b64url = bytes => Buffer.from(bytes).toString('base64url');
  const jwkVapid = { kty: 'EC', crv: 'P-256', ext: true,
    x: b64url(pubBytesVapid.slice(1, 33)), y: b64url(pubBytesVapid.slice(33, 65)),
    d: parVapid.privada };
  const clavePriv = await crypto.subtle.importKey('jwk', jwkVapid,
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const clavePub = await crypto.subtle.importKey('raw', pubBytesVapid,
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const datosVapid = new TextEncoder().encode('cabina-vapid');
  const firmaVapid = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' }, clavePriv, datosVapid);
  ok(await crypto.subtle.verify(
    { name: 'ECDSA', hash: 'SHA-256' }, clavePub, firmaVapid, datosVapid),
    'el par generado se corresponde: firma con la privada y verifica con la pública');
}

delete globalThis.CabinaDinamicas;
delete globalThis.localStorage;

/* ── Widgets Scriptable: frescura y cuenta atrás ─────────────────── */
const W = n => readFileSync(join(here, '..', 'scriptable', n), 'utf8');
const archivos = ['CabinaSesionWidget.js', 'CabinaRiesgoWidget.js',
  'CabinaCuentasWidget.js', 'CabinaBloqueoWidget.js'];

for (const n of archivos) {
  const src = W(n);
  ok(src.includes('function hoyET()') && src.includes('America/New_York') &&
     src.includes('function esDeHoy(snap)'),
    n + ': calcula hoy ET y compara la fecha del snapshot');
  ok(src.includes('if (!esDeHoy(snap)) return widgetSinHoy(snap'),
    n + ': snapshot de otro día → vista «sin datos de hoy», no pinta cifras viejas');
  ok(src.includes('no muestra cifras de otro día como si fueran de hoy') ||
     src.includes('Abre Cabina para actualizar'),
    n + ': la vista vieja dice la acción siguiente (abrir Cabina)');
}
for (const n of archivos.slice(0, 3)) {
  const src = W(n);
  ok(src.includes('function edadTexto(snap)') && src.includes('publicadoEn') &&
     src.includes('Actualizado hace'),
    n + ': edad del dato desde publicadoEn («Actualizado hace X min»)');
}
const sesion = W('CabinaSesionWidget.js');
ok(sesion.includes('killZone.minutosFaltan') && sesion.includes('inicioET') &&
   sesion.includes('"en " + faltan + " min"') && sesion.includes('abriendo ahora'),
  'Sesión: cuenta atrás de Kill Zone con minutosFaltan e inicioET del motor');

/* ── Micro-detalle CSS de la superficie (medido, no a ojo) ────────── */
const cssCdin = src.slice(src.indexOf('const CSS = `'), src.indexOf('`;', src.indexOf('const CSS = `')));
ok(!/font-size:\d+\.\d+px/.test(cssCdin),
  'micro: ningún font-size con decimales en el CSS de Dinámicas (escala entera)');
ok((cssCdin.match(/font-variant-numeric:tabular-nums/g) || []).length >= 2 &&
   /\.cdin-panel\{[^}]*font-variant-numeric:tabular-nums/.test(cssCdin) &&
   /\.cdin-card\{[^}]*font-variant-numeric:tabular-nums/.test(cssCdin),
  'micro: cifras tabulares en panel y tarjeta, como el resto del sistema');
ok(/\.cdin-sec\{margin-top:16px;padding-top:12px/.test(cssCdin) &&
   /\.cdin-vapid\{margin-top:16px;padding-top:12px/.test(cssCdin),
  'micro: secciones hermanas con el mismo padding-top (12px)');
ok(cssCdin.includes('.cdin-tokrow button:hover{border-color:var(--accent,#4fb3a0)}') &&
   cssCdin.includes('.cdin-copy:hover{border-color:var(--accent,#4fb3a0)}'),
  'micro: hover de acento en los dos botones de borde neutro (tokens y copiar)');

/* ── Micro-detalle de voz: un solo nombre para la Kill Zone ───────── */
const motorSrc = readFileSync(join(here, '..', 'dinamicas.js'), 'utf8');
const reglasSrc = readFileSync(join(here, '..', 'supabase', 'functions',
  'sesion-push', 'reglas.js'), 'utf8');
const sinVariantes = s => !/Kill zones?\b|kill zones?\b|Killzone/.test(s);
ok(sinVariantes(src) && sinVariantes(motorSrc) && sinVariantes(reglasSrc) &&
   archivos.every(n => sinVariantes(W(n))),
  'micro: el término visible es «Kill Zone» (como en app.js), sin variantes ' +
  '«Kill zone»/«kill zone»/«Killzone» en app, motor, función ni widgets');
ok(motorSrc.includes('`Kill Zone ${kz.nombre} en ${kz.minutosFaltan} min`') &&
   reglasSrc.includes('`Kill Zone de ${kz.nombre}:'),
  'micro: título del aviso y cuerpo push usan la misma forma «Kill Zone»');

/* ── Micro-detalle de widgets (medido con la paleta real) ─────────── */
for (const n of archivos.slice(0, 3)) {
  const w = W(n);
  ok(w.includes('tenue: new Color("#97876c")') && !w.includes('#7d6f5a'),
    n + ': tenue #97876c = 5.41:1 sobre el fondo (antes #7d6f5a = 3.87:1, bajo 4.5)');
  ok(w.includes('resto === 0') && w.includes('"Actualizado hace " + horas + " h"'),
    n + ': la edad no dice «0 min» en horas exactas («hace 2 h», no «2 h 0 min»)');
}
const riesgoW = W('CabinaRiesgoWidget.js');
ok(riesgoW.indexOf('if (restante === null || limite === null || limite <= 0) return;') <
   riesgoW.indexOf('const pista = widget.addStack();') &&
   (riesgoW.match(/limite <= 0\) return;/g) || []).length === 1,
  'Riesgo: sin límite no se pinta la pista vacía de la barra (retorno antes de crearla)');
ok(riesgoW.includes('Array.isArray(snap.porque) ? snap.porque.join(" ") : texto(snap.porque)'),
  'Riesgo: «porque» (arreglo de frases) se une con espacios, no con las comas de String()');
const cuentasW = W('CabinaCuentasWidget.js');
ok(cuentasW.includes('"Sin cuentas priorizadas hoy.")') &&
   !cuentasW.includes('Sin cuentas priorizadas hoy: '),
  'Cuentas: el estado vacío no deja un «: —» colgando al final de la frase');
ok(/nombre\.lineLimit = 1;\s*\n\s*nombre\.minimumScaleFactor = 0\.7;/.test(cuentasW),
  'Cuentas: el nombre largo encoge (0.7) antes de cortarse, como en Bloqueo');


console.log('\n' + (count - failed.length) + '/' + count + ' aserciones en verde');
if (failed.length) { console.error('FALLOS: ' + failed.join(' · ')); process.exit(1); }
