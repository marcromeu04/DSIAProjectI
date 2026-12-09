/** Estado del servicio en el pie: si la API responde, qué modelo usa y el enlace a su documentación. */
import { $ } from "./dom";
import { api } from "./servicio";

export async function cargarSalud() {
  const docs = api.docsUrl();
  if (docs) { const a = $<HTMLAnchorElement>("#enlace-docs"); a.href = docs; a.hidden = false; }
  try {
    const h = await api.health();
    const ok = h.status === "ok";
    $("#salud").classList.toggle("mal", !ok);
    $("#salud-texto").textContent = ok ? "Funcionando" : "Con fallos";
    $("#dato-modelo").textContent = h.model ? h.model.replace(/_/g, " ") : "—";
  } catch {
    $("#salud").classList.add("mal");
    $("#salud-texto").textContent = "Sin conexión";
  }
}
