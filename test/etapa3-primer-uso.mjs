/* Etapa 3 · primer uso. Un navegador virgen ve dónde se guardan los datos,
   una sola acción primaria en el vacío, y la plantilla de reglas se carga
   de un clic y se borra entera. La cabina sigue aceptando clics. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { nubeDoble } from './nube-doble.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function virgen(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.waitForTimeout(400);
  return { ctx, page, errors };
}

try {
  // Una respuesta lenta no equivale a una cuenta sin reglas.
  const nube = nubeDoble();
  const cloud = await browser.newContext();
  const uid = await nube.conSesion(cloud, 'reglas@ejemplo.invalid');
  nube.siembra(uid, 'credo/r1', { id: 'r1', text: 'Regla guardada', order: 0 });
  let liberar;
  const pausa = new Promise(resolve => { liberar = resolve; });
  await cloud.route(nube.NUBE + '/**', async route => {
    const req = route.request();
    if (req.method() === 'GET' && new URL(req.url()).searchParams.get('coll') === 'eq.credo') await pausa;
    await route.fallback();
  });
  const p = await cloud.newPage();
  try {
    const lectura = p.waitForRequest(req => new URL(req.url()).searchParams.get('coll') === 'eq.credo');
    await p.goto(base, { waitUntil: 'domcontentloaded' });
    await lectura;
    await p.locator('#cabEmptyPrimary').waitFor();
    ok(await p.locator('#cabEmptyPrimary').isDisabled() && await p.locator('#credoSeedEmpty').isDisabled()
      && await p.locator('#credoSave').isDisabled(), 'no se puede reemplazar una lista de reglas todavía en carga');
    liberar();
    await p.waitForFunction(() => document.querySelector('#cabEmptyPrimary').dataset.emptyAct === 'trade');
    ok(await p.locator('#cabEmptyPrimary').isEnabled() && await p.locator('#credoSave').isEnabled()
      && (await p.locator('#credoList').textContent()).trim() === 'Regla guardada',
      'al recibir las reglas se conserva la lista y se habilitan los controles');
  } finally {
    liberar();
    await cloud.close();
  }
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    const { ctx, page, errors } = await virgen(w, h);
    const vista = await page.evaluate(() => {
      const bar = document.getElementById('cuentaBar');
      const empty = document.getElementById('cabEmptyInicio');
      const primary = document.getElementById('cabEmptyPrimary');
      const visibles = [...document.querySelectorAll('#cabEmptyInicio .btn.primary')].filter(b => b.getClientRects().length);
      return {
        barra: !!(bar && !bar.hidden && bar.getClientRects().length),
        barraTxt: bar?.innerText || '',
        empty: !!(empty && !empty.hidden && empty.getClientRects().length),
        copy: document.getElementById('cabEmptyCopy')?.textContent || '',
        primary: primary?.textContent.trim() || '',
        primarias: visibles.length,
        overflow: document.documentElement.scrollWidth > innerWidth + 1,
      };
    });
    ok(vista.barra, `${w}px · la barra de cuenta se ve`);
    ok(/este navegador/i.test(vista.barraTxt + vista.copy), `${w}px · dice que los datos quedan en este navegador`, vista.copy);
    ok(vista.empty && vista.primarias === 1, `${w}px · el vacío de Inicio tiene una sola acción primaria`, JSON.stringify(vista));
    ok(/plantilla de reglas/i.test(vista.primary), `${w}px · la acción primaria carga la plantilla`, vista.primary);
    ok(!vista.overflow, `${w}px · Inicio vacío no desborda`);

    await page.click('#cabEmptyPrimary');
    await page.waitForFunction(() => (document.getElementById('credoList')?.children.length || 0) >= 8);
    const cargadas = await page.locator('#credoList li').count();
    ok(cargadas >= 8, `${w}px · un clic carga la plantilla de reglas`, String(cargadas));

    await page.locator('#credoClearSaved').click();
    await page.locator('#ef_ok').waitFor();
    ok(await page.locator('#credoList li').count() === cargadas, `${w}px · abrir la confirmación conserva las reglas`);
    await page.locator('#edCancel').click();
    ok(await page.locator('#credoList li').count() === cargadas, `${w}px · cancelar conserva las reglas`);
    await page.locator('#credoClearSaved').click();
    await page.locator('#ef_ok').fill('NO');
    await page.locator('#edSave').click();
    ok(await page.locator('#credoList li').count() === cargadas, `${w}px · confirmación inválida conserva las reglas`);
    await page.locator('#ef_ok').fill('BORRAR');
    await page.locator('#edSave').click();
    await page.waitForFunction(() => (document.getElementById('credoList')?.children.length || 0) === 0);
    ok(await page.locator('#credoList li').count() === 0, `${w}px · la plantilla se borra entera`);

    await page.click('.tabbtn[data-tab="futuros"]', { timeout: 5000 });
    const tab = await page.evaluate(() => document.querySelector('.tab.active')?.dataset.tab);
    ok(tab === 'futuros', `${w}px · la cabina acepta clics con el vacío puesto`, tab);
    ok(errors.length === 0, `${w}px · sin errores de aplicación`, errors.join(' | '));
    await ctx.close();
  }
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
