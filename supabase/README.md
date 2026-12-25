# supabase/ — esquema versionado (Fase 0)

**Única vía de cambio de esquema: una migración nueva en `migrations/`.**
Nada de tocar tablas a mano en el panel de Supabase: lo que no está en una
migración no existe para el próximo entorno, y una diferencia entre el panel
y el repo es exactamente el tipo de sorpresa que rompe un sábado.

## Reglas

1. **Nombre**: `AAAAMMDDHHMMSS_descripcion.sql`, en orden cronológico. Una
   migración aplicada **nunca se edita**: se corrige con otra migración.
2. **Reaplicable**: la migración nueva tiene que poder correrse dos veces sin
   romperse (`if not exists`, políticas con drop previo, constraints
   envueltas). Se aplica a mano; si falla a la mitad, reintentar tiene que
   ser seguro. `test/db.mjs` aplica la última dos veces y lo exige.
3. **Aditiva primero**: crear antes que leer, leer antes que borrar. Nada se
   borra sin paridad verificada y el sí del dueño.
4. **RLS siempre**: tabla nueva = RLS activada y forzada, cuatro políticas
   `auth.uid() = user_id`, anónimo sin permisos, y su prueba en `pruebas/`
   con el patrón de `aislamiento.sql` (dos usuarios, error final a
   propósito, veredicto en el mensaje).
5. **Rollback escrito** en la propia migración o aquí, antes de aplicar.

## Cómo se prueba y se aplica

1. **Local primero**: `node test/db.mjs` arranca un Postgres local, aplica
   el arnés (`pruebas/arnes-local.sql`) y **todas** las migraciones tal
   cual, y corre las pruebas SQL. Eso demuestra DDL, RLS, triggers y
   constraints. No demuestra que el proyecto real tenga la migración ni
   cómo se comporta PostgREST: eso es Nivel 2 y lo corre el dueño.
2. **Branch/preview de Supabase** cuando haya migración real que ensayar
   contra el stack completo (plan Pro). Sin migración nueva, no hace falta.
3. **Producción**: aplicar la migración en el editor SQL del proyecto,
   correr su prueba de `pruebas/` contra el proyecto y anotar el resultado
   en el PR. Backups: verificar que el backup automático del proyecto está
   activo antes de aplicar; la restauración se prueba una vez en un
   proyecto/branch desechable, no en producción.

## Estado (25 dic 2026)

| Migración | Qué hace | En producción |
|---|---|---|
| `20260930063500_cabina_docs_por_usuario` | `cabina_docs` + RLS | sí |
| `20260930120000_capturas_por_usuario` | bucket `capturas` + políticas | sí |
| `20261007010000_cabina_docs_version_occ` | `version` OCC + trigger sello | sí |
| `20261225120000_trades_relacionales` | Fase 1: espejo `trades` + RLS + índices | **no — espera el sí del dueño** |
| `20261225130000_cuentas_dias_disciplina` | Fase 2: espejos `accounts`/`days`/`lessons`/`ideas` + RLS + índices | **no — espera el sí del dueño** |
| `20261225140000_vistas_analitica` | Fase 3: vistas `equity_diaria`/`expectancy_setup`/`expectancy_hora`/`resumen_mensual`/`cuentas_resumen` (security_invoker) | **no — espera el sí del dueño** |

## Fase 1: espejo de trades

- La app sigue leyendo/escribiendo `cabina_docs`; `public.trades` es un
  espejo aditivo de los documentos `trades/<id>` de tipo futuros.
- Llenado: `node supabase/backfill-trades.mjs` (dry-run por defecto;
  `--apply` escribe; `--fees` si la app tiene autoFees). Idempotente por
  `(user_id, source_path)`. Puerta de la fase: paridad de conteo y PnL al
  centavo contra los documentos, en la data real.
- Rollback: `drop table public.trades; drop function public.trades_sello();`
  No pierde nada: la fuente de verdad nunca dejó de ser `cabina_docs`.

### Doble escritura: diseñada, NO cableada (a propósito)

Cablear el espejo dentro de `nubeDb()` tocaría la cola de escritura con OCC
(conflictos de versión, reintentos, cuarentena por respuesta incompatible):
un fallo del espejo no debe poder bloquear ni corromper la escritura real.
Diseño para cuando se haga, en su propio PR:

- Flag en preferencias existentes, **apagado por defecto**
  (`settings.meta.espejoTrades`), como `autoFees`.
- Tras una escritura de documento `trades/<id>` **confirmada** (PATCH/POST
  con representación devuelta), encolar un upsert a `trades` por
  `(user_id, source_path)` con la misma fila que produce
  `mapeaTrade()` del backfill; tras un DELETE confirmado, borrar la fila.
- El espejo es *best-effort*: si falla, se anota y se sigue; el backfill
  idempotente es la red que repara cualquier hueco. Nunca al revés: la
  escritura del documento no espera ni depende del espejo.
- Antes de encender el flag: migración aplicada, backfill con paridad
  `cuadra=true` en la data real, y una semana de espejo comparado.

## Fase 2: cuentas, días y disciplina

Mapeo real verificado por grep (25 dic 2026), no el supuesto del plan:

| Documento | Tabla | Nota |
|---|---|---|
| `settings/main` `.accounts[]` | `public.accounts` | las cuentas prop no son colección; `source_path = settings/main#accounts/<id>` |
| `days/<fecha>` | `public.days` | checklist/niveles/pre-sesiones viajan en jsonb |
| `journal/<id>` | `public.lessons` | no existe colección lessons: la lección es el campo `lesson` de la entrada de diario |
| `ideas/<id>` | `public.ideas` | campos de IDEA_FIELDS tal cual |

`risk/` y `scenarios/` son escenarios guardados de calculadora, no
cuentas: quedan fuera a propósito.

- Llenado: `node supabase/backfill-fase2.mjs` (dry-run por defecto;
  `--apply` escribe). Idempotente por `(user_id, source_path)`. Puerta de
  la fase: paridad de conteo en las 4 tablas y de suma al centavo en
  `days.resultado` y `accounts.size`, en la data real.
- Prueba: `supabase/pruebas/cuentas-dias.sql` (aislamiento en las 4
  tablas, idempotencia, paridad), cableada en `test/db.mjs`.
- Rollback: `drop table public.accounts, public.days, public.lessons,
  public.ideas;` + sus funciones sello. No pierde nada: la fuente sigue
  siendo `cabina_docs`.
- Doble escritura: mismo diseño que Fase 1, **no cableada**. Flag apagado
  por defecto, espejo best-effort tras escritura confirmada del documento
  (`settings/main` re-espeja sus cuentas; `days/`, `journal/`, `ideas/`
  por ruta), backfill idempotente como red de reparación. Antes de
  encenderla: migración aplicada, backfill con paridad en la data real y
  una semana de espejo comparado.

## Fase 3: lecturas desde tablas + API propia (preparada, sin cambiar la fuente)

- Vistas de sólo lectura sobre los espejos: `equity_diaria` (PnL por día
  civil ET y acumulado), `expectancy_setup`, `expectancy_hora` (hora ET),
  `resumen_mensual` (con rachas de días y reglas rotas de `days`) y
  `cuentas_resumen` (`accounts` ⋈ `trades`). Todas
  `security_invoker = true`: la RLS de las tablas manda para quien
  consulta; anónimo sin permisos. Sólo operaciones cerradas (PnL no
  nulo). Prueba: `supabase/pruebas/vistas.sql` (aislamiento en las 5
  vistas + paridad contra cálculo directo), cableada en `test/db.mjs`.
- Comparador de paridad: `supabase/comparador-paridad.mjs` calcula la
  misma analítica desde documentos y desde filas y exige igualdad al
  centavo. Es la puerta para que la app pase a leer de tablas algún día.
- Edge Functions en `supabase/functions/` (**sin desplegar**):
  `recap-semanal` y `export-agente` devuelven el mismo Markdown de
  «Exportar semana para agente» leyendo `trades`/`days`/`accounts` vía
  PostgREST con el JWT del usuario (la RLS decide; sin clave de
  servicio ni secretos en el repo). Desplegarlas es un paso aparte, con
  el sí del dueño y las migraciones de Fase 1–3 ya aplicadas.
- La app sigue leyendo `cabina_docs`. Rollback de la fase:
  `drop view` de las 5 vistas (documentado en la migración); no pierde
  nada porque las vistas no guardan data.
