# Dinámicas de sesión: widgets + avisos push

Estado: **backend activado el 25 dic 2026** con el sí del dueño (migración
aplicada, función `sesion-push` desplegada y reloj pg_cron verificado en
su Supabase). La app publica el snapshot desde `dinamicas-ui.js` (al
montar, al volver a la app y cada 5 minutos, con la sesión de Cabina) y
llama al modo `cruces` tras publicar. Pendiente solo del dueño: los
secretos VAPID (paso 2–3) para que los avisos salgan.

## Qué es

Tres piezas que cuelgan del mismo resumen de sesión:

1. **Snapshot** (`cabina_snapshot`): la app publica una fila por usuario
   con el resumen del día. Es un resumen republicable, no la fuente de
   verdad: `cabina_docs`/localStorage siguen mandando.
2. **Widgets** (Scriptable): leen el snapshot con un token de solo
   lectura (`cabina_tokens` + RPC `cabina_snapshot_con_token`), sin
   sesión de Supabase en el widget.
3. **Avisos push** (`cabina_push_subscriptions` + Edge Function
   `sesion-push`): Web Push VAPID con reglas de sesión y anti-spam.

Archivos: `supabase/migrations/20261225160000_dinamicas_sesion.sql`,
`supabase/functions/sesion-push/index.ts`,
`supabase/functions/sesion-push/reglas.js` (lógica pura, sin red).

## Contrato del snapshot

La app hace upsert en `cabina_snapshot` (su propia fila, RLS
`auth.uid() = user_id`) con este jsonb. `fecha` es el día civil ET;
`updated_at` lo sella la base, no el cliente.

```json
{
  "fecha": "2026-12-25",
  "pnlHoy": -320,
  "limiteDiario": 500,
  "checklist": { "done": 3, "total": 5 },
  "estado": "activa",
  "noticias": [{ "hora": "08:30", "titulo": "CPI", "impacto": "alto" }]
}
```

- `pnlHoy`: PnL del día (negativo = pérdida). `limiteDiario`: pérdida
  máxima del día, en positivo. Sin ambos, las reglas de límite no
  disparan (nunca inventan cifras).
- `estado`: `preparacion | activa | pausa | limite | cerrada`.
- `noticias[].hora`: hora ET `HH:MM` de hoy.
- Snapshot de otro día = inerte: ni el reloj ni los cruces disparan con
  datos viejos. Conviene republicar al abrir la app y tras cada cambio
  relevante (trade cerrado, checklist, cierre de sesión), y llamar al
  modo `cruces` tras publicar.

## Reglas y anti-spam

| Regla | Cuándo | Modo |
|---|---|---|
| `limite-80` | pérdida del día ≥ 80 % del límite diario | `cruces` (+ `reloj` de red) |
| `limite-100` | pérdida ≥ 100 % del límite | `cruces` (+ `reloj` de red) |
| `killzone-<id>` | al abrir Londres 2:00, Nueva York 7:00, cierre de Londres 10:00, tarde 13:30 ET — **solo** si el checklist está incompleto o hay noticia en ≤ 60 min | `reloj` |
| `noticia-<hora>-<slug>` | faltan ≤ 15 min para una noticia del snapshot | `reloj` |
| `cierre` | 4:00–5:00 PM ET y la sesión no está `cerrada` | `reloj` |

Anti-spam, en la función y en la base a la vez:

- **Cupo: 3 avisos por usuario y día ET**, por prioridad
  (`limite-100` > `limite-80` > `noticia` > `killzone` > `cierre`).
- **Dedupe**: clave primaria `(user_id, regla, fecha)` en
  `cabina_notificaciones_enviadas`; se registra antes de enviar, así
  llamadas simultáneas no duplican. Cada killzone y cada noticia es su
  propia regla, pero el cupo de 3 manda sobre el conjunto.
- **Silencio fuera de 2:00 AM–5:00 PM ET**, salvo `limite-100`, que es
  el aviso que no puede esperar a mañana.
- **Interruptores por aparato**: `cabina_push_subscriptions.reglas`
  jsonb, p. ej. `{"killzone": false}` apaga todas las killzones en ese
  aparato. Sin clave = encendida (defectos en `reglas.js`).
- Suscripciones muertas (404/410 del servicio push) se borran solas.
- El modo `prueba` ignora reglas, silencio y cupo: lo pide el dueño con
  un toque explícito.

## Seguridad

- Las 4 tablas: RLS activada y forzada, políticas `auth.uid() = user_id`,
  anónimo sin permisos de tabla. `cabina_notificaciones_enviadas` es de
  solo lectura para el cliente; escribe únicamente la función con
  service_role.
- `cabina_tokens` guarda **solo el sha256 hex** del token (la constraint
  rechaza cualquier otra cosa, incluido el token en claro). Revocar =
  `update cabina_tokens set revoked_at = now() where id = …` (el grant de
  update del cliente cubre solo esa columna).
- La RPC `cabina_snapshot_con_token(p_token)` es `security definer`,
  compara `encode(digest(p_token,'sha256'),'hex')` contra tokens
  vigentes y devuelve **solo el snapshot** del dueño: nunca `user_id`,
  nunca otra fila. Token inválido/revocado = `null`, sin distinguir.
  Ejecutable por `anon` porque el widget no tiene sesión: la credencial
  es el token, así que necesita entropía de verdad (≥ 32 bytes
  aleatorios, generado en el cliente, mostrado una sola vez).
- La función: la plataforma verifica el JWT (`verify_jwt` por defecto,
  **no** desplegar con `--no-verify-jwt`); además exige `sub == user_id`
  o rol `service_role`, y el modo `reloj` es solo `service_role`. CORS
  en todas las respuestas, errores incluidos.
- Secretos VAPID validados con errores precisos y sin valores: si falta
  alguno, `503 {"error":"faltan-secretos-vapid","faltan":[…]}` con los
  nombres; si están pero no sirven, `500 {"error":"vapid-invalido",
  "campo":"…"}`. Ninguna respuesta incluye contenido de secretos.

## Activación exacta (con el sí del dueño, en este orden)

### 1. Aplicar la migración

Con el sí explícito del dueño y el backup automático del proyecto
verificado activo: pegar
`supabase/migrations/20261225160000_dinamicas_sesion.sql` en el editor
SQL del proyecto Supabase y ejecutarla. Es aditiva y reaplicable: si
falla a la mitad, reintentar es seguro. Después, comprobar en el panel
que las 4 tablas existen con RLS forzada y que la RPC aparece en
Database → Functions. Rollback: está escrito al inicio de la migración;
no pierde data de trading.

### 2. Generar las claves VAPID en la propia Cabina

En Cabina: **Ajustes → tarjeta «Dinámicas» → sección «Llaves VAPID ·
avisos push» → «Generar llaves»**. El par se genera en el aparato con
WebCrypto (ECDSA P-256) y la propia sección comprueba el formato antes
de enseñarlo: la pública queda rellenada en su campo (65 bytes en
base64url, 87 caracteres) y la privada (32 bytes en base64url) se
muestra **una sola vez** en la misma sección, con botones de copiar y
de mostrar/ocultar. La privada no se guarda en Cabina ni en ningún
archivo: vive solo en esa pantalla hasta que recargas; si la pierdes,
genera otro par y repite los pasos 2–4.

La pública también va en el cliente (es pública: el navegador la usa
para suscribirse). La privada va **directo** de esa sección al paso 3 y
a ningún otro sitio: ni chat, ni repo, ni captura. Si se filtra, se
genera otro par y se repiten los pasos 2–4 (las suscripciones existentes
quedan inválidas y hay que reactivar los avisos en cada aparato).

Alternativa, solo si el generador no estuviera disponible: el mismo par
desde la consola del navegador (una página https cualquiera):

```js
const par = await crypto.subtle.generateKey(
  { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
const pub = new Uint8Array(await crypto.subtle.exportKey("raw", par.publicKey));
const jwk = await crypto.subtle.exportKey("jwk", par.privateKey);
const b64url = (bytes) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
console.log("VAPID_PUBLIC_KEY =", b64url(pub));       // 65 bytes → 87 caracteres
console.log("VAPID_PRIVATE_KEY =", jwk.d);            // ya viene en base64url
```

### 3. Crear los secretos

Supabase → Edge Functions → Secrets, tres secretos:

- `VAPID_PUBLIC_KEY` — la del paso 2.
- `VAPID_PRIVATE_KEY` — la del paso 2.
- `VAPID_SUBJECT` — `mailto:` con un correo del dueño (o una URL https).

`SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` los inyecta la plataforma;
no se crean a mano.

### 4. Desplegar la función

```bash
supabase functions deploy sesion-push
```

Sin `--no-verify-jwt`: la verificación de JWT de la plataforma es parte
del diseño. Verificación inmediata: desde la app (con sesión), activar
los avisos en un aparato —eso crea la fila en
`cabina_push_subscriptions`— y pulsar «Enviar prueba»
(`{"modo":"prueba","user_id":"<propio>"}`). Debe llegar la notificación.
Si responde `faltan-secretos-vapid`, el campo `faltan` dice exactamente
qué secreto no está; si `vapid-invalido`, qué campo no sirve.

### 5. Reloj con pg_cron (opcional, recomendado)

Sin reloj solo funcionan `prueba` y `cruces` (límite). Killzones,
noticias y cierre necesitan que alguien llame al modo `reloj` cada
5 minutos. Con las extensiones `pg_cron` y `pg_net` activadas en el
proyecto y la service role key guardada en Vault (**nunca** escrita en
el SQL del repo):

```sql
-- Una vez, en el editor SQL (sustituir el valor en el momento, no
-- guardarlo en ningún archivo):
select vault.create_secret('<service-role-key>', 'sesion_push_key');

select cron.schedule(
  'sesion-push-reloj',
  '*/5 * * * *',
  $$
  select net.http_post(
    url := 'https://<proyecto>.supabase.co/functions/v1/sesion-push',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets
        where name = 'sesion_push_key')),
    body := '{"modo":"reloj"}'::jsonb);
  $$);
```

El cron corre en UTC y cada 5 minutos todo el día a propósito: la
ventana ET, el silencio y el dedupe los decide la función, así el
horario de verano no rompe nada. Para apagarlo:
`select cron.unschedule('sesion-push-reloj');`

### 6. Widget de Scriptable (opcional)

1. En la app, crear un token de widget: el cliente genera ≥ 32 bytes
   aleatorios (base64url), calcula su sha256 hex, inserta **solo el
   hash** en `cabina_tokens` y muestra el token una sola vez.
2. En Scriptable, guardar el token en el llavero
   (`Keychain.set("cabina-token", "…")`), nunca en el script si el
   script se comparte o se respalda fuera del teléfono.
3. El widget llama a la RPC con la clave pública (anon) del proyecto:

```js
const req = new Request(
  "https://<proyecto>.supabase.co/rest/v1/rpc/cabina_snapshot_con_token");
req.method = "POST";
req.headers = {
  "apikey": "<clave-anon-publica>",
  "Authorization": "Bearer <clave-anon-publica>",
  "Content-Type": "application/json",
};
req.body = JSON.stringify({ p_token: Keychain.get("cabina-token") });
const snapshot = await req.loadJSON(); // objeto del contrato, o null
```

`null` = token revocado/desconocido o aún sin snapshot publicado: el
widget debe decirlo así, no mostrar cifras viejas como si fueran de hoy
(comprobar también `snapshot.fecha` contra hoy ET antes de pintar PnL).
