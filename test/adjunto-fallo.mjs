/* T22 · Fallo de adjunto: la operación se conserva y el reintento es seguro.

   Guarda una operación sin captura, fuerza un 503 en la siguiente subida al
   bucket, comprueba que el documento no cambia y que un segundo intento sí
   adjunta. Contra el doble (e.falloSubida). */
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
const uid = await D.conSesion(ctx, 't22-adjunto@prueba.invalid');
const p = await ctx.newPage();
p.on('pageerror', e => errs.push(e.message));
await p.goto(URL_APP, { waitUntil: 'load' });
await p.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
await quieto(p, 60, 2500);

console.log('\n═══ T22 · preparar operación sin captura ═══');
await p.click('.tabbtn[data-tab="futuros"]'); await quieto(p);
await p.click('#ftNew'); await p.waitForSelector('#edShots', { timeout: 5000 });
await p.fill('#ef_instrument', 'MNQ');
await p.fill('#ef_entry', '21000');
await p.fill('#ef_exit', '21010');
await p.click('#edSave'); await quieto(p, 60, 3000);
const antes = await p.evaluate(() => {
  const t = FUT.trades()[0];
  return t ? { id: t.id, json: JSON.stringify(t), nImg: (t.images || []).length } : null;
});
ok(!!antes && antes.nImg === 0, 'hay una operación guardada sin captura', antes ? antes.id : 'sin trade');
ok(D.e.objetos.size === 0, 'el bucket está vacío');

console.log('\n═══ T22 · la subida falla y no toca la operación ═══');
D.e.falloSubida = 1;
await p.click('#jrTable button[data-act="edit"]');
await p.waitForSelector('#edShots button[data-act="add"]', { timeout: 5000 });
const [fc] = await Promise.all([p.waitForEvent('filechooser'), p.click('#edShots button[data-act="add"]')]);
await fc.setFiles({ name: 'grafico.png', mimeType: 'image/png', buffer: PNG });
await p.waitForFunction(() => {
  const s = document.getElementById('edValidation');
  return s && !s.hidden && /no se pudo subir|sin conexión|Unavailable|subir/i.test(s.textContent || '');
}, null, { timeout: 8000 }).catch(() => null);
const msg = await p.evaluate(() => {
  const s = document.getElementById('edValidation');
  return s && !s.hidden ? s.textContent : '';
});
ok(/no se pudo subir|sin conexión/i.test(msg || ''), 'el editor enseña el error de subida', msg || '(vacío)');
ok(D.e.objetos.size === 0, 'nada quedó en el bucket tras el fallo');
ok(await p.evaluate(() => document.querySelectorAll('#edShots figure.pbimg').length === 0), 'no se pintó una captura fantasma');
const mid = await p.evaluate(() => {
  const t = FUT.trades()[0];
  return t ? { id: t.id, json: JSON.stringify(t), nImg: (t.images || []).length } : null;
});
ok(mid && mid.id === antes.id && mid.json === antes.json, 'la operación en memoria es byte a byte la misma');
ok(await p.evaluate(() => !document.getElementById('edSave').disabled), 'Guardar vuelve a estar disponible para reintentar');

console.log('\n═══ T22 · reintento seguro ═══');
ok(D.e.falloSubida === 0, 'el contador de fallos ya se consumió');
const [fc2] = await Promise.all([p.waitForEvent('filechooser'), p.click('#edShots button[data-act="add"]')]);
await fc2.setFiles({ name: 'grafico.png', mimeType: 'image/png', buffer: PNG });
await p.waitForSelector('#edShots figure.pbimg img', { timeout: 8000 });
ok(D.e.objetos.size === 1, 'el reintento sí subió al bucket', [...D.e.objetos.keys()].join(','));
await p.click('#edSave'); await quieto(p, 60, 3500);
const despues = await p.evaluate(() => {
  const t = FUT.trades()[0];
  return t ? { id: t.id, nImg: (t.images || []).length, imgId: t.images && t.images[0] && t.images[0].id } : null;
});
ok(despues && despues.id === antes.id && despues.nImg === 1, 'la misma operación ahora referencia una captura', JSON.stringify(despues));
ok(despues && [...D.e.objetos.keys()].some(k => k.endsWith('/' + despues.imgId)), 'la referencia apunta al objeto del bucket');

ok(errs.length === 0, 'sin errores de página', errs.length ? errs.join(' | ') : 'ok');
await nav.close();
console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
