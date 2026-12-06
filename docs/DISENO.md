# Sistema visual de Cabina — Concepto A / Ledger

## Decisión aprobada · 2026-10-30 · refinada 2026-11-01

La dirección elegida para Cabina es **Concepto A — Minimalista claro**,
elevada como **Cabina Ledger**: mesa operativa institucional.
Prioridad: entrada, corrección, lectura y organización de datos. Una operación
debe ser fácil de registrar sin esconder el riesgo ni los campos importantes.

**Ledger (2026-11-01):** tipografía IBM Plex Sans + IBM Plex Mono (cifras
tabulares), retícula 4/8/12/16/24, paneles con elevación `--sh-1`, cabeceras
de trabajo quietas, botones primaria/secundaria/destructiva diferenciados,
sidebar con rail de 220px y activo por filete interior. Sin glow ni pastillas
decorativas. Claro y oscuro tienen acabado propio. La pantalla de referencia
es **Resumen**; el mismo lenguaje se propaga a paneles, tablas, métricas y
diálogos.

No es una migración de motor ni de base de datos. Se preservan QuantEngine,
Supabase, RLS, importación, sincronización, rutas y contratos de datos.

## Estructura real inspeccionada

La app sigue siendo una SPA estática, con `index.html` para el markup y
los estilos, `app.js` para la interacción, `engine/quant` para cálculos y
`test` para regresión. No requiere introducir React ni un pipeline de build
para cambiar su interfaz.

Navegación principal observada en `index.html`: Cabina, Futuros, Cuentas,
Métricas / Edge, Inversiones, Historial, Playbook, Formas de hacer dinero,
Estudio, Calculadora y Ajustes. Otras vistas pueden ser subpanels o dialogs,
no pestañas de primer nivel; no deben inventarse rutas nuevas sin auditar
los enlaces y el estado actual.

## Tokens efectivos (Concepto A)

| Función | Token | Valor |
|---|---|---|
| Fondo | `--bg` | `#F3F5F8` |
| Superficie | `--surface` | `#FFFFFF` |
| Superficie secundaria | `--surface-2` | `#F7F9FC` |
| Borde | `--line` | `#DDE3EC` |
| Borde de input editable | `--control-border` | `#8492A6` |
| Borde de contenedor secundario | `--line-strong` | `#C5CEDB` |
| Texto principal | `--text` | `#121A26` |
| Texto secundario | `--muted` | `#4A5568` |
| Focus y acción primaria | `--accent` | `#1D4ED8` |
| Profit | `--positive` | `#166534` |
| Loss y error | `--negative` | `#B42318` |
| Warning | `--warning` | `#92400E` |
| Read-only | `--control-readonly` | `#F1F5F9` |

**Color comunica información**: azul para acciones y foco, verde para profit,
rojo para loss/errores, ámbar para advertencias. No usar fondo verde o rojo en
formularios completos. Los datos financieros deben mostrar signo y unidades,
no depender solo del color.

## Ajuste cromático transversal · 2026-10-30

El campo editable no comparte el borde decorativo de los paneles: en claro,
`--control-border: #8492A6` da ~3.16:1 de contraste contra el input blanco;
`--line-strong` se conserva para contenedores. En oscuro se emplean
`--control-bg: #111A24` y `--control-border: #596B80` (~3.21:1).

El contrato de color se aplica a las entradas de texto, email, password,
fecha/hora, número, búsqueda, select y textarea, también a campos insertados
dinámicamente. `--control-focus-bg`, `--control-hover`,
`--control-readonly`, `--control-disabled`, `--control-placeholder` y
`--control-error` describen estados diferentes sin reutilizar colores de P&L
para el fondo del campo. Los selects y opciones respetan `color-scheme`
claro/oscuro; los colores de enfoque, checkbox y rango respetan el accent
configurado. La validación en rojo mantiene un significado independiente.

Los inputs internos de la paleta de comandos y del buscador de Estudio
conservan fondo transparente porque su contenedor ya tiene borde; file, color,
range, checkbox y radio no heredan las cajas de texto. El autocompletado de
WebKit usa superficie y texto coherentes con el tema seleccionado.

`test/data-entry-ui.mjs` comprueba colores computados con Chromium en dos
resoluciones y dos temas, con color violeta en móvil, campos reales, selects
nativos, lectura, bloqueo, validación y foco. No hay migraciones ni
modificaciones de persistencia. Las comprobaciones de navegador reales deben
pasar antes de llamar este trabajo verificado.

## Contrato visual de data entry (primer incremento)

Se cambió el contrato visual DENTRO del bloque de tema claro existente de
`index.html`; no se añadió un sexto bloque `<style>`. Incluye:

- Inputs, selects y textareas con superficie blanca, borde neutro y radios compartidos.
- Foco visible azul y anillo de foco para navegación con teclado.
- `aria-invalid="true"`: borde rojo visible, sin depender de un placeholder.
- `readonly`: superficie gris diferente de un control editable.
- `disabled`: tratamiento separado del readonly, sin ocultar el texto por opacidad.
- Labels persistentes de formularios `.ed .fld` y de Estudio.
- Inputs numéricos con tipografía monoespaciada y cifras tabulares.
- Móvil: tamaño mínimo de control de 44px y fuente de 16px.
- `test/data-entry-ui.mjs` verifica colores **computados** en Chromium, no
  que un código hexadecimal exista en el fichero.

Este PR es el primer incremento. No implica que todos los diálogos, campos
dinámicos o flujos del producto hayan sido auditados y rediseñados.

## Apariencia configurable (Concepto A + original oscuro)

En Ajustes → Apariencia se puede escoger **Claro (Concepto A)**, **Oscuro clásico**
(la capa histórica de Cabina) o **Automático** (preferencia del sistema).
El color principal admite azul, verde azulado, violeta y selector personalizado.
Profit, loss y warning conservan sus significados semánticos; no se recolorean
arbitrariamente.

**Por qué ya no debe aparecer un tema primero y otro después:** el archivo
`appearance.js` se carga sincronamente en `<head>`, antes de cualquier
`<style>`, y lee exclusivamente la preferencia de apariencia guardada bajo
`cabina-appearance:v1` en localStorage. El HTML tiene todas sus cinco hojas
`<style>` en el `<head>`, no después de `app.js`. El tema claro se activa
mediante CSS `@scope (html:not([data-cabina-theme="dark"]))`: la antigua
capa oscura vuelve a estar disponible en vez de ser tapada por cientos de
`!important` blancos. Los tokens de Concepto A están guardados con selector
`:root:not([data-cabina-theme="dark"])`.

El bootstrap permite cambiar tema sin recargar, sigue cambios de preferencia
del dispositivo cuando está en automático y sincroniza la preferencia entre
pestañas del mismo origen. Si localStorage está bloqueado, la apariencia
se aplica en la pestaña actual y el panel informa que no pudo persistir.

`appearance.js` no carga datos de trading ni hace fetch. Se publica junto
a `app.js` y está en la lista de recursos offline del service worker.
El selector personalizado ajusta el color para mantener al menos 4.5:1
respecto a la superficie principal, sin sustituir los colores de riesgo.

**Pruebas:** `test/apariencia.mjs` ejecuta Chromium, verifica tema elegido
antes de DOMContentLoaded, oscuridad real, cambio a claro, color personalizado,
persistencia y modo sistema en mobile. `test/seguridad.mjs` comprueba que
sólo se cargan los dos scripts confiables (bootstrap primero y app después).
No declarar PASS antes de ejecutar CI.

### Compatibilidad

`@scope` exige navegador actualizado (Chromium, Firefox o Safari con soporte
de CSS Scope). En navegadores anteriores, la capa oscura base continúa siendo
una alternativa legible, pero la presentación clara puede ser limitada.
No sustituir CSS Scope por otra cascada de !important sin medirla.

## Deuda técnica identificada (no ocultar)

El tema histórico oscuro se definió en el bloque base de CSS y un tema claro
posterior aplicó valores con `!important`. Durante 2026 se superpusieron
propuestas visuales; una paleta descartada de PR #75 añadió CSS que no llegaba
a pintar. Por eso `test/diseno-sistema.mjs` limita el HTML a cinco bloques
`<style>`, en vez de permitir que cada rediseño agregue otro tema encima.

**Pendiente de arquitectura:** migrar gradualmente los tokens claros a la
fuente principal y eliminar overrides redundantes con pruebas visuales; no
hacerlo a ciegas porque reglas antiguas de cuentas, Estudio y las tablas aún
dependen de ese CSS. La fase actual modifica el contrato efectivo dentro del
bloque existente y no introduce una pila de frameworks, hacks ni nuevas tablas.

La documentación `docs/ARCHITECTURE.md` menciona código inline antiguo;
el `index.html` actual carga `./app.js`. El código vigente prevalece.

## Excepción declarada · el padding del tile · 2026-12-05

El tile tiene DOS valores de padding, y es deliberado:

| Dónde vive el tile | Padding |
|---|---|
| Dentro de un grupo de métricas (`.metric-overview` / `.metric-grid`) | 18/18 |
| Fuera de uno (p. ej. la tira de rachas, `#ftStreaks`) | 12/16 |
| Cualquiera, a ≤700 px | 12/14 |

`index.html:3839` es una regla con contexto, no un desajuste heredado, y usa
`--panel-space`, así que el tile de métricas sigue la densidad que el usuario
elige. Se decidió conservando los dos valores tras capturar las dos opciones
con `herramientas/capturas-tile.mjs`: unificar a 12/16 apretaba las tarjetas sin
ganar nada —el bloque de métricas de Operaciones bajaba de 910 a 838 px— y
medido con `checkVisibility()` **no hay ninguna pantalla donde los dos valores
se vean juntos**: los 13 tiles de Operaciones y los 10 de Inversiones son todos
de grupo de métricas.

`test/sistema.mjs` no lo trata como una excepción con dos valores, que apagaría
su invariante: son **dos primitivas** con un selector cada una, igual que los
calendarios se excluyen del cuerpo de panel por su contenedor. Y mide además
las instancias OCULTAS en un cubo aparte, porque el PR 1-A partió este padding
en dos y la prueba salió verde: los 23 tiles afectados vivían detrás de un
pliegue, y `offsetParent` los contaba como visibles.

## Comp puertas de aceptación

Ningún cambio pasa a `main` si hay un FAIL de CI. El informe de cada PR debe
distinguir PASS (ejecutado), FAIL (falló) y BLOCKED (no pudo comprobarse).
Verificar especialmente el registro y edición de trades, cuentas múltiples,
importación de CSV, persistencia, conflictos de sincronización y permiso RLS.
Una diferencia visual no justifica cambiar contratos o estadísticas.

Merge y despliegue requieren autorización explícita adicional.
