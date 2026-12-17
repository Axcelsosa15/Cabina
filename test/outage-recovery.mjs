/* INCIDENTE REAL: PGRST002/503 dejó Cabina sin trades pese a existir en DB.
   No llamar vacío a un fallo de lectura; repoblar al recuperarse la API. */
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { runInNewContext } from 'node:vm';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { nubeDoble } from './nube-doble.mjs';

const failed = [];
const check = (cond, name) => {
  console.log('  ' + (cond ? '✅ ' : '❌ ') + name);
  if (!cond) failed.push(name);
};
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Deterministic regression of the actual subscription adapter. No production data or clock sleeps.
const app = readFileSync(join(root, 'app.js'), 'utf8');
const adapterStart = app.indexOf('  function almacen(be) {');
const adapterEnd = app.indexOf('  /* ═══════════════ LA COLA DURABLE', adapterStart);
assert.ok(adapterStart >= 0 && adapterEnd > adapterStart);
let now = 100000, broken = true;
const calls = new Map(), received = new Map();
const db = runInNewContext(app.slice(adapterStart, adapterEnd) + '\nalmacen;', {
  Date: { now: () => now },
  clone: d => JSON.parse(JSON.stringify(d)),
  motivoDb: e => e.code,
  setStoreLabel: () => {},
})({
  leeDoc: p => {
    calls.set(p, (calls.get(p) || 0) + 1);
    if (p !== 'healthy/one' && broken) throw { code: 'PGRST002', status: 503 };
    return { path: p };
  }
});
for (const p of ['settings/main', 'days/today', 'healthy/one']) db.doc(p).onSnapshot(snap => received.set(p, snap.data()));
assert.equal(db.salud().motivo, 'PGRST002', 'identical service errors are displayed once');
assert.equal(received.size, 1, 'failed reads do not emit empty documents');
for (now of [120000, 140000, 160000]) db.refresca();
assert.equal(calls.get('settings/main'), 3, 'third failure delays the next automatic retry');
assert.equal(calls.get('days/today'), 3);
assert.equal(calls.get('healthy/one'), 4, 'a healthy subscription keeps its normal refresh interval');
assert.equal(db.salud().fallos, 6);
now = 180000;
db.refresca();
assert.equal(calls.get('settings/main'), 4, 'retry resumes after backoff');
broken = false;
now++;
db.refresca(true);
assert.equal(db.salud().fallos, 0, 'explicit recovery bypasses the delay');
assert.equal(received.size, 3);
now += 20000;
db.refresca();
assert.equal(calls.get('settings/main'), 6, 'success resets the backoff');
console.log('OK deterministic retry backoff');
const srv = sirvePublicado(readFileSync(join(root,'index.html')));
await new Promise(resolve => srv.listen(0,'127.0.0.1',resolve));
const base = 'http://127.0.0.1:' + srv.address().port + '/';
const browser = await chromium.launch();
const ctx = await browser.newContext();
const remote = nubeDoble();
const uid = await remote.conSesion(ctx, 'incidente-503@ejemplo.invalid');
remote.siembra(uid,'settings/main', { meta:{title:'Mi cuenta'},accounts:[{id:'prop25',name:'Cuenta de prueba 25K'}],updatedAt:1000 });
const expected = ['t1','t2','t3','t4','t5','t6'];
for (const [i,id] of expected.entries()) remote.siembra(uid, 'trades/' + id, {
  id, type:'futuros', accountId:'prop25', date:'2026-10-'+(25+i),
  instrument:'MNQ',qty:1,entry:20000,exit:20010,pnl:20,updatedAt:1000+i
});
remote.e.lecturasRotas = 'trades';
const page = await ctx.newPage();
await page.clock.install();
const errors=[];
page.on('pageerror', e=>errors.push(e.message));
try {
  await page.goto(base, {waitUntil:'load'});
  await page.waitForFunction(()=>window.FUT && typeof FUT.trades==='function');
  await page.waitForFunction(()=>/cargando datos|sin actualizar/i.test(document.getElementById('saveState').textContent),null,{timeout:10000});
  const initial = await page.evaluate(()=>({label:document.getElementById('saveState').textContent,seen:FUT.trades().length}));
  check(!/sincronizado/i.test(initial.label), '503 no anuncia nube sincronizada');
  check(initial.seen === 0, 'aún no llegaron registros; no se fabrican operaciones');
  check(expected.every(id=>remote.e.filas.has(uid+'|trades/'+id)),'las seis operaciones siguen en el servidor');
  remote.e.lecturasRotas = '';
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await page.waitForFunction(()=>FUT.trades().length===6 && /sincronizado/i.test(document.getElementById('saveState').textContent),null,{timeout:15000});
  check((await page.evaluate(()=>FUT.trades().map(x=>x.id))).sort().join(',')===expected.join(','),'las seis operaciones reaparecen tras restablecer lectura');
  await page.reload({waitUntil:'load'});
  await page.waitForFunction(()=>window.FUT && FUT.trades().length===6,null,{timeout:15000});
  check((await page.evaluate(()=>FUT.trades().length))===6,'recargar nuevamente conserva los seis trades');
  // Supabase can restart while the browser itself remains online. No native
  // online event arrives on recovery; the visible-tab refresh must find it.
  remote.e.caida = true;
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await page.waitForFunction(() => /sin conexión/i.test(document.getElementById('saveState').textContent), null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => navigator.onLine), true);
  remote.e.caida = false;
  await page.clock.fastForward(30000);
  await page.waitForFunction(() => FUT.trades().length === 6 && /sincronizado/i.test(document.getElementById('saveState').textContent), null, { timeout: 15000 });
  assert.equal(await page.evaluate(() => FUT.trades().length), 6);
  console.log('OK recovery without online event');
  check(errors.length===0,'sin errores JavaScript');
} finally {
  await browser.close();
  await new Promise(resolve=>srv.close(resolve));
}
if (failed.length) { console.error('fallos: '+failed.length); process.exit(1); }
console.log('OK outage-recovery');
