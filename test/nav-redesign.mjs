/* REDESIGN PR3 · NAVEGACIÓN POR FLUJO
   Verifica la capa PR3 + el JS aditivo de appearance.js:
   §1 capa en el último <style>: 4 flujos, sin hex nuevo, texto ≥11px;
   §2 Clásica por defecto: shell de flujo oculto, 16 pestañas intactas;
   §3 Redesign: Sesión/Revisión/Análisis/Sistema visibles como shell,
      cada flujo filtra #tabnav y entre los 4 se alcanzan las 16;
   §4 la vista conmuta desde Ajustes (select) y persiste al recargar
      (cabina-appearance:v1, local, sin sync);
   §5 suelos móvil claro/oscuro: botones de flujo ≥44px y ≥11px,
      sin desborde a 390px; en desktop el shell también manda. */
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
const appearance = readFileSync(join(raiz, 'appearance.js'), 'utf8');

const ini = html.indexOf('REDESIGN PR3');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR3 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
for (const flujo of ['sesion', 'revision', 'analisis', 'sistema']) {
  ok(capa.includes(`[data-active-flow="${flujo}"]`), `filtro CSS del flujo ${flujo}`);
}
ok(/data-cabina-view="redesign"/.test(capa), 'la capa solo actúa en vista Redesign');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
for (const etiqueta of ['Sesión', 'Revisión', 'Análisis', 'Sistema', 'Clásica', 'Redesign']) {
  ok(appearance.includes(`'${etiqueta}'`), `appearance.js nombra «${etiqueta}»`);
}

const FLUJOS = { sesion: ['cabina', 'futuros', 'calendario'],
  revision: ['diario', 'historial', 'estudio', 'ideas'],
  analisis: ['edge', 'estadisticas', 'correlaciones', 'insights', 'playbook'],
  sistema: ['cuentas', 'invest', 'calc', 'ajustes'] };

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const pag = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
await pag.goto(BASE);
await pag.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

const estado = () => pag.evaluate(() => {
  const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
  const tabs = [...document.querySelectorAll('#tabnav .tabbtn[data-tab]')];
  return {
    view: document.documentElement.dataset.cabinaView,
    flowVisible: vis(document.getElementById('flowNav')),
    groupBarVisible: vis(document.getElementById('navGroupBar')),
    totalTabs: tabs.length,
    conFlujo: tabs.filter(t => t.dataset.flowGroup).length,
    visibles: tabs.filter(t => getComputedStyle(t).display !== 'none').map(t => t.dataset.tab),
    activa: document.querySelector('.tab.active')?.dataset.tab,
    flujoActivo: document.getElementById('tabnav').dataset.activeFlow,
    botones: [...document.querySelectorAll('#flowNav .cab-flow-btn')].map(btn => ({
      flujo: btn.dataset.flow, texto: btn.textContent.trim(),
      alto: btn.getBoundingClientRect().height,
      fuente: parseFloat(getComputedStyle(btn).fontSize),
      pressed: btn.getAttribute('aria-pressed')
    })),
    selectVista: document.getElementById('cabAppearanceView')?.value,
    overflow: document.documentElement.scrollWidth - innerWidth
  };
});

let e = await estado();
ok(e.view === 'clasica', 'Clásica es la vista por defecto', e.view);
ok(!e.flowVisible, 'en Clásica el shell de flujo está oculto');
ok(e.totalTabs === 16 && e.conFlujo === 16, '16 pestañas, todas con flujo asignado', `${e.conFlujo}/${e.totalTabs}`);
ok(e.visibles.join() === 'cabina,futuros,calendario,edge',
  'en Clásica el dock móvil queda intacto (Inicio·Operaciones·Analítica·Calendario·Más)', e.visibles.join(','));
ok(e.selectVista === 'clasica', 'el selector de Ajustes nace en Clásica', e.selectVista);

await pag.evaluate(() => window.CabinaAppearance.setView('redesign'));
e = await estado();
ok(e.view === 'redesign' && e.flowVisible, 'Redesign muestra el shell de flujo');
ok(e.botones.map(x => x.texto).join('/') === 'Sesión/Revisión/Análisis/Sistema',
  'los 4 flujos se llaman Sesión/Revisión/Análisis/Sistema', e.botones.map(x => x.texto).join('/'));
ok(e.botones.every(x => x.alto >= 44), 'botones de flujo ≥44px en móvil',
  e.botones.map(x => Math.round(x.alto)).join('/'));
ok(e.botones.every(x => x.fuente >= 11), 'botones de flujo ≥11px',
  e.botones.map(x => x.fuente).join('/'));
ok(e.overflow <= 1, 'sin desborde a 390px en Redesign', `${e.overflow}px`);

const alcanzadas = new Set();
for (const [flujo, tabs] of Object.entries(FLUJOS)) {
  await pag.evaluate(() => scrollTo(0, 0));
  await pag.click(`#flowNav button[data-flow="${flujo}"]`);
  await pag.waitForFunction(f => document.getElementById('tabnav').dataset.activeFlow === f,
    flujo, { timeout: 5000 }).catch(() => {});
  e = await estado();
  tabs.forEach(t => alcanzadas.add(t));
  ok(e.flujoActivo === flujo && tabs.includes(e.activa),
    `flujo ${flujo}: activo y pestaña dentro del flujo`, `${e.flujoActivo} · ${e.activa}`);
  ok(e.visibles.slice().sort().join() === tabs.slice().sort().join(),
    `flujo ${flujo}: #tabnav muestra solo sus ${tabs.length} pestañas`, e.visibles.join(','));
  ok(e.botones.find(x => x.flujo === flujo)?.pressed === 'true',
    `flujo ${flujo}: botón marcado aria-pressed`);
}
ok(alcanzadas.size === 16, 'entre los 4 flujos se alcanzan las 16 pestañas', `${alcanzadas.size}/16`);

const guardado = await pag.evaluate(() =>
  JSON.parse(localStorage.getItem('cabina-appearance:v1') || '{}').view);
ok(guardado === 'redesign', 'la vista persiste en cabina-appearance:v1', guardado);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
e = await estado();
ok(e.view === 'redesign' && e.flowVisible && e.selectVista === 'redesign',
  'al recargar sigue en Redesign y el selector lo refleja', `${e.view} · ${e.selectVista}`);

await pag.evaluate(() => document.documentElement.setAttribute('data-cabina-theme', 'dark'));
e = await estado();
ok(e.flowVisible && e.botones.every(x => x.alto >= 44) && e.overflow <= 1,
  'oscuro móvil: shell visible, ≥44px, sin desborde', `${e.overflow}px`);

await pag.evaluate(() => {
  const sel = document.getElementById('cabAppearanceView');
  sel.value = 'clasica';
  sel.dispatchEvent(new Event('change', { bubbles: true }));
});
e = await estado();
ok(e.view === 'clasica' && !e.flowVisible &&
  e.visibles.join() === 'cabina,futuros,calendario,edge',
  'volver a Clásica desde Ajustes restaura el dock de siempre',
  `${e.view} · ${e.visibles.join(',')}`);

// Desktop (PR10): los 4 flujos viven como grupos del rail — cabecera +
// sus pestañas, las 16 visibles — y el flowNav superior se retira.
const desk = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
await desk.goto(BASE);
await desk.evaluate(t => { localStorage.setItem('cabina-mnq:v1', t);
  window.CabinaAppearance.setView('redesign'); }, SEMILLA);
await desk.reload();
await desk.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });
const d = await desk.evaluate(() => {
  const vis = el => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().height > 0;
  const cabeceras = [...document.querySelectorAll('#tabnav > .rd-flow-section')]
    .filter(vis).map(h => h.textContent.trim());
  const visibles = [...document.querySelectorAll('#tabnav .tabbtn[data-tab]')]
    .filter(t => getComputedStyle(t).display !== 'none')
    .sort((a, b2) => a.getBoundingClientRect().top - b2.getBoundingClientRect().top)
    .map(t => t.dataset.tab);
  return { flow: vis(document.getElementById('flowNav')),
    grupos: vis(document.getElementById('navGroupBar')),
    cabeceras, visibles,
    overflow: document.documentElement.scrollWidth - innerWidth };
});
ok(!d.flow && !d.grupos, 'desktop Redesign: ni flowNav superior ni barra de grupos');
ok(d.cabeceras.join('/') === 'Sesión/Revisión/Análisis/Sistema',
  'desktop: el rail nombra los 4 flujos', d.cabeceras.join('/'));
ok(d.visibles.length === 16 && d.overflow <= 1,
  'desktop: las 16 pestañas visibles en el rail, sin desborde',
  `${d.visibles.length} pestañas · ${d.overflow}px`);
ok(d.visibles.join() === Object.values(FLUJOS).flat().join(),
  'desktop: el rail ordena por flujo (Sesión→Sistema)', d.visibles.join(','));

await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
