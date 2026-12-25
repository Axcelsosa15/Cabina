/* BACKFILL FASE 1: espeja cabina_docs `trades/<id>` → tabla public.trades.
   ─────────────────────────────────────────────────────────────────────────────
   Idempotente por (user_id, source_path): re-correrlo actualiza las mismas
   filas, nunca duplica. DRY-RUN POR DEFECTO: lee, mapea y reporta paridad
   sin escribir nada; sólo escribe con --apply explícito.

   La fuente de verdad sigue siendo cabina_docs. Esto no borra documentos ni
   toca la app: si el espejo sale mal, se borra la tabla y se re-corre.

   PnL y R se derivan con el MISMO motor que usa la app
   (engine/quant/index.js → calcularTradeApp, el que envuelve tradeCalc),
   redondeados a centavo / 4 decimales. `--fees` replica el ajuste
   `autoFees` de la app (incluirComisiones); sin él, comisiones fuera, que
   es el defecto del motor. La paridad se reporta contra ese cálculo: si tu
   app tiene autoFees encendido, corre con --fees o el PnL no cuadrará.

   Credenciales SÓLO por entorno, nunca en el repo ni en argumentos:
     SUPABASE_URL           https://<proyecto>.supabase.co
     SUPABASE_ANON_KEY      clave pública del proyecto
     SUPABASE_ACCESS_TOKEN  JWT de sesión del usuario (la RLS manda: sin
                            service_role, este script sólo ve lo tuyo)
   El user_id sale del `sub` del JWT. Nada de esto se imprime.

   Uso:
     node supabase/backfill-trades.mjs            # dry-run + paridad
     node supabase/backfill-trades.mjs --apply    # escribe el espejo
     node supabase/backfill-trades.mjs --fees     # con comisiones auto
*/
import { calcularTradeApp } from '../engine/quant/index.js';

const num = v => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const red2 = v => (v == null ? null : Math.round(v * 100) / 100);
const red4 = v => (v == null ? null : Math.round(v * 10000) / 10000);

/* Hora civil de America/New_York → instante ISO. Sin librerías: se calcula
   el offset de la zona para esa fecha con Intl y se corrige una vez (basta
   salvo en el hueco de primavera, donde la hora no existe; ahí el resultado
   cae en la hora siguiente, que es lo menos malo y queda documentado). */
export function instanteET(date, time) {
  const [y, mo, d] = String(date || '').split('-').map(Number);
  const [h, mi] = String(time || '00:00').split(':').map(Number);
  if (!y || !mo || !d) return null;
  const comoUTC = Date.UTC(y, mo - 1, d, h || 0, mi || 0);
  const fmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
  });
  const partes = Object.fromEntries(fmt.formatToParts(new Date(comoUTC)).map(p => [p.type, p.value]));
  const enZona = Date.UTC(+partes.year, +partes.month - 1, +partes.day, +partes.hour, +partes.minute, +partes.second);
  return new Date(comoUTC + (comoUTC - enZona)).toISOString();
}

/* Un documento trades/<id> → fila de public.trades, o null si no se espeja
   (inversiones y documentos sin fecha/instrumento/dirección válida quedan
   fuera y se cuentan como omitidos: nunca una fila inventada). */
export function mapeaTrade(path, data, { fees = false } = {}) {
  const t = data || {};
  if (t.type !== 'futuros') return null;
  const direccion = t.direction === 'short' ? 'short' : t.direction === 'long' ? 'long' : null;
  const fecha = instanteET(t.date, t.time);
  const contratos = num(t.qty) == null ? null : Math.abs(num(t.qty));
  if (!direccion || !fecha || !t.instrument || !contratos) return null;
  const calc = calcularTradeApp(t, { incluirComisiones: !!fees });
  return {
    source_path: path,
    fecha,
    instrumento: String(t.instrument),
    direccion,
    contratos,
    entrada: num(t.entry),
    salida: num(t.exit),
    pnl: red2(num(calc && calc.pnlEff)),
    r: red4(num(calc && calc.rReal)),
    setup: t.setupId ? String(t.setupId) : null,
    cuenta_id: t.accountId ? String(t.accountId) : null,
    tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
    notas: t.notes ? String(t.notes) : null,
  };
}

/* Paridad al centavo entre lo mapeado y lo que ya hay en la tabla. */
export function paridad(filas, existentes) {
  const porRuta = new Map((existentes || []).map(f => [f.source_path, f]));
  const suma = xs => red2(xs.reduce((s, f) => s + (num(f.pnl) || 0), 0));
  const faltan = filas.filter(f => !porRuta.has(f.source_path)).map(f => f.source_path);
  const difieren = filas.filter(f => {
    const e = porRuta.get(f.source_path);
    return e && red2(num(e.pnl)) !== f.pnl;
  }).map(f => f.source_path);
  const sobran = (existentes || []).filter(e => !filas.some(f => f.source_path === e.source_path))
    .map(e => e.source_path);
  return {
    documentos: filas.length,
    enTabla: (existentes || []).length,
    pnlDocumentos: suma(filas),
    pnlTabla: suma(existentes || []),
    faltan, difieren, sobran,
    cuadra: faltan.length === 0 && difieren.length === 0 && sobran.length === 0
      && suma(filas) === suma(existentes || []),
  };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const fees = process.argv.includes('--fees');
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!url || !anon || !token) {
    console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY o SUPABASE_ACCESS_TOKEN en el entorno. Nada se leyó ni se escribió.');
    process.exit(2);
  }
  let userId = null;
  try {
    userId = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub || null;
  } catch (e) { /* se reporta abajo sin imprimir el token */ }
  if (!userId) { console.error('El token no trae sub legible. Nada se escribió.'); process.exit(2); }

  const cab = { apikey: anon, Authorization: `Bearer ${token}` };
  const lee = async ruta => {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const r = await fetch(`${url}/rest/v1/${ruta}`, {
        headers: { ...cab, Range: `${desde}-${desde + 999}` },
      });
      if (!r.ok) throw new Error(`GET ${ruta.split('?')[0]} → ${r.status}`);
      const pagina = await r.json();
      filas.push(...pagina);
      if (pagina.length < 1000) return filas;
    }
  };

  const docs = await lee('cabina_docs?select=path,data&coll=eq.trades&order=path');
  const filas = [];
  let omitidos = 0;
  for (const d of docs) {
    const f = mapeaTrade(d.path, d.data, { fees });
    if (f) filas.push({ user_id: userId, ...f }); else omitidos++;
  }
  const existentes = await lee('trades?select=source_path,pnl&order=source_path');
  const antes = paridad(filas, existentes);
  console.log(`documentos trades: ${docs.length} · espejables: ${filas.length} · omitidos (no futuros o incompletos): ${omitidos}`);
  console.log(`paridad antes: tabla=${antes.enTabla} filas, PnL documentos=${antes.pnlDocumentos} tabla=${antes.pnlTabla}, faltan=${antes.faltan.length} difieren=${antes.difieren.length} sobran=${antes.sobran.length} cuadra=${antes.cuadra}`);

  if (!apply) {
    console.log('DRY-RUN: no se escribió nada. Repite con --apply para espejar.');
    return;
  }
  for (let i = 0; i < filas.length; i += 500) {
    const lote = filas.slice(i, i + 500);
    const r = await fetch(`${url}/rest/v1/trades?on_conflict=user_id,source_path`, {
      method: 'POST',
      headers: { ...cab, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify(lote),
    });
    if (!r.ok) throw new Error(`POST trades → ${r.status}: ${(await r.text()).slice(0, 200)}`);
    console.log(`espejadas ${Math.min(i + 500, filas.length)}/${filas.length}`);
  }
  const despues = paridad(filas, await lee('trades?select=source_path,pnl&order=source_path'));
  console.log(`paridad después: tabla=${despues.enTabla} filas, PnL documentos=${despues.pnlDocumentos} tabla=${despues.pnlTabla}, cuadra=${despues.cuadra}`);
  if (!despues.cuadra) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(String(e && e.message || e)); process.exit(1); });
}
