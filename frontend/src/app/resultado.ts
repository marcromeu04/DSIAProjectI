/** La tarjeta de resultado del paso 02: el dinero recuperable, las barras de potencia, la cuenta exacta,
 *  las acciones que se marcan como hechas, la explicación en palabras y el recordatorio mensual. */
import type { ApiError } from "../api/client";
import type { AuditOut, InvoiceIn } from "../api/types";
import { fmt } from "../ui/formato";
import { anunciar, contar, sonido, toast } from "./avisos";
import { $, $$ } from "./dom";
import { estado } from "./estado";
import { leerFactura } from "./formulario";
import { actualizarInvita } from "./invitaciones";
import { actualizarFirma } from "./papeles";
import { api, medir } from "./servicio";

export function pintarResultado(r: AuditOut, f: InvoiceIn) {
  estado.ultimo = { r, f };
  if (estado.conjunto && !estado.esMia) { estado.conjunto = null; $("#anual").hidden = true; }
  $("#aviso-una").hidden = Boolean(estado.conjunto?.suficiente);
  const total = r.ahorro_potencia_eur + r.penalizacion_reactiva_eur;
  contar($("#ahorro-total"), total);
  $("#ahorro-pct").textContent = f.importe_total_eur > 0 ? `${fmt.num((total / f.importe_total_eur) * 100, 1)} % del importe de esta factura` : " ";
  const dias = (Date.parse(f.fecha_fin) - Date.parse(f.fecha_inicio)) / 86_400_000;
  $("#ahorro-anual").textContent = dias >= 20 && total > 0 ? `≈ ${fmt.num((total * 365) / dias)} € al año` : "";
  anunciar(`Dinero recuperable: ${fmt.num(total, 2)} euros`);

  const tope = Math.max(r.potencia_contratada_kw, r.potencia_optima_kw, 1);
  $("#barra-contratada").style.transform = `scaleX(${r.potencia_contratada_kw / tope})`;
  $("#barra-optima").style.transform = `scaleX(${r.potencia_optima_kw / tope})`;
  $("#kw-contratada").textContent = `${fmt.num(r.potencia_contratada_kw)} kW`;
  $("#kw-optima").textContent = `${fmt.num(r.potencia_optima_kw)} kW`;
  $("#ahorro-potencia").textContent = fmt.eur(r.ahorro_potencia_eur);
  $("#penalizacion").textContent = fmt.eur(r.penalizacion_reactiva_eur);
  $("#accion-potencia").textContent = r.ahorro_potencia_eur > 0
    ? `Baja la potencia de ${fmt.num(r.potencia_contratada_kw)} a ${fmt.num(r.potencia_optima_kw)} kW`
    : "Tu potencia ya está bien ajustada";

  const cajas = $$<HTMLInputElement>(".hecho");
  for (const c of cajas) {
    const eur = c.dataset.accion === "potencia" ? r.ahorro_potencia_eur : r.penalizacion_reactiva_eur;
    c.checked = false; c.disabled = eur <= 0;
    c.closest(".accion")!.classList.toggle("nada", eur <= 0);
  }
  progreso(false);
  $("#explicacion").hidden = true;
  pintarCalculo(r, f);
  actualizarFirma();
  actualizarInvita();
}

/** La cuenta exacta, con tus números, debajo de cada euro. Solo se enseña si da lo mismo que la API. */
export function pintarCalculo(r: AuditOut, f: InvoiceIn) {
  const cp = $("#calculo-potencia"), cr = $("#calculo-reactiva");
  cp.textContent = ""; cr.textContent = "";
  if (!estado.resumen) return;
  const g = estado.resumen.reglas;
  const dias = Math.round((Date.parse(f.fecha_fin) - Date.parse(f.fecha_inicio)) / 86_400_000);
  const n = (v: number, d = 0) => fmt.num(v, d);
  const optima = Math.max(Math.ceil(f.potencia_maxima_kw * g.margen_potencia), g.potencia_minima_kw);
  const precioDia = g.eur_kw_dia[f.tarifa] ?? g.eur_kw_dia["3.0TD"];
  const potencia = Math.max(0, f.potencia_contratada_kw - optima) * dias * precioDia;
  if (optima === r.potencia_optima_kw && Math.abs(potencia - r.ahorro_potencia_eur) < 0.01 && r.ahorro_potencia_eur > 0) {
    cp.textContent = `${n(f.potencia_maxima_kw, Number.isInteger(f.potencia_maxima_kw) ? 0 : 1)} kW × ${n(g.margen_potencia, 2)} → ${n(optima)} kW · (${n(f.potencia_contratada_kw)} − ${n(optima)}) kW × ${dias} días × ${n(precioDia, 4)} €/kW·día (${f.tarifa}, peaje + cargo 2026) = ${fmt.eur(potencia)}`;
  }
  const limite = g.reactiva_limite * f.consumo_kwh;
  const precioKvarh = f.consumo_kwh > 0 && f.reactiva_kvarh / f.consumo_kwh > g.reactiva_tramo_alto ? g.eur_kvarh_bajo : g.eur_kvarh;
  const reactiva = Math.max(0, f.reactiva_kvarh - limite) * precioKvarh;
  if (Math.abs(reactiva - r.penalizacion_reactiva_eur) < 0.01 && r.penalizacion_reactiva_eur > 0) {
    cr.textContent = `(${n(f.reactiva_kvarh)} − ${n(g.reactiva_limite * 100)} % × ${n(f.consumo_kwh)}) kVArh × ${n(precioKvarh, 6)} €/kVArh = ${fmt.eur(reactiva)}`;
  }
}

function progreso(celebrar: boolean) {
  if (!estado.ultimo) return;
  const { r } = estado.ultimo;
  const total = r.ahorro_potencia_eur + r.penalizacion_reactiva_eur;
  let hecho = 0;
  for (const c of $$<HTMLInputElement>(".hecho")) if (c.checked) hecho += c.dataset.accion === "potencia" ? r.ahorro_potencia_eur : r.penalizacion_reactiva_eur;
  const k = total > 0 ? hecho / total : 0;
  $("#progreso-barra").style.transform = `scaleX(${k})`;
  $("#progreso-texto").textContent = total <= 0 ? "Esta factura está bien" : hecho <= 0 ? "Marca lo que vas a hacer" : k >= 1 ? `Todo listo: ${fmt.eur(hecho)} de vuelta` : `${fmt.eur(hecho)} de ${fmt.eur(total)}`;
  $(".progreso").classList.toggle("completo", k >= 1);
  if (celebrar && hecho > 0) medir("accion_marcada");
  if (celebrar && hecho > 0) { sonido.lectura(true); toast(k >= 1 ? `¡${fmt.eur(hecho)} recuperados!` : `+${fmt.eur(hecho)}`); }
}

async function explicar() {
  const btn = $<HTMLButtonElement>("#btn-explicar");
  const caja = $("#explicacion");
  btn.disabled = true; btn.textContent = "Escribiendo…";
  medir("explicar");
  caja.hidden = false; caja.textContent = "…";
  try {
    const r = await api.explain(leerFactura());
    const p = document.createElement("p"); p.textContent = r.text;
    const s = document.createElement("small"); s.textContent = `${r.provider} · ${r.model} · solo redacta, no calcula`;
    caja.replaceChildren(p, s);
  } catch (e) {
    caja.textContent = (e as ApiError).message;
  } finally {
    btn.disabled = false; btn.textContent = "Explícamelo en palabras";
  }
}

/* El hábito (la lección de Rastreator): un recordatorio mensual para revisar la próxima factura aquí */
function recordarCadaMes() {
  const hoy = new Date(), d = new Date(hoy.getFullYear(), hoy.getMonth() + 1, Math.min(hoy.getDate(), 28), 9);
  const f = (x: Date) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, "0")}${String(x.getDate()).padStart(2, "0")}`;
  const url = location.href.split("#")[0].split("?")[0];
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Circuito//ES", "BEGIN:VEVENT", `UID:circuito-mensual-${f(hoy)}@circuito`,
    `DTSTAMP:${new Date().toISOString().replace(/[-:]/g, "").slice(0, 15)}Z`, `DTSTART;TZID=Europe/Madrid:${f(d)}T090000`, `DTEND;TZID=Europe/Madrid:${f(d)}T091500`,
    "RRULE:FREQ=MONTHLY", "SUMMARY:⚡ Revisa tu factura de la luz en Circuito", `DESCRIPTION:Sube la factura nueva y mira cuánto te sobra: ${url}`, `URL:${url}`,
    "BEGIN:VALARM", "TRIGGER:-PT0M", "ACTION:DISPLAY", "DESCRIPTION:Revisa tu factura", "END:VALARM", "END:VEVENT", "END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: "circuito-recordatorio-mensual.ics" });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  medir("recordatorio_mensual"); toast("Hecho: te lo recordamos cada mes");
}

/** Engancha las casillas de «hecho», la explicación y el recordatorio (el contenido llega con `pintarResultado`). */
export function iniciarResultado() {
  $$<HTMLInputElement>(".hecho").forEach((c) => c.addEventListener("change", () => progreso(c.checked)));
  $("#btn-explicar").addEventListener("click", explicar);
  $("#btn-recordar").addEventListener("click", recordarCadaMes);
}
