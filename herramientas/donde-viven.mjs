/* AYUDA DE MIGRACIÓN · ¿DÓNDE EXISTE ESTO, Y CUÁNTAS VECES?
   Cuenta instancias de cada selector por pestaña, preguntándoselo al DOM.
   Responde la pregunta que decide si un cambio es seguro: ¿esto existe, y dónde?
   Uso: node donde-viven.mjs "<sel,sel>" [ancho] */
import { chromium } from 'playwright';
import { sirvePublicado } from '../test/publicado.mjs';
import { SEMILLA, asentado } from '../test/espera.mjs';

const TABS = ['cabina','futuros','cuentas','edge','invest','historial','playbook','ideas','estudio','calc','ajustes','calendario','diario','estadisticas','correlaciones','insights'];
const sels = (process.argv[2] || '').split(',').map(s => s.trim()).filter(Boolean);
const ancho = Number(process.argv[3] || 1366);
if (!sels.length) { console.error('uso: node donde-viven.mjs "<sel,sel>" [ancho]'); process.exit(2); }

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: ancho, height: 900 } });
const pg = await ctx.newPage();
await pg.addInitScript(s => localStorage.setItem('cabina-mnq:v1', s), SEMILLA);
await pg.goto(`http://127.0.0.1:${srv.address().port}/`);
await pg.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 25000});

/* HAY QUE VISITAR CADA PESTAÑA. Antes esta herramienta escaneaba el documento
   UNA vez, desde la pestaña inicial, y por eso no podía contar de fiar: varios
   renderizadores son condicionales a la pestaña activa (Correlaciones e Insights
   no pueblan su contenido mientras Cabina está activa, app.js:16941 y 20782).
   Su contenido salía en cero teniendo instancias. Es la misma trampa que el cero
   por semilla, con otra causa, y las dos llevan a borrar CSS que sí pinta.
   Se enruta por hash (`hashchange` -> showTab, app.js:3001) porque a 390px el
   clic falla en doce de las dieciséis pestañas. Si una no activa, se LANZA. */
const out = {};
for (const s of sels) out[s] = {};
for (const t of TABS) {
  await pg.evaluate(x => { location.hash = x; }, t);
  const viva = await pg.waitForFunction(x => {
    const el = document.querySelector(`.tab[data-tab="${x}"]`);
    return el && el.classList.contains('active');
  }, t, { timeout: 6000 }).then(() => true).catch(() => false);
  if (!viva) throw new Error(`la pestaña «${t}» no se activó: el recuento sería ciego para ella`);
  await asentado(pg, sels.map(s => `.tab[data-tab="${t}"] ${s}`).join(', ')).catch(() => {});
  const r = await pg.evaluate(([tab, ss]) => {
    const raiz = document.querySelector(`.tab[data-tab="${tab}"]`);
    const o = {};
    for (const s of ss) {
      o[s] = { total: 0, visibles: 0 };
      if (!raiz) continue;
      let els = [];
      try { els = raiz.querySelectorAll(s); } catch (_) { continue; }
      /* checkVisibility() y no offsetParent: dentro de un <details> cerrado,
         Chromium 158 devuelve offsetParent no nulo y geometria guardada, asi
         que esos nodos se contaban como visibles. */
      for (const el of els) { o[s].total++; if (el.checkVisibility()) o[s].visibles++; }
    }
    return o;
  }, [t, sels]);
  for (const s of sels) if (r[s].total) out[s][t] = r[s];
}
/* Lo que vive fuera de cualquier .tab (cabeceras, diálogos, dock) no lo ve el
   bucle de arriba, y borrar su CSS por «no aparece en ninguna pestaña» sería el
   mismo error al revés. */
const fuera = await pg.evaluate(ss => {
  const o = {};
  for (const s of ss) {
    o[s] = 0;
    let els = [];
    try { els = document.querySelectorAll(s); } catch (_) { continue; }
    for (const el of els) if (!el.closest('.tab')) o[s]++;
  }
  return o;
}, sels);

for (const s of sels) {
  const m = out[s];
  const tot = Object.values(m).reduce((a, x) => a + x.total, 0);
  const vis = Object.values(m).reduce((a, x) => a + x.visibles, 0);
  console.log(`\n${s}   @${ancho}px   total=${tot}  visibles=${vis}  fuera-de-tab=${fuera[s]}`);
  const filas = Object.entries(m).sort((a, b) => b[1].total - a[1].total);
  if (!filas.length) console.log('    (ninguna instancia en ninguna de las 16 pestañas)');
  for (const [k, v] of filas) console.log(`    ${k}: ${v.total}${v.visibles !== v.total ? `  (visibles ${v.visibles})` : ''}`);
}
console.log('\nCero instancias NO significa «regla muerta»: puede ser que la semilla no tenga ese dato.');
await b.close(); srv.close();
