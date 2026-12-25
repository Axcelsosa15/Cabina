/* Recap mensual útil (#162) · modelo puro: mes-export.js.
   Mes civil ET, Markdown con frontmatter Obsidian, comparación contra el
   mes anterior y fuga con evidencia. Datos sintéticos (protocolo 5). */
import '../mes-export.js';
const M = globalThis.CabinaMes;

const fallos = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

console.log('\n═══ mes civil ═══');
ok(M.mesDe('2026-12-25') === '2026-12', 'fecha → su mes');
ok(M.mesDe('2026-12') === '2026-12', 'mes se queda');
ok(M.mesDe('basura') === null && M.mesDe('2026-13') === null, 'mes inválido → null');
const dic = M.rangoMes('2026-12');
ok(dic.desde === '2026-12-01' && dic.hasta === '2026-12-31' && dic.nombre === 'diciembre de 2026',
  'diciembre completo', dic.desde + ' → ' + dic.hasta);
ok(M.rangoMes('2027-02').hasta === '2027-02-28', 'febrero no bisiesto cierra el 28');
ok(M.mesAnterior('2027-01') === '2026-12', 'enero compara contra diciembre anterior');

const trade = (id, date, pnlEff, extra = {}) => Object.assign({
  date, time: '09:45', instrument: 'MNQ', direction: 'long', contratos: 2,
  entry: 21000, exit: 21010, pnlEff, rReal: pnlEff == null ? null : pnlEff / 100,
  setup: 'EMA pullback', cuenta: 'Cuenta sintética', senales: [], tags: '', notes: '',
  crudo: { id, type: 'futuros', date, instrument: 'MNQ', direction: 'long', qty: 2,
    entry: 21000, exit: 21010, images: [{ id: 'img1', data: 'data:image/png;base64,AAAA' }] },
}, extra);

const salida = M.build({
  mes: '2026-12',
  generado: '2026-12-25T18:00:00.000Z',
  trades: [
    trade('dic-1', '2026-12-01', 200),
    trade('dic-2', '2026-12-02', 100, { time: '13:15' }),
    trade('dic-3', '2026-12-03', -80, { setup: '', senales: ['sin stop escrito'] }),
    trade('dic-4', '2026-12-04', -60, { setup: '', senales: ['sin stop escrito'], time: '14:00' }),
    trade('dic-5', '2026-12-04', 40),
    trade('dic-abierta', '2026-12-05', null),
    trade('nov-1', '2026-11-10', 50),
    trade('nov-2', '2026-11-11', -50),
    trade('ene-fuera', '2027-01-04', 999),
  ],
  days: [
    { date: '2026-12-01', checks: { levels: true, bias: true }, result: 200, broke: false, closed: true },
    { date: '2026-12-03', checks: { levels: true }, result: -80, broke: true, note: 'Entré sin stop' },
    { date: '2026-12-04', checks: { levels: true }, result: -20, broke: false },
    { date: '2026-11-10', checks: {}, result: 999, note: 'mes anterior, no entra en días' },
  ],
  checksDef: [{ id: 'levels', t: 'Niveles marcados' }, { id: 'bias', t: 'Sesgo definido' }],
  cuentas: [{ id: 'a1', nombre: 'Cuenta sintética', tamano: 50000 }],
});

console.log('\n═══ archivo y frontmatter ═══');
ok(salida.filename === 'cabina-mes-2026-12.md', 'nombre con el mes', salida.filename);
ok(salida.markdown.startsWith('---\ntipo: recap-mensual\nmes: 2026-12\ndesde: 2026-12-01\nhasta: 2026-12-31\n'),
  'frontmatter Obsidian con tipo, mes y rango');
ok(salida.markdown.includes('# Recap de diciembre de 2026'), 'título con el mes en español');

console.log('\n═══ resumen del mes ═══');
ok(salida.resumen.trades === 6 && salida.resumen.cerradas === 5 && salida.resumen.abiertas === 1,
  'sólo diciembre: 6 ops, 5 cerradas, 1 sin PnL');
ok(salida.resumen.pnlNeto === 200, 'PnL neto 200+100-80-60+40 = 200', String(salida.resumen.pnlNeto));
ok(salida.resumen.rTotal === 2, 'R total = 2.00R', String(salida.resumen.rTotal));
ok(salida.resumen.expectancy === 40, 'expectancy 200/5 = $40', String(salida.resumen.expectancy));
ok(Math.abs(salida.resumen.winrate - 3 / 5) < 1e-9, 'winrate 3/5');
ok(Math.abs(salida.resumen.profitFactor - 340 / 140) < 1e-9, 'profit factor 340/140');
ok(salida.resumen.diasOperados === 5 && salida.resumen.diasVerdes === 2 && salida.resumen.diasRojos === 2,
  'días operados 5, verdes 2, rojos 2 (el 5 dic sigue abierta, sin PnL)');
ok(salida.resumen.mejorDia.fecha === '2026-12-01' && salida.resumen.peorDia.fecha === '2026-12-03',
  'mejor y peor día');
ok(salida.resumen.rachaVerde === 2 && salida.resumen.rachaRoja === 2,
  'rachas: 1-2 dic verdes, 3-4 dic rojos');
ok(!salida.markdown.includes('ene-fuera') && !salida.markdown.includes('nov-1'),
  'fuera del mes no aparece ni en el JSON');

console.log('\n═══ comparación, setups, franjas, proceso y fuga ═══');
ok(salida.resumen.anterior && salida.resumen.anterior.pnlNeto === 0 &&
  salida.markdown.includes('contra $0.00 de noviembre de 2026 (+$200.00)'),
  'compara contra noviembre con delta firmado');
ok(salida.markdown.includes('| EMA pullback | 3 | 100% | $340.00 | $113.33 | 3.40R |'),
  'expectancy por setup con evidencia');
ok(salida.markdown.includes('| sin setup | 2 | 0% | -$140.00 | -$70.00 | -1.40R |'),
  'sin setup se nombra, no se esconde');
ok(salida.markdown.includes('| 9:30–11:00 | 3 |') && salida.markdown.includes('| 12:30–16:00 | 2 |'),
  'franjas ET por hora registrada');
ok(salida.resumen.reglasRotas === 1 && salida.markdown.includes('Reglas rotas: 1 día(s) (2026-12-03)'),
  'regla rota con fecha');
ok(salida.markdown.includes('Checklist completo: 1 día(s), resultado medio $200.00') &&
  salida.markdown.includes('Checklist incompleto: 2 día(s), resultado medio -$50.00'),
  'checklist contra resultado');
ok(salida.resumen.fuga && salida.resumen.fuga.pnl === -140 && salida.resumen.fuga.ops === 2,
  'fuga principal con ops y total', salida.resumen.fuga && salida.resumen.fuga.nombre);
ok(salida.markdown.includes('2026-12-03, 2026-12-04'), 'la fuga trae sus fechas como evidencia');

console.log('\n═══ JSON crudo sin capturas ═══');
const bloque = salida.markdown.split('```json\n')[1].split('\n```')[0];
let crudo = null;
try { crudo = JSON.parse(bloque); } catch (e) { /* abajo se afirma */ }
ok(!!crudo && crudo.trades.length === 6 && Object.keys(crudo.days).length === 3,
  'JSON con 6 trades y 3 días del mes');
ok(!salida.markdown.includes('data:image') && !salida.markdown.includes('"images"'),
  'sin capturas ni data URI en todo el archivo');

console.log('\n═══ mes vacío honesto ═══');
const vacio = M.build({ mes: '2026-12', generado: 'x', trades: [], days: [], checksDef: [], cuentas: [] });
ok(vacio.markdown.includes('Sin operaciones este mes.') && vacio.resumen.winrate === null &&
  vacio.resumen.pnlNeto === 0 && vacio.resumen.fuga === null,
  'sin trades lo dice y no inventa winrate ni fuga');
ok(vacio.markdown.includes('Sin operaciones en noviembre de 2026'),
  'sin mes anterior lo dice, no compara contra nada');
const soloMes = M.build({ hoy: '2026-12-25', generado: 'x', trades: [], days: [] });
ok(soloMes.filename === 'cabina-mes-2026-12.md', 'sin mes explícito usa el de hoy (civil ET)');
ok(M.build({ mes: 'basura' }) === null, 'mes inválido → null, no un archivo mentiroso');

console.log(fallos.length ? `\n❌ ${fallos.length} fallo(s)` : '\n✅ todo verde');
process.exit(fallos.length ? 1 : 0);
