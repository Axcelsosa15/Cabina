// Edge Function `sesion-push`: avisos de sesión por Web Push (VAPID).
// Reglas puras y anti-spam en ./reglas.js; contrato y activación en
// docs/DINAMICAS.md. Preparada, NO desplegada: desplegarla y aplicar la
// migración 20261225160000 esperan el sí del dueño.
//
// Modos (POST JSON):
//   { "modo": "prueba", "user_id": "…" } — botón «Enviar prueba» de la
//                                          app. Ignora reglas y anti-spam:
//                                          es un toque explícito del dueño.
//   { "modo": "cruces", "user_id": "…" } — la app lo llama tras publicar
//                                          el snapshot; evalúa limite-80/100.
//   { "modo": "reloj" }                  — pg_cron cada 5 min con la
//                                          service role key; killzones,
//                                          noticias, cierre y límite como
//                                          red de seguridad, para todos
//                                          los usuarios con snapshot.
//
// Autorización: la plataforma verifica el JWT (verify_jwt por defecto al
// desplegar; NO desplegar con --no-verify-jwt). Aquí además se exige que
// el `sub` del token sea el propio user_id, o que el rol sea
// service_role. El modo reloj es solo service_role.
//
// Secretos (Supabase → Edge Functions → Secrets):
//   VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (mailto: o https:)
// SUPABASE_URL y SUPABASE_SERVICE_ROLE_KEY los inyecta la plataforma.
// La clave privada VAPID jamás va en el repo, en el cliente ni en un chat.

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import {
  ahoraET,
  enSilencio,
  MAX_POR_DIA,
  ordenarPorPrioridad,
  reglaEncendida,
  reglasLimite,
  reglasReloj,
} from "./reglas.js";

type Suscripcion = {
  id: string;
  endpoint: string;
  p256dh: string;
  auth: string;
  zona_horaria: string | null;
  reglas: Record<string, boolean> | null;
};

type Candidata = { regla: string; body: string };

/* CORS en TODAS las respuestas, errores incluidos: sin esto el navegador
   de la PWA no puede ni leer el error, y el fallo se ve como «no pasa
   nada». El origen es * porque la autorización la lleva el JWT, no la
   cookie: no hay credenciales ambientales que filtrar. */
const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Max-Age": "86400",
};

function json(cuerpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(cuerpo), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

function supabaseAdmin() {
  return createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );
}

/** Quién llama, según el JWT ya verificado por la plataforma. Solo se
 *  lee el payload: la firma la comprobó la plataforma antes de llegar. */
function llamante(req: Request): { sub: string | null; role: string | null } {
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  try {
    const payload = JSON.parse(
      atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return { sub: payload.sub ?? null, role: payload.role ?? null };
  } catch {
    return { sub: null, role: null };
  }
}

const b64urlBytes = (s: string): number => {
  try {
    const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
    return atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4)).length;
  } catch {
    return -1;
  }
};

/**
 * Valida los secretos VAPID con errores precisos y sin valores:
 *  - falta alguno → { error: "faltan-secretos-vapid", faltan: [...] } 503
 *    (nombres de variables, nunca contenido).
 *  - están pero no sirven (subject sin mailto:/https:, clave pública que
 *    no decodifica a 65 bytes, privada que no decodifica a 32, o
 *    web-push los rechaza) → { error: "vapid-invalido", campo } 500.
 */
function configurarVapid(): Response | null {
  const valores: Record<string, string | undefined> = {
    VAPID_PUBLIC_KEY: Deno.env.get("VAPID_PUBLIC_KEY")?.trim(),
    VAPID_PRIVATE_KEY: Deno.env.get("VAPID_PRIVATE_KEY")?.trim(),
    VAPID_SUBJECT: Deno.env.get("VAPID_SUBJECT")?.trim(),
  };
  const faltan = Object.keys(valores).filter((k) => !valores[k]);
  if (faltan.length) {
    return json({ error: "faltan-secretos-vapid", faltan, enviadas: 0 }, 503);
  }
  const { VAPID_PUBLIC_KEY: publica, VAPID_PRIVATE_KEY: privada, VAPID_SUBJECT: subject } =
    valores as Record<string, string>;
  if (!/^(mailto:|https:\/\/)/.test(subject)) {
    return json({ error: "vapid-invalido", campo: "VAPID_SUBJECT", enviadas: 0 }, 500);
  }
  if (b64urlBytes(publica) !== 65) {
    return json({ error: "vapid-invalido", campo: "VAPID_PUBLIC_KEY", enviadas: 0 }, 500);
  }
  if (b64urlBytes(privada) !== 32) {
    return json({ error: "vapid-invalido", campo: "VAPID_PRIVATE_KEY", enviadas: 0 }, 500);
  }
  try {
    webpush.setVapidDetails(subject, publica, privada);
  } catch {
    return json({ error: "vapid-invalido", campo: "VAPID", enviadas: 0 }, 500);
  }
  return null;
}

/** Envía a las suscripciones con la regla encendida; borra las muertas
 *  (404/410 = el navegador ya no existe en ese endpoint). */
async function enviar(
  supabase: ReturnType<typeof supabaseAdmin>,
  subs: Suscripcion[],
  candidata: Candidata,
  fecha: string,
): Promise<number> {
  let enviadas = 0;
  for (const sub of subs) {
    if (!reglaEncendida(sub.reglas, candidata.regla)) continue;
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        JSON.stringify({
          title: "Cabina · sesión",
          body: candidata.body,
          tag: `sesion-${fecha}-${candidata.regla}`,
          url: "./",
          regla: candidata.regla,
        }),
        { TTL: 60 * 60 },
      );
      enviadas += 1;
    } catch (error) {
      const status = (error as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        await supabase.from("cabina_push_subscriptions").delete().eq("id", sub.id);
      }
    }
  }
  return enviadas;
}

/**
 * Evalúa candidatas para un usuario con el anti-spam completo:
 *  - silencio fuera de 2:00 AM–5:00 PM ET, salvo limite-100;
 *  - cupo de MAX_POR_DIA (3) por día ET, por prioridad;
 *  - dedupe por la clave primaria de cabina_notificaciones_enviadas:
 *    se registra ANTES de enviar, así dos llamadas simultáneas no
 *    duplican (la segunda choca con la PK y se descarta).
 * Sin ningún aparato con la regla encendida no se gasta cupo ni se
 * registra: si mañana la enciende, el aviso de mañana sí sale.
 */
async function evaluar(
  supabase: ReturnType<typeof supabaseAdmin>,
  userId: string,
  candidatas: Candidata[],
  ahora: { fecha: string; minutos: number },
): Promise<number> {
  const vivas = candidatas.filter((c) => !enSilencio(ahora.minutos, c.regla));
  if (!vivas.length) return 0;

  const { data: subs } = await supabase
    .from("cabina_push_subscriptions")
    .select("id, endpoint, p256dh, auth, zona_horaria, reglas")
    .eq("user_id", userId);
  if (!subs?.length) return 0;

  const { count } = await supabase
    .from("cabina_notificaciones_enviadas")
    .select("*", { count: "exact", head: true })
    .eq("user_id", userId)
    .eq("fecha", ahora.fecha);
  const cupo = MAX_POR_DIA - (count ?? 0);
  if (cupo <= 0) return 0;

  let enviadas = 0;
  for (const candidata of ordenarPorPrioridad(vivas, cupo)) {
    if (!subs.some((sub: Suscripcion) => reglaEncendida(sub.reglas, candidata.regla))) {
      continue;
    }
    const { error } = await supabase
      .from("cabina_notificaciones_enviadas")
      .insert({ user_id: userId, regla: candidata.regla, fecha: ahora.fecha });
    if (error) continue; // ya se mandó hoy (o carrera perdida): no repetir
    enviadas += await enviar(supabase, subs as Suscripcion[], candidata, ahora.fecha);
  }
  return enviadas;
}

async function snapshotDe(
  supabase: ReturnType<typeof supabaseAdmin>,
  userId: string,
): Promise<Record<string, unknown> | null> {
  const { data } = await supabase
    .from("cabina_snapshot")
    .select("snapshot")
    .eq("user_id", userId)
    .maybeSingle();
  return (data?.snapshot as Record<string, unknown>) ?? null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (req.method !== "POST") return json({ error: "solo-post" }, 405);

  const { modo, user_id: userId } = await req.json().catch(() => ({}));
  const quien = llamante(req);
  const esServicio = quien.role === "service_role";

  const errorVapid = configurarVapid();
  if (errorVapid) return errorVapid;
  if (!Deno.env.get("SUPABASE_URL") || !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")) {
    return json({ error: "faltan-secretos-plataforma", enviadas: 0 }, 503);
  }
  const supabase = supabaseAdmin();
  const ahora = ahoraET();

  if (modo === "prueba" || modo === "cruces") {
    if (!userId || (!esServicio && quien.sub !== userId)) {
      return json({ error: "no-autorizado", enviadas: 0 }, 403);
    }
    if (modo === "prueba") {
      const { data: subs } = await supabase
        .from("cabina_push_subscriptions")
        .select("id, endpoint, p256dh, auth, zona_horaria, reglas")
        .eq("user_id", userId);
      if (!subs?.length) return json({ enviadas: 0, error: "sin-suscripcion" });
      // La prueba ignora reglas, silencio y cupo: la pidió el dueño.
      let enviadas = 0;
      for (const sub of subs as Suscripcion[]) {
        try {
          await webpush.sendNotification(
            { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
            JSON.stringify({
              title: "Cabina · prueba",
              body: "Así se verá tu aviso de sesión. Todo funciona.",
              tag: `sesion-${ahora.fecha}-prueba`,
              url: "./",
              regla: "prueba",
            }),
          );
          enviadas += 1;
        } catch (error) {
          const status = (error as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await supabase.from("cabina_push_subscriptions").delete().eq("id", sub.id);
          }
        }
      }
      return json({ enviadas });
    }
    const snapshot = await snapshotDe(supabase, userId);
    if (!snapshot) return json({ enviadas: 0 });
    const enviadas = await evaluar(
      supabase,
      userId,
      reglasLimite(snapshot, ahora.fecha),
      ahora,
    );
    return json({ enviadas });
  }

  if (modo === "reloj") {
    if (!esServicio) return json({ error: "no-autorizado", enviadas: 0 }, 403);
    const { data: filas } = await supabase
      .from("cabina_snapshot")
      .select("user_id, snapshot");
    let enviadas = 0;
    for (const fila of filas ?? []) {
      const candidatas = [
        ...reglasLimite(fila.snapshot, ahora.fecha),
        ...reglasReloj(fila.snapshot, ahora),
      ];
      enviadas += await evaluar(supabase, fila.user_id, candidatas, ahora);
    }
    return json({ enviadas });
  }

  return json({ error: "modo-desconocido", enviadas: 0 }, 400);
});
