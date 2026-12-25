/* Exportación semanal para agente · modelo puro: semana-export.js.
   Semana lunes-domingo civil ET, Markdown con frontmatter Obsidian y JSON
   crudo sin capturas. Datos sintéticos (protocolo 5). */
import '../semana-export.js';
const S = globalThis.CabinaSemana;

const fallos = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

console.log('\n═══ semana lunes-domingo ═══');
ok(S.mondayOf('2026-12-22') === '2026-12-21', 'martes 22 → lunes 21');
ok(S.mondayOf('2026-12-21') === '2026-12-21', 'lunes se queda');
ok(S.mondayOf('2026-12-27') === '2026-12-21', 'domingo cierra la misma semana');
ok(S.mondayOf('2026-12-28') === '2026-12-28', 'lunes siguiente abre otra');
ok(S.mondayOf('2027-01-01') === '2026-12-28', 'cruce de año: viernes 1 ene → lunes 28 dic');
ok(S.mondayOf('no-es-fecha') === null, 'fecha inválida → null');
const sem = S.weekOf('2026-12-22');
ok(sem.desde === '2026-12-21' && sem.hasta === '2026-12-27' && sem.dias.length === 7,
  'weekOf da lunes a domingo', sem.desde + ' → ' + sem.hasta);

const trade = (id, date, pnlEff, extra = {}) => Object.assign({
  date, time: '09:45', instrument: 'MNQ', direction: 'long', contratos: 2,
  entry: 21000, exit: 21010, pnlEff, rReal: 1.5, setup: 'EMA pullback',
  cuenta: 'Cuenta sintética', senales: [], tags: '', notes: '',
  crudo: { id, type: 'futuros', date, instrument: 'MNQ', direction: 'long', qty: 2,
    entry: 21000, exit: 21010, images: [{ id: 'img1', data: 'data:image/png;base64,AAAA' }] },
}, extra);

const salida = S.build({
  hoy: '2026-12-22',
  generado: '2026-12-22T18:00:00.000Z',
  trades: [
    trade('dentro-lunes', '2026-12-21', 100),
    trade('dentro-miercoles', '2026-12-23', -40, { senales: ['sin stop escrito'], notes: 'nota con ``` cerca' }),
    trade('dentro-domingo', '2026-12-27', 20),
    trade('fuera-antes', '2026-12-20', 999),
    trade('fuera-despues', '2026-12-28', 999),
    trade('sin-pnl', '2026-12-22', null),
  ],
  days: [
    { date: '2026-12-21', checks: { levels: true, bias: true }, result: 100, broke: false, closed: true, note: 'Día limpio' },
    { date: '2026-12-20', checks: {}, result: 999, note: 'fuera' },
  ],
  checksDef: [{ id: 'levels', t: 'Niveles marcados' }, { id: 'bias', t: 'Sesgo definido' }, { id: 'mind', t: 'En condiciones' }],
  cuentas: [{ id: 'a1', nombre: 'Cuenta sintética', tamano: 50000 }],
});

console.log('\n═══ archivo y frontmatter ═══');
ok(salida.filename === 'cabina-semana-2026-12-21.md', 'nombre con el lunes', salida.filename);
ok(salida.markdown.startsWith('---\ntipo: recap-semanal\nsemana: 2026-12-21\nsemana_hasta: 2026-12-27\ngenerado: 2026-12-22T18:00:00.000Z\n'),
  'frontmatter Obsidian con tipo, semana y generado');

console.log('\n═══ resumen y exclusiones ═══');
ok(salida.resumen.trades === 4, 'sólo entran los de la semana (4 de 6)', String(salida.resumen.trades));
ok(salida.resumen.pnlNeto === 80, 'PnL neto 100-40+20 = 80', String(salida.resumen.pnlNeto));
ok(salida.resumen.diasOperados === 4, 'días operados: lun, mar, mié, dom');
ok(Math.abs(salida.resumen.winrate - 2 / 3) < 1e-9, 'winrate 2/3 sobre cerradas');
ok(Math.abs(salida.resumen.profitFactor - 3) < 1e-9, 'profit factor 120/40 = 3');
ok(salida.resumen.mejorDia.fecha === '2026-12-21' && salida.resumen.peorDia.fecha === '2026-12-23',
  'mejor y peor día');
ok(!salida.markdown.includes('fuera-antes') && !salida.markdown.includes('fuera-despues'),
  'los de fuera no aparecen ni en el JSON');
ok(salida.markdown.includes('sin stop escrito'), 'las señales viajan a la tabla');
ok(salida.markdown.includes('Checklist pre-sesión: 2/3 (faltó: En condiciones)'),
  'checklist del día con lo que faltó');
ok(salida.markdown.includes('Día limpio') && !salida.markdown.includes('### 2026-12-20'),
  'días de la semana sí, el de fuera no');

console.log('\n═══ JSON crudo sin capturas ═══');
const bloque = salida.markdown.split('```json\n')[1].split('\n```')[0];
let crudo = null;
try { crudo = JSON.parse(bloque); } catch (e) { /* abajo se afirma */ }
ok(!!crudo, 'el bloque JSON parsea (la cerca en la nota no lo rompe)');
ok(crudo && crudo.trades.length === 4 && Object.keys(crudo.days).length === 1,
  'JSON con 4 trades y 1 día de la semana');
ok(!salida.markdown.includes('data:image') && !salida.markdown.includes('"images"'),
  'sin capturas ni data URI en todo el archivo');
ok(crudo && crudo.cuentas.length === 1 && crudo.cuentas[0].tamano === 50000 && !('ledger' in crudo.cuentas[0]),
  'cuentas sólo nombre y tamaño');
ok(crudo && crudo.trades[0].id === 'dentro-lunes' && crudo.semana.desde === '2026-12-21',
  'crudo tal cual se guarda, ordenado por fecha');

console.log('\n═══ semana vacía ═══');
const vacia = S.build({ hoy: '2026-12-22', generado: 'x', trades: [], days: [], checksDef: [], cuentas: [] });
ok(vacia.markdown.includes('Sin operaciones esta semana.') && vacia.resumen.winrate === null,
  'sin trades lo dice y no inventa winrate');
ok(S.build({ hoy: 'basura' }) === null, 'hoy inválido → null, no un archivo mentiroso');

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
