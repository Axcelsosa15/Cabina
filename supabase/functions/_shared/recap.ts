// FASE 3: recap semanal / export para agente desde tablas (Edge Function).
//
// Devuelve el MISMO formato Markdown que «Exportar semana para agente»
// (semana-export.js: frontmatter Obsidian, Resumen, Operaciones, Días,
// Datos crudos), pero leyendo los espejos relacionales (trades/days/
// accounts) en vez de cabina_docs. Preparada, NO desplegada: la app sigue
// leyendo cabina_docs y la fuente de verdad no cambia.
//
// Seguridad: se consulta PostgREST con la clave pública del proyecto y el
// JWT DEL USUARIO que llama (Authorization: Bearer …). La RLS manda: sin
// sesión válida no hay datos, y con sesión sólo se ven los propios
// (security_invoker en vistas, políticas auth.uid() = user_id en tablas).
// Ninguna clave de servicio, ningún secreto en el repo: SUPABASE_URL y
// SUPABASE_ANON_KEY los inyecta la plataforma al desplegar.

export interface FilaTrade {
  source_path: string;
  fecha: string; // instante ISO
  instrumento: string;
  direccion: string;
  contratos: number;
  entrada: number | null;
  salida: number | null;
  pnl: number | null;
  r: number | null;
  setup: string | null;
  cuenta_id: string | null;
  tags: string[];
  notas: string | null;
}

export interface FilaDia {
  fecha: string; // YYYY-MM-DD civil ET
  resultado: number | null;
  operaciones: number | null;
  regla_rota: boolean;
  cerrada: boolean;
  nota: string;
  checks: Record<string, unknown>;
}

export interface FilaCuenta {
  cuenta_id: string;
  name: string;
  size: number;
}

const ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/* Lunes de la semana civil (lunes-domingo) que contiene `iso`, igual que
   semana-export.js: el recap se agrupa como se archiva el diario. */
export function mondayOf(iso: string): string | null {
  if (!ISO_RE.test(iso || "")) return null;
  const [y, m, d] = iso.split("-").map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return addDays(iso, -((dow + 6) % 7));
}

export function hoyET(ahora = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(ahora);
}

/* Hora civil ET → instante ISO (mismo algoritmo que instanteET del
   backfill de Fase 1, sin librerías). */
export function instanteET(date: string, time = "00:00"): string {
  const [y, mo, d] = date.split("-").map(Number);
  const [h, mi] = time.split(":").map(Number);
  const comoUTC = Date.UTC(y, mo - 1, d, h || 0, mi || 0);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/New_York",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
  const p = Object.fromEntries(
    fmt.formatToParts(new Date(comoUTC)).map((x) => [x.type, x.value]),
  );
  const enZona = Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second);
  return new Date(comoUTC + (comoUTC - enZona)).toISOString();
}

function civilET(iso: string): { dia: string; hora: string } {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/New_York",
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const p = Object.fromEntries(
    fmt.formatToParts(new Date(iso)).map((x) => [x.type, x.value]),
  );
  return {
    dia: `${p.year}-${p.month}-${p.day}`,
    hora: `${p.hour}:${p.minute}`,
  };
}

const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
const dinero = (v: number | null): string => {
  if (v == null) return "—";
  const abs = Math.abs(v).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return (v < 0 ? "-$" : "$") + abs;
};
const celda = (v: unknown): string =>
  String(v == null ? "" : v).replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim() || "—";

/* Construye el Markdown del recap desde filas ya leídas. Puro: la misma
   estructura y cifras que semana-export.js (Resumen/Operaciones/Días/
   Datos crudos), con las filas del espejo como datos crudos. */
export function buildRecap(input: {
  hoy: string;
  generado: string;
  trades: FilaTrade[];
  days: FilaDia[];
  cuentas: FilaCuenta[];
}): { filename: string; markdown: string } | null {
  const desde = mondayOf(input.hoy);
  if (!desde) return null;
  const hasta = addDays(desde, 6);
  const enSemana = (dia: string) => dia >= desde && dia <= hasta;

  const trades = input.trades
    .map((t) => ({ ...t, ...civilET(t.fecha) }))
    .filter((t) => enSemana(t.dia))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));
  const days = input.days
    .filter((d) => enSemana(d.fecha))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const cerradas = trades.filter((t) => num(t.pnl) != null);
  const pnlNeto = cerradas.reduce((s, t) => s + Number(t.pnl), 0);
  const ganadoras = cerradas.filter((t) => Number(t.pnl) > 0);
  const perdedoras = cerradas.filter((t) => Number(t.pnl) < 0);
  const sumaG = ganadoras.reduce((s, t) => s + Number(t.pnl), 0);
  const sumaP = Math.abs(perdedoras.reduce((s, t) => s + Number(t.pnl), 0));
  const porDia: Record<string, number> = {};
  for (const t of cerradas) porDia[t.dia] = (porDia[t.dia] || 0) + Number(t.pnl);
  const diasOperados = [...new Set(trades.map((t) => t.dia))].sort();
  const diasConPnl = Object.keys(porDia).sort();
  const mejor = diasConPnl.length
    ? diasConPnl.reduce((a, b) => (porDia[b] > porDia[a] ? b : a))
    : null;
  const peor = diasConPnl.length
    ? diasConPnl.reduce((a, b) => (porDia[b] < porDia[a] ? b : a))
    : null;
  const red2 = (v: number) => Math.round(v * 100) / 100;

  const L: string[] = [];
  L.push("---");
  L.push("tipo: recap-semanal");
  L.push("semana: " + desde);
  L.push("semana_hasta: " + hasta);
  L.push("generado: " + input.generado);
  L.push("fuente: Cabina");
  L.push("---");
  L.push("");
  L.push(`# Semana del ${desde} al ${hasta}`);
  L.push("");
  L.push("Recap semanal de Cabina para análisis. Semana lunes-domingo por fecha civil ET, como se archiva el diario. Sin capturas.");
  L.push("");
  L.push("## Resumen");
  L.push("");
  L.push("- Días operados: " + diasOperados.length);
  L.push(
    "- Operaciones: " + trades.length + " (" + cerradas.length + " cerradas" +
      (trades.length - cerradas.length
        ? ", " + (trades.length - cerradas.length) + " sin PnL calculado"
        : "") + ")",
  );
  L.push("- PnL neto: " + dinero(red2(pnlNeto)));
  L.push(
    "- Winrate: " +
      (cerradas.length ? Math.round((ganadoras.length / cerradas.length) * 100) + "%" : "—") +
      ` (${ganadoras.length} ganadoras, ${perdedoras.length} perdedoras)`,
  );
  L.push("- Profit factor: " + (sumaP > 0 ? (sumaG / sumaP).toFixed(2) : "—"));
  L.push("- Mejor día: " + (mejor ? `${mejor} (${dinero(red2(porDia[mejor]))})` : "—"));
  L.push("- Peor día: " + (peor ? `${peor} (${dinero(red2(porDia[peor]))})` : "—"));
  L.push("");
  L.push("## Operaciones");
  L.push("");
  if (!trades.length) {
    L.push("Sin operaciones esta semana.");
  } else {
    L.push("| Fecha | Hora | Instrumento | Dirección | Contratos | Entrada | Salida | PnL | R | Setup | Cuenta | Señales |");
    L.push("|---|---|---|---|---|---|---|---|---|---|---|---|");
    for (const t of trades) {
      L.push("| " + [
        celda(t.dia),
        celda(t.hora),
        celda(t.instrumento),
        celda(t.direccion === "short" ? "corta" : t.direccion === "long" ? "larga" : t.direccion),
        celda(t.contratos),
        num(t.entrada) == null ? "—" : String(t.entrada),
        num(t.salida) == null ? "—" : String(t.salida),
        num(t.pnl) == null ? "—" : dinero(Number(t.pnl)),
        num(t.r) == null ? "—" : Number(t.r).toFixed(2),
        celda(t.setup),
        celda(t.cuenta_id),
        "—", // señales de disciplina: viven en el documento, no en el espejo
      ].join(" | ") + " |");
    }
    const notas = trades.filter((t) => String(t.notas || "").trim() || (t.tags || []).length);
    if (notas.length) {
      L.push("");
      L.push("### Notas de operaciones");
      L.push("");
      for (const t of notas) {
        const extra = [
          (t.tags || []).length ? "tags: " + t.tags.join(", ") : "",
          String(t.notas || "").trim(),
        ].filter(Boolean).join(" · ");
        L.push(`- **${celda(t.dia + " " + t.instrumento)}**: ${celda(extra)}`);
      }
    }
  }
  L.push("");
  L.push("## Días");
  L.push("");
  if (!days.length) {
    L.push("Sin días registrados esta semana.");
  } else {
    for (const d of days) {
      L.push("### " + d.fecha);
      L.push("");
      const checks = d.checks && typeof d.checks === "object" ? d.checks : {};
      const hechas = Object.values(checks).filter(Boolean).length;
      const total = Object.keys(checks).length;
      if (total) L.push(`- Checklist pre-sesión: ${hechas}/${total}`);
      const resultado = num(d.resultado) != null
        ? Number(d.resultado)
        : (porDia[d.fecha] != null ? porDia[d.fecha] : null);
      L.push(
        "- Resultado del día: " + (resultado == null ? "—" : dinero(resultado)) +
          (d.regla_rota ? " · rompió una regla" : "") +
          (d.cerrada ? " · sesión cerrada" : ""),
      );
      if (String(d.nota || "").trim()) L.push("- Nota: " + celda(d.nota));
      L.push("");
    }
  }
  L.push("## Datos crudos");
  L.push("");
  L.push("Operaciones y días de la semana tal como están en las tablas espejo, sin capturas ni ajustes completos.");
  L.push("");
  const crudo = {
    semana: { desde, hasta },
    generado: input.generado,
    cuentas: input.cuentas.map((c) => ({
      id: c.cuenta_id,
      nombre: c.name || "",
      tamano: num(c.size),
    })),
    trades: trades.map(({ dia: _dia, hora: _hora, ...t }) => t),
    days: Object.fromEntries(days.map((d) => [d.fecha, d])),
  };
  L.push("```json");
  L.push(JSON.stringify(crudo, null, 1).replace(/```/g, "\\u0060\\u0060\\u0060"));
  L.push("```");
  L.push("");

  return { filename: `cabina-semana-${desde}.md`, markdown: L.join("\n") };
}

/* Handler compartido por recap-semanal y export-agente. Lee con el JWT
   del usuario vía PostgREST; la RLS decide qué filas existen para él. */
export function handler(opciones: { descarga?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    const auth = req.headers.get("Authorization") || "";
    if (!/^Bearer\s+\S+$/.test(auth)) {
      return new Response("Falta el JWT del usuario (Authorization: Bearer …).", { status: 401 });
    }
    const url = Deno.env.get("SUPABASE_URL");
    const anon = Deno.env.get("SUPABASE_ANON_KEY");
    if (!url || !anon) {
      return new Response("Función sin configurar (SUPABASE_URL/SUPABASE_ANON_KEY).", { status: 500 });
    }
    const params = new URL(req.url).searchParams;
    const hoy = params.get("fecha") || hoyET();
    const desde = mondayOf(hoy);
    if (!desde) {
      return new Response("Parámetro fecha inválido (YYYY-MM-DD).", { status: 400 });
    }
    const hasta = addDays(desde, 6);
    const headers = {
      apikey: anon,
      Authorization: auth,
      Accept: "application/json",
    };
    const leer = async (ruta: string) => {
      const r = await fetch(`${url}/rest/v1/${ruta}`, { headers });
      if (!r.ok) throw new Error(`PostgREST ${r.status} en ${ruta.split("?")[0]}`);
      return await r.json();
    };
    try {
      const [trades, days, cuentas] = await Promise.all([
        leer(
          "trades?select=source_path,fecha,instrumento,direccion,contratos,entrada,salida,pnl,r,setup,cuenta_id,tags,notas" +
            `&fecha=gte.${instanteET(desde)}&fecha=lt.${instanteET(addDays(hasta, 1))}&order=fecha.asc`,
        ),
        leer(
          "days?select=fecha,resultado,operaciones,regla_rota,cerrada,nota,checks" +
            `&fecha=gte.${desde}&fecha=lte.${hasta}&order=fecha.asc`,
        ),
        leer("accounts?select=cuenta_id,name,size&order=cuenta_id.asc"),
      ]);
      const recap = buildRecap({
        hoy,
        generado: new Date().toISOString(),
        trades,
        days,
        cuentas,
      });
      if (!recap) return new Response("Fecha inválida.", { status: 400 });
      const cabeceras: Record<string, string> = {
        "Content-Type": "text/markdown; charset=utf-8",
      };
      if (opciones.descarga) {
        cabeceras["Content-Disposition"] = `attachment; filename="${recap.filename}"`;
      }
      return new Response(recap.markdown, { headers: cabeceras });
    } catch (e) {
      return new Response(`No se pudo leer el espejo: ${(e as Error).message}`, { status: 502 });
    }
  };
}
