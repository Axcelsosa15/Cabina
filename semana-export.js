/* Exportación semanal para agente · Markdown con frontmatter Obsidian.
 *
 * Una semana = lunes a domingo por fecha CIVIL de Nueva York, la misma clave
 * que archiva `days/<fecha>` y que trae `trades[].date`. El trade date CME
 * (rollover 18:00 ET, trade-date.js) no mueve esta ventana: el recap se
 * agrupa como se archiva el diario, no como liquida el bróker.
 *
 * Modelo puro y de sólo lectura: recibe operaciones ya calculadas por el
 * motor (pnlEff de QE.calcularTradeApp vía tradeCalc) y días ya leídos, y
 * devuelve texto. No toca estado, localStorage ni sync.
 *
 * window.CabinaSemana en navegador; importable en Node.
 */
(function (root) {
  'use strict';

  const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

  function addDays(iso, n) {
    if (!ISO_RE.test(String(iso || ''))) return null;
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  }

  /* Lunes de la semana civil que contiene `iso` (lunes-domingo). */
  function mondayOf(iso) {
    if (!ISO_RE.test(String(iso || ''))) return null;
    const [y, m, d] = iso.split('-').map(Number);
    const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay(); // 0=domingo
    return addDays(iso, -((dow + 6) % 7));
  }

  function weekOf(iso) {
    const desde = mondayOf(iso);
    if (!desde) return null;
    const dias = [];
    for (let i = 0; i < 7; i++) dias.push(addDays(desde, i));
    return { desde, hasta: dias[6], dias };
  }

  const enSemana = (fecha, semana) =>
    ISO_RE.test(String(fecha || '')) && fecha >= semana.desde && fecha <= semana.hasta;

  /* Crudo sin capturas: fuera `images`/`scenes` y cualquier data URI de
     imagen, a cualquier profundidad. Lo demás viaja tal cual se guarda. */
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
  const dinero = v => {
    const n = num(v);
    if (n == null) return '—';
    const abs = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    return (n < 0 ? '-$' : '$') + abs;
  };
  const celda = v => String(v == null ? '' : v).replace(/\r?\n/g, ' ').replace(/\|/g, '\\|').trim() || '—';
  const precio = v => (num(v) == null ? '—' : String(v));

  /*
   * input = {
   *   hoy: 'YYYY-MM-DD' (civil ET), generado: ISO string,
   *   trades: [{ date, time, instrument, direction, contratos, entry, exit,
   *              stop, target, pnlEff, rReal, setup, cuenta, senales: [texto],
   *              quality, tags, notes, crudo }],
   *   days: [documentos days/<fecha>],
   *   checksDef: [{ id, t }],           // checklist de settings, sólo etiquetas
   *   cuentas: [{ id, nombre, tamano }],// nombre/tamaño, como se ven en la UI
   * }
   * Devuelve { filename, markdown, semana, resumen } o null si `hoy` no es fecha.
   */
  function build(input) {
    const semana = weekOf(input && input.hoy);
    if (!semana) return null;
    const generado = String((input && input.generado) || '');

    const trades = (Array.isArray(input.trades) ? input.trades : [])
      .filter(t => t && enSemana(t.date, semana))
      .slice()
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) ||
        String(a.time || '').localeCompare(String(b.time || '')));
    const days = (Array.isArray(input.days) ? input.days : [])
      .filter(d => d && enSemana(d.date, semana))
      .slice()
      .sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const checksDef = Array.isArray(input.checksDef) ? input.checksDef : [];
    const cuentas = Array.isArray(input.cuentas) ? input.cuentas : [];

    const cerradas = trades.filter(t => num(t.pnlEff) != null);
    const pnlNeto = cerradas.reduce((s, t) => s + Number(t.pnlEff), 0);
    const ganadoras = cerradas.filter(t => Number(t.pnlEff) > 0);
    const perdedoras = cerradas.filter(t => Number(t.pnlEff) < 0);
    const sumaG = ganadoras.reduce((s, t) => s + Number(t.pnlEff), 0);
    const sumaP = Math.abs(perdedoras.reduce((s, t) => s + Number(t.pnlEff), 0));
    const porDia = {};
    for (const t of cerradas) porDia[t.date] = (porDia[t.date] || 0) + Number(t.pnlEff);
    const diasOperados = [...new Set(trades.map(t => t.date))].sort();
    const diasConPnl = Object.keys(porDia).sort();
    const mejor = diasConPnl.length ? diasConPnl.reduce((a, b) => (porDia[b] > porDia[a] ? b : a)) : null;
    const peor = diasConPnl.length ? diasConPnl.reduce((a, b) => (porDia[b] < porDia[a] ? b : a)) : null;

    const resumen = {
      diasOperados: diasOperados.length,
      trades: trades.length,
      cerradas: cerradas.length,
      abiertas: trades.length - cerradas.length,
      pnlNeto: Math.round(pnlNeto * 100) / 100,
      winrate: cerradas.length ? ganadoras.length / cerradas.length : null,
      profitFactor: sumaP > 0 ? sumaG / sumaP : null,
      mejorDia: mejor ? { fecha: mejor, pnl: Math.round(porDia[mejor] * 100) / 100 } : null,
      peorDia: peor ? { fecha: peor, pnl: Math.round(porDia[peor] * 100) / 100 } : null,
    };

    const L = [];
    L.push('---');
    L.push('tipo: recap-semanal');
    L.push('semana: ' + semana.desde);
    L.push('semana_hasta: ' + semana.hasta);
    L.push('generado: ' + generado);
    L.push('fuente: Cabina');
    L.push('---');
    L.push('');
    L.push('# Semana del ' + semana.desde + ' al ' + semana.hasta);
    L.push('');
    L.push('Recap semanal de Cabina para análisis. Semana lunes-domingo por fecha civil ET, como se archiva el diario. Sin capturas.');
    L.push('');
    L.push('## Resumen');
    L.push('');
    L.push('- Días operados: ' + resumen.diasOperados);
    L.push('- Operaciones: ' + resumen.trades + ' (' + resumen.cerradas + ' cerradas' +
      (resumen.abiertas ? ', ' + resumen.abiertas + ' sin PnL calculado' : '') + ')');
    L.push('- PnL neto: ' + dinero(resumen.pnlNeto));
    L.push('- Winrate: ' + (resumen.winrate == null ? '—' : Math.round(resumen.winrate * 100) + '%') +
      ' (' + ganadoras.length + ' ganadoras, ' + perdedoras.length + ' perdedoras)');
    L.push('- Profit factor: ' + (resumen.profitFactor == null ? '—' : resumen.profitFactor.toFixed(2)));
    L.push('- Mejor día: ' + (resumen.mejorDia ? resumen.mejorDia.fecha + ' (' + dinero(resumen.mejorDia.pnl) + ')' : '—'));
    L.push('- Peor día: ' + (resumen.peorDia ? resumen.peorDia.fecha + ' (' + dinero(resumen.peorDia.pnl) + ')' : '—'));
    L.push('');
    L.push('## Operaciones');
    L.push('');
    if (!trades.length) {
      L.push('Sin operaciones esta semana.');
    } else {
      L.push('| Fecha | Hora | Instrumento | Dirección | Contratos | Entrada | Salida | PnL | R | Setup | Cuenta | Señales |');
      L.push('|---|---|---|---|---|---|---|---|---|---|---|---|');
      for (const t of trades) {
        L.push('| ' + [
          celda(t.date), celda(t.time), celda(t.instrument),
          celda(t.direction === 'short' ? 'corta' : t.direction === 'long' ? 'larga' : t.direction),
          celda(t.contratos), precio(t.entry), precio(t.exit),
          num(t.pnlEff) == null ? '—' : dinero(t.pnlEff),
          num(t.rReal) == null ? '—' : Number(t.rReal).toFixed(2),
          celda(t.setup), celda(t.cuenta),
          celda(Array.isArray(t.senales) ? t.senales.join('; ') : ''),
        ].join(' | ') + ' |');
      }
      const notas = trades.filter(t => String(t.notes || '').trim() || String(t.tags || '').trim());
      if (notas.length) {
        L.push('');
        L.push('### Notas de operaciones');
        L.push('');
        for (const t of notas) {
          const partes = [t.date, t.instrument].filter(Boolean).join(' ');
          const extra = [String(t.tags || '').trim() && ('tags: ' + String(t.tags).trim()),
            String(t.notes || '').trim()].filter(Boolean).join(' · ');
          L.push('- **' + celda(partes) + '**: ' + celda(extra));
        }
      }
    }
    L.push('');
    L.push('## Días');
    L.push('');
    if (!days.length) {
      L.push('Sin días registrados esta semana.');
    } else {
      for (const d of days) {
        L.push('### ' + d.date);
        L.push('');
        if (checksDef.length) {
          const checks = d.checks && typeof d.checks === 'object' ? d.checks : {};
          const hechas = checksDef.filter(c => checks[c.id]);
          const faltan = checksDef.filter(c => !checks[c.id]).map(c => c.t || c.id);
          L.push('- Checklist pre-sesión: ' + hechas.length + '/' + checksDef.length +
            (faltan.length ? ' (faltó: ' + faltan.join('; ') + ')' : ' (completo)'));
        }
        const resultado = num(d.result) != null ? Number(d.result) : (porDia[d.date] != null ? porDia[d.date] : null);
        L.push('- Resultado del día: ' + (resultado == null ? '—' : dinero(resultado)) +
          (d.broke ? ' · rompió una regla' : '') + (d.closed ? ' · sesión cerrada' : ''));
        if (String(d.note || '').trim()) L.push('- Nota: ' + celda(d.note));
        L.push('');
      }
    }
    L.push('## Datos crudos');
    L.push('');
    L.push('Operaciones y días de la semana tal como se guardan, sin capturas ni ajustes completos.');
    L.push('');
    const crudo = {
      semana: { desde: semana.desde, hasta: semana.hasta },
      generado,
      cuentas: cuentas.map(c => ({ id: c.id, nombre: c.nombre || '', tamano: num(c.tamano) })),
      trades: trades.map(t => sinCapturas(t.crudo || {})),
      days: Object.fromEntries(days.map(d => [d.date, sinCapturas(d)])),
    };
    /* Un ``` dentro de una nota rompería la cerca; en JSON se escapa como
       unicode y sigue siendo el mismo texto al parsear. */
    L.push('```json');
    L.push(JSON.stringify(crudo, null, 1).replace(/```/g, '\\u0060\\u0060\\u0060'));
    L.push('```');
    L.push('');

    return {
      filename: 'cabina-semana-' + semana.desde + '.md',
      markdown: L.join('\n'),
      semana,
      resumen,
    };
  }

  const API = Object.freeze({ mondayOf, weekOf, build, sinCapturas });
  root.CabinaSemana = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
