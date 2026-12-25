/* COMPARADOR DE PARIDAD FASE 3: analítica desde documentos vs desde filas.
   ─────────────────────────────────────────────────────────────────────────────
   La puerta de la Fase 3 es que leer desde tablas dé EXACTAMENTE lo mismo
   que leer desde documentos. Este comparador calcula la misma analítica
   por los dos caminos y exige igualdad al centavo:

     documentos  trades/<id> + days/<fecha> tal como viven en cabina_docs
                 (PnL/R derivados con el motor de la app, vía mapeaTrade
                 del backfill de Fase 1 — el mismo que llena el espejo)
     filas       filas de public.trades / public.days ya espejadas, con la
                 misma lógica de agregación que las vistas SQL de
                 20261225140000_vistas_analitica.sql

   Si difieren en un centavo, `cuadra` es false y `difieren` dice dónde.
   Sin red y sin credenciales: es una función pura sobre fixture/data ya
   leída. La paridad contra las VISTAS de verdad la demuestra
   supabase/pruebas/vistas.sql en Postgres; esto demuestra que el camino
   documento→analítica y el camino fila→analítica coinciden. */
import { mapeaTrade } from './backfill-trades.mjs';
import { mapeaDia } from './backfill-fase2.mjs';

const num = v => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const red2 = v => (v == null ? null : Math.round(v * 100) / 100);
const red4 = v => (v == null ? null : Math.round(v * 10000) / 10000);

/* Fecha civil ET e hora ET de un instante ISO, como el
   `at time zone 'America/New_York'` de las vistas. */
function civilET(iso) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit',
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(iso)).map(x => [x.type, x.value]));
  return { dia: `${p.year}-${p.month}-${p.day}`, hora: Number(p.hour) % 24 };
}

/* Agregación idéntica a las vistas, sobre filas ya espejadas
   ({fecha ISO, pnl, r, setup, cuenta_id}) y días ({fecha, regla_rota}).
   Sólo cerradas (pnl no nulo), como el WHERE de las vistas. */
export function analiticaDesdeFilas(trades, days = []) {
  const cerradas = (trades || []).filter(t => num(t.pnl) != null)
    .map(t => ({ ...t, pnl: num(t.pnl), r: num(t.r), ...civilET(t.fecha) }));

  const porDia = new Map();
  for (const t of cerradas) {
    const d = porDia.get(t.dia) || { dia: t.dia, operaciones: 0, pnl_dia: 0 };
    d.operaciones++; d.pnl_dia = red2(d.pnl_dia + t.pnl);
    porDia.set(t.dia, d);
  }
  let acumulado = 0;
  const equity_diaria = [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia))
    .map(d => ({ ...d, pnl_acumulado: (acumulado = red2(acumulado + d.pnl_dia)) }));

  const expectancy = (clave) => {
    const grupos = new Map();
    for (const t of cerradas) {
      const k = clave(t);
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k).push(t);
    }
    return [...grupos.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)))
      .map(([k, ts]) => {
        const sumaPos = ts.filter(t => t.pnl > 0).reduce((s, t) => s + t.pnl, 0);
        const sumaNeg = ts.filter(t => t.pnl < 0).reduce((s, t) => s + t.pnl, 0);
        const rs = ts.filter(t => t.r != null);
        return {
          clave: k,
          operaciones: ts.length,
          ganadoras: ts.filter(t => t.pnl > 0).length,
          winrate: red4(ts.filter(t => t.pnl > 0).length / ts.length),
          pnl_total: red2(ts.reduce((s, t) => s + t.pnl, 0)),
          expectancy_pnl: red2(ts.reduce((s, t) => s + t.pnl, 0) / ts.length),
          expectancy_r: rs.length ? red4(rs.reduce((s, t) => s + t.r, 0) / rs.length) : null,
          profit_factor: sumaNeg < 0 ? red4(sumaPos / Math.abs(sumaNeg)) : null,
        };
      });
  };

  const meses = new Map();
  for (const t of cerradas) {
    const mes = t.dia.slice(0, 7) + '-01';
    if (!meses.has(mes)) meses.set(mes, []);
    meses.get(mes).push(t);
  }
  const resumen_mensual = [...meses.entries()].sort(([a], [b]) => a.localeCompare(b))
    .map(([mes, ts]) => {
      const diasMes = equity_diaria.filter(d => d.dia.startsWith(mes.slice(0, 7)));
      const racha = signo => {
        let mejor = 0, actual = 0, anterior = null;
        for (const d of diasMes) {
          const s = d.pnl_dia > 0 ? 'verde' : d.pnl_dia < 0 ? 'roja' : 'plano';
          const consecutiva = anterior != null &&
            (Date.parse(d.dia) - Date.parse(anterior)) === 86400000;
          actual = s === signo ? (consecutiva ? actual + 1 : 1) : 0;
          if (actual > mejor) mejor = actual;
          anterior = d.dia;
        }
        return mejor;
      };
      const diarioMes = (days || []).filter(d => String(d.fecha || '').startsWith(mes.slice(0, 7)));
      const rs = ts.filter(t => t.r != null);
      return {
        mes,
        operaciones: ts.length,
        dias_operados: new Set(ts.map(t => t.dia)).size,
        winrate: red4(ts.filter(t => t.pnl > 0).length / ts.length),
        pnl_total: red2(ts.reduce((s, t) => s + t.pnl, 0)),
        expectancy_pnl: red2(ts.reduce((s, t) => s + t.pnl, 0) / ts.length),
        expectancy_r: rs.length ? red4(rs.reduce((s, t) => s + t.r, 0) / rs.length) : null,
        racha_verde_max: racha('verde'),
        racha_roja_max: racha('roja'),
        dias_registrados: diarioMes.length,
        reglas_rotas: diarioMes.filter(d => d.regla_rota).length,
      };
    });

  return {
    equity_diaria,
    expectancy_setup: expectancy(t => t.setup || '(sin setup)'),
    expectancy_hora: expectancy(t => t.hora),
    resumen_mensual,
  };
}

/* El mismo cálculo desde documentos: mapea con el backfill de Fase 1/2
   (mismo motor, misma conversión ET) y agrega. Documentos que no se
   espejan (inversiones, inválidos) quedan fuera en ambos caminos. */
export function analiticaDesdeDocs(tradesDocs, daysDocs = [], { fees = false } = {}) {
  const filas = Object.entries(tradesDocs || {})
    .map(([path, data]) => mapeaTrade(path, data, { fees }))
    .filter(Boolean);
  const dias = Object.entries(daysDocs || {})
    .map(([path, data]) => mapeaDia(path, data))
    .filter(Boolean);
  return analiticaDesdeFilas(filas, dias);
}

/* Igualdad profunda al centavo: los números ya vienen redondeados como
   en las vistas (2 decimales PnL, 4 winrate/R/PF), así que comparar el
   JSON es comparar al centavo. `difieren` nombra las secciones rotas. */
export function comparaParidad(desdeDocs, desdeFilas) {
  const difieren = Object.keys(desdeDocs)
    .filter(k => JSON.stringify(desdeDocs[k]) !== JSON.stringify(desdeFilas[k]));
  return { cuadra: difieren.length === 0, difieren };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  console.log('Comparador de paridad Fase 3: función pura, sin red.');
  console.log('Uso: importar { analiticaDesdeDocs, analiticaDesdeFilas, comparaParidad }');
  console.log('La paridad contra las vistas SQL la corre supabase/pruebas/vistas.sql (test/db.mjs).');
}
