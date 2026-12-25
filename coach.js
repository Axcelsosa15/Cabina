/* CabinaCoach · próximo experimento de proceso, no señales de compra/venta.
 * Solo transforma patrones ya calculados por CabinaLabs a acciones revisables.
 * No lee broker, no guarda datos, no llama a modelos ni a APIs.
 */
(function (root) {
  'use strict';
  const VERSION = '1.0.0';
  const TEMPLATES = Object.freeze({
    'third-trade-decay': {
      title: 'Revisar las entradas desde el tercer trade',
      next: 'Durante las próximas 10 sesiones, registra por qué vuelves a entrar después del segundo trade. Compara resultados con y sin una pausa antes del siguiente.',
    },
    'overtrading': {
      title: 'Probar un límite de operaciones planificado',
      next: 'Define antes de la sesión un máximo experimental de operaciones; registra las oportunidades descartadas y contrasta el resultado durante 10 sesiones.',
    },
    'revenge': {
      title: 'Revisar decisiones después de una pérdida',
      next: 'Tras la primera pérdida, registra la razón objetiva del siguiente setup y comprueba si el plan se cumplió antes de tomar otra entrada.',
    },
    'cold-streak': {
      title: 'Examinar las entradas tras dos pérdidas',
      next: 'Revisa las operaciones posteriores a dos pérdidas seguidas y comprueba si cumplen el mismo checklist que las primeras del día.',
    },
    'oversize': {
      title: 'Auditar tamaño y riesgo de posición',
      next: 'Contrasta el tamaño usado con el stop y el riesgo presupuestado. Evalúa si las entradas mayores siguen tu plan, sin aumentar el riesgo para probarlo.',
    },
    'off-plan': {
      title: 'Estudiar operaciones fuera de protocolo',
      next: 'Revisa las operaciones de calidad C; identifica qué condición del playbook se incumplió y escribe una regla que puedas verificar antes de la entrada.',
    },
    'fomo': {
      title: 'Revisar las entradas etiquetadas FOMO',
      next: 'Compara las entradas marcadas como FOMO con tu checklist. No atribuyas FOMO a operaciones sin esa etiqueta o nota.',
    },
    'discipline-bad': {
      title: 'Comprobar si el checklist mide tu proceso',
      next: 'Revisa qué pasos se completaron y cuándo; separar registro de disciplina y resultado de mercado evita confundir correlación con habilidad.',
    },
    'expectancy-decay': {
      title: 'Investigar cambios en la expectativa',
      next: 'Divide la muestra por período, setup y sesión para formular una hipótesis de régimen. Valídala con operaciones nuevas antes de cambiar reglas.',
    },
    'conviction-bad': {
      title: 'Recalibrar el criterio A/B/C',
      next: 'Compara la valoración asignada antes de entrar con el cumplimiento real del setup. No subas una nota solo porque el trade terminó ganador.',
    },
  });
  const finite = x => typeof x === 'number' && Number.isFinite(x);
  function recommendations(raw, options) {
    const source = Array.isArray(raw) ? raw : raw && Array.isArray(raw.insights) ? raw.insights : [];
    const opts = options || {};
    const max = Number.isInteger(opts.max) ? Math.min(3, Math.max(1, opts.max)) : 3;
    const candidates = [];
    for (const row of source) {
      if (!row || !TEMPLATES[row.id] || !['warn', 'bad'].includes(row.sev)) continue;
      const n = Number(row.n);
      if (!Number.isInteger(n) || n < 3) continue;
      if (!Array.isArray(row.ids)) continue;
      const ids = Array.from(new Set(row.ids.filter(v => typeof v === 'string' && v.trim()).map(v => v.trim())));
      if (!ids.length) continue;
      const template = TEMPLATES[row.id];
      candidates.push({
        id: row.id,
        title: template.title,
        nextStep: template.next,
        evidence: String(row.detail || '').slice(0, 700),
        confidence: String(row.confidence || 'muestra observacional').slice(0, 160),
        n, ids,
        severity: row.sev,
      });
    }
    // El mismo conjunto de operaciones puede disparar varias reglas correlacionadas.
    // Evitar entregar tres tareas para el mismo problema. No afirmar causalidad.
    candidates.sort((a, b) =>
      Number(b.severity === 'bad') - Number(a.severity === 'bad') ||
      b.n - a.n || a.id.localeCompare(b.id));
    const chosen = [];
    for (const item of candidates) {
      const set = new Set(item.ids);
      const overlapping = chosen.some(prev => {
        const intersection = prev.ids.filter(id => set.has(id)).length;
        return intersection / Math.min(prev.ids.length, item.ids.length) >= 0.7;
      });
      if (!overlapping) chosen.push(item);
      if (chosen.length >= max) break;
    }
    return {
      version: VERSION,
      status: chosen.length ? 'evidence' : 'insufficient',
      recommendations: chosen,
      reason: chosen.length ? '' :
        'No hay patrones accionables con evidencia suficiente. Registrar más operaciones no garantiza que aparezca uno.',
    };
  }
  /* ── Coach explicable (#160): cada señal con su evidencia ──────────
     Recibe señales ya agregadas por la app (senalesDe) y patrones de
     CabinaInteligencia; no calcula PnL ni lee datos. Muestra mínima 3:
     con menos es anécdota y se dice, no se disfraza de patrón. */
  const ACCION_SENAL = Object.freeze({
    sin_stop: 'Próxima sesión: ninguna entrada sin stop escrito antes de ejecutar.',
    fuera_ventana: 'Próxima sesión: opera solo dentro de tu ventana; fuera de ella, registra y no entres.',
    salio_antes: 'Próxima sesión: si entras, deja que la invalidación o el objetivo decidan la salida.',
    sin_invalidacion: 'Próxima sesión: escribe la invalidación antes de entrar; sin ella no hay operación.',
    condiciones: 'Próxima sesión: las cuatro condiciones marcadas o no se entra.',
    calidad_c: 'Próxima sesión: calidad C = no operar; anota la oportunidad y sigue.',
    calidad_b: 'Próxima sesión: nombra la desviación antes de entrar o espera la A.',
    paso_stop: 'Próxima sesión: el stop se respeta al tick; salir más allá no es una opción.',
    gate_proceso: 'Próxima sesión: pre-sesión completa antes de la primera entrada.',
    aguanto: 'Próxima sesión: invalidación cumplida = salida inmediata, sin negociar.',
    nervios: 'Próxima sesión: define la salida por escrito; los nervios no cierran operaciones.',
    tamano: 'Próxima sesión: contratos al tope o menos, sin excepciones tras perder.',
    revancha_tiempo: 'Próxima sesión: tras perder, pausa obligatoria antes de la siguiente entrada.',
    revancha_tamano: 'Próxima sesión: tras perder, el tamaño baja o se mantiene; nunca sube.',
    etiqueta: 'Próxima sesión: si lo etiquetas fomo/revancha, ciérralo y revisa en frío.',
    gate_disciplina: 'Próxima sesión: si la cabina dice que no, no se entra.',
  });
  const ACCION_PATRON = Object.freeze({
    'fuera-de-plan': 'Próxima sesión: solo setups del playbook; lo demás se anota, no se opera.',
    'revenge': 'Próxima sesión: tras una pérdida, pausa y checklist antes de reentrar.',
    'franja-costosa': 'Próxima sesión: en esa franja, tamaño mínimo o no operar hasta tener más muestra.',
    'checklist': 'Próxima sesión: checklist completo antes de la primera entrada.',
  });
  const MUESTRA_MIN = 3;
  function explica(entrada) {
    const e = entrada || {};
    const operaciones = Number.isInteger(e.operaciones) ? e.operaciones : 0;
    const senales = (Array.isArray(e.senales) ? e.senales : [])
      .filter(x => x && ACCION_SENAL[x.clave] && Number.isInteger(x.n) && x.n >= MUESTRA_MIN
        && Array.isArray(x.ids) && x.ids.length)
      .map(x => ({ clave: x.clave, texto: String(x.texto || x.clave), cat: x.cat || 0,
        n: x.n, pnl: finite(x.pnl) ? Math.round(x.pnl * 100) / 100 : null,
        fechas: (x.fechas || []).slice(0, 12), ids: x.ids.slice(),
        accion: ACCION_SENAL[x.clave] }))
      .sort((a, b) => (a.pnl == null ? 0 : a.pnl) - (b.pnl == null ? 0 : b.pnl) || b.n - a.n);
    const patrones = (Array.isArray(e.patrones) ? e.patrones : [])
      .filter(x => x && ACCION_PATRON[x.id] && Number.isInteger(x.n) && x.n >= MUESTRA_MIN)
      .map(x => ({ id: x.id, titulo: String(x.titulo || x.id), n: x.n,
        pnl: finite(x.pnl) ? Math.round(x.pnl * 100) / 100 : null,
        lectura: String(x.lectura || '').slice(0, 400),
        evidencia: (x.evidencia || []).slice(),
        accion: ACCION_PATRON[x.id] }))
      .sort((a, b) => (a.pnl == null ? 0 : a.pnl) - (b.pnl == null ? 0 : b.pnl));
    const estado = operaciones === 0 ? 'sin-data'
      : (senales.length || patrones.length) ? 'evidencia' : 'sin-patron';
    return { version: VERSION, estado, operaciones, muestraMin: MUESTRA_MIN, senales, patrones,
      razon: estado === 'sin-data' ? 'Sin operaciones cerradas todavía: el coach no inventa patrones.'
        : estado === 'sin-patron' ? `Ninguna señal ni patrón alcanza la muestra mínima de ${MUESTRA_MIN}: con menos sería anécdota, no patrón.` : '' };
  }
  const api = Object.freeze({ VERSION, recommendations, explica, MUESTRA_MIN });
  root.CabinaCoach = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
