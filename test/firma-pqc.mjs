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
  /* Finge un navegador sin ML-DSA, para poder correr la §1b en una máquina que
     SÍ lo trae — si no, el camino sin firma no se prueba nunca donde se
     desarrolla, y se podrirá en silencio hasta que CI lo cobre otra vez. No
     toca el producto ni pincha `CabinaPQC` (está congelado, y con razón): hace
     que `generateKey` falle igual que falla en un Chromium que no lo
     implementa, que es por donde `disponible()` lo averigua. */
  if (process.env.CABINA_FINGE_SIN_MLDSA) await ctx.addInitScript(() => {
    const g = crypto.subtle.generateKey.bind(crypto.subtle);
    crypto.subtle.generateKey = function (alg, ...r) {
      const n = String((alg && (alg.name || alg)) || '');
      if (n.startsWith('ML-DSA')) return Promise.reject(new Error('algoritmo no soportado (simulado)'));
      return g(alg, ...r);
    };
  });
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
    confiar: !!document.getElementById('ef_confiar'),
  }));
  if (propia) { await p.keyboard.press('Escape'); await p.waitForTimeout(400); }
  else await ctx.close();
  return out;
}

/* El cierre es común a los DOS caminos (con ML-DSA y sin él): el contrato del
   localizador y «ningún error de página» no dependen de que el navegador sepa
   firmar, y duplicarlos sería dejar que uno de los dos se quedara atrás. */
async function cierra() {
  /* 15 · El contrato del localizador, porque yo mismo lo rompí.
     Cuatro suites (integridad, importar, respaldo-sesion, respaldo-estudio) abren
     «Opciones de respaldo» con «#panelDatos > .settings-details:not([open])». Ese
     selector no es una casualidad: promete que en este panel hay UN solo details
     suelto. Al añadir el panel de llaves colgado directo de la sección pasaron a
     ser dos, y Playwright en modo estricto tiró las cuatro de golpe — no con un
     fallo, con una excepción. Por eso el panel de llaves va dentro de un <div>, y
     por eso esto se mide aquí: quien añada el siguiente details se encuentra un
     rojo con el motivo escrito, en vez de cuatro suites caídas sin explicación. */
  console.log('\n═══ 15 · el panel de Datos sigue teniendo UN solo details suelto ═══');
  const { ctx: c15, p: p15 } = await pagina();
  const sueltos = await p15.locator('#panelDatos > .settings-details').count();
  ok(sueltos === 1, 'el localizador que usan otras cuatro suites sigue siendo único', `${sueltos} details suelto(s) en #panelDatos`);
  ok(await p15.locator('#pqcPanel').count() === 1, 'y el panel de llaves sigue existiendo, sólo que envuelto');
  /* Había DOS formas frágiles, no una. `demo-aislamiento` usaba la variante por
     DESCENDENCIA —«#panelDatos .settings-details»—, que el <div> no arregla:
     el panel de llaves sigue siendo descendiente. Se arregló allí nombrando el
     panel por el botón que se va a pulsar, y eso es el patrón que vale para
     quien venga: `:has(#bkPaste)` no puede volverse ambiguo nunca. */
  const porBoton = await p15.locator('#panelDatos .settings-details:has(#bkPaste)').count();
  ok(porBoton === 1, 'y nombrar el panel por su botón sigue dando uno solo: el patrón que no se rompe', String(porBoton));
  await c15.close();

  console.log('\n═══ 10 · ningún error de página ═══');
  ok(errs.length === 0, 'sin errores de JavaScript', errs.join(' | ') || 'ninguno');

  await nav.close(); srv.close();
  console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
  process.exit(fallos.length ? 1 : 0);
}

console.log('\n═══ 1 · este navegador trae ML-DSA ═══');
/* Escribí aquí que el algoritmo «se EXIGE, no se tolera», con el argumento de
   que sin él las secciones 2–7 pasarían en verde sobre una función que devuelve
   null. El argumento es bueno; la conclusión era mala, y CI me lo cobró: su
   Chromium NO trae ML-DSA —`{"ML-DSA-44":false,"ML-DSA-65":false,"ML-DSA-87":false}`—
   y la suite entera se puso roja por el navegador, no por el código.

   Peor: exigirlo contradice al módulo que prueba. `no_disponible` es uno de los
   SIETE estados de `verifica` precisamente porque este caso es legítimo y hoy es
   el de la mayoría de los navegadores. Una suite que declara imposible lo que su
   propio módulo trata como normal no está midiendo el producto.

   El remedio para un verde vacío no es exigir la capacidad: es medir el OTRO
   camino con la misma dureza y DECIR cuál se corrió. Si hay ML-DSA, corren las
   secciones 2–14 y se firma de verdad. Si no, corre la 1b, que exige que no
   firmar sea honesto — y que no se oculte el agujero que queda abierto. */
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
ok(!!cap.hay && cap.algs.every(a => typeof cap.hay[a] === 'boolean'), 'disponible() contesta sí o no para los tres, sin lanzar', cap.hay && JSON.stringify(cap.hay));
ok(cap.algs && cap.algs.length === 3, 'y los tres niveles de FIPS 204 están en el allowlist', cap.algs && cap.algs.join(' '));

const HAY = !!(cap.hay && cap.hay[cap.alg] === true);
/* Se dice en voz alta y en las dos direcciones. Un «fallos: 0» de este archivo
   NO significa lo mismo en los dos casos, y quien lea el log tiene que poder
   saber cuál leyó sin ir a contar secciones. */
console.log(`\n  ── ML-DSA-65 en este navegador: ${HAY ? 'SÍ · se firma de verdad (secciones 2–14)' : 'NO · se mide el camino sin firma (sección 1b)'} ──`);

if (!HAY) {
  console.log('\n═══ 1b · SIN ML-DSA: que no firmar sea honesto, y que el agujero no se oculte ═══');

  const id1b = await p1.evaluate(async () => {
    try { const y = await window.CabinaPQC.identidad(); return y === null ? null : 'devolvió algo'; }
    catch (e) { return 'lanzó: ' + e.message; }
  });
  ok(id1b === null, 'identidad() devuelve null en vez de inventar una llave', String(id1b));

  const txtS = await exporta(p1);
  let rawS = null; try { rawS = JSON.parse(txtS); } catch (e) { }
  ok(!!rawS, 'el respaldo SALE IGUAL: un diario sin firmar se recupera, uno que no se descargó no');
  ok(!!(rawS && rawS.checksum), 'y conserva el checksum FNV, que es el sello que sí funciona aquí');
  ok(!!(rawS && rawS.counts), 'y los counts');
  ok(!!rawS && !('firma' in rawS), 'y NO trae un campo `firma` de adorno: ausente es más honesto que vacío');

  const notaS = await p1.evaluate(() => (document.getElementById('bkNote') || {}).textContent || '');
  ok(/SIN firmar/.test(notaS) && /ML-DSA/.test(notaS), 'y al exportar se DICE que no va firmado, y por qué', notaS.replace(/\s+/g, ' ').slice(0, 130));

  const vS = await vistaPrevia(txtS);
  ok(/anterior a la firma/.test(vS.resumen), 'al importarlo se lee «sin firma», no «roto»', (vS.resumen.match(/Firma:[^]*?viene\./) || [''])[0].slice(0, 120));
  ok(!/NO CUADRA/.test(vS.aviso), 'y no sube al aviso rojo: no llevar sello no es una acusación');

  /* Un respaldo firmado en OTRO navegador que sí tenía ML-DSA. Los bytes no
     importan —aquí no se puede verificar nada, que es justo lo que se mide—,
     pero llevan el tamaño real para que no cuele por `malformada`. */
  const conFirma = JSON.parse(txtS);
  conFirma.firma = { alg: 'ML-DSA-65', pub: Buffer.alloc(1952, 7).toString('base64'), sig: Buffer.alloc(3309, 9).toString('base64'), firmadoEn: new Date().toISOString() };
  const vN = await vistaPrevia(JSON.stringify(conFirma));
  ok(/NO se puede comprobar aquí/.test(vN.resumen) && /desconocida/.test(vN.resumen), 'un respaldo FIRMADO se lee «no se sabe»: ni válido ni roto', (vN.resumen.match(/Firma:[^]*?desconocida\./) || [''])[0].slice(0, 150));
  ok(!/NO CUADRA/.test(vN.aviso), 'y tampoco en rojo: este navegador no está en posición de acusar a nadie');
  ok(vN.confiar === false, 'y NO se ofrece CONFIAR: no se avala una firma que no se puede comprobar');

  /* La aserción incómoda. Sin ML-DSA, la falsificación de la §4 —cambiar un
     número y recalcular el FNV— SIGUE COLANDO, porque el único sello que queda
     es una huella sin llave. La suite lo mide en vez de dejarlo en prosa: si
     algún día esto se pone verde al revés, es que alguien añadió una defensa
     real aquí, y entonces esta aserción es la que hay que reescribir. */
  const forjadaS = JSON.parse(txtS);
  forjadaS.trades.t1.exit = 99999;
  forjadaS.checksum = checksumDe(forjadaS);
  const vF = await vistaPrevia(JSON.stringify(forjadaS));
  ok(!/NO CUADRA/.test(vF.aviso) && !/NO CUADRA/.test(vF.resumen), 'SIN firma el agujero de la §4 sigue abierto, y esta suite lo mide en vez de prometerlo', (vF.resumen.match(/Integridad:[^]*?\./) || [''])[0].slice(0, 110));

  const l1b = await panelLlaves(p1);
  ok(/ML-DSA/.test(l1b.propia) && !/Esta cabina firma/.test(l1b.propia), 'y el panel de llaves dice que este navegador no puede firmar, sin fingir una llave', l1b.propia.replace(/\s+/g, ' ').slice(0, 130));
  ok(l1b.botones === 0, 'y no lista ninguna llave confiable que no podría comprobar', String(l1b.botones));
  /* EL FORMULARIO DE AÑADIR LLAVE, EN UN NAVEGADOR QUE NO PUEDE COMPROBAR NADA.
     Lo añadí y lo dejé activo aquí: confiar en una llave en este navegador se
     guardaría y no compraría nada, porque sin ML-DSA ninguna firma se puede
     comprobar. Un botón que parece hacer algo y no lo hace es justo lo que el
     módulo dice que no se debe construir. */
  const a1b = await p1.evaluate(() => {
    const b = document.getElementById('pqcAnadir'), av = document.getElementById('pqcAnadirAviso');
    return { existe: !!b, desactivado: !!(b && b.disabled), aviso: (av && av.textContent) || '' };
  });
  ok(a1b.existe && a1b.desactivado, 'el botón de añadir una llave está DESACTIVADO: aquí no compraría nada', `existe=${a1b.existe} desactivado=${a1b.desactivado}`);
  ok(/no cambiaría nada/.test(a1b.aviso) && /no puede comprobar/.test(a1b.aviso), 'y se dice por qué, en vez de dejarlo gris sin explicación', a1b.aviso.replace(/\s+/g, ' ').slice(0, 150));

  await c1.close();
  await cierra();
}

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

console.log('\n═══ 11 · el panel de llaves dice la verdad, antes y después ═══');
/* Se mide en ESTE orden a propósito: una cabina recién abierta NO tiene llave,
   porque `identidad()` no se llama por abrir un panel —crear una llave sólo por
   mirar sería crear una identidad que nadie pidió—. Nace al firmar. */
const { ctx: c11, p: p11 } = await pagina();
await alPanel(p11);
async function panelLlaves(p) {
  /* El `toggle` se despacha SIEMPRE, no sólo al abrir. La primera version lo
     tenia dentro del `if (!d.open)`, asi que la segunda consulta —con el panel
     ya abierto— leia el pintado viejo y la prueba acusaba a la app de no
     enterarse de su propia llave. El fallo era del instrumento; el de la app
     que destapo —que «Ver el texto» firmaba sin repintar— sí era real. */
  await p.evaluate(() => {
    const d = document.getElementById('pqcPanel');
    if (!d) return;
    d.open = true;
    d.dispatchEvent(new Event('toggle'));
  });
  await p.waitForTimeout(1400);
  return p.evaluate(() => {
    const c = document.getElementById('pqcCopiar');
    return {
      propia: (document.getElementById('pqcPropia') || {}).textContent || '',
      lista: (document.getElementById('pqcLista') || {}).textContent || '',
      botones: Array.from(document.querySelectorAll('[data-pqc-olvidar]')).length,
      nota: (document.getElementById('pqcNote') || {}).textContent || '',
      copiarVisible: !!(c && !c.hidden),
      copiarPub: c ? (c.getAttribute('data-pqc-pub') || '') : '',
    };
  });
}
/* Esto exigía que al arrancar NO hubiera llave todavía, y se caía una vez de
   cada tantas. Pasé tres rondas buscando una carrera en el repintado; la
   carrera era otra y era de la app: la MIGRACIÓN automática toma un respaldo
   antes de tocar nada, ese respaldo va firmado como cualquier otro, y por
   tanto la llave puede nacer durante el arranque sin que nadie pulse
   Exportar. «Al arrancar no hay llave» no es una propiedad del producto:
   depende de si la migración llegó antes que la prueba.

   La promesa de verdad —la que está escrita en el módulo y en el doc— es que
   ABRIR EL PANEL no crea una llave. Eso es lo que se mide aquí, y se mide
   igual de duro haya llave o no: se cuenta antes, se abre, y se cuenta
   después. */
/* SE ESPERA A QUE EL ARRANQUE SE QUEDE QUIETO ANTES DE MEDIR. La migración es
   OTRO escritor: toma un respaldo al arrancar, ese respaldo va firmado y eso
   MINTA la llave. Medir mientras sigue en marcha da «0 → 1» o «1 → 1» según
   quién llegue primero, y las dos veces se acusa al panel de algo que no hizo
   —me pasó en los dos sentidos—. La promesa es del PANEL, así que se mide
   cuando el único que puede escribir es el panel: se lee el estado hasta que
   repite dos veces seguidas. No es tolerar el fallo: es apagar al otro
   escritor antes de preguntar. */
const hayLlave = p => p.evaluate(async () => !!(await window.CabinaPQC.miPublica().catch(() => null)));
async function arranqueQuieto(p) {
  let ant = await hayLlave(p);
  for (let i = 0; i < 20; i++) {
    await p.waitForTimeout(500);
    const hoy = await hayLlave(p);
    if (hoy === ant) return hoy;
    ant = hoy;
  }
  return ant;
}
const estable11 = await arranqueQuieto(p11);
ok(typeof estable11 === 'boolean', 'el arranque se queda quieto y se puede medir sin carrera', `llave al arrancar: ${estable11 ? 'ya hay' : 'todavía no'}`);
const propiasAntes = await p11.evaluate(async () => ((await window.CabinaPQC.confiables()) || []).filter(k => k && k.etiqueta === 'esta cabina').length);
const l11a = await panelLlaves(p11);
const propiasDespues = await p11.evaluate(async () => ((await window.CabinaPQC.confiables()) || []).filter(k => k && k.etiqueta === 'esta cabina').length);
ok(propiasDespues === propiasAntes, 'abrir el panel de llaves NO crea una llave: el mismo estado antes y después', `${propiasAntes} → ${propiasDespues}`);
ok(propiasAntes === 0 ? /[Tt]odavía no hay llave/.test(l11a.propia) : /Esta cabina firma/.test(l11a.propia), 'y el panel dice la verdad sobre si hay llave o no', l11a.propia.slice(0, 110));
const ajenasAntes = await p11.evaluate(async () => ((await window.CabinaPQC.confiables()) || []).filter(k => k && k.etiqueta !== 'esta cabina').length);
ok(l11a.botones === ajenasAntes, 'y hay un botón de olvidar por llave ajena de confianza, ni uno más', `${l11a.botones} botón(es) · ${ajenasAntes} ajena(s)`);
const txt11 = await exporta(p11);
await alPanel(p11);
const l11b = await panelLlaves(p11);
ok(/Esta cabina firma con ML-DSA-65/.test(l11b.propia), 'después de firmar: la llave existe y se nombra con su huella', l11b.propia.slice(0, 130));
ok(/no se puede exportar/.test(l11b.propia), 'y se dice que la privada no sale de aquí', l11b.propia.slice(-90));

console.log('\n═══ 12 · CONFIAR convierte una llave AJENA en conocida ═══');
/* La llave de `txt11` la creó la cabina c11. Esta es OTRA cabina, así que para
   ella es ajena — el caso de restaurar en un navegador nuevo. */
const { ctx: c12, p: p12 } = await pagina();
async function campos(p, json) {
  await alPanel(p);
  await p.click('#bkPaste'); await p.waitForTimeout(600);
  await p.fill('#edFields textarea', json); await p.waitForTimeout(250);
  await p.click('#edSave'); await p.waitForTimeout(2600);
  return p.evaluate(() => ({
    etiquetas: Array.from(document.querySelectorAll('#edFields label')).map(l => l.textContent.replace(/\s+/g, ' ').trim()),
    hayConfiar: !!document.getElementById('ef_confiar'),
    resumen: (() => { const t = document.querySelector('#ef_resumen'); return t ? t.value.replace(/\s+/g, ' ').trim() : ''; })(),
  }));
}
const f12 = await campos(p12, txt11);
ok(/de una llave que nunca has visto/.test(f12.resumen), 'para esta cabina la llave es ajena', (f12.resumen.match(/Firma:[^]*?escribió\./) || [''])[0].slice(0, 150));
ok(f12.hayConfiar, 'y se OFRECE confiar en ella', f12.etiquetas.filter(t => /CONFIAR/.test(t)).join(' | '));
ok(f12.etiquetas.some(t => /es tuya/.test(t)), 'con el juicio en manos de la persona: «si la llave … es tuya»', f12.etiquetas.find(t => /es tuya/.test(t)) || '');
ok(f12.etiquetas.some(t => /Opcional/.test(t)), 'y marcado OPCIONAL: dejarlo vacío importa sin confiar en nada');
/* Se confía Y se importa, que es el camino real. */
await p12.fill('#ef_confiar', 'CONFIAR');
await p12.fill('#ef_ok', 'IMPORTAR');
/* La espera de la recarga se ARMA ANTES del clic. `applyBundle` llama a
   `location.reload()` a los 1200 ms, y sin esto la siguiente consulta arrancaba
   mientras la pagina se iba: el editor desaparecia a mitad y la prueba moria por
   timeout en vez de por una asercion. */
const recarga12 = p12.waitForEvent('load', { timeout: 25000 }).catch(() => null);
await p12.click('#edSave');
await p12.waitForTimeout(800);
const dicho12 = await p12.evaluate(() => (document.getElementById('bkNote') || {}).textContent || '');
ok(/añadida a tus confiables/.test(dicho12), 'la cabina lo dice en el mensaje FINAL, no en un destello que tape «Importando…»', dicho12.slice(0, 150));
ok(/Importado:/.test(dicho12), 'junto a lo que se escribió, en el mismo renglón', dicho12.slice(0, 150));
/* Y tras la recarga que sigue a una importación, la confianza SIGUE: vive en
   IndexedDB, no en los datos importados. */
await recarga12;
await p12.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000 });
await quieto(p12, 60, 2500);
const f12b = await campos(p12, txt11);
ok(/Firma: válida, de llave de un respaldo importado/.test(f12b.resumen), 'y el MISMO respaldo ya se lee como de una llave conocida', (f12b.resumen.match(/Firma:[^]*?\./) || [''])[0].slice(0, 150));
ok(!f12b.hayConfiar, 'así que ya no se ofrece confiar otra vez');
ok(!/NO prueba quién lo escribió/.test(f12b.resumen), 'y se deja de advertir de una autoría sin probar');
await p12.keyboard.press('Escape'); await p12.waitForTimeout(400);

console.log('\n═══ 13 · CONFIAR NO se ofrece sobre una firma que no cuadra ═══');
/* LA ASERCIÓN DE SEGURIDAD DEL PANEL. Confiar en la llave de un fichero
   manipulado no arreglaría la firma y haría creer que sí. Si un día alguien
   «simplifica» la condición a «hay firma», esta prueba se pone roja. */
const forjada13 = JSON.parse(txt11);
forjada13.trades.t1.exit = 99999;
forjada13.checksum = checksumDe(forjada13);
const f13 = await campos(p12, JSON.stringify(forjada13));
ok(/FIRMA POST-CUÁNTICA NO CUADRA/.test(f13.resumen), 'la firma sale rota', (f13.resumen.match(/ATENCIÓN[^]*?avalado\./) || [''])[0].slice(0, 130));
ok(!f13.hayConfiar, 'y NO hay forma de confiar en su llave desde aquí', f13.etiquetas.join(' | ').slice(0, 120));
await p12.keyboard.press('Escape'); await p12.waitForTimeout(400);
const sinFirma13 = JSON.parse(txt11); delete sinFirma13.firma; sinFirma13.checksum = checksumDe(sinFirma13);
const f13b = await campos(p12, JSON.stringify(sinFirma13));
ok(!f13b.hayConfiar, 'ni sobre una copia sin firma, donde no hay llave que comprobar');
await p12.keyboard.press('Escape'); await p12.waitForTimeout(400);

console.log('\n═══ 14 · OLVIDAR una llave la devuelve a ajena ═══');
/* LEE SIN REPINTAR, y la distincion importa. `panelLlaves` fuerza un repintado,
   y un repintado SUSTITUYE los botones de la lista: entre las dos pulsaciones
   de `armed` se llevaba por delante el boton armado, asi que la segunda
   pulsacion armaba uno nuevo y la llave no se olvidaba nunca. La prueba estaba
   destruyendo el estado que iba a medir. */
const cuenta = p => p.evaluate(() => ({
  botones: Array.from(document.querySelectorAll('[data-pqc-olvidar]')).length,
  lista: (document.getElementById('pqcLista') || {}).textContent || '',
  nota: (document.getElementById('pqcNote') || {}).textContent || '',
}));
const l14a = await panelLlaves(p12);
ok(l14a.botones === 1, 'la llave en la que se confió aparece en el panel con su botón', String(l14a.botones));
ok(/llave de un respaldo importado/.test(l14a.lista), 'con la etiqueta con la que entró', l14a.lista.slice(0, 110));
/* Doble pulsación: es la convención de esta cabina para quitar algo, y un roce
   no debe quitar una confianza. La primera pulsación NO borra. */
await p12.click('[data-pqc-olvidar]'); await p12.waitForTimeout(300);
const l14b = await cuenta(p12);
ok(l14b.botones === 1, 'una sola pulsación no la quita', String(l14b.botones));
ok(/borrar/.test(await p12.evaluate(() => (document.querySelector('[data-pqc-olvidar]') || {}).textContent || '')), 'el botón pide confirmación antes de quitarla');
await p12.click('[data-pqc-olvidar]'); await p12.waitForTimeout(1600);
const l14c = await cuenta(p12);
ok(l14c.botones === 0, 'la segunda sí', String(l14c.botones));
ok(/Llave olvidada/.test(l14c.nota), 'y se dice qué significa', l14c.nota.slice(0, 120));
const f14 = await campos(p12, txt11);
ok(/de una llave que nunca has visto/.test(f14.resumen), 'el respaldo vuelve a leerse como ajeno', (f14.resumen.match(/Firma:[^]*?visto/) || [''])[0].slice(0, 130));
ok(f14.hayConfiar, 'y se puede volver a confiar: olvidar no es irreversible');
await c11.close(); await c12.close();

console.log('\n═══ 16 · AÑADIR UNA LLAVE A MANO, y lo que se niega a guardar ═══');
/* POR QUÉ EXISTE ESTA SECCIÓN. El camino de §12 —confiar desde la vista previa—
   necesita el respaldo delante. Faltaba el otro: que la llave de otra cabina se
   pueda añadir ANTES de tener nada suyo. Y al construirlo apareció algo peor que
   el hueco: `confia()` no validaba NADA. Hacía String(pub) y al IndexedDB, así
   que pegar cualquier texto metía basura en la lista de confianza. Una lista de
   confianza con basura dentro deja de poder leerse como «las que elegí», y eso
   es lo único que convierte una firma válida en «es mía».

   Las que tienen que poder fallar:
     · basura pegada NO se guarda, y se dice POR QUÉ —no «no se pudo».
     · la llave propia sigue pasando la validación nueva: si midiera distinto de
       lo que dice FIPS 204, el endurecimiento rompería la firma entera.
     · tras pegar la pública de otra cabina, su respaldo se lee como PROPIA sin
       haber tocado la vista previa. Si esto falla, el formulario no sirve. */
const { ctx: c16, p: p16 } = await pagina();
const pubAjena = (() => { try { return JSON.parse(txt11).firma.pub; } catch (e) { return ''; } })();
ok(typeof pubAjena === 'string' && pubAjena.length > 100, 'se tiene la pública de la otra cabina para pegarla', pubAjena ? Buffer.from(pubAjena, 'base64').length + ' B' : 'no hay');

/* La validación, medida en el módulo antes de medirla en la pantalla. */
const val = await p16.evaluate(async pub => {
  const P = window.CabinaPQC, b = n => btoa(String.fromCharCode(...new Uint8Array(n)));
  return {
    expuesta: typeof P.algDePub === 'function',
    tabla: P.PUB_BYTES ? Object.assign({}, P.PUB_BYTES) : null,
    basura: P.algDePub('hola'),
    noB64: P.algDePub('@@@@@@'),
    vacia: P.algDePub(''),
    nulo: P.algDePub(null),
    corta: P.algDePub(b(new Uint8Array(1951))),
    l44: P.algDePub(b(new Uint8Array(1312))),
    l65: P.algDePub(b(new Uint8Array(1952))),
    l87: P.algDePub(b(new Uint8Array(2592))),
    ajena: P.algDePub(pub),
    confiaBasura: await P.confia('hola', 'basura', 'ML-DSA-65'),
    traBasura: ((await P.confiables()) || []).some(k => k && k.pub === 'hola'),
  };
}, pubAjena);
ok(val.expuesta, 'algDePub() está expuesta por el módulo');
ok(JSON.stringify(val.tabla) === JSON.stringify({ 'ML-DSA-44': 1312, 'ML-DSA-65': 1952, 'ML-DSA-87': 2592 }), 'los tamaños de FIPS 204 están escritos, no adivinados', JSON.stringify(val.tabla));
ok(val.basura === null && val.noB64 === null && val.vacia === null && val.nulo === null && val.corta === null,
   'basura, no-base64, vacío, null y un byte de menos NO son una llave', `${val.basura} / ${val.noB64} / ${val.vacia} / ${val.nulo} / ${val.corta}`);
ok(val.l44 === 'ML-DSA-44' && val.l65 === 'ML-DSA-65' && val.l87 === 'ML-DSA-87', 'y el nivel se deduce de la LONGITUD, sin pedirlo', `${val.l44} / ${val.l65} / ${val.l87}`);
ok(val.ajena === 'ML-DSA-65', 'la pública de la otra cabina se reconoce como ML-DSA-65', String(val.ajena));
/* EL ENDURECIMIENTO. Antes esto devolvía true y dejaba 'hola' en confiables. */
ok(val.confiaBasura === false, 'confia() RECHAZA lo que no es una llave, en vez de guardarlo', String(val.confiaBasura));
ok(val.traBasura === false, 'y no queda nada de ella en la lista', String(val.traBasura));

/* Y ahora la pantalla. */
const anadir = async (pub, nom) => {
  /* `alPanel` PRIMERO. La primera version solo abria los dos <details> y
     Playwright se quedo 30 s esperando un textarea que existía en el DOM y no
     era visible: el panel de Ajustes/Datos no estaba delante. Abrir un details
     dentro de una pestaña oculta no lo enseña. */
  await alPanel(p16);
  await p16.evaluate(() => {
    for (const id of ['pqcPanel', 'pqcAnadirPanel']) {
      const d = document.getElementById(id);
      if (d) { d.open = true; d.dispatchEvent(new Event('toggle')); }
    }
  });
  await p16.waitForTimeout(500);
  await p16.fill('#pqcPub', pub);
  await p16.fill('#pqcEtiqueta', nom);
  await p16.click('#pqcAnadir');
  await p16.waitForTimeout(900);
  return p16.evaluate(() => ({
    nota: (document.getElementById('pqcNote') || {}).textContent || '',
    botones: Array.from(document.querySelectorAll('[data-pqc-olvidar]')).length,
    campo: (document.getElementById('pqcPub') || {}).value || '',
  }));
};
const r16a = await anadir('esto no es una llave', 'intento');
ok(r16a.botones === 0, 'pegar basura no añade ninguna llave', `${r16a.botones} botón(es)`);
ok(/no es una llave pública ML-DSA/.test(r16a.nota) && /1952/.test(r16a.nota), 'y la cabina dice QUÉ esperaba, con el tamaño, no «no se pudo»', r16a.nota.slice(0, 150));
ok(/No se guardó nada/.test(r16a.nota), 'y dice explícitamente que no guardó nada', r16a.nota.slice(0, 150));

const r16b = await anadir(pubAjena, 'esta cabina');
ok(r16b.botones === 0, 'la etiqueta reservada de la llave propia no se puede usar para una ajena', `${r16b.botones}`);
ok(/reservado/.test(r16b.nota), 'y se dice que está reservada, no un error genérico', r16b.nota.slice(0, 120));

const r16c = await anadir(pubAjena, 'portátil de casa');
ok(r16c.botones === 1, 'la pública de verdad SÍ entra, y aparece en la lista con su botón', `${r16c.botones}`);
ok(/Confiada/.test(r16c.nota) && /ML-DSA-65/.test(r16c.nota), 'con el nivel que se dedujo de la llave', r16c.nota.slice(0, 160));
ok(/huella|fingerprint|[0-9a-f]{8}/.test(r16c.nota), 'y la huella, para poder compararla con la otra cabina', (r16c.nota.match(/[0-9a-f]{8}/) || ['sin huella'])[0]);
ok(r16c.campo === '', 'el campo se vacía, para que no se vuelva a pulsar sobre lo mismo');

const r16d = await anadir(pubAjena, 'otro nombre');
ok(r16d.botones === 1, 'pegarla dos veces no la duplica', `${r16d.botones}`);
ok(/Ya está en la lista/.test(r16d.nota) && /portátil de casa/.test(r16d.nota), 'y se dice con qué nombre ya estaba', r16d.nota.slice(0, 130));

/* LA ASERCIÓN QUE DECIDE SI EL FORMULARIO SIRVE: el respaldo de la otra cabina,
   SIN pasar por la vista previa para confiar, ya se lee como propio. */
await p16.keyboard.press('Escape'); await p16.waitForTimeout(300);
const f16 = await campos(p16, txt11);
ok(/Firma: válida, de portátil de casa/.test(f16.resumen), 'y su respaldo se lee ya como de una llave CONOCIDA, sin haber usado la vista previa', (f16.resumen.match(/Firma:[^]*?\./) || [''])[0].slice(0, 150));
ok(!f16.hayConfiar, 'así que no se ofrece confiar en algo en lo que ya se confía');
await p16.keyboard.press('Escape'); await p16.waitForTimeout(300);

/* Y la pública PROPIA se puede dar. Sin esto el formulario de arriba no tiene
   de dónde salir: alguien tiene que poder leer su llave para que otro la pegue. */
const l16 = await panelLlaves(p16);
ok(l16.copiarVisible, 'habiendo llave propia, se ofrece copiar la pública');
ok(l16.copiarPub && l16.copiarPub !== pubAjena, 'y lo que ofrece es la llave de ESTA cabina, no la ajena que se acaba de pegar', l16.copiarPub ? l16.copiarPub.slice(0, 12) + '…' : 'vacía');
ok(Buffer.from(l16.copiarPub || '', 'base64').length === 1952, 'con el tamaño de una pública ML-DSA-65', Buffer.from(l16.copiarPub || '', 'base64').length + ' B');
await c16.close();

console.log('\n═══ 17 · LO QUE EL CHEQUEO DE SEGURIDAD ENCONTRÓ, medido ═══');
/* Las cuatro cosas de esta sección salieron de revisar el módulo entero DESPUÉS
   de construir la §16, no de escribirlo. Ninguna la destapó una prueba: estaban
   las tres primeras desde el primer commit de pqc.js, y la cuarta la creé yo al
   arreglar la segunda. Van medidas, no prometidas en un comentario. */
const { ctx: c17, p: p17 } = await pagina();
const pub17 = (() => { try { return JSON.parse(txt11).firma.pub; } catch (e) { return ''; } })();

/* 1 · UNA PÚBLICA CON ESPACIOS. `atob` los ignora, así que una llave copiada de
   un correo —troceada en líneas— VERIFICA bien; pero la lista de confiables se
   compara con `===` sobre la cadena, así que no coincidía con su copia guardada.
   Una firma que se lee bien y cuya llave no se puede confiar. */
const esp = await p17.evaluate(async pub => {
  const P = window.CabinaPQC;
  const troceada = pub.replace(/(.{64})/g, '$1\n');
  const alg = P.algDePub(troceada);
  const puesta = await P.confia(troceada, 'llave troceada', 'ML-DSA-65');
  const lista = (await P.confiables()) || [];
  const guardada = lista.find(k => k && k.etiqueta === 'llave troceada');
  return {
    alg, puesta,
    guardadaSinEspacios: !!(guardada && !/\s/.test(guardada.pub)),
    mismaQueLaLimpia: !!(guardada && guardada.pub === pub),
    /* Y se encuentra buscando con la forma CON espacios: la normalización es
       del módulo, no del sitio que llama. */
    olvidaConEspacios: await P.olvida(troceada),
    quedaDespues: ((await P.confiables()) || []).some(k => k && k.etiqueta === 'llave troceada'),
  };
}, pub17);
ok(esp.alg === 'ML-DSA-65', 'una pública troceada en líneas SE reconoce: atob ignora los espacios y el módulo también', String(esp.alg));
ok(esp.puesta === true, 'y se puede confiar en ella —antes `confia` la rechazaba aunque `verifica` la aceptara', String(esp.puesta));
ok(esp.guardadaSinEspacios, 'se guarda normalizada, no como llegó');
ok(esp.mismaQueLaLimpia, 'y es la MISMA cadena que la llave limpia: una pública, una forma');
ok(esp.olvidaConEspacios && !esp.quedaDespues, 'y olvidarla pasándola con espacios también funciona', `olvidó=${esp.olvidaConEspacios} queda=${esp.quedaDespues}`);

/* 2 · LA LISTA LLENA NO DESALOJA. Hacía unshift + slice(0, 32) y devolvía true:
   al llegar la 33ª, la llave que llevaba más tiempo —la más establecida— caía
   sola y sus respaldos pasaban de `propia` a `ajena` sin que nadie lo pidiera. */
const llena = await p17.evaluate(async () => {
  const P = window.CabinaPQC;
  const b = n => btoa(String.fromCharCode(...new Uint8Array(n).map((_, i) => (i * 31 + n) % 251)));
  /* Se llena con llaves de 1952 B distintas entre sí, generadas a partir de un
     índice para que no colisionen. */
  const fab = i => { const u = new Uint8Array(1952); for (let k = 0; k < 1952; k++) u[k] = (k * 7 + i * 13) % 251; return btoa(String.fromCharCode(...u)); };
  for (const k of ((await P.confiables()) || [])) await P.olvida(k.pub);
  const primera = fab(1);
  await P.confia(primera, 'la primera de todas', 'ML-DSA-65');
  let puestas = 1;
  for (let i = 2; i <= P.MAX_CONFIABLES; i++) if (await P.confia(fab(i), 'relleno ' + i, 'ML-DSA-65')) puestas++;
  const antes = ((await P.confiables()) || []).length;
  const unaMas = await P.confia(fab(999), 'la que sobra', 'ML-DSA-65');
  const despues = (await P.confiables()) || [];
  return {
    antes, puestas, unaMas, largo: despues.length,
    primeraSigue: despues.some(k => k && k.pub === primera),
    sobraEntro: despues.some(k => k && k.etiqueta === 'la que sobra'),
    /* Y re-confiar en una que YA está sigue funcionando con la lista llena:
       actualizar no es añadir, y negarlo sería negar renombrar una llave. */
    reConfia: await P.confia(primera, 'renombrada', 'ML-DSA-65'),
  };
});
ok(llena.antes === 32 && llena.puestas === 32, 'la lista se llena hasta MAX_CONFIABLES', `${llena.puestas} puestas · ${llena.antes} en lista`);
ok(llena.unaMas === false, 'la 33ª se NIEGA en vez de entrar', String(llena.unaMas));
ok(llena.primeraSigue, 'y la primera de todas SIGUE confiada: no se desaloja a nadie en silencio');
ok(!llena.sobraEntro && llena.largo === 32, 'y la que sobra no entró por ningún lado', `${llena.largo} en lista`);
ok(llena.reConfia === true, 'pero re-confiar en una que ya está sigue valiendo: renombrar no es añadir', String(llena.reConfia));

/* 3 · TU LLAVE ES TUYA AUNQUE NO ESTÉ EN LA LISTA. Dependía de encontrarla en
   confiables —y con la lista llena de ajenas, desde el arreglo de arriba, la
   propia se quedaría fuera y tus propios respaldos se leerían como ajenos. */
const propio = await p17.evaluate(async () => {
  const P = window.CabinaPQC;
  const yo = await P.identidad();
  if (!yo) return { sinLlave: true };
  /* Se la quita de confiables A PROPÓSITO y se vuelve a verificar. */
  await P.olvida(yo.pub);
  const fuera = ((await P.confiables()) || []).some(k => k && k.pub === yo.pub);
  const msg = JSON.stringify({ a: 1 });
  const fir = await P.firma(msg);
  const v = await P.verifica(msg, fir);
  const mp = await P.miPublica();
  return {
    fuera, estado: v.estado, estaCabina: v.estaCabina, etiqueta: v.etiqueta,
    miPubIgual: !!(mp && mp.pub === yo.pub),
    miPubCampos: mp ? Object.keys(mp).sort().join(',') : '',
    miPubTraePriv: !!(mp && ('priv' in mp)),
  };
});
ok(propio.fuera === false, 'se saca la llave propia de la lista de confiables, a propósito', `en lista=${propio.fuera}`);
ok(propio.estado === 'propia', 'y su firma SIGUE leyendose como propia: la lista dice en quién confías, no quién eres', String(propio.estado));
ok(propio.estaCabina === true, 'y se reconoce como ESTE navegador', String(propio.estaCabina));
ok(propio.etiqueta === 'esta cabina', 'con una etiqueta que no vino de la lista, porque no estaba', String(propio.etiqueta));

/* 4 · miPublica() LEE Y NO ESCRIBE, y no filtra la privada. Existe porque el
   panel no puede llamar a `identidad()` —minta una llave— y por eso venía
   identificando la llave propia por la CADENA «esta cabina». */
ok(propio.miPubIgual, 'miPublica() devuelve la misma pública que identidad()');
ok(propio.miPubCampos === 'alg,creada,pub', 'y devuelve exactamente alg, creada y pub —nada más', propio.miPubCampos);
ok(propio.miPubTraePriv === false, 'y NO trae la privada: la superficie nueva no abre una vía para sacarla', String(propio.miPubTraePriv));

/* 5 · Y EL PANEL YA NO SE CREE UNA ETIQUETA. Se renombra en la lista la llave
   propia a otra cosa; si el panel la identificara por el nombre, la contaría
   como ajena, le pondría un botón de olvidar y diría que no hay llave. */
await p17.evaluate(async () => {
  const P = window.CabinaPQC;
  /* SE VACÍA LA LISTA PRIMERO. La parte 2 la dejó con 32 llaves sintéticas
     dentro, así que esta medida contaba 32 botones y acusaba al panel de ponerle
     uno a la llave propia. El fallo era del instrumento —y además, con la lista
     llena, `confia` se niega, así que ni el renombrado llegaba a ocurrir—. */
  for (const k of ((await P.confiables()) || [])) await P.olvida(k.pub);
  const yo = await P.identidad();
  if (yo) await P.confia(yo.pub, 'nombre cambiado a mano', 'ML-DSA-65');
});
const l17 = await panelLlaves(p17);
ok(/Esta cabina firma/.test(l17.propia), 'el panel sigue sabiendo cuál es su llave con la etiqueta cambiada', l17.propia.slice(0, 110));
ok(l17.botones === 0, 'y NO le pone botón de olvidar a su propia llave por llamarse distinto', `${l17.botones} botón(es)`);
await c17.close();

await cierra();
