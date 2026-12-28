/* FASE 3 · KIT DE COMPONENTES Y ESTADOS HONESTOS (plan v2 §9 Fase 3)
   §1 la capa FASE 3 vive en el único <style>: sin hex, sin font-size <11px;
   §2 T2 gated = acción + pastilla separada: el botón dice «Registrar
      operación» a secas y la pastilla hermana lleva el estado; al
      completar la preparación la pastilla desaparece;
   §3 T3 deshabilitado honesto: «Aplicar» de Ajustes deshabilitado se
      mide apagado (opacidad, cursor, sin degradado ni sombra);
   §4 T5 tabla/calendario: columna SEM de 88px, cabeceras de día en
      Plex Condensed a 11px, th de table.t con respiro; en móvil la
      SEM sigue oculta y la rejilla vuelve a 7 columnas;
   §5 T6 guardado en el sitio: al guardar la pre-sesión, el aviso visible
      confirma «Guardado ✓» tras la escritura y el botón conserva su rótulo;
   §6 T6 motion por modalidad: Tab marca html[data-input=keyboard] y
      el ratón lo devuelve a pointer;
   §7 T7 patrones: Ajustes → Apariencia enseña los 18 componentes
      K1–K18 con especímenes reales del kit. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { SEMILLA } from './espera.mjs';
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const ini = html.indexOf('FASE 3 · KIT DE COMPONENTES');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa FASE 3 existe en el último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok((capa.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length === 0, 'sin hex nuevo en la capa F3');
ok([...capa.matchAll(/font-size:\s*([\d.]+)px/g)].every(m => +m[1] >= 11), 'ningún font-size <11px en la capa F3');
for (const regla of ['.gate-pill', '[disabled]', '.vacio', '.skel', '.btn.guardado-ok', '.kit-grid', 'backdrop-filter: none'])
  ok(capa.includes(regla), `la capa F3 define ${regla}`);

/* El guardado no puede destruir hijos del botón de diario (P1). El
   mismo código que ejecuta la app se prueba sin depender de un reloj real. */
{
  const app = readFileSync(join(raiz, 'app.js'), 'utf8');
  const fragmento = app.slice(app.indexOf('  let kitUltimoBoton = null;'), app.indexOf('  /* Modalidad:', app.indexOf('  let kitUltimoBoton = null;')));
  let click, timeout, mensaje = '';
  const classes = new Set();
  const make = (id, childElementCount, textContent) => ({ id, childElementCount, textContent, isConnected: true, disabled: false, classList: { add: x => classes.add(x), remove: x => classes.delete(x) } });
  const toggle = make('jBroke', 2, 'no'), save = make('preSave', 0, 'Guardar pre-sesión');
  const ctx = { state: { day: { date: '2026-12-27' } }, document: { addEventListener: (_, fn) => { click = fn; } }, siSeGuardo: () => {}, sesSel: () => 'asia', preFlash: txt => { mensaje = txt; }, setTimeout: fn => { timeout = fn; return 1; }, clearTimeout: () => {} };
  runInNewContext(fragmento, ctx);
  click({ target: { closest: () => toggle } }); ctx.siSeGuardo('days/2026-12-27');
  ok(toggle.textContent === 'no' && !timeout, 'T6: no reemplaza controles compuestos del journal');
  click({ target: { closest: () => save } }); ctx.siSeGuardo('settings/main');
  ok(save.textContent === 'Guardar pre-sesión', 'T6: no atribuye un guardado de otra colección');
  ctx.siSeGuardo('days/2026-12-27');
  ok(save.textContent === 'Guardado ✓', 'T6: confirma el guardado del día correcto');
  save.textContent = 'Guardar otra sesión'; timeout();
  ok(save.textContent === 'Guardar otra sesión', 'T6: el temporizador respeta un rótulo actualizado');
  // El botón desaparece después de cerrar la pre-sesión, pero el aviso no.
  save.hidden = true;
  click({ target: { closest: () => save } });
  runInNewContext('kitUltimoBoton.confirmacion = "Asia: guardada completa"; kitUltimoBoton.ses = "asia";', ctx);
  click({ target: { closest: () => null } });
  ctx.siSeGuardo('settings/main');
  ok(!mensaje, 'T6: sin confirmar el día no se anuncia guardado visible');
  ctx.siSeGuardo('days/2026-12-27');
  ok(mensaje === 'Guardado ✓ · Asia: guardada completa', 'T6: confirma en el aviso visible aunque el botón se oculte');
}

/* El bloqueo de la puerta no sale de un flag de la semilla: tradeGate()
   frena cuando la pre-sesión está incompleta Y el mercado está abierto
   (con el mercado cerrado enseña la siguiente sesión y no frena). Para
   medir los dos estados sin depender del día en que corra la suite, el
   contexto de §2 congela el reloj en un lunes a las 10:00 ET. */

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();

async function pagina(w, h, view, movil = false) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: movil, isMobile: movil });
  // El escenario es local; la carga de fuentes externas no debe alterar la
  // breve ventana de confirmación de guardado ni introducir esperas de red.
  await ctx.route('**/*', route => {
    const u = route.request().url();
    return u.startsWith(BASE) || /^(data:|blob:)/.test(u) ? route.continue() : route.abort();
  });
  const pag = await ctx.newPage();
  await pag.goto(BASE);
  await pag.evaluate(([s, v]) => {
    localStorage.setItem('cabina-mnq:v1', s);
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ view: v, theme: 'light', mode: 'light' }));
  }, [SEMILLA, view]);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  return [ctx, pag];
}
const irA = async (pag, tab) => {
  await pag.evaluate(t => { location.hash = t; }, tab);
  await pag.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, tab, { timeout: 5000 }).catch(() => {});
  await pag.waitForTimeout(150);
};

/* §2 · gated: acción + pastilla separada */
{
  const ctx = await b.newContext({ viewport: { width: 1440, height: 900 } });
  const pag = await ctx.newPage();
  await pag.clock.install({ time: new Date('2026-12-28T15:00:00.000Z') });
  await pag.clock.resume();
  await pag.goto(BASE);
  await pag.evaluate(s => {
    localStorage.setItem('cabina-mnq:v1', s);
    localStorage.setItem('cabina-appearance:v1', JSON.stringify({ view: 'clasica', theme: 'light', mode: 'light' }));
  }, SEMILLA);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  /* Estado bloqueado: lunes 10:00 ET, ningún paso marcado → la puerta frena. */
  await irA(pag, 'futuros');
  const bloqueado = await pag.evaluate(() => {
    const btn = document.getElementById('ftNew');
    const pill = btn?.parentElement?.querySelector('.gate-pill');
    return { gated: btn?.classList.contains('gated'), texto: btn?.textContent.trim(),
      pill: pill ? pill.textContent.trim() : null, pillVisible: !!pill && getComputedStyle(pill).display !== 'none' };
  });
  ok(bloqueado.gated && bloqueado.texto === 'Registrar operación',
    'T2: el botón gated dice solo la acción', JSON.stringify(bloqueado));
  ok(bloqueado.pillVisible && /completa la preparación/.test(bloqueado.pill || ''),
    'T2: el estado vive en la pastilla separada', bloqueado.pill);
  // El ancho del documento por sí solo no detecta una pestaña recortada
  // dentro del segmento desplazable (Pre-sesión perdía 78 px a 1440).
  for (const width of [390, 768, 1101, 1280, 1440]) {
    await pag.setViewportSize({ width, height: 900 });
    const m = await pag.evaluate(() => {
      const nav = document.getElementById('ftSeg');
      const bar = document.querySelector('.cab-futures-toolbar');
      const pill = document.querySelector('#ftNew + .gate-pill');
      const n = nav.getBoundingClientRect(), b = bar.getBoundingClientRect(), p = pill.getBoundingClientRect();
      return { nav: n.width, scroll: nav.scrollWidth - nav.clientWidth,
        lastClip: Math.max(0, nav.lastElementChild.getBoundingClientRect().right - n.right),
        page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        pillRight: p.right, barRight: b.right, pillWidth: p.width };
    });
    ok(m.nav > 100 && m.scroll <= 1 && m.lastClip <= 1 && m.page <= 1 &&
      m.pillWidth > 0 && m.pillRight <= m.barRight + 1,
      `T2: ${width}px · todas las vistas y el aviso caben completos`, JSON.stringify(m));
  }
  await pag.setViewportSize({ width: 1440, height: 900 });
  /* Desbloqueo: marcar todos los pasos de la pre-sesión en la Cabina. */
  await irA(pag, 'cabina');
  const cajas = pag.locator('input[id^="chk_"]');
  const nCajas = await cajas.count();
  ok(nCajas > 0, 'T2: la pre-sesión trae pasos que marcar', String(nCajas));
  for (let i = 0; i < nCajas; i++) {
    const chk = cajas.nth(i);
    if (!(await chk.isChecked())) await chk.check({ force: true });
  }
  await pag.waitForFunction(() => !document.getElementById('ftNew')?.classList.contains('gated'), null, { timeout: 5000 }).catch(() => {});
  await irA(pag, 'futuros');
  const libre = await pag.evaluate(() => ({
    gated: document.getElementById('ftNew')?.classList.contains('gated'),
    pill: !!document.querySelector('#ftNew')?.parentElement?.querySelector('.gate-pill')
  }));
  ok(!libre.gated && !libre.pill, 'T2: sin bloqueo no hay pastilla ni clase gated', JSON.stringify(libre));
  await ctx.close();
}

/* §3 · deshabilitado honesto */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  await irA(pag, 'ajustes');
  const m = await pag.evaluate(() => {
    const a = document.getElementById('cabAppearanceApply');
    const cs = getComputedStyle(a);
    return { disabled: a.disabled, op: parseFloat(cs.opacity), cursor: cs.cursor,
      bgImg: cs.backgroundImage, shadow: cs.boxShadow };
  });
  ok(m.disabled && m.op <= 0.6 && m.cursor === 'not-allowed' && m.bgImg === 'none',
    'T3: «Aplicar» deshabilitado se ve deshabilitado', JSON.stringify(m));
  await ctx.close();
}

/* §4 · tabla y calendario con respiro */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  await irA(pag, 'futuros');
  const cal = await pag.evaluate(() => {
    const grid = document.getElementById('cal');
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').map(parseFloat);
    const dh = grid.querySelector('.dh');
    const dcs = getComputedStyle(dh);
    const th = document.querySelector('table.t th');
    return { n: cols.length, sem: cols[cols.length - 1], dhFam: dcs.fontFamily, dhSize: parseFloat(dcs.fontSize),
      thPadTop: th ? parseFloat(getComputedStyle(th).paddingTop) : null };
  });
  ok(cal.n === 8 && cal.sem >= 84, 'T5: la columna SEM respira (≥84px)', JSON.stringify(cal));
  ok(/Condensed/.test(cal.dhFam) && cal.dhSize === 11, 'T5: cabeceras de día en Plex Condensed a 11px', `${cal.dhFam} ${cal.dhSize}`);
  ok(cal.thPadTop === null || cal.thPadTop >= 6, 'T5: th de table.t con respiro vertical', String(cal.thPadTop));
  await ctx.close();
  const [ctx2, pag2] = await pagina(390, 844, 'clasica', true);
  await irA(pag2, 'futuros');
  const movil = await pag2.evaluate(() => {
    const grid = document.getElementById('cal');
    const cols = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
    const wk = grid.querySelector('.dh.wk');
    return { cols, wkVisible: !!wk && getComputedStyle(wk).display !== 'none',
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(movil.cols === 7 && !movil.wkVisible && movil.overflow <= 1,
    'T5 móvil: sin SEM y sin desborde, como antes de la fase', JSON.stringify(movil));
  await ctx2.close();
}

/* §5+§6 · guardado en el sitio y modalidad */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  await irA(pag, 'cabina');
  const antes = await pag.evaluate(() => document.getElementById('preSave')?.textContent.trim());
  // Observar ANTES del clic: el estado dura 1,2 s y la llamada de Playwright
  // puede regresar después de ese intervalo. No basta con mirar un fotograma.
  await pag.evaluate(() => {
    const el = document.getElementById('preSaved');
    window.__f3GuardadoVisto = false;
    const observer = new MutationObserver(() => {
      if (el.getClientRects().length && el.textContent.trim().startsWith('Guardado ✓')) {
        window.__f3GuardadoVisto = true;
        observer.disconnect();
      }
    });
    observer.observe(el, { childList: true, characterData: true, subtree: true,
      attributes: true, attributeFilter: ['class'] });
  });
  await pag.click('#preSave');
  const confirmado = await pag.waitForFunction(() => window.__f3GuardadoVisto === true, null, { timeout: 4000 })
    .then(() => true).catch(() => false);
  ok(confirmado, 'T6: el aviso visible confirma en el sitio («Guardado ✓»)', `antes: ${antes}`);
  await pag.waitForFunction(a =>
    document.getElementById('preSave')?.textContent.trim() === a, antes, { timeout: 4000 }).catch(() => {});
  const despues = await pag.evaluate(() => document.getElementById('preSave')?.textContent.trim());
  ok(despues === antes, 'T6: el botón recupera su rótulo', despues);
  await pag.keyboard.press('Tab');
  const kb = await pag.evaluate(() => document.documentElement.dataset.input);
  ok(kb === 'keyboard', 'T6: Tab marca la modalidad de teclado', kb);
  await pag.mouse.click(200, 200);
  const pt = await pag.evaluate(() => document.documentElement.dataset.input);
  ok(pt === 'pointer', 'T6: el puntero marca la modalidad de puntero', pt);
  await ctx.close();
}

/* §7 · vista de patrones */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  await irA(pag, 'ajustes');
  await pag.click('#kitOpen');
  await pag.waitForFunction(() => !document.getElementById('kitPatterns').hidden, null, { timeout: 5000 }).catch(() => {});
  const kit = await pag.evaluate(() => ({
    specs: document.querySelectorAll('#kitPatterns .kit-spec').length,
    etiquetas: [...document.querySelectorAll('#kitPatterns .kit-spec > h4')].map(h => h.textContent.trim().slice(0, 3))
  }));
  ok(kit.specs === 18, 'T7: la vista de patrones documenta los 18 componentes', JSON.stringify(kit.etiquetas));
  await ctx.close();
}

await b.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ fase3-kit todo verde');
process.exit(fallos.length ? 1 : 0);
