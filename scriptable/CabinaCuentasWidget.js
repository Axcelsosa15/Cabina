// Cabina — Widget de cuentas priorizadas (tamaño mediano)
// Scriptable (iOS). Pega este archivo completo como un script nuevo.
// Tap en el widget: abre Cabina. El refresco lo decide iOS (ver README).

// ── Configuración: rellena estos tres valores ──────────────────────────────
const SUPABASE_URL = "https://TU-PROYECTO.supabase.co";
const SUPABASE_ANON_KEY = "PEGA_AQUI_TU_SUPABASE_ANON_KEY";
const TOKEN_WIDGET = "PEGA_AQUI_TU_TOKEN_WIDGET";
// ────────────────────────────────────────────────────────────────────────────

const URL_CABINA = "https://axcelsosa15.github.io/Cabina/#cabina";
const SIN_DATO = "—";
const MAX_CUENTAS = 4;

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

// Normaliza una cuenta venga como texto o como objeto con campos variados.
function resumenCuenta(cuenta) {
  if (cuenta === null || cuenta === undefined) return null;
  if (typeof cuenta === "string") {
    return cuenta.trim()
      ? { nombre: cuenta.trim(), detalle: null, metrica: null, colorMetrica: null }
      : null;
  }
  if (typeof cuenta !== "object") return null;

  const nombre =
    cuenta.nombre || cuenta.name || cuenta.alias || cuenta.id || SIN_DATO;

  // Detalle: estado y/o motivo de la prioridad, lo que traiga el snapshot.
  const partes = [];
  const estado = cuenta.estado || cuenta.status;
  if (estado) partes.push(String(estado));
  const motivo = cuenta.motivo || cuenta.porque || cuenta.nota;
  if (motivo) partes.push(String(motivo));
  const score = numero(cuenta.score !== undefined ? cuenta.score : cuenta.prioridad);
  if (score !== null && !estado && !motivo) partes.push("prioridad " + score);

  // Métrica a la derecha: riesgo restante si viene; si no, P&L de la cuenta.
  let metrica = null;
  let colorMetrica = COLOR.suave;
  const riesgo = numero(
    cuenta.riesgoRestante !== undefined ? cuenta.riesgoRestante : cuenta.riesgo
  );
  const pnl = numero(cuenta.pnlHoy !== undefined ? cuenta.pnlHoy : cuenta.pnl);
  if (riesgo !== null) {
    metrica = dinero(riesgo);
    colorMetrica = riesgo <= 0 ? COLOR.rojo : COLOR.crema;
  } else if (pnl !== null) {
    metrica = dinero(pnl, true);
    colorMetrica = pnl < 0 ? COLOR.rojo : COLOR.verde;
  }

  return {
    nombre: String(nombre),
    detalle: partes.length ? partes.join(" · ") : null,
    metrica,
    colorMetrica,
  };
}

function colorEstado(detalle) {
  if (!detalle) return COLOR.suave;
  const d = detalle.toLowerCase();
  if (/bloque|agotad|quemad|pausad|fuera/.test(d)) return COLOR.rojo;
  if (/riesgo|cuidado|cerca|revis/.test(d)) return COLOR.ambar;
  if (/activ|lista|operar|ok|sana/.test(d)) return COLOR.verde;
  return COLOR.suave;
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

function widgetError(mensaje) {
  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  widget.setPadding(16, 16, 16, 16);
  encabezado(widget, "Cuentas", null);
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
    if (!esDeHoy(snap)) return widgetSinHoy(snap, "Cuentas priorizadas");
  } catch (e) {
    return widgetError(e.message || "No se pudo cargar Cabina.");
  }

  const cuentas = (Array.isArray(snap.cuentasPriorizadas)
    ? snap.cuentasPriorizadas
    : []
  )
    .map(resumenCuenta)
    .filter(Boolean);

  const widget = new ListWidget();
  widget.backgroundColor = COLOR.fondo;
  widget.url = URL_CABINA;
  widget.setPadding(14, 16, 14, 16);
  // Sugerencia para iOS; el sistema decide el refresco real.
  widget.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  encabezado(widget, "Cuentas priorizadas", snap.fecha);
  const edadSnap = edadTexto(snap);
  if (edadSnap) {
    const edadEl = widget.addText(edadSnap);
    edadEl.font = Font.systemFont(11);
    edadEl.textColor = COLOR.tenue;
  }
  widget.addSpacer(8);

  if (cuentas.length === 0) {
    const vacio = widget.addText("Sin cuentas priorizadas hoy.");
    vacio.font = Font.systemFont(14);
    vacio.textColor = COLOR.suave;
    vacio.lineLimit = 2;
    widget.addSpacer();
    const pie = widget.addText("Toca para abrir Cabina y revisar tus cuentas");
    pie.font = Font.systemFont(11);
    pie.textColor = COLOR.tenue;
    return widget;
  }

  cuentas.slice(0, MAX_CUENTAS).forEach((cuenta, indice) => {
    if (indice > 0) widget.addSpacer(7);
    const fila = widget.addStack();
    fila.layoutHorizontally();
    fila.centerAlignContent();
    fila.backgroundColor = COLOR.superficie;
    fila.cornerRadius = 10;
    fila.setPadding(7, 10, 7, 10);

    // Posición en la prioridad: la primera es la que toca operar.
    const posicion = fila.addText(String(indice + 1));
    posicion.font = Font.boldSystemFont(15);
    posicion.textColor = indice === 0 ? COLOR.ambar : COLOR.tenue;
    fila.addSpacer(10);

    const col = fila.addStack();
    col.layoutVertically();
    const nombre = col.addText(cuenta.nombre);
    nombre.font = Font.semiboldSystemFont(14);
    nombre.textColor = COLOR.crema;
    nombre.lineLimit = 1;
    nombre.minimumScaleFactor = 0.7;
    if (cuenta.detalle) {
      const detalle = col.addText(cuenta.detalle);
      detalle.font = Font.systemFont(11);
      detalle.textColor = colorEstado(cuenta.detalle);
      detalle.lineLimit = 1;
    }

    fila.addSpacer();

    const metrica = fila.addText(cuenta.metrica || SIN_DATO);
    metrica.font = Font.semiboldSystemFont(14);
    metrica.textColor = cuenta.metrica ? cuenta.colorMetrica : COLOR.tenue;
    metrica.lineLimit = 1;
  });

  if (cuentas.length > MAX_CUENTAS) {
    widget.addSpacer(7);
    const mas = widget.addText(
      "+ " + (cuentas.length - MAX_CUENTAS) + " cuentas más en Cabina"
    );
    mas.font = Font.systemFont(11);
    mas.textColor = COLOR.tenue;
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
