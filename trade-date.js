/* Trade date CME · fecha de sesión Globex vs fecha civil de Nueva York.
 *
 * La app sigue archivando `days/<fecha>` por día CIVIL en America/New_York
 * (`etNow().date`). El trade date del bróker para índices (MNQ/NQ/MES/…)
 * rueda a las 18:00 ET: desde entonces hasta la medianoche civil siguiente,
 * el día de trading es el calendario civil + 1.
 *
 * Usa la hora de pared en Nueva York (DST incluido). No fija UTC-5.
 *
 * window.CabinaCmeDay en navegador; importable en Node.
 * (No se llama CabinaTrade*: test/capa2.mjs vigila ese prefijo como almacén paralelo.)
 */
(function (root) {
  'use strict';

  const ROLL_MIN = 18 * 60; // 18:00 ET

  function parseIsoDate(iso) {
    const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
    if (!y || !mo || !d) return null;
    const dt = new Date(0);
    dt.setUTCFullYear(y, mo - 1, d);
    // Date normaliza fechas inexistentes y Date.UTC transforma 0–99 en 1900–1999.
    if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
    return dt;
  }

  function addIsoDays(iso, n) {
    const dt = parseIsoDate(iso);
    const days = Number(n);
    if (!dt || !Number.isInteger(days)) return null;
    dt.setUTCDate(dt.getUTCDate() + days);
    if (!Number.isFinite(dt.getTime()) || dt.getUTCFullYear() < 1 || dt.getUTCFullYear() > 9999) return null;
    return dt.toISOString().slice(0, 10);
  }

  /* n = { date: 'YYYY-MM-DD', min: minutos desde medianoche ET } (como etAt). */
  function cmeTradeDate(n) {
    if (!n || typeof n.date !== 'string' || !parseIsoDate(n.date)) return null;
    if (n.min == null || n.min === '') return n.date;
    const min = Number(n.min);
    if (!Number.isInteger(min) || min < 0 || min >= 24 * 60) return null;
    if (min < ROLL_MIN) return n.date;
    return addIsoDays(n.date, 1);
  }

  /* De una operación con date (+ time opcional en HH:MM ET) y, si hace falta, el reloj actual. */
  function ofTrade(rec, nowEt) {
    if (!rec || rec.type && rec.type !== 'futuros') return null;
    const date = String(rec.date || '');
    if (!parseIsoDate(date)) return null;
    const time = String(rec.time == null ? '' : rec.time).trim();
    if (time) {
      const tm = time.match(/^(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d{1,3})?)?$/);
      if (!tm || Number(tm[1]) > 23 || Number(tm[2]) > 59 || (tm[3] != null && Number(tm[3]) > 59)) return null;
      return cmeTradeDate({ date, min: Number(tm[1]) * 60 + Number(tm[2]) });
    }
    if (nowEt && nowEt.date === date && Number.isFinite(nowEt.min)) return cmeTradeDate(nowEt);
    return date;
  }

  /* Escribe o quita `brokerTradeDate` según date/time.
     - Alta o cambio de date/time → recalcula (con reloj sólo si no hay hora).
     - Edición de otro campo → conserva el valor previo (un trade sin hora
       no debe «saltar» de día porque guardas una nota tras las 18:00).
     - No inventa el campo en importadas que nunca lo tuvieron. */
  function seal(rec, opts) {
    if (!rec || rec.type !== 'futuros') return rec;
    const prev = opts && opts.prev;
    const nowEt = opts && opts.nowEt;
    const importada = /^import:/.test(String(rec.source || ''));
    const habia = !!(prev && Object.prototype.hasOwnProperty.call(prev, 'brokerTradeDate'));
    if (importada && prev && !habia) {
      delete rec.brokerTradeDate;
      return rec;
    }
    const mismoDia = prev && String(prev.date || '') === String(rec.date || '');
    const mismaHora = prev && String(prev.time || '') === String(rec.time || '');
    if (prev && mismoDia && mismaHora) {
      if (habia && prev.brokerTradeDate && prev.brokerTradeDate !== rec.date) {
        rec.brokerTradeDate = prev.brokerTradeDate;
      } else {
        delete rec.brokerTradeDate;
      }
      return rec;
    }
    const td = ofTrade(rec, nowEt);
    if (td && td !== rec.date) rec.brokerTradeDate = td;
    else delete rec.brokerTradeDate;
    return rec;
  }

  const API = Object.freeze({
    ROLL_MIN,
    addIsoDays,
    cmeTradeDate,
    ofTrade,
    seal,
  });

  root.CabinaCmeDay = API;
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
})(typeof globalThis !== 'undefined' ? globalThis : window);
