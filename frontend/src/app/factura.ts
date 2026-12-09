/** Paso 02 · Tu factura: qué factura hay en el formulario (un ejemplo, la suya o la de la última vez) y
 *  pedir el cálculo a /audit cada vez que cambia. Solo pinta la respuesta más reciente. */
import type { ApiError } from "../api/client";
import type { InvoiceIn } from "../api/types";
import { sonido } from "./avisos";
import { $, $$ } from "./dom";
import { EJEMPLOS } from "./ejemplos";
import { estado } from "./estado";
import { formulario, guardar, leerFactura, marcarEjemplo, pintarRango, recuperar, rellenar } from "./formulario";
import { pintarResultado } from "./resultado";
import { api, medir } from "./servicio";

/** Número de la última petición: si llega antes una respuesta vieja, se descarta. */
let peticion = 0;
let temporizador: number | undefined;

export function cargarEjemplo(clave: string): Promise<void> {
  const e = EJEMPLOS[clave];
  estado.idFactura = e.id_factura; estado.esMia = false;
  rellenar(e); marcarEjemplo(clave);
  $("#resultado-de").textContent = e.quien;
  return auditar();
}
export function usarMia(f: Partial<InvoiceIn>, quien = "Tu factura") {
  estado.idFactura = f.id_factura ?? "MI-FACTURA"; estado.esMia = true;
  rellenar(f); marcarEjemplo(null);
  $("#resultado-de").textContent = quien;
}

export async function auditar() {
  const id = ++peticion;
  const f = leerFactura();
  $("#resultado").classList.add("cargando");
  try {
    const r = await api.audit(f);
    if (id !== peticion) return;
    $("#error").hidden = true;
    pintarResultado(r, f);
    sonido.clac();
    if (estado.esMia) guardar(f);
  } catch (e) {
    if (id !== peticion) return;
    const err = e as ApiError;
    $("#error").textContent = err.status === 422 ? `Revisa los números: ${err.message}` : err.message;
    $("#error").hidden = false;
  } finally {
    if (id === peticion) $("#resultado").classList.remove("cargando");
  }
}

function cambiado() {
  if (!estado.esMia) { estado.esMia = true; estado.idFactura = "MI-FACTURA"; marcarEjemplo(null); $("#resultado-de").textContent = "Con tus números"; }
  window.clearTimeout(temporizador); temporizador = window.setTimeout(auditar, 220);
}

export function iniciarFactura() {
  const form = formulario();
  for (const r of $$<HTMLInputElement>("input[type=range][data-par]")) {
    const par = form.elements.namedItem(r.dataset.par!) as HTMLInputElement;
    r.addEventListener("input", () => { par.value = r.value; pintarRango(r); cambiado(); });
    par.addEventListener("input", () => { r.value = par.value; pintarRango(r); cambiado(); });
  }
  form.addEventListener("change", (e) => { if ((e.target as HTMLInputElement).type !== "range") cambiado(); });
  form.addEventListener("submit", (e) => { e.preventDefault(); auditar(); });
  $$("[data-ejemplo]").forEach((b) => b.addEventListener("click", () => { medir("ejemplo"); cargarEjemplo(b.dataset.ejemplo!); }));
  $("details.ajustes").addEventListener("toggle", (e) => { if ((e.target as HTMLDetailsElement).open) medir("ajustes", true); });
  // Si ya vino antes, se le recibe con su factura; si no, con un ejemplo que ya da resultado
  const mia = recuperar();
  if (mia) { usarMia(mia, "Tu factura de la última vez"); auditar(); } else cargarEjemplo("frio");
}
