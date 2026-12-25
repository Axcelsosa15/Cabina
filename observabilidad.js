/* Cabina · Fase 4 · observabilidad mínima (client_errors).
 *
 * APAGADO POR DEFECTO y todavía NO cargado por index.html, igual que
 * preferencias-sync.js. Cuando se cablee (su propio PR, tras aplicar la
 * migración), captura `error` y `unhandledrejection` y los inserta en
 * `public.client_errors` con el JWT del usuario; la tabla es append-only
 * y la RLS aisla por usuario.
 *
 * Reglas que no se negocian:
 *   · Nunca datos de trading ni texto libre del usuario: mensaje recortado
 *     a 2000, ruta a 500 (solo el hash/ruta, sin query), versión a 100.
 *   · Dedupe en sesión y tope por sesión: un bucle de errores no puede
 *     convertirse en un bucle de escrituras.
 *   · Best-effort total: si insertar falla, se traga el fallo. La
 *     observabilidad jamás rompe la sesión que observa.
 *   · Sin flag (`settings.meta.observabilidad === true`) no se instala
 *     ningún listener ni hay red.
 */
(function (global) {
  'use strict';
  const TOPE_SESION = 20;

  function recorta(valor, max) {
    const s = String(valor == null ? '' : valor).trim();
    return s.length > max ? s.slice(0, max) : s;
  }

  /* Ruta sin query ni fragmento de datos: solo la parte de navegación
     (`#diario`, `/Cabina/`). Una query puede llevar ids; no viaja. */
  function rutaSegura(ruta) {
    const s = String(ruta == null ? '' : ruta);
    const limpia = s.split('?')[0].split('&')[0];
    return recorta(limpia, 500) || null;
  }

  function filaDeError(error, contexto) {
    const c = contexto && typeof contexto === 'object' ? contexto : {};
    const mensaje = recorta(
      error && error.message ? error.message : error, 2000) || 'error sin mensaje';
    return {
      mensaje,
      ruta: rutaSegura(c.ruta),
      version: recorta(c.version, 100) || null,
    };
  }

  function activado(settings) {
    return !!(settings && settings.meta && settings.meta.observabilidad === true);
  }

  /* `insertar(fila)` se inyecta (PostgREST con JWT en la app, doble en
     pruebas). Devuelve un reportero con dedupe y tope; `reporta` nunca
     lanza y devuelve si la fila salió. */
  function creaReportero(insertar, contexto) {
    const vistos = new Set();
    let enviados = 0;
    async function reporta(error) {
      try {
        if (typeof insertar !== 'function' || enviados >= TOPE_SESION) return false;
        const fila = filaDeError(error, contexto);
        const huella = fila.mensaje + '|' + (fila.ruta || '');
        if (vistos.has(huella)) return false;
        vistos.add(huella);
        await insertar(fila);
        enviados++;
        return true;
      } catch (_) {
        return false;
      }
    }
    return Object.freeze({ reporta, enviados: () => enviados });
  }

  /* Instalación en navegador, solo con flag. Devuelve el reportero o null. */
  function instala(settings, insertar, contexto, destino) {
    if (!activado(settings)) return null;
    const win = destino || global;
    if (!win || typeof win.addEventListener !== 'function') return null;
    const reportero = creaReportero(insertar, contexto);
    win.addEventListener('error', e => { reportero.reporta(e && (e.error || e.message)); });
    win.addEventListener('unhandledrejection', e => { reportero.reporta(e && e.reason); });
    return reportero;
  }

  const api = Object.freeze({ TOPE_SESION, recorta, rutaSegura, filaDeError, activado, creaReportero, instala });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.CabinaObservabilidad = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
