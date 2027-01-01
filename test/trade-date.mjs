/* T11 (parte) · trade date CME vs fecha civil ET, con DST.
   Modelo puro: trade-date.js. days/<fecha> sigue siendo civil. */
import '../trade-date.js';
const TD = globalThis.CabinaCmeDay;

const fallos = [];
const ok = (c, t, d) => {
  console.log(`  ${c ? '✅' : '❌'} ${t}${d == null ? '' : ' · ' + d}`);
  if (!c) fallos.push(t);
};

console.log('\n═══ rollover 18:00 ET ═══');
ok(TD.cmeTradeDate({ date: '2026-09-14', min: 17 * 60 + 59 }) === '2026-09-14',
  '17:59 ET: trade date = civil');
ok(TD.cmeTradeDate({ date: '2026-09-14', min: 18 * 60 }) === '2026-09-15',
  '18:00 ET: trade date = día civil + 1');
ok(TD.cmeTradeDate({ date: '2026-09-14', min: 23 * 60 + 30 }) === '2026-09-15',
  '23:30 ET: sigue el trade date del día siguiente');
ok(TD.cmeTradeDate({ date: '2026-09-15', min: 0 }) === '2026-09-15',
  '00:00 civil: trade date vuelve a coincidir');
ok(TD.cmeTradeDate({ date: '2026-09-13', min: 18 * 60 }) === '2026-09-14',
  'domingo 18:00 ET: abre el trade date del lunes');

console.log('\n═══ DST primavera / otoño (hora de pared ET) ═══');
/* 2026-03-08: entra EDT a las 02:00. 18:00 sigue siendo minuto 1080 de pared. */
ok(TD.cmeTradeDate({ date: '2026-03-08', min: 17 * 60 + 59 }) === '2026-03-08',
  'primavera 17:59 ET: sin rollover');
ok(TD.cmeTradeDate({ date: '2026-03-08', min: 18 * 60 }) === '2026-03-09',
  'primavera 18:00 ET: rollover (EDT)');
/* 2026-11-01: vuelve EST a las 02:00. */
ok(TD.cmeTradeDate({ date: '2026-11-01', min: 18 * 60 }) === '2026-11-02',
  'otoño 18:00 ET: rollover (EST)');
ok(TD.cmeTradeDate({ date: '2026-12-31', min: 18 * 60 }) === '2027-01-01',
  'cambio de año en el rollover');

console.log('\n═══ ofTrade ═══');
ok(TD.ofTrade({ type: 'futuros', date: '2026-09-14', time: '19:05' }) === '2026-09-15',
  'con hora 19:05 ET el brokerTradeDate es +1');
ok(TD.ofTrade({ type: 'futuros', date: '2026-09-14', time: '10:00' }) === '2026-09-14',
  'con hora 10:00 ET coincide con date');
ok(TD.ofTrade({ type: 'futuros', date: '2026-09-14' }, { date: '2026-09-14', min: 19 * 60 }) === '2026-09-15',
  'sin hora, mismo día civil que ahora ≥18:00: usa el reloj');
ok(TD.ofTrade({ type: 'futuros', date: '2026-09-10' }, { date: '2026-09-14', min: 19 * 60 }) === '2026-09-10',
  'histórico sin hora: no adivina el rollover');
ok(TD.ofTrade({ type: 'inversion', date: '2026-09-14', time: '19:05' }) === null,
  'inversiones: no aplica trade date CME');
ok(TD.cmeTradeDate(null) === null && TD.cmeTradeDate({ date: 'no' }) === null,
  'entrada ilegal → null');

ok(TD.ROLL_MIN === 18 * 60, 'rollover documentado a las 18:00');
ok(TD.addIsoDays('2026-02-28', 1) === '2026-03-01', 'addIsoDays cruza mes');

console.log('\n═══ fechas y horas inválidas no inventan una sesión ═══');
for (const date of ['2026-02-30','2026-02-29','2026-13-01','2026-00-15','2026-04-31','0000-01-01']) {
  ok(TD.cmeTradeDate({date,min:1080}) === null && TD.cmeTradeDate({date,min:100}) === null, 'fecha civil inválida rechazada: ' + date);
  ok(TD.ofTrade({type:'futuros',date}) === null, 'sin hora no devuelve fecha inválida: ' + date);
}
for (const min of [-1,1440,1080.5,Infinity]) {
  ok(TD.cmeTradeDate({date:'2026-12-29',min}) === null, 'minuto ET inválido no mueve el día: ' + min);
}
for (const time of ['25:00','17:99','19:30junk','19:30:60','23:','no']) {
  ok(TD.ofTrade({type:'futuros',date:'2026-12-29',time}, {date:'2026-12-29',min:1140}) === null,
    'hora inválida no cae al reloj ni inventa trade date: ' + time);
}
ok(TD.addIsoDays('2028-02-29',1) === '2028-03-01', 'día bisiesto válido');
ok(TD.addIsoDays('0099-12-31',1) === '0100-01-01', 'años anteriores a 100 no saltan a 1900');
ok(TD.addIsoDays('9999-12-31',1) === null, 'rollover fuera del rango ISO no devuelve año parcial');
ok(TD.ofTrade({type:'futuros',date:'2026-12-29',time:'19:30:40'}) === '2026-12-30', 'hora válida con segundos conserva rollover');
ok(TD.ofTrade({type:'futuros',date:'2026-12-29',time:'19:30:40.125'}) === '2026-12-30', 'segundos fraccionarios legales conservan rollover');
ok(TD.ofTrade({type:'futuros',date:'2026-12-29',time:'9:30'}) === '2026-12-29', 'hora de un dígito compatible con históricos');
ok(TD.ofTrade({type:'futuros',date:'2026-12-29',time:' 19:30 '}) === '2026-12-30', 'espacios exteriores no alteran hora legal');
ok(TD.cmeTradeDate({date:'2026-12-29',min:'1080'}) === '2026-12-30', 'minuto decimal como texto compatible');
ok(TD.cmeTradeDate({date:'2026-12-29'}) === '2026-12-29', 'sin minuto conocido conserva fecha civil');
const invalidSeal = TD.seal({type:'futuros',date:'2026-12-29',time:'25:00'}, {prev:null});
ok(!Object.hasOwn(invalidSeal,'brokerTradeDate'), 'alta inválida no sella una sesión inexistente');

console.log('\n═══ seal al editar fecha/hora ═══');
{
  const alta = TD.seal({ type: 'futuros', date: '2026-09-14', time: '19:00', source: 'quick_add' }, { prev: null });
  ok(alta.brokerTradeDate === '2026-09-15', 'alta nocturna sella +1', alta.brokerTradeDate);
  const edit = TD.seal({ type: 'futuros', date: '2026-09-14', time: '10:00', source: 'quick_add', brokerTradeDate: '2026-09-15' },
    { prev: { brokerTradeDate: '2026-09-15' } });
  ok(!Object.prototype.hasOwnProperty.call(edit, 'brokerTradeDate'),
    'editar a hora de mañana quita el brokerTradeDate obsoleto', JSON.stringify(edit));
  const adelante = TD.seal({ type: 'futuros', date: '2026-09-16', time: '10:00', source: 'manual', brokerTradeDate: '2026-09-15' },
    { prev: { brokerTradeDate: '2026-09-15' } });
  ok(!Object.prototype.hasOwnProperty.call(adelante, 'brokerTradeDate'),
    'mover date adelante no deja un brokerTradeDate anterior a date');
  const imp = { type: 'futuros', date: '2026-09-14', time: '19:00', source: 'import:csv' };
  TD.seal(imp, { prev: { date: '2026-09-14', source: 'import:csv' } });
  ok(!Object.prototype.hasOwnProperty.call(imp, 'brokerTradeDate'),
    'importada sin el campo: editar no lo inventa');
  const sinHora = TD.seal(
    { type: 'futuros', date: '2026-09-14', source: 'manual', note: 'x', brokerTradeDate: '2026-09-15' },
    { prev: { type: 'futuros', date: '2026-09-14', source: 'manual', brokerTradeDate: '2026-09-15' },
      nowEt: { date: '2026-09-15', min: 10 * 60 } });
  ok(sinHora.brokerTradeDate === '2026-09-15',
    'editar nota al día siguiente sin tocar date/time conserva brokerTradeDate',
    sinHora.brokerTradeDate);
  const noche = TD.seal(
    { type: 'futuros', date: '2026-09-14', source: 'manual', note: 'y' },
    { prev: { type: 'futuros', date: '2026-09-14', source: 'manual' },
      nowEt: { date: '2026-09-14', min: 19 * 60 } });
  ok(!Object.prototype.hasOwnProperty.call(noche, 'brokerTradeDate'),
    'editar nota tras 18:00 sin hora no inventa un trade date nocturno');
}

console.log(`\n  fallos: ${fallos.length}${fallos.length ? ' → ' + fallos.join(' · ') : ''}`);
process.exit(fallos.length ? 1 : 0);
