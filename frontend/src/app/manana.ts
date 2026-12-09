/** Paso «Mañana»: la previsión de precios por horas, el gráfico con su selector y el botón que lleva las
 *  tres horas más baratas al calendario. La previsión cargada solo la usa este módulo. */
import type { Forecast } from "../api/types";
import { fmt } from "../ui/formato";
import { crearGrafico } from "../ui/grafico";
import { sonido, toast } from "./avisos";
import { $ } from "./dom";
import { api, medir } from "./servicio";

let grafico: ReturnType<typeof crearGrafico>;
let prevision: Forecast | null = null;
const selector = () => $<HTMLInputElement>("#selector-hora");

function leerHora(i: number, conSonido: boolean) {
  if (!prevision) return;
  const h = prevision.horas[i];
  const p = prevision.horas.map((x) => x.precio_eur_mwh), min = Math.min(...p), max = Math.max(...p);
  const barata = prevision.mejores_horas.includes(h.hora);
  $("#dato-escena").textContent = `${h.hora} · ${fmt.num(h.precio_eur_mwh)} €/MWh`;
  $("#pista-hora").classList.toggle("barata", barata);
  $("#pista-hora").dataset.etiqueta = barata ? "de las más baratas" : h.precio_eur_mwh === max ? "la más cara" : "";
  grafico.elegir(i);
  if (conSonido) sonido.hora((h.precio_eur_mwh - min) / (max - min || 1));
}

export async function cargarPrevision() {
  try {
    const f = await api.forecast();
    prevision = f;
    const precios = f.horas.map((h) => h.precio_eur_mwh);
    const iMin = precios.indexOf(Math.min(...precios));
    $("#hora-barata").textContent = f.horas[iMin].hora;
    $("#hero-hora").textContent = f.horas[iMin].hora;
    $("#dato-dia").textContent = `${fmt.fechaLarga(f.dia)} · las 3 más baratas: ${f.mejores_horas.join(", ")}`;
    $("#tabla-horas tbody").replaceChildren(...f.horas.map((h) => {
      const tr = document.createElement("tr");
      for (const t of [h.hora, fmt.num(h.precio_eur_mwh, 1)]) tr.append(Object.assign(document.createElement("td"), { textContent: t }));
      return tr;
    }));
    grafico.datos(f);
    selector().value = String(iMin);
    leerHora(iMin, false);
  } catch (e) {
    $("#hora-barata").textContent = "—";
    $("#dato-dia").textContent = `Sin previsión ahora mismo (${(e as Error).message}).`;
  }
}

/** Las 3 horas más baratas como eventos de calendario, con aviso 10 minutos antes. */
function descargarCalendario() {
  if (!prevision) return;
  const d = prevision.dia.replace(/-/g, "");
  const ahora = new Date().toISOString().replace(/[-:]/g, "").slice(0, 15) + "Z";
  const ev = prevision.mejores_horas.map((h, i) => {
    const hh = h.slice(0, 2), fin = String((Number(hh) + 1) % 24).padStart(2, "0");
    return ["BEGIN:VEVENT", `UID:circuito-${d}-${i}@circuito`, `DTSTAMP:${ahora}`,
      `DTSTART;TZID=Europe/Madrid:${d}T${hh}0000`, `DTEND;TZID=Europe/Madrid:${d}T${fin === "00" ? "235900" : fin + "0000"}`,
      `SUMMARY:⚡ Luz barata (${h})`, "BEGIN:VALARM", "TRIGGER:-PT10M", "ACTION:DISPLAY", "DESCRIPTION:Luz barata", "END:VALARM", "END:VEVENT"].join("\r\n");
  });
  const ics = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Circuito//ES", ...ev, "END:VCALENDAR"].join("\r\n");
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([ics], { type: "text/calendar" })), download: `luz-barata-${prevision.dia}.ics` });
  a.click(); URL.revokeObjectURL(a.href);
  medir("calendario");
  sonido.clac();
  toast("Hecho. Te avisamos 10 minutos antes");
}

/** Crea el gráfico y engancha el selector de hora y el botón del calendario (los datos llegan con `cargarPrevision`). */
export function iniciarManana() {
  grafico = crearGrafico($<HTMLCanvasElement>("#escena"));
  const s = selector();
  s.addEventListener("input", () => { leerHora(Number(s.value), true); medir("hora_explorada", true); });
  $("#btn-calendario").addEventListener("click", descargarCalendario);
}
