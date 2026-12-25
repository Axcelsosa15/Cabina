/* FASE 5: inteligencia sobre data real — módulo puro, sin red ni estado.
 *
 * Recibe FILAS de las tablas espejo (`trades`, `days` de Fase 1/2, tal
 * como las devuelve PostgREST) y devuelve análisis trazable: cada cifra
 * del coach lleva los `source_path` de las operaciones que la componen
 * (puerta de la fase: ninguna cifra sin trades concretos detrás).
 * No lee cabina_docs, no escribe nada, no se carga en index.html todavía:
 * cuando se cablee, lo alimentará una Edge Function o la app tras flag.
 *
 * window.CabinaInteligencia en navegador; importable en Node (mismo
 * patrón que semana-export.js). */
(function (root) {
  'use strict';

  const cent = n => Math.round(n * 100) / 100;
  const num = v => (v == null || v === '' ? null : Number(v));

  /* Hora civil ET de un instante ISO (la franja se juzga en hora de
     sesión, no en UTC: 14:45Z en diciembre son las 9:45 de Nueva York). */
  const fmtET = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hour: 'numeric', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit',
  });
  function partesET(iso) {
    const p = {};
    for (const x of fmtET.formatToParts(new Date(iso))) p[x.type] = x.value;
    return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) % 24 };
  }

  const cerradas = trades => (trades || [])
    .filter(t => num(t.pnl) != null && t.fecha)
    .map(t => ({ ...t, pnl: num(t.pnl), r: num(t.r), ...partesET(t.fecha) }))
    .sort((a, b) => new Date(a.fecha) - new Date(b.fecha));

  function resumen(ops) {
    const pnl = cent(ops.reduce((s, t) => s + t.pnl, 0));
    return {
      n: ops.length,
      pnl,
      expectancy: ops.length ? cent(pnl / ops.length) : null,
      winrate: ops.length ? Math.round(1000 * ops.filter(t => t.pnl > 0).length / ops.length) / 10 : null,
      evidencia: ops.map(t => t.source_path),
    };
  }

  /* ── Coach de patrones ───────────────────────────────────────────────
     Cuatro fugas medibles sobre filas reales. Un patrón solo se reporta
     con muestra mínima (defecto 3): con 1-2 operaciones es anécdota,
     no patrón, y el coach no inventa. */
  function coach(trades, days, opts) {
    const o = Object.assign({ minMuestra: 3, revengeMin: 30, horaLimite: 12 }, opts || {});
    const ops = cerradas(trades);
    const patrones = [];

    // 1 · Fuera de plan: sin setup del playbook o marcado fuera-plan.
    const fuera = ops.filter(t => !t.setup || (t.tags || []).includes('fuera-plan'));
    if (fuera.length >= o.minMuestra) patrones.push({
      id: 'fuera-de-plan', titulo: 'Fuga fuera de plan',
      ...resumen(fuera),
      lectura: `${fuera.length} operaciones sin setup del playbook suman ${dinero(resumen(fuera).pnl)}.`,
    });

    // 2 · Revenge: entrada ≤ revengeMin tras una pérdida el mismo día ET.
    const revenge = [];
    for (let i = 1; i < ops.length; i++) {
      const prev = ops[i - 1], t = ops[i];
      const min = (new Date(t.fecha) - new Date(prev.fecha)) / 60000;
      if (prev.pnl < 0 && t.dia === prev.dia && min >= 0 && min <= o.revengeMin) revenge.push(t);
    }
    if (revenge.length >= o.minMuestra) patrones.push({
      id: 'revenge', titulo: `Revenge tras pérdida (≤${o.revengeMin} min)`,
      ...resumen(revenge),
      lectura: `Reentrar en caliente tras perder suma ${dinero(resumen(revenge).pnl)} en ${revenge.length} operaciones.`,
    });

    // 3 · Franja horaria costosa: peor hora ET con muestra mínima,
    //     solo si su expectancy es negativa (si todas pagan, no hay fuga).
    const porHora = new Map();
    for (const t of ops) {
      if (!porHora.has(t.hora)) porHora.set(t.hora, []);
      porHora.get(t.hora).push(t);
    }
    let peor = null;
    for (const [hora, lista] of porHora) {
      if (lista.length < o.minMuestra) continue;
      const r = resumen(lista);
      if (r.expectancy < 0 && (!peor || r.expectancy < peor.expectancy)) peor = { hora, ...r };
    }
    if (peor) patrones.push({
      id: 'franja-costosa', titulo: `Franja costosa: ${peor.hora}:00 ET`,
      n: peor.n, pnl: peor.pnl, expectancy: peor.expectancy,
      winrate: peor.winrate, evidencia: peor.evidencia,
      lectura: `A las ${peor.hora}:00 ET la expectancy es ${dinero(peor.expectancy)} por operación (${peor.n} operaciones).`,
    });

    // 4 · Checklist vs resultado: días con checklist completo vs incompleto.
    const dias = (days || []).filter(d => num(d.resultado) != null && d.checks
      && Object.keys(d.checks).length > 0);
    const ratio = d => {
      const v = Object.values(d.checks);
      return v.filter(Boolean).length / v.length;
    };
    const completos = dias.filter(d => ratio(d) === 1);
    const incompletos = dias.filter(d => ratio(d) < 1);
    if (completos.length >= o.minMuestra && incompletos.length >= o.minMuestra) {
      const media = l => cent(l.reduce((s, d) => s + num(d.resultado), 0) / l.length);
      patrones.push({
        id: 'checklist', titulo: 'Checklist vs resultado',
        n: dias.length,
        pnl: cent(dias.reduce((s, d) => s + num(d.resultado), 0)),
        expectancy: null, winrate: null,
        evidencia: dias.map(d => d.source_path),
        detalle: {
          completos: { n: completos.length, mediaDia: media(completos) },
          incompletos: { n: incompletos.length, mediaDia: media(incompletos) },
        },
        lectura: `Día con checklist completo: ${dinero(media(completos))} de media; incompleto: ${dinero(media(incompletos))}.`,
      });
    }

    // Orden: la fuga que más cuesta primero (PnL más negativo).
    patrones.sort((a, b) => a.pnl - b.pnl);
    return { operaciones: ops.length, patrones };
  }

  /* ── Monte Carlo sobre la distribución real de R ─────────────────────
     Muestreo con reemplazo de las R cerradas, semilla fija (mulberry32):
     misma data + misma semilla = mismo resultado, reproducible y
     auditable. Ruina = la curva toca −colchonR en algún punto del
     horizonte (el colchón de la cuenta prop, en R). */
  function mulberry32(semilla) {
    let a = semilla >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function monteCarlo(trades, opts) {
    const o = Object.assign(
      { caminos: 10000, horizonte: 100, semilla: 42, colchonR: null, setup: null },
      opts || {});
    let ops = cerradas(trades).filter(t => t.r != null);
    if (o.setup) ops = ops.filter(t => t.setup === o.setup);
    const rs = ops.map(t => t.r);
    if (rs.length < 10) return { error: 'muestra-insuficiente', n: rs.length, minimo: 10 };

    const rnd = mulberry32(o.semilla);
    const finales = new Float64Array(o.caminos);
    const drawdowns = new Float64Array(o.caminos);
    let ruinas = 0, positivos = 0;
    for (let c = 0; c < o.caminos; c++) {
      let curva = 0, pico = 0, dd = 0, ruina = false;
      for (let i = 0; i < o.horizonte; i++) {
        curva += rs[Math.floor(rnd() * rs.length)];
        if (curva > pico) pico = curva;
        if (pico - curva > dd) dd = pico - curva;
        if (o.colchonR != null && curva <= -o.colchonR) ruina = true;
      }
      finales[c] = curva; drawdowns[c] = dd;
      if (ruina) ruinas++;
      if (curva > 0) positivos++;
    }
    const pct = (arr, p) => {
      const s = Float64Array.from(arr).sort();
      return Math.round(s[Math.min(s.length - 1, Math.floor(p / 100 * s.length))] * 100) / 100;
    };
    return {
      n: rs.length, setup: o.setup, caminos: o.caminos, horizonte: o.horizonte,
      semilla: o.semilla,
      expectancyR: Math.round(10000 * rs.reduce((s, r) => s + r, 0) / rs.length) / 10000,
      finalR: { p5: pct(finales, 5), p25: pct(finales, 25), mediana: pct(finales, 50), p75: pct(finales, 75), p95: pct(finales, 95) },
      drawdownR: { mediana: pct(drawdowns, 50), p95: pct(drawdowns, 95) },
      probPositivo: Math.round(1000 * positivos / o.caminos) / 10,
      probRuina: o.colchonR == null ? null : Math.round(1000 * ruinas / o.caminos) / 10,
      colchonR: o.colchonR,
      evidencia: ops.map(t => t.source_path),
    };
  }

  /* ── Recap @sesionabierta_ desde tablas ──────────────────────────────
     Láminas + caption con SOLO cifras propias (operaciones, PnL, R,
     disciplina): nada de mercado inventado. Tono de los recaps
     anteriores: titular directo, dato duro, pregunta al final.
     Listo para publicar con el sí del dueño; no publica nada. */
  const dinero = n => (n < 0 ? '−$' : '+$') + Math.abs(n).toLocaleString('en-US', { maximumFractionDigits: 0 });

  function recapSesion(trades, days, opts) {
    const o = Object.assign({ titulo: 'Recap de la semana', demo: false }, opts || {});
    const ops = cerradas(trades);
    if (!ops.length) return { error: 'sin-operaciones' };
    const total = resumen(ops);
    const rs = ops.filter(t => t.r != null);
    const totalR = Math.round(100 * rs.reduce((s, t) => s + t.r, 0)) / 100;
    const diasOp = new Set(ops.map(t => t.dia)).size;
    const mejor = ops.reduce((a, t) => (t.pnl > a.pnl ? t : a));
    const peor = ops.reduce((a, t) => (t.pnl < a.pnl ? t : a));
    const reglas = (days || []).filter(d => d.regla_rota).length;
    const { patrones } = coach(trades, days, opts);
    const fuga = patrones.find(p => p.pnl < 0);

    const laminas = [
      `**${o.titulo}: ${dinero(total.pnl)} en ${total.n} operaciones.**\n` +
      `${diasOp} días operados · winrate ${total.winrate}% · ${totalR >= 0 ? '+' : ''}${totalR}R acumulado.`,
      `**La mejor y la peor**\n- Mejor: ${mejor.instrumento} ${mejor.direccion} ${dinero(mejor.pnl)}` +
      (mejor.setup ? ` (${mejor.setup})` : '') +
      `\n- Peor: ${peor.instrumento} ${peor.direccion} ${dinero(peor.pnl)}` +
      (peor.setup ? ` (${peor.setup})` : ''),
      `**Disciplina**\n` + (reglas === 0
        ? 'Cero reglas rotas. El plan se ejecutó como estaba escrito.'
        : `${reglas} día(s) con regla rota. Ahí está el trabajo de la próxima semana.`),
    ];
    if (fuga) laminas.push(
      `**La fuga que más costó**\n${fuga.titulo}: ${dinero(fuga.pnl)} en ${fuga.n} operaciones. ` +
      'Medirlo es el primer paso para cortarlo.');
    laminas.push('**La próxima semana**\nMismo plan, menos improvisación. Sesión abierta.');

    const caption =
      `${o.titulo} 📊\n\n` +
      `${dinero(total.pnl)} en ${total.n} operaciones · ${total.winrate}% de acierto · ` +
      `${totalR >= 0 ? '+' : ''}${totalR}R.\n` +
      (reglas === 0 ? 'Cero reglas rotas.\n' : `${reglas} día(s) con regla rota: a corregirlo.\n`) +
      (fuga ? `La fuga más cara: ${fuga.titulo.toLowerCase()} (${dinero(fuga.pnl)}).\n` : '') +
      `\n¿Tu semana fue de plan o de improvisación? 👇\n\n` +
      '#Nasdaq #NQ #Oro #Gold #Trading #Futuros #SesionAbierta' +
      (o.demo ? '\n\n(Datos de demostración)' : '');

    return {
      laminas, caption,
      cifras: { pnl: total.pnl, operaciones: total.n, winrate: total.winrate, totalR, dias: diasOp, reglasRotas: reglas },
      evidencia: total.evidencia,
    };
  }

  const API = Object.freeze({ coach, monteCarlo, recapSesion, partesET });
  root.CabinaInteligencia = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
