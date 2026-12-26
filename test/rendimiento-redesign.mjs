/* REDESIGN PR9 · PRESUPUESTO DE RENDIMIENTO Y MOTION
   §1 capa PR9 en el último <style>, sin hex, tokens de motion completos
      y usados, ninguna transición de layout en la capa (solo
      transform/opacity), contain de estilo y reduced-motion total;
   §2 demo 390px claro/oscuro × Clásica/Redesign: tokens resuelven,
      transición de botón solo transform/opacity con duración del
      sistema, panel con contain de estilo, sin desborde;
   §3 con prefers-reduced-motion emulado: animación de pestaña y
      transición de botón apagadas de verdad. */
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
const ini = html.indexOf('REDESIGN PR9');
const fin = html.indexOf('REDESIGN PR10');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR9 existe dentro del último <style>');
const capa = html.slice(ini, fin).replace(/\/\*[\s\S]*?\*\//g, ' ');
for (const t of ['--rd-motion-slow:', '--rd-ease-out:'])
  ok(capa.includes(t), `define ${t.slice(0, -1)}`);
for (const t of ['var(--rd-motion-fast)', 'var(--rd-motion)', 'var(--rd-motion-slow)', 'var(--rd-ease)'])
  ok(capa.includes(t), `usa ${t}`);
ok(capa.includes('contain: style'), 'contain de estilo en paneles');
ok(!capa.includes('content-visibility: auto'), 'sin content-visibility (probado: rompía 3 suites)');
ok(capa.includes('@media (prefers-reduced-motion: reduce)'), 'bloque reduced-motion en la capa');
const hex = capa.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.slice(0, 4).join(' · ') || '0 hex');
/* Ninguna transición de layout en la capa: cada propiedad animada en
   una declaración transition debe ser transform u opacity. */
const props = [...capa.matchAll(/transition:\s*([^;]+);/g)]
  .flatMap(m => m[1].split(',').map(p => p.trim().split(/\s+/)[0]))
  .filter(p => p && p !== 'none');
const layout = props.filter(p => !['transform', 'opacity'].includes(p));
ok(props.length > 0 && layout.length === 0, 'transiciones de la capa solo transform/opacity',
  [...new Set(props)].join(' · ') || 'ninguna');
const chicos = [...capa.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const srv = sirvePublicado();
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const base = `http://127.0.0.1:${srv.address().port}/`;
const browser = await chromium.launch();

async function sesion(dark, view, reduced = false) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true,
    isMobile: true, colorScheme: dark ? 'dark' : 'light',
    reducedMotion: reduced ? 'reduce' : 'no-preference' });
  await ctx.route('**/*', r => r.request().url().startsWith(base) ? r.continue() : r.abort());
  await ctx.addInitScript(([d, v]) => localStorage.setItem('cabina-appearance:v1',
    JSON.stringify({ mode: d ? 'dark' : 'light', accent: 'default', custom: '#1d4ed8', atmosphere: d ? 'noche' : 'default', view: v })), [dark, view]);
  const p = await ctx.newPage();
  await p.goto(base);
  await arrancada(p, null);
  await p.evaluate(() => { location.hash = '#ajustes'; });
  await quieto(p); await p.waitForTimeout(500);
  await p.locator('#settingsTabPrefs').click();
  await p.locator('#demoToggle').click();
  await p.locator('#settingsDemoEnter').click();
  await quieto(p);
  await p.evaluate(() => { location.hash = '#cabina'; });
  await quieto(p); await p.waitForTimeout(400);
  return { ctx, p };
}

for (const dark of [false, true]) for (const view of ['clasica', 'redesign']) {
  const { ctx, p } = await sesion(dark, view);
  const tag = `${dark ? 'oscuro' : 'claro'}/${view}`;
  const m = await p.evaluate(() => {
    const cs = getComputedStyle(document.documentElement);
    const btn = [...document.querySelectorAll('.tab.active .btn, .btn')]
      .find(e => e.getBoundingClientRect().height > 0);
    const bcs = btn ? getComputedStyle(btn) : null;
    const panel = document.querySelector('.tab.active section.panel');
    const pcs = panel ? getComputedStyle(panel) : null;
    return {
      slow: cs.getPropertyValue('--rd-motion-slow').trim(),
      easeOut: cs.getPropertyValue('--rd-ease-out').trim(),
      transProps: bcs ? bcs.transitionProperty : '',
      transDur: bcs ? bcs.transitionDuration : '',
      btnH: btn ? btn.getBoundingClientRect().height : 0,
      cv: pcs ? pcs.contain : '',
      desborde: document.documentElement.scrollWidth - innerWidth,
    };
  });
  ok(m.slow === '240ms' && m.easeOut.includes('cubic-bezier'), `${tag}: tokens de motion resuelven`, `${m.slow} · ${m.easeOut}`);
  const tp = m.transProps.split(',').map(s => s.trim()).filter(Boolean);
  ok(tp.length > 0 && tp.every(x => ['transform', 'opacity'].includes(x)),
    `${tag}: transición de botón solo transform/opacity`, m.transProps);
  ok(m.transDur.split(',').every(d => ['0.12s', '120ms'].includes(d.trim())),
    `${tag}: duración = --rd-motion-fast (120ms)`, m.transDur);
  ok(m.cv.includes('style'), `${tag}: panel con contain de estilo`, m.cv);
  ok(m.btnH >= 44, `${tag}: botón ≥44px`, `${Math.round(m.btnH)}px`);
  ok(m.desborde <= 0, `${tag}: sin desborde`, `${m.desborde}px`);
  await ctx.close();
}

/* Reduced-motion emulado: apagado total medido, no declarado. */
for (const view of ['clasica', 'redesign']) {
  const { ctx, p } = await sesion(false, view, true);
  const m = await p.evaluate(() => {
    const tab = document.querySelector('.tab.active');
    const btn = document.querySelector('.tab.active .btn, .btn');
    return {
      anim: tab ? getComputedStyle(tab).animationName : '',
      trans: btn ? getComputedStyle(btn).transitionProperty : '',
      visible: tab ? getComputedStyle(tab).opacity : '',
      desborde: document.documentElement.scrollWidth - innerWidth,
    };
  });
  ok(m.anim === 'none', `reduced/${view}: animación de pestaña apagada`, m.anim);
  ok(m.trans === 'none' || m.trans === 'all', `reduced/${view}: transición de botón apagada`, m.trans);
  ok(m.visible === '1', `reduced/${view}: contenido visible sin animación`, m.visible);
  ok(m.desborde <= 0, `reduced/${view}: sin desborde`, `${m.desborde}px`);
  await ctx.close();
}
await browser.close(); srv.close();
console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
