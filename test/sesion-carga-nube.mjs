import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { nubeDoble } from './nube-doble.mjs';

const server = sirvePublicado();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();

try {
  /* Retraso 4000 con vencimiento simulado 8000, y no 700/1200: con 700 la
     lectura lenta terminaba ANTES del clic en Reintentar (las aserciones
     previas tardan más que eso en máquina cargada) y el reintento lanzaba
     una segunda lectura legítima; la aserción «una sola lectura» medía
     entonces una carrera, no el comportamiento. La lectura tiene que
     seguir en curso al hacer clic y vencer después de responder. */
  for (const [delay, vence, timesOut, hasSettings] of [[4000, 8000, false, false], [4000, 8000, false, true], [2000, 1200, true, true]]) {
    const context = await browser.newContext();
    const cloud = nubeDoble();
    const uid = await cloud.conSesion(context, 'sesion@ejemplo.com');
    if (hasSettings) cloud.siembra(uid, 'settings/main', { accounts: [{ id: 'a1', name: 'Cuenta de prueba' }] });
    cloud.e.retraso['settings/main'] = delay;
    await context.addInitScript(vence => {
      const set = window.setTimeout.bind(window);
      window.setTimeout = (fn, ms, ...args) => set(fn, ms === 30000 ? vence : ms, ...args);
    }, vence);
    const page = await context.newPage();
    await page.goto(origin + '/#cabina');
    const settingsReads = () => cloud.e.pedidas.filter(r => r.m === 'GET' && r.ruta.includes('path=eq.settings%2Fmain')).length;
    const retry = page.locator('[data-ses-act="reintentar-carga"]');
    await retry.waitFor();
    assert.equal(await page.locator('[data-ses-act="iniciar"]').count(), 0);
    assert.equal(await page.locator('[data-ses-act="ver-prep"]').first().isEnabled(), true);
    assert.equal(await page.locator('#preSave').isDisabled(), true);
    assert.equal(await page.locator('#checkList input[id^="chk_"]').first().isDisabled(), true);
    assert.equal(await page.locator('#addCheck').isDisabled(), true);
    assert.equal(await page.locator('#checkList input[data-f="t"]').first().isDisabled(), true);
    assert.equal(await page.locator('#checkList button[data-act="del"]').first().isDisabled(), true);
    assert.equal(await page.locator('#preBanner').isHidden(), true);
    assert.equal(settingsReads(), 1);
    if (timesOut) {
      await page.waitForFunction(() => document.getElementById('sesGuardado')?.textContent === 'sin actualizar'
        && document.getElementById('sesDatos')?.textContent === 'carga demorada');
      assert.equal(await page.locator('[data-ses-act="iniciar"]').count(), 0);
      cloud.e.retraso['settings/main'] = 0;
    }
    await retry.click();
    await page.locator('[data-ses-act="iniciar"]:enabled').waitFor();
    assert.equal(await page.locator('#preSave').isEnabled(), true);
    assert.equal(await page.locator('#checkList input[id^="chk_"]').first().isEnabled(), true);
    assert.equal(await page.locator('#addCheck').isEnabled(), true);
    assert.equal(await page.locator('#checkList input[data-f="t"]').first().isEnabled(), true);
    assert.equal(await page.locator('#checkList button[data-act="del"]').first().isEnabled(), true);
    assert.equal(await page.locator('#checkList button[data-act="up"]').first().isDisabled(), true);
    assert.equal(await page.locator('#checkList button[data-act="down"]').last().isDisabled(), true);
    assert.equal(settingsReads(), timesOut ? 2 : 1);
    assert.deepEqual(await page.evaluate(() => FUT.accounts().map(account => account.name)), hasSettings ? ['Cuenta de prueba'] : []);
    assert.equal(cloud.e.pedidas.filter(r => r.ruta.startsWith('/rest/') && r.m !== 'GET').length, 0);
    console.log(timesOut ? 'Una lectura sin respuesta vence y se recupera con Reintentar carga' : 'Reintentar carga conserva la lectura lenta en curso, configuración ' + (hasSettings ? 'existente' : 'vacía'));
    await context.close();
  }
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
