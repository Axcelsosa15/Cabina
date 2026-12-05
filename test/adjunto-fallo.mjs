/* T22 · FALLO DE ADJUNTO CONSERVA LA OPERACIÓN Y PERMITE REINTENTO.

   1. Se guarda una operación sin captura.
   2. Al editarla, la subida al bucket falla (red).
   3. La operación sigue igual; el error se ve en el editor; Guardar sigue útil.
   4. Se quita el fallo, se sube y se guarda: la captura queda ligada.

   Contra el doble de test/nube-doble.mjs. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { quieto } from './espera.mjs';
import { nubeDoble } from './nube-doble.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const URL_APP = 'file://' + join(raiz, 'index.html');
const D = nubeDoble(html);
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

const nav = await chromium.launch();
const errs = [];
const ctx = await nav.newContext();
const uid = await D.conSesion(ctx, 'adjunto@prueba.invalid');
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
await p.goto(URL_APP, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await quieto(p, 60, 2500);

console.log('\n═══ T22 · guardar operación, luego fallo de adjunto ═══');
await p.click('.tabbtn[data-tab="futuros"]'); await quieto(p);
await p.click('#ftNew');
await p.waitForSelector('#edShots', { timeout: 5000 });
await p.fill('#ef_instrument', 'MNQ');
await p.fill('#ef_entry', '21000');
await p.fill('#ef_exit', '21010');
await p.click('#edSave'); await quieto(p, 60, 3000);
const id = await p.evaluate(() => {
  const t = FUT.trades().find(x => x.instrument === 'MNQ' && x.entry == 21000);
  return t ? t.id : null;
});
ok(!!id, 'la operación se guardó sin captura', id);
const antes = await p.evaluate(tid => {
  const t = FUT.trades().find(x => x.id === tid);
  return t ? { id: t.id, entry: t.entry, exit: t.exit, images: (t.images || []).length } : null;
}, id);
ok(antes && antes.images === 0, 'sin capturas al guardar', JSON.stringify(antes));

await p.click('#jrTable button[data-act="edit"]');
await p.waitForSelector('#edShots', { timeout: 5000 });

/* Última ruta gana: aborta sólo los POST de Storage; el doble sigue para el resto. */
await ctx.route(D.NUBE + '/storage/v1/object/**', async route => {
  if (route.request().method() === 'POST') return route.abort('failed');
  return route.fallback();
});

const [fc] = await Promise.all([
  p.waitForEvent('filechooser'),
  p.click('#edShots button[data-act="add"][data-source="gallery"]'),
]);
await fc.setFiles({ name: 'fallo.png', mimeType: 'image/png', buffer: PNG });
await p.waitForFunction(() => {
  const s = document.getElementById('edValidation');
  return s && !s.hidden && /conexión|subir|imagen/i.test(s.textContent || '');
}, null, { timeout: 8000 }).catch(() => null);

const aviso = await p.evaluate(() => {
  const s = document.getElementById('edValidation');
  return s && !s.hidden ? s.textContent : '';
});
ok(/conexión|subir|imagen/i.test(aviso), 'el editor enseña el fallo de forma persistente', aviso);
ok(await p.evaluate(() => !document.getElementById('edSave').disabled),
  'Guardar vuelve a estar disponible tras el fallo');
ok(D.e.objetos.size === 0, 'nada llegó al bucket', String(D.e.objetos.size));

await p.click('#edCancel'); await quieto(p);
const sigue = await p.evaluate(tid => {
  const t = FUT.trades().find(x => x.id === tid);
  return t ? { id: t.id, entry: t.entry, exit: t.exit, images: (t.images || []).length } : null;
}, id);
ok(sigue && sigue.id === antes.id && sigue.entry === antes.entry && sigue.exit === antes.exit && sigue.images === 0,
  'cancelar tras el fallo deja la operación intacta', JSON.stringify(sigue));

console.log('\n═══ T22 · reintento seguro tras quitar el fallo ═══');
await ctx.unroute(D.NUBE + '/storage/v1/object/**');
await p.click('#jrTable button[data-act="edit"]');
await p.waitForSelector('#edShots');
const [fc2] = await Promise.all([
  p.waitForEvent('filechooser'),
  p.click('#edShots button[data-act="add"][data-source="gallery"]'),
]);
await fc2.setFiles({ name: 'ok.png', mimeType: 'image/png', buffer: PNG });
await p.waitForSelector('#edShots figure.pbimg img', { timeout: 8000 });
await p.click('#edSave'); await quieto(p, 60, 3500);
const tras = await p.evaluate(tid => {
  const t = FUT.trades().find(x => x.id === tid);
  return t ? { id: t.id, entry: t.entry, images: (t.images || []).map(i => i.id) } : null;
}, id);
ok(tras && tras.images.length === 1, 'tras el reintento la captura queda en la operación', JSON.stringify(tras));
ok(D.e.objetos.size === 1 && [...D.e.objetos.keys()][0].startsWith(uid + '/'),
  'y en el bucket del dueño', [...D.e.objetos.keys()].join(','));
ok(errs.length === 0, 'sin errores de página', errs.join(' | ') || 'ninguno');

await nav.close();
console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
