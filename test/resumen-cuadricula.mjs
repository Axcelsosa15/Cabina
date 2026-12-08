import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {sirvePublicado} from './publicado.mjs';
import {arrancada} from './espera.mjs';
const server = sirvePublicado();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = 'http://127.0.0.1:' + server.address().port;
const browser = await chromium.launch();
try {
  const context = await browser.newContext({viewport:{width:1500,height:950}});
  await context.route('**/*', route => route.request().url().startsWith(origin) ? route.continue() : route.abort());
  const page = await context.newPage(), errors=[];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto(origin);
  await arrancada(page,null);
  const edit = () => page.locator('#cabCanvasEdit').click();
  const field = (key, value) => page.locator('#cabCanvas-'+key).fill(String(value));
  const place = async (x,y,w,h) => {
    for (const [key,value] of Object.entries({x,y,w,h})) await field(key,value);
    await page.locator('#cabCanvasApply').click();
  };
  const rect = id => page.locator('#'+id).boundingBox();
  /* Con fold cerrado (estado real al cargar), Editar debe abrirlo antes de medir. */
  await page.evaluate(() => { const d = document.getElementById('cabOpsFold'); if (d) d.open = false; });
  await edit();
  assert.equal(await page.evaluate(() => !!document.getElementById('cabOpsFold')?.open), true);
  assert.ok(await page.locator('#panelJournal [data-canvas-drag]').isVisible());
  // En un lienzo guardado el diario y la checklist pueden ser más altos que su caja.
  for (const id of ['panelJournal', 'panelCheck']) {
    await page.locator('#cabCanvasPanel').selectOption(id);
    await field('h', 4);
    await page.locator('#cabCanvasApply').click();
  }
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  await place(1,150,6,8);
  let r=await rect('panelRules');
  assert.ok(r.height >= 400 && r.height <= 420);
  await page.locator('#cabCanvasSave').click();
  const saved=await page.evaluate(()=>JSON.parse(localStorage.getItem('cabina-view-prefs:v1')).pages.cabina.canvas.desktop);
  assert.equal(saved.find(i=>i.id==='panelRules').w,6);
  await page.reload(); await arrancada(page,null);
  const gapBefore = id => page.locator('#' + id).evaluate(target => {
    const top = target.getBoundingClientRect().top;
    const earlier = [...document.querySelectorAll('.cab-canvas > .panel')]
      .filter(panel => panel.getClientRects().length)
      .map(panel => panel.getBoundingClientRect())
      .filter(panel => panel.top < top);
    return top - Math.max(...earlier.map(panel => panel.bottom));
  });
  assert.ok(await gapBefore('panelRules') <= 52, 'las filas vacías no separan los paneles en Inicio');
  const rulesReadingHeight = (await rect('panelRules')).height;
  assert.ok(rulesReadingHeight >= r.height, 'el alto elegido se respeta como mínimo al leer');
  const checkPanelContent = async selector => {
    const control = page.locator(selector);
    const accessible = await control.evaluate(el => {
      const panel = el.closest('.panel'), box = panel.getBoundingClientRect(), target = el.getBoundingClientRect();
      const x = target.left + target.width / 2, y = target.top + target.height / 2;
      return panel.scrollHeight <= panel.clientHeight + 1 && target.top >= box.top && target.bottom <= box.bottom
        && el.contains(document.elementFromPoint(x, y));
    });
    assert.ok(accessible, selector + ' cabe dentro del panel y recibe el clic al desplazar la página');
  };
  await page.locator('#sesPlanDet > summary').click();
  await page.locator('#sesPlanDet [data-ses-act="ver-diario"]').click();
  await checkPanelContent('#jNote');
  const accounts = await rect('panelAccts'), close = await rect('jClose');
  assert.ok(close.y + close.height <= accounts.y, 'Cuentas prop comienza después del cierre de sesión');
  const accountsBody = await page.locator('#panelAccts > .body').boundingBox();
  assert.ok(await page.locator('#accts > .vacio').isVisible());
  assert.ok(accounts.y + accounts.height <= accountsBody.y + accountsBody.height + 2,
    'Cuentas prop vacío se ajusta a su contenido');
  await page.locator('#editToggle').click();
  await page.locator('#addCheck').scrollIntoViewIfNeeded();
  await checkPanelContent('#addCheck');
  const title = await rect('titleEdit'), subtitle = await rect('subEdit');
  const toggle = await rect('sidebarToggle');
  assert.ok(subtitle.y >= title.y + title.height && subtitle.x + subtitle.width <= toggle.x);
  assert.ok(subtitle.y + subtitle.height <= (await page.locator('#tabnav .tabbtn:visible').first().boundingBox()).y);
  await page.locator('#editDone').click();

  await edit();
  assert.equal((await rect('panelRules')).height, r.height, 'el editor recupera las filas guardadas');
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  const occupied=saved.find(i=>i.id==='panelJournal');
  await place(occupied.x+1,occupied.y+1,occupied.w,occupied.h);
  assert.match(await page.locator('#cabCanvasStatus').textContent(),/ocupada/);
  await place(7,150,6,9);
  await page.locator('#cabCanvasCancel').click();
  assert.equal((await rect('panelRules')).height,rulesReadingHeight);
  await edit();
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  await page.locator('#cabCanvasVisible').uncheck();
  assert.equal(await page.locator('#panelRules').isVisible(),false);
  await page.locator('#cabCanvasCancel').click();
  assert.equal(await page.locator('#panelRules').isVisible(),true);

  await edit();
  await page.locator('#panelRules [data-canvas-resize]').scrollIntoViewIfNeeded();
  const handle=await page.locator('#panelRules [data-canvas-resize]').boundingBox();
  await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);
  await page.mouse.down(); await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2+52,{steps:5}); await page.mouse.up();
  assert.equal(Math.round((await rect('panelRules')).height-r.height),52);
  await page.locator('#cabCanvasCancel').click();

  await edit();
  await page.locator('#panelRules [data-canvas-drag]').scrollIntoViewIfNeeded();
  const mover=await page.locator('#panelRules [data-canvas-drag]').boundingBox();
  const beforeMove=await page.locator('#panelRules').evaluate(el=>Number(el.style.gridRowStart));
  await page.mouse.move(mover.x+20,mover.y+15);
  await page.mouse.down();
  await page.mouse.move(mover.x+20,mover.y+119,{steps:6});
  await page.mouse.up();
  assert.equal(await page.locator('#panelRules').evaluate(el=>Number(el.style.gridRowStart)),beforeMove+2);
  await page.locator('#cabCanvasCancel').click();
  await edit();
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  await page.locator('#cabCanvasVisible').uncheck();
  await page.locator('#cabCanvasSave').click();
  assert.ok(await gapBefore('cabCanvasEdit') <= 52, 'un panel oculto al final no deja un hueco antes de Editar');
  await edit();
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  assert.equal(await page.locator('#cabCanvas-y').inputValue(), '150', 'el editor conserva la fila guardada');
  await page.locator('#cabCanvasVisible').check();
  await page.locator('#cabCanvasSave').click();

  await page.locator('#qtSym').fill('MNQ');
  await page.locator('#qtGo').click();
  await page.locator('#ov.open').waitFor();
  assert.equal(await page.locator('#ef_instrument').inputValue(),'MNQ');
  await page.locator('#edCancel').click();

  await page.setViewportSize({width:390,height:850});
  await edit();
  await page.locator('#cabCanvasPanel').selectOption('panelRules');
  await place(1,150,4,9);
  await page.locator('#cabCanvasSave').click();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const profiles=await page.evaluate(()=>JSON.parse(localStorage.getItem('cabina-view-prefs:v1')).pages.cabina.canvas);
  assert.equal(profiles.mobile.find(i=>i.id==='panelRules').w,4);
  assert.ok(await gapBefore('panelRules') <= 52, 'las filas vacías tampoco abren huecos en móvil');
  assert.deepEqual(profiles.desktop,saved);
  await page.setViewportSize({width:1500,height:950});
  assert.equal((await rect('panelRules')).height,rulesReadingHeight);
  await page.evaluate(() => {
    const prefs = JSON.parse(localStorage.getItem('cabina-view-prefs:v1'));
    prefs.pages.cabina.canvas.desktop[0] = null;
    localStorage.setItem('cabina-view-prefs:v1', JSON.stringify(prefs));
  });
  await page.reload(); await arrancada(page,null);
  assert.equal(await page.locator('.cab-canvas').count(),0);
  assert.equal(await page.locator('#panelJournal').isVisible(),true);
  assert.deepEqual(errors,[]);
  console.log('PASS posiciones, tamaños, colisiones, cancelar, recarga, resize real y perfiles móvil/escritorio');
  await context.close();
} finally {
  await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
