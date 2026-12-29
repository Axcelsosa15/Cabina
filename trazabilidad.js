/* Trazabilidad de cada centavo + escenarios de simulador.
 *
 * Modelo puro y de sólo lectura, mismo patrón que semana-export.js:
 * recibe operaciones ya calculadas por el motor (pnlEff de
 * QE.calcularTradeApp vía tradeCalc) y devuelve composiciones cuya suma
 * cuadra AL CENTAVO por construcción (aritmética en centavos enteros).
 * No toca estado, localStorage ni sync.
 *
 * El simulador NO duplica Monte Carlo: recibe la función de simulación
 * paramétrica del motor (QE.simularParametrico) y sólo arma escenarios
 * comparables encima. Sin función inyectada devuelve error honesto.
 *
 * window.CabinaTraza en navegador; importable en Node.
 */
(function (root) {
  'use strict';

  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const num = v => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null);
  /* Centavos enteros: la única forma de que una suma de dinero cuadre
     siempre. Redondeo mitad-hacia-fuera, como el motor. */
  const aCentavos = v => {
    const n = num(v);
    return n === null ? null : Math.sign(n) * Math.round(Math.abs(n) * 100);
  };
  const deCentavos = c => c / 100;

  function addDays(iso, n) {
    if (!ISO_RE.test(String(iso || ''))) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }
  function mondayOf(iso) {
    if (!ISO_RE.test(String(iso || ''))) return null;
    const [y, m, d] = iso.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    return addDays(iso, -((dow + 6) % 7));
  }

  /* Ventanas civiles ET (la fecha que archiva el diario). */
  function ventana(tipo, hoy) {
    if (!ISO_RE.test(String(hoy || ''))) return null;
    if (tipo === 'hoy') return { desde: hoy, hasta: hoy, etiqueta: 'Hoy · ' + hoy };
    if (tipo === 'semana') {
      const desde = mondayOf(hoy);
      return { desde, hasta: addDays(desde, 6), etiqueta: 'Semana · ' + desde + ' a ' + addDays(desde, 6) };
    }
    if (tipo === 'mes') {
      const desde = hoy.slice(0, 8) + '01';
      const [y, m] = hoy.split('-').map(Number);
      const hasta = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      return { desde, hasta, etiqueta: 'Mes · ' + hoy.slice(0, 7) };
    }
    if (tipo === 'todo') return { desde: '0000-01-01', hasta: '9999-12-31', etiqueta: 'Todo el historial' };
    return null;
  }

  /* Composición exacta de una cifra de PnL.
   * trades: [{id,date,time,instrument,direction,cuenta,accountId,pnlEff,rReal,setup}]
   * filtro: {desde,hasta,cuentaId?} — sin cuentaId, todas.
   * Las operaciones sin pnlEff no suman y se cuentan aparte: una cifra
   * que esconde operaciones sin resultado sería mentira. */
  function composicion(trades, filtro) {
    const f = filtro || {};
    const desde = f.desde || '0000-01-01', hasta = f.hasta || '9999-12-31';
    const lineas = [], cierresSinPnl = [];
    let sinPnl = 0, totalCent = 0, ganadoCent = 0, perdidoCent = 0;
    const porCuenta = new Map(), porFecha = new Map();
    for (const t of trades || []) {
      if (!t || !ISO_RE.test(String(t.date || ''))) continue;
      if (t.date < desde || t.date > hasta) continue;
      if (f.cuentaId && t.accountId !== f.cuentaId) continue;
      const cent = aCentavos(t.pnlEff);
      if (cent === null) {
        sinPnl++;
        const rReal = num(t.rReal);
        if (rReal !== null) cierresSinPnl.push({ id: t.id || null, fecha: t.date, hora: t.time || '', rReal });
        continue;
      }
      const linea = {
        id: t.id || null, fecha: t.date, hora: t.time || '',
        instrumento: t.instrument || '', direccion: t.direction || '',
        cuenta: t.cuenta || '', cuentaId: t.accountId || null,
        setup: t.setup || '', monto: deCentavos(cent), centavos: cent,
        rReal: num(t.rReal),
      };
      lineas.push(linea);
      totalCent += cent;
      if (cent > 0) ganadoCent += cent; else if (cent < 0) perdidoCent += -cent;
      const ck = linea.cuenta || 'sin cuenta';
      const c = porCuenta.get(ck) || { cuenta: ck, n: 0, centavos: 0 };
      c.n++; c.centavos += cent; porCuenta.set(ck, c);
      const d = porFecha.get(linea.fecha) || { fecha: linea.fecha, n: 0, centavos: 0 };
      d.n++; d.centavos += cent; porFecha.set(linea.fecha, d);
    }
    lineas.sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.hora).localeCompare(String(b.hora)));
    const sub = m => [...m.values()]
      .map(x => Object.assign({}, x, { monto: deCentavos(x.centavos) }))
      .sort((a, b) => (a.fecha || a.cuenta).localeCompare(b.fecha || b.cuenta));
    const sumaLineas = lineas.reduce((s, l) => s + l.centavos, 0);
    return {
      desde, hasta, lineas, cierresSinPnl,
      n: lineas.length, sinPnl,
      total: deCentavos(totalCent), totalCentavos: totalCent,
      ganado: deCentavos(ganadoCent), perdido: deCentavos(perdidoCent),
      porCuenta: sub(porCuenta), porFecha: sub(porFecha),
      /* Verificación por construcción: la suma de líneas ES el total. */
      diferenciaCentavos: sumaLineas - totalCent,
    };
  }

  /* Cifras derivadas con fórmula e insumos, desde la misma composición. */
  function derivadas(comp) {
    const sinMonto = Array.isArray(comp?.cierresSinPnl) ? comp.cierresSinPnl : [];
    const n = comp ? comp.n + sinMonto.length : 0;
    const nGanadoras = comp ? comp.lineas.filter(l => l.centavos > 0).length + sinMonto.filter(l => l.rReal > 0).length : 0;
    const ganado = comp ? comp.ganado : 0, perdido = comp ? comp.perdido : 0;
    const total = comp ? comp.total : 0;
    return {
      expectancy: n ? {
        valor: total / n,
        formula: 'PnL neto ÷ operaciones cerradas',
        insumos: { pnlNeto: total, operaciones: n },
        nota: sinMonto.length ? `${sinMonto.length} cerrada(s) sólo en R: PnL desconocido, media monetaria provisional` : undefined,
      } : null,
      profitFactor: perdido > 0 ? {
        valor: ganado / perdido,
        formula: 'ganado bruto ÷ perdido bruto',
        insumos: { ganado, perdido },
      } : {
        valor: null,
        formula: 'ganado bruto ÷ perdido bruto',
        insumos: { ganado, perdido },
        nota: ganado > 0 ? 'sin operaciones perdedoras: no está definido, no es infinito'
          : 'sin operaciones con resultado',
      },
      winRate: n ? {
        valor: nGanadoras / n,
        formula: 'ganadoras ÷ cerradas',
        insumos: { ganadoras: nGanadoras, cerradas: n },
        nota: sinMonto.length ? `${sinMonto.length} cerrada(s) valorada(s) por R al faltar PnL` : undefined,
      } : null,
      /* Concentración: mejor día ÷ PnL neto, LA MISMA definición que la
       * tile (futStats.bestShare). Una hoja de trazabilidad que mostrara
       * otro denominador «verificaría» una cifra distinta de la tocada.
       * Puede pasar de 100% cuando el neto es menor que el mejor día
       * (los demás días restaron): es la señal, no un error. Sin neto
       * positivo o sin día en positivo, la tile tampoco muestra cifra. */
      concentracion: (() => {
        const dias = comp && Array.isArray(comp.porFecha) ? comp.porFecha : [];
        const mejor = dias.reduce((m, d) => (m === null || d.centavos > m.centavos ? d : m), null);
        if (!mejor || !(mejor.monto > 0) || !(total > 0)) return {
          valor: null, formula: 'mejor día ÷ PnL neto del alcance',
          insumos: { pnlNeto: total },
          nota: 'sin PnL neto positivo o sin día en positivo: la concentración no está definida',
        };
        return {
          valor: mejor.monto / total,
          formula: 'mejor día ÷ PnL neto del alcance',
          insumos: { mejorDia: mejor.fecha, mejorDiaMonto: mejor.monto, pnlNeto: total },
        };
      })(),
      /* R acumulada: suma del R real registrado por operación. Las que no
       * tienen R no suman ni se inventan: se cuentan aparte, igual que
       * las operaciones sin PnL en la composición. */
      totalR: (() => {
        const conR = [...(comp ? comp.lineas : []), ...sinMonto].filter(l => l.rReal !== null);
        if (!conR.length) return {
          valor: null, formula: 'suma del R real por operación',
          insumos: { conR: 0, sinR: n },
          nota: 'ninguna operación del alcance tiene R registrado',
        };
        const suma = conR.reduce((s, l) => s + l.rReal, 0);
        return {
          valor: suma,
          formula: 'suma del R real por operación',
          insumos: { conR: conR.length, sinR: n - conR.length },
          nota: `ΣR sobre ${conR.length} operaciones con R registrado${n - conR.length ? ` · ${n - conR.length} sin R no suman` : ''}`,
        };
      })(),
      /* Mejor y peor día del alcance, desde porFecha (que ya suma cada
       * día al centavo). Con un solo día, mejor y peor son el mismo. */
      diasExtremos: (() => {
        const dias = comp && Array.isArray(comp.porFecha) ? comp.porFecha : [];
        if (!dias.length) return null;
        const mejor = dias.reduce((m, d) => (d.centavos > m.centavos ? d : m), dias[0]);
        const peor = dias.reduce((m, d) => (d.centavos < m.centavos ? d : m), dias[0]);
        return {
          mejor: { fecha: mejor.fecha, monto: mejor.monto, n: mejor.n },
          peor: { fecha: peor.fecha, monto: peor.monto, n: peor.n },
          formula: 'PnL neto del día sumando sus operaciones, al centavo',
        };
      })(),
    };
  }

  /* Máximo drawdown de la curva acumulada del alcance: mayor caída de un
   * pico a un valle POSTERIOR, con las fechas de ambos. Las líneas ya
   * vienen ordenadas por fecha y hora desde composicion(). El valor va
   * en negativo (o 0 si la curva nunca cayó desde un pico). */
  function drawdown(comp) {
    const lineas = comp ? comp.lineas : [];
    if (!lineas.length) return null;
    let acumulado = 0, pico = 0, fechaPico = lineas[0].fecha;
    let maxDDCent = 0, ddPico = lineas[0].fecha, ddValle = lineas[0].fecha, picoCent = 0;
    for (const l of lineas) {
      acumulado += l.centavos;
      if (acumulado > pico) { pico = acumulado; fechaPico = l.fecha; }
      const caida = pico - acumulado;
      if (caida > maxDDCent) { maxDDCent = caida; ddPico = fechaPico; ddValle = l.fecha; picoCent = pico; }
    }
    return {
      valor: deCentavos(-maxDDCent),
      fechaPico: ddPico, fechaValle: ddValle,
      picoAcumulado: deCentavos(picoCent),
      formula: 'mayor caída pico → valle posterior de la curva acumulada del alcance',
      insumos: { operaciones: lineas.length },
    };
  }

  /* Balance de una cuenta = tamaño + ganancia previa (si se declara) +
     PnL de sus operaciones + depósitos − payouts − fees. Cada término es
     una línea trazable; la suma cuadra al centavo con el balance mostrado
     si los insumos son los mismos que usa la pantalla de cuentas.
     En Cabina el balance de la tarjeta NO resta fees (se pagan con la
     tarjeta, no salen del saldo de la firma: acctAggCrudo): quien componga
     ese balance pasa feesEnBalance:false y las fees vuelven en
     `informativo`, fuera de la suma pero nunca escondidas. Sin la bandera
     el comportamiento histórico no cambia. `movimientos` (ledger) se
     normaliza con signo por tipo para el drill-down. */
  function composicionBalance(cuenta, comp) {
    const c = cuenta || {};
    const terminos = [
      { concepto: 'Tamaño inicial', monto: num(c.size) || 0 },
      ...(c.base != null ? [{ concepto: 'Ganancia previa', monto: num(c.base) || 0 }] : []),
      { concepto: 'PnL de operaciones', monto: comp ? comp.total : 0, detalle: comp },
      { concepto: 'Depósitos', monto: num(c.deposits) || 0 },
      { concepto: 'Payouts', monto: -(num(c.payouts) || 0) },
      ...(c.feesEnBalance === false ? [] : [{ concepto: 'Fees', monto: -(num(c.fees) || 0) }]),
    ].map(t => Object.assign({}, t, { centavos: aCentavos(t.monto) || 0 }));
    const informativo = c.feesEnBalance === false && num(c.fees)
      ? [{ concepto: 'Fees (fuera del balance: se pagan con tu tarjeta)',
           monto: -(num(c.fees) || 0), centavos: aCentavos(-(num(c.fees) || 0)) || 0 }]
      : [];
    const movs = (Array.isArray(c.movimientos) ? c.movimientos : [])
      .filter(e => e && (e.kind === 'deposit' || e.kind === 'payout' || e.kind === 'fee'))
      .map(e => {
        const magnitud = Math.abs(num(e.amount) || 0);
        const monto = e.kind === 'deposit' ? magnitud : -magnitud;
        return { fecha: String(e.date || ''), tipo: e.kind,
          concepto: e.kind === 'deposit' ? 'Depósito' : e.kind === 'payout' ? 'Payout' : 'Fee',
          nota: String(e.note || ''), monto, centavos: aCentavos(monto) || 0,
          enBalance: e.kind !== 'fee' || c.feesEnBalance !== false };
      })
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
    const totalCent = terminos.reduce((s, t) => s + t.centavos, 0);
    return { terminos, informativo, movimientos: movs,
      total: deCentavos(totalCent), totalCentavos: totalCent, diferenciaCentavos: 0 };
  }

  /* Escenarios comparables sobre QE.simularParametrico (inyectado).
   * params: {riesgo, acierto(0..100), payoffR, operaciones, colchon, objetivo}
   * Conservador/Base/Agresivo = riesgo ×0.5 / ×1 / ×2 sobre la misma
   * hipótesis; el colchón y el objetivo se expresan en unidades de riesgo
   * de cada escenario, que es lo que el motor espera. */
  function escenarios(simularParametrico, params) {
    if (typeof simularParametrico !== 'function')
      return { error: 'sin motor de simulación: no se inventa un número' };
    const p = params || {};
    const riesgo = num(p.riesgo), acierto = num(p.acierto), payoff = num(p.payoffR);
    const ops = Math.max(1, Math.round(num(p.operaciones) || 100));
    const colchon = num(p.colchon), objetivo = num(p.objetivo) || 0;
    if (!(riesgo > 0) || acierto === null || !(payoff > 0) || !(colchon > 0))
      return { error: 'faltan parámetros válidos (riesgo, acierto, payoff, colchón)' };
    const defs = [
      { nombre: 'Conservador', mult: 0.5 },
      { nombre: 'Base', mult: 1 },
      { nombre: 'Agresivo', mult: 2 },
    ];
    const salida = defs.map(d => {
      const r = riesgo * d.mult;
      const res = simularParametrico({
        acierto, gananciaR: payoff,
        colchonUnidades: colchon / r,
        objetivoUnidades: objetivo > 0 ? objetivo / r : 0,
        maxOperaciones: ops, caminos: 4000,
      });
      const v = res && res.ok ? res.value : null;
      return {
        nombre: d.nombre, riesgo: r,
        pRuina: v ? v.pQuemar : null,
        pObjetivo: v ? v.pPasar : null,
        mediana: v ? v.medianaFinal * r : null,
        p05: v && v.p05Final != null ? v.p05Final * r : null,
        p95: v && v.p95Final != null ? v.p95Final * r : null,
        esperanzaPorOp: v ? v.esperanzaR * r : null,
        error: v ? null : (res && res.error ? String(res.error.message || res.error) : 'sin resultado'),
      };
    });
    return { escenarios: salida, params: { riesgo, acierto, payoffR: payoff, operaciones: ops, colchon, objetivo } };
  }

  const API = { ventana, composicion, derivadas, drawdown, composicionBalance, escenarios, aCentavos, mondayOf };
  root.CabinaTraza = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
