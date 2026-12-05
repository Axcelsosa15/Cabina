/* BARRAS OHLC PARA UNA OPERACIÓN · F1 de docs/PLAN_BARRAS_EXCURSION.md.

   `quant.test.js` prueba el motor (`QE.excursionDeBarras`): los extremos, las
   dos cotas y lo que una barra no puede decidir. Esta prueba cubre la capa que
   le lleva las barras: leer un CSV, situarlo en el tiempo y derivar la
   excursión de UNA operación.

   Lo que fija, y por qué cada cosa:

       · EL HUSO NO ES DECORACIÓN. El MISMO fichero, leído como hora de Nueva
         York o como UTC, cae en sitios distintos del día. Si la zona declarada
         no se usara, el fichero «funcionaría» igual y el MAE saldría de barras
         de otra hora. Es el fallo más caro de este flujo y no deja rastro en
         pantalla, así que se prueba con el mismo CSV y dos zonas.
       · UN FICHERO EN OTRA ESCALA DE PRECIOS NO ENTRA. Un CSV de otro
         contrato produce un MAE perfectamente plausible. La rejilla del tick
         lo caza y rechaza el fichero entero.
       · UNA OPERACIÓN SIN HORA NO TIENE VENTANA, y se dice. No se supone el
         cierre de la sesión ni la medianoche.
       · LO ESCRITO A MANO NO SE PISA. Un MAE teclado que no coincide con el
         derivado es un conflicto con las dos cifras delante, no una
         actualización silenciosa.
       · Y LA VISTA PREVIA NO ESCRIBE NADA: se comprueba que la operación sigue
         igual después de calcularla.

   Los CSV son sintéticos y van EN ESTE FICHERO, como en `mapeador.mjs`: un
   fixture sintético en `test/fixtures/` se confundiría con uno real de bróker. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { quieto } from './espera.mjs';

const fallos = [], errs = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const srv = sirvePublicado(readFileSync(join(raiz, 'index.html'), 'utf8'));
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;

const F = new Date('2026-01-20T14:00:00Z').getTime();
const CUENTA = { id: 'a1', firm: 'Firma', name: 'Cuenta A', kind: 'Evaluación', size: 50000,
                 dd: 2500, ddKind: 'estatico', status: 'fondeada', limit: 10, ledger: [] };

/* Una operación larga de NQ, 09:30 a 09:34 de Nueva York, con hora de entrada
   Y de salida: es el caso que SÍ tiene ventana. */
const OP = {
  id: 't1', type: 'futuros', accountId: 'a1', instrument: 'NQ', direction: 'long',
  qty: 1, entry: 17000, stop: 16990, exit: 17009,
  date: '2026-01-15', time: '09:30', exitTime: '09:34',
};
const SEMILLA = { settings: { meta: { acct: 'a1' }, accounts: [CUENTA], rules: [] }, trades: { t1: OP } };

/* Cinco barras de un minuto en hora de Nueva York. La de 09:34 EMPIEZA en el
   instante de salida: es posterior a la operación y el motor no la cuenta. */
const CSV = [
  'fecha,hora,apertura,maximo,minimo,cierre',
  '2026-01-15,09:30:00,17000,17002,16990,17001',
  '2026-01-15,09:31:00,17001,17005,17000,17004',
  '2026-01-15,09:32:00,17004,17008,16995,16996',
  '2026-01-15,09:33:00,16996,17010,16996,17009',
  '2026-01-15,09:34:00,17009,17009.25,17008,17008.5',
].join('\n');
const MAPA = { date: 0, time: 1, o: 2, h: 3, l: 4, c: 5 };

const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: 1500, height: 1100 } });
await ctx.addInitScript(`{const F=${F};const R=Date;class D extends R{constructor(...a){if(!a.length)super(F);else super(...a);}static now(){return F;}}window.Date=D;}`);
await ctx.addInitScript(s => { try { if (!localStorage.getItem('cabina-mnq:v1')) localStorage.setItem('cabina-mnq:v1', JSON.stringify(s)); } catch (e) { } }, SEMILLA);
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await quieto(p, 60, 2500);

const hay = await p.evaluate(() => !!(window.FUT && FUT.barras && FUT.barras.previo && FUT.csv && FUT.csv.lee));
if (!hay) {
  ok(false, 'el lector de barras está expuesto en FUT.barras', 'NO existe en el index.html');
  console.log(`\n❌ barras · ${fallos.length} fallos`);
  await nav.close(); srv.close(); process.exit(1);
}
ok(true, 'el lector de barras está expuesto en FUT.barras', 'presente');

/* Toda la prueba pasa por la MISMA puerta que usaría la pantalla. */
const previo = (csv, mapa, op, opciones, elegido) => p.evaluate(([c, m, o, cfg, el]) => {
  const l = FUT.csv.lee(c);
  const r = FUT.barras.previo(o, l, m, el || {}, cfg || {});
  return {
    listo: r.listo, razon: r.razon, faltan: r.faltan,
    amb: (r.ambiguas || []).map(a => a.que),
    leidas: r.leidas, rech: (r.rechazadas || []).map(x => ({ n: x.n, por: x.razon })),
    norm: r.normaliza, conflicto: r.conflicto,
    ex: r.excursion && {
      mae: r.excursion.maePrecio, mfe: r.excursion.mfePrecio,
      maeCierto: r.excursion.maeCierto, mfeCierto: r.excursion.mfeCierto,
      cobertura: r.excursion.cobertura, barras: r.excursion.barras,
      parciales: r.excursion.barrasParciales, ambiguo: r.excursion.ambiguo,
    },
  };
}, [csv, mapa, op, opciones, elegido]);

/* ── 1. el caso que funciona ─────────────────────────────────────────────── */
{
  const r = await previo(CSV, MAPA, OP, { zona: 'America/New_York' });
  ok(r.listo === true, 'un CSV de barras en la zona correcta deriva la excursión', r.razon || 'listo');
  ok(r.leidas === 5, 'se leen las cinco barras del fichero', 'leídas ' + r.leidas);
  ok(r.ex && r.ex.barras === 4, 'la barra que EMPIEZA en el instante de salida no entra en la ventana', 'barras ' + (r.ex && r.ex.barras));
  ok(r.ex && r.ex.mae === 16990, 'el MAE del largo es el mínimo de los mínimos', String(r.ex && r.ex.mae));
  ok(r.ex && r.ex.mfe === 17010, 'y el MFE el máximo de los máximos', String(r.ex && r.ex.mfe));
  ok(r.ex && r.ex.cobertura === 'completa' && r.ex.parciales === 0, 'cobertura completa y ninguna barra a medias');
  ok(r.ex && r.ex.ambiguo.length === 0, 'sin barras parciales no hay nada ambiguo que declarar');
  ok(r.norm && r.norm.granularidadSeg === 60, 'la granularidad se deduce de las propias barras', String(r.norm && r.norm.granularidadSeg));
  ok(r.norm && r.norm.tickSize === 0.25, 'y el tick sale del contrato de la operación, no del fichero');
}

/* ── 2. EL HUSO NO ES DECORACIÓN ─────────────────────────────────────────── */
{
  const r = await previo(CSV, MAPA, OP, { zona: 'UTC' });
  ok(r.listo === false, 'el MISMO fichero declarado en UTC NO cuadra con la operación', r.razon);
  ok(/no cubre/i.test(r.razon || ''), 'y se dice que el fichero no cubre el intervalo', r.razon);
}
{
  /* El salto de primavera: 02:30 no existe en Nueva York ese domingo. La fila
     no entra y se dice en qué fila y por qué, en vez de caer una hora al lado. */
  const csv = ['fecha,hora,apertura,maximo,minimo,cierre',
               '2026-03-08,02:30:00,17000,17002,16990,17001',
               '2026-03-08,03:30:00,17001,17005,17000,17004'].join('\n');
  const r = await previo(csv, MAPA, OP, { zona: 'America/New_York' });
  ok(r.leidas === 1, 'la hora que no existe en esa zona no entra', 'leídas ' + r.leidas);
  ok(r.rech.length === 1 && r.rech[0].n === 2, 'se rechaza con su número de fila', JSON.stringify(r.rech[0]));
  ok(/no existe/i.test(r.rech[0].por || ''), 'y con el motivo escrito', r.rech[0].por);
}

/* ── 3. un fichero en otra escala de precios no entra ────────────────────── */
{
  const csv = CSV.replace('16990,17001', '16990.3,17001');
  const r = await previo(csv, MAPA, OP, { zona: 'America/New_York' });
  ok(r.listo === false, 'un precio fuera de la rejilla del tick bloquea la importación');
  ok(r.norm && r.norm.ok === false && r.norm.code === 'ESCALA_INCOMPATIBLE', 'con el código del motor', r.norm && r.norm.code);
  ok(/escala/i.test(r.razon || ''), 'y la razón dice que el fichero está en otra escala', r.razon);
}

/* ── 4. filas ilegibles: se dicen, no se rellenan ────────────────────────── */
{
  const csv = CSV.replace('17004,17008,16995,16996', '17004,abc,16995,16996');
  const r = await previo(csv, MAPA, OP, { zona: 'America/New_York' });
  ok(r.leidas === 4, 'una celda ilegible saca SOLO su fila', 'leídas ' + r.leidas);
  ok(r.rech.length === 1 && r.rech[0].n === 4, 'con el número que se ve en la hoja de cálculo', JSON.stringify(r.rech[0]));
  ok(/máximo/i.test(r.rech[0].por || ''), 'y diciendo qué columna no se pudo leer', r.rech[0].por);
  /* El hueco que deja NO invalida el fichero —el mercado también cierra— pero
     tampoco se disimula: se cuenta, y la cobertura de la ventana deja de ser
     completa. La cifra sale; lo que cambia es cuánto se puede apoyar en ella. */
  ok(r.norm && r.norm.ok === true && r.norm.huecos === 1, 'el hueco que deja se cuenta, no invalida el fichero', 'huecos ' + (r.norm && r.norm.huecos));
  ok(r.ex && r.ex.cobertura === 'parcial', 'y la cobertura de la ventana deja de ser completa', r.ex && r.ex.cobertura);
  ok(r.listo === true, 'con un hueco dentro la excursión se deriva igual: la cifra sale marcada, no se niega');
}

/* ── 5. una operación sin hora no tiene ventana ──────────────────────────── */
{
  const sinSalida = Object.assign({}, OP); delete sinSalida.exitTime;
  const r = await previo(CSV, MAPA, sinSalida, { zona: 'America/New_York' });
  ok(r.listo === false, 'sin hora de salida no hay ventana que medir');
  ok(/hora de salida/i.test(r.razon || ''), 'y se dice exactamente qué falta', r.razon);

  const sinEntrada = Object.assign({}, OP); delete sinEntrada.time;
  const r2 = await previo(CSV, MAPA, sinEntrada, { zona: 'America/New_York' });
  ok(/hora de entrada/i.test(r2.razon || ''), 'lo mismo con la de entrada', r2.razon);
}

/* ── 6. lo escrito a mano no se pisa ─────────────────────────────────────── */
{
  const conManual = Object.assign({}, OP, { mae: 16995, mfe: 17010 });
  const r = await previo(CSV, MAPA, conManual, { zona: 'America/New_York' });
  ok(r.conflicto !== null, 'un MAE teclado que no coincide con el derivado es un conflicto');
  ok(r.conflicto && r.conflicto.manual.mae === 16995 && r.conflicto.derivado.mae === 16990,
     'con las dos cifras delante', JSON.stringify(r.conflicto));
  ok(r.listo === true, 'y sigue siendo importable: elige quien importa, no la app');

  const igual = Object.assign({}, OP, { mae: 16990, mfe: 17010 });
  const r2 = await previo(CSV, MAPA, igual, { zona: 'America/New_York' });
  ok(r2.conflicto === null, 'si coinciden no se inventa un conflicto');
}

/* ── 7. lo que el fichero no resuelve bloquea ────────────────────────────── */
{
  const r = await previo(CSV, { date: 0, time: 1, o: 2, h: 3 }, OP, { zona: 'America/New_York' });
  ok(r.listo === false && r.faltan.length === 2, 'faltan columnas obligatorias y se nombran', r.faltan.join(', '));
  ok(/Mínimo/.test(r.faltan.join(',')) && /Cierre/.test(r.faltan.join(',')), 'por su nombre de pantalla', r.faltan.join(', '));
}
{
  /* Tres grupos de tres: «1.234» puede ser mil doscientos treinta y cuatro o
     uno coma doscientos treinta y cuatro. No se elige por el usuario. */
  const csv = ['fecha,hora,apertura,maximo,minimo,cierre',
               '2026-01-15,09:30:00,1.234,1.234,1.234,1.234',
               '2026-01-15,09:31:00,1.234,1.234,1.234,1.234'].join('\n');
  const r = await previo(csv, MAPA, OP, { zona: 'America/New_York' });
  ok(r.listo === false && r.amb.length > 0, 'un separador decimal indecidible bloquea', r.amb.join(', '));
  ok(/decisi/i.test(r.razon || ''), 'y se pide la decisión en vez de elegir una', r.razon);
}

/* ── 8. la vista previa no escribe nada ──────────────────────────────────── */
{
  const antes = await p.evaluate(() => JSON.stringify(FUT.trades().find(t => t.id === 't1') || null));
  await previo(CSV, MAPA, OP, { zona: 'America/New_York' });
  const despues = await p.evaluate(() => JSON.stringify(FUT.trades().find(t => t.id === 't1') || null));
  ok(antes === despues, 'calcular la vista previa no toca la operación guardada');
  ok(antes !== 'null', 'y la operación de la semilla está ahí para poder afirmarlo');
}

ok(errs.length === 0, 'ninguna excepción de JavaScript en la página', errs.join(' · ') || 'ninguna');

console.log(`\n${fallos.length ? '❌' : '✅'} barras · ${fallos.length} fallos`);
await nav.close(); srv.close();
process.exit(fallos.length ? 1 : 0);
