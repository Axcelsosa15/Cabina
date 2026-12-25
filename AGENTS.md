# Cabina — reglas para agentes (ahorro de tokens)

Diario/cockpit de trading de futuros en español, GitHub Pages, datos en local
(localStorage `cabina-mnq:v1`, sync Supabase opcional). Identidad crema/verde:
no rediseñar sin que Axcel lo pida.

## Mapa (no explores el repo entero)
- `index.html` (~470 KB) UI + CSS en `<style>` · `app.js` (~1,5 MB) lógica principal
- Módulos sueltos en raíz: `coach.js`, `discipline.js`, `experience.js`,
  `labs.js`, `appearance.js`, `session-state.js`, `semana-export.js`, etc.
- `engine/quant/*.js` motor cuantitativo modular · `test/*.mjs` suites (151)
- `docs/` guías puntuales · `PROTOCOLOS.md` (60 KB) solo si la tarea lo pide

## Nunca leas entero
- `app.js` e `index.html`: grep primero (`grep -n`), lee solo rangos (±40 líneas).
  Archivo de >300 líneas: nunca entero.
- `engine/QuantEngine.bundle.js` es GENERADO por `engine/quant/bundle.mjs`:
  no leer, no editar. Cambios en `engine/quant/*.js` + `npm run bundle`.
- No leas: `README.md`, `package-lock.json`, `node_modules/`, imágenes,
  `og.png`, datos/exportaciones del usuario. Su data personal nunca va a GitHub.

## Cómo trabajar gastando poco
1. Un tema por PR, archivos mínimos. UI: capa CSS al final del último
   `<style>` de `index.html`, reusa clases existentes antes de crear nuevas.
2. No toques cálculos, datos, localStorage ni sync en tareas de UI/UX.
3. Prueba dirigida primero (`node test/<area>.mjs`); `npm run compuerta`
   completa una sola vez al final (~30 min). Rojo conocido preexistente:
   `sesion-carga-nube` — no es tuyo, no lo persigas.
4. Si un comando falla, lee solo las últimas ~40 líneas de salida.
5. Duplicados contra `QuantEngine.bundle.js`: ya están descartados, es el
   bundle generado. No re-investigar.
6. Respuesta final corta: qué cambió, archivos, pruebas y resultado.
   Sin pegar código ni diffs largos.

## Merge
No mergees hasta que los checks estén en verde sobre la cabeza del PR.
Si un check se cuelga >15 min pero las suites locales pasan, dilo y espera
el sí de Axcel.

## Calidad primero (antes que velocidad y que tokens)
Ahorrar tokens nunca justifica bajar el estándar. En conflicto, gana calidad.
1. Verifica antes de afirmar: cada hallazgo se confirma en el código actual
   antes de tocarlo; duplicado no es automáticamente fusionable (compara
   callers y qué resuelve cada nombre).
2. Evidencia, no opinión: UI se mide (capturas 390/1440, controles ≥44px,
   texto ≥11px, sin desborde); lógica se prueba con la suite del área.
3. Alcance honesto en el reporte: qué se leyó, qué se probó, qué quedó sin
   verificar. Nunca inflar. Si algo no se pudo correr, se dice.
4. No rompas lo que funciona: sin tocar cálculos/datos/sync en tareas de UI;
   sin borrar ni debilitar pruebas; sin aflojar seguridad.
5. Regresión = se corrige en la misma tanda y se re-corre la suite afectada;
   si la compuerta destapa algo tuyo, no se entrega hasta dejarlo verde
   (salvo el rojo preexistente ya documentado).
6. Eficiencia con calidad: grep y rangos en vez de archivos enteros, prueba
   dirigida antes que compuerta, una tanda coherente por PR, y reutilizar
   patrones existentes antes de inventar nuevos.
