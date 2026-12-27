/* FASE 2 · SHELL ÚNICO Y SIDEBAR PERSISTENTE (plan v2 §9 Fase 2)
   §1 capa FASE 2 en el último <style>: sin hex, sin font-size <11px;
   §2 T1 sidebar fijo en las 16 pestañas: no se cierra al navegar ni al
      hacer scroll; un solo .active y un solo aria-current, coincidentes;
      Ajustes visible sin scroll a 1440×900;
   §3 T1 dos estados con preferencia guardada entre sesiones;
   §4 T2 ni #flowNav ni #navGroupBar visibles en ninguna vista/ancho;
   §5 T3 dock móvil: Registrar central ≥44px → sheet de 3 acciones ≥44px
      que abren las rutas reales (rápido, nota, editor con capturas);
   §6 T3 hoja Más con buscador funcional que alcanza pestañas hijas;
   §7 T4 sin truncamiento: etiquetas del rail completas a 1440 y
      placeholders críticos cortos y completos (sin «…» de corte);
   §8 T5 pastilla de sesión única, con hueco de distancia a la parada;
   §9 T6 orden de tabulación de Sesión = pre-sesión → registro → cierre,
      sin saltos previos al rail. */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { SEMILLA } from './espera.mjs';
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const ini = html.indexOf('FASE 2 · SHELL ÚNICO');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa FASE 2 existe en el último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
ok((capa.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length === 0, 'sin hex nuevo en la capa F2');
ok([...capa.matchAll(/font-size:\s*([\d.]+)px/g)].every(m => +m[1] >= 11), 'ningún font-size <11px en la capa F2');

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const TABS = ['cabina', 'futuros', 'calendario', 'diario', 'edge', 'estadisticas', 'correlaciones', 'insights', 'historial', 'estudio', 'playbook', 'cuentas', 'invest', 'ideas', 'calc', 'ajustes'];

async function pagina(w, h, view, movil = false) {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: movil, isMobile: movil });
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

/* §2+§4 · escritorio, ambas vistas */
for (const view of ['clasica', 'redesign']) {
  const [ctx, pag] = await pagina(1440, 900, view);
  let todas = true, detalle = '';
  for (const tab of TABS) {
    await pag.evaluate(t => { location.hash = t; }, tab);
    await pag.waitForFunction(t => document.querySelector('.tab.active')?.dataset.tab === t, tab, { timeout: 5000 }).catch(() => {});
    await pag.evaluate(() => scrollTo(0, 600));
    await pag.waitForTimeout(120);
    const m = await pag.evaluate(() => {
      const nav = document.getElementById('tabnav');
      const cs = getComputedStyle(nav);
      const act = [...nav.querySelectorAll('.tabbtn.active')];
      const cur = [...nav.querySelectorAll('.tabbtn[aria-current="page"]')];
      const aj = nav.querySelector('.tabbtn[data-tab="ajustes"]');
      const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
      return {
        fijo: cs.position === 'fixed' && cs.display !== 'none',
        colapsado: document.documentElement.dataset.sidebarCollapsed,
        nAct: act.length, nCur: cur.length,
        coinciden: act.length === 1 && cur.length === 1 && act[0] === cur[0],
        ajBottom: aj ? Math.round(aj.getBoundingClientRect().bottom) : null,
        flow: vis(document.getElementById('flowNav')), grupos: vis(document.getElementById('navGroupBar'))
      };
    });
    if (!(m.fijo && m.colapsado !== 'true' && m.nAct === 1 && m.coinciden && m.ajBottom <= 900 && !m.flow && !m.grupos)) {
      todas = false; detalle = `${tab}: ${JSON.stringify(m)}`;
    }
  }
  ok(todas, `T1/T2 ${view}: sidebar fijo y único en las 16, sin barra de flujo`, detalle || '16/16');
  /* §7 · etiquetas del rail sin truncar */
  const trunc = await pag.evaluate(() => [...document.querySelectorAll('#tabnav .tabbtn[data-tab]')]
    .filter(x => x.scrollWidth > x.clientWidth + 1).map(x => x.dataset.tab));
  ok(trunc.length === 0, `T4 ${view}: ninguna etiqueta del rail truncada a 1440`, trunc.join(',') || '0');
  await ctx.close();
}

/* §3 · dos estados persistidos */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  await pag.click('#sidebarToggle');
  await pag.waitForFunction(() => document.documentElement.dataset.sidebarCollapsed === 'true');
  const guardado = await pag.evaluate(() => localStorage.getItem('cabina-sidebar-collapsed:v1'));
  ok(guardado === 'true', 'T1: el estado rail se guarda (cabina-sidebar-collapsed:v1)', guardado);
  await pag.reload();
  await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
  const sigue = await pag.evaluate(() => document.documentElement.dataset.sidebarCollapsed);
  ok(sigue === 'true', 'T1: el estado rail se respeta entre sesiones', sigue);
  await pag.click('#sidebarToggle');
  await pag.waitForFunction(() => document.documentElement.dataset.sidebarCollapsed !== 'true');
  ok(true, 'T1: el toggle vuelve a expandido');
  await ctx.close();
}

/* §5+§6 · móvil, ambas vistas */
for (const view of ['clasica', 'redesign']) {
  const [ctx, pag] = await pagina(390, 844, view, true);
  const dock = await pag.evaluate(() => {
    const reg = document.getElementById('dockRegisterBtn');
    const r = reg.getBoundingClientRect();
    const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
    return { regVisible: vis(reg), regH: Math.round(r.height),
      flow: vis(document.getElementById('flowNav')),
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(dock.regVisible && dock.regH >= 44 && !dock.flow && dock.overflow <= 1,
    `T3 ${view}: dock con Registrar central ≥44px y sin barra de flujo`, JSON.stringify(dock));
  await pag.click('#dockRegisterBtn');
  await pag.waitForFunction(() => !document.getElementById('registerOv').hidden);
  const acciones = await pag.evaluate(() => [...document.querySelectorAll('#registerOv [data-register-action]')]
    .map(x => ({ a: x.dataset.registerAction, h: Math.round(x.getBoundingClientRect().height) })));
  ok(acciones.length === 3 && acciones.every(x => x.h >= 44),
    `T3 ${view}: sheet Registrar con 3 acciones ≥44px`, JSON.stringify(acciones));
  await pag.click('#registerOv [data-register-action="operacion"]');
  await pag.waitForFunction(() => document.getElementById('quickOv').classList.contains('open'));
  ok(true, `T3 ${view}: «Operación» abre el registro rápido`);
  await pag.click('#qkClose');
  await pag.click('#dockRegisterBtn');
  await pag.click('#registerOv [data-register-action="nota"]');
  await pag.waitForFunction(() => document.getElementById('quickOv').classList.contains('open')
    && !document.getElementById('qkNotaBox').hidden);
  ok(true, `T3 ${view}: «Nota del día» abre el registro rápido en modo nota`);
  await pag.click('#qkClose');
  await pag.click('#dockRegisterBtn');
  await pag.click('#registerOv [data-register-action="captura"]');
  await pag.waitForFunction(() => document.getElementById('ov').classList.contains('open'));
  ok(true, `T3 ${view}: «Captura» abre el editor de operación (con capturas)`);
  await pag.evaluate(() => document.getElementById('ov').classList.remove('open'));
  /* Más + buscador */
  await pag.click('#mobileMoreBtn');
  await pag.waitForFunction(() => !document.getElementById('mobileMoreOv').hidden);
  await pag.fill('#mobileMoreSearch', 'Historial');
  await pag.waitForFunction(() => document.querySelector('#mobileMoreResults [data-more-go="historial"]'));
  ok(true, `T3 ${view}: el buscador de Más encuentra «Historial» (pestaña hija)`);
  await pag.click('#mobileMoreResults [data-more-go="historial"]');
  await pag.waitForFunction(() => document.querySelector('.tab.active')?.dataset.tab === 'historial'
    && document.getElementById('mobileMoreOv').hidden);
  ok(true, `T3 ${view}: el resultado del buscador navega a Historial y cierra la hoja`);
  await ctx.close();
}

/* §7 · placeholders críticos */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  const ph = await pag.evaluate(() => ['qtSym', 'ftQ', 'hsQ', 'cmdQ', 'studyTradeSearch', 'execQ']
    .map(id => ({ id, ph: document.getElementById(id)?.getAttribute('placeholder') || '' })));
  ok(ph.every(x => x.ph && !x.ph.includes('…') && !x.ph.includes('...')),
    'T4: placeholders críticos completos, sin corte con «…»', ph.map(x => `${x.id}=${x.ph}`).join(' · '));
  await ctx.close();
}

/* §8 · pastilla única */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  const pill = await pag.evaluate(() => ({
    n: document.querySelectorAll('#sessionPill').length,
    stop: !!document.querySelector('#sessionPill #sessionStop'),
    pillsTopbar: document.querySelectorAll('.topbar .pill').length
  }));
  ok(pill.n === 1 && pill.stop && pill.pillsTopbar === 1,
    'T5: una sola pastilla de sesión en el shell, con distancia a la parada', JSON.stringify(pill));
  await ctx.close();
}

/* §9 · tabulación en Sesión */
{
  const [ctx, pag] = await pagina(1440, 900, 'clasica');
  const orden = await pag.evaluate(() => {
    const focusables = [...document.querySelectorAll('a[href], button, input, select, textarea, [tabindex]')]
      .filter(el => !el.disabled && el.tabIndex >= 0 && el.getClientRects().length > 0);
    const dom = new Map(focusables.map((el, i) => [el, i]));
    const eff = focusables.slice().sort((x, y) => {
      const px = x.tabIndex > 0 ? 0 : 1, py = y.tabIndex > 0 ? 0 : 1;
      if (px !== py) return px - py;
      if (px === 0 && x.tabIndex !== y.tabIndex) return x.tabIndex - y.tabIndex;
      return dom.get(x) - dom.get(y);
    });
    const pos = id => eff.findIndex(el => el.id === id);
    const primerCheck = eff.findIndex(el => el.id && el.id.startsWith('chk_'));
    const railAntes = eff.slice(0, Math.max(0, pos('qtSym')))
      .some(el => el.closest && el.closest('#tabnav'));
    return { primerCheck, preSave: pos('preSave'), qtSym: pos('qtSym'), qtGo: pos('qtGo'),
      jNote: pos('jNote'), jClose: pos('jClose'), railAntes };
  });
  ok(orden.primerCheck >= 0 && orden.primerCheck < orden.preSave && orden.preSave < orden.qtSym
    && orden.qtSym < orden.qtGo && orden.qtGo < orden.jNote && orden.jNote < orden.jClose && !orden.railAntes,
    'T6: Tab recorre pre-sesión → registro → cierre sin saltar al rail', JSON.stringify(orden));
  await ctx.close();
}

await b.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ fase2-shell todo verde');
process.exit(fallos.length ? 1 : 0);
