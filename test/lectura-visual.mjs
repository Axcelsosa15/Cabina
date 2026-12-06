/* La tabla del journal partía los nombres a media palabra y la fila medía
   casi 100px. La curva de analítica repetía la misma etiqueta de eje cuando
   el recorrido era de unos cientos de dólares sobre un saldo de cinco cifras.
   Esto mide esas dos lecturas, el tono de la curva y que el aviso de demo
   no se coma el primer pantallazo del teléfono. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

const server = sirvePublicado();
await new Promise(r => server.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${server.address().port}/`;
const browser = await chromium.launch();

async function demo(width, height) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: 'reduce' });
  await ctx.addInitScript(() => {
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ mode: 'light', accent: 'default' }));
    localStorage.setItem('cabina:bienvenida:v1', '1');
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(base, { waitUntil: 'load' });
  await page.waitForFunction(() => typeof window.FUT !== 'undefined');
  await page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="ajustes"]').click());
  await page.locator('#settingsTabPrefs').click();
  await page.locator('#demoToggle').click();
  await page.locator('#settingsDemoEnter').click();
  await page.waitForFunction(() => document.body.classList.contains('demo'));
  return { ctx, page, errors };
}

try {
  const desk = await demo(1440, 900);
  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await desk.page.locator('#ftSeg [data-v="diario"]').click();
  await desk.page.locator('#jrTable tbody tr[data-id]').first().waitFor();
  const fila = await desk.page.locator('#jrTable tbody tr[data-id]').first().evaluate(tr => {
    const cuenta = [...tr.children].find(td => (td.textContent || '').includes('Evaluación') || (td.textContent || '').includes('Fondeada'));
    const cs = cuenta ? getComputedStyle(cuenta) : null;
    const rect = tr.getBoundingClientRect();
    return {
      alto: rect.height,
      cuenta: cuenta ? cuenta.textContent.replace(/\s+/g, ' ').trim() : '',
      wrap: cs ? cs.overflowWrap : '',
      white: cs ? cs.whiteSpace : '',
      lineasCuenta: cuenta ? cuenta.getClientRects().length : 0,
    };
  });
  ok(fila.alto > 0 && fila.alto <= 72, '1440px · la fila del journal cabe en una línea de lectura', JSON.stringify(fila));
  ok(fila.wrap === 'normal' && fila.white === 'nowrap', '1440px · la cuenta no parte palabras', JSON.stringify(fila));
  ok(!await desk.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    '1440px · el documento no se desplaza en horizontal');
  await desk.page.locator('#ftSeg [data-v="resumen"]').click();
  await desk.page.locator('#eqChart .s1').waitFor();
  const eq = await desk.page.locator('#eqChart .s1').evaluate(el => ({
    up: el.classList.contains('up'),
    down: el.classList.contains('down'),
    stroke: getComputedStyle(el).stroke,
    positive: getComputedStyle(document.documentElement).getPropertyValue('--positive').trim(),
  }));
  ok(eq.up !== eq.down && (eq.up || eq.down), 'la curva de equity del resumen lleva el tono del resultado', JSON.stringify(eq));
  const positivo = eq.positive;
  const strokeEs = await desk.page.evaluate(color => {
    const probe = document.createElement('span');
    probe.style.color = color;
    document.body.appendChild(probe);
    const rgb = getComputedStyle(probe).color;
    probe.remove();
    return rgb;
  }, positivo);
  ok(eq.stroke === strokeEs, 'una curva en positivo se pinta con --positive', eq.stroke + ' vs ' + strokeEs);

  await desk.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="edge"]').click());
  await desk.page.locator('#mxChart .s1').waitFor();
  const eje = await desk.page.locator('#mxChart .grid text').evaluateAll(ns => ns.map(n => n.textContent.trim()).filter(Boolean));
  const unicos = new Set(eje);
  ok(eje.length >= 3 && unicos.size === eje.length, 'el eje de analítica no repite etiquetas', eje.join(' | '));
  ok(desk.errors.length === 0, 'cero errores de aplicación en escritorio', desk.errors.join(' | '));
  await desk.ctx.close();

  const movil = await demo(390, 844);
  const demoH = await movil.page.locator('#demoBar').evaluate(el => el.getBoundingClientRect().height);
  const texto = await movil.page.locator('#demoBar span').textContent();
  ok(demoH > 0 && demoH <= 64, '390px · el aviso de demo cabe en una fila', String(Math.round(demoH)));
  ok((texto || '').includes('no se guardan'), '390px · el aviso de demo conserva el texto completo', texto);
  ok(!await movil.page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1),
    '390px · el documento no se desplaza en horizontal');
  await movil.page.evaluate(() => document.querySelector('#tabnav .tabbtn[data-tab="futuros"]').click());
  await movil.page.locator('#ftSeg [data-v="diario"]').click();
  const ficha = await movil.page.locator('#jrTable tbody tr[data-id]').first().evaluate(tr => ({
    alto: tr.getBoundingClientRect().height,
    etiquetas: [...tr.children].filter(td => td.dataset.label).length,
  }));
  ok(ficha.alto > 80 && ficha.etiquetas >= 8, '390px · la operación se lee como ficha, con el nombre de cada dato', JSON.stringify(ficha));
  ok(movil.errors.length === 0, 'cero errores de aplicación en el teléfono', movil.errors.join(' | '));
  await movil.ctx.close();
} finally {
  await browser.close();
  await new Promise(r => server.close(r));
}
if (fallos.length) { console.error('fallos: ' + fallos.length); process.exitCode = 1; }
