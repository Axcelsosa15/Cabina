/* BACKFILL FASE 2: espeja cuentas, días, diario/lecciones e ideas.
   ─────────────────────────────────────────────────────────────────────────────
   Mapeo real (grep app.js/labs.js, 25 dic 2026):
     settings/main .accounts[] → public.accounts  (source_path settings/main#accounts/<id>)
     days/<fecha>              → public.days
     journal/<id>              → public.lessons   (la lección es campo `lesson`)
     ideas/<id>                → public.ideas
   risk/ y scenarios/ son escenarios de calculadora, no cuentas: fuera.

   Idempotente por (user_id, source_path). DRY-RUN POR DEFECTO: lee, mapea y
   reporta paridad por tabla sin escribir; sólo escribe con --apply.
   La fuente de verdad sigue siendo cabina_docs; esto no borra documentos.

   Credenciales SÓLO por entorno, nunca en el repo ni en argumentos:
     SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_ACCESS_TOKEN (JWT del usuario;
     la RLS manda, sin service_role). El user_id sale del sub del JWT.

   Uso:
     node supabase/backfill-fase2.mjs           # dry-run + paridad
     node supabase/backfill-fase2.mjs --apply   # escribe el espejo
*/
const num = v => {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const red2 = v => (v == null ? null : Math.round(v * 100) / 100);
const txt = v => String(v == null ? '' : v);
const fechaOk = v => (/^\d{4}-\d{2}-\d{2}$/.test(txt(v)) ? txt(v) : null);

const ESTADOS = ['evaluacion', 'fondeada', 'payout_pendiente', 'payout_aprobado', 'quemada', 'pausada', 'archivada'];
/* Réplica de migraEstado() de app.js: estado viejo/desconocido no inventa
   «fondeada»; ante la duda, evaluación. */
export function migraEstado(v, kind) {
  const x = txt(v).toLowerCase();
  if (ESTADOS.includes(x)) return x;
  if (x === 'pasada') return 'fondeada';
  if (x === 'activa') return /fonde|funded|live|real/.test(txt(kind).toLowerCase()) ? 'fondeada' : 'evaluacion';
  return 'evaluacion';
}

export function mapeaCuenta(a) {
  if (!a || !a.id) return null;
  return {
    source_path: `settings/main#accounts/${a.id}`,
    cuenta_id: String(a.id),
    firm: txt(a.firm), name: txt(a.name), kind: txt(a.kind),
    status: migraEstado(a.status, a.kind),
    size: red2(Math.max(0, num(a.size) || 0)),
    dd: red2(Math.max(0, num(a.dd) || 0)),
    target: red2(Math.max(0, num(a.target) || 0)),
    total: red2(num(a.total) || 0),
    best: red2(num(a.best) || 0),
    limite: num(a.limit) || 50,
    dd_kind: ['trailing_lock', 'trailing', 'estatico'].includes(a.ddKind) ? a.ddKind : 'trailing_lock',
    trail_base: a.trailBase === 'cierre' ? 'cierre' : 'intradia',
    rules: a.rules && typeof a.rules === 'object' ? a.rules : {},
    rulesets: Array.isArray(a.rulesets) ? a.rulesets : [],
    ruleset_id: txt(a.rulesetId).trim(),
    ledger: Array.isArray(a.ledger) ? a.ledger : [],
    burned_on: fechaOk(txt(a.burnedOn).slice(0, 10)),
    lesson: a.lesson == null ? null : txt(a.lesson),
  };
}

export function mapeaDia(path, d) {
  const fecha = fechaOk(d && d.date) || fechaOk(String(path).split('/')[1]);
  if (!fecha) return null;
  const obj = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  return {
    source_path: `days/${fecha}`,
    fecha,
    resultado: red2(num(d.result)),
    operaciones: num(d.trades) == null ? null : Math.max(0, Math.round(num(d.trades))),
    regla_rota: !!d.broke,
    cerrada: !!d.closed,
    resultado_manual: d.resultManual === undefined ? d.result != null : !!d.resultManual,
    nota: txt(d.note),
    checks: obj(d.checks), checks_by: obj(d.checksBy), levels: obj(d.levels),
    pre: d.pre && typeof d.pre === 'object' ? d.pre : null,
    pres: obj(d.pres),
  };
}

export function mapeaLeccion(path, j) {
  if (!j || typeof j !== 'object') return null;
  return {
    source_path: path,
    fecha: fechaOk(j.date),
    mood: txt(j.mood) || 'Neutral',
    title: txt(j.title), body: txt(j.body), lesson: txt(j.lesson),
    trade_ids: Array.isArray(j.tradeIds) ? j.tradeIds.map(String) : [],
    study_id: txt(j.studyId),
  };
}

const IDEA_STATUS = ['idea', 'investigando', 'probando', 'activa', 'descartada'];
const RISKS = ['bajo', 'medio', 'alto', 'extremo'];
export function mapeaIdea(path, i) {
  if (!i || typeof i !== 'object' || !i.name) return null;
  return {
    source_path: path,
    name: txt(i.name),
    status: IDEA_STATUS.includes(i.status) ? i.status : 'idea',
    category: txt(i.category), market: txt(i.market),
    risk: RISKS.includes(i.risk) ? i.risk : 'medio',
    capital: red2(num(i.capital)),
    tiempo_semana: num(i.time) == null ? null : Math.round(num(i.time) * 100) / 100,
    return_exp: txt(i.returnExp), how: txt(i.how), why: txt(i.why),
    requirements: txt(i.requirements), kill_criteria: txt(i.killCriteria),
    source: txt(i.source), next_step: txt(i.next), notes: txt(i.notes),
  };
}

/* Paridad por tabla: conteo y rutas; `suma` opcional al centavo (resultado
   de días, size de cuentas) cuando la tabla tiene cifra de control. */
export function paridad(filas, existentes, campoSuma = null) {
  const porRuta = new Map((existentes || []).map(f => [f.source_path, f]));
  const rutas = new Set(filas.map(f => f.source_path));
  const faltan = filas.filter(f => !porRuta.has(f.source_path)).map(f => f.source_path);
  const sobran = (existentes || []).filter(e => !rutas.has(e.source_path)).map(e => e.source_path);
  const suma = xs => red2(xs.reduce((s, f) => s + (num(f[campoSuma]) || 0), 0));
  const sumaDocs = campoSuma ? suma(filas) : null;
  const sumaTabla = campoSuma ? suma(existentes || []) : null;
  return {
    documentos: filas.length, enTabla: (existentes || []).length,
    faltan, sobran, sumaDocs, sumaTabla,
    cuadra: faltan.length === 0 && sobran.length === 0 && sumaDocs === sumaTabla,
  };
}

async function main() {
  const apply = process.argv.includes('--apply');
  const url = process.env.SUPABASE_URL;
  const anon = process.env.SUPABASE_ANON_KEY;
  const token = process.env.SUPABASE_ACCESS_TOKEN;
  if (!url || !anon || !token) {
    console.error('Faltan SUPABASE_URL, SUPABASE_ANON_KEY o SUPABASE_ACCESS_TOKEN en el entorno. Nada se leyó ni se escribió.');
    process.exit(2);
  }
  let userId = null;
  try { userId = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).sub || null; } catch (e) {}
  if (!userId) { console.error('El token no trae sub legible. Nada se escribió.'); process.exit(2); }

  const cab = { apikey: anon, Authorization: `Bearer ${token}` };
  const lee = async ruta => {
    const filas = [];
    for (let desde = 0; ; desde += 1000) {
      const r = await fetch(`${url}/rest/v1/${ruta}`, { headers: { ...cab, Range: `${desde}-${desde + 999}` } });
      if (!r.ok) throw new Error(`GET ${ruta.split('?')[0]} → ${r.status}`);
      const pagina = await r.json();
      filas.push(...pagina);
      if (pagina.length < 1000) return filas;
    }
  };

  const settings = await lee('cabina_docs?select=data&path=eq.settings/main');
  const cuentasDoc = settings.length && Array.isArray(settings[0].data.accounts) ? settings[0].data.accounts : [];
  const [diasDoc, journalDoc, ideasDoc] = await Promise.all([
    lee('cabina_docs?select=path,data&coll=eq.days&order=path'),
    lee('cabina_docs?select=path,data&coll=eq.journal&order=path'),
    lee('cabina_docs?select=path,data&coll=eq.ideas&order=path'),
  ]);

  const tablas = [
    { tabla: 'accounts', suma: 'size', filas: cuentasDoc.map(mapeaCuenta).filter(Boolean), docs: cuentasDoc.length },
    { tabla: 'days', suma: 'resultado', filas: diasDoc.map(d => mapeaDia(d.path, d.data)).filter(Boolean), docs: diasDoc.length },
    { tabla: 'lessons', suma: null, filas: journalDoc.map(d => mapeaLeccion(d.path, d.data)).filter(Boolean), docs: journalDoc.length },
    { tabla: 'ideas', suma: null, filas: ideasDoc.map(d => mapeaIdea(d.path, d.data)).filter(Boolean), docs: ideasDoc.length },
  ];

  let todoCuadra = true;
  for (const t of tablas) {
    t.filas = t.filas.map(f => ({ user_id: userId, ...f }));
    const sel = t.suma ? `source_path,${t.suma}` : 'source_path';
    const antes = paridad(t.filas, await lee(`${t.tabla}?select=${sel}&order=source_path`), t.suma);
    console.log(`${t.tabla}: documentos=${t.docs} espejables=${t.filas.length} omitidos=${t.docs - t.filas.length} tabla=${antes.enTabla} faltan=${antes.faltan.length} sobran=${antes.sobran.length}${t.suma ? ` suma docs=${antes.sumaDocs} tabla=${antes.sumaTabla}` : ''} cuadra=${antes.cuadra}`);
    if (!apply) { if (!antes.cuadra) todoCuadra = false; continue; }
    for (let i = 0; i < t.filas.length; i += 500) {
      const r = await fetch(`${url}/rest/v1/${t.tabla}?on_conflict=user_id,source_path`, {
        method: 'POST',
        headers: { ...cab, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify(t.filas.slice(i, i + 500)),
      });
      if (!r.ok) throw new Error(`POST ${t.tabla} → ${r.status}: ${(await r.text()).slice(0, 200)}`);
    }
    const despues = paridad(t.filas, await lee(`${t.tabla}?select=${sel}&order=source_path`), t.suma);
    console.log(`${t.tabla}: paridad después tabla=${despues.enTabla} cuadra=${despues.cuadra}`);
    if (!despues.cuadra) todoCuadra = false;
  }
  if (!apply) console.log('DRY-RUN: no se escribió nada. Repite con --apply para espejar.');
  else if (!todoCuadra) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(e => { console.error(String(e && e.message || e)); process.exit(1); });
}
