/** Subir facturas (PDF o foto, con botón o arrastrando a cualquier parte): enseña qué se ha leído de cada
 *  una, calcula la última buena y, con varias, la auditoría anual (la potencia se decide con el pico del año). */
import type { ApiError } from "../api/client";
import type { InvoiceIn, UploadResult } from "../api/types";
import { fmt } from "../ui/formato";
import { anunciar, reducido, sonido } from "./avisos";
import { $ } from "./dom";
import { estado } from "./estado";
import { auditar, usarMia } from "./factura";
import { formulario } from "./formulario";
import { actualizarFirma } from "./papeles";
import { api, medir } from "./servicio";

const ESTADOS: Record<string, string> = { ok: "Leída", revisar: "Revisa algún dato", fuera_de_alcance: "No es de este tipo", error: "No se puede leer" };

function tarjetaLectura(r: UploadResult): HTMLElement {
  // Lo que viene de la API se escribe como texto, nunca como HTML
  const el = document.createElement("p");
  el.className = `lectura ${r.estado}`;
  const b = document.createElement("b"); b.textContent = r.nombre;
  const s = document.createElement("span"); s.textContent = r.repetida ? "Ya la habías subido" : ESTADOS[r.estado] ?? r.estado;
  el.append(b, s);
  if (r.estado !== "ok" && r.motivos.length) {
    const m = document.createElement("small"); m.textContent = r.motivos.join(" · "); el.append(m);
  }
  return el;
}

/* ---------------- Varias facturas: la potencia se decide con el pico del año ---------------- */
async function auditarAnual(buenas: UploadResult[]) {
  try {
    const facturas = buenas.map((b, i) => ({ ...(b.campos as unknown as InvoiceIn), id_factura: b.id_factura ?? `F${i}`, sector: String(b.campos.sector ?? "sin_indicar"), provincia: "" }));
    estado.conjunto = await api.auditAnual(facturas);
    const c = estado.conjunto;
    const meses = Math.round(c.dias_cubiertos / 30.44);
    const bloque = $("#anual");
    bloque.hidden = false;
    bloque.textContent = `Con tus ${c.facturas} facturas (${fmt.num(meses)} meses): tu pico del año fue de ${fmt.num(c.maximetro_max_kw, Number.isInteger(c.maximetro_max_kw) ? 0 : 1)} kW, así que la potencia recomendada es ${fmt.num(c.potencia_optima_kw)} kW. Ahorro anual: ${fmt.eur(c.ahorro_potencia_anual_eur)} de potencia y ${fmt.eur(c.penalizacion_reactiva_anual_eur)} de reactiva.${c.suficiente ? "" : " Aún te faltan meses para cubrir un año entero: súbelos para confirmarlo."}`;
    $("#aviso-una").hidden = c.suficiente;
    actualizarFirma();
  } catch (e) {
    $("#anual").hidden = false;
    $("#anual").textContent = `No he podido juntar tus facturas: ${(e as Error).message}`;
  }
}

export async function subir(archivos: File[]) {
  if (!archivos.length) return;
  medir("subida");
  const lecturas = $("#lecturas");
  $("#subida").classList.add("leyendo");
  lecturas.replaceChildren(Object.assign(document.createElement("p"), { className: "lectura leyendo", textContent: "Leyendo tu factura…" }));
  anunciar("Leyendo la factura…", 0);
  try {
    const sector = (formulario().elements.namedItem("sector") as HTMLSelectElement).value;
    const { resultados } = await api.subir(archivos, sector);
    lecturas.replaceChildren(...resultados.map(tarjetaLectura));
    const buenas = resultados.filter((r) => r.auditoria);
    const buena = buenas[buenas.length - 1];
    sonido.lectura(Boolean(buena));
    estado.conjunto = null;
    if (buena) {
      medir("factura_leida");
      usarMia({ ...buena.campos, id_factura: buena.id_factura ?? "SUBIDA" } as Partial<InvoiceIn>);
      await auditar();
      if (buenas.length > 1) await auditarAnual(buenas);
      $("#resultado").scrollIntoView({ behavior: reducido() ? "auto" : "smooth", block: "center" });
      if (buena.explicacion) {
        const p = document.createElement("p"); p.textContent = buena.explicacion.text;
        const sm = document.createElement("small"); sm.textContent = `${buena.explicacion.provider} · ${buena.explicacion.model} · solo redacta, no calcula`;
        $("#explicacion").replaceChildren(p, sm); $("#explicacion").hidden = false;
      }
    } else if (resultados.some((r) => r.estado === "revisar")) {
      ($("details.ajustes") as HTMLDetailsElement).open = true;
    }
  } catch (e) {
    const err = e as ApiError;
    lecturas.replaceChildren(Object.assign(document.createElement("p"), { className: "lectura error", textContent: err.message }));
    anunciar("No se ha podido leer la factura", 0);
  } finally {
    $("#subida").classList.remove("leyendo");
  }
}

export function iniciarSubida() {
  const zona = $("#subida");
  for (const id of ["#archivo", "#foto"]) {
    const input = $<HTMLInputElement>(id);
    input.addEventListener("change", () => { subir([...(input.files ?? [])]); input.value = ""; });
  }
  zona.addEventListener("dragover", (e) => { e.preventDefault(); zona.classList.add("arrastrando"); });
  zona.addEventListener("dragleave", () => zona.classList.remove("arrastrando"));
  zona.addEventListener("drop", (e) => { e.preventDefault(); zona.classList.remove("arrastrando"); subir([...(e.dataTransfer?.files ?? [])]); });
  // Se puede soltar la factura en cualquier parte de la página
  window.addEventListener("dragover", (e) => e.preventDefault());
  window.addEventListener("drop", (e) => { if (!zona.contains(e.target as Node)) { e.preventDefault(); subir([...(e.dataTransfer?.files ?? [])]); } });
  // La factura de prueba es un PDF de verdad: se sube igual que uno tuyo
  $("#btn-prueba").addEventListener("click", async () => {
    const r = await fetch(`${import.meta.env.BASE_URL}factura-prueba.pdf`);
    subir([new File([await r.blob()], "factura-prueba.pdf", { type: "application/pdf" })]);
  });
}
