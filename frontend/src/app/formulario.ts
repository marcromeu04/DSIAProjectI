/** El formulario de la factura (#form): leerlo, rellenarlo, pintar sus deslizadores y recordar la factura
 *  propia en este navegador para recibir a la persona con ella la próxima vez. */
import type { InvoiceIn, Tarifa } from "../api/types";
import { $, $$ } from "./dom";
import { estado } from "./estado";

const CLAVE_NAVE = "circuito:mi-factura";
export const formulario = () => $<HTMLFormElement>("#form");

export const guardar = (f: InvoiceIn) => { try { localStorage.setItem(CLAVE_NAVE, JSON.stringify(f)); } catch { /* sin almacenamiento */ } };
export const recuperar = (): InvoiceIn | null => { try { return JSON.parse(localStorage.getItem(CLAVE_NAVE) ?? "null"); } catch { return null; } };

export function pintarRango(r: HTMLInputElement) {
  const p = ((Number(r.value) - Number(r.min)) / (Number(r.max) - Number(r.min))) * 100;
  r.style.setProperty("--p", `${Math.max(0, Math.min(100, p))}%`);
}
export function rellenar(datos: Partial<Record<string, unknown>>) {
  const form = formulario();
  for (const [k, v] of Object.entries(datos)) {
    if (v === null || v === undefined) continue;
    const campo = form.elements.namedItem(k) as HTMLInputElement | HTMLSelectElement | null;
    if (campo) campo.value = String(v);
    const rango = document.querySelector<HTMLInputElement>(`input[type=range][data-par="${k}"]`);
    if (rango) { rango.value = String(v); pintarRango(rango); }
  }
}
export function marcarEjemplo(clave: string | null) {
  $$("[data-ejemplo]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.ejemplo === clave)));
}
export function leerFactura(): InvoiceIn {
  const d = new FormData(formulario());
  const n = (k: string) => Number(d.get(k));
  return {
    id_factura: estado.idFactura, sector: String(d.get("sector")), provincia: "", tarifa: String(d.get("tarifa")) as Tarifa,
    fecha_inicio: String(d.get("fecha_inicio")), fecha_fin: String(d.get("fecha_fin")),
    potencia_contratada_kw: n("potencia_contratada_kw"), potencia_maxima_kw: n("potencia_maxima_kw"),
    consumo_kwh: n("consumo_kwh"), reactiva_kvarh: n("reactiva_kvarh"), importe_total_eur: n("importe_total_eur"),
  };
}
