/* Inside tools matemáticas de Cabina.
 *
 * Capa pura y sin estado: NO crea un segundo motor. Las probabilidades de
 * racha, la ruina paramétrica, el dimensionado y las especificaciones de
 * contrato se inyectan desde QuantEngine (QE). Aquí sólo viven las fórmulas
 * cerradas que la interfaz aún no exponía de forma editable (Kelly completo
 * y medio Kelly, break-even, expectancy) y la composición de resultados con
 * fórmula e insumos trazables.
 *
 * El drawdown esperado se estima con el generador sembrado de QE sobre el
 * mismo modelo binomial fijo (+payoffR / −1R) que usa simularParametrico;
 * se etiqueta como Monte Carlo, nunca como medición histórica.
 *
 * window.CabinaInsideTools en navegador; importable en Node.
 */
(function (root) {
  'use strict';

  const num = v => (v !== '' && v != null && Number.isFinite(Number(v)) ? Number(v) : null);
  const round = (v, d) => {
    if (!Number.isFinite(v)) return null;
    const f = 10 ** (d == null ? 6 : d);
    const scaled = v * f;
    // A finite large number is already integral at this precision. Avoid
    // leaking Infinity only because the display scaling overflowed.
    return Number.isFinite(scaled) ? Math.round(scaled) / f : v;
  };

  function probabilidad(winRate) {
    let p = num(winRate);
    if (p === null) return null;
    if (p > 1) p /= 100;
    return p > 0 && p < 1 ? p : null;
  }

  /* Ventaja cerrada. payoff b = ganancia media / pérdida media, en R.
   * Kelly para Bernoulli con ganancia b y pérdida 1:
   *   f* = p − (1−p)/b.  Medio Kelly = la mitad de f*.
   * Break-even: pBE = 1/(1+b). Expectancy: E[R] = p·b − (1−p). */
  function ventaja(params) {
    const x = params || {};
    const p = probabilidad(x.winRate);
    const b = num(x.payoffR);
    const riesgo = num(x.riskUSD);
    const colchon = num(x.cushionUSD);
    if (p === null || !(b > 0)) return { error: 'win rate entre 0 y 100% (sin llegar a los extremos) y payoff mayor que cero' };
    const q = 1 - p;
    const kellyCompleto = p - q / b;
    const expectancyR = p * b - q;
    return {
      p, q, payoffR: b,
      breakEvenWinRate: 1 / (1 + b),
      expectancyR: round(expectancyR),
      expectancyUSD: riesgo > 0 ? round(expectancyR * riesgo, 2) : null,
      kellyCompleto: round(kellyCompleto),
      kellyMedio: round(kellyCompleto / 2),
      kellyCuarto: round(kellyCompleto / 4),
      /* El % de Kelly no dimensiona nada hasta convertirlo a $ sobre el
       * capital que de verdad se puede perder: el colchón. Sin colchón
       * válido, o con ventaja no positiva, no hay cifra que mostrar. */
      riesgoKellyUSD: colchon > 0 && kellyCompleto > 0 ? round(kellyCompleto * colchon, 2) : null,
      riesgoMedioKellyUSD: colchon > 0 && kellyCompleto > 0 ? round(kellyCompleto / 2 * colchon, 2) : null,
      kellyAplicado: kellyCompleto > 0 ? null : 'fracción óptima: no operar con ventaja no positiva',
      formulas: {
        kelly: 'f* = p − (1−p) / b',
        breakEven: 'pBE = 1 / (1 + b)',
        expectancy: 'E[R] = p·b − (1−p); E[$] = E[R] × riesgo por operación',
      },
      insumos: { winRate: p, payoffR: b, riskUSD: riesgo },
    };
  }

  /* Probabilidades exactas de racha usando QE.probabilidadDeRacha inyectada. */
  function rachas(probabilidadDeRacha, params) {
    if (typeof probabilidadDeRacha !== 'function')
      return { error: 'sin QE.probabilidadDeRacha: no se inventa una probabilidad' };
    const x = params || {};
    const p = probabilidad(x.winRate);
    const horizon = Math.round(num(x.horizon) || 0);
    const lengths = [...new Set((x.lengths || []).map(v => Math.round(num(v))).filter(v => v > 0))].sort((a, b) => a - b);
    if (p === null || !(horizon > 0) || !lengths.length) return { error: 'faltan win rate, horizonte o longitudes de racha válidas' };
    const q = 1 - p;
    return {
      probPerdida: q, horizon,
      filas: lengths.map(k => ({ perdidasSeguidas: k, probabilidad: probabilidadDeRacha(q, k, horizon) })),
      /* La misma función exacta de QE con p en vez de q: la racha ganadora
       * no necesita un segundo cálculo, sólo el espejo honesto. */
      filasGanadoras: lengths.map(k => ({ ganadasSeguidas: k, probabilidad: probabilidadDeRacha(p, k, horizon) })),
      formula: 'P(al menos k pérdidas seguidas en n operaciones), programación dinámica exacta de QE',
      formulaGanadoras: 'P(al menos k ganadas seguidas en n operaciones), la misma programación dinámica de QE con p',
      insumos: { winRate: p, probPerdida: q, horizon, lengths },
    };
  }

  /* Recuperación de una caída: perder d% exige ganar d/(1−d) sólo para
   * volver al pico. Es la asimetría que quema cuentas: −50% no se arregla
   * con +50%, se arregla con +100%. Cerrada, sin motor. */
  function recuperacion(params) {
    const x = params || {};
    const d = num(x.caidaPct);
    if (d === null || !(d > 0) || d >= 100) return { error: 'caída entre 0% y 100% (sin llegar a 100%: desde ahí no hay vuelta)' };
    const f = d / 100;
    const necesaria = f / (1 - f);
    const tabla = [10, 20, 25, 33.33, 50, 66.67, 75].map(v => ({
      caidaPct: v, necesariaPct: round(v / (100 - v) * 100, 2),
    }));
    return {
      caidaPct: d,
      necesariaPct: round(necesaria * 100, 2),
      necesariaR: x.riesgoUSD > 0 && num(x.caidaUSD) > 0
        ? round(num(x.caidaUSD) / num(x.riesgoUSD), 4) : null,
      tabla,
      formula: 'ganancia necesaria = caída ÷ (1 − caída), sobre el capital que queda',
      insumos: { caidaPct: d },
    };
  }

  /* Ritmo: a la expectancy actual, cuántas operaciones hacen falta EN
   * ESPERANZA para un objetivo (o para agotar el colchón si la ventaja es
   * negativa). Es una media, no una promesa: la varianza manda y para eso
   * están ruina y drawdown esperado. Si E ≤ 0 y hay objetivo, la respuesta
   * honesta es que a este ritmo no se llega. */
  function ritmo(params) {
    const x = params || {};
    const v = ventaja(x);
    if (v.error) return { error: v.error };
    const objetivo = num(x.targetUSD), colchon = num(x.cushionUSD);
    const riesgo = num(x.riskUSD);
    if (!(riesgo > 0)) return { error: 'falta el riesgo por operación para pasar la expectancy a dólares' };
    // No reutilizar la cifra redondeada para decidir el signo o el cociente.
    const edge = v.p === v.breakEvenWinRate ? 0 : v.p * v.payoffR - v.q;
    const e = edge * riesgo;
    if (!Number.isFinite(e)) return { error: 'expectancy fuera del rango representable' };
    const pasos = (capital, diferencia) => {
      if (!(capital > 0) || !(diferencia > 0)) return null;
      const n = Math.max(1, Math.ceil(capital / diferencia));
      return Number.isSafeInteger(n) ? n : null;
    };
    const opsObjetivo = pasos(objetivo, e), opsColchon = pasos(colchon, -e);
    const objetivoFueraRango = objetivo > 0 && edge > 0 && opsObjetivo === null;
    const colchonFueraRango = colchon > 0 && edge < 0 && opsColchon === null;
    return {
      expectancyUSD: e,
      opsObjetivo, opsColchon, objetivoFueraRango, colchonFueraRango,
      nota: objetivoFueraRango || colchonFueraRango ? 'el número de operaciones supera la precisión representable: no se afirma una cifra'
        : objetivo > 0 && e <= 0 ? 'con expectancy no positiva el objetivo no se alcanza en esperanza: sube la media, no el tamaño'
        : e < 0 ? 'con expectancy negativa cada operación acerca el colchón a cero en esperanza'
        : 'media estadística sobre operaciones independientes; la racha real la miden ruina y drawdown esperado',
      formula: 'operaciones ≈ objetivo ÷ E[$] por operación (techo); con E[$] < 0, colchón ÷ |E[$]| (techo)',
      insumos: { winRate: v.p, payoffR: v.payoffR, riskUSD: num(x.riskUSD), targetUSD: objetivo, cushionUSD: colchon },
    };
  }

  /* Riesgo de ruina del modelo paramétrico ya existente en QE. El colchón
   * y el objetivo se convierten a unidades del riesgo elegido. */
  function ruina(simularParametrico, params) {
    if (typeof simularParametrico !== 'function')
      return { error: 'sin QE.simularParametrico: no se inventa una probabilidad' };
    const x = params || {};
    const p = probabilidad(x.winRate), b = num(x.payoffR);
    const riesgo = num(x.riskUSD), colchon = num(x.cushionUSD);
    const objetivo = Math.max(0, num(x.targetUSD) || 0);
    const horizon = Math.round(num(x.horizon) || 100);
    if (p === null || !(b > 0) || !(riesgo > 0) || !(colchon > 0) || !(horizon > 0))
      return { error: 'faltan win rate, payoff, riesgo, colchón u horizonte válidos' };
    const res = simularParametrico({
      acierto: p * 100, gananciaR: b,
      colchonUnidades: colchon / riesgo,
      objetivoUnidades: objetivo / riesgo,
      maxOperaciones: horizon, caminos: 4000,
    });
    if (!res || !res.ok) return { error: res && res.error ? String(res.error.message || res.error) : 'sin resultado de simulación' };
    const v = res.value;
    return {
      pRuina: v.pQuemar, pObjetivo: v.pPasar,
      esperanzaR: v.esperanzaR, medianaFinalUSD: v.medianaFinal * riesgo,
      errorEstandar: v.errorEstandar, yaQuemada: !!v.yaQuemada,
      formula: 'QE.simularParametrico: caminos binomiales +payoffR / −1R hasta colchón u objetivo',
      insumos: { winRate: p, payoffR: b, riskUSD: riesgo, cushionUSD: colchon, targetUSD: objetivo, horizon, colchonUnidades: colchon / riesgo },
    };
  }

  /* Drawdown máximo esperado (media) y percentiles en el horizonte, Monte
   * Carlo sembrado de QE. Devuelve R y USD. Si falta QE.rng, error honesto. */
  function drawdownEsperado(qe, params) {
    if (!qe || typeof qe.rng !== 'function' || typeof qe.cuantil !== 'function')
      return { error: 'sin QE.rng/QE.cuantil: no se inventa un drawdown' };
    const x = params || {};
    const p = probabilidad(x.winRate), b = num(x.payoffR), riesgo = num(x.riskUSD);
    const horizon = Math.round(num(x.horizon) || 100);
    const caminos = Math.min(10000, Math.max(100, Math.round(num(x.caminos) || 4000)));
    if (p === null || !(b > 0) || !(riesgo > 0) || !(horizon > 0)) return { error: 'faltan win rate, payoff, riesgo u horizonte válidos' };
    const next = qe.rng(x.semilla == null ? 776622911 : x.semilla);
    const maximos = new Array(caminos);
    for (let i = 0; i < caminos; i++) {
      let equity = 0, peak = 0, maxDD = 0;
      for (let t = 0; t < horizon; t++) {
        equity += next() < p ? b : -1;
        if (equity > peak) peak = equity;
        if (peak - equity > maxDD) maxDD = peak - equity;
      }
      maximos[i] = maxDD;
    }
    const mediaR = maximos.reduce((s, v) => s + v, 0) / caminos;
    const q = z => qe.cuantil(maximos, z);
    return {
      mediaR: round(mediaR, 4), mediaUSD: round(mediaR * riesgo, 2),
      medianaR: round(q(0.5), 4), medianaUSD: round(q(0.5) * riesgo, 2),
      p90R: round(q(0.9), 4), p90USD: round(q(0.9) * riesgo, 2),
      caminos,
      formula: 'media y percentiles del máximo (pico − valle) por camino binomial +payoffR / −1R; Monte Carlo sembrado de QE',
      insumos: { winRate: p, payoffR: b, riskUSD: riesgo, horizon, caminos },
    };
  }

  /* Stop por volatilidad: volatilidad en puntos × multiplicador, subido a la
   * rejilla del contrato, más un colchón en ticks. La especificación viene
   * de QE.resolveContract; aquí no hay una segunda tabla de contratos. */
  function stopPorVolatilidad(spec, params) {
    const x = params || {};
    const vol = num(x.volatilidadPuntos), mult = num(x.multiplicador);
    const buffer = Math.max(0, Math.round(num(x.bufferTicks) || 0));
    if (!spec || !(spec.tickSize > 0) || !(spec.tickValue > 0)) return { error: 'contrato sin especificación de tick válida' };
    if (!(vol > 0) || !(mult > 0)) return { error: 'volatilidad y multiplicador deben ser mayores que cero' };
    const puntosBrutos = vol * mult;
    const ticksSinBuffer = Math.ceil(puntosBrutos / spec.tickSize - 1e-9);
    const ticks = ticksSinBuffer + buffer;
    return {
      symbol: spec.symbol, tickSize: spec.tickSize, tickValue: spec.tickValue,
      puntosBrutos: round(puntosBrutos, 6), puntos: ticks * spec.tickSize,
      ticks, ticksSinBuffer, bufferTicks: buffer,
      riesgoPorContrato: round(ticks * spec.tickValue, 2),
      formula: 'ticks = ceil(volatilidad × multiplicador ÷ tick) + buffer; puntos = ticks × tick',
      insumos: { volatilidadPuntos: vol, multiplicador: mult, bufferTicks: buffer },
    };
  }

  /* Tamaño por riesgo fijo usando QE.dimensionar. dimensionar habla en
   * % de balance: se le pasa un balance sintético de 100× el riesgo para
   * que 1% sea exactamente el presupuesto, sin guardar ese balance en
   * ningún sitio. La comisión por contrato se descuenta iterativamente
   * del presupuesto, igual que en el cálculo de tamaño de Analítica. */
  function tamanio(dimensionar, resolveContract, params) {
    if (typeof dimensionar !== 'function' || typeof resolveContract !== 'function')
      return { error: 'sin QE.dimensionar/QE.resolveContract: no se inventa un tamaño' };
    const x = params || {};
    const riesgo = num(x.riskUSD), ticks = Math.round(num(x.stopTicks) || 0);
    if (!(riesgo > 0) || !(ticks > 0)) return { error: 'riesgo y stop en ticks deben ser mayores que cero' };
    const rc = resolveContract(x.symbol);
    if (!rc || !rc.ok) return { error: rc && rc.error ? String(rc.error.message || rc.error) : 'contrato desconocido' };
    const c = rc.value;
    const comision = Math.max(0, num(x.commissionPerContract) == null ? (c.commissionPerContract || 0) : num(x.commissionPerContract));
    const entrada = c.tickSize * 10000;
    const res = dimensionar({ simbolo: c.symbol, balance: riesgo * 100, riesgoPct: 1, entrada, stop: entrada - ticks * c.tickSize });
    if (!res || !res.ok) return { error: res && res.error ? String(res.error.message || res.error) : 'sin tamaño calculable' };
    let contratos = res.value.contratos;
    const riesgoTick = ticks * c.tickValue;
    while (contratos > 0 && contratos * (riesgoTick + comision) > riesgo + 1e-9) contratos--;
    const riesgoReal = contratos * (riesgoTick + comision);
    return {
      symbol: c.symbol, tickSize: c.tickSize, tickValue: c.tickValue,
      stopTicks: ticks, stopPuntos: ticks * c.tickSize,
      riesgoPorContratoTick: round(riesgoTick, 2), comisionPorContrato: comision,
      contratos, riesgoReal: round(riesgoReal, 2), sobrante: round(riesgo - riesgoReal, 2),
      formula: 'contratos = floor(riesgo ÷ (ticks × $/tick + comisión)); QE.dimensionar sobre la rejilla del contrato',
      insumos: { riskUSD: riesgo, stopTicks: ticks, symbol: c.symbol },
    };
  }

  const API = { ventaja, rachas, ruina, drawdownEsperado, stopPorVolatilidad, tamanio, recuperacion, ritmo };
  root.CabinaInsideTools = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof window !== 'undefined' ? window : globalThis);
