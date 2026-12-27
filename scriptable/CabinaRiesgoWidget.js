// Cabina — Widget de riesgo (tamaño mediano)
// Scriptable (iOS). Pega este archivo completo como un script nuevo.
// Tap en el widget: abre Cabina. El refresco lo decide iOS (ver README).

// ── Configuración: rellena estos tres valores ──────────────────────────────
const SUPABASE_URL = "https://TU-PROYECTO.supabase.co";
const SUPABASE_ANON_KEY = "PEGA_AQUI_TU_SUPABASE_ANON_KEY";
const TOKEN_WIDGET = "PEGA_AQUI_TU_TOKEN_WIDGET";
// ────────────────────────────────────────────────────────────────────────────

const URL_CABINA = "https://axcelsosa15.github.io/Cabina/#cabina";
const SIN_DATO = "—";

const COLOR = {
  fondo: new Color("#14100c"),
  superficie: new Color("#211a12"),
  ambar: new Color("#f59e0b"),
  crema: new Color("#f5ead9"),
  suave: new Color("#b8a88f"),
  tenue: new Color("#97876c"),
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

function texto(valor) {
  if (valor === null || valor === undefined || String(valor).trim() === "") {
    return SIN_DATO;
  }
  return String(valor).trim();
}

function fechaCorta(valor) {
  if (!valor) return SIN_DATO;
  const d = new Date(valor);
  if (isNaN(d.getTime())) return texto(valor);
  return d.toLocaleDateString("es", { day: "numeric", month: "short" });
}


// ── Frescura ─────────────────────────────────────────────────────────────
// El snapshot es de UN día civil ET. Si su fecha no es hoy, este widget
// NO pinta sus cifras como si fueran de hoy (lo exige la guía): enseña
// de qué día es y la acción para actualizar. La edad sale de
// `publicadoEn`, la hora a la que la app publicó el snapshot.
function hoyET() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
}
function esDeHoy(snap) {
  return !!snap && typeof snap.fecha === "string" && snap.fecha === hoyET();
}
function edadTexto(snap) {
  if (!snap || !snap.publicadoEn) return null;
  const ms = Date.now() - new Date(snap.publicadoEn).getTime();
  if (isNaN(ms)) return null;
  const min = Math.max(0, Math.round(ms / 60000));
  if (min < 1) return "Actualizado ahora";
  if (min < 60) return "Actualizado hace " + min + " min";
  const horas = Math.floor(min / 60);
  const resto = min % 60;
  return resto === 0
    ? "Actualizado hace " + horas + " h"
    : "Actualizado hace " + horas + " h " + resto + " min";
}

function widgetSinHoy(snap, titulo) {
  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  widget.setPadding(16, 16, 16, 16);
  encabezado(widget, titulo, snap && snap.fecha);
  widget.addSpacer(10);
  const t = widget.addText("Sin datos de hoy");
  t.font = Font.boldSystemFont(17);
  t.textColor = COLOR.ambar;
  widget.addSpacer(6);
  const p = widget.addText(
    "El último snapshot es del " + fechaCorta(snap && snap.fecha) +
    ". Abre Cabina con tu sesión para publicar el de hoy; mientras tanto, " +
    "este widget no muestra cifras de otro día como si fueran de hoy.");
  p.font = Font.systemFont(12);
  p.textColor = COLOR.suave;
  p.lineLimit = 5;
  return widget;
}

// ── Datos: RPC cabina_snapshot_con_token ────────────────────────────────────

async function cargarSnapshot() {
  if (esPlaceholder(SUPABASE_URL) || esPlaceholder(SUPABASE_ANON_KEY)) {
    throw new Error("Falta configurar SUPABASE_URL / SUPABASE_ANON_KEY en el script.");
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
    throw new Error("Sin conexión con Cabina. Revisa tu internet.");
  }
  const estado = req.response ? req.response.statusCode : 0;
  if (estado === 401 || estado === 403) {
    throw new Error("Token no válido o vencido. Genera uno nuevo en Cabina.");
  }
  if (estado < 200 || estado >= 300) {
    throw new Error("Cabina respondió con un error (" + estado + "). Intenta luego.");
  }
  // La RPC puede devolver el snapshot directo, en un arreglo o envuelto.
  let snap = respuesta;
  if (Array.isArray(snap)) snap = snap[0];
  if (snap && typeof snap === "object" && snap.snapshot) snap = snap.snapshot;
  if (!snap || typeof snap !== "object") {
    throw new Error("Cabina no devolvió datos. Intenta luego.");
  }
  return snap;
}

// ── Construcción del widget ─────────────────────────────────────────────────

function encabezado(widget, titulo, fecha) {
  const fila = widget.addStack();
  fila.layoutHorizontally();
  fila.centerAlignContent();
  const marca = fila.addText("● CABINA");
  marca.font = Font.boldSystemFont(11);
  marca.textColor = COLOR.ambar;
  fila.addSpacer(8);
  const t = fila.addText(titulo);
  t.font = Font.semiboldSystemFont(11);
  t.textColor = COLOR.suave;
  fila.addSpacer();
  const f = fila.addText(fechaCorta(fecha));
  f.font = Font.systemFont(11);
  f.textColor = COLOR.tenue;
}

function etiqueta(stack, textoEtiqueta) {
  const t = stack.addText(textoEtiqueta.toUpperCase());
  t.font = Font.semiboldSystemFont(10);
  t.textColor = COLOR.tenue;
  return t;
}

function barraRiesgo(widget, restante, limite) {
  // Proporción de riesgo aún disponible; sin límite no hay barra que pintar.
  if (restante === null || limite === null || limite <= 0) return;
  const anchoTotal = 292;
  const pista = widget.addStack();
  pista.layoutHorizontally();
  pista.size = new Size(anchoTotal, 7);
  pista.cornerRadius = 4;
  pista.backgroundColor = COLOR.superficie;
  const fraccion = Math.max(0, Math.min(1, restante / limite));
  const relleno = pista.addStack();
  relleno.size = new Size(Math.max(7, Math.round(anchoTotal * fraccion)), 7);
  relleno.cornerRadius = 4;
  relleno.backgroundColor =
    fraccion <= 0 ? COLOR.rojo : fraccion < 0.3 ? COLOR.ambar : COLOR.verde;
  pista.addSpacer();
}

function widgetError(mensaje) {
  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  widget.setPadding(16, 16, 16, 16);
  encabezado(widget, "Riesgo de hoy", null);
  widget.addSpacer(10);
  const t = widget.addText(mensaje);
  t.font = Font.systemFont(14);
  t.textColor = COLOR.crema;
  t.lineLimit = 4;
  widget.addSpacer();
  const pie = widget.addText("Toca para abrir Cabina");
  pie.font = Font.systemFont(11);
  pie.textColor = COLOR.tenue;
  return widget;
}

async function crearWidget() {
  let snap;
  try {
    snap = await cargarSnapshot();
    if (!esDeHoy(snap)) return widgetSinHoy(snap, "Riesgo de hoy");
  } catch (e) {
    return widgetError(e.message || "No se pudo cargar Cabina.");
  }

  const pnlHoy = numero(snap.pnlHoy);
  const limite = numero(snap.limiteDiario);
  const restante = numero(snap.riesgoRestante);
  const sugerido = numero(snap.riesgoSugerido);
  const bloqueado = restante !== null && restante <= 0;

  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  widget.setPadding(14, 16, 14, 16);
  // Sugerencia para iOS; el sistema decide el refresco real.
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  encabezado(widget, "Riesgo de hoy", snap.fecha);
  const edadSnap = edadTexto(snap);
  if (edadSnap) {
    const edadEl = widget.addText(edadSnap);
    edadEl.font = Font.systemFont(11);
    edadEl.textColor = COLOR.tenue;
  }
  widget.addSpacer(8);

  const fila = widget.addStack();
  fila.layoutHorizontally();
  fila.bottomAlignContent();

  const colRestante = fila.addStack();
  colRestante.layoutVertically();
  etiqueta(colRestante, bloqueado ? "Riesgo agotado" : "Riesgo restante");
  const grande = colRestante.addText(bloqueado ? "$0" : dinero(restante));
  grande.font = Font.boldSystemFont(34);
  grande.textColor = bloqueado ? COLOR.rojo : COLOR.crema;
  grande.minimumScaleFactor = 0.6;
  grande.lineLimit = 1;

  fila.addSpacer();

  const colPnl = fila.addStack();
  colPnl.layoutVertically();
  const pnlEtiqueta = colPnl.addText("P&L HOY");
  pnlEtiqueta.font = Font.semiboldSystemFont(10);
  pnlEtiqueta.textColor = COLOR.tenue;
  pnlEtiqueta.rightAlignText();
  const pnl = colPnl.addText(dinero(pnlHoy, true));
  pnl.font = Font.boldSystemFont(20);
  pnl.textColor = pnlHoy === null ? COLOR.suave : pnlHoy < 0 ? COLOR.rojo : COLOR.verde;
  pnl.rightAlignText();
  const lim = colPnl.addText("límite " + dinero(limite));
  lim.font = Font.systemFont(11);
  lim.textColor = COLOR.suave;
  lim.rightAlignText();

  widget.addSpacer(8);
  barraRiesgo(widget, restante, limite);
  widget.addSpacer(8);

  if (bloqueado) {
    const aviso = widget.addText("Límite diario alcanzado. Hoy no se opera más.");
    aviso.font = Font.semiboldSystemFont(13);
    aviso.textColor = COLOR.rojo;
    aviso.lineLimit = 2;
  } else {
    const filaSugerido = widget.addStack();
    filaSugerido.layoutHorizontally();
    filaSugerido.centerAlignContent();
    const s = filaSugerido.addText("Siguiente trade: " + dinero(sugerido));
    s.font = Font.semiboldSystemFont(13);
    s.textColor = COLOR.ambar;
    s.lineLimit = 1;
    if (snap.porque) {
      filaSugerido.addSpacer(8);
      const porque = filaSugerido.addText(
        Array.isArray(snap.porque) ? snap.porque.join(" ") : texto(snap.porque));
      porque.font = Font.systemFont(11);
      porque.textColor = COLOR.suave;
      porque.lineLimit = 2;
    }
  }

  return widget;
}

const widget = await crearWidget();
if (config.runsInWidget) {
  Script.setWidget(widget);
} else {
  await widget.presentMedium();
}
Script.complete();
