/* IDIOMA · EL INGLÉS ES UNA CAPA, Y UNA CAPA NO PUEDE TOCAR LOS DATOS
   ─────────────────────────────────────────────────────────────────────────────
   Cabina está escrita en español y el inglés se aplica encima, sobre el DOM ya
   pintado. Ese diseño tiene exactamente dos modos de fallar, y este archivo
   existe para los dos:

   1 · QUE TRADUZCA UN DATO DEL USUARIO. Es el grave y el irreversible de cara a
       quien lo lee: si la capa decidiera por selector —«todos los h2», «todos
       los label»— bastaría que alguien llamara «Pre-sesión» a un setup para que
       la app le reescribiera lo que escribió. La guarda es que un nodo sólo se
       toca si su texto está LITERALMENTE en el diccionario, y §3 la prueba
       metiendo datos del usuario que son, a propósito, idénticos a claves del
       diccionario.

   2 · QUE LA PREFERENCIA SE INVENTE. Protocolo 17: que no haya clave guardada
       significa «no lo ha elegido», no «español». Si el arranque escribiera
       "es", todo navegador que abriera Cabina una vez quedaría afirmando una
       preferencia que nadie expresó. §1 lo afirma en los dos sentidos: que
       arrancar NO escribe, y que pulsar SÍ escribe.

   POR QUÉ §2 COMPRUEBA EL CONTADOR DE LA PESTAÑA. El botón de Futuros es
   `Futuros<span class="n">` con el número de operaciones dentro. Una traducción
   escrita con textContent se lo lleva por delante, y el fallo no se ve en la
   palabra —que queda bien— sino en el contador, que desaparece. Es el modo de
   fallar más fácil de no mirar.

   POR QUÉ §4 VUELVE A ESPAÑOL Y COMPARA CON EL ORIGINAL. Volver no se hace
   traduciendo al revés —eso acumula error y depende de que el diccionario sea
   biyectivo— sino restaurando el español que se guardó la primera vez. La
   prueba es la igualdad exacta con lo que había antes de tocar nada. */
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { SEMILLA, arrancada, quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const CLAVE = 'cabina:idioma:v1';

/* SERVIA EL HTML PARA CUALQUIER RUTA. Con la aplicación dentro del documento
   daba igual; desde que la página pide `./app.js`, el navegador recibía HTML
   donde esperaba un script, lo rechazaba por MIME y la página no arrancaba.
   `sirvePublicado` sirve lo que sube Pages —leído del propio workflow— y 404
   para lo demás, que es lo que hace útil a estas pruebas. */
const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const url = `http://127.0.0.1:${srv.address().port}/`;

const nav = await chromium.launch();
const abrir = async () => {
  const ctx = await nav.newContext({ viewport: { width: 1500, height: 950 } });
  const p = await ctx.newPage();
  await p.goto(url);
  await p.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
  await p.reload();
  await arrancada(p);
  return { ctx, p };
};
/* Los dos botones globales viven en Ajustes desde que se organizó la
   configuración; antes estaban en la barra superior. Se recorre el camino
   real —entrar, pulsar, volver a donde estábamos— en vez de pulsar por
   `evaluate`, que funcionaría sobre el botón oculto y dejaría pasar un botón
   inalcanzable. */
const enAjustes = async (p, sel) => {
  const vuelta = await p.evaluate(() => (document.querySelector('.tab.active') || {}).dataset?.tab || 'cabina');
  await p.click('#tabnav .tabbtn[data-tab="ajustes"]');
  await p.click('#settingsTabPrefs');
  if (sel === '#idiomaBtn') {
    const lang = await p.inputValue(sel); await p.selectOption(sel, lang === 'en' ? 'es' : 'en');
  } else {
    await p.click(sel); await p.click('#settingsDemoEnter');
  }
  if (vuelta && vuelta !== 'ajustes') await p.click(`#tabnav .tabbtn[data-tab="${vuelta}"]`);
};
const pulsa = async (p) => { await enAjustes(p, '#idiomaBtn'); await quieto(p, 80, 2500); };
const textoPestana = (p, tab) => p.evaluate(t => {
  const b = document.querySelector(`#tabnav .tabbtn[data-tab="${t}"]`);
  if (!b) return null;
  const n = [...b.childNodes].find(x => x.nodeType === 3 && x.data.trim());
  return { palabra: n ? n.data.trim() : null, contador: !!b.querySelector('span.n'), lang: document.documentElement.lang };
}, tab);

console.log('\n═══ 1 · la preferencia no se inventa: la ausencia sobrevive (protocolo 17) ═══');
{
  const { ctx, p } = await abrir();
  const trasArrancar = await p.evaluate(k => localStorage.getItem(k), CLAVE);
  ok(trasArrancar === null, 'arrancar NO escribe la clave del idioma', `getItem = ${JSON.stringify(trasArrancar)}`);
  const t0 = await textoPestana(p, 'futuros');
  ok(t0.palabra === 'Operaciones' && t0.lang === 'es', 'sin elección, se lee en español', `${t0.palabra} · lang=${t0.lang}`);

  await pulsa(p);
  const trasPulsar = await p.evaluate(k => localStorage.getItem(k), CLAVE);
  ok(trasPulsar === 'en', 'pulsar SÍ escribe la elección', `getItem = ${JSON.stringify(trasPulsar)}`);

  /* La elección tiene que sobrevivir a una recarga, porque si no, no es una
     preferencia: es un botón que se olvida. */
  await p.reload(); await arrancada(p); await quieto(p, 80, 2500);
  const t1 = await textoPestana(p, 'futuros');
  ok(t1.palabra === 'Trades' && t1.lang === 'en', 'la elección sobrevive a recargar', `${t1.palabra} · lang=${t1.lang}`);
  await ctx.close();
}

console.log('\n═══ 2 · traducir no se lleva por delante lo que había dentro del nodo ═══');
{
  const { ctx, p } = await abrir();
  const antes = await textoPestana(p, 'futuros');
  await pulsa(p);
  const despues = await textoPestana(p, 'futuros');
  ok(despues.palabra === 'Trades', 'la pestaña se traduce', despues.palabra);
  ok(antes.contador && despues.contador, 'el contador de operaciones sigue dentro del botón',
    `antes=${antes.contador} después=${despues.contador}`);

  /* Las diez pestañas, porque el modo de fallar no es «una se traduce mal»:
     es «una se queda en español y parece que falta una traducción».
     LA LISTA DE PALABRAS HAY QUE AMPLIARLA AL AÑADIR UNA PESTAÑA. El filtro caza
     las tildes y, sin ellas, sólo los nombres que están escritos aquí: «Cuentas»
     no lleva ninguna, así que sin nombrarla esta prueba se quedaba verde con la
     pestaña entera sin traducir. Se vio al añadirla. «Historial» es el mismo
     caso y además una palabra que un inglés casi entiende, lo que la hace aún
     más fácil de dar por traducida. */
  const pend = await p.evaluate(() => [...document.querySelectorAll('#tabnav .tabbtn')]
    .map(b => { const n = [...b.childNodes].find(x => x.nodeType === 3 && x.data.trim()); return n ? n.data.trim() : ''; })
    .filter(t => /[áéíóúñÁÉÍÓÚÑ]/.test(t) || t === 'Operaciones' || t === 'Inversiones' || t === 'Calculadora' || t === 'Cuentas' || t === 'Historial' || t === 'Ajustes' || t === 'Calendario'));
  ok(pend.length === 0, 'ninguna de las once pestañas se queda en español', pend.join(' | ') || 'ninguna');

  /* Y EL PANEL DE LLAVES, PORQUE ESTA PRUEBA VIGILABA LA BARRA Y NADA MÁS.
     El panel de la firma post-cuántica se añadió a Ajustes → Datos sin meter
     una sola de sus cadenas en la tabla de inglés, así que con la app en
     inglés el panel entero salía en español. Nada se puso rojo: lo único que
     esta suite miró durante toda su vida fueron las pestañas. Se vigila el
     panel entero —summary, labels y botones— en vez de cadena por cadena, para
     que añadir un control nuevo sin traducir vuelva a ponerlo rojo.
     ALCANCE, dicho sin adornos: esto cubre ESTE panel. El resto de los paneles
     de Ajustes sigue sin vigilancia de idioma, y los `placeholder` de toda la
     app no se traducen porque `traduce()` escribe en nodos de texto. */
  /* La app YA está en inglés aquí: `pulsa(p)`, arriba en este mismo bloque, es
     lo que la cambió. La primera versión volvía a cambiarla con un
     selectOption sobre #idiomaBtn —que puede no estar visible— y además la
     habría devuelto al español. */
  const llaves = await p.evaluate(() => {
    const panel = document.getElementById('pqcPanel');
    if (!panel) return { falta: true };
    for (const d of [panel, document.getElementById('pqcAnadirPanel')]) if (d) d.open = true;
    const txt = [...panel.querySelectorAll('summary, label, button')]
      .map(e => { const n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.trim()); return n ? n.data.trim() : ''; })
      .filter(Boolean);
    return { falta: false, txt };
  });
  ok(!llaves.falta, 'el panel de llaves existe para poder medirlo');
  /* Se caza por las cadenas EXACTAS que trae el HTML estático. Un filtro por
     tildes dejaría pasar «Confiar en esta llave», que no lleva ninguna. */
  const ESP = ['Firma de los respaldos', 'Añadir una llave a mano', 'Copiar mi llave pública',
    'Nombre para recordarla', 'Llave pública (base64)', 'Confiar en esta llave'];
  const quedan = (llaves.txt || []).filter(t => ESP.includes(t));
  ok(quedan.length === 0, 'con la app en inglés, ningún control del panel de llaves se queda en español',
    quedan.length ? quedan.join(' | ') : `${(llaves.txt || []).length} controles, todos traducidos`);
  await ctx.close();
}

console.log('\n═══ 3 · un dato del usuario NO se traduce, ni aunque sea idéntico a una clave ═══');
{
  const { ctx, p } = await abrir();
  /* Se escriben datos cuyo texto COINCIDE con claves del diccionario. Si la capa
     tradujera por selector en vez de por coincidencia dentro de su allow-list,
     esto saldría en inglés y el usuario vería su propio texto reescrito. */
  await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('cabina-mnq:v1'));
    d.levels = d.levels || {};
    d.dayNote = 'Pre-sesión';
    localStorage.setItem('cabina-mnq:v1', JSON.stringify(d));
  });
  await p.reload(); await arrancada(p);
  await pulsa(p);
  const nota = await p.evaluate(() => {
    const d = JSON.parse(localStorage.getItem('cabina-mnq:v1'));
    return d.dayNote;
  });
  ok(nota === 'Pre-sesión', 'el dato guardado sigue en las palabras del usuario', JSON.stringify(nota));

  /* LA CAPA DE IDIOMA NO DEJA HUELLA EN EL DOM, Y ESTO VIGILA EL ARREGLO.
     La primera versión guardaba el español original en `el.dataset.i18nEs`:
     ~267 escrituras en el árbol cada vez que aparecía cromo nuevo. Como
     `traduce()` corre al final de showTab() —después de que la pestaña se marque
     activa, justo donde `sistema.mjs` muestrea estilo computado— esas
     escrituras forzaban recálculo y reiniciaban transiciones, y la CI leyó
     rgb(12,18,24) en los campos numéricos: un color que NO ESTÁ en la hoja de
     estilo, o sea un punto a medio interpolar entre #0c1219 y #0c1118. Aquí
     pasaba y en CI fallaba, que es más rápida y cae dentro de la transición.
     Ahora el original vive en un WeakMap y el idioma por defecto —español, que
     es la ausencia de preferencia— no escribe NADA. Una función que nadie
     encendió no debe dejar huella en el árbol. */
  const huella = await p.evaluate(() => document.querySelectorAll('[data-i18n-es]').length);
  ok(huella === 0, 'en español la capa de idioma no deja atributos en el DOM', `${huella} atributos`);

  /* LA ASERCIÓN QUE FALTABA, Y EL FALLO QUE DEJÓ PASAR.
     Lo de arriba comprueba el dato GUARDADO; el daño real es un dato
     RENDERIZADO sobrescrito en pantalla. Un <h2> del día tenía el texto
     estático «Día» —una clave del diccionario—, quedó marcado, y después un
     render le puso la fecha dentro: el elemento sobrevive, sólo cambia su nodo
     de texto, así que la marca seguía puesta y la pasada siguiente escribía
     «Día» encima de «jue 17/09/26».
     Se mide recorriendo todo nodo marcado y exigiendo que su texto sea el
     español guardado o su traducción. Cualquier otra cosa significa que un dato
     ocupa un nodo que la capa de idioma cree suyo. */
  /* LA ASERCIÓN QUE FALTABA, Y EL FALLO QUE DEJÓ PASAR.
     Lo de arriba comprueba el dato GUARDADO. El daño real es otro: un dato
     RENDERIZADO sobrescrito en pantalla. Un <h2> del día tenía el texto
     estático «Día» —una clave del diccionario—, quedó marcado, y después un
     render le puso la fecha dentro: el ELEMENTO sobrevive y sólo cambia su nodo
     de texto, así que la marca seguía puesta y la pasada siguiente escribía
     «Día» encima de «jue 17/09/26».

     POR QUÉ SE MIDE LA FECHA Y NO «el texto coincide con el diccionario». En
     modo español el fallo es INVISIBLE a esa comprobación: el dato ya fue
     destruido y sustituido por el cromo, así que el nodo coincide con su
     español guardado y la aserción pasaría tan contenta. Lo que hay que medir
     es que el DATO siga ahí. Se busca una fecha —un dato que ningún
     diccionario contiene— y se exige que sobreviva al viaje de ida y vuelta. */
  const FECHA = /\d{1,2}\/\d{1,2}\/\d{2}/;
  const conFecha = () => p.evaluate(() => [...document.querySelectorAll('h1, h2, h3')]
    .map(e => { const n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.trim()); return n ? n.data.trim() : ''; })
    .filter(t => /\d{1,2}\/\d{1,2}\/\d{2}/.test(t)));
  const fechasAntes = await conFecha();
  ok(fechasAntes.length > 0, 'hay al menos una fecha renderizada que vigilar', fechasAntes.join(' | ') || 'NINGUNA');
  await pulsa(p);                 /* a inglés */
  await pulsa(p);                 /* y de vuelta */
  const fechasDespues = await conFecha();
  ok(JSON.stringify(fechasDespues) === JSON.stringify(fechasAntes),
    'las fechas renderizadas sobreviven al viaje de ida y vuelta',
    `antes=[${fechasAntes.join(' | ')}] despues=[${fechasDespues.join(' | ')}]`);
  await ctx.close();
}

console.log('\n═══ 4 · volver a español restaura el original, no lo retraduce ═══');
{
  const { ctx, p } = await abrir();
  const leeCromo = () => p.evaluate(() => [...document.querySelectorAll('#tabnav .tabbtn, h1, h2')]
    .map(e => { const n = [...e.childNodes].find(x => x.nodeType === 3 && x.data.trim()); return n ? n.data.trim() : ''; }));
  const original = await leeCromo();
  await pulsa(p);
  const ingles = await leeCromo();
  ok(JSON.stringify(original) !== JSON.stringify(ingles), 'el inglés cambia el cromo de verdad',
    `${original.filter((v, i) => v !== ingles[i]).length} nodos distintos`);
  await pulsa(p);
  const vuelta = await leeCromo();
  ok(JSON.stringify(vuelta) === JSON.stringify(original), 'volver a español es EXACTO al original',
    JSON.stringify(vuelta) === JSON.stringify(original) ? 'idéntico' : 'difiere');
  const lang = await p.evaluate(() => document.documentElement.lang);
  ok(lang === 'es', 'el atributo lang del documento acompaña al idioma', `lang=${lang}`);
  await ctx.close();
}

/* ═══ 5 · EL HOMONIMO, QUE ES EL DEFECTO QUE NADA VIGILABA ═══════════════════
   Lo que fallaba: `I18N_EN` llevaba `"Fuente": "Font"` Y `"Fuente": "Source"`
   en el mismo literal de objeto. Ahi gana la ultima, asi que la etiqueta de
   tipografia de Apariencia salia en ingles como «Source». Siete claves mas
   estaban repetidas con el MISMO valor —inertes, pero eran la prueba de que
   nadie contaba las claves—. Ninguna prueba se puso roja: esta suite miraba
   pestañas, datos del usuario y la vuelta al español, y el contenido de la
   tabla no lo miraba nadie.
   Se vigila en dos capas a proposito:
   §5 lee el literal de app.js y cuenta las claves. Caza la CLASE —cualquier
      clave repetida, no solo «Fuente»— y lo hace sin navegador, asi que es
      barato y no puede quedarse verde por un fallo de arranque.
   §6 abre la app en ingles y lee los dos nodos. Caza que el arreglo de verdad
      llegue a la pantalla, que es lo unico que ve quien lo usa. */
console.log('\n═══ 5 · el diccionario de inglés no tiene claves repetidas ═══');
{
  const src = readFileSync(join(raiz, 'app.js'), 'utf8').split('\n');
  const ini = src.findIndex(l => /const I18N_EN\s*=\s*\{/.test(l));
  ok(ini >= 0, 'se encuentra el literal I18N_EN en app.js', ini >= 0 ? `línea ${ini + 1}` : 'NO');
  let d = 0, fin = -1;
  for (let i = ini; i < src.length; i++) {
    for (const c of src[i]) { if (c === '{') d++; else if (c === '}') d--; }
    if (d === 0) { fin = i; break; }
  }
  const cuerpo = src.slice(ini, fin + 1).join('\n');
  /* El literal, sin los comentarios de bloque y sin la coma final: asi es JSON
     valido y lo parsea el motor, no un regex mio. Que PARSEE es parte de lo que
     se afirma: si deja de ser JSON plano —una clave calculada, un valor que no
     sea cadena— esta prueba se pone roja y hay que venir a leerla. */
  const lit = cuerpo.slice(cuerpo.indexOf('{'), cuerpo.lastIndexOf('}') + 1)
    .replace(/\/\*[\s\S]*?\*\//g, '').replace(/,(\s*\})/g, '$1');
  let tabla = null, porque = '';
  try { tabla = JSON.parse(lit); } catch (e) { porque = e.message; }
  ok(!!tabla, 'el literal es JSON plano: cadena → cadena y nada más', tabla ? 'parsea' : porque);
  if (tabla) {
    /* TODAS las apariciones, no la primera de cada linea: varias lineas llevan
       varias claves, y contar por linea fue justo el error que dejo pasar siete
       de los ocho duplicados cuando los busque a mano. */
    const vistas = [...lit.matchAll(/"((?:[^"\\]|\\.)*)"\s*:/g)].map(m => m[1]);
    const cuenta = new Map();
    for (const k of vistas) cuenta.set(k, (cuenta.get(k) || 0) + 1);
    const rep = [...cuenta].filter(([, c]) => c > 1);
    ok(rep.length === 0, 'ninguna clave aparece dos veces en la tabla',
      rep.length ? rep.map(([k, c]) => `«${k}» ×${c}`).join(' | ') : `${vistas.length} claves, todas distintas`);
    ok(vistas.length === Object.keys(tabla).length,
      'las claves que se escriben son las que el objeto acaba teniendo',
      `${vistas.length} escritas · ${Object.keys(tabla).length} efectivas`);
    const valores = Object.values(tabla).filter(v => typeof v !== 'string');
    ok(valores.length === 0, 'todos los valores son cadenas', `${valores.length} que no lo son`);
  }
}

console.log('\n═══ 6 · «Fuente» da Font en Apariencia y Source en Estudio ═══');
{
  const { ctx, p } = await abrir();
  /* NO hace falta navegar a ninguna pestaña: `traduce()` recorre
     document.querySelectorAll(I18N_SEL) entero, visible o no. Leer textContent
     de un nodo oculto mide exactamente lo que la capa escribio en el. */
  /* SE SELECCIONA POR `for`, NO POR `data-en`. Con el selector puesto en el
     atributo del arreglo, quitar el atributo hacia DESAPARECER el nodo para la
     prueba y salia `null`: roja, si, pero vigilando «el atributo esta» en vez
     de «la etiqueta dice lo que debe». Atada al `for`, que es markup estable,
     quitar `data-en` la pone roja leyendo «Source», que es el defecto real. */
  const SEL = 'label[for="cabAppearanceFont"]';
  const antes = await p.evaluate(s => ({
    etiqueta: document.querySelector(s)?.textContent.trim() ?? null,
    opcion: [...document.querySelectorAll('#studyType option')].map(o => o.textContent.trim()),
  }), SEL);
  ok(antes.etiqueta === 'Fuente', 'en español la etiqueta de tipografía dice «Fuente»', String(antes.etiqueta));
  ok(antes.opcion.includes('Fuente'), 'en español el tipo de estudio también dice «Fuente»', antes.opcion.join(' · '));
  await pulsa(p);
  const ingles = await p.evaluate(s => ({
    etiqueta: document.querySelector(s)?.textContent.trim() ?? null,
    opcion: [...document.querySelectorAll('#studyType option')].map(o => o.textContent.trim()),
  }), SEL);
  /* LA ASERCION QUE IMPORTA. Antes del arreglo esto decia «Source», porque la
     clave repetida lo pisaba. */
  ok(ingles.etiqueta === 'Font', 'en inglés la etiqueta de tipografía dice «Font», no «Source»',
    String(ingles.etiqueta));
  ok(ingles.opcion.includes('Source') && !ingles.opcion.includes('Font'),
    'y el tipo de estudio dice «Source», que es la otra mitad del homónimo',
    ingles.opcion.join(' · '));
  await pulsa(p);
  const vuelta = await p.evaluate(s => document.querySelector(s)?.textContent.trim() ?? null, SEL);
  ok(vuelta === 'Fuente', 'volver a español restaura «Fuente» en la etiqueta', String(vuelta));
  await ctx.close();
}

await nav.close();
srv.close();
console.log(`\nfallos: ${fallos.length}`);
for (const f of fallos) console.log(`  · ${f}`);
process.exit(fallos.length ? 1 : 0);
