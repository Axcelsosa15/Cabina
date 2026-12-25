/* Búsqueda global (#19): la paleta ya cubría operaciones/sesiones/posiciones/
   playbooks/tesis/Estudio; esta suite exige diario/lecciones e ideas, botón
   móvil visible y navegación real con teclado. */
import { chromium } from 'playwright';
import { SEMILLA as sem } from './espera.mjs';
const datos = JSON.parse(sem);
datos.journal = [{ id: 'jr-zxq', date: '2026-09-17', title: 'Sesión ZXQ', body: 'cuerpo', lesson: 'lección zxq única', mood: 'Calma' }];
datos.ideas = [{ id: 'id-zxq', name: 'Idea ZXQ', category: 'Trading', status: 'idea', market: 'MNQ', notes: 'nota zxq' }];
const errs = []; const b = await chromium.launch();
const p = await (await b.newContext({ viewport: { width: 390, height: 844 } })).newPage();
p.on('pageerror', e => errs.push(e.message));
await p.addInitScript(`try{localStorage.setItem('cabina-mnq:v1', ${JSON.stringify(JSON.stringify(datos))});}catch(e){}`);
await p.goto('file://' + process.cwd() + '/../index.html'); await p.waitForTimeout(1400);
let fallos = 0;
const ok = (c, t, d) => { if (!c) fallos++; console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); };

const btn = await p.evaluate(() => { const e = document.getElementById('cmdOpen'); const r = e.getBoundingClientRect(); return { visible: r.width > 0 && getComputedStyle(e).display !== 'none', w: r.width, h: r.height }; });
ok(btn.visible && btn.w >= 44 && btn.h >= 44, 'botón buscar visible ≥44px en móvil', JSON.stringify(btn));
await p.click('#cmdOpen'); await p.waitForTimeout(300);
ok(await p.isVisible('#cmdOv .cmd'), 'botón abre la paleta');
await p.keyboard.type('lección zxq'); await p.waitForTimeout(350);
ok((await p.evaluate(() => document.querySelector('.cmd-grp')?.textContent)) === 'Diario y lecciones', 'grupo Diario y lecciones', await p.evaluate(() => document.querySelector('.cmd-it .ct')?.textContent));
await p.keyboard.press('Enter'); await p.waitForTimeout(500);
ok(await p.evaluate(() => document.querySelector('.tab.active').dataset.tab === 'diario'), 'Enter navega al Diario');

await p.keyboard.press('Escape'); await p.waitForTimeout(200);
await p.keyboard.press('Control+k'); await p.waitForTimeout(300);
await p.keyboard.type('Idea ZXQ'); await p.waitForTimeout(350);
ok((await p.evaluate(() => [...document.querySelectorAll('.cmd-grp')].map(e => e.textContent).join(','))).includes('Ideas'), 'grupo Ideas');
await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowUp');
await p.keyboard.press('Enter'); await p.waitForTimeout(500);
ok(await p.evaluate(() => document.querySelector('.tab.active').dataset.tab === 'ideas'), 'flechas + Enter navega a Ideas');
ok(!errs.length, 'sin errores de página', errs.join('; '));
await b.close();
console.log(fallos ? `❌ busqueda-global: ${fallos} fallos` : '✅ busqueda-global');
process.exit(fallos ? 1 : 0);
