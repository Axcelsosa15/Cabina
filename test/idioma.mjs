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
  if (vuelta && vuelta !== 'ajustes') {
    const btn = p.locator(`#tabnav .tabbtn[data-tab="${vuelta}"]`);
    if (await btn.isVisible()) await btn.click();
    else await p.evaluate(t => { location.hash = t; }, vuelta);
  }
};
const pulsa = async (p) => { await enAjustes(p, '#idiomaBtn'); await quieto(p, 80, 2500); };
const textoPestana = (p, tab) => p.evaluate(t => {
  const b = document.querySelector(`#tabnav .tabbtn[data-tab="${t}"]`);
  if (!b) return null;
  const n = [...b.childNodes].find(x => x.nodeType === 3 && x.data.trim());
  return { palabra: n ? n.data.trim() : null, contador: !!b.querySelector('span.n'), lang: document.documentElement.lang };
}, tab);

/* ═══ 0 · EL DICCIONARIO NO PUEDE TENER DOS VERDADES PARA UNA CLAVE ═══════════

   El fallo que esto caza ya ocurrió, y es invisible de las dos maneras que
   importan: `"Fuente"` estaba DOS VECES en `I18N_EN`, primero como "Font" —la
   tipografía, en Apariencia— y después como "Source" —la procedencia, en
   Estudio—. Un objeto literal de JavaScript no avisa: la última gana en
   silencio, la primera queda muerta, y la etiqueta de Apariencia se leía
   «Source» en inglés. Ni el navegador ni ninguna prueba decían nada.

   La causa es estructural, no un descuido: el diccionario se indexa por el
   TEXTO ESPAÑOL, así que un término con dos sentidos no cabe en una clave. La
   salida es renombrar el español de uno de los dos sitios —es lo que se hizo
   con «Tipografía»—, y esta sección es lo que obliga a hacerlo la próxima vez
   en vez de dejar que gane la última línea escrita.

   No necesita navegador: lee el fichero. Va primero porque un diccionario roto
   invalida todo lo que las secciones siguientes midan sobre él. */
console.log('\n═══ 0 · el diccionario: una clave, una traducción ═══');
{
  const js = readFileSync(join(raiz, 'app.js'), 'utf8');
  const i = js.indexOf('const I18N_EN = {');
  ok(i > 0, 'el diccionario del inglés existe en app.js');
  /* Se recorta por conteo de llaves y no con una expresión regular: el cuerpo
     lleva comentarios con llaves dentro y un `[\s\S]*?` se queda corto o se
     pasa de largo según cuál aparezca antes. */
  let prof = 0, abre = js.indexOf('{', i), fin = abre;
  for (let k = abre; k < js.length; k++) {
    const c = js[k];
    if (c === '{') prof++;
    else if (c === '}') { prof--; if (prof === 0) { fin = k; break; } }
  }
  const cuerpo = js.slice(abre + 1, fin);
  const re = /"((?:[^"\\]|\\.)*)"\s*:\s*"((?:[^"\\]|\\.)*)"/g;
  const vistas = new Map(), choques = [], repes = [];
  let m;
  while ((m = re.exec(cuerpo))) {
    const [, es, en] = m;
    if (vistas.has(es)) (vistas.get(es) === en ? repes : choques).push([es, vistas.get(es), en]);
    else vistas.set(es, en);
  }
  ok(choques.length === 0,
    'ninguna clave española tiene DOS traducciones distintas (la última ganaría en silencio)',
    choques.length
      ? choques.map(([es, a, b]) => `${JSON.stringify(es)}: ${JSON.stringify(a)} vs ${JSON.stringify(b)} — gana la segunda`).join(' · ')
      : `${vistas.size} claves, ningún choque`);
  /* Una repetida con la MISMA traducción no cambia nada en pantalla, así que no
     cierra la compuerta; se dice porque es una línea que sobra y porque es el
     paso previo a un choque de verdad. */
  if (repes.length) console.log(`     (aviso: ${repes.length} clave(s) repetida(s) con la misma traducción: ${repes.map(r => JSON.stringify(r[0])).join(' · ')})`);

  /* Y EL NÚMERO QUE EL README PROMETE, CONTADO. El bloque de estado decía 246
     cuando ya eran más de 350: una cifra que no mide lo que dice es exactamente
     lo que este repositorio persigue en los números del producto, y no hay razón
     para tolerarlo en los suyos. */
  const readme = readFileSync(join(raiz, 'README.md'), 'utf8');
  const dichas = [...readme.matchAll(/(\d+)\s+cadenas/g)].map(x => Number(x[1]));
  ok(dichas.length > 0, 'el README dice cuántas cadenas tiene la capa de inglés', dichas.join(' · '));
  ok(dichas.every(n => n === vistas.size),
    'y ese número es el que hay de verdad en el diccionario',
    `README: ${dichas.join(' · ') || 'ninguno'} · diccionario: ${vistas.size}`);
}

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

await nav.close();
srv.close();
console.log(`\nfallos: ${fallos.length}`);
for (const f of fallos) console.log(`  · ${f}`);
process.exit(fallos.length ? 1 : 0);
