/* LA FIRMA POST-CUÁNTICA DE UN RESPALDO · ML-DSA, FIPS 204.
   ─────────────────────────────────────────────────────────────────────────────
   POR QUÉ EXISTE ESTA PRUEBA, Y NO ES «probar que la cripto funciona».

   `integridad.mjs` ya exige que una copia truncada o con un byte cambiado se
   diga en la vista previa. Lo hace con `checksum`, un FNV-1a de 32 bits, y su
   propia cabecera declara el límite: «LO QUE LA HUELLA NO ES: una firma. No hay
   secreto, así que quien edite el fichero puede recalcularla».

   Ese límite es un AGUJERO, y la sección 4 de aquí lo abre a propósito: se
   cambia un P&L, se recalcula el FNV para que cuadre, y la vista previa de la
   cabina anterior a esto habría dicho «el archivo cuadra» sobre un fichero
   manipulado. Es la única aserción de este archivo que no se puede satisfacer
   sin criptografía de llave pública, y es la que decide si esto sirve para algo.

   LAS OTRAS QUE TIENEN QUE PODER FALLAR:

     3. La misma cabina reconoce su propia firma  → `propia`, «este mismo navegador».
     5. Una cabina NUEVA la lee como `ajena` y NO afirma autoría. Si el texto de
        `ajena` dijera «válida» a secas, esta prueba se pone roja: una firma de
        una llave desconocida no prueba de quién viene, porque cualquiera puede
        generar una llave. Contra un sello que promete de más, esto es la red.
     7. Una firma ILEGIBLE sale como `malformada`, NO como `rota`. «Rota» acusa
        de manipulación; no se acusa de lo que no se puede demostrar.
     8. Nada de esto BLOQUEA una importación, ni en el peor caso. El respaldo es
        la única vía de recuperación y una puerta cerrada sería peor que un
        aviso.
     9. La llave privada NO se puede exportar desde la página. Es la afirmación
        central del módulo; sin esta aserción es una frase en un comentario. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
/* 127.0.0.1 es CONTEXTO SEGURO para el navegador, y sin eso `crypto.subtle` no
   existe y las siete secciones de abajo pasarían en verde sin comprobar nada. */
const BASE = `http://127.0.0.1:${srv.address().port}/`;

/* ── El checksum FNV, reimplementado aquí A PROPÓSITO ──────────────────────
   No se le pide a la página que lo calcule: la sección 4 tiene que poder
   FALSIFICARLO como lo falsificaría quien edita el fichero con un editor y un
   script de diez líneas. Si esta copia del algoritmo divergiera de la de
   app.js, la sección 2 lo delataría —el checksum que produce la app no
   coincidiría con el que se calcula aquí— así que la duplicación se vigila
   sola. */
const BK_SELLOS = ['checksum', 'counts', 'firma'];
function canon(v) {
  if (Array.isArray(v)) return '[' + v.map(canon).join(',') + ']';
  if (v && typeof v === 'object') {
    return '{' + Object.keys(v).sort().filter(k => v[k] !== undefined)
      .map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}';
  }
  return JSON.stringify(v === undefined ? null : v);
}
function fnv(txt) {
  let h = 0x811c9dc5;
  for (let i = 0; i < txt.length; i++) {
    h ^= txt.charCodeAt(i) & 0xff; h = Math.imul(h, 0x01000193) >>> 0;
    if (txt.charCodeAt(i) > 0xff) { h ^= txt.charCodeAt(i) >>> 8; h = Math.imul(h, 0x01000193) >>> 0; }
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}
const sinClaves = (o, claves) => {
  const r = {}; Object.keys(o).forEach(k => { if (!claves.includes(k)) r[k] = o[k]; }); return r;
};
const checksumDe = o => fnv(canon(sinClaves(o, BK_SELLOS)));

const op = (id, n) => ({ id, type: 'futuros', instrument: 'MNQ', direction: 'long',
  entry: 20000, stop: 19990, exit: 20000 + n, qty: 1, date: '2026-09-0' + ((n % 9) + 1), time: '10:00' });
const SEMILLA = { settings: { meta: { title: 'Cabina' }, accounts: [] },
  trades: Object.fromEntries([1, 2, 3, 4, 5].map(n => ['t' + n, op('t' + n, n)])) };

const nav = await chromium.launch();
const errs = [];

async function pagina() {
  const ctx = await nav.newContext();
  await ctx.addInitScript(s => { try { if (!localStorage.getItem('cabina-mnq:v1')) localStorage.setItem('cabina-mnq:v1', JSON.stringify(s)); } catch (e) { } }, SEMILLA);
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  await p.goto(BASE, { waitUntil: 'load' });
  await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  await quieto(p, 60, 2500);
  return { ctx, p };
}
/* IDEMPOTENTE a proposito: las secciones 3 y 4 reutilizan la MISMA pagina para
   que la firma se verifique contra la llave que la creo, y en la segunda visita
   el <details> ya esta abierto. Con el `:not([open])` de integridad.mjs —que
   abre una pestaña nueva cada vez y nunca se topa con esto— el localizador no
   resolvia a nada y la prueba moria por timeout en vez de por una asercion. */
async function alPanel(p) {
  await p.click('[data-tab="ajustes"]'); await quieto(p, 60, 1200);
  await p.click('#settingsTabData');
  const cerrado = p.locator('#panelDatos > .settings-details:not([open]) > summary');
  if (await cerrado.count()) await cerrado.first().click();
  await p.waitForTimeout(250);
}
/* El fichero que el usuario se lleva, conduciendo el botón real. */
async function exporta(p) {
  await alPanel(p);
  await p.click('#bkShow'); await p.waitForTimeout(2600);
  const txt = await p.evaluate(() => { const t = document.querySelector('#edFields textarea'); return t ? t.value : ''; });
  await p.keyboard.press('Escape'); await p.waitForTimeout(400);
  return txt;
}
/* Lo que la vista previa DICE, sin confirmar. `p` opcional: pasarla reutiliza
   esa cabina —y por tanto su llave— y omitirla abre una nueva, que es la
   diferencia entre la sección 3 y la 5. */
async function vistaPrevia(json, pDada) {
  const propia = !!pDada;
  const { ctx, p } = propia ? { ctx: null, p: pDada } : await pagina();
  await alPanel(p);
  await p.click('#bkPaste'); await p.waitForTimeout(600);
  await p.fill('#edFields textarea', json); await p.waitForTimeout(250);
  await p.click('#edSave'); await p.waitForTimeout(2600);
  const out = await p.evaluate(() => ({
    titulo: (document.getElementById('edTitle') || {}).textContent || '',
    resumen: (() => { const t = document.querySelector('#ef_resumen'); return t ? t.value.replace(/\s+/g, ' ').trim() : ''; })(),
    aviso: ((document.getElementById('bkImportWarning') || {}).textContent || '').replace(/\s+/g, ' ').trim(),
  }));
  if (propia) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
  else await ctx.close();
  return out;
}

console.log('\n═══ 1 · este navegador trae ML-DSA ═══');
/* Se EXIGE, no se tolera: sin el algoritmo, las secciones 2–7 pasarían en verde
   sobre una función que devuelve null, y «8/8 en verde» no querría decir nada.
   El producto degrada con elegancia —`bkFirmaNota` lo dice y el respaldo sale
   igual—, pero la SUITE tiene que correr donde la firma de verdad ocurre. */
const { ctx: c1, p: p1 } = await pagina();
const cap = await p1.evaluate(async () => {
  const q = window.CabinaPQC;
  if (!q) return { modulo: false };
  const out = { modulo: true, alg: q.ALG, seguro: isSecureContext, algs: q.ALGS.slice(), hay: {} };
  for (const a of q.ALGS) out.hay[a] = await q.disponible(a);
  return out;
});
ok(cap.modulo, 'el módulo CabinaPQC carga en la página');
ok(cap.seguro, 'en contexto seguro, que es lo que crypto.subtle pide');
ok(cap.hay && cap.hay[cap.alg] === true, `${cap.alg} está disponible`, cap.hay && JSON.stringify(cap.hay));
ok(cap.algs && cap.algs.length === 3, 'y los tres niveles de FIPS 204 están en el allowlist', cap.algs && cap.algs.join(' '));

console.log('\n═══ 2 · el respaldo que produce la app SALE FIRMADO ═══');
const txt = await exporta(p1);
let raw = null; try { raw = JSON.parse(txt); } catch (e) { }
ok(!!raw, 'el respaldo es JSON válido', txt ? `${txt.length} bytes` : 'vacío');
ok(raw && raw.firma && typeof raw.firma === 'object', 'y trae el campo `firma`');
ok(raw && raw.firma && raw.firma.alg === cap.alg, 'con el algoritmo nombrado DENTRO del fichero', raw && raw.firma && raw.firma.alg);
/* 1952 y 3309 bytes son los tamaños de FIPS 204 para ML-DSA-65. Se comprueban
   porque un base64 de la longitud equivocada es una firma que no es una firma,
   y `verify` lo diría más tarde y peor. */
const lenPub = raw && raw.firma ? Buffer.from(raw.firma.pub, 'base64').length : 0;
const lenSig = raw && raw.firma ? Buffer.from(raw.firma.sig, 'base64').length : 0;
ok(lenPub === 1952, 'la llave pública mide lo que ML-DSA-65 dice', lenPub + ' B');
ok(lenSig === 3309, 'y la firma también', lenSig + ' B');
/* La huella FNV que produjo la app tiene que ser la que calcula este archivo por
   su cuenta: si no, la sección 4 estaría falsificando mal y pasaría por suerte. */
ok(raw && raw.checksum === checksumDe(raw), 'el checksum de la app y el de esta prueba coinciden (si no, la §4 no probaría nada)', raw && `${raw.checksum} / ${checksumDe(raw)}`);
const notaExp = await p1.evaluate(() => (document.getElementById('bkNote') || {}).textContent || '');
ok(/[Ff]irmado con tu llave/.test(notaExp), 'y al exportar se DICE que va firmado', notaExp.slice(0, 140));

console.log('\n═══ 3 · la MISMA cabina reconoce su propia firma ═══');
const v3 = await vistaPrevia(txt, p1);
ok(/Importar copia/.test(v3.titulo), 'llega a la vista previa', v3.titulo);
ok(/Firma: válida/.test(v3.resumen), 'y la firma sale VÁLIDA', (v3.resumen.match(/Firma:[^]*?(?:\.|$)/) || [''])[0].slice(0, 160));
ok(/este mismo navegador/.test(v3.resumen), 'y dice que la firmó este mismo navegador', (v3.resumen.match(/Firma:[^]*?navegador\./) || [''])[0].slice(0, 160));
ok(/Integridad: el archivo cuadra/.test(v3.resumen), 'el checksum sigue cuadrando, en su propia línea');

console.log('\n═══ 4 · EL AGUJERO QUE CIERRA LA FIRMA ═══');
/* Un P&L cambiado y el FNV RECALCULADO para que cuadre. Es lo que puede hacer
   cualquiera con el fichero y un editor, y hasta aquí la cabina lo habría
   importado diciendo «el archivo cuadra». */
const forjada = JSON.parse(txt);
forjada.trades.t1.exit = 99999;
forjada.checksum = checksumDe(forjada);
const v4 = await vistaPrevia(JSON.stringify(forjada), p1);
ok(/Integridad: el archivo cuadra/.test(v4.resumen), 'el checksum falsificado CUELA, como tenía que colar', (v4.resumen.match(/Integridad:[^]*?\./) || [''])[0].slice(0, 120));
/* «ESTA COPIA NO CUADRA» y no «NO CUADRA»: el texto de la firma rota contiene
   tambien «NO CUADRA», asi que el patron corto hacia que esta asercion mirara la
   linea de la firma creyendo mirar la del checksum — y se ponia roja justo
   cuando la firma funcionaba. Cada asercion mira SU linea. */
ok(!/ESTA COPIA NO CUADRA/.test(v4.resumen), 'así que el sello viejo no ve nada raro');
ok(/FIRMA POST-CUÁNTICA NO CUADRA/.test(v4.resumen), 'Y LA FIRMA LO CAZA', (v4.resumen.match(/ATENCIÓN[^]*?avalado\./) || [''])[0].slice(0, 200));
ok(/cambió después de firmarse/.test(v4.resumen), 'y dice exactamente qué significa', v4.resumen.slice(-170));
ok(/firma post-cuántica NO cuadra/.test(v4.aviso), 'y sube al aviso en rojo del panel', v4.aviso.slice(-120));
await c1.close();

console.log('\n═══ 5 · una cabina NUEVA la lee como AJENA y no afirma autoría ═══');
/* Al restaurar en otro navegador la llave no está en los confiables de nadie.
   Ese es el caso NORMAL de una restauración, y tiene que leerse como lo que es:
   el fichero está íntegro, de quién viene no se sabe. */
const v5 = await vistaPrevia(txt);
ok(/Importar copia/.test(v5.titulo), 'entra igual', v5.titulo);
ok(/de una llave que nunca has visto/.test(v5.resumen), 'se dice que la llave es desconocida', (v5.resumen.match(/Firma:[^]*?escribió\./) || [''])[0].slice(0, 230));
ok(/NO prueba quién lo escribió/.test(v5.resumen), 'y que eso NO prueba autoría — la aserción que impide que el sello prometa de más');
ok(!/este mismo navegador/.test(v5.resumen), 'y no se la atribuye a esta cabina');
ok(!/firma post-cuántica NO cuadra/.test(v5.aviso), 'una llave desconocida NO es un aviso en rojo: lo normal no se pinta de alarma', v5.aviso.slice(-110) || '(sin aviso de firma)');

console.log('\n═══ 6 · un respaldo SIN firma no es un error, y tampoco un verde ═══');
const vieja = JSON.parse(txt);
delete vieja.firma; vieja.checksum = checksumDe(vieja);
const v6 = await vistaPrevia(JSON.stringify(vieja));
ok(/Importar copia/.test(v6.titulo), 'entra', v6.titulo);
ok(/anterior a la firma/.test(v6.resumen), 'y se dice que NO SE PUEDE comprobar de quién viene', (v6.resumen.match(/Firma:[^]*?viene\./) || [''])[0].slice(0, 160));
ok(!/Firma: válida/.test(v6.resumen), 'sin fingir que está firmada');

console.log('\n═══ 7 · lo ilegible es MALFORMADO, no manipulado ═══');
const roto = JSON.parse(txt);
roto.firma = { alg: cap.alg, pub: 'no-es-base64-de-una-llave', sig: 'tampoco', firmadoEn: null };
const v7a = await vistaPrevia(JSON.stringify(roto));
ok(/no tiene forma de firma/.test(v7a.resumen), 'una firma ilegible se dice malformada', (v7a.resumen.match(/Firma:[^]*?comprobar\./) || [''])[0].slice(0, 160));
ok(!/FIRMA POST-CUÁNTICA NO CUADRA/.test(v7a.resumen), 'y NO se acusa de manipulación lo que sólo es ilegible');

const otroAlg = JSON.parse(txt);
otroAlg.firma = Object.assign({}, otroAlg.firma, { alg: 'Ed25519' });
const v7b = await vistaPrevia(JSON.stringify(otroAlg));
ok(/algoritmo que esta versión no implementa/.test(v7b.resumen), 'un algoritmo fuera del allowlist se nombra y se para', (v7b.resumen.match(/Firma:[^]*?comprobar\./) || [''])[0].slice(0, 170));

console.log('\n═══ 8 · NADA de esto bloquea una importación ═══');
ok([v3, v4, v5, v6, v7a, v7b].every(v => /Importar copia/.test(v.titulo)),
  'los seis casos —válida, forjada, ajena, sin firma, malformada y de otro algoritmo— llegan a la vista previa');

console.log('\n═══ 9 · la llave privada NO sale de este navegador ═══');
const { ctx: c9, p: p9 } = await pagina();
await p9.evaluate(async () => { await window.CabinaPQC.identidad(); });
const fuga = await p9.evaluate(async () => {
  const reg = await new Promise(res => {
    const q = indexedDB.open('cabina-pqc', 1);
    q.onsuccess = () => { const t = q.result.transaction('llaves', 'readonly').objectStore('llaves').get('propia'); t.onsuccess = () => res(t.result); t.onerror = () => res(null); };
    q.onerror = () => res(null);
  });
  if (!reg || !reg.priv) return { hay: false };
  const out = { hay: true, extractable: reg.priv.extractable, tipo: reg.priv.type, usos: reg.priv.usages.slice(), exporto: null };
  /* Las CUATRO formas en las que WebCrypto sabe sacar material de una llave. */
  for (const fmt of ['pkcs8', 'jwk', 'raw-seed', 'raw-public']) {
    try { await crypto.subtle.exportKey(fmt, reg.priv); out.exporto = fmt; break; } catch (e) { }
  }
  /* Y que la llave SIRVE para lo que existe, no sólo que esté cerrada. */
  try {
    const s = await crypto.subtle.sign({ name: reg.alg }, reg.priv, new TextEncoder().encode('x'));
    out.firma = s.byteLength;
  } catch (e) { out.firma = 'error: ' + e.name; }
  return out;
});
ok(fuga.hay, 'la llave está guardada en IndexedDB', fuga.tipo);
ok(fuga.extractable === false, 'y marcada como NO extraíble', String(fuga.extractable));
ok(fuga.exporto === null, 'ninguno de los cuatro formatos de exportKey la saca', fuga.exporto || 'ninguno');
ok(fuga.firma === 3309, 'pero sigue firmando: está cerrada, no inútil', String(fuga.firma));
ok(Array.isArray(fuga.usos) && fuga.usos.length === 1 && fuga.usos[0] === 'sign', 'y sólo puede firmar', (fuga.usos || []).join(','));
await c9.close();

console.log('\n═══ 10 · ningún error de página ═══');
ok(errs.length === 0, 'sin errores de JavaScript', errs.join(' | ') || 'ninguno');

await nav.close(); srv.close();
console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
