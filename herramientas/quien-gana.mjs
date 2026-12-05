/* AYUDA DE MIGRACIÓN · ¿QUÉ REGLA GANA, Y EN QUÉ LÍNEA ESTÁ?
   Usa CSS.getMatchedStylesForNode (CDP): devuelve las reglas que CASAN con un
   nodo, en orden de cascada, con su línea en index.html. Elimina el cálculo de
   especificidad a mano, que ya me falló una vez en este fichero.
   Uso: node quien-gana.mjs "<selector>" "<prop,prop>" [ancho] [tab] */
import { chromium } from 'playwright';
import { sirvePublicado } from '../test/publicado.mjs';
import { SEMILLA } from '../test/espera.mjs';

const sel = process.argv[2];
const props = (process.argv[3] || '').split(',').filter(Boolean);
const ancho = Number(process.argv[4] || 1366);
const tab = process.argv[5] || 'cabina';
if (!sel) { console.error('uso: node quien-gana.mjs "<sel>" "<props>" [ancho] [tab]'); process.exit(2); }

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: ancho, height: 900 } });
const pg = await ctx.newPage();
await pg.addInitScript(s => localStorage.setItem('cabina-mnq:v1', s), SEMILLA);
await pg.goto(BASE);
await pg.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000 });
await pg.click(`[data-tab="${tab}"]`).catch(() => {});
await pg.waitForTimeout(1200);

const cdp = await ctx.newCDPSession(pg);
await cdp.send('DOM.enable'); await cdp.send('CSS.enable');
const { root } = await cdp.send('DOM.getDocument');
const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector: `.tab[data-tab="${tab}"] ${sel}` });
if (!nodeId) { console.log(`sin nodo visible para «.tab[data-tab="${tab}"] ${sel}» a ${ancho}px`); await b.close(); srv.close(); process.exit(0); }

const m = await cdp.send('CSS.getMatchedStylesForNode', { nodeId });

/* CDP devuelve en cssProperties TODAS las longhand que un estilo podría tocar,
   y deja el valor VACÍO en dos casos distintos que hay que separar:
     a) no declara esa propiedad  → no es candidata;
     b) la declara por un atajo (`background: var(--x)` deja `background-color`
        vacío y pone el valor en shorthandEntries) → sí es candidata.
   Contar (a) como declarada hacía que la sonda señalara ganadora a una regla
   que no declara nada; descartar (b) la habría dejado ciega a los atajos, que
   es como está escrito casi todo el fondo de index.html. Vale igual para una
   regla de hoja y para el estilo en línea del nodo. */
const declara = estilo => {
  const atajos = estilo.shorthandEntries || [];
  const porAtajo = nombre => atajos.find(s => s.value && s.value.trim() !== '' &&
    (nombre === s.name || nombre.startsWith(s.name + '-')));
  return (estilo.cssProperties || [])
    .filter(p => !props.length || props.includes(p.name))
    .map(p => {
      if (p.value && p.value.trim() !== '') return p;
      const s = porAtajo(p.name);
      return s ? { name: p.name, value: `${s.value}   (vía atajo \`${s.name}\`)`, important: !!s.important } : null;
    })
    .filter(Boolean);
};
const hojas = {};
for (const e of m.matchedCSSRules || []) {
  const r = e.rule; const id = r.styleSheetId;
  if (!hojas[id]) { try { hojas[id] = (await cdp.send('CSS.getStyleSheetText', { styleSheetId: id })).text; } catch (_) { hojas[id] = ''; } }
}
console.log(`\nNODO: .tab[data-tab="${tab}"] ${sel}   @${ancho}px`);
console.log('Reglas que CASAN, en orden de cascada (la ÚLTIMA que declara una propiedad gana):\n');

/* NIVELES DE PRECEDENCIA, de menor a mayor, dentro del origen de autor:
     0 hoja normal · 1 EN LÍNEA normal · 2 hoja !important · 3 en línea !important
   El nivel 1 faltaba: la sonda sólo miraba `matchedCSSRules` y nunca
   `m.inlineStyle`, así que en un nodo con `style="..."` el ganador que imprimía
   contradecía al computado. Ocurre de verdad en este fichero: `#panelCabCal >
   .body` lleva `style="padding:12px"` (index.html:5964) y la sonda atribuía su
   padding a una regla de hoja. Es el tercer caso de la misma familia: la sonda
   callaba en vez de fallar. */
const vistos = {};
const anota = (decl, nivel, origen) => {
  for (const p of decl) {
    console.log(`     · ${p.name}: ${p.value}${p.important ? ' !important' : ''}`);
    const n = nivel + (p.important ? 2 : 0);
    const previo = vistos[p.name];
    if (previo && previo.nivel > n) continue;
    vistos[p.name] = { nivel: n, txt: `${p.value}${p.important ? ' !important' : ''}  ← ${origen}` };
  }
};
for (const e of m.matchedCSSRules || []) {
  const r = e.rule;
  /* CDP devuelve en cssProperties TODAS las longhand que la regla podría tocar,
     y deja el valor VACÍO en dos casos distintos que hay que separar:
       a) la regla no declara esa propiedad  → no es candidata;
       b) la declara por un atajo (`background: var(--x)` deja `background-color`
          vacío y pone el valor en shorthandEntries) → sí es candidata.
     Contar (a) como declarada hacía que la sonda señalara ganadora a una regla
     que no declara nada; descartar (b) la habría dejado ciega a los atajos, que
     es como está escrito casi todo el fondo de este fichero. */
  const decl = declara(r.style);
  if (!decl.length) continue;
  const linea = r.style.range ? r.style.range.startLine + 1 : (r.selectorList.selectors?.[0]?.range?.startLine ?? null);
  const media = (r.media || []).map(x => x.text).join(' & ');
  console.log(`  ${r.selectorList.text}`);
  console.log(`     hoja=${r.styleSheetId.slice(-4)}  linea≈${linea}${media ? '  @media ' + media : ''}  origen=${r.origin}`);
  anota(decl, 0, r.selectorList.text);
  console.log('');
}
/* En línea va al final porque gana a toda la hoja al mismo nivel de !important. */
if (m.inlineStyle) {
  const decl = declara(m.inlineStyle);
  if (decl.length) {
    console.log('  style="..."  (EN LÍNEA, en el propio nodo)');
    anota(decl, 1, 'style="..." en el nodo');
    console.log('');
  }
}
console.log('GANADOR por propiedad:');
for (const [k, v] of Object.entries(vistos)) console.log(`  ${k}: ${v.txt}`);
if (!Object.keys(vistos).length) console.log('  (ninguna regla declara lo preguntado en este nodo)');
const comp = await pg.evaluate(([s, ps, t]) => {
  const el = document.querySelector(`.tab[data-tab="${t}"] ${s}`);
  const cs = getComputedStyle(el); const o = {};
  for (const p of ps) o[p] = cs.getPropertyValue(p);
  return o;
}, [sel, props, tab]);
console.log('\nCOMPUTADO de verdad:', JSON.stringify(comp));
await b.close(); srv.close();
