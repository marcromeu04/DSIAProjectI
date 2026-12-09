/** Cifra grande del hero: la media de ahorro de la API, por tipo de negocio, y la calculadora rápida con la
 *  factura anual. Guarda el resumen en el estado: sus reglas de precios sirven para enseñar la cuenta exacta. */
import { fmt } from "../ui/formato";
import { contar } from "./avisos";
import { $ } from "./dom";
import { estado } from "./estado";
import { pintarCalculo } from "./resultado";
import { api, medir } from "./servicio";

/* ---------------- Cifra grande: la media de ahorro, por tipo de negocio ---------------- */
const SECTORES: Record<string, [string, string]> = {
  hosteleria: ["Hostelería", "A un negocio de hostelería le sobran"], taller: ["Taller", "A un taller le sobran"],
  carpinteria: ["Carpintería", "A una carpintería le sobran"], instalador: ["Instalador", "A un instalador le sobran"],
  nave: ["Nave", "A una nave le sobran"],
};

export async function cargarResumen() {
  try {
    estado.resumen = await api.resumen();
    const r = estado.resumen;
    const miles = (n: number) => n.toLocaleString("es-ES", { useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
    $("#resumen-n").textContent = miles(r.facturas);
    contar($("#cifra-media"), r.media_anual_eur, 0, fmt.miles);
    $("#cifra-pct").textContent = fmt.num(r.pct_con_ahorro * 100);
    $("#cifra-p75").textContent = `${fmt.num(r.p75_anual_eur)} €`;
    // Con su propia factura anual, la cifra pasa a ser su estimación (el % medio aplicado a lo que paga)
    const entrada = $<HTMLInputElement>("#factura-anual");
    entrada.addEventListener("input", () => {
      const v = Number(entrada.value);
      if (v > 0) {
        $("#hero-quien").textContent = "A tu negocio le sobrarían unos";
        contar($("#cifra-media"), v * r.pct_importe, 0, fmt.miles);
        $("#hero-extra").textContent = `Estimación: el ${fmt.num(r.pct_importe * 100, 1)} % medio de lo que pagas. El cálculo exacto sale al subir tu factura.`;
        medir("calculadora", true);
      } else {
        $("#hero-quien").textContent = "A una pyme le sobran";
        contar($("#cifra-media"), r.media_anual_eur, 0, fmt.miles);
        $("#hero-extra").innerHTML = "";
        $("#hero-extra").append("1 de cada 4 pymes recupera más de ", Object.assign(document.createElement("b"), { textContent: `${fmt.num(r.p75_anual_eur)} €` }), " al año.");
      }
    });
    $("#hero-fuente").textContent = `Media sobre ${miles(r.facturas)} facturas de ejemplo, con los precios oficiales de 2026 (BOE). Tu cifra real sale con tu factura.`;
    const g = r.reglas;
    $("#reglas-nota").textContent = `Precios regulados de 2026, sin impuestos ni el margen de tu comercializadora (por eso el ahorro real suele ser algo mayor): potencia ${fmt.num(g.eur_kw_dia["3.0TD"], 4)} €/kW·día en 3.0TD y ${fmt.num(g.eur_kw_dia["6.1TD"], 4)} €/kW·día en 6.1TD (peaje + cargo de los seis periodos); reactiva ${fmt.num(g.eur_kvarh, 6)} €/kVArh por encima del ${fmt.num(g.reactiva_limite * 100)} % de la activa y ${fmt.num(g.eur_kvarh_bajo, 6)} € si pasa del ${fmt.num(g.reactiva_tramo_alto * 100)} %. Fuentes: ${g.fuentes.join("; ")}. La cuenta no la hace ninguna IA: es una regla fija que puedes repetir con una calculadora.`;
    const lista = $("#sectores");
    const chip = (clave: string | null, etiqueta: string) => {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "chip chip-hero", textContent: etiqueta });
      b.setAttribute("aria-pressed", String(clave === null));
      b.addEventListener("click", () => {
        lista.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
        const s = clave ? r.por_sector.find((x) => x.sector === clave) : null;
        $("#hero-quien").textContent = s ? SECTORES[clave!]?.[1] ?? `A un negocio de ${clave} le sobran` : "A una pyme le sobran";
        contar($("#cifra-media"), s ? s.media_anual_eur : r.media_anual_eur, 0, fmt.miles);
        if (clave) medir("sector_elegido");
      });
      return b;
    };
    lista.replaceChildren(chip(null, "Cualquiera"), ...r.por_sector.map((s) => chip(s.sector, SECTORES[s.sector]?.[0] ?? s.sector)));
    if (estado.ultimo) pintarCalculo(estado.ultimo.r, estado.ultimo.f);
  } catch {
    $("#hero-quien").textContent = "Descubre cuánto te sobra";
    $("#cifra-media").textContent = "¿?";
  }
}
