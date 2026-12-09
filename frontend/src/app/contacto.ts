/** Formularios de contacto («que lo gestionen por mí» y la recompensa por invitar). Apagados hasta que el
 *  titular active VITE_LEADS=1: piden datos personales y solo se envían con consentimiento expreso. */
import type { ApiError } from "../api/client";
import { sonido } from "./avisos";
import { $ } from "./dom";
import { ahorroAnual, estado } from "./estado";
import { codigoPropio } from "./invitaciones";
import { api, invitadoPor } from "./servicio";

export function iniciarLeads() {
  if (import.meta.env.VITE_LEADS !== "1") return;
  for (const [id, tipo] of [["#form-gestion", "gestion"], ["#form-recompensa", "recompensa"]] as const) {
    const form = $<HTMLFormElement>(id);
    form.hidden = false;
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const d = new FormData(form), aviso = form.querySelector(".form-lead-estado")!;
      const anual = estado.ultimo ? ahorroAnual(estado.ultimo) : undefined;
      if (!d.get("consentimiento")) { aviso.textContent = "Marca la casilla para que podamos contactarte."; return; }
      try {
        await api.lead({ tipo, nombre: String(d.get("nombre") ?? ""), contacto: String(d.get("contacto") ?? ""), consentimiento: true,
          ahorro_anual_eur: tipo === "gestion" ? anual : undefined, ref: invitadoPor, codigo_propio: codigoPropio });
        aviso.textContent = tipo === "gestion" ? "Recibido. Te contactamos en menos de 24 horas laborables." : "Recibido. Lo revisamos y te escribimos.";
        form.querySelectorAll("input, button").forEach((x) => ((x as HTMLInputElement).disabled = true));
        sonido.lectura(true);
      } catch (err) {
        aviso.textContent = (err as ApiError).status === 422 ? "Revisa el email o teléfono." : (err as Error).message;
      }
    });
  }
}
