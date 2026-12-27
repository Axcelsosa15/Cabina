/* CabinaDinamicas · dinámicas de sesión: riesgo vivo, veredicto previo,
 * notificaciones y cierre. Módulo puro UMD (mismo patrón que coach.js e
 * inteligencia.js): window.CabinaDinamicas en navegador, importable en Node.
 * No lee broker, no guarda datos, no llama a modelos ni a APIs, no muta
 * sus entradas. Sin una cifra en los datos devuelve null: no inventa.
 *
 * Entradas tolerantes a las formas que ya usa Cabina:
 * - trades: array u objeto (mapa id -> trade). Trade cerrado = pnl finito.
 *   Fecha en `fecha`/`date`/`datetime` (o `time` si trae fecha completa;
 *   `date` YYYY-MM-DD + `time`/`hora` HH:MM también vale). Sin zona horaria
 *   se lee como hora civil ET tal cual; con zona se convierte a ET.
 *   Setup en `setup`/`setupId`, R en `r`/`rReal` (informativo: la
 *   expectancy de este módulo es en dinero, media de pnl).
 * - days: array u objeto (mapa fecha -> día) con `checks` y
 *   `resultado`/`pnl` del día.
 * - settings.rules: objeto {maxLoss, maxLosses, riesgoPorTrade?} o array
 *   de reglas con `role` ('maxLoss'/'maxLosses') y `value`/`valor`.
 *   maxLoss <= 0 o ausente = sin límite diario (nulls, no se inventa uno).
 * - settings.checks: definiciones del checklist (strings, {id,label} u
 *   objeto id -> bool/{label,done}); el estado de hoy sale de days[fecha]
 *   si existe y, si no, del propio settings.checks.
 * - settings.accounts: array u objeto {id,name,firm,size,dd,target,
 *   total,best,status}. Cuenta viva = status no perdido/cerrado.
 *   colchon = dd - (best - total) (trailing DD: distancia al suelo
 *   best-dd); distanciaPayout = target - total. Si falta un campo, null.
 * - settings.window: ventana de sesión "8:30-11:00" u {inicio,fin};
 *   solo mueve la hora de la notificación de cierre (fin - 30 min).
 *
 * Kill Zones ET fijas (lun-vie): Londres 2:00, NY AM 8:30, NY PM 13:30.
 * Para el historial por franja, esos nombres significan Londres
 * 2:00-5:00, NY AM 8:30-11:00 y NY PM 13:30-16:00 ET.
 *
 * Factor adaptativo: base 1; racha de >=2 pérdidas seguidas hoy x0.5;
 * expectancy reciente (últimas 20 cerradas, null si <5) negativa x0.75
 * adicional; suelo 0.25. Riesgo sugerido = riesgo restante x factor
 * (o riesgoPorTrade x factor si está configurado, sin pasar del
 * restante); con pctLimite >= 0.8 queda además topado a
 * min(riesgoRestante, limiteDiario x 0.1).
 *
 * Anti-spam de notificaciones: reglasNotificacion es sin estado y
 * devuelve el aviso mientras la condición se cumple (killzone, noticia
 * y cierre pueden repetirse en llamadas seguidas). El llamante debe
 * deduplicar por id antes de mostrar/enviar: guardar los ids ya
 * enviados por fecha (y nombre de Kill Zone) y no reenviarlos.
 * `anterior` (snapshot previo o lista de ids ya enviados) solo evita
 * re-disparar limite-80/limite-100/killzone ya cruzados; no sustituye
 * la deduplicación del llamante.
 */
(function (root) {
  'use strict';
  const VERSION = '1.0.0';
  const KILL_ZONES = Object.freeze([
    Object.freeze({ nombre: 'Londres', minutos: 2 * 60 }),
    Object.freeze({ nombre: 'NY AM', minutos: 8 * 60 + 30 }),
    Object.freeze({ nombre: 'NY PM', minutos: 13 * 60 + 30 }),
  ]);
  const FRANJAS = Object.freeze({
    'londres': [2 * 60, 5 * 60],
    'ny am': [8 * 60 + 30, 11 * 60],
    'ny pm': [13 * 60 + 30, 16 * 60],
  });
  const ESTADOS_MUERTOS = new Set(['perdida', 'perdido', 'lost', 'failed',
    'fallida', 'cerrada', 'cerrado', 'closed', 'quemada', 'blown',
    'inactiva', 'inactive', 'archivada', 'archived']);

  const num = v => {
    if (v == null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  const cent = n => Math.round(n * 100) / 100;
  const dinero = n => (n < 0 ? '−$' : '$') +
    Math.abs(cent(n)).toLocaleString('en-US',
      { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const pctTxt = p => Math.round(p * 1000) / 10 + '%';
  const texto = v => (v == null ? null : String(v).trim() || null);
  const clave = v => (texto(v) || '').toLowerCase();

  /* ── Hora civil ET ──────────────────────────────────────────────── */
  const fmtET = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', weekday: 'short', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const DIAS_SEMANA = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  function partesET(instante) {
    const p = {};
    for (const x of fmtET.formatToParts(instante)) p[x.type] = x.value;
    const hora = Number(p.hour) % 24;
    return {
      fecha: `${p.year}-${p.month}-${p.day}`,
      diaSemana: DIAS_SEMANA[p.weekday],
      minutos: hora * 60 + Number(p.minute) + Number(p.second) / 60,
    };
  }
  const diaSemanaDe = fecha => {
    const [y, m, d] = fecha.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  };
  const sumarDias = (fecha, n) => {
    const [y, m, d] = fecha.split('-').map(Number);
    return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
  };
  const ordenCivil = (fecha, minutos) => {
    const [y, m, d] = fecha.split('-').map(Number);
    return Date.UTC(y, m - 1, d) + (minutos || 0) * 60000;
  };
  const fmtHora = minutos => {
    const m = Math.round(minutos);
    return String(Math.floor(m / 60)).padStart(2, '0') + ':' +
      String(m % 60).padStart(2, '0');
  };
  function parseHoraMin(v) {
    if (v == null) return null;
    if (typeof v === 'number') return Number.isFinite(v) ? v * 60 : null;
    if (typeof v === 'object') {
      const h = num(v.hora != null ? v.hora : v.hour);
      const m = num(v.min != null ? v.min : (v.minuto != null ? v.minuto : v.minute));
      return h == null ? null : h * 60 + (m || 0);
    }
    const s = String(v).trim();
    const m = s.match(/^(\d{1,2})(?::(\d{2}))?$/);
    return m ? Number(m[1]) * 60 + Number(m[2] || 0) : null;
  }

  /* ── Normalización de entradas ──────────────────────────────────── */
  const listaDe = v => {
    if (Array.isArray(v)) return v.slice();
    if (v && typeof v === 'object') {
      if (Array.isArray(v.trades)) return v.trades.slice();
      return Object.entries(v).map(([k, val]) =>
        (val && typeof val === 'object' ? { id: k, ...val } : val));
    }
    return [];
  };

  function fechaTrade(t) {
    let f = t.fecha != null ? t.fecha
      : t.date != null ? t.date
      : t.datetime != null ? t.datetime : t.fechaHora;
    let h = t.time != null ? t.time : t.hora;
    if (f == null && h != null && /[-T/]/.test(String(h))) { f = h; h = null; }
    if (f == null) return { dia: null, minutos: null };
    if (f instanceof Date || typeof f === 'number') {
      const d = new Date(f);
      if (Number.isNaN(d.getTime())) return { dia: null, minutos: null };
      const p = partesET(d);
      return { dia: p.fecha, minutos: p.minutos };
    }
    const s = String(f).trim();
    let m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (m) return { dia: s, minutos: parseHoraMin(h) };
    m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?\s*(Z|[+-]\d{2}:?\d{2})?$/);
    if (m) {
      if (m[5]) {
        const d = new Date(s.replace(' ', 'T'));
        if (!Number.isNaN(d.getTime())) {
          const p = partesET(d);
          return { dia: p.fecha, minutos: p.minutos };
        }
      }
      return { dia: m[1], minutos: Number(m[2]) * 60 + Number(m[3]) + Number(m[4] || 0) / 60 };
    }
    const d = new Date(s);
    if (!Number.isNaN(d.getTime())) {
      const p = partesET(d);
      return { dia: p.fecha, minutos: p.minutos };
    }
    return { dia: null, minutos: null };
  }

  /* Cerradas (pnl finito) en orden cronológico civil ET. `hasta` es el
     orden civil de `now`: una operación futura no entra en el snapshot. */
  function cerradas(trades, hasta) {
    return listaDe(trades)
      .filter(t => t && typeof t === 'object' && num(t.pnl) != null)
      .map((t, i) => {
        const { dia, minutos } = fechaTrade(t);
        return {
          raw: t, i, dia, minutos,
          pnl: num(t.pnl),
          r: num(t.r != null ? t.r : t.rReal),
          setup: texto(t.setup != null ? t.setup
            : t.setupId != null ? t.setupId : t.setup_id),
          accountId: t.accountId != null ? t.accountId : null,
          orden: dia ? ordenCivil(dia, minutos) : null,
        };
      })
      .filter(t => hasta == null || t.minutos == null || t.dia == null || t.orden <= hasta)
      .sort((a, b) => {
        if (a.orden == null && b.orden == null) return a.i - b.i;
        if (a.orden == null) return 1;
        if (b.orden == null) return -1;
        return a.orden - b.orden || a.i - b.i;
      });
  }

  function diasPorFecha(days) {
    const mapa = new Map();
    const entradas = Array.isArray(days)
      ? days.map(d => [d && (d.fecha || d.date), d])
      : days && typeof days === 'object'
        ? Object.entries(days)
        : [];
    for (const [k, d] of entradas) {
      if (!d || typeof d !== 'object') continue;
      const fecha = texto(d.fecha || d.date) || texto(k);
      if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) continue;
      mapa.set(fecha, {
        checks: d.checks != null ? d.checks : d.checklist,
        pnl: num(d.resultado != null ? d.resultado
          : d.pnl != null ? d.pnl
          : d.total != null ? d.total : d.resultadoDia),
      });
    }
    return mapa;
  }

  function parseChecks(input) {
    if (input == null) return [];
    const hechoDe = o => {
      if (typeof o === 'boolean') return o;
      if (!o || typeof o !== 'object') return null;
      for (const k of ['done', 'hecho', 'checked', 'completado', 'ok']) {
        if (typeof o[k] === 'boolean') return o[k];
      }
      return null;
    };
    if (Array.isArray(input)) {
      return input.map(item => {
        if (typeof item === 'string') return { id: item, label: item, hecho: null };
        if (!item || typeof item !== 'object') return null;
        const label = texto(item.label || item.texto || item.nombre || item.id);
        if (!label) return null;
        return { id: texto(item.id) || label, label, hecho: hechoDe(item) };
      }).filter(Boolean);
    }
    if (typeof input === 'object') {
      return Object.entries(input).map(([k, v]) => ({
        id: k,
        label: (v && typeof v === 'object' && texto(v.label || v.texto || v.nombre)) || k,
        hecho: hechoDe(v),
      }));
    }
    return [];
  }

  function checklistDe(settings, diaHoy) {
    let defs = parseChecks(settings && settings.checks);
    const estado = parseChecks(diaHoy && diaHoy.checks);
    if (!defs.length) defs = estado;
    const porClave = new Map();
    for (const e of estado) {
      porClave.set(clave(e.id), e);
      porClave.set(clave(e.label), e);
    }
    const items = defs.map(d => {
      const e = porClave.get(clave(d.id)) || porClave.get(clave(d.label));
      const hecho = e && e.hecho != null ? e.hecho : d.hecho === true;
      return { label: d.label, hecho };
    });
    return {
      hechos: items.filter(i => i.hecho).length,
      total: items.length,
      faltan: items.filter(i => !i.hecho).map(i => i.label),
    };
  }

  function valorRegla(settings, roles, claves) {
    const rules = settings && (settings.rules != null ? settings.rules : settings.reglas);
    if (Array.isArray(rules)) {
      const item = rules.find(r => r && typeof r === 'object' &&
        roles.includes(clave(r.role || r.id || r.key || r.tipo || r.nombre)));
      if (item) {
        const v = num(item.value != null ? item.value
          : item.valor != null ? item.valor
          : item.monto != null ? item.monto
          : item.limite != null ? item.limite : item.cantidad);
        if (v != null) return v;
      }
    } else if (rules && typeof rules === 'object') {
      for (const k of claves) if (num(rules[k]) != null) return num(rules[k]);
    }
    if (settings) {
      for (const k of claves) if (num(settings[k]) != null) return num(settings[k]);
    }
    return null;
  }

  function ventanaDe(settings) {
    const w = settings && settings.window;
    if (w == null) return null;
    let inicio = null, fin = null;
    if (typeof w === 'string') {
      const partes = w.split(/\s*[-–]\s*/);
      if (partes.length === 2) { inicio = parseHoraMin(partes[0]); fin = parseHoraMin(partes[1]); }
    } else if (typeof w === 'object') {
      inicio = parseHoraMin(w.inicio != null ? w.inicio : w.start != null ? w.start : w.desde);
      fin = parseHoraMin(w.fin != null ? w.fin : w.end != null ? w.end : w.hasta);
    }
    if (inicio == null || fin == null) return null;
    return { inicio: fmtHora(inicio), fin: fmtHora(fin) };
  }

  function cuentasPriorizadas(settings) {
    const vivas = listaDe(settings && settings.accounts)
      .filter(a => a && typeof a === 'object' && a.activa !== false &&
        !ESTADOS_MUERTOS.has(clave(a.status || a.estado)));
    const filas = vivas.map(a => {
      const dd = num(a.dd), total = num(a.total), best = num(a.best), target = num(a.target);
      const colchon = dd != null && total != null && best != null
        ? cent(dd - (best - total)) : null;
      const distanciaPayout = target != null && total != null
        ? cent(Math.max(0, target - total)) : null;
      const relDD = colchon != null && dd > 0 ? colchon / dd : null;
      const relPayout = distanciaPayout != null && target > 0
        ? distanciaPayout / target : null;
      const rel = relDD == null ? relPayout
        : relPayout == null ? relDD : Math.min(relDD, relPayout);
      let motivo;
      if (relDD != null && (relPayout == null || relDD <= relPayout)) {
        motivo = colchon < 0
          ? `DD superado por ${dinero(-colchon)} según dd/best/total: no operar esta cuenta.`
          : `A ${dinero(colchon)} del drawdown (${pctTxt(relDD)} del DD de ${dinero(dd)}): proteger primero.`;
      } else if (relPayout != null) {
        motivo = distanciaPayout === 0
          ? 'Objetivo de payout alcanzado según target/total.'
          : `A ${dinero(distanciaPayout)} del payout (${pctTxt(relPayout)} del objetivo de ${dinero(target)}).`;
      } else {
        motivo = 'Sin dd/best/total/target suficientes: no se puede priorizar con cifras.';
      }
      return {
        id: a.id != null ? a.id : texto(a.name || a.nombre || a.firm),
        nombre: texto(a.name || a.nombre || a.firm) || String(a.id != null ? a.id : 'Cuenta'),
        colchon,
        distanciaDD: colchon,
        distanciaPayout,
        prioridad: null,
        motivo,
        _rel: rel == null ? Infinity : rel,
      };
    });
    filas.sort((x, y) => x._rel - y._rel ||
      (x.colchon == null ? Infinity : x.colchon) -
      (y.colchon == null ? Infinity : y.colchon) ||
      x.nombre.localeCompare(y.nombre));
    return filas.map((f, i) => ({
      id: f.id, nombre: f.nombre, colchon: f.colchon,
      distanciaDD: f.distanciaDD, distanciaPayout: f.distanciaPayout,
      prioridad: i + 1, motivo: f.motivo,
    }));
  }

  function proximaKillZone(fecha, minutos) {
    for (let offset = 0; offset <= 7; offset++) {
      const dia = sumarDias(fecha, offset);
      const ds = diaSemanaDe(dia);
      if (ds === 0 || ds === 6) continue;
      for (const kz of KILL_ZONES) {
        const faltan = offset * 1440 + kz.minutos - minutos;
        if (faltan >= 0) {
          return {
            nombre: kz.nombre,
            inicioET: fmtHora(kz.minutos),
            minutosFaltan: Math.ceil(faltan),
          };
        }
      }
    }
    return null;
  }

  /* ── snapshot ───────────────────────────────────────────────────── */
  function snapshot(entrada) {
    const e = entrada || {};
    const settings = e.settings || {};
    const ahora = e.now != null ? new Date(e.now) : new Date();
    const instante = Number.isNaN(ahora.getTime()) ? new Date() : ahora;
    const hoy = partesET(instante);
    const fecha = hoy.fecha;
    const ops = cerradas(e.trades, ordenCivil(fecha, hoy.minutos));
    const opsHoy = ops.filter(t => t.dia === fecha);
    const pnlHoy = cent(opsHoy.reduce((s, t) => s + t.pnl, 0));
    const perdidaHoy = cent(Math.max(0, -pnlHoy));

    const maxLoss = valorRegla(settings, ['maxloss'],
      ['maxLoss', 'maxPerdidaDiaria', 'perdidaMaximaDiaria', 'dailyMaxLoss',
       'limiteDiario', 'maxLossDiario']);
    const limiteDiario = maxLoss != null && maxLoss > 0 ? cent(maxLoss) : null;
    const maxLossesRaw = valorRegla(settings, ['maxlosses'],
      ['maxLosses', 'maxPerdidas', 'maxPerdidasSeguidas', 'perdidasMaximas']);
    const maxLosses = maxLossesRaw != null && maxLossesRaw > 0
      ? Math.floor(maxLossesRaw) : null;
    const riesgoBaseRaw = valorRegla(settings, ['riesgo', 'risk'],
      ['riesgoPorTrade', 'riesgoPorOperacion', 'riskPerTrade', 'riesgoBase']);
    const riesgoBase = riesgoBaseRaw != null && riesgoBaseRaw > 0 ? riesgoBaseRaw : null;

    const riesgoRestante = limiteDiario == null ? null
      : cent(Math.max(0, limiteDiario - perdidaHoy));
    const pctLimite = limiteDiario == null ? null
      : Math.round((perdidaHoy / limiteDiario) * 10000) / 10000;

    let rachaPerdidas = 0;
    for (let i = opsHoy.length - 1; i >= 0 && opsHoy[i].pnl < 0; i--) rachaPerdidas++;

    const pnlPorDia = new Map();
    for (const t of ops) {
      if (t.dia) pnlPorDia.set(t.dia, cent((pnlPorDia.get(t.dia) || 0) + t.pnl));
    }
    const dias = diasPorFecha(e.days);
    for (const [f, d] of dias) {
      if (!pnlPorDia.has(f) && d.pnl != null) pnlPorDia.set(f, d.pnl);
    }
    let rachaDiasVerdes = 0;
    {
      let cursor = fecha;
      while (diaSemanaDe(cursor) === 0 || diaSemanaDe(cursor) === 6) {
        cursor = sumarDias(cursor, -1);
      }
      if (cursor === fecha && !(pnlPorDia.get(cursor) > 0) &&
          !(pnlPorDia.get(cursor) < 0)) {
        do { cursor = sumarDias(cursor, -1); }
        while (diaSemanaDe(cursor) === 0 || diaSemanaDe(cursor) === 6);
      }
      for (let i = 0; i < 366; i++) {
        if (!(pnlPorDia.get(cursor) > 0)) break;
        rachaDiasVerdes++;
        do { cursor = sumarDias(cursor, -1); }
        while (diaSemanaDe(cursor) === 0 || diaSemanaDe(cursor) === 6);
      }
    }

    const ultimas = ops.slice(-20);
    const expectancyReciente = ultimas.length < 5 ? null
      : cent(ultimas.reduce((s, t) => s + t.pnl, 0) / ultimas.length);

    let factorAdaptativo = 1;
    const porque = [];
    if (rachaPerdidas >= 2) {
      factorAdaptativo *= 0.5;
      porque.push(`Racha de ${rachaPerdidas} pérdidas seguidas hoy: factor x0.5.`);
    }
    if (expectancyReciente != null && expectancyReciente < 0) {
      factorAdaptativo *= 0.75;
      porque.push(`Expectancy reciente ${dinero(expectancyReciente)} por operación ` +
        `(últimas ${ultimas.length} cerradas): factor x0.75 adicional.`);
    }
    factorAdaptativo = Math.max(0.25, factorAdaptativo);

    let riesgoSugerido = null;
    if (limiteDiario == null) {
      porque.push('Sin límite diario configurado: riesgo restante y sugerido en null, no se inventan.');
    } else {
      riesgoSugerido = cent(Math.min(riesgoRestante,
        (riesgoBase != null ? riesgoBase : riesgoRestante) * factorAdaptativo));
      if (pctLimite >= 0.8) {
        riesgoSugerido = cent(Math.min(riesgoSugerido, riesgoRestante, limiteDiario * 0.1));
        porque.push(`Pérdida de hoy al ${pctTxt(pctLimite)} del límite: ` +
          `riesgo sugerido topado a min(riesgo restante, 10% del límite).`);
      }
      if (factorAdaptativo === 1 && pctLimite < 0.8) {
        porque.push('Factor 1: sin racha de 2 pérdidas hoy' +
          (expectancyReciente == null
            ? ' y sin muestra suficiente para expectancy reciente.'
            : ' ni expectancy reciente negativa.'));
      }
    }

    return {
      fecha,
      pnlHoy,
      limiteDiario,
      perdidaHoy,
      riesgoRestante,
      pctLimite,
      rachaPerdidas,
      rachaDiasVerdes,
      expectancyReciente,
      factorAdaptativo,
      riesgoSugerido,
      porque,
      checklist: checklistDe(settings, dias.get(fecha)),
      cuentasPriorizadas: cuentasPriorizadas(settings),
      proximaKillZone: proximaKillZone(fecha, hoy.minutos),
      // Auxiliares para puedeOperar/reglasNotificacion/cierreSesion.
      maxLosses,
      operacionesHoy: opsHoy.length,
      ventana: ventanaDe(settings),
    };
  }

  /* ── puedeOperar ────────────────────────────────────────────────── */
  function enFranja(t, franja) {
    if (franja == null) return true;
    if (t.minutos == null) return false;
    if (typeof franja === 'number') {
      const hora = franja > 23 ? Math.floor(franja / 60) : franja;
      return Math.floor(t.minutos / 60) === hora;
    }
    if (typeof franja === 'object') {
      const inicio = parseHoraMin(franja.inicio != null ? franja.inicio
        : franja.desde != null ? franja.desde : franja.start);
      const fin = parseHoraMin(franja.fin != null ? franja.fin
        : franja.hasta != null ? franja.hasta : franja.end);
      if (inicio != null && fin != null) return t.minutos >= inicio && t.minutos < fin;
      const hora = num(franja.hora != null ? franja.hora : franja.hour);
      return hora != null && Math.floor(t.minutos / 60) === hora;
    }
    const s = clave(franja);
    if (FRANJAS[s]) return t.minutos >= FRANJAS[s][0] && t.minutos < FRANJAS[s][1];
    const rango = s.split(/\s*[-–]\s*/);
    if (rango.length === 2) {
      const inicio = parseHoraMin(rango[0]), fin = parseHoraMin(rango[1]);
      if (inicio != null && fin != null) return t.minutos >= inicio && t.minutos < fin;
    }
    const minutos = parseHoraMin(s);
    return minutos != null && Math.floor(t.minutos / 60) === Math.floor(minutos / 60);
  }

  function historialSetupFranja(trades, setup, franjaHora) {
    if (trades == null || (setup == null && franjaHora == null)) return null;
    const ops = cerradas(trades, null).filter(t =>
      (setup == null || clave(t.setup) === clave(setup)) && enFranja(t, franjaHora));
    const pnl = cent(ops.reduce((s, t) => s + t.pnl, 0));
    return {
      n: ops.length,
      expectancy: ops.length ? cent(pnl / ops.length) : null,
      pnl,
    };
  }

  function setupsPermitidos(reglasATEMA) {
    const lista = Array.isArray(reglasATEMA) ? reglasATEMA
      : reglasATEMA && typeof reglasATEMA === 'object'
        ? (reglasATEMA.setups || reglasATEMA.setupPermitidos || reglasATEMA.playbook)
        : null;
    if (!Array.isArray(lista)) return null;
    const nombres = lista.map(s => clave(
      typeof s === 'string' ? s : s && (s.id || s.nombre || s.name || s.setup)
    )).filter(Boolean);
    return nombres.length ? nombres : null;
  }

  function puedeOperar(entrada) {
    const e = entrada || {};
    const snap = e.snapshot || {};
    const riesgo = num(e.riesgo);
    const mensajes = [];
    let nivel = 'ok';
    const bloquear = msg => { nivel = 'no'; mensajes.push(msg); };
    const precaver = msg => { if (nivel === 'ok') nivel = 'precaucion'; mensajes.push(msg); };

    const restante = num(snap.riesgoRestante);
    const pct = num(snap.pctLimite);
    const racha = num(snap.rachaPerdidas) || 0;
    const reglas = e.reglasATEMA && typeof e.reglasATEMA === 'object' && !Array.isArray(e.reglasATEMA)
      ? e.reglasATEMA : {};
    const maxLosses = num(snap.maxLosses) != null ? num(snap.maxLosses)
      : num(reglas.maxLosses != null ? reglas.maxLosses : reglas.maxPerdidas);

    if (pct != null && pct >= 1) {
      bloquear(`Límite diario alcanzado: pérdida de hoy ${dinero(snap.perdidaHoy || 0)}` +
        (snap.limiteDiario != null ? ` sobre un límite de ${dinero(snap.limiteDiario)}` : '') +
        '. No operar más hoy.');
    }
    if (maxLosses != null && maxLosses > 0 && racha >= maxLosses) {
      bloquear(`Racha de ${racha} pérdidas seguidas: alcanzó el máximo de ${maxLosses}. No operar.`);
    }
    if (riesgo != null && restante != null && riesgo > restante) {
      bloquear(`Riesgo ${dinero(riesgo)} mayor que el riesgo restante ${dinero(restante)}.`);
    }
    if (riesgo == null) {
      precaver('Sin riesgo declarado: no se puede verificar contra el límite diario.');
    } else if (restante == null) {
      precaver('Sin límite diario configurado: el riesgo no se puede verificar contra un límite.');
    } else if (nivel !== 'no' && snap.riesgoSugerido != null &&
        riesgo > snap.riesgoSugerido) {
      precaver(`Riesgo ${dinero(riesgo)} por encima del sugerido ${dinero(snap.riesgoSugerido)} ` +
        `(factor adaptativo ${snap.factorAdaptativo}).`);
    }

    const historial = historialSetupFranja(e.trades, e.setup, e.franjaHora);
    if (historial && historial.n >= 5 && historial.expectancy < 0) {
      precaver(`Historial ${e.setup ? 'del setup ' + e.setup + ' ' : ''}` +
        `${e.franjaHora != null ? 'en esa franja ' : ''}con expectancy ` +
        `${dinero(historial.expectancy)} por operación en ${historial.n} operaciones ` +
        `(PnL ${dinero(historial.pnl)}).`);
    }
    const permitidos = setupsPermitidos(e.reglasATEMA);
    if (permitidos && e.setup && !permitidos.includes(clave(e.setup))) {
      precaver(`Setup ${e.setup} fuera de las reglas AT-EMA recibidas.`);
    }
    if (num(snap.factorAdaptativo) != null && snap.factorAdaptativo < 1) {
      precaver(`Factor adaptativo ${snap.factorAdaptativo}: tamaño reducido` +
        (Array.isArray(snap.porque) && snap.porque.length
          ? ' (' + snap.porque.join(' ') + ')' : '.'));
    }
    const chk = snap.checklist || {};
    if (chk.total > 0 && chk.hechos < chk.total) {
      precaver(`Checklist incompleto: ${chk.hechos}/${chk.total}` +
        (chk.faltan && chk.faltan.length ? `; faltan ${chk.faltan.join(', ')}` : '') + '.');
    }
    if (nivel === 'ok') {
      mensajes.push('Dentro del límite diario, checklist completo y sin señales de precaución en los datos.');
    }

    return {
      puede: nivel !== 'no',
      nivel,
      riesgoRestanteTras: restante == null ? null
        : riesgo == null ? restante : cent(restante - riesgo),
      mensajes,
      historialSetupFranja: historial,
    };
  }

  /* ── reglasNotificacion ─────────────────────────────────────────── */
  function idsYaEnviados(anterior) {
    if (Array.isArray(anterior) || anterior instanceof Set) {
      return new Set(Array.from(anterior).map(String));
    }
    if (anterior && typeof anterior === 'object' && Array.isArray(anterior.ids)) {
      return new Set(anterior.ids.map(String));
    }
    return new Set();
  }

  function reglasNotificacion(entrada) {
    const e = entrada || {};
    const snap = e.snapshot || {};
    const anterior = e.anterior && typeof e.anterior === 'object' &&
      !Array.isArray(e.anterior) && !(e.anterior instanceof Set) &&
      !Array.isArray(e.anterior.ids) ? e.anterior : null;
    const enviados = idsYaEnviados(e.anterior);
    const t = parseHoraMin(e.ahoraET);
    const noticia = e.noticiaAltaImpacto;
    const hayNoticia = !!noticia;
    const chk = snap.checklist || {};
    const checklistIncompleto = chk.total > 0 && chk.hechos < chk.total;
    const pct = num(snap.pctLimite);
    const avisos = [];

    if (pct != null && pct >= 1 &&
        !(anterior && num(anterior.pctLimite) >= 1)) {
      avisos.push({
        id: 'limite-100',
        titulo: 'Límite diario alcanzado',
        cuerpo: `Pérdida de hoy ${dinero(snap.perdidaHoy || 0)}` +
          (snap.limiteDiario != null ? ` sobre un límite de ${dinero(snap.limiteDiario)}` : '') +
          '. Sesión cerrada por hoy.',
      });
    } else if (pct != null && pct >= 0.8 &&
        !(anterior && num(anterior.pctLimite) >= 0.8)) {
      avisos.push({
        id: 'limite-80',
        titulo: '80% del límite diario',
        cuerpo: `Pérdida de hoy ${dinero(snap.perdidaHoy || 0)} (${pctTxt(pct)} del límite` +
          (snap.limiteDiario != null ? ` de ${dinero(snap.limiteDiario)}` : '') +
          `). Riesgo restante: ${dinero(snap.riesgoRestante || 0)}.`,
      });
    }

    const kz = snap.proximaKillZone;
    const kzYaAvisada = anterior && anterior.proximaKillZone &&
      anterior.proximaKillZone.nombre === (kz && kz.nombre) &&
      anterior.proximaKillZone.inicioET === (kz && kz.inicioET) &&
      anterior.proximaKillZone.minutosFaltan <= 15;
    if (kz && kz.minutosFaltan <= 15 && (checklistIncompleto || hayNoticia) && !kzYaAvisada) {
      avisos.push({
        id: 'killzone',
        titulo: `Kill Zone ${kz.nombre} en ${kz.minutosFaltan} min`,
        cuerpo: `${kz.nombre} abre ${kz.inicioET} ET.` +
          (checklistIncompleto
            ? ` Checklist ${chk.hechos}/${chk.total}; faltan ${chk.faltan.join(', ')}.`
            : '') +
          (hayNoticia ? ' Hay noticia de alto impacto.' : ''),
      });
    }

    if (hayNoticia) {
      const n = typeof noticia === 'object' ? noticia : {};
      avisos.push({
        id: 'noticia',
        titulo: texto(n.titulo || n.nombre) || 'Noticia de alto impacto',
        cuerpo: (texto(n.hora) ? `A las ${n.hora} ET. ` : '') +
          'Revisar el plan antes de entrar: spread y slippage pueden dispararse.' +
          (checklistIncompleto ? ` Checklist ${chk.hechos}/${chk.total}.` : ''),
      });
    }

    const finVentana = snap.ventana ? parseHoraMin(snap.ventana.fin) : null;
    const finCierre = finVentana != null ? finVentana : 17 * 60;
    const diaSemana = snap.fecha && /^\d{4}-\d{2}-\d{2}$/.test(snap.fecha)
      ? diaSemanaDe(snap.fecha) : null;
    if (t != null && diaSemana >= 1 && diaSemana <= 5 &&
        t >= finCierre - 30 && t < finCierre &&
        ((snap.operacionesHoy || 0) > 0 || (snap.pnlHoy || 0) !== 0)) {
      avisos.push({
        id: 'cierre',
        titulo: 'Cierre de sesión',
        cuerpo: `PnL de hoy ${dinero(snap.pnlHoy || 0)} en ${snap.operacionesHoy || 0} operaciones. ` +
          'Registrar el cierre y la acción de mañana antes de terminar.',
      });
    }

    let salida = avisos.filter(a => !enviados.has(a.id));
    // Silencio fuera de 2:00-17:00 ET: solo limite-100 atraviesa.
    if (t != null && (t < 2 * 60 || t >= 17 * 60)) {
      salida = salida.filter(a => a.id === 'limite-100');
    }
    if (e.reglasActivas != null) {
      const activas = Array.isArray(e.reglasActivas) || e.reglasActivas instanceof Set
        ? new Set(Array.from(e.reglasActivas).map(String))
        : new Set(Object.entries(e.reglasActivas)
            .filter(([, v]) => v).map(([k]) => k));
      salida = salida.filter(a => activas.has(a.id));
    }
    return salida;
  }

  /* ── cierreSesion ───────────────────────────────────────────────── */
  function cierreSesion(entrada) {
    const e = entrada || {};
    const snap = e.snapshot || {};
    const ops = cerradas(e.tradesHoy, null);
    const n = ops.length;
    const pnl = n ? cent(ops.reduce((s, t) => s + t.pnl, 0)) : cent(snap.pnlHoy || 0);
    const chk = snap.checklist || {};
    const checklistIncompleto = chk.total > 0 && chk.hechos < chk.total;

    const resumenPartes = [
      n ? `Hoy: ${n} operaciones, PnL ${dinero(pnl)}.` : 'Hoy: sin operaciones cerradas registradas.',
    ];
    if (snap.limiteDiario != null) {
      resumenPartes.push(`Pérdida ${dinero(snap.perdidaHoy || 0)} de un límite de ` +
        `${dinero(snap.limiteDiario)} (${pctTxt(snap.pctLimite || 0)}).`);
    }
    if ((snap.rachaPerdidas || 0) >= 2) {
      resumenPartes.push(`Racha final de ${snap.rachaPerdidas} pérdidas seguidas.`);
    }
    if (chk.total > 0) {
      resumenPartes.push(`Checklist ${chk.hechos}/${chk.total}.`);
    }
    const resumen = resumenPartes.join(' ');

    if (!n) {
      return {
        fugaPrincipal: null,
        accionManana: checklistIncompleto
          ? `Completar el checklist (${chk.faltan.join(', ')}) antes de la primera entrada.`
          : snap.limiteDiario == null
            ? 'Definir el límite diario antes de operar: hoy no había uno configurado.'
            : 'Mantener checklist completo y riesgo dentro del sugerido antes de la primera entrada.',
        resumen,
      };
    }

    const tagsDe = t => (Array.isArray(t.raw.tags) ? t.raw.tags : []).map(clave);
    const fueraSetup = ops.filter(t => !t.setup ||
      ['fuera-plan', 'fuera de plan', 'ninguno', 'sin setup', 'otro'].includes(clave(t.setup)) ||
      tagsDe(t).includes('fuera-plan'));
    const fueraChecklist = ops.filter(t => {
      if (t.raw.checklistCompleto === false || t.raw.checklist === false ||
          t.raw.fueraChecklist === true) return true;
      const checks = parseChecks(t.raw.checks);
      return checks.length > 0 && checks.some(c => c.hecho !== true);
    });
    const riesgoDe = t => num(t.raw.riesgo != null ? t.raw.riesgo
      : t.raw.risk != null ? t.raw.risk
      : t.raw.riesgoInicial != null ? t.raw.riesgoInicial : t.raw.riskAmount);
    const sobredimension = snap.riesgoSugerido != null && snap.riesgoSugerido > 0
      ? ops.filter(t => riesgoDe(t) != null && riesgoDe(t) > snap.riesgoSugerido)
      : [];
    let rachaMax = 0, rachaActual = 0, pnlRacha = 0, pnlRachaActual = 0;
    for (const t of ops) {
      if (t.pnl < 0) {
        rachaActual++; pnlRachaActual = cent(pnlRachaActual + t.pnl);
        if (rachaActual > rachaMax) { rachaMax = rachaActual; pnlRacha = pnlRachaActual; }
      } else { rachaActual = 0; pnlRachaActual = 0; }
    }

    const suma = lista => cent(lista.reduce((s, t) => s + t.pnl, 0));
    const categorias = [];
    if (fueraSetup.length) categorias.push({
      n: fueraSetup.length, pnl: suma(fueraSetup),
      fuga: `Fuera de setup: ${fueraSetup.length} operaciones, PnL ${dinero(suma(fueraSetup))}.`,
      accion: 'Mañana: solo setups del playbook; lo demás se anota, no se opera.',
    });
    if (fueraChecklist.length) categorias.push({
      n: fueraChecklist.length, pnl: suma(fueraChecklist),
      fuga: `Fuera de checklist: ${fueraChecklist.length} operaciones, PnL ${dinero(suma(fueraChecklist))}.`,
      accion: 'Mañana: checklist completo antes de la primera entrada, sin excepciones.',
    });
    else if (checklistIncompleto) categorias.push({
      n, pnl,
      fuga: `Sesión con checklist incompleto (${chk.hechos}/${chk.total}; faltan ` +
        `${chk.faltan.join(', ')}): ${n} operaciones, PnL ${dinero(pnl)}.`,
      accion: 'Mañana: checklist completo antes de la primera entrada, sin excepciones.',
    });
    if (sobredimension.length) categorias.push({
      n: sobredimension.length, pnl: suma(sobredimension),
      fuga: `Sobredimensión: ${sobredimension.length} operaciones con riesgo mayor que el ` +
        `sugerido ${dinero(snap.riesgoSugerido)}, PnL ${dinero(suma(sobredimension))}.`,
      accion: `Mañana: riesgo por operación máximo ${dinero(snap.riesgoSugerido)} ` +
        '(el sugerido de hoy) hasta recuperar el factor.',
    });
    if (rachaMax >= 2) categorias.push({
      n: rachaMax, pnl: pnlRacha,
      fuga: `Racha de ${rachaMax} pérdidas seguidas: PnL ${dinero(pnlRacha)} en esa racha.`,
      accion: 'Mañana: tras 2 pérdidas seguidas, pausa obligatoria y factor x0.5 antes de reentrar.',
    });

    if (!categorias.length) {
      return {
        fugaPrincipal: pnl < 0
          ? `Sin fuga de proceso medible en los datos de hoy; el día cerró en ${dinero(pnl)}.`
          : null,
        accionManana: pnl < 0
          ? 'Revisar las operaciones perdedoras contra el playbook antes de cambiar reglas.'
          : 'Repetir el proceso: sin fuga medible hoy; mantener checklist y riesgo sugerido.',
        resumen,
      };
    }
    categorias.sort((a, b) => a.pnl - b.pnl || b.n - a.n);
    return {
      fugaPrincipal: categorias[0].fuga,
      accionManana: categorias[0].accion,
      resumen,
    };
  }

  /* ── snapshotContrato ─────────────────────────────────────────────
   * Forma publicable en cabina_snapshot: lo que calculó snapshot() más
   * lo que leen las reglas de sesion-push (checklist {done,total},
   * estado, noticias), que hablan otro dialecto que el motor. Sin esta
   * traducción la fila publicada no dispararía ni una regla de push.
   * estado se deriva, no se inventa: límite alcanzado → 'limite';
   * con operaciones hoy → 'activa'; si no → 'preparacion'. ('cerrada'
   * la pone el cierre, no este constructor.) noticias se sanea: solo
   * {hora HH:MM, titulo, impacto} con hora legible; lo demás se cae. */
  function snapshotContrato(snap, extras) {
    const s = snap || {};
    const e = extras || {};
    const chk = s.checklist || {};
    let estado = 'preparacion';
    if (s.pctLimite != null && s.pctLimite >= 1) estado = 'limite';
    else if ((s.operacionesHoy || 0) > 0) estado = 'activa';
    if (e.estado === 'cerrada' || e.estado === 'pausa') estado = e.estado;
    const noticias = (Array.isArray(e.noticias) ? e.noticias : [])
      .map(n => {
        if (!n || typeof n !== 'object') return null;
        const hora = texto(n.hora);
        if (!hora || !/^\d{1,2}:\d{2}$/.test(hora)) return null;
        return {
          hora,
          titulo: (texto(n.titulo || n.nombre) || 'Noticia').slice(0, 80),
          impacto: texto(n.impacto) || 'alto',
        };
      })
      .filter(Boolean)
      .slice(0, 8);
    return {
      fecha: s.fecha != null ? s.fecha : null,
      pnlHoy: s.pnlHoy != null ? s.pnlHoy : null,
      limiteDiario: s.limiteDiario != null ? s.limiteDiario : null,
      perdidaHoy: s.perdidaHoy != null ? s.perdidaHoy : null,
      riesgoRestante: s.riesgoRestante != null ? s.riesgoRestante : null,
      riesgoSugerido: s.riesgoSugerido != null ? s.riesgoSugerido : null,
      pctLimite: s.pctLimite != null ? s.pctLimite : null,
      factorAdaptativo: s.factorAdaptativo != null ? s.factorAdaptativo : null,
      porque: Array.isArray(s.porque) ? s.porque.slice() : [],
      rachaPerdidas: s.rachaPerdidas || 0,
      rachaDiasVerdes: s.rachaDiasVerdes || 0,
      expectancyReciente: s.expectancyReciente != null ? s.expectancyReciente : null,
      operacionesHoy: s.operacionesHoy || 0,
      checklist: {
        done: chk.hechos || 0,
        total: chk.total || 0,
        hechos: chk.hechos || 0,
        faltan: Array.isArray(chk.faltan) ? chk.faltan.slice() : [],
      },
      checklistCompleto: (chk.total || 0) > 0 && chk.hechos >= chk.total,
      cuentasPriorizadas: Array.isArray(s.cuentasPriorizadas)
        ? s.cuentasPriorizadas : [],
      proximaKillZone: s.proximaKillZone || null,
      ventana: s.ventana || null,
      estado,
      noticias,
    };
  }

  const api = Object.freeze({
    VERSION, KILL_ZONES, snapshot, snapshotContrato, puedeOperar,
    reglasNotificacion, cierreSesion,
  });
  root.CabinaDinamicas = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
