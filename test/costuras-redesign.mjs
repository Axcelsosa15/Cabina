/* REDESIGN PR10 · COSTURAS DE COHERENCIA
   Las 6 costuras de la auditoría, medidas en demo:
   §1 capa PR10 en el último <style>, sin hex, texto ≥11px;
   §2 390px claro/oscuro × Clásica/Redesign: sectionNav solo en
      Clásica, gated warn-soft (no rojo sólido) con etiqueta y
      contraste ≥4.5:1, panel radio/sombra de token iguales en ambos
      temas, tipografía en la escala PR2, Ajustes con patrón panel y
      botones ≥44px sin partirse, sin desborde;
   §3 1440px: rail Redesign con los 4 flujos como grupos y las 16
      pestañas ordenadas por flujo, sin flowNav superior; Clásica
      desktop intacta (sin cabeceras de flujo). */
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sirvePublicado } from './publicado.mjs';
import { arrancada, quieto } from './espera.mjs';

const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const appearance = readFileSync(join(raiz, 'appearance.js'), 'utf8');

const ini = html.indexOf('REDESIGN PR10');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR10 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
for (const sel of ['#sectionNav', '.gated', 'section.panel', '.acc-figs .v', '.qec .qv',
  '.settings-page', '.rd-flow-section', '--rd-radius-card', '--rd-shadow-card',
  '--rd-warn-soft', 'completa la preparación'])
  ok(capa.includes(sel), `cubre ${sel}`);
ok(appearance.includes('rd-flow-section') && appearance.includes('--rd-rail-order'),
  'appearance.js inyecta cabeceras de flujo y orden de rail');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const ESCALA = [11, 12.5, 14, 16, 20, 28];
const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();

async function sesion(w, dark, view) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 },
    hasTouch: w < 700, isMobile: w < 700, colorScheme: dark ? 'dark' : 'light' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await ctx.addInitScript(([d, v]) => localStorage.setItem('cabina-appearance:v1',
    JSON.stringify({ mode: d ? 'dark' : 'light', accent: 'default', custom: '#1d4ed8',
      atmosphere: d ? 'noche' : 'default', view: v })), [dark, view]);
  const p = await ctx.newPage();
  await p.goto(base);
  await arrancada(p, null);
  const ir = async t => { await p.evaluate(x => { location.hash = '#' + x; }, t);
    await quieto(p); await p.waitForTimeout(400); };
  await ir('ajustes');
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  return { ctx, p, ir };
}

const mideMovil = p => p.evaluate(() => {
  const cs = e => getComputedStyle(e);
  const vis = e => !!e && cs(e).display !== 'none' && e.getBoundingClientRect().height > 0;
  const rgba = s => { const n = s.match(/[\d.]+/g).map(Number);
    return [n[0], n[1], n[2], n.length > 3 ? n[3] : 1]; };
  const fondoEfectivo = e => {
    let [r, g, b, a] = rgba(cs(e).backgroundColor);
    let nodo = e.parentElement;
    while (a < 1 && nodo) {
      const [r2, g2, b2, a2] = rgba(cs(nodo).backgroundColor);
      r = r * a + r2 * (1 - a); g = g * a + g2 * (1 - a); b = b * a + b2 * (1 - a);
      a = a + a2 * (1 - a); nodo = nodo.parentElement;
    }
    return [r, g, b];
  };
  const lum = ([r, g, b]) => [r, g, b].map(v => { v /= 255;
    return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; })
    .reduce((s, v, i) => s + v * [.2126, .7152, .0722][i], 0);
  const contraste = e => {
    const l1 = lum(rgba(cs(e).color).slice(0, 3)), l2 = lum(fondoEfectivo(e));
    return (Math.max(l1, l2) + .05) / (Math.min(l1, l2) + .05);
  };
  const sn = document.getElementById('sectionNav');
  const ft = document.getElementById('ftNew');
  const panel = document.querySelector('.tab.active section.panel');
  return {
    sectionNavVisible: vis(sn),
    gated: ft ? { clase: ft.classList.contains('gated'), bg: cs(ft).backgroundColor,
      color: cs(ft).color, after: getComputedStyle(ft, '::after').content,
      /* FASE 3 (F3-T2): la causa ya no cuelga del ::after del botón; vive
         en la pastilla hermana .gate-pill que pinta paintGateButtons(). */
      pill: ft.parentElement?.querySelector('.gate-pill')?.textContent || '',
      contraste: contraste(ft), alto: ft.getBoundingClientRect().height } : null,
    panel: panel ? { radio: cs(panel).borderTopLeftRadius, sombra: cs(panel).boxShadow } : null,
    bodyFs: parseFloat(cs(document.body).fontSize),
    overflow: document.documentElement.scrollWidth - innerWidth
  };
});

for (const view of ['clasica', 'redesign']) for (const dark of [false, true]) {
  const tag = `${view} ${dark ? 'oscuro' : 'claro'} 390px`;
  const { ctx, p, ir } = await sesion(390, dark, view);
  await ir('futuros');
  const m = await mideMovil(p);
  ok(m.sectionNavVisible === (view === 'clasica'),
    `${tag}: sectionNav ${view === 'clasica' ? 'visible en Clásica' : 'oculto en Redesign'}`);
  ok(m.gated?.clase && m.gated.bg !== 'rgb(141, 47, 44)',
    `${tag}: gated ya no es rojo sólido`, m.gated?.bg);
  /* FASE 3 (F3-T2): el patrón cambió a propósito — acción en el botón y
     estado en la pastilla separada; el ::after largo quedó anulado por la
     capa de la fase. La causa se sigue nombrando, en la pastilla. */
  ok(m.gated?.pill.includes('completa la preparación'),
    `${tag}: gated nombra la causa en su pastilla`, m.gated?.pill);
  ok(m.gated?.contraste >= 4.5, `${tag}: contraste gated ≥4.5:1`,
    m.gated?.contraste.toFixed(2));
  ok(m.gated?.alto >= 44, `${tag}: gated ≥44px`, Math.round(m.gated?.alto));
  ok(m.panel?.radio === '14px' && m.panel.sombra !== 'none',
    `${tag}: panel radio de token 14px con sombra`, `${m.panel?.radio} · ${m.panel?.sombra}`);
  ok(m.bodyFs === 14 && m.overflow <= 1, `${tag}: cuerpo 14px, sin desborde`,
    `${m.bodyFs}px · ${m.overflow}px`);

  await ir('cabina');
  const cab = await p.evaluate(() => {
    const f = s => { const e = document.querySelector('.tab.active ' + s);
      return e ? parseFloat(getComputedStyle(e).fontSize) : null; };
    return { fig: f('.acc-figs .v'), overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(cab.fig === 28 && cab.overflow <= 1, `${tag}: .fig .v héroe a 28px`, `${cab.fig}px`);

  await ir('edge');
  const qv = await p.evaluate(() => [...document.querySelectorAll('.tab.active .qec .qv')]
    .filter(e => e.getBoundingClientRect().height > 0)
    .map(e => parseFloat(getComputedStyle(e).fontSize)));
  ok(qv.length > 0 && qv.every(v => ESCALA.includes(v)),
    `${tag}: .qv en la escala PR2`, [...new Set(qv)].join('/'));

  await ir('ajustes');
  const aj = await p.evaluate(() => {
    const page = document.querySelector('.settings-page:not([hidden])');
    const row = document.querySelector('.setting-row');
    const sum = document.querySelector('.settings-details summary');
    const btns = [...document.querySelectorAll('.settings-shell .btn')]
      .filter(b => b.getBoundingClientRect().height > 0);
    return { radio: page && getComputedStyle(page).borderTopLeftRadius,
      borde: page && getComputedStyle(page).borderTopWidth,
      sombra: page && getComputedStyle(page).boxShadow,
      rowFs: row && parseFloat(getComputedStyle(row).fontSize),
      sumFs: sum && parseFloat(getComputedStyle(sum).fontSize),
      btnAltos: btns.map(b => Math.round(b.getBoundingClientRect().height)),
      btnFs: [...new Set(btns.map(b => parseFloat(getComputedStyle(b).fontSize)))],
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(aj.radio === '14px' && aj.borde === '1px' && aj.sombra !== 'none',
    `${tag}: Ajustes con patrón panel`, `${aj.radio} · borde ${aj.borde}`);
  ok(aj.rowFs === 14 && aj.sumFs === 14 && aj.btnFs.every(v => v === 14),
    `${tag}: Ajustes a la escala (fila/summary/botón 14px)`,
    `${aj.rowFs}/${aj.sumFs}/${aj.btnFs.join('/')}`);
  ok(aj.btnAltos.every(h => h >= 44 && h <= 56) && aj.overflow <= 1,
    `${tag}: botones de Ajustes ≥44px sin partirse, sin desborde`,
    `${aj.btnAltos.join('/')} · ${aj.overflow}px`);
  await ctx.close();
}

const FLUJOS = ['cabina', 'futuros', 'calendario', 'diario', 'historial', 'estudio', 'ideas',
  'edge', 'estadisticas', 'correlaciones', 'insights', 'playbook',
  'cuentas', 'invest', 'calc', 'ajustes'];
for (const dark of [false, true]) {
  const tag = `redesign ${dark ? 'oscuro' : 'claro'} 1440px`;
  const { ctx, p, ir } = await sesion(1440, dark, 'redesign');
  await ir('futuros');
  const d = await p.evaluate(() => {
    const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
    return { flow: vis(document.getElementById('flowNav')),
      heads: [...document.querySelectorAll('#tabnav > .rd-flow-section')].filter(vis)
        .map(h => h.textContent.trim()),
      tabs: [...document.querySelectorAll('#tabnav .tabbtn[data-tab]')]
        .filter(t => getComputedStyle(t).display !== 'none')
        .sort((a, b) => a.getBoundingClientRect().top - b.getBoundingClientRect().top)
        .map(t => t.dataset.tab),
      sectionNav: vis(document.getElementById('sectionNav')),
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(!d.flow && !d.sectionNav, `${tag}: sin flowNav superior ni sectionNav`);
  ok(d.heads.join('/') === 'Sesión/Revisión/Análisis/Sistema',
    `${tag}: rail con los 4 grupos`, d.heads.join('/'));
  ok(d.tabs.join() === FLUJOS.join() && d.overflow <= 1,
    `${tag}: 16 pestañas ordenadas por flujo, sin desborde`, d.tabs.join(','));
  await ctx.close();
}
{
  const { ctx, p, ir } = await sesion(1440, false, 'clasica');
  await ir('futuros');
  const d = await p.evaluate(() => {
    const vis = e => !!e && getComputedStyle(e).display !== 'none' && e.getBoundingClientRect().height > 0;
    return { flow: vis(document.getElementById('flowNav')),
      heads: [...document.querySelectorAll('#tabnav > .rd-flow-section')].filter(vis).length,
      sectionNav: vis(document.getElementById('sectionNav')),
      overflow: document.documentElement.scrollWidth - innerWidth };
  });
  ok(!d.flow && d.heads === 0 && d.sectionNav && d.overflow <= 1,
    'clasica 1440px: rail clásico intacto, sin cabeceras de flujo');
  await ctx.close();
}

await browser.close();
srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
