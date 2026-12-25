/* Cabina · Fase 4 · sync de preferencias multi-dispositivo.
 *
 * APAGADO POR DEFECTO y todavía NO cargado por index.html: este módulo es
 * el cableado listo para su propio PR, no una sorpresa en el arranque.
 * `appearance.js` corre antes del primer paint y su contrato es «sin red»;
 * por eso el sync vive aquí, se carga después de la app y nunca bloquea
 * pintar: localStorage sigue siendo la fuente inmediata y la fila
 * `public.preferences` es el espejo entre dispositivos.
 *
 * CONFLICTO DOS DISPOSITIVOS (la puerta de la fase: cero pérdida).
 * Fusión a tres bandas por campo — base (último estado sincronizado),
 * local (este dispositivo) y remoto (la fila) —:
 *   · campo cambiado en un solo lado → gana ese lado;
 *   · cambiado en los dos al mismo valor → ese valor;
 *   · cambiado en los dos a valores distintos → gana LOCAL (el gesto
 *     explícito más reciente es el de la persona que está delante) y el
 *     conflicto se DEVUELVE en `conflictos`, nunca se traga en silencio.
 * Ningún campo cambiado en un lado se pierde por un cambio en otro campo
 * del otro lado: eso es lo que un last-write-wins de fila entera sí perdía.
 *
 * El adaptador de red se inyecta (`leer`/`escribir`): en la app serán
 * GET/PATCH PostgREST con el JWT del usuario (la RLS decide); en pruebas,
 * un doble. Sin adaptador o con el flag apagado, no hay red.
 */
(function (global) {
  'use strict';
  const CAMPOS = ['vista', 'densidad', 'tema', 'texto'];
  const VALORES = {
    vista: ['clasica', 'redesign'],
    densidad: ['compact', 'balanced', 'comfortable'],
    tema: ['light', 'dark', 'system'],
    texto: ['small', 'normal', 'large'],
  };
  const DEFECTO = { vista: 'clasica', densidad: 'balanced', tema: 'light', texto: 'normal' };

  /* Normaliza cualquier entrada (localStorage viejo, fila remota, basura)
     a los cuatro campos con valores válidos. Lo inválido cae al defecto,
     igual que parse() en appearance.js. */
  function normaliza(obj) {
    const o = obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : {};
    const out = {};
    for (const campo of CAMPOS) {
      out[campo] = VALORES[campo].includes(o[campo]) ? o[campo] : DEFECTO[campo];
    }
    return out;
  }

  /* Mapeo appearance.js ⇄ fila: mode↔tema, density↔densidad,
     text↔texto, view↔vista. El resto de appearance (acento, atmósfera,
     fuente) NO viaja en Fase 4: es identidad del dispositivo por ahora. */
  function desdeAppearance(prefs) {
    const p = prefs && typeof prefs === 'object' ? prefs : {};
    return normaliza({ vista: p.view, densidad: p.density, tema: p.mode, texto: p.text });
  }
  function haciaAppearance(fila, prefsActuales) {
    const f = normaliza(fila);
    return { ...(prefsActuales || {}), view: f.vista, density: f.densidad, mode: f.tema, text: f.texto };
  }

  function fusiona(base, local, remoto) {
    const b = normaliza(base), l = normaliza(local), r = normaliza(remoto);
    const fusion = {}, conflictos = [];
    for (const campo of CAMPOS) {
      const cambioLocal = l[campo] !== b[campo];
      const cambioRemoto = r[campo] !== b[campo];
      if (cambioLocal && cambioRemoto && l[campo] !== r[campo]) {
        fusion[campo] = l[campo];
        conflictos.push({ campo, local: l[campo], remoto: r[campo], gana: 'local' });
      } else if (cambioLocal) fusion[campo] = l[campo];
      else if (cambioRemoto) fusion[campo] = r[campo];
      else fusion[campo] = b[campo];
    }
    return { fusion, conflictos };
  }

  const iguales = (a, b) => CAMPOS.every(c => normaliza(a)[c] === normaliza(b)[c]);

  /* Una ronda de sync. `estado` = { base, local } de este dispositivo.
     Devuelve { estado, conflictos, escribio } sin mutar la entrada.
     Si leer/escribir fallan, lanza: quien llama decide reintentar; el
     estado local nunca se pisa con un error de red. */
  async function sincroniza(estado, adaptador) {
    if (!adaptador || typeof adaptador.leer !== 'function' || typeof adaptador.escribir !== 'function') {
      throw new Error('preferencias-sync: falta adaptador leer/escribir');
    }
    const base = normaliza(estado && estado.base);
    const local = normaliza(estado && estado.local);
    const remotoCrudo = await adaptador.leer();
    const remoto = remotoCrudo == null ? base : normaliza(remotoCrudo);
    const { fusion, conflictos } = fusiona(base, local, remoto);
    let escribio = false;
    if (!iguales(fusion, remoto)) {
      await adaptador.escribir({ ...fusion });
      escribio = true;
    }
    return { estado: { base: fusion, local: fusion }, conflictos, escribio };
  }

  /* Flag: apagado salvo opt-in explícito en preferencias existentes
     (`settings.meta.syncPreferencias === true`, mismo patrón que el
     espejo de Fase 1). Sin flag no se construye adaptador ni hay red. */
  function activado(settings) {
    return !!(settings && settings.meta && settings.meta.syncPreferencias === true);
  }

  const api = Object.freeze({ CAMPOS, DEFECTO, normaliza, desdeAppearance, haciaAppearance, fusiona, iguales, sincroniza, activado });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (global) global.CabinaPreferenciasSync = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
