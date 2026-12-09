/** Conexión con la API (o con la instantánea guardada en modo demo) y el embudo de medición.
 *  El cliente y el código de quien invitó son únicos para toda la página; se crean al cargar el módulo,
 *  sin tocar el DOM (eso lo hace `avisarDemo`, que se llama desde el arranque). */
import { crearCliente } from "../api/client";
import { crearClienteDemo, type Instantanea } from "../api/demo";
import { refOrigen } from "../ui/compartir";
import { $ } from "./dom";
import { params } from "./estado";

/* ---------------- API (o instantánea guardada en modo demo) ---------------- */
const instantanea = Object.values(import.meta.glob<{ default: Instantanea }>("../api/demo-datos.json", { eager: true }))[0]?.default;

export const api = import.meta.env.VITE_DEMO && instantanea
  ? crearClienteDemo(instantanea)
  : crearCliente({
      baseUrl: import.meta.env.VITE_API_URL || "/api",
      onDespertando: (activo) => { $("#despertando").hidden = !activo; },
    });

/** En modo demo, una franja arriba dice de qué día son los datos. */
export function avisarDemo() {
  if (!(import.meta.env.VITE_DEMO && instantanea)) return;
  const aviso = document.createElement("p");
  aviso.className = "aviso-demo";
  aviso.textContent = `Demostración con datos guardados el ${new Date(instantanea.capturada).toLocaleDateString("es-ES", { dateStyle: "long" })}.`;
  document.body.prepend(aviso);
}

/* ---------------- Embudo: cada paso se cuenta en la API (/eventos → Prometheus), sin datos personales ---------------- */
const medidos = new Set<string>();
// Si llegó por un enlace de invitación, estos pasos se atribuyen (con un código anónimo) a quien lo compartió
const REF_EVENTOS = new Set(["visita", "factura_leida", "firmado", "documento_enviado"]);
/** Código anónimo de quien le invitó. Se lee antes de crear el código propio (invitaciones.ts importa este
 *  módulo, así que se evalúa primero): así nunca se confunde una invitación con el código de uno mismo. */
export const invitadoPor = refOrigen(params);

export function medir(evento: string, unaVez = false) {
  if (unaVez && medidos.has(evento)) return;
  medidos.add(evento);
  api.evento(evento, REF_EVENTOS.has(evento) ? invitadoPor : undefined);
}
