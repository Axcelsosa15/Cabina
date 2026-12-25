// Recap semanal desde tablas (Fase 3, sin desplegar).
// GET ?fecha=YYYY-MM-DD (defecto: hoy ET) con Authorization: Bearer <JWT>.
// Devuelve el Markdown de «Exportar semana para agente» leyendo el espejo.
import { handler } from "../_shared/recap.ts";

Deno.serve(handler());
