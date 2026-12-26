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
   src.includes("'/functions/v1/sesion-push'") &&
   src.includes("modo: 'cruces'"),
  'rutas permitidas: upsert de su snapshot y cruces de sesion-push');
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

/* ── Llaves VAPID: generador en la propia Cabina ─────────────────────── */
ok(src.includes('Llaves VAPID') && src.includes('Generar llaves') &&
   src.includes('Clave pública VAPID') && src.includes('Clave privada VAPID'),
  'sección Llaves VAPID con generar, pública y privada en la tarjeta');
ok(src.includes('cdinVapidPub') && src.includes('cdinVapidPriv') &&
   src.includes('cdinVapidMsg') && src.includes('seccionVapid()') &&
   src.includes('card.append(h, p, btn, estado, seccionVapid())'),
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

console.log('\n' + (count - failed.length) + '/' + count + ' aserciones en verde');
if (failed.length) { console.error('FALLOS: ' + failed.join(' · ')); process.exit(1); }
