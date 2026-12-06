/* Ocho destinos visibles. Las rutas viejas siguen en el DOM y en el hash,
   y se abren como pestañas de su sección, no como ítems de la barra. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';

const visibles = ['cabina', 'futuros', 'calendario', 'edge', 'estudio', 'cuentas', 'invest', 'ajustes'];
const plegadas = {
  futuros: ['futuros', 'historial', 'diario'],
  edge: ['edge', 'estadisticas', 'correlaciones', 'insights'],
  estudio: ['estudio', 'playbook', 'ideas', 'calc'],
};
const failures = [], jsErrors = [];
const check = (condition, title, extra = '') => {
  console.log('  ' + (condition ? '✅' : '❌') + ' ' + title + (extra ? ' · ' + extra : ''));
  if (!condition) failures.push(title);
};
const server = sirvePublicado();
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = await chromium.launch();
const base = 'http://127.0.0.1:' + server.address().port + '/';
const ir = (page, tab) => page.evaluate(t => document.querySelector('#tabnav .tabbtn[data-tab="' + t + '"]').click(), tab);
try {
  for (const theme of ['light', 'dark']) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    page.on('pageerror', error => jsErrors.push(error.message));
    await page.addInitScript(mode => {
      localStorage.setItem('cabina-appearance:v1', JSON.stringify({mode, accent:'default', custom:'#1d4ed8'}));
      localStorage.setItem('cabina:idioma:v1', mode === 'dark' ? 'en' : 'es');
    }, theme);
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
    const initial = await page.evaluate(() => ({
      routes: [...document.querySelectorAll('#tabnav > .tabbtn[data-tab]')].map(b => b.dataset.tab),
      visible: [...document.querySelectorAll('#tabnav > .tabbtn[data-tab]')].filter(b => getComputedStyle(b).display !== 'none').map(b => b.dataset.tab),
      barHidden: getComputedStyle(document.getElementById('navGroupBar')).display === 'none',
    }));
    check(initial.routes.length === 16 && initial.visible.join(',') === visibles.join(','),
      theme + ': ocho destinos visibles y dieciséis rutas en el DOM', initial.visible.join(','));
    check(initial.barHidden, theme + ': la barra de grupos ya no compite con las ocho secciones');

    for (const [padre, hijos] of Object.entries(plegadas)) {
      for (const tab of hijos) {
        await ir(page, tab);
        await page.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, tab);
        const state = await page.evaluate(() => ({
          padre: document.querySelector('#tabnav .tabbtn.active')?.dataset.tab,
          hash: location.hash.split('?')[0],
          parte: document.querySelector('#sectionNav .section-tab.on')?.dataset.sectionTab,
          partes: [...document.querySelectorAll('#sectionNav [data-section-tab]')].map(b => b.dataset.sectionTab),
        }));
        check(state.padre === padre && state.hash === '#' + tab && state.parte === tab &&
          hijos.every(h => state.partes.includes(h)),
          theme + ': #' + tab + ' abre ' + padre, JSON.stringify(state));
      }
    }
    await page.goto(base + '#edge?parte=insights', { waitUntil: 'load' });
    await page.waitForFunction(() => document.querySelector('.tab.active')?.dataset.tab === 'insights');
    check(await page.evaluate(() => location.hash.split('?')[0] === '#insights' &&
      document.querySelector('#tabnav .tabbtn.active')?.dataset.tab === 'edge'),
      theme + ': #edge?parte=insights queda en Insights');
    await context.close();
  }

  for (const width of [390, 320]) {
    const context = await browser.newContext({ viewport: { width, height: 844 }, isMobile: true, hasTouch: true });
    const page = await context.newPage();
    page.on('pageerror', error => jsErrors.push(error.message));
    await page.goto(base, { waitUntil: 'load' });
    await page.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
    const mobile = await page.evaluate(() => ({
      dock: ['cabina', 'futuros', 'edge', 'calendario'].every(tab => getComputedStyle(document.querySelector('#tabnav .tabbtn[data-tab="' + tab + '"]')).display !== 'none'),
      diarioHidden: getComputedStyle(document.querySelector('#tabnav .tabbtn[data-tab="diario"]')).display === 'none',
      menuItems: [...document.querySelectorAll('[data-mobile-more-tab]')].map(el => el.dataset.mobileMoreTab),
      headings: document.querySelectorAll('.mobile-more-label').length,
      overflow: document.documentElement.scrollWidth > innerWidth + 1,
    }));
    check(mobile.dock && mobile.diarioHidden, width + 'px: el dock es Inicio, Operaciones, Analítica y Calendario');
    check(mobile.menuItems.join(',') === 'cuentas,invest,estudio,ajustes' && mobile.headings === 3,
      width + 'px: Más guarda Cuentas, Inversiones, Estudio y Ajustes', mobile.menuItems.join(','));
    check(!mobile.overflow, width + 'px: no page-wide horizontal overflow');
    await page.evaluate(() => { location.hash = 'historial'; });
    await page.waitForFunction(() => document.querySelector('.tab.active')?.dataset.tab === 'historial');
    const hist = await page.evaluate(() => ({
      padre: document.querySelector('#tabnav .tabbtn.active')?.dataset.tab,
      more: document.getElementById('mobileMoreBtn').classList.contains('active'),
    }));
    check(hist.padre === 'futuros' && !hist.more, width + 'px: #historial vive en Operaciones, no en Más');
    await page.locator('#mobileMoreBtn').click();
    await page.locator('#mobileMoreOv [data-mobile-more-tab="ajustes"]').click();
    await page.waitForFunction(() => location.hash === '#ajustes');
    const aj = await page.evaluate(() => ({
      tab: document.querySelector('#tabnav .tabbtn.active')?.dataset.tab,
      more: document.getElementById('mobileMoreBtn').classList.contains('active'),
      closed: document.getElementById('mobileMoreOv').hidden,
    }));
    check(aj.tab === 'ajustes' && aj.more && aj.closed, width + 'px: Ajustes se abre desde Más y lo deja marcado');
    await context.close();
  }
  check(jsErrors.length === 0, 'no JavaScript runtime errors', jsErrors.join(' | '));
} finally {
  await browser.close();
  await new Promise(resolve => server.close(resolve));
}
console.log('fallos: ' + failures.length);
if (failures.length) process.exit(1);
console.log('PASS navegacion-grupos');
