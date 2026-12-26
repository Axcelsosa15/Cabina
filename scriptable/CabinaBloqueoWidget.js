// Cabina — Widget de bloqueo (rectangular, pantalla de bloqueo)
// Scriptable (iOS). Pega este archivo completo como un script nuevo.
// Tap en el widget: abre Cabina. El refresco lo decide iOS (ver README).
//
// En la pantalla de bloqueo iOS puede teñir el widget de un solo color;
// por eso el estado se comunica también con texto, no solo con color.

// ── Configuración: rellena estos tres valores ──────────────────────────────
const SUPABASE_URL = "https://TU-PROYECTO.supabase.co";
const SUPABASE_ANON_KEY = "PEGA_AQUI_TU_SUPABASE_ANON_KEY";
const TOKEN_WIDGET = "PEGA_AQUI_TU_TOKEN_WIDGET";
// ────────────────────────────────────────────────────────────────────────────

const URL_CABINA = "https://axcelsosa15.github.io/Cabina/#cabina";
const SIN_DATO = "—";

const COLOR = {
  fondo: new Color("#14100c"),
  ambar: new Color("#f59e0b"),
  crema: new Color("#f5ead9"),
  suave: new Color("#b8a88f"),
  verde: new Color("#86efac"),
  rojo: new Color("#f87171"),
};

// ── Utilidades ──────────────────────────────────────────────────────────────

function esPlaceholder(valor) {
  return !valor || /TU-PROYECTO|PEGA_AQUI/.test(String(valor));
}

function numero(valor) {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(valor);
  return Number.isFinite(n) ? n : null;
}

function dinero(valor, conSigno) {
  const n = numero(valor);
  if (n === null) return SIN_DATO;
  const abs = Math.abs(n).toLocaleString("en-US", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
  if (n < 0) return "-$" + abs;
  return (conSigno && n > 0 ? "+$" : "$") + abs;
}

// checklist puede venir como { hechos, total }, { completados, total }
// o como arreglo de ítems con hecho/completado/done.
function resumenChecklist(checklist) {
  if (!checklist) return null;
  if (Array.isArray(checklist)) {
    if (checklist.length === 0) return null;
    const hechos = checklist.filter(
      (item) =>
        item === true ||
        (item && (item.hecho || item.completado || item.done || item.ok))
    ).length;
    return { hechos, total: checklist.length };
  }
  if (typeof checklist === "object") {
    const total = numero(checklist.total);
    const hechos = numero(
      checklist.hechos !== undefined ? checklist.hechos : checklist.completados
    );
    if (total === null || total <= 0 || hechos === null) return null;
    return { hechos: Math.max(0, Math.min(hechos, total)), total };
  }
  return null;
}


// ── Frescura: si el snapshot no es de hoy ET, no se pinta como de hoy. ──
function hoyET() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
function esDeHoy(snap) {
  return !!snap && typeof snap.fecha === "string" && snap.fecha === hoyET();
}

function widgetSinHoy(snap) {
  const widget = baseWidget();
  const titulo = widget.addText("CABINA · SIN DATOS DE HOY");
  titulo.font = Font.boldSystemFont(11);
  titulo.textColor = COLOR.ambar;
  titulo.lineLimit = 1;
  const t = widget.addText(
    "Último snapshot: " + (snap && snap.fecha ? snap.fecha : "—") +
    ". Abre Cabina para actualizar.");
  t.font = Font.systemFont(12);
  t.textColor = COLOR.crema;
  t.lineLimit = 2;
  return widget;
}

// ── Datos: RPC cabina_snapshot_con_token ────────────────────────────────────

async function cargarSnapshot() {
  if (esPlaceholder(SUPABASE_URL) || esPlaceholder(SUPABASE_ANON_KEY)) {
    throw new Error("Falta configurar Supabase en el script.");
  }
  if (esPlaceholder(TOKEN_WIDGET)) {
    throw new Error("Falta configurar TOKEN_WIDGET en el script.");
  }
  const req = new Request(
    SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/rpc/cabina_snapshot_con_token"
  );
  req.method = "POST";
  req.timeoutInterval = 15;
  req.headers = {
    "Content-Type": "application/json",
    apikey: SUPABASE_ANON_KEY,
    Authorization: "Bearer " + SUPABASE_ANON_KEY,
  };
  req.body = JSON.stringify({ p_token: TOKEN_WIDGET });

  let respuesta;
  try {
    respuesta = await req.loadJSON();
  } catch (e) {
    throw new Error("Sin conexión con Cabina.");
  }
  const estado = req.response ? req.response.statusCode : 0;
  if (estado === 401 || estado === 403) {
    throw new Error("Token no válido. Genera uno nuevo en Cabina.");
  }
  if (estado < 200 || estado >= 300) {
    throw new Error("Cabina respondió con un error (" + estado + ").");
  }
  let snap = respuesta;
  if (Array.isArray(snap)) snap = snap[0];
  if (snap && typeof snap === "object" && snap.snapshot) snap = snap.snapshot;
  if (!snap || typeof snap !== "object") {
    throw new Error("Cabina no devolvió datos.");
  }
  return snap;
}

// ── Construcción del widget ─────────────────────────────────────────────────

function baseWidget() {
  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  // Fondo translúcido propio de los widgets de pantalla de bloqueo.
  if (typeof widget.addAccessoryWidgetBackground === "function") {
    widget.addAccessoryWidgetBackground();
  }
  widget.setPadding(6, 10, 6, 10);
  // Sugerencia para iOS; el sistema decide el refresco real.
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);
  return widget;
}

function widgetError(mensaje) {
  const widget = baseWidget();
  const titulo = widget.addText("CABINA");
  titulo.font = Font.boldSystemFont(11);
  titulo.textColor = COLOR.ambar;
  const t = widget.addText(mensaje);
  t.font = Font.systemFont(12);
  t.textColor = COLOR.crema;
  t.lineLimit = 2;
  return widget;
}

async function crearWidget() {
  let snap;
  try {
    snap = await cargarSnapshot();
    if (!esDeHoy(snap)) return widgetSinHoy(snap);
  } catch (e) {
    return widgetError(e.message || "No se pudo cargar Cabina.");
  }

  const restante = numero(snap.riesgoRestante);
  const sugerido = numero(snap.riesgoSugerido);
  const pnlHoy = numero(snap.pnlHoy);
  const racha = numero(snap.rachaPerdidas);
  const checklist = resumenChecklist(snap.checklist);
  const bloqueado = restante !== null && restante <= 0;
  const checklistIncompleto =
    checklist !== null && checklist.hechos < checklist.total;

  // Estado en una palabra: lo primero que se lee al mirar el teléfono.
  let estado;
  let colorEstado;
  if (bloqueado) {
    estado = "BLOQUEADO";
    colorEstado = COLOR.rojo;
  } else if (checklistIncompleto) {
    estado = "CHECKLIST " + checklist.hechos + "/" + checklist.total;
    colorEstado = COLOR.ambar;
  } else if (racha !== null && racha >= 2) {
    estado = "CUIDADO · racha " + racha;
    colorEstado = COLOR.ambar;
  } else if (restante === null) {
    estado = "SIN DATO";
    colorEstado = COLOR.suave;
  } else {
    estado = "PUEDES OPERAR";
    colorEstado = COLOR.verde;
  }

  const widget = baseWidget();

  const filaTitulo = widget.addStack();
  filaTitulo.layoutHorizontally();
  filaTitulo.centerAlignContent();
  const marca = filaTitulo.addText("● CABINA");
  marca.font = Font.boldSystemFont(11);
  marca.textColor = COLOR.ambar;
  filaTitulo.addSpacer(6);
  const t = filaTitulo.addText(estado);
  t.font = Font.boldSystemFont(12);
  t.textColor = colorEstado;
  t.lineLimit = 1;
  t.minimumScaleFactor = 0.7;

  const detalle = bloqueado
    ? "Límite diario alcanzado · P&L " + dinero(pnlHoy, true)
    : "Riesgo " +
      dinero(restante) +
      " · siguiente " +
      dinero(sugerido) +
      " · P&L " +
      dinero(pnlHoy, true);
  const linea = widget.addText(detalle);
  linea.font = Font.systemFont(12);
  linea.textColor = COLOR.crema;
  linea.lineLimit = 1;
  linea.minimumScaleFactor = 0.7;

  return widget;
}

const widget = await crearWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else if (typeof widget.presentAccessoryRectangular === "function") {
  await widget.presentAccessoryRectangular();
} else {
  await widget.presentSmall();
}
Script.complete();
