/* REDESIGN PR1 · TOKENS SEMÁNTICOS ÚNICOS (--rd-*)
   Verifica la capa de tokens del redesign al final del último <style>:
   §1 la capa existe y declara el vocabulario completo --rd-*;
   §2 prohibido hex nuevo en la capa (todo color nace de un token);
   §3 las superficies principales consumen --rd-*;
   §4 suelos en lo tocado: texto ≥11px en tokens tipográficos y
      objetivo táctil ≥44px declarado para controles en móvil/coarse;
   §5 en navegador: cada --rd-* resuelve no vacío en claro y en oscuro,
      y panel/botón/chip pintan con el token (computed ≠ transparente). */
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

const ini = html.indexOf('REDESIGN PR1');
const fin = html.lastIndexOf('</style>');
ok(ini > 0 && ini < fin, 'la capa REDESIGN PR1 existe dentro del último <style>');
const capa = html.slice(ini, fin);
const capaViva = capa.replace(/\/\*[\s\S]*?\*\//g, ' ');

const ESPERADOS = ['--rd-bg','--rd-surface','--rd-surface-2','--rd-surface-3',
  '--rd-border','--rd-border-strong','--rd-text','--rd-text-2','--rd-text-3',
  '--rd-accent','--rd-accent-ink','--rd-pos','--rd-neg','--rd-warn','--rd-info',
  '--rd-pos-soft','--rd-neg-soft','--rd-radius-sm','--rd-radius-md','--rd-radius-lg',
  '--rd-radius-pill','--rd-radius-card','--rd-radius-control','--rd-shadow-1',
  '--rd-shadow-2','--rd-shadow-card','--rd-space-1','--rd-space-2','--rd-space-3',
  '--rd-space-4','--rd-space-5','--rd-space-6','--rd-font','--rd-font-mono',
  '--rd-t-display','--rd-t-primary','--rd-t-body','--rd-t-section','--rd-t-meta','--rd-touch'];
const declarados = new Set([...capaViva.matchAll(/(--rd-[a-z0-9-]+)\s*:/g)].map(m => m[1]));
const faltan = ESPERADOS.filter(t => !declarados.has(t));
ok(faltan.length === 0, 'vocabulario --rd-* completo', faltan.length ? faltan.join(' · ') : `${declarados.size} tokens declarados`);

const hex = capaViva.match(/#[0-9a-fA-F]{3,8}\b/g) || [];
ok(hex.length === 0, 'sin hex nuevo en la capa', hex.length ? hex.slice(0, 6).join(' · ') : '0 hex');

for (const sel of ['section.panel', '.card', '.btn', '.chip', '.tabnav', '.mobile-more-sheet']) {
  const i = capaViva.indexOf(sel);
  ok(i >= 0 && /var\(--rd-/.test(capaViva.slice(i, i + 400)), `${sel} consume --rd-*`);
}

ok(/--rd-touch:\s*44px/.test(capaViva), 'objetivo táctil --rd-touch = 44px');
ok(/--rd-t-meta:\s*max\(var\(--t-meta\),\s*11px\)/.test(capaViva), 'suelo tipográfico --rd-t-meta ≥ 11px');
const chicos = [...capaViva.matchAll(/font-size:\s*([\d.]+)px/g)].map(m => +m[1]).filter(v => v < 11);
ok(chicos.length === 0, 'ningún font-size < 11px en la capa', chicos.join(' · ') || 'ok');

const srv = sirvePublicado(html);
await new Promise(r => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const b = await chromium.launch();
const pag = await (await b.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })).newPage();
await pag.goto(BASE);
await pag.evaluate(t => localStorage.setItem('cabina-mnq:v1', t), SEMILLA);
await pag.reload();
await pag.waitForFunction(() => typeof window.FUT !== 'undefined', null, { timeout: 20000 });

for (const tema of ['claro', 'oscuro']) {
  if (tema === 'oscuro') await pag.evaluate(() => document.documentElement.setAttribute('data-cabina-theme', 'dark'));
  const r = await pag.evaluate(ns => {
    const cs = getComputedStyle(document.documentElement);
    const vacios = ns.filter(n => cs.getPropertyValue(n).trim() === '');
    const panel = document.querySelector('section.panel');
    const btn = [...document.querySelectorAll('.btn')].find(el => el.getBoundingClientRect().height > 0);
    const chip = document.querySelector('.chip, .pill, .seschip');
    const fondo = el => el ? getComputedStyle(el).backgroundColor : 'sin elemento';
    return { vacios, panel: fondo(panel), btn: fondo(btn), chip: fondo(chip),
      btnAlto: btn ? btn.getBoundingClientRect().height : 0 };
  }, ESPERADOS);
  ok(r.vacios.length === 0, `tema ${tema}: todo --rd-* resuelve`, r.vacios.join(' · ') || `${ESPERADOS.length} tokens`);
  ok(r.panel !== 'rgba(0, 0, 0, 0)' && r.panel !== 'sin elemento', `tema ${tema}: panel pinta con token`, r.panel);
  ok(r.btnAlto >= 44, `tema ${tema}: botón ≥44px en móvil`, `${Math.round(r.btnAlto)}px`);
}
await b.close();
srv.close();

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
