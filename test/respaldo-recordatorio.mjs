/* EL RECORDATORIO DE COPIA DE SEGURIDAD · nada recordaba hacerla.

   `docs/LANZAMIENTO.md` lo llevaba como «el hueco más importante que queda para
   un usuario que no es el autor»: en un producto local-first, borrar los datos
   del navegador borra todo, y la copia existía sin que nada la recordara. La
   fecha del último respaldo se guardaba desde hacía tiempo y sólo se pintaba
   DENTRO del diálogo de Ajustes. Quien no lo abre no se entera nunca.

   Lo que esta prueba fija, que es donde esto se rompe:

       · SIN FECHA GUARDADA se dice «no consta», no «hace mucho». Una antigüedad
         inventada es peor que ninguna.
       · UN REGISTRO VIEJO —la cadena ISO suelta, sin recuentos— sigue valiendo:
         el aviso cae al criterio de días y la cifra de registros sale con su
         MOTIVO, nunca como un cero. Un cero ahí es indistinguible de «lo tienes
         todo copiado».
       · DESCARGAR APAGA LA BARRA, y vuelve cuando el trabajo pasa del umbral.
         Esto cuelga de que el recuento guardado y el que mide la barra salgan de
         la MISMA función: con dos fuentes quedaría una diferencia constante que
         ninguna descarga podría bajar a cero.
       · UNA DESCARGA FALLIDA NO CUENTA como copia ni como silencio.
       · «AHORA NO» se puede vaciar y SE RE-ARMA. Un silencio para siempre
         convierte el recordatorio en nada; uno que vuelve en cada recarga enseña
         a ignorarlo.
       · NO APARECE en demo, con cero registros, ni por encima de un estado peor.
       · EL SILENCIO Y LA FECHA SON DE UN DUEÑO, no del navegador. */
import { chromium } from 'playwright';
import { sirvePublicado } from './publicado.mjs';
import { arrancada, quieto } from './espera.mjs';

const fallos = [], errs = [];
const ok = (c, t, d) => { console.log(`  ${c ? '✅' : '❌'} ${t}${d != null ? '   ' + d : ''}`); if (!c) fallos.push(t); };

/* ═══ 1 · EL MODELO, SIN NAVEGADOR ═══════════════════════════════════════ */
console.log('\n═══ 1 · el modelo puro ═══');
globalThis.window = globalThis;
await import('../backup-reminder.js');
const R = globalThis.CabinaBackupReminder;
const AHORA = Date.parse('2026-11-30T12:00:00Z');
const DIA = 86400000;
const ev = x => R.evaluate(Object.assign({ now: AHORA }, x));
const c = n => ({ trades: n });

const vacia = ev({ counts: c(0) });
ok(vacia.shouldRemind === false && vacia.records === 0, 'una cabina vacía no se avisa: no hay nada que copiar');

const nunca = ev({ counts: c(12) });
ok(nunca.status === 'sin-registrar' && nunca.sinceDays === null,
   'sin registro de copia: «sin-registrar» y la antigüedad es null, no un cero', `sinceDays=${nunca.sinceDays}`);
ok(nunca.unbacked === 12 && nunca.unbackedReason === null,
   'sin ninguna copia, lo no copiado es el total: eso SÍ se puede medir', `unbacked=${nunca.unbacked}`);
ok(nunca.shouldRemind === true && nunca.dueBecause === 'registros', 'y avisa, por registros');

const pocas = ev({ counts: c(3) });
ok(pocas.shouldRemind === false, 'por debajo del umbral no avisa aunque no haya copia nunca', `${pocas.unbacked} < ${R.UMBRAL_REGISTROS}`);

const viejo = ev({ counts: c(12), last: new Date(AHORA - 20 * DIA).toISOString() });
ok(viejo.sinceDays === 20 && viejo.dueBecause === 'dias', 'una cadena ISO suelta sigue valiendo: avisa por días');
ok(viejo.unbacked === null && viejo.unbackedReason === R.SIN_RECUENTOS,
   'y lo que no se puede restar sale null CON su motivo, nunca como cero', JSON.stringify(viejo.unbackedReason));

const alDia = ev({ counts: c(12), last: R.sello(AHORA - 1000, c(12)) });
ok(alDia.status === 'al-dia' && alDia.unbacked === 0 && alDia.shouldRemind === false, 'recién copiado: cero sin copiar y sin aviso');

const crecio = ev({ counts: c(12 + R.UMBRAL_REGISTROS), last: R.sello(AHORA - 1000, c(12)) });
ok(crecio.unbacked === R.UMBRAL_REGISTROS && crecio.shouldRemind === true, 'el aviso vuelve al cruzar el umbral de registros');

const borrado = ev({ counts: { trades: 2, ideas: 20 }, last: R.sello(AHORA - 1000, { trades: 50, ideas: 0 }) });
ok(borrado.unbacked === 20, 'una sección que encogió no resta de otra que creció: lo borrado no es trabajo sin copiar', `unbacked=${borrado.unbacked}`);

const callado = ev({ counts: c(22), last: R.sello(AHORA - 1000, c(12)), dismissed: R.sello(AHORA - 500, c(22)) });
ok(callado.silenced === true && callado.shouldRemind === false, '«Ahora no» calla el aviso');
const rearmado = ev({ counts: c(22 + R.UMBRAL_REGISTROS), last: R.sello(AHORA - 1000, c(12)), dismissed: R.sello(AHORA - 500, c(22)) });
ok(rearmado.silenced === false && rearmado.shouldRemind === true, 'y se levanta cuando el trabajo pasa de ese punto');
const caducado = ev({ counts: c(22), last: R.sello(AHORA - 1000, c(12)), dismissed: R.sello(AHORA - (R.UMBRAL_DIAS + 1) * DIA, c(22)) });
ok(caducado.silenced === false, 'el silencio también caduca por plazo, sin tocar nada');

const futuro = ev({ counts: c(3), last: new Date(AHORA + 10 * DIA).toISOString() });
ok(futuro.sinceDays === null, 'una fecha posterior al reloj no produce días negativos ni un cero tranquilizador');

ok(R.leeSello(null) === null && R.leeSello('') === null && R.leeSello('no es fecha') === null && R.leeSello({}) === null,
   'la ausencia y la basura se leen como «no consta», no como una copia');
ok(R.leeSello('2026-11-01T00:00:00Z').counts === null && R.leeSello(JSON.stringify(R.sello(AHORA, c(4)))).counts.trades === 4,
   'lee las dos formas del registro: la cadena ISO vieja y el JSON nuevo');

/* ═══ 2 · LA BARRA, EN LA PÁGINA PUBLICADA ═══════════════════════════════ */
const servidor = sirvePublicado();
await new Promise(r => servidor.listen(0, '127.0.0.1', r));
const origen = `http://127.0.0.1:${servidor.address().port}`;
const b = await chromium.launch();

const LAST = 'cabina:last-backup:v1:local', DISM = 'cabina:backup-dismissed:v1:local';
const CUENTA = { id: 'a1', name: 'Cuenta A', size: 50000, dd: 2500, ddKind: 'estatico', status: 'fondeada', ledger: [] };
const op = (i) => ({ id: 't' + i, type: 'futuros', accountId: 'a1', instrument: 'MNQ', direction: 'long',
  qty: 1, entry: 21000, stop: 20980, exit: 21050, date: '2026-11-2' + (i % 10), time: '10:00' });
const semilla = (n) => {
  const trades = {};
  for (let i = 0; i < n; i++) trades['t' + i] = op(i);
  return JSON.stringify({ settings: { meta: { mx: { com: 0 } }, accounts: [CUENTA], rules: [] }, trades });
};

async function abre(opts = {}) {
  const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, reducedMotion: 'reduce', acceptDownloads: true });
  const p = await ctx.newPage();
  p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
  if (opts.datos !== null) await p.addInitScript(`try{localStorage.setItem('cabina-mnq:v1', ${JSON.stringify(opts.datos ?? semilla(12))});}catch(e){}`);
  /* Los registros del recordatorio se siembran, no se escriben desde la página
     ya arrancada: la app vuelca su estado en memoria al descargar la pestaña, así
     que un `localStorage.setItem` seguido de recargar se pierde entero. Medido,
     porque la primera versión de esta prueba lo hacía así y culpaba a la barra.
     Cada escenario es un arranque limpio, que además es lo que de verdad se
     quiere probar: que lo guardado sobrevive a cerrar y abrir. */
  if (opts.last) await p.addInitScript(`try{localStorage.setItem('${LAST}', ${JSON.stringify(opts.last)});}catch(e){}`);
  if (opts.dismissed) await p.addInitScript(`try{localStorage.setItem('${DISM}', ${JSON.stringify(opts.dismissed)});}catch(e){}`);
  await p.goto(origen + (opts.hash || '/'));
  await arrancada(p, null);
  await quieto(p);
  return { ctx, p };
}
const visible = p => p.locator('#backupBar').isVisible();
const texto = p => p.locator('#backupBarMsg').textContent();

console.log('\n═══ 2 · la barra aparece con lo que no está copiado ═══');
const { ctx, p } = await abre();
ok(await visible(p), 'con 12 registros y sin copia, la barra está visible');
const t0 = await texto(p);
ok(/12 registros/.test(t0) && /no están en ninguna copia/.test(t0), 'dice cuántos registros no están en ninguna copia', JSON.stringify(t0));
ok(/No consta ninguna copia/.test(t0), 'y dice «no consta», no una antigüedad inventada');
/* DÓNDE VIVE ES PARTE DEL CONTRATO. En flujo dentro de Inicio: una barra por
   encima de todas las pestañas empujaba la tabla del diario fuera del fold en un
   teléfono, y una tarjeta flotante tapaba el «Cancelar» del editor. Las dos cosas
   medidas, las dos revertidas. Si alguien la vuelve a mover, esto se pone rojo. */
ok(await p.evaluate(() => !!document.querySelector('.tab[data-tab="cabina"] > #backupBar')),
   'el aviso vive en flujo dentro de Inicio: no flota encima ni empuja otras pestañas');
ok(await p.evaluate(() => getComputedStyle(document.getElementById('backupBar')).position === 'static'),
   'y no es fixed: nada que pueda taparle un botón a nadie');

console.log('\n═══ 3 · el botón LLEVA a la copia, con la elección de capturas delante ═══');
await p.locator('#backupBarExport').click();
await quieto(p);
ok(await p.locator('#settingsExport').isVisible(), 'abre el diálogo de exportar, visible de verdad');
ok(await p.locator('#bkImgs').isVisible(), 'y con la opción de meter las capturas delante: elegirla es de quien copia');
ok(new URL(p.url()).hash === '#ajustes', 'y deja al usuario donde está la copia, no en Resumen');

console.log('\n═══ 4 · una descarga fallida no cuenta como copia ═══');
await p.evaluate(() => { window.realObjectURL = URL.createObjectURL; URL.createObjectURL = () => { throw new Error('download unavailable'); }; });
await p.locator('#bkExport').click();
await p.locator('#bkRetry').waitFor({ state: 'visible' });
ok((await p.locator('#bkExportStatus').textContent()).includes('Error'), 'el fallo se dice dentro del diálogo, donde se ve');
ok(await p.evaluate(k => localStorage.getItem(k), LAST) === null, 'una descarga fallida NO registra un respaldo');
await p.keyboard.press('Escape');
/* El aviso vive DENTRO de Inicio, así que su estado se lee ahí: en Ajustes no
   está oculto por el recordatorio, está oculto por la pestaña. */
await p.click('.tabbtn[data-tab="cabina"]');
await quieto(p);
ok(await visible(p), 'y la barra sigue ahí al volver a Inicio: no se apaga por haberlo intentado');

console.log('\n═══ 4b · descargar apaga la barra ═══');
await p.evaluate(() => { URL.createObjectURL = window.realObjectURL; });
await p.locator('#backupBarExport').click();
const bajando = p.waitForEvent('download');
await p.locator('#bkExport').click();
await bajando;
await quieto(p);
const guardado = JSON.parse(await p.evaluate(k => localStorage.getItem(k), LAST));
ok(guardado && guardado.at && guardado.counts && guardado.counts.trades === 12,
   'el registro guardado anota la fecha Y los recuentos de ese momento', JSON.stringify(guardado.counts));
ok((await p.locator('#bkLastBackup').textContent()).includes('descarga iniciada'), 'el rótulo de Ajustes sigue leyendo el registro nuevo');
await p.keyboard.press('Escape');
await p.click('.tabbtn[data-tab="cabina"]');
await quieto(p);
ok(!await visible(p), 'tras una descarga buena la barra desaparece');
await ctx.close();

const sello = (n, hace = 1000) => JSON.stringify(R.sello(Date.now() - hace, Object.assign({ days: 0 }, Object.fromEntries(['trades'].map(k => [k, n])))));

console.log('\n═══ 5 · y vuelve cuando el trabajo pasa del umbral ═══');
const copiado = await abre({ datos: semilla(12), last: sello(12) });
ok(!await visible(copiado.p), 'una copia que cubre todo lo que hay deja la barra apagada, también al volver a abrir');
await copiado.ctx.close();

const crecido = await abre({ datos: semilla(12 + R.UMBRAL_REGISTROS), last: sello(12) });
ok(await visible(crecido.p), 'con el umbral de registros nuevos encima de la copia, la barra vuelve');
const tc = await texto(crecido.p);
ok(new RegExp(R.UMBRAL_REGISTROS + ' registros').test(tc) && /La última copia es de/.test(tc),
   'y cuenta sólo los que llegaron después de la copia', JSON.stringify(tc));
await crecido.ctx.close();

const sinRecuentos = await abre({ datos: semilla(12), last: new Date(Date.now() - (R.UMBRAL_DIAS + 1) * DIA).toISOString() });
ok(await visible(sinRecuentos.p), 'un registro viejo —sólo la fecha— sigue avisando por días');
const tsr = await texto(sinRecuentos.p);
ok(/No se puede decir/.test(tsr) && tsr.includes(R.SIN_RECUENTOS),
   'y la cifra que no se puede medir sale con su motivo, no como un cero', JSON.stringify(tsr));
await sinRecuentos.ctx.close();

console.log('\n═══ 6 · «Ahora no» se puede vaciar y se re-arma ═══');
const callar = await abre({ datos: semilla(12 + R.UMBRAL_REGISTROS), last: sello(12) });
await callar.p.locator('#backupBarNo').click();
await quieto(callar.p);
ok(!await visible(callar.p), '«Ahora no» calla el aviso en el momento');
const anotado = await callar.p.evaluate(k => localStorage.getItem(k), DISM);
ok(anotado !== null && JSON.parse(anotado).counts.trades === 12 + R.UMBRAL_REGISTROS,
   'y anota el punto exacto en que se calló', anotado ? JSON.parse(anotado).counts.trades : 'nada');
await callar.ctx.close();

const sigueCallado = await abre({ datos: semilla(12 + R.UMBRAL_REGISTROS), last: sello(12), dismissed: anotado });
ok(!await visible(sigueCallado.p), 'el silencio sobrevive a cerrar y abrir: no reaparece en cada arranque');
await sigueCallado.ctx.close();

const rearma = await abre({ datos: semilla(12 + 2 * R.UMBRAL_REGISTROS), last: sello(12), dismissed: anotado });
ok(await visible(rearma.p), 'y se levanta solo cuando el trabajo pasa de ese punto');
await rearma.ctx.close();

const caduca = await abre({ datos: semilla(12 + R.UMBRAL_REGISTROS), last: sello(12),
  dismissed: JSON.stringify(R.sello(Date.now() - (R.UMBRAL_DIAS + 1) * DIA, { days: 0, trades: 12 + R.UMBRAL_REGISTROS })) });
ok(await visible(caduca.p), 'el silencio también caduca por plazo, sin tocar nada');
await caduca.ctx.close();

console.log('\n═══ 7 · lo que la barra calla ═══');
const vacio = await abre({ datos: null });
ok(!await visible(vacio.p), 'una cabina recién abierta y vacía no se avisa');
await vacio.ctx.close();

const pocos = await abre({ datos: semilla(3) });
ok(!await visible(pocos.p), 'por debajo del umbral tampoco, aunque no haya copia ninguna');
await pocos.ctx.close();

/* La demo se abre por su botón, en Ajustes → Datos, que es como se abre de
   verdad. Un `state.demo = true` a mano probaría el `if`, no el producto. */
const demo = await abre({ datos: semilla(12) });
ok(await visible(demo.p), 'antes de entrar en la demo la barra está visible (si no, lo de abajo no prueba nada)');
await demo.p.click('.tabbtn[data-tab="ajustes"]');
await demo.p.click('#settingsTabPrefs');
await demo.p.click('#demoToggle');
await demo.p.locator('#settingsDemoEnter').click();
await demo.p.waitForFunction(() => document.body.classList.contains('demo'), null, { timeout: 15000 });
await quieto(demo.p);
ok(!await visible(demo.p), 'en demo no aparece: los datos son inventados y la exportación está cerrada');
/* Salir de la demo es `location.reload()`, así que hay que esperar al arranque
   entero y no sólo a que caiga la clase: en mitad del arranque la barra está
   oculta a propósito, y darla por ausente ahí sería leer el silencio correcto
   como si fuera el fallo. */
await demo.p.click('#demoToggle');
await demo.p.waitForFunction(() => !document.body.classList.contains('demo'), null, { timeout: 15000 });
await arrancada(demo.p, null);
/* Salir recarga con el hash de Ajustes, que es donde estaba el botón: el aviso
   vive en Inicio, así que hay que volver ahí para leerlo. */
await demo.p.click('.tabbtn[data-tab="cabina"]');
await quieto(demo.p);
ok(await visible(demo.p), 'y al salir de la demo vuelve, con los registros de verdad');
await demo.ctx.close();

/* La separación por dueño no se puede probar con dos cuentas reales desde aquí
   —la política de red deniega la base—, así que se prueba lo que SÍ decide la
   frontera: que la clave lleva el dueño dentro. Sin esto, el silencio de una
   persona callaría el aviso de otra en el mismo navegador. */
const claves = await abre({ datos: semilla(12) });
const porDueno = await claves.p.evaluate(() => {
  const l = Object.keys(localStorage).filter(k => /^cabina:(last-backup|backup-dismissed):/.test(k));
  return l;
});
await claves.p.locator('#backupBarNo').click();
const trasCallar = await claves.p.evaluate(() => Object.keys(localStorage).filter(k => /^cabina:backup-dismissed:/.test(k)));
ok(trasCallar.length === 1 && trasCallar[0].endsWith(':local'),
   'la clave del silencio lleva el dueño dentro (aquí, «local»)', trasCallar.join(' · ') || `antes: ${porDueno.join(' · ') || 'ninguna'}`);
await claves.ctx.close();

await b.close(); servidor.close();
errs.forEach(e => ok(false, e));
console.log(`\n${fallos.length ? '❌' : '✅'} respaldo-recordatorio · ${fallos.length} fallos`);
process.exit(fallos.length ? 1 : 0);
