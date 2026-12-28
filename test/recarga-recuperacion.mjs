/* REGRESIÓN CRÍTICA: una recarga NO vacía el journal ni autoriza
   escrituras sobre configuración todavía no hidratada.
   Usa el doble de Supabase, nunca toca datos reales. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { nubeDoble } from './nube-doble.mjs';

const fallos = [];
const ok = (cond, label) => {
  console.log('  ' + (cond ? '✅ ' : '❌ ') + label);
  if (!cond) fallos.push(label);
};
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const srv = sirvePublicado(readFileSync(join(raiz, 'index.html')));
await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
const BASE = 'http://127.0.0.1:' + srv.address().port + '/';
const nav = await chromium.launch();
const ctx = await nav.newContext();
// Este escenario prueba las lecturas del doble. Las fuentes y demás recursos
// externos no deben retrasar el arranque y alterar el orden de la prueba.
await ctx.route('**/*', route => {
  const url = route.request().url();
  return url.startsWith(BASE) || /^(data:|blob:)/.test(url) ? route.continue() : route.abort();
});
const d = nubeDoble();
const uid = await d.conSesion(ctx, 'recarga-segura@ejemplo.invalid');
const initialSettings = {
  meta: { title: 'CUENTA RECUPERABLE', acct: 'cta1' },
  accounts: [{ id: 'cta1', name: 'Cuenta real', firm: 'Firma', kind: 'evaluacion', size: 25000, dd: 1000 }],
  updatedAt: Date.now() - 5000
};
d.siembra(uid, 'settings/main', initialSettings);
d.siembra(uid, 'trades/t_real', {
  id: 't_real', type: 'futuros', accountId: 'cta1', date: '2026-10-30',
  time: '10:00', instrument: 'MNQ', direction: 'long', qty: 1,
  entry: 20200, exit: 20220, pnl: 40, updatedAt: Date.now() - 5000
});
// Una compuerta explícita, no un retraso de reloj: la lectura tiene que seguir
// pendiente mientras inspeccionamos la UI y simulamos el intento de escritura.
let liberarSettings;
const settingsPendiente = new Promise(resolve => { liberarSettings = resolve; });
let settingsBloqueados = 0;
await ctx.route('**/rest/v1/cabina_docs?**', async route => {
  const req = route.request();
  if (req.method() === 'GET' && new URL(req.url()).searchParams.get('path') === 'eq.settings/main') {
    settingsBloqueados++;
    await settingsPendiente;
  }
  await route.fallback();
});
const p = await ctx.newPage();
const errors = [];
p.on('pageerror', e => errors.push(e.message));

try {
  const lecturaSettings = p.waitForRequest(req => req.method() === 'GET' &&
    new URL(req.url()).searchParams.get('path') === 'eq.settings/main');
  await p.goto(BASE, { waitUntil: 'domcontentloaded' });
  await lecturaSettings;
  await p.waitForFunction(() => window.FUT && typeof FUT.createAccount === 'function');
  const temprano = await p.evaluate(() => ({
    label: document.getElementById('saveState').textContent.trim(),
    cuentas: FUT.accounts().length
  }));
  ok(temprano.label === 'cargando datos' && temprano.cuentas === 0,
    'no anuncia sincronización ni muestra cuentas antes de recibir settings');

  const intento = await p.evaluate(() =>
    FUT.createAccount({ id: 'phantom_on_reload', name: 'NO PERSISTIR', firm: 'test', size: 25000 }));
  const ficticio = await p.evaluate(() => FUT.accounts().some(a => a.id === 'phantom_on_reload'));
  ok(intento === null && !ficticio, 'no permite crear una cuenta en memoria antes de hidratarse');

  ok(settingsBloqueados > 0, 'la lectura de settings sigue realmente retenida');
  liberarSettings();

  const llena = async () => {
    await p.waitForFunction(() =>
      FUT.accounts().some(a => a.id === 'cta1') &&
      FUT.trades().some(t => t.id === 't_real') &&
      document.getElementById('saveState').textContent.trim() === 'sincronizado',
      null, { timeout: 12000 });
  };
  await llena();
  ok(d.e.filas.has(uid + '|settings/main') && d.e.filas.has(uid + '|trades/t_real'),
    'recupera configuración y operaciones reales del usuario');

  for (let i = 0; i < 2; i++) {
    await p.reload({ waitUntil: 'load' });
    await llena();
    const data = await p.evaluate(() => ({ acc: FUT.accounts().map(a => a.id), tr: FUT.trades().map(t => t.id) }));
    ok(data.acc.length === 1 && data.acc[0] === 'cta1' && data.tr.length === 1 && data.tr[0] === 't_real',
      'recarga ' + (i + 1) + ' conserva exactamente los datos de la nube');
  }
  ok(JSON.stringify(d.e.filas.get(uid + '|settings/main').data) === JSON.stringify(initialSettings),
    'nunca publica el intento prematuro ni modifica la configuración original');
  const mutaciones = d.e.pedidas.filter(r => (r.ruta.startsWith('/rest/') || r.ruta.startsWith('/storage/')) && ['POST','PATCH','DELETE'].includes(r.m));
  ok(mutaciones.length === 0, 'recargar sin editar nunca escribe, reemplaza ni borra documentos');
  ok(errors.length === 0, 'sin errores JavaScript de página');
} finally {
  liberarSettings();
  await nav.close();
  await new Promise(resolve => srv.close(resolve));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exit(1); }
console.log('OK recarga-recuperacion');
