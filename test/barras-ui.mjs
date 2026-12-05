/* LA PUERTA DEL CSV DE BARRAS, DENTRO DEL EDITOR · F1 de
   docs/PLAN_BARRAS_EXCURSION.md.

   `barras.mjs` prueba el lector (`FUT.barras.previo`): el huso, la rejilla del
   tick, las filas ilegibles. Esta prueba pulsa la pantalla, y fija lo que la
   pantalla —no el lector— tiene que cumplir:

       · VA DENTRO DEL EDITOR, no en un diálogo propio. El editor es uno solo:
         abrir otro encima robaría una edición a medias, que es exactamente lo
         que `avisaConflicto` se niega a hacer.
       · LOS DESPLEGABLES EMPIEZAN EN «— ninguna —», como el importador de
         operaciones. No se adivina la cabecera de nadie, ni la de un fichero
         de barras que «seguro» trae Open/High/Low/Close.
       · NO ESCRIBE EN EL ALMACÉN. Rellena los dos campos y nada más: la
         operación guardada no cambia hasta que alguien pulsa «Guardar». Es la
         comprobación que más importa aquí, porque un segundo camino de
         escritura se saltaría la validación del editor.
       · Y LO QUE NO SE PUEDE SOSTENER SE DICE EN PANTALLA: cobertura parcial y
         extremo sacado de una barra que no es entera de la operación. */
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
const SEMILLA = { settings: { meta: { acct: 'a1' }, accounts: [CUENTA], rules: [] }, trades: {} };

const CSV = [
  'fecha,hora,apertura,maximo,minimo,cierre',
  '2026-01-15,09:30:00,17000,17002,16990,17001',
  '2026-01-15,09:31:00,17001,17005,17000,17004',
  '2026-01-15,09:32:00,17004,17008,16995,16996',
  '2026-01-15,09:33:00,16996,17010,16996,17009',
].join('\n');

const nav = await chromium.launch();
const ctx = await nav.newContext({ viewport: { width: 1500, height: 1200 } });
await ctx.addInitScript(`{const F=${F};const R=Date;class D extends R{constructor(...a){if(!a.length)super(F);else super(...a);}static now(){return F;}}window.Date=D;}`);
await ctx.addInitScript(s => { try { if (!localStorage.getItem('cabina-mnq:v1')) localStorage.setItem('cabina-mnq:v1', JSON.stringify(s)); } catch (e) { } }, SEMILLA);
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
await p.goto(BASE, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await quieto(p, 60, 2500);

/* Se abre por la MISMA puerta que un usuario: el botón de nueva operación.
   `openTrade` no está expuesto, y exponerlo para una prueba sería abrir un
   camino que sólo existe para la prueba. */
const abreNueva = async () => {
  await p.click('.tabbtn[data-tab="futuros"]');
  await p.click('#ftNew');
  await quieto(p, 80, 2500);
};
const rellena = async (conSalida = true) => {
  await p.fill('#ef_instrument', 'NQ');
  await p.selectOption('#ef_direction', 'long').catch(() => p.fill('#ef_direction', 'long'));
  await p.fill('#ef_qty', '1');
  await p.fill('#ef_entry', '17000');
  await p.fill('#ef_stop', '16990');
  await p.fill('#ef_exit', '17009');
  await p.fill('#ef_date', '2026-01-15');
  await p.fill('#ef_time', '09:30');
  if (conSalida) await p.fill('#ef_exitTime', '09:34');
  await quieto(p, 60, 2000);
};
await abreNueva();
await rellena();

const hay = await p.$('#barrasBloque');
ok(!!hay, 'el bloque de barras aparece en el editor de una operación de futuros');
if (!hay) {
  console.log(`\n❌ barras-ui · ${fallos.length} fallos`);
  await nav.close(); srv.close(); process.exit(1);
}

/* NO hay un segundo diálogo: el bloque vive dentro del editor que ya estaba. */
const dialogos = await p.evaluate(() => document.querySelectorAll('.ov.open').length);
ok(dialogos === 1, 'no abre un segundo diálogo encima del editor', 'overlays abiertos: ' + dialogos);
ok(await p.isVisible('#edSave'), 'el botón de guardar del editor sigue ahí y a la vista');

/* Plegado por defecto: no le roba sitio a quien no lo use. */
const abierto = await p.evaluate(() => !!document.querySelector('#barrasBloque details').open);
ok(abierto === false, 'empieza plegado');
await p.evaluate(() => { document.querySelector('#barrasBloque details').open = true; });
await quieto(p, 40, 1200);

await p.setInputFiles('#barFile', { name: 'barras-nq.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
await quieto(p, 80, 2500);

const selects = await p.evaluate(() => [...document.querySelectorAll('#barMapa select[data-barc]')].map(s => ({ k: s.dataset.barc, v: s.value })));
ok(selects.length === 6, 'pide las seis columnas del fichero', selects.map(s => s.k).join(', '));
ok(selects.every(s => s.v === '-1'), 'y TODAS empiezan en «— ninguna —»: no se adivina la cabecera', selects.map(s => s.v).join(','));

/* Sin decir qué columna es qué, no hay cifra que ofrecer. */
await p.click('#barVer');
await quieto(p, 60, 2000);
let txt = await p.textContent('#barSalida');
ok(/Falta decir/i.test(txt), 'sin el mapeo se dice qué falta en vez de intentarlo', (txt || '').trim().slice(0, 90));

const mapea = async () => {
  for (const [k, i] of [['date', 0], ['time', 1], ['o', 2], ['h', 3], ['l', 4], ['c', 5]]) {
    await p.selectOption(`#barc_${k}`, String(i));
  }
  await quieto(p, 40, 1200);
};
await mapea();

/* EL HUSO, EN LA PANTALLA. El mismo fichero en UTC no cuadra con la operación,
   y la pantalla lo dice en vez de ofrecer dos cifras de otra hora del día. */
await p.selectOption('#barZona', 'UTC');
await p.click('#barVer');
await quieto(p, 60, 2000);
txt = await p.textContent('#barSalida');
ok(/no cubre/i.test(txt), 'declarado en UTC la pantalla dice que el fichero no cubre la operación', (txt || '').trim().slice(0, 90));
ok(!(await p.$('#barUsar')), 'y no ofrece escribir nada');

await p.selectOption('#barZona', 'America/New_York');
await p.click('#barVer');
await quieto(p, 60, 2000);
txt = await p.textContent('#barSalida');
ok(/16990/.test(txt) && /17010/.test(txt), 'en la zona correcta enseña el MAE y el MFE', (txt || '').replace(/\s+/g, ' ').trim().slice(0, 120));
ok(!!(await p.$('#barUsar')), 'y ofrece escribirlos arriba');

/* El estado del almacén ANTES de pulsar: es la mitad de la comprobación. */
const antes = await p.evaluate(() => FUT.trades().length);
const maeCampoAntes = await p.inputValue('#ef_mae');
ok(maeCampoAntes === '', 'el campo de MAE sigue vacío hasta que alguien pulsa', JSON.stringify(maeCampoAntes));

await p.click('#barUsar');
await quieto(p, 60, 2000);
ok(await p.inputValue('#ef_mae') === '16990', 'al pulsar, el MAE se escribe en su campo', await p.inputValue('#ef_mae'));
ok(await p.inputValue('#ef_mfe') === '17010', 'y el MFE en el suyo', await p.inputValue('#ef_mfe'));

const despues = await p.evaluate(() => FUT.trades().length);
ok(antes === despues, 'y en el almacén no ha aparecido nada: el bloque no escribe', `${antes} → ${despues} operaciones`);
txt = await p.textContent('#barSalida');
ok(/no está guardado/i.test(txt), 'la pantalla dice que todavía no está guardado', (txt || '').replace(/\s+/g, ' ').trim().slice(0, 110));

/* Y guardar por la puerta de siempre sí lo deja escrito. */
await p.click('#edSave');
await quieto(p, 120, 4000);
const guardado = await p.evaluate(() => {
  const l = FUT.trades().filter(t => t.instrument === 'NQ' && t.date === '2026-01-15');
  const t = l[l.length - 1];
  return t ? { n: FUT.trades().length, mae: t.mae, mfe: t.mfe } : null;
});
ok(guardado && Number(guardado.mae) === 16990 && Number(guardado.mfe) === 17010,
   'al guardar con el botón del editor, las dos cifras quedan en la operación', JSON.stringify(guardado));

/* UNA OPERACIÓN SIN HORA no tiene ventana, y el bloque lo dice en pantalla. */
await abreNueva();
await rellena(false);
await p.evaluate(() => { document.querySelector('#barrasBloque details').open = true; });
await p.setInputFiles('#barFile', { name: 'barras-nq.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV, 'utf8') });
await quieto(p, 80, 2500);
await mapea();
await p.click('#barVer');
await quieto(p, 60, 2000);
txt = await p.textContent('#barSalida');
ok(/hora de salida/i.test(txt), 'sin hora de salida la pantalla dice exactamente qué falta', (txt || '').replace(/\s+/g, ' ').trim().slice(0, 110));

ok(errs.length === 0, 'ninguna excepción de JavaScript en la página', errs.join(' · ') || 'ninguna');

console.log(`\n${fallos.length ? '❌' : '✅'} barras-ui · ${fallos.length} fallos`);
await nav.close(); srv.close();
process.exit(fallos.length ? 1 : 0);
