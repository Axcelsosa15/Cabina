/**
 * Reglas de las dinámicas de sesión: lógica pura, sin red.
 * La usa la Edge Function `sesion-push`. Contrato completo (snapshot,
 * anti-spam, silencio, activación) en docs/DINAMICAS.md.
 *
 * Snapshot que publica la app en cabina_snapshot (fecha civil ET):
 *   {
 *     fecha: "2026-12-25",          // día ET al que pertenece
 *     pnlHoy: -320,                 // PnL del día (negativo = pérdida)
 *     limiteDiario: 500,            // pérdida máxima del día (positivo)
 *     checklist: { done: 3, total: 5 },
 *     estado: "activa",             // preparacion|activa|pausa|limite|cerrada
 *     noticias: [{ hora: "08:30", titulo: "CPI", impacto: "alto" }],
 *   }
 * Se aceptan alias (pnlDia, pnl_dia, limite_diario, checklistCompleto…) para que
 * un renombre en el cliente no apague los avisos en silencio: lo que no
 * se puede leer no dispara, nunca inventa.
 */

/** Prioridad cuando el cupo del día no alcanza para todas. */
export const PRIORIDAD = ["limite-100", "limite-80", "noticia", "killzone", "cierre"];

/** Reglas encendidas por defecto en una suscripción sin preferencias. */
export const REGLAS_DEFECTO = {
  "limite-80": true,
  "limite-100": true,
  killzone: true,
  noticia: true,
  cierre: true,
};

/** Anti-spam: máximo de avisos por usuario y día ET. */
export const MAX_POR_DIA = 3;

/** Ventana con voz, en minutos ET: 2:00 AM – 5:00 PM. Fuera, silencio
 *  salvo limite-100, que es el aviso que no puede esperar a mañana. */
export const VENTANA_ET = { desde: 2 * 60, hasta: 17 * 60 };

/** Kill Zones (hora ET, inicio). Se avisa en los primeros 15 minutos. */
export const KILLZONES = [
  { id: "londres", nombre: "Londres", inicio: 2 * 60 },
  { id: "nueva-york", nombre: "Nueva York", inicio: 7 * 60 },
  { id: "cierre-londres", nombre: "cierre de Londres", inicio: 10 * 60 },
  { id: "tarde", nombre: "sesión de la tarde", inicio: 13 * 60 + 30 },
];
export const KILLZONE_GRACIA_MIN = 15;
/** Noticia: aviso cuando faltan ≤15 min; en killzone, ≤60 min ya cuenta. */
export const NOTICIA_AVISO_MIN = 15;
export const NOTICIA_KILLZONE_MIN = 60;
/** Cierre: recordatorio entre 4:00 y 5:00 PM ET si la sesión sigue abierta. */
export const CIERRE_ET = { desde: 16 * 60, hasta: 17 * 60 };

const num = (v) => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

export function dinero(n) {
  const valor = Math.abs(Number(n) || 0);
  return (
    "$" +
    valor.toLocaleString("en-US", {
      minimumFractionDigits: Number.isInteger(valor) ? 0 : 2,
      maximumFractionDigits: 2,
    })
  );
}

/** "HH:MM" ET → minutos desde medianoche, o null si no se puede leer. */
export function minutosDeHora(hora) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hora || "").trim());
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
}

const horaTexto = (minutos) =>
  `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;

/** Fecha y minutos ET de un instante, sin asumir la zona del servidor. */
export function ahoraET(ahora = new Date()) {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const get = (tipo) => partes.find((p) => p.type === tipo)?.value;
  return {
    fecha: `${get("year")}-${get("month")}-${get("day")}`,
    minutos: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
  };
}

/** Silencio fuera de 2:00 AM–5:00 PM ET, salvo limite-100. */
export function enSilencio(minutosET, regla) {
  if (regla === "limite-100") return false;
  return minutosET < VENTANA_ET.desde || minutosET >= VENTANA_ET.hasta;
}

function perdidaYLimite(snapshot) {
  const pnl = num(snapshot?.pnlHoy ?? snapshot?.pnlDia ?? snapshot?.pnl_dia ?? snapshot?.pnl);
  const limite = num(
    snapshot?.limiteDiario ?? snapshot?.limite_diario ?? snapshot?.limitePerdidaDiaria,
  );
  if (pnl == null || limite == null || limite <= 0) return null;
  return { perdida: Math.max(0, -pnl), limite };
}

/**
 * Cruces de límite (modo cruces y red de seguridad del reloj): 80 % y
 * 100 % de la pérdida máxima diaria. No hace falta snapshot anterior:
 * el dedupe de cabina_notificaciones_enviadas garantiza una vez al día,
 * y si ya estás pasado, el aviso que toca es el del 100, no los dos.
 * Snapshot de otro día = no dispara (dato viejo no grita).
 */
export function reglasLimite(snapshot, fechaHoyET) {
  if (!snapshot || snapshot.fecha !== fechaHoyET) return [];
  const datos = perdidaYLimite(snapshot);
  if (!datos) return [];
  const pct = (datos.perdida / datos.limite) * 100;
  if (pct >= 100) {
    return [{
      regla: "limite-100",
      body: `Límite diario alcanzado: llevas ${dinero(datos.perdida)} de pérdida de ${dinero(datos.limite)}. Sesión cerrada por tu regla.`,
    }];
  }
  if (pct >= 80) {
    return [{
      regla: "limite-80",
      body: `Vas al ${Math.round(pct)}% de tu límite diario (${dinero(datos.perdida)} de ${dinero(datos.limite)}). Te quedan ${dinero(datos.limite - datos.perdida)} de margen.`,
    }];
  }
  return [];
}

/** true/false si se sabe; null si el snapshot no lo dice. */
export function checklistCompleto(snapshot) {
  if (typeof snapshot?.checklistCompleto === "boolean") return snapshot.checklistCompleto;
  const c = snapshot?.checklist;
  if (c && typeof c === "object") {
    const done = num(c.done ?? c.hechas), total = num(c.total);
    if (done != null && total != null && total > 0) return done >= total;
  }
  return null;
}

function noticiasDe(snapshot) {
  const lista = Array.isArray(snapshot?.noticias) ? snapshot.noticias : [];
  return lista
    .map((n) => ({
      minutos: minutosDeHora(n?.hora),
      titulo: String(n?.titulo || n?.nombre || "Noticia").trim().slice(0, 80),
    }))
    .filter((n) => n.minutos != null)
    .sort((a, b) => a.minutos - b.minutos);
}

const slug = (texto) =>
  texto.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "noticia";

/**
 * Reglas de reloj para un instante ET { fecha, minutos }:
 *  - killzone-<id>: al abrir la killzone, SOLO si el checklist está
 *    incompleto (sabido, no supuesto) o hay noticia en ≤60 min. Con
 *    todo listo y sin noticia, silencio: el aviso tiene que significar
 *    algo cuando llega.
 *  - noticia-<hora>-<slug>: faltan ≤15 min para una noticia del día.
 *  - cierre: 4:00–5:00 PM ET y la sesión no está cerrada.
 * Snapshot de otro día = nada (el reloj no resucita días viejos).
 */
export function reglasReloj(snapshot, ahora) {
  if (!snapshot || !ahora || snapshot.fecha !== ahora.fecha) return [];
  const reglas = [];
  const noticias = noticiasDe(snapshot);
  const proxima = noticias.find((n) => n.minutos >= ahora.minutos);
  const faltanNoticia = proxima ? proxima.minutos - ahora.minutos : null;

  const kz = KILLZONES.find(
    (k) => ahora.minutos >= k.inicio && ahora.minutos < k.inicio + KILLZONE_GRACIA_MIN,
  );
  if (kz) {
    const incompleto = checklistCompleto(snapshot) === false;
    const noticiaCerca = faltanNoticia != null && faltanNoticia <= NOTICIA_KILLZONE_MIN;
    if (incompleto || noticiaCerca) {
      const motivos = [];
      if (incompleto) motivos.push("tu checklist sigue incompleto");
      if (noticiaCerca) {
        motivos.push(
          `${proxima.titulo} a las ${horaTexto(proxima.minutos)} ET (en ${faltanNoticia} min)`,
        );
      }
      reglas.push({
        regla: `killzone-${kz.id}`,
        body: `Kill Zone de ${kz.nombre}: ${motivos.join(" y ")}.`,
      });
    }
  }

  if (proxima && faltanNoticia <= NOTICIA_AVISO_MIN) {
    reglas.push({
      regla: `noticia-${horaTexto(proxima.minutos).replace(":", "")}-${slug(proxima.titulo)}`,
      body: `${proxima.titulo} en ${faltanNoticia} min (${horaTexto(proxima.minutos)} ET). Decide antes: dentro, fuera o tamaño reducido.`,
    });
  }

  const cerrada = snapshot.estado === "cerrada" || snapshot.sesionCerrada === true;
  if (!cerrada && ahora.minutos >= CIERRE_ET.desde && ahora.minutos < CIERRE_ET.hasta) {
    reglas.push({
      regla: "cierre",
      body: "Hora de cerrar la sesión: registra el resultado, la lección del día y deja el checklist de mañana listo.",
    });
  }

  return reglas;
}

/** Familia de una regla con sufijo: killzone-londres → killzone. */
export function familiaRegla(regla) {
  for (const base of PRIORIDAD) {
    if (regla === base || regla.startsWith(base + "-")) return base;
  }
  return regla;
}

/** Ordena por prioridad de familia y corta al cupo que quede hoy. */
export function ordenarPorPrioridad(candidatas, cupoRestante) {
  return [...candidatas]
    .sort(
      (a, b) =>
        PRIORIDAD.indexOf(familiaRegla(a.regla)) - PRIORIDAD.indexOf(familiaRegla(b.regla)),
    )
    .slice(0, Math.max(0, cupoRestante));
}

/** ¿La regla está encendida en esta suscripción? Mira la clave exacta
 *  y, si no está, la de su familia (killzone/noticia se apagan enteras). */
export function reglaEncendida(reglas, regla) {
  if (reglas && typeof reglas === "object") {
    if (regla in reglas) return Boolean(reglas[regla]);
    const familia = familiaRegla(regla);
    if (familia in reglas) return Boolean(reglas[familia]);
  }
  return Boolean(REGLAS_DEFECTO[familiaRegla(regla)]);
}
