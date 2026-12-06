/* Estado que no se contradice, alta de cuenta en orden, y domingo sin Asia.

   Lo que se vio en un domingo con datos de prueba: la tira decía LISTA en
   verde mientras la barra decía que faltaba la pérdida máxima; el alta
   numeraba 01, 02, 04, 03; y registrar avisaba «Pre-sesión de Asia
   incompleta» con el mercado cerrado. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => localStorage.setItem('cabina:bienvenida:v1', '1'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.evaluate(() => { const d = document.getElementById('cabOpsFold'); if (d) d.open = true; });
  const tira = await page.locator('#jStrip').innerText();
  const barra = await page.locator('#sesMotivo').innerText();
  const incompleta = /incompleto|Falta:/i.test(barra);
  ok(!(incompleta && /LISTA/.test(tira)), 'si la barra dice que faltan datos, la tira no dice LISTA', tira.split('\n').slice(0, 8).join(' | '));
  ok(!/lista lista/i.test(await page.locator('#goText').innerText()), 'el permiso no dice «lista lista»');

  await page.locator('#addAcct').click();
  await page.locator('#ov').waitFor({ state: 'visible' });
  const nums = await page.locator('#edFields .edsec-n').allTextContents();
  ok(nums.join(',') === '01,02,03,04', 'el alta numera 01, 02, 03, 04 en ese orden', nums.join(','));
  ok(await page.locator('#ef_name').isVisible() && !(await page.locator('details.ed-more').evaluate(d => d.open)),
    'una cuenta nueva enseña el nombre y deja el resto en Más detalles');
  await page.locator('details.ed-more > summary').click();
  const rejilla = await page.locator('details.ed-more').evaluate(el => {
    const cs = getComputedStyle(el);
    const campo = el.querySelector('#ef_size');
    return {
      display: cs.display,
      columnas: cs.gridTemplateColumns.split(' ').length,
      span: campo ? getComputedStyle(campo.closest('.fld')).gridColumnStart : '',
    };
  });
  ok(rejilla.display === 'grid' && rejilla.columnas === 6 && rejilla.span === 'span 2',
    'Más detalles abierto conserva la rejilla de seis columnas', JSON.stringify(rejilla));
  await page.locator('#edCancel').click();

  await page.locator('[data-ses-act="iniciar"]').click();
  await page.waitForFunction(() => /Activa/i.test(document.getElementById('sesEstado')?.textContent || ''));
  ok(!/INCOMPLETA/.test(await page.locator('#jStrip').innerText()),
    'al iniciar la sesión, la tira deja de decir INCOMPLETA');

  await page.locator('#tabnav .tabbtn[data-tab="futuros"]').click();
  await page.locator('#ftNew').click();
  await page.locator('#ov').waitFor({ state: 'visible' });
  const aviso = await page.locator('#ov .gate').innerText().catch(() => '');
  const cerrado = await page.evaluate(() => {
    const t = document.getElementById('sessionLabel');
    return /cerrado/i.test(t ? t.textContent : '');
  });
  if (cerrado) ok(!/Asia incompleta/i.test(aviso), 'con el mercado cerrado no avisa la pre-sesión de Asia', aviso.slice(0, 180));
  else ok(true, 'el mercado está abierto en esta corrida: el aviso de Asia no aplica');
  ok(errors.length === 0, 'cero errores de aplicación', errors.join(' | '));
  await ctx.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
