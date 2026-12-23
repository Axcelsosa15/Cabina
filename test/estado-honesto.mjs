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
  const tira = await page.locator('#jStrip').evaluate(el => el.textContent);
  ok(await page.locator('#jStrip').isVisible() && /Riesgo restante/.test(tira), 'Inicio enseña el riesgo restante antes de iniciar la sesión');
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
  await page.locator('#ef_size').waitFor({ state: 'visible' });
  /* El estilo computado miente: grid-column puede ser «span 2» y el campo
     seguir midiendo una sola columna, porque el cuerpo vive en
     ::details-content. Se compara el ancho real con el de la firma. */
  const columna = () => page.evaluate(() => {
    const ancho = el => Math.round(el.getBoundingClientRect().width);
    return {
      firm: ancho(document.getElementById('ef_firm').closest('.fld')),
      size: ancho(document.getElementById('ef_size').closest('.fld')),
      box: ancho(document.getElementById('edFields')),
    };
  });
  const desk = await columna();
  ok(desk.firm > 80 && Math.abs(desk.size - desk.firm) <= 2,
    '1280px · Más detalles usa la misma columna que la firma', JSON.stringify(desk));
  await page.setViewportSize({ width: 390, height: 844 });
  const movil = await columna();
  ok(movil.firm > 80 && Math.abs(movil.size - movil.firm) <= 2 && movil.size >= movil.box - 48,
    '390px · Más detalles no estrecha ni desborda los campos', JSON.stringify(movil));
  ok(!(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)),
    '390px · el alta abierta no desplaza el documento');
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator('#edCancel').click();

  await page.locator('[data-ses-act="iniciar"]').click();
  await page.waitForFunction(() => /Activa/i.test(document.getElementById('sesEstado')?.textContent || ''));
  const tras = await page.locator('#jStrip').evaluate(el => el.textContent);
  ok(!/LISTA|Sin alertas/.test(tras) && /Sin tope/.test(tras), 'sin pérdida máxima, iniciar no pinta LISTA ni «Sin alertas»', tras.slice(0, 160));

  await page.locator('#tabnav .tabbtn[data-tab="futuros"]').click();
  const protocolo = await page.locator('#ftNew').evaluate(el => {
    const fondo = () => getComputedStyle(el).backgroundColor;
    const tenia = el.classList.contains('gated');
    el.classList.remove('gated');
    const normal = fondo();
    el.classList.add('gated');
    const fuera = fondo();
    el.classList.toggle('gated', tenia);
    return { normal, fuera };
  });
  ok(protocolo.normal !== protocolo.fuera,
    'fuera de protocolo, Registrar no se queda del color de acento', JSON.stringify(protocolo));
  await page.locator('#ftNew').click();
  await page.locator('#ov').waitFor({ state: 'visible' });
  const aviso = await page.locator('#ov .gate').innerText().catch(() => '');
  const cerrado = await page.evaluate(() => {
    const t = document.getElementById('sessionLabel');
    return /cerrado/i.test(t ? t.textContent : '');
  });
  if (cerrado) ok(!/Asia incompleta/i.test(aviso), 'con el mercado cerrado no avisa la pre-sesión de Asia', aviso.slice(0, 180));
  else ok(true, 'el mercado está abierto en esta corrida: el aviso de Asia no aplica');
  await page.goto(base + '#estadisticas', { waitUntil: 'load' });
  await page.waitForFunction(() => document.querySelector('.tab[data-tab="estadisticas"]')?.classList.contains('active'));
  const mapa = await page.evaluate(() => ({
    padre: document.querySelector('#tabnav .tabbtn[data-tab="edge"]')?.classList.contains('active'),
    parte: [...document.querySelectorAll('#sectionNav [data-section-tab]')].map(b => b.dataset.sectionTab),
    on: document.querySelector('#sectionNav .section-tab.on')?.dataset.sectionTab,
    navVisible: [...document.querySelectorAll('#tabnav .tabbtn')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.dataset.tab),
  }));
  ok(mapa.padre && mapa.on === 'estadisticas' && mapa.parte.includes('insights'),
    '#estadisticas abre Analítica en la pestaña Estadísticas', JSON.stringify(mapa));
  ok(mapa.navVisible.length === 8 && !mapa.navVisible.includes('historial') && !mapa.navVisible.includes('calc'),
    'la barra muestra ocho destinos', mapa.navVisible.join(','));
  ok(errors.length === 0, 'cero errores de aplicación', errors.join(' | '));
  await ctx.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
