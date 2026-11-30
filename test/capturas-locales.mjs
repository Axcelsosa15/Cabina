/* CAPTURAS LOCALES · sin cuenta, en IndexedDB de este navegador.

   Misma interfaz que el bucket: el documento guarda { id }; los bytes viven
   fuera. Sube desde el editor, recarga y se ve, borra al guardar, y el respaldo
   puede meterlas dentro. Contra HTTP local (IndexedDB sobre file:// es frágil). */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { sirvePublicado } from './publicado.mjs';
import { arrancada, quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64');

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const origen = `http://127.0.0.1:${srv.address().port}`;
const nav = await chromium.launch();
const errs = [];

const nuevo = async () => {
  const ctx = await nav.newContext({ viewport: { width: 1320, height: 900 } });
  await ctx.route('**/*', r =>
    r.request().url().startsWith(origen + '/') || /^(data:|blob:)/.test(r.request().url())
      ? r.continue() : r.abort());
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push(e.message));
  return { ctx, p };
};

const editorNuevo = async p => {
  await p.click('.tabbtn[data-tab="futuros"]');
  await quieto(p);
  await p.click('#ftNew');
  await p.waitForSelector('#edShots', { timeout: 5000 });
};

try {
  console.log('\n═══ sin cuenta: se ofrece adjuntar ═══');
  const A = await nuevo();
  await A.p.goto(origen + '/');
  await arrancada(A.p, null);
  await editorNuevo(A.p);
  ok(await A.p.isVisible('#edShots button[data-act="add"]'), 'el editor ofrece Galería sin cuenta');
  ok(/este navegador/.test(await A.p.textContent('#edShots')),
    'y dice que se guarda en este navegador',
    (await A.p.textContent('#edShots')).trim().slice(0, 120));

  console.log('\n═══ tipo no admitido ═══');
  const [fcBad] = await Promise.all([
    A.p.waitForEvent('filechooser'),
    A.p.click('#edShots button[data-act="add"]'),
  ]);
  await fcBad.setFiles({
    name: 'dibujo.svg',
    mimeType: 'image/svg+xml',
    buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'),
  });
  await quieto(A.p, 150, 3000);
  ok(await A.p.locator('#edShots figure.pbimg').count() === 0, 'un SVG no se adjunta');
  ok(/solo imágenes/.test(await A.p.evaluate(() => document.body.textContent)),
    'y la app dice el tipo admitido');

  console.log('\n═══ subir, guardar y ver tras recargar ═══');
  const [fc] = await Promise.all([
    A.p.waitForEvent('filechooser'),
    A.p.click('#edShots button[data-act="add"]'),
  ]);
  await fc.setFiles({ name: 'grafico.png', mimeType: 'image/png', buffer: PNG });
  await A.p.waitForSelector('#edShots figure.pbimg img', { timeout: 5000 });
  ok(await A.p.evaluate(() => /^blob:/.test(document.querySelector('#edShots figure.pbimg img').src)),
    'se ve al momento como blob:');
  await A.p.click('#edSave');
  await quieto(A.p, 150, 3000);
  const trade = await A.p.evaluate(() => {
    const t = (window.FUT.trades() || []).find(x => x.images && x.images.length);
    return t ? { id: t.id, img: t.images[0] } : null;
  });
  ok(!!trade && !!trade.img.id && !trade.img.data,
    'la operación guarda sólo el id', JSON.stringify(trade && trade.img));

  await A.p.reload();
  await arrancada(A.p, null);
  await A.p.click('.tabbtn[data-tab="futuros"]');
  await quieto(A.p);
  await A.p.click('#ftSeg button[data-v="diario"]');
  await quieto(A.p, 60, 3000);
  await A.p.locator('#jrTable img.thumb').first().scrollIntoViewIfNeeded();
  await A.p.waitForFunction(() => {
    const i = document.querySelector('#jrTable img.thumb');
    return i && /^blob:/.test(i.src) && i.complete && i.naturalWidth === 1;
  }, null, { timeout: 8000 });
  ok(true, 'tras recargar, la miniatura sale de IndexedDB');

  console.log('\n═══ respaldo con capturas dentro ═══');
  await A.p.evaluate(() => { document.getElementById('bkImgs').checked = true; });
  await A.p.locator('#tabnav [data-tab="ajustes"]').click();
  await quieto(A.p, 60, 1200);
  await A.p.locator('#settingsTabData').click();
  await A.p.locator('#bkExportOpen').click();
  await A.p.waitForFunction(() => document.getElementById('settingsExport')?.open);
  const [dl] = await Promise.all([
    A.p.waitForEvent('download', { timeout: 10000 }),
    A.p.locator('#bkExport').click(),
  ]);
  const copia = JSON.parse(readFileSync(await dl.path(), 'utf8'));
  const ims = Object.values(copia.trades || {}).flatMap(x => x.images || []);
  ok(ims.length === 1 && ims[0].data === 'data:image/png;base64,' + PNG.toString('base64'),
    'el respaldo mete la captura como data URI');
  ok(copia.imagesInlined && copia.imagesInlined.failed === 0,
    'sin fallos al leer blobs locales', JSON.stringify(copia.imagesInlined));
  await A.p.keyboard.press('Escape');
  await A.p.waitForFunction(() => !document.getElementById('settingsExport')?.open);

  console.log('\n═══ borrar al guardar ═══');
  await A.p.click('.tabbtn[data-tab="futuros"]');
  await quieto(A.p);
  await A.p.click('#ftSeg button[data-v="diario"]');
  await quieto(A.p);
  await A.p.click('#jrTable button[data-act="edit"]');
  await A.p.waitForSelector('#edShots figure.pbimg', { timeout: 5000 });
  const rm = '#edShots button[data-act="rm"]';
  await A.p.click(rm);
  await A.p.click(rm).catch(() => {});
  await A.p.click('#edSave');
  await quieto(A.p, 150, 3500);
  ok(await A.p.evaluate(() => !(window.FUT.trades() || []).some(x => x.images && x.images.length)),
    'tras guardar, la operación ya no referencia la captura');
  const queda = await A.p.evaluate(async id => {
    try {
      const db = await new Promise((res, rej) => {
        const r = indexedDB.open('cabina-capturas', 1);
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const row = await new Promise((res, rej) => {
        const t = db.transaction('blobs', 'readonly');
        const q = t.objectStore('blobs').get(id);
        q.onsuccess = () => res(q.result || null);
        q.onerror = () => rej(q.error);
      });
      db.close();
      return !!row;
    } catch (e) { return 'err:' + e; }
  }, trade.img.id);
  ok(queda === false, 'y el blob ya no está en IndexedDB', String(queda));

  await A.ctx.close();

  if (errs.length) ok(false, 'sin errores de página', errs.slice(0, 3).join(' | '));
} finally {
  await nav.close();
  await new Promise(r => srv.close(r));
}

if (fallos.length) {
  console.log('\n❌ capturas-locales · ' + fallos.length + ' fallo(s)');
  process.exit(1);
}
console.log('\n✅ capturas-locales');
