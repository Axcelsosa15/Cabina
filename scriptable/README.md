# Widgets de Cabina para Scriptable (iOS)

Cuatro widgets que leen tu snapshot de Cabina desde Supabase y lo muestran
sin abrir la app. Diseño oscuro cálido: fondo `#14100c`, ámbar `#f59e0b`,
texto crema. Tocar cualquier widget abre
<https://axcelsosa15.github.io/Cabina/#cabina>.

| Archivo | Tamaño | Qué muestra |
| --- | --- | --- |
| `CabinaRiesgoWidget.js` | Mediano (pantalla de inicio) | Riesgo restante del día, P&L de hoy, límite diario, barra de riesgo disponible y riesgo sugerido para el siguiente trade con su porqué. Si el riesgo se agotó, lo dice en rojo. |
| `CabinaSesionWidget.js` | Mediano (pantalla de inicio) | Próxima kill zone, P&L de hoy, progreso del checklist pre-sesión y racha de pérdidas con el siguiente paso. |
| `CabinaBloqueoWidget.js` | Rectangular (pantalla de bloqueo) | Estado en una palabra — `PUEDES OPERAR`, `CHECKLIST 3/5`, `CUIDADO` o `BLOQUEADO` — con riesgo restante, riesgo sugerido y P&L. |
| `CabinaCuentasWidget.js` | Mediano (pantalla de inicio) | Tus cuentas priorizadas (hasta 4), en orden: la 1 es la que toca operar. Muestra estado/motivo y riesgo restante o P&L por cuenta. |

**Frescura:** el snapshot es de un día civil ET. Si su fecha no es hoy,
los cuatro widgets muestran «Sin datos de hoy» con la fecha del último
snapshot y la acción (abrir Cabina), en vez de pintar cifras de otro día
como si fueran de hoy. Si es de hoy, los medianos enseñan su edad
(«Actualizado hace X min», desde la hora de publicación). El de Sesión
enseña además la cuenta atrás de la próxima kill zone («8:30 ET · en
42 min»).

Si un dato no viene en el snapshot, el widget muestra `—` en su lugar; no
inventa números. Si algo falla (sin configurar, token vencido, sin
internet), el widget muestra el error en lenguaje claro, sin exponer tu
token ni tus claves.

## Cómo funcionan

Cada script hace un `POST` a la RPC de Supabase
`/rest/v1/rpc/cabina_snapshot_con_token` con `{ p_token }` en el cuerpo y
la anon key en las cabeceras `apikey` y `Authorization: Bearer …`. La RPC
devuelve el snapshot (`pnlHoy`, `limiteDiario`, `riesgoRestante`,
`riesgoSugerido`, `porque`, `rachaPerdidas`, `checklist`,
`cuentasPriorizadas`, `proximaKillZone`, `fecha`) y el widget lo pinta.
Cada archivo es autónomo: no importa nada de los otros.

## Instalación

1. Instala **Scriptable** desde la App Store (gratis).
2. En Cabina, genera tu **token de widget** (es personal: quien lo tenga
   puede leer tu snapshot).
3. Por cada widget que quieras:
   1. En Scriptable toca **+** para crear un script nuevo.
   2. Pega el contenido completo del archivo `.js` correspondiente.
   3. Ponle el mismo nombre del archivo (p. ej. `CabinaRiesgoWidget`).
   4. Arriba del script, rellena las tres constantes:
      - `SUPABASE_URL`: la URL de tu proyecto, p. ej.
        `https://abcdefgh.supabase.co`
      - `SUPABASE_ANON_KEY`: la clave **anon/pública** de tu proyecto
        Supabase (Project Settings → API). Nunca uses la `service_role`.
      - `TOKEN_WIDGET`: el token que generaste en Cabina.
   5. Toca ▶ para ejecutarlo una vez dentro de Scriptable y comprobar que
      se ve tu dato (o un error legible si falta algo).
4. Agrega el widget a la pantalla:
   - **Medianos** (Riesgo, Sesión, Cuentas): mantén presionada la pantalla
     de inicio → **+** → **Scriptable** → tamaño mediano → **Añadir widget**.
     Luego mantén presionado el widget → **Editar widget** → en **Script**
     elige el script correspondiente. Deja «Al tocar» en «Ejecutar script»
     o en su valor por defecto: el tap abre Cabina igualmente.
   - **Rectangular** (Bloqueo): mantén presionada la pantalla de bloqueo →
     **Personalizar** → toca el área de widgets bajo la hora → **Scriptable**
     → elige el tamaño rectangular → toca el widget agregado y selecciona
     `CabinaBloqueoWidget` como script.

## Refresco: lo decide iOS

Los widgets **no se actualizan en tiempo real**. Cada script sugiere a iOS
refrescar a los ~15 minutos (`refreshAfterDate`), pero **el sistema decide
cuándo refrescar de verdad** según batería, uso del teléfono y cuántos
widgets tienes: en la práctica puede tardar 15–60 minutos o más, y iOS
puede pausar los refrescos si casi no miras el widget. Para el dato exacto
antes de operar, toca el widget y mira Cabina directamente.

## Seguridad

- El `TOKEN_WIDGET` es un secreto personal. No compartas el script ya
  relleno, ni lo subas a GitHub ni a ningún repo: comparte solo la plantilla
  con los placeholders.
- La `SUPABASE_ANON_KEY` es la clave pública del proyecto; aun así, trátala
  con el mismo cuidado y jamás pongas la clave `service_role` en un widget.
- Si sospechas que tu token se filtró, revócalo/regeneralo en Cabina y pega
  el nuevo en cada script.

## Problemas frecuentes

- **«Falta configurar TOKEN_WIDGET…»** — aún tienes el placeholder
  `PEGA_AQUI_TU_TOKEN_WIDGET`; pega tu token real.
- **«Token no válido o vencido…»** — genera un token nuevo en Cabina y
  actualiza la constante en los scripts que uses.
- **«Sin conexión con Cabina…»** — revisa tu internet; el widget se
  recuperará en el próximo refresco que iOS permita.
- **Se ve `—` en algún campo** — ese dato no vino en el snapshot de hoy
  (p. ej. sin checklist registrado o sin kill zone próxima). No es un error.
- **El widget de bloqueo se ve de un solo color** — iOS tiñe los widgets de
  la pantalla de bloqueo; por eso el estado va también en texto
  (`BLOQUEADO`, `PUEDES OPERAR`, …), no solo en color.
