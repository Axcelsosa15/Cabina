/* =========================================================================
   QuantEngine · barras OHLC
   -------------------------------------------------------------------------
   De donde sale la excursion cuando no la teclea nadie.

   `excursion.js` sabe calcular MAE y MFE, pero sus dos entradas son precios
   que hay que leer del grafico a mano, operacion por operacion. Este modulo
   los deriva de barras OHLC importadas de un fichero.

   Tres cosas que este modulo NO hace, a proposito:

   1) No inventa el orden dentro de una barra. Una barra da maximo y minimo,
      no en que orden ocurrieron. MAE y MFE como EXTREMOS no dependen del
      orden y salen exactos; cualquier pregunta de SECUENCIA (toco el stop
      antes del objetivo?) es indecidible cuando los dos niveles caben en la
      misma barra, y se devuelve sin resolver, con su codigo.

   2) No da por tuyo el recorrido de una barra que no es entera tuya. Si
      entraste a las 09:31:20, la barra de 09:31 contiene precio de antes de
      tu entrada. Por eso se devuelven DOS cotas: la cierta (solo barras
      enteramente dentro de la operacion) y la posible (incluyendo los bordes).
      Cuando coinciden, no hay nada que advertir.

   3) No adivina el huso. La operacion lleva hora de Nueva York y el fichero
      puede venir en cualquier cosa; `instanteEnZona` convierte una hora de
      pared a instante con la zona DICHA, y se niega cuando esa hora no
      existe (salto de primavera) o avisa cuando ocurre dos veces (otono).
   ========================================================================= */

import { Ok, Err, toNum, toPosInt, roundTo } from "./kernel.js";
import { resolveContract } from "./contracts.js";
import { dirOf } from "./trade.js";

/* Lo que una barra no puede decidir. Cada codigo viaja con el resultado:
   un hueco en la pantalla con su razon, nunca un numero de relleno. */
export const AMBIGUO = Object.freeze({
  BARRA_PARCIAL: "barra_parcial",     // el extremo depende de una barra que no es entera de la operacion
  ORDEN_EN_BARRA: "orden_en_barra",   // stop y objetivo en la misma barra: el orden no existe en el dato
});

export const COBERTURA = Object.freeze({
  COMPLETA: "completa",   // la ventana esta cubierta barra a barra
  PARCIAL: "parcial",     // hay barras, pero faltan algunas dentro de la ventana
  NINGUNA: "ninguna",     // el fichero no cubre esta operacion
});

const MIN = 60000;

/* ------------------------------------------------------------------ huso --
   Desplazamiento de una zona IANA en un instante, leido del propio motor de
   zonas del entorno. Sin tabla de husos propia y sin reloj: el instante se
   pasa. Esto es lo que hace que marzo y noviembre no se cuelen. */
function offsetMinutos(ms, zona) {
  let partes;
  try {
    partes = new Intl.DateTimeFormat("en-US", {
      timeZone: zona, hour12: false,
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms));
  } catch (e) { return null; }
  const p = {};
  for (const x of partes) p[x.type] = x.value;
  let h = Number(p.hour);
  if (h === 24) h = 0;   // algunos entornos escriben la medianoche como 24
  const comoUTC = Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day), h, Number(p.minute), Number(p.second));
  if (!Number.isFinite(comoUTC)) return null;
  return (comoUTC - Math.floor(ms / 1000) * 1000) / MIN;
}

/* "2026-03-08" + "02:30" + "America/New_York" -> instante, o el motivo.
   Devuelve ademas el desplazamiento usado, que es lo que hay que ensenar
   cuando el usuario declara mal el huso del fichero. */
export function instanteEnZona(fechaISO, horaHM, zona) {
  const f = String(fechaISO || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!f) return Err("FECHA_INVALIDA", `«${fechaISO}» no es una fecha YYYY-MM-DD.`);
  const t = String(horaHM || "").match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!t) return Err("HORA_INVALIDA", `«${horaHM}» no es una hora HH:MM.`);

  const Y = Number(f[1]), M = Number(f[2]), D = Number(f[3]);
  const H = Number(t[1]), Mi = Number(t[2]), S = Number(t[3] || 0);
  if (M < 1 || M > 12 || D < 1 || D > 31 || H > 23 || Mi > 59 || S > 59) {
    return Err("FECHA_INVALIDA", `«${fechaISO} ${horaHM}» no es un instante valido.`);
  }

  const pared = Date.UTC(Y, M - 1, D, H, Mi, S);

  /* Dos desplazamientos candidatos: el de unas horas antes y el de unas horas
     despues cubren cualquier transicion. Se queda el que REESCRIBE la misma
     hora de pared; si ninguno lo hace, esa hora no existe en esa zona. */
  const cand = [];
  for (const sondeo of [pared - 6 * 3600000, pared + 6 * 3600000]) {
    const off = offsetMinutos(sondeo, zona);
    if (off === null) return Err("ZONA_DESCONOCIDA", `El entorno no conoce la zona «${zona}».`);
    if (!cand.includes(off)) cand.push(off);
  }

  const validos = [];
  for (const off of cand) {
    const ms = pared - off * MIN;
    if (offsetMinutos(ms, zona) === off && !validos.some(v => v.ms === ms)) validos.push({ ms, off });
  }

  if (!validos.length) {
    return Err("HORA_INEXISTENTE",
      `${fechaISO} ${horaHM} no existe en ${zona}: el reloj salta sobre esa hora.`,
      { fecha: fechaISO, hora: horaHM, zona });
  }
  validos.sort((a, b) => a.ms - b.ms);
  const r = Ok({ ms: validos[0].ms, offsetMinutos: validos[0].off, zona });
  if (validos.length > 1) {
    r.warnings.push({
      code: "HORA_AMBIGUA",
      message: `${fechaISO} ${horaHM} ocurre dos veces en ${zona}; se toma la primera.`,
      detail: { candidatos: validos.map(v => v.ms) },
    });
  }
  return r;
}

/* -------------------------------------------------------------- barras --
   Entrada: [{ ts (ms), o, h, l, c }], ya en instantes. La conversion de
   hora de pared a instante es del importador, no de aqui: aqui no se puede
   adivinar de que fichero salio.

   Comprueba lo que, si no se comprueba, produce un numero creible y falso:
   - la rejilla: un fichero en otra escala de precios (puntos donde se
     esperaban ticks) da un MAE plausible y completamente inventado.
   - la coherencia OHLC: h < l, o fuera de [l,h], es un fichero mal mapeado.   */
export function normalizarBarras(filas, opciones) {
  const cfg = Object.assign({ granularidadSeg: null, tickSize: null, simbolo: null, overrides: null }, opciones || {});
  const lista = Array.isArray(filas) ? filas : null;
  if (!lista || !lista.length) return Err("SIN_BARRAS", "No hay barras que leer.");

  let tick = toNum(cfg.tickSize);
  if (tick === null && cfg.simbolo) {
    const rc = resolveContract(cfg.simbolo, cfg.overrides);
    if (!rc.ok) return rc;
    tick = rc.value.tickSize;
  }
  if (tick !== null && !(tick > 0)) return Err("TICK_INVALIDO", "El tamano de tick debe ser positivo.");

  const barras = [];
  for (let i = 0; i < lista.length; i++) {
    const f = lista[i] || {};
    const ts = toNum(f.ts), o = toNum(f.o), h = toNum(f.h), l = toNum(f.l), c = toNum(f.c);
    if (ts === null || o === null || h === null || l === null || c === null) {
      return Err("BARRA_INCOMPLETA", `La barra ${i + 1} no trae ts, o, h, l y c numericos.`, { fila: i + 1 });
    }
    if (h < l || o > h || o < l || c > h || c < l) {
      return Err("BARRA_INCOHERENTE",
        `La barra ${i + 1} no es una barra: el maximo no contiene al minimo, a la apertura o al cierre.`,
        { fila: i + 1, o, h, l, c });
    }
    if (tick !== null) {
      for (const [nombre, v] of [["apertura", o], ["maximo", h], ["minimo", l], ["cierre", c]]) {
        const q = v / tick;
        if (Math.abs(q - Math.round(q)) > 1e-6) {
          return Err("ESCALA_INCOMPATIBLE",
            `La barra ${i + 1} tiene ${nombre} ${v}, que no cae en la rejilla de ${tick}. ` +
            `El fichero esta en otra escala de precios: no se importa nada.`,
            { fila: i + 1, campo: nombre, valor: v, tickSize: tick });
        }
      }
    }
    barras.push({ ts, o, h, l, c });
  }

  barras.sort((a, b) => a.ts - b.ts);
  for (let i = 1; i < barras.length; i++) {
    if (barras[i].ts === barras[i - 1].ts) {
      return Err("BARRA_DUPLICADA", `Hay dos barras con el mismo instante (${barras[i].ts}).`, { ts: barras[i].ts });
    }
  }

  /* Granularidad: la dicha, o la diferencia mas frecuente entre barras
     consecutivas. Se deduce, pero se devuelve, para que quede a la vista. */
  let g = toPosInt(cfg.granularidadSeg);
  let gDeducida = false;
  if (g === null) {
    if (barras.length < 2) return Err("GRANULARIDAD_DESCONOCIDA", "Con una sola barra hay que decir la granularidad.");
    const cuenta = new Map();
    for (let i = 1; i < barras.length; i++) {
      const d = (barras[i].ts - barras[i - 1].ts) / 1000;
      cuenta.set(d, (cuenta.get(d) || 0) + 1);
    }
    let mejor = null, veces = -1;
    for (const [d, n] of cuenta) if (n > veces || (n === veces && d < mejor)) { mejor = d; veces = n; }
    g = toPosInt(mejor);
    gDeducida = true;
    if (g === null) return Err("GRANULARIDAD_DESCONOCIDA", "No se puede deducir la granularidad de estas barras.");
  }

  const paso = g * 1000;
  const t0 = barras[0].ts;
  for (let i = 0; i < barras.length; i++) {
    if ((barras[i].ts - t0) % paso !== 0) {
      return Err("REJILLA_TEMPORAL",
        `La barra ${i + 1} no cae en la rejilla de ${g} s que marcan las demas.`,
        { fila: i + 1, ts: barras[i].ts, granularidadSeg: g });
    }
  }

  const esperadas = (barras[barras.length - 1].ts - t0) / paso + 1;
  const r = Ok({
    barras,
    granularidadSeg: g,
    granularidadDeducida: gDeducida,
    tickSize: tick,
    n: barras.length,
    desde: t0,
    hasta: barras[barras.length - 1].ts + paso,
    huecos: Math.max(0, esperadas - barras.length),
  });
  if (gDeducida) {
    r.warnings.push({ code: "GRANULARIDAD_DEDUCIDA", message: `Granularidad deducida: ${g} s.`, detail: { granularidadSeg: g } });
  }
  return r;
}

/* ------------------------------------------------------------- ventana --
   Las barras que tocan [desdeMs, hastaMs]. Una barra cubre [ts, ts+paso).

   `dentro`   : barras ENTERAMENTE dentro de la operacion. Lo que pasa ahi
                es tuyo sin discusion.
   `parciales`: la barra de entrada y la de salida cuando no caen justo en
                el borde de la rejilla. Contienen precio que no es de esta
                operacion, y por eso se separan en vez de mezclarse. */
export function ventanaDeBarras(barras, desdeMs, hastaMs, granularidadSeg) {
  const lista = Array.isArray(barras) ? barras : null;
  const g = toPosInt(granularidadSeg);
  const a = toNum(desdeMs), b = toNum(hastaMs);
  if (!lista) return Err("SIN_BARRAS", "No hay barras que recorrer.");
  if (g === null) return Err("GRANULARIDAD_DESCONOCIDA", "Falta la granularidad de las barras.");
  if (a === null || b === null) return Err("VENTANA_INVALIDA", "La ventana necesita dos instantes.");
  if (b < a) return Err("VENTANA_INVALIDA", "La salida no puede ser anterior a la entrada.", { desdeMs: a, hastaMs: b });

  const paso = g * 1000;
  const cubren = [], dentro = [], parciales = [];
  /* Una barra cubre [ts, ts+paso) y la operacion ocupa [a, b).

     El borde de arriba es ESTRICTO a proposito: una barra que empieza justo
     en el instante de salida es entera posterior a la operacion, y meterla
     seria importar precio de despues de haber salido. Con la salida a mitad
     de barra esa barra si entra, como parcial, que es lo que es.

     Una operacion de duracion cero (a === b) no tiene intervalo: se toma la
     barra que contiene el instante, y nada mas. */
  const degenerada = a === b;
  for (const bar of lista) {
    const fin = bar.ts + paso;
    if (fin <= a) continue;
    if (degenerada ? bar.ts > a : bar.ts >= b) continue;
    cubren.push(bar);
    if (bar.ts >= a && fin <= b) dentro.push(bar);
    else parciales.push(bar);
  }

  if (!cubren.length) {
    return Ok({ cubren, dentro, parciales, cobertura: COBERTURA.NINGUNA, huecos: 0, granularidadSeg: g });
  }

  /* Huecos DENTRO de la ventana cubierta: el mercado cierra, y una operacion
     a caballo de un cierre no tiene la ventana entera. Se cuenta, no se
     rellena. */
  const esperadas = (cubren[cubren.length - 1].ts - cubren[0].ts) / paso + 1;
  const huecos = Math.max(0, esperadas - cubren.length);
  /* Que la primera barra empiece despues de la entrada, o la ultima acabe
     antes de la salida, tambien es falta de cobertura. */
  const bordeCorto = cubren[0].ts > a || cubren[cubren.length - 1].ts + paso < b;

  return Ok({
    cubren, dentro, parciales,
    cobertura: (huecos || bordeCorto) ? COBERTURA.PARCIAL : COBERTURA.COMPLETA,
    huecos,
    granularidadSeg: g,
  });
}

function extremos(lista) {
  if (!lista.length) return null;
  let max = lista[0].h, min = lista[0].l;
  for (const b of lista) { if (b.h > max) max = b.h; if (b.l < min) min = b.l; }
  return { max, min };
}

/* --------------------------------------------------- excursion de barras --
   op: { simbolo, direccion, entrada, stop, salida, desdeMs, hastaMs }

   Devuelve los dos precios que `excursionDeOperacion` espera (`mae`, `mfe`)
   mas la cota cierta y la posible. `mae`/`mfe` son la lectura del grafico:
   la posible. Cuando difieren de la cierta se dice por que, y quien pinte
   la pantalla decide si lo ensena con asterisco o no lo ensena. */
export function excursionDeBarras(op, entrada) {
  const o = op || {};
  const fuente = entrada || {};
  const e = toNum(o.entrada);
  if (e === null) return Err("SIN_ENTRADA", "Sin precio de entrada no hay excursion que medir.");

  const dir = dirOf(o.direccion);
  const v = ventanaDeBarras(fuente.barras, o.desdeMs, o.hastaMs, fuente.granularidadSeg);
  if (!v.ok) return v;
  const w = v.value;

  const base = {
    cobertura: w.cobertura,
    barras: w.cubren.length,
    barrasDentro: w.dentro.length,
    barrasParciales: w.parciales.length,
    huecos: w.huecos,
    granularidadSeg: w.granularidadSeg,
    ambiguo: [],
  };

  if (w.cobertura === COBERTURA.NINGUNA) {
    return Ok(Object.assign({}, base, {
      maePrecio: null, mfePrecio: null, maeCierto: null, mfeCierto: null,
      razon: "el fichero de barras no cubre el intervalo de esta operacion",
    }));
  }

  const todo = extremos(w.cubren);
  const cierto = extremos(w.dentro);

  /* Para un largo lo adverso es el minimo y lo favorable el maximo; para un
     corto, al contrario. El signo lo pone `dirOf`, no el usuario. */
  const maePosible = dir > 0 ? todo.min : todo.max;
  const mfePosible = dir > 0 ? todo.max : todo.min;
  const maeCierto = cierto ? (dir > 0 ? cierto.min : cierto.max) : null;
  const mfeCierto = cierto ? (dir > 0 ? cierto.max : cierto.min) : null;

  const ambiguo = [];
  if (maeCierto === null || mfeCierto === null || maeCierto !== maePosible || mfeCierto !== mfePosible) {
    if (w.parciales.length) ambiguo.push(AMBIGUO.BARRA_PARCIAL);
  }

  return Ok(Object.assign({}, base, {
    ambiguo,
    maePrecio: maePosible,
    mfePrecio: mfePosible,
    maeCierto, mfeCierto,
    /* Lo que hay que ensenar cuando la cota importa: cuanto del extremo
       puede venir de fuera de la operacion, en precio. */
    margenMae: maeCierto === null ? null : roundTo(Math.abs(maePosible - maeCierto), 8),
    margenMfe: mfeCierto === null ? null : roundTo(Math.abs(mfePosible - mfeCierto), 8),
    razon: null,
  }));
}

/* ------------------------------------------------- contrafactual de salida --
   «Y si el objetivo hubiera estado en 2R?»

   Se recorre la ventana barra a barra. Si una barra toca el objetivo y NO el
   stop, se alcanzo. Si toca el stop y no el objetivo, no. Si una sola barra
   contiene los dos niveles, el dato no dice cual vino antes: se devuelve
   `alcanzado: null` con `ORDEN_EN_BARRA`. Una politica que gane solo en las
   operaciones decidibles no gana. */
export function objetivoAlcanzable(op, entrada, objetivoR) {
  const o = op || {};
  const fuente = entrada || {};
  const e = toNum(o.entrada), s = toNum(o.stop);
  const k = toNum(objetivoR);
  if (e === null) return Err("SIN_ENTRADA", "Sin precio de entrada no hay objetivo que situar.");
  if (s === null) return Err("SIN_STOP", "El objetivo se expresa en R, y sin stop no hay R.");
  if (k === null || !(k > 0)) return Err("OBJETIVO_INVALIDO", "El objetivo en R tiene que ser positivo.");

  const dir = dirOf(o.direccion);
  const riesgo = Math.abs(e - s);
  if (!(riesgo > 0)) return Err("RIESGO_CERO", "La entrada y el stop son el mismo precio: no hay riesgo que escalar.");

  const objetivo = e + dir * k * riesgo;

  const v = ventanaDeBarras(fuente.barras, o.desdeMs, o.hastaMs, fuente.granularidadSeg);
  if (!v.ok) return v;
  const w = v.value;

  const base = { objetivo, riesgo, objetivoR: k, cobertura: w.cobertura, barras: w.cubren.length, ambiguo: [] };
  if (w.cobertura === COBERTURA.NINGUNA) {
    return Ok(Object.assign({}, base, {
      alcanzado: null, cuando: null,
      razon: "el fichero de barras no cubre el intervalo de esta operacion",
    }));
  }

  const tocaObjetivo = b => dir > 0 ? b.h >= objetivo : b.l <= objetivo;
  const tocaStop = b => dir > 0 ? b.l <= s : b.h >= s;

  for (const b of w.cubren) {
    const oo = tocaObjetivo(b), ss = tocaStop(b);
    if (!oo && !ss) continue;
    const parcial = w.parciales.indexOf(b) >= 0;
    const ambiguo = [];
    if (oo && ss) ambiguo.push(AMBIGUO.ORDEN_EN_BARRA);
    if (parcial) ambiguo.push(AMBIGUO.BARRA_PARCIAL);
    if (oo && ss) {
      return Ok(Object.assign({}, base, {
        alcanzado: null, cuando: b.ts, ambiguo,
        razon: `la barra de ${b.ts} contiene el stop y el objetivo: a ${w.granularidadSeg} s el dato no dice cual vino antes`,
      }));
    }
    return Ok(Object.assign({}, base, {
      alcanzado: oo, cuando: b.ts, ambiguo,
      razon: parcial ? "el toque cae en una barra que no es entera de la operacion" : null,
    }));
  }

  return Ok(Object.assign({}, base, {
    alcanzado: false, cuando: null,
    razon: w.cobertura === COBERTURA.PARCIAL
      ? "no se toco en las barras disponibles, y faltan barras dentro de la ventana"
      : "no se toco en ningun momento de la operacion",
  }));
}
