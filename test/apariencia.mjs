/* Apariencia persistente · tema antes de la primera pintura.
   Ejecuta la app real publicada con Chromium aislado; no usa cuenta Supabase. */
import { chromium } from 'playwright';
import { quieto } from './espera.mjs';
import { sirvePublicado } from './publicado.mjs';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(root, 'index.html'), 'utf8');
const fails = [];
const check = (cond, title, detail = '') => {
  console.log(`  ${cond ? '✅' : '❌'} ${title}${detail ? '   ' + detail : ''}`);
  if (!cond) fails.push(title);
};
check(html.indexOf('<script src="./appearance.js">') > 0
  && html.indexOf('<script src="./appearance.js">') < html.indexOf('<style'),
  'appearance.js carga antes del primer CSS');
check((html.match(/<style\b/g) || []).length === 1,
  'un solo bloque CSS (Fase 1: sistema visual único consolidado)');
check(html.lastIndexOf('</style>') < html.indexOf('</head>'),
  'todas las hojas quedan en head, antes del contenido');
check(/@scope\s*\(html:not\(\[data-cabina-theme="dark"\]\)\)/.test(html),
  'la capa clara no tapa el tema oscuro');

const server = sirvePublicado(html);
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    // En recarga, no reescribir el valor que acaba de guardar el usuario.
    if (!localStorage.getItem('cabina-appearance:v1')) {
      localStorage.setItem('cabina-appearance:v1', JSON.stringify({
        mode: 'dark', accent: 'default', custom: '#ff0088'
      }));
    }
  });
  const page = await ctx.newPage();
  const jsErrors = [];
  page.on('pageerror', e => jsErrors.push(e.message));

  // The bootstrap executes in head; dark is already chosen at DOMContentLoaded.
  await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
  let state = await page.evaluate(() => ({
    mode: document.documentElement.dataset.cabinaTheme,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    docBg: getComputedStyle(document.body).backgroundColor,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim()
  }));
  check(state.mode === 'dark', 'tema oscuro elegido en primer DOMContentLoaded', JSON.stringify(state));
  check(state.bg.toLowerCase() === '#0b0e13' && state.docBg === 'rgb(11, 14, 19)',
    'no aparece el tema claro al abrir en oscuro', JSON.stringify(state));

  await page.locator('.tabbtn[data-tab="ajustes"]').click();
  await quieto(page);
  const mode = page.locator('#cabAppearanceMode');
  const accent = page.locator('#cabAppearanceAccent');
  check(await mode.inputValue() === 'dark', 'Ajustes refleja la preferencia guardada');

  await mode.selectOption('light');
  await page.locator('#cabAppearanceApply').click();
  state = await page.evaluate(() => ({
    mode: document.documentElement.dataset.cabinaTheme,
    bg: getComputedStyle(document.documentElement).getPropertyValue('--bg').trim(),
    surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim()
  }));
  check(state.mode === 'light' && state.bg.toLowerCase() === '#faf8f4' && state.surface.toLowerCase() === '#ffffff',
    'cambiar a claro aplica el papel cálido Bitácora', JSON.stringify(state));

  const bitacora = await page.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const g = k => cs.getPropertyValue(k).trim().toLowerCase();
    return {
      positive: g('--positive'), negative: g('--negative'),
      surface2: g('--surface-2'), line: g('--line'),
      font: g('--font-ui'), accent: g('--accent'),
      green: g('--bitacora-green'), red: g('--bitacora-red')
    };
  });
  check(bitacora.positive === '#157659' && bitacora.negative === '#c93e3b',
    'P&L claro usa vecinos AA del verde/coral Bitácora', JSON.stringify(bitacora));
  check(bitacora.surface2 === '#f7f6f2' && bitacora.line === '#e7e4dc',
    'superficies y bordes claros son cálidos', JSON.stringify(bitacora));
  check(/ibm plex sans/i.test(bitacora.font) && !/geist/i.test(bitacora.font),
    'IBM Plex Sans es la fuente efectiva en claro (F1: excepción Geist eliminada)', bitacora.font);
  check(bitacora.green === '#16915b' && bitacora.red === '#d6483b',
    'tokens --bitacora-* conservan la marca exacta', JSON.stringify(bitacora));
  check(/^#1[0-9a-f]{5}$/i.test(bitacora.accent),
    'acento calma por defecto es verde Bitácora (o AA-ajustado)', bitacora.accent);

  await page.locator('#appearanceAdvanced summary').click();
  await accent.selectOption('violet');
  await page.locator('#cabAppearanceApply').click();
  const newAccent = await page.evaluate(() => getComputedStyle(document.documentElement)
    .getPropertyValue('--accent').trim());
  check(newAccent.toLowerCase() === '#6d28d9', 'color violeta efectivo', newAccent);

  const serie = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<svg class="chart"><path class="s1"></path><path class="a1"></path><circle class="end"></circle></svg><div class="legend"><span><i></i>Balance</span><span><i class="d"></i>Aportado</span></div><span id="serieInfo"></span>';
    document.body.appendChild(host);
    host.querySelector('#serieInfo').style.color = 'var(--info)';
    const cs = sel => getComputedStyle(host.querySelector(sel));
    const out = {
      info: getComputedStyle(host.querySelector('#serieInfo')).color,
      s1: cs('.s1').stroke,
      a1: cs('.a1').fill,
      end: cs('.end').fill,
      legend: cs('.legend i').borderTopColor,
      dash: cs('.legend i.d').borderTopColor
    };
    host.remove();
    return out;
  });
  check(serie.s1 === serie.info && serie.a1 === serie.info && serie.end === serie.info && serie.legend === serie.info && serie.dash !== serie.info,
    'con acento violeta la serie clara sigue a --info en línea, área, extremo y leyenda', JSON.stringify(serie));

  await mode.selectOption('dark');
  await accent.selectOption('custom');
  check(await page.locator('#cabAppearanceCustomField').isVisible(),
    'el color personalizado aparece sólo en modo custom');
  await page.locator('#cabAppearanceCustom').fill('#000000');
  await page.locator('#cabAppearanceApply').click();
  const custom = await page.evaluate(() => ({
    color: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    mode: document.documentElement.dataset.cabinaTheme
  }));
  check(custom.mode === 'dark' && custom.color.toLowerCase() !== '#000000',
    'color demasiado oscuro ajustado para contraste', JSON.stringify(custom));

  const serieOscura = await page.evaluate(() => {
    const host = document.createElement('div');
    host.innerHTML = '<svg class="chart"><path class="a1"></path></svg><div class="legend"><i></i></div><span id="serieAccent"></span>';
    document.body.appendChild(host);
    host.querySelector('#serieAccent').style.color = 'var(--accent)';
    const accent = getComputedStyle(host.querySelector('#serieAccent')).color;
    const out = {
      accent,
      a1: getComputedStyle(host.querySelector('.a1')).fill,
      legend: getComputedStyle(host.querySelector('.legend i')).borderTopColor
    };
    host.remove();
    return out;
  });
  check(serieOscura.a1 === serieOscura.accent && serieOscura.legend === serieOscura.accent,
    'en oscuro el área y la leyenda siguen al acento, no al azul de la capa clara', JSON.stringify(serieOscura));

  await page.reload({ waitUntil: 'domcontentloaded' });
  const persisted = await page.evaluate(() => ({
    mode: document.documentElement.dataset.cabinaTheme,
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    storage: JSON.parse(localStorage.getItem('cabina-appearance:v1') || '{}')
  }));
  check(persisted.mode === 'dark' && persisted.storage.mode === 'dark' && persisted.storage.accent === 'custom',
    'persistencia de tema y color antes de inicializar la app', JSON.stringify(persisted));

  await page.locator('.tabbtn[data-tab="ajustes"]').click();
  await page.locator('#cabAppearanceReset').click();
  await page.locator('#cabAppearanceApply').click();
  const reset = await page.evaluate(() => ({
    mode: document.documentElement.dataset.cabinaTheme,
    storage: JSON.parse(localStorage.getItem('cabina-appearance:v1') || '{}')
  }));
  check(reset.mode === 'light' && reset.storage.mode === 'light' && reset.storage.accent === 'default',
    'restaurar apariencia no toca datos financieros');

  check(jsErrors.length === 0, 'cero errores JS', jsErrors.join(' | '));
  await ctx.close();

  const system = await browser.newContext({ colorScheme: 'dark', viewport: { width: 390, height: 844 } });
  await system.addInitScript(() => localStorage.setItem('cabina-appearance:v1',
    JSON.stringify({ mode: 'system', accent: 'default', custom: '#1d4ed8' })));
  const mobile = await system.newPage();
  await mobile.goto(origin, { waitUntil: 'domcontentloaded' });
  check(await mobile.evaluate(() => document.documentElement.dataset.cabinaTheme) === 'dark',
    'modo automático detecta dark del dispositivo en móvil');
  await mobile.emulateMedia({ colorScheme: 'light' });
  await mobile.waitForFunction(() => document.documentElement.dataset.cabinaTheme === 'light');
  check(await mobile.evaluate(() => document.documentElement.dataset.cabinaTheme) === 'light',
    'cambio del sistema se aplica sin recargar');
  await mobile.goto(origin + '/#ajustes');
  await mobile.waitForFunction(() => window.CabinaAppearance && window.FUT);
  await mobile.locator('#appearanceAdvanced summary').click();
  await mobile.locator('#cabAppearanceText').selectOption('large');
  await mobile.locator('#cabAppearanceFont').selectOption('serif');
  await mobile.locator('#cabAppearanceApply').click();
  for (const width of [390,1280]) {
    await mobile.setViewportSize({width,height:900});
    const fonts = await mobile.evaluate(() => ({body:parseFloat(getComputedStyle(document.body).fontSize),
      field:getComputedStyle(document.getElementById('qtSym')).fontFamily,
      overflow:document.documentElement.scrollWidth > innerWidth + 1}));
    check(fonts.body >= 16 && /Georgia/.test(fonts.field) && !fonts.overflow,
      width + 'px: texto grande y fuente elegida se aplican al formulario compartido', JSON.stringify(fonts));
  }
  await system.close();
} finally {
  await browser.close();
  server.close();
}
console.log(`fallos: ${fails.length}`);
if (fails.length) process.exit(1);
console.log('PASS apariencia: tema persistente, primera pintura y contrastes de controles');
