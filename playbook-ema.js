/* AT-EMA cuantificable (#161) — módulo puro, sin red ni estado.
 *
 * Fuente: spec AT-EMA v1.0 (~/workspace/sesionabierta/at-ema-v1.md) y su
 * adaptación paper. Cada regla lleva su sección de la spec; lo que la
 * spec no define con precisión va marcado ⚠️ y NO se inventa un número.
 * El checklist se guarda como condiciones del playbook, así cada
 * operación registrada marca cumplimiento en setupChecks y la expectancy
 * por cumplimiento sale de operaciones reales, no de un backtest. */
(function (root) {
  'use strict';
  const cent = n => Math.round(n * 100) / 100;

  const REGLAS = [
    { id: 'regimen', grupo: 'Alineación', texto: 'Régimen 15M a favor: cierre vs EMA100, EMA100 vs EMA200 y pendiente de ambas a 5 velas (sin régimen NEUTRAL no se opera)', spec: '§4' },
    { id: 'contexto', grupo: 'Alineación', texto: 'Contexto 1H y 30M no claramente contrario a la dirección de 15M', spec: '§4', aviso: '⚠️ «claramente contrario» no está cuantificado en la spec' },
    { id: 'impulso', grupo: 'Estructura', texto: 'Impulso 5M con ruptura (BOS por cierre) de swing confirmado (2 velas a cada lado)', spec: '§5–§7' },
    { id: 'pullback', grupo: 'Distancia', texto: 'Pullback 5M que intersecta la zona EMA10–EMA20 sin romper el swing estructural previo', spec: '§6–§7', aviso: '⚠️ tolerancia exacta de la zona no definida: vale intersectar, no un % fijo' },
    { id: 'gatillo', grupo: 'Gatillo', texto: 'Confirmación 3M: cierre al otro lado de EMA10 y EMA20, EMA10/20 alineadas y BOS 3M tras el pullback (máx. 5 velas 3M)', spec: '§6–§8' },
    { id: 'invalidacion', grupo: 'Invalidación', texto: 'Stop estructural: extremo del pullback ∓ 1 punto; si rompe el swing previo, setup invalidado', spec: '§6–§7' },
    { id: 'objetivo', grupo: 'Gestión', texto: 'Take profit fijo 2R, sin trailing, sin break-even, sin parciales', spec: '§10' },
    { id: 'ventana', grupo: 'Sesión', texto: 'Entradas 9:45–11:00 AM ET (9:30–9:45 observación, 11:30 flatten)', spec: '§11', aviso: '⚠️ la adaptación paper usa otra ventana (6:30 PM–4:00 PM ET); en Cabina manda la spec CME' },
    { id: 'riesgo', grupo: 'Riesgo', texto: 'Riesgo 0.5% por operación (máx. 1%), máx. 2 operaciones/día, 1 posición, kill switch −2% día / −4% semana / −6% DD', spec: '§9, §13' },
  ];
  const CONDICIONES = REGLAS.map(r => r.texto);
  const PLANTILLA = {
    name: 'AT-EMA · EMA 10/20/100/200', market: 'MNQ', timeframe: '1H/30M/15M contexto · 5M setup · 3M ejecución',
    window: '9:45–11:00 AM ET',
    context: 'Régimen 15M con EMA100/200 y pendiente a 5 velas; NEUTRAL no se opera. Contexto 1H/30M registrado. ⚠️ «claramente contrario» sin cuantificar en la spec.',
    entry: 'Impulso 5M con BOS por cierre, pullback a zona EMA10–EMA20 5M, confirmación 3M (cierre tras ambas EMA rápidas + alineación + BOS 3M, máx. 5 velas).',
    stop: 'Extremo del pullback ∓ 1 punto. Invalidación: ruptura del swing estructural previo.',
    target: '2R fijo. Sin trailing, break-even ni parciales (spec §10).',
    management: 'Una entrada por pullback. Flatten 11:30 AM ET. Kill switch −2% día, −4% semana, −6% DD, 2 pérdidas seguidas.',
    invalidation: 'Régimen NEUTRAL o cambio de régimen; swing estructural roto; 5 velas 3M sin confirmación; fuera de ventana.',
    edge: '⚠️ Sin validar: la spec exige 200 operaciones históricas + walk-forward + Monte Carlo + 50 en paper antes de LIVE (§validación). La expectancy de abajo sale de tus operaciones registradas, no de backtest.',
    conditions: CONDICIONES.join('\n'),
  };

  const cerrada = t => t && (t.pnlEff != null || t.rReal != null);
  function resumen(ops) {
    const pnl = cent(ops.reduce((s, t) => s + (t.pnlEff || 0), 0));
    const rs = ops.filter(t => t.rReal != null).map(t => t.rReal);
    const wins = ops.filter(t => (t.pnlEff ?? t.rReal) > 0);
    const gw = wins.reduce((s, t) => s + (t.pnlEff || 0), 0);
    const gl = Math.abs(ops.filter(t => (t.pnlEff ?? t.rReal) < 0).reduce((s, t) => s + (t.pnlEff || 0), 0));
    return { n: ops.length, pnl, expectancy: ops.length ? cent(pnl / ops.length) : null,
      avgR: rs.length ? Math.round(rs.reduce((a, b) => a + b, 0) / rs.length * 10000) / 10000 : null,
      wr: ops.length ? wins.length / ops.length : null, pf: gl > 0 ? Math.round(gw / gl * 100) / 100 : null };
  }
  /* Expectancy por cumplimiento del checklist AT-EMA. Sin setupChecks no
     se asume nada: va a «sin registro», nunca a completo. */
  function cumplimiento(trades, nConds) {
    const n = nConds || CONDICIONES.length;
    const ops = (trades || []).filter(cerrada);
    const completo = [], parcial = [], sinRegistro = [];
    for (const t of ops) {
      if (!t.setupChecks) { sinRegistro.push(t); continue; }
      const marcadas = Array.from({ length: n }, (_, i) => !!t.setupChecks[i]).filter(Boolean).length;
      (marcadas === n ? completo : parcial).push(t);
    }
    const porRegla = REGLAS.slice(0, n).map((r, i) => ({
      id: r.id, grupo: r.grupo,
      con: resumen(ops.filter(t => t.setupChecks && t.setupChecks[i])),
      sin: resumen(ops.filter(t => t.setupChecks && !t.setupChecks[i])),
    }));
    return { completo: resumen(completo), parcial: resumen(parcial), sinRegistro: resumen(sinRegistro), porRegla, total: ops.length };
  }

  const api = { REGLAS, CONDICIONES, PLANTILLA, cumplimiento, resumen };
  root.CabinaPlaybookEma = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
