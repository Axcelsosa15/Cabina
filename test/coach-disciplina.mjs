/* Coach de disciplina explicable (#160): modelo puro + panel en Inicio.
   Cada señal lleva costo, fechas/ids de evidencia y acción de próxima
   sesión; sin data o bajo muestra mínima lo dice, no inventa. */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import '../coach.js';
import '../inteligencia.js';
const C = globalThis.CabinaCoach, I = globalThis.CabinaInteligencia;
const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const fallos = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

// sin data: honesto
let out = C.explica({ operaciones: 0, senales: [], patrones: [] });
ok(out.estado === 'sin-data' && /no inventa/.test(out.razon), 'sin operaciones: lo dice');
// bajo muestra mínima: anécdota, no patrón
out = C.explica({ operaciones: 5, senales: [
  { clave: 'nervios', texto: 'saliste por nervios', cat: 3, n: 2, pnl: -200, fechas: ['2026-12-14'], ids: ['a', 'b'] }], patrones: [] });
ok(out.estado === 'sin-patron' && out.senales.length === 0 && /muestra mínima de 3/.test(out.razon),
  'n=2 no se disfraza de patrón');
// señal con evidencia: costo, fechas, ids y acción
out = C.explica({ operaciones: 20, senales: [
  { clave: 'revancha_tiempo', texto: 'revancha', cat: 3, n: 3, pnl: -180.005, fechas: ['2026-12-14', '2026-12-15'], ids: ['r1', 'r2', 'r3'] },
  { clave: 'sin_stop', texto: 'sin stop escrito', cat: 2, n: 4, pnl: -320, fechas: ['2026-12-14'], ids: ['s1', 's2', 's3', 's4'] },
  { clave: 'inventada', texto: 'x', n: 9, pnl: -999, ids: ['z'] }], patrones: [] });
ok(out.estado === 'evidencia' && out.senales.length === 2, 'señal desconocida fuera');
ok(out.senales[0].clave === 'sin_stop' && out.senales[0].pnl === -320, 'orden: la que más cuesta primero');
ok(out.senales[1].pnl === -180.01 || out.senales[1].pnl === -180, 'pnl redondeado a centavo', out.senales[1].pnl);
ok(out.senales.every(x => x.accion.startsWith('Próxima sesión:') && x.ids.length === x.n && x.fechas.length),
  'cada señal: acción + ids + fechas');
// patrones de inteligencia.js entran con evidencia trazable
const T = (id, fecha, pnl, extra = {}) => ({ source_path: `trades/${id}`, fecha, instrumento: 'MNQ',
  direccion: 'long', contratos: 1, pnl, r: pnl / 150, setup: 'at-ema', tags: [], ...extra });
const filas = [T('f1', '2026-12-14T15:30:00Z', -120, { setup: null }),
  T('f2', '2026-12-15T15:30:00Z', -80, { setup: null }),
  T('f3', '2026-12-16T15:30:00Z', -100, { setup: null })];
out = C.explica({ operaciones: 3, senales: [], patrones: I.coach(filas, []).patrones });
ok(out.patrones.some(x => x.id === 'fuera-de-plan' && x.pnl === -300),
  'patrón fuera-de-plan −300', JSON.stringify(out.patrones.map(p => p.id)));
const fp = out.patrones.find(x => x.id === 'fuera-de-plan');
ok(fp.evidencia.join(',') === 'trades/f1,trades/f2,trades/f3'
  && fp.accion.startsWith('Próxima sesión:'), 'evidencia exacta + acción');
// UI: panel en Inicio, módulo cargado, casco completo
const html = readFileSync(join(raiz, 'index.html'), 'utf8');
const app = readFileSync(join(raiz, 'app.js'), 'utf8');
const sw = readFileSync(join(raiz, 'sw.js'), 'utf8');
ok(html.includes('id="panelCoach"') && html.includes('id="coachHome"'), 'panel coach en Inicio');
ok(html.indexOf('id="panelDiscipline"') < html.indexOf('id="panelCoach"')
  && html.indexOf('id="panelCoach"') < html.indexOf('id="panelHist"'), 'tras Disciplina, antes de Historial');
ok(html.includes('<script src="./inteligencia.js"></script>'), 'inteligencia.js cargado');
ok(sw.includes("'./inteligencia.js'"), 'inteligencia.js en casco offline');
ok(app.includes('function renderCoachDisciplina()') && app.includes('CabinaCoach.explica')
  && app.includes('CabinaInteligencia.coach'), 'render reusa senalesDe + inteligencia + explica');
ok(/#panelCoach \.btn\{min-height:44px\}/.test(html) && /#panelCoach \.coach-ev p\{font-size:11\.5px\}/.test(html),
  'suelos 44px/11.5px');
// Alcance: solo el bloque CSS del coach (de su comentario a su última regla).
// Las capas posteriores (#213/#214/#217) definen sus propios tokens --rd-*
// legítimos y no son parte de esta capa.
const coachCss = html.slice(html.indexOf('Coach explicable'),
  html.indexOf('#panelCoach .btn{min-height:44px}') + '#panelCoach .btn{min-height:44px}'.length);
ok(!/--rd-[a-z-]*:/.test(coachCss), 'sin tokens nuevos, solo --rd-* existentes');

console.log(fallos.length ? `\n❌ ${fallos.length} fallos` : '\n✅ coach-disciplina');
process.exit(fallos.length ? 1 : 0);
