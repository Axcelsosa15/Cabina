// Export para agente desde tablas (Fase 3, sin desplegar).
// Mismo Markdown que recap-semanal, como descarga cabina-semana-<lunes>.md.
// GET ?fecha=YYYY-MM-DD (defecto: hoy ET) con Authorization: Bearer <JWT>.
import { handler } from "../_shared/recap.ts";

Deno.serve(handler({ descarga: true }));
