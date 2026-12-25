/* Recap mensual útil (#162) · Markdown con frontmatter Obsidian.
 *
 * Un mes = mes civil de Nueva York, la misma clave que archiva
 * `days/<fecha>` y que trae `trades[].date`. Sale de los datos que la app
 * ya tiene en memoria: no necesita Supabase ni las vistas de la Fase 3
 * (`resumen_mensual` espeja esto cuando se aplique; esto funciona hoy).
 *
 * Modelo puro y de sólo lectura, mismo patrón que semana-export.js:
 * recibe operaciones ya calculadas por el motor (pnlEff/rReal de
 * QE.calcularTradeApp vía tradeCalc), días ya leídos y señales ya
 * clasificadas (senalesDe), y devuelve texto. No toca estado,
 * localStorage ni sync. Mes vacío = recap honesto, sin cifras inventadas.
 *
 * window.CabinaMes en navegador; importable en Node.
 */
(function (root) {
  'use strict';

  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;
  const MES_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
  const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio',
    'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

  /* 'YYYY-MM' del mes que contiene `iso`, o el propio `mes` si ya viene así. */
  function mesDe(v) {
    const s = String(v || '');
    if (MES_RE.test(s)) return s;
    return ISO_RE.test(s) ? s.slice(0, 7) : null;
  }

  function rangoMes(mes) {
    if (!MES_RE.test(String(mes || ''))) return null;
    const [y, m] = mes.split('-').map(Number);
    const ultimo = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const pad = n => String(n).padStart(2, '0');
    return { mes, desde: `${y}-${pad(m)}-01`, hasta: `${y}-${pad(m)}-${pad(ultimo)}`,
      nombre: MESES[m - 1] + ' de ' + y };
  }

  function mesAnterior(mes) {
    if (!MES_RE.test(String(mes || ''))) return null;
    const [y, m] = mes.split('-').map(Number);
    const d = new Date(Date.UTC(y, m - 2, 1));
    return d.toISOString().slice(0, 7);
  }

  const enRango = (fecha, r) =>
    ISO_RE.test(String(fecha || '')) && fecha >= r.desde && fecha <= r.hasta;

  /* Crudo sin capturas, igual que semana-export.js: fuera images/scenes y
     cualquier data URI de imagen, a cualquier profundidad. */
  function sinCapturas(v) {
    if (Array.isArray(v)) return v.map(sinCapturas);
    if (v && typeof v === 'object') {
      const out = {};
      for (const k of Object.keys(v)) {
        if (k === 'images' || k === 'scenes') continue;
        out[k] = sinCapturas(v[k]);
      }
      return out;
    }
    if (typeof v === 'string' && /^data:image\//i.test(v)) return null;
    return v;
  }

  const num = v => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : null);
  const cent = n => Math.round(n * 100) / 100;
  const dinero = v => {
    const n = num(v);
    if (n == null) return '—';
    const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n < 0 ? '-$' : '$') + abs;
  };
  const conSigno = v => (num(v) == null ? '—' : (Number(v) > 0 ? '+' : '') + dinero(v).replace('$-', '-$'));
  const celda = v => String(v == null ? '' : v).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
  const pct = v => (v == null ? '—' : Math.round(v * 100) + '%');
  const rFmt = v => (num(v) == null ? '—' : Number(v).toFixed(2) + 'R');

  /* Franjas ET por hora de entrada. La hora de + Rápido es la de apuntar,
     pero eso ya lo filtra senalesDe; aquí la franja se etiqueta como hora
     registrada y la fila «sin hora» recoge lo que no trae hora válida. */
  function franja(time) {
    const m = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
    if (!m) return 'sin hora';
    const min = Number(m[1]) * 60 + Number(m[2]);
    if (min < 570) return 'antes de 9:30';
    if (min < 660) return '9:30–11:00';
    if (min < 750) return '11:00–12:30';
    if (min < 960) return '12:30–16:00';
    return 'después de 16:00';
  }
  const ORDEN_FRANJA = ['antes de 9:30', '9:30–11:00', '11:00–12:30', '12:30–16:00', 'después de 16:00', 'sin hora'];

  function agrupar(cerradas, clave) {
    const g = new Map();
    for (const t of cerradas) {
      const k = clave(t);
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(t);
    }
    return [...g.entries()].map(([nombre, ops]) => {
      const pnl = ops.reduce((s, t) => s + Number(t.pnlEff), 0);
      const rs = ops.filter(t => num(t.rReal) != null);
      return {
        nombre, ops: ops.length, pnl: cent(pnl),
        expectancy: cent(pnl / ops.length),
        winrate: ops.filter(t => Number(t.pnlEff) > 0).length / ops.length,
        r: rs.length ? cent(rs.reduce((s, t) => s + Number(t.rReal), 0)) : null,
      };
    });
  }

  /* Resumen de un rango: la misma cuenta para el mes y para el anterior,
     para que la comparación no mezcle definiciones. */
  function resumir(trades, rango) {
    const delMes = trades.filter(t => t && enRango(t.date, rango));
    const cerradas = delMes.filter(t => num(t.pnlEff) != null);
    const pnlNeto = cerradas.reduce((s, t) => s + Number(t.pnlEff), 0);
    const ganadoras = cerradas.filter(t => Number(t.pnlEff) > 0);
    const perdedoras = cerradas.filter(t => Number(t.pnlEff) < 0);
    const sumaG = ganadoras.reduce((s, t) => s + Number(t.pnlEff), 0);
    const sumaP = Math.abs(perdedoras.reduce((s, t) => s + Number(t.pnlEff), 0));
    const rs = cerradas.filter(t => num(t.rReal) != null);
    const porDia = {};
    for (const t of cerradas) porDia[t.date] = (porDia[t.date] || 0) + Number(t.pnlEff);
    const diasConPnl = Object.keys(porDia).sort();
    const mejor = diasConPnl.length ? diasConPnl.reduce((a, b) => (porDia[b] > porDia[a] ? b : a)) : null;
    const peor = diasConPnl.length ? diasConPnl.reduce((a, b) => (porDia[b] < porDia[a] ? b : a)) : null;
    /* Rachas sobre días con PnL en orden civil: un día sin operar no rompe
       ni alarga la racha, igual que resumen_mensual en SQL. */
    let rachaVerde = 0, rachaRoja = 0, verde = 0, roja = 0;
    for (const d of diasConPnl) {
      if (porDia[d] > 0) { verde++; roja = 0; } else if (porDia[d] < 0) { roja++; verde = 0; }
      else { verde = 0; roja = 0; }
      rachaVerde = Math.max(rachaVerde, verde);
      rachaRoja = Math.max(rachaRoja, roja);
    }
    return {
      trades: delMes, cerradas, porDia,
      diasOperados: new Set(delMes.map(t => t.date)).size,
      diasVerdes: diasConPnl.filter(d => porDia[d] > 0).length,
      diasRojos: diasConPnl.filter(d => porDia[d] < 0).length,
      abiertas: delMes.length - cerradas.length,
      pnlNeto: cent(pnlNeto),
      rTotal: rs.length ? cent(rs.reduce((s, t) => s + Number(t.rReal), 0)) : null,
      expectancy: cerradas.length ? cent(pnlNeto / cerradas.length) : null,
      winrate: cerradas.length ? ganadoras.length / cerradas.length : null,
      ganadoras: ganadoras.length, perdedoras: perdedoras.length,
      profitFactor: sumaP > 0 ? sumaG / sumaP : null,
      mejorDia: mejor ? { fecha: mejor, pnl: cent(porDia[mejor]) } : null,
      peorDia: peor ? { fecha: peor, pnl: cent(porDia[peor]) } : null,
      rachaVerde, rachaRoja,
    };
  }

  /*
   * input = {
   *   mes: 'YYYY-MM' (o hoy: 'YYYY-MM-DD' civil ET si no viene mes),
   *   generado: ISO string,
   *   trades, days, checksDef, cuentas: igual que semana-export.js,
   *   trades traen además senales: [texto] ya clasificadas.
   * }
   * Devuelve { filename, markdown, mes, resumen } o null si el mes no vale.
   */
  function build(input) {
    const rango = rangoMes(mesDe(input && (input.mes || input.hoy)));
    if (!rango) return null;
    const generado = String((input && input.generado) || '');
    const todos = Array.isArray(input.trades) ? input.trades : [];
    const checksDef = Array.isArray(input.checksDef) ? input.checksDef : [];
    const cuentas = Array.isArray(input.cuentas) ? input.cuentas : [];

    const r = resumir(todos, rango);
    const trades = r.trades.slice().sort((a, b) =>
      String(a.date).localeCompare(String(b.date)) ||
      String(a.time || '').localeCompare(String(b.time || '')));
    const days = (Array.isArray(input.days) ? input.days : [])
      .filter(d => d && enRango(d.date, rango))
      .slice().sort((a, b) => String(a.date).localeCompare(String(b.date)));

    const prevRango = rangoMes(mesAnterior(rango.mes));
    const prev = resumir(todos, prevRango);

    const porSetup = agrupar(r.cerradas, t => String(t.setup || '').trim() || 'sin setup')
      .sort((a, b) => b.pnl - a.pnl);
    const porFranja = agrupar(r.cerradas, t => franja(t.time))
      .sort((a, b) => ORDEN_FRANJA.indexOf(a.nombre) - ORDEN_FRANJA.indexOf(b.nombre));

    /* Proceso: reglas rotas y checklist contra resultado del día. El
       resultado sale de days.result si está; si no, del PnL del día. */
    const rotas = days.filter(d => d.broke);
    const resultadoDia = d => (num(d.result) != null ? Number(d.result)
      : (r.porDia[d.date] != null ? r.porDia[d.date] : null));
    let checklist = null;
    if (checksDef.length) {
      const completos = [], incompletos = [];
      for (const d of days) {
        const res = resultadoDia(d);
        if (res == null || !d.checks || typeof d.checks !== 'object') continue;
        (checksDef.every(c => d.checks[c.id]) ? completos : incompletos).push(res);
      }
      const media = l => (l.length ? cent(l.reduce((s, v) => s + v, 0) / l.length) : null);
      checklist = { completos: completos.length, incompletos: incompletos.length,
        mediaCompleto: media(completos), mediaIncompleto: media(incompletos) };
    }

    /* Fuga principal: la señal (o «sin setup») cuyo total en operaciones
       cerradas es el más negativo, con evidencia: cuántas, cuánto y qué
       fechas. Una sola operación no es un patrón: mínimo 2. */
    const fugas = new Map();
    const anota = (nombre, t) => {
      if (!fugas.has(nombre)) fugas.set(nombre, { nombre, ops: 0, pnl: 0, fechas: [] });
      const f = fugas.get(nombre);
      f.ops++; f.pnl += Number(t.pnlEff); f.fechas.push(t.date);
    };
    for (const t of r.cerradas) {
      for (const s of (Array.isArray(t.senales) ? t.senales : [])) anota(String(s), t);
      if (!String(t.setup || '').trim()) anota('sin setup (fuera de plan)', t);
    }
    const fuga = [...fugas.values()]
      .filter(f => f.ops >= 2 && f.pnl < 0)
      .sort((a, b) => a.pnl - b.pnl)[0] || null;
    if (fuga) fuga.pnl = cent(fuga.pnl);

    const resumen = {
      mes: rango.mes, diasOperados: r.diasOperados, diasVerdes: r.diasVerdes,
      diasRojos: r.diasRojos, trades: trades.length, cerradas: r.cerradas.length,
      abiertas: r.abiertas, pnlNeto: r.pnlNeto, rTotal: r.rTotal,
      expectancy: r.expectancy, winrate: r.winrate, profitFactor: r.profitFactor,
      mejorDia: r.mejorDia, peorDia: r.peorDia,
      rachaVerde: r.rachaVerde, rachaRoja: r.rachaRoja,
      reglasRotas: rotas.length, fuga,
      anterior: prev.trades.length ? { mes: prevRango.mes, pnlNeto: prev.pnlNeto,
        trades: prev.trades.length, winrate: prev.winrate, profitFactor: prev.profitFactor } : null,
    };

    const L = [];
    L.push('---');
    L.push('tipo: recap-mensual');
    L.push('mes: ' + rango.mes);
    L.push('desde: ' + rango.desde);
    L.push('hasta: ' + rango.hasta);
    L.push('generado: ' + generado);
    L.push('fuente: Cabina');
    L.push('---');
    L.push('');
    L.push('# Recap de ' + rango.nombre);
    L.push('');
    L.push('Recap mensual de Cabina para cerrar el mes y analizarlo fuera. Mes civil ET, como se archiva el diario. Sin capturas.');
    L.push('');
    L.push('## Resumen');
    L.push('');
    if (!trades.length) {
      L.push('Sin operaciones este mes. No hay nada que resumir y ninguna cifra que inventar.');
    } else {
      L.push('- Días operados: ' + r.diasOperados + ' (' + r.diasVerdes + ' verdes, ' + r.diasRojos + ' rojos)');
      L.push('- Operaciones: ' + trades.length + ' (' + r.cerradas.length + ' cerradas' +
        (r.abiertas ? ', ' + r.abiertas + ' sin PnL calculado' : '') + ')');
      L.push('- PnL neto: ' + dinero(r.pnlNeto) + (r.rTotal != null ? ' · ' + rFmt(r.rTotal) + ' en total' : ''));
      L.push('- Expectancy: ' + (r.expectancy == null ? '—' : dinero(r.expectancy) + ' por operación cerrada'));
      L.push('- Winrate: ' + pct(r.winrate) + ' (' + r.ganadoras + ' ganadoras, ' + r.perdedoras + ' perdedoras)');
      L.push('- Profit factor: ' + (r.profitFactor == null ? '—' : r.profitFactor.toFixed(2)));
      L.push('- Mejor día: ' + (r.mejorDia ? r.mejorDia.fecha + ' (' + dinero(r.mejorDia.pnl) + ')' : '—'));
      L.push('- Peor día: ' + (r.peorDia ? r.peorDia.fecha + ' (' + dinero(r.peorDia.pnl) + ')' : '—'));
      L.push('- Racha máxima: ' + r.rachaVerde + ' días verdes seguidos · ' + r.rachaRoja + ' rojos seguidos');
    }
    L.push('');
    L.push('## Contra el mes anterior');
    L.push('');
    if (!resumen.anterior) {
      L.push('Sin operaciones en ' + prevRango.nombre + ': no hay comparación que hacer.');
    } else {
      const delta = cent(r.pnlNeto - prev.pnlNeto);
      L.push('- PnL: ' + dinero(r.pnlNeto) + ' contra ' + dinero(prev.pnlNeto) +
        ' de ' + prevRango.nombre + ' (' + conSigno(delta) + ')');
      L.push('- Operaciones: ' + trades.length + ' contra ' + prev.trades.length);
      L.push('- Winrate: ' + pct(r.winrate) + ' contra ' + pct(prev.winrate));
      L.push('- Profit factor: ' + (r.profitFactor == null ? '—' : r.profitFactor.toFixed(2)) +
        ' contra ' + (prev.profitFactor == null ? '—' : prev.profitFactor.toFixed(2)));
    }
    if (porSetup.length) {
      L.push('');
      L.push('## Expectancy por setup');
      L.push('');
      L.push('| Setup | Ops | Winrate | PnL | Expectancy | R |');
      L.push('|---|---|---|---|---|---|');
      for (const g of porSetup) {
        L.push('| ' + [celda(g.nombre), g.ops, pct(g.winrate), dinero(g.pnl),
          dinero(g.expectancy), rFmt(g.r)].join(' | ') + ' |');
      }
    }
    if (porFranja.length) {
      L.push('');
      L.push('## Expectancy por franja (hora ET registrada)');
      L.push('');
      L.push('| Franja | Ops | Winrate | PnL | Expectancy | R |');
      L.push('|---|---|---|---|---|---|');
      for (const g of porFranja) {
        L.push('| ' + [celda(g.nombre), g.ops, pct(g.winrate), dinero(g.pnl),
          dinero(g.expectancy), rFmt(g.r)].join(' | ') + ' |');
      }
    }
    L.push('');
    L.push('## Proceso');
    L.push('');
    L.push('- Reglas rotas: ' + rotas.length + ' día(s)' +
      (rotas.length ? ' (' + rotas.map(d => d.date).join(', ') + ')' : ''));
    if (checklist && (checklist.completos || checklist.incompletos)) {
      L.push('- Checklist completo: ' + checklist.completos + ' día(s), resultado medio ' +
        (checklist.mediaCompleto == null ? '—' : dinero(checklist.mediaCompleto)));
      L.push('- Checklist incompleto: ' + checklist.incompletos + ' día(s), resultado medio ' +
        (checklist.mediaIncompleto == null ? '—' : dinero(checklist.mediaIncompleto)));
    } else {
      L.push('- Checklist contra resultado: sin días con checklist y resultado para comparar.');
    }
    L.push('');
    L.push('## Fuga principal');
    L.push('');
    if (fuga) {
      L.push('**' + celda(fuga.nombre) + '**: ' + fuga.ops + ' operaciones cerradas, ' +
        dinero(fuga.pnl) + ' en total (' + [...new Set(fuga.fechas)].join(', ') + '). ' +
        'Es el patrón con más pérdida acumulada del mes; una corrección ahí vale más que cualquier otra.');
    } else {
      L.push('Ningún patrón repetido (2+ operaciones) con pérdida acumulada este mes. Sin fuga que señalar con evidencia.');
    }
    L.push('');
    L.push('## Operaciones');
    L.push('');
    if (!trades.length) {
      L.push('Sin operaciones este mes.');
    } else {
      L.push('| Fecha | Hora | Instrumento | Dirección | Contratos | Entrada | Salida | PnL | R | Setup | Cuenta | Señales |');
      L.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const t of trades) {
        L.push('| ' + [
          celda(t.date), celda(t.time), celda(t.instrument),
          celda(t.direction === 'short' ? 'corta' : t.direction === 'long' ? 'larga' : t.direction),
          celda(t.contratos),
          num(t.entry) == null ? '—' : String(t.entry),
          num(t.exit) == null ? '—' : String(t.exit),
          num(t.pnlEff) == null ? '—' : dinero(t.pnlEff),
          num(t.rReal) == null ? '—' : Number(t.rReal).toFixed(2),
          celda(t.setup), celda(t.cuenta),
          celda(Array.isArray(t.senales) ? t.senales.join('; ') : ''),
        ].join(' | ') + ' |');
      }
    }
    L.push('');
    L.push('## Días');
    L.push('');
    if (!days.length) {
      L.push('Sin días registrados este mes.');
    } else {
      L.push('| Fecha | Resultado | Checklist | Regla rota | Nota |');
      L.push('|---|---|---|---|---|');
      for (const d of days) {
        const checks = d.checks && typeof d.checks === 'object' ? d.checks : {};
        const chk = checksDef.length
          ? checksDef.filter(c => checks[c.id]).length + '/' + checksDef.length : '—';
        const res = resultadoDia(d);
        L.push('| ' + [celda(d.date), res == null ? '—' : dinero(res), chk,
          d.broke ? 'sí' : 'no', celda(d.note)].join(' | ') + ' |');
      }
    }
    L.push('');
    L.push('## Datos crudos');
    L.push('');
    L.push('Operaciones y días del mes tal como se guardan, sin capturas ni ajustes completos.');
    L.push('');
    const crudo = {
      mes: { mes: rango.mes, desde: rango.desde, hasta: rango.hasta },
      generado,
      cuentas: cuentas.map(c => ({ id: c.id, nombre: c.nombre || '', tamano: num(c.tamano) })),
      trades: trades.map(t => sinCapturas(t.crudo || {})),
      days: Object.fromEntries(days.map(d => [d.date, sinCapturas(d)])),
    };
    L.push('```json');
    L.push(JSON.stringify(crudo, null, 1).replace(/```/g, '\\u0060\\u0060\\u0060'));
    L.push('```');
    L.push('');

    return { filename: 'cabina-mes-' + rango.mes + '.md', markdown: L.join('\n'), mes: rango, resumen };
  }

  const API = Object.freeze({ mesDe, rangoMes, mesAnterior, build, sinCapturas });
  root.CabinaMes = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
