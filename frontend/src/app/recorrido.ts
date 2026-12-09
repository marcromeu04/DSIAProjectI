/** Conecta el asesor de voz (ui/asesor.ts) con la página: a quién pregunta, qué factura le pasa y el
 *  recorrido de 30 segundos con las cifras reales que ya ha cargado la página. */
import { iniciarAsesor, type PasoRecorrido } from "../ui/asesor";
import { fmt } from "../ui/formato";
import { reducido } from "./avisos";
import { estado } from "./estado";
import { cargarEjemplo } from "./factura";
import { leerFactura } from "./formulario";
import { api, medir } from "./servicio";

export function iniciarRecorrido() {
  iniciarAsesor({
    preguntar: (q) => api.asesor(q, estado.ultimo ? estado.ultimo.f : leerFactura()),
    medir, reducido,
    // El recorrido de 30 segundos: cada frase con su gesto, con las cifras reales de la API
    guion: () => {
      const media = estado.resumen ? fmt.miles(estado.resumen.media_anual_eur) : null;
      const total = () => (estado.ultimo ? fmt.eur(estado.ultimo.r.ahorro_potencia_eur + estado.ultimo.r.penalizacion_reactiva_eur).replace(" €", "") : "");
      const pasos: PasoRecorrido[] = [
        { texto: media ? `De media, a una pyme le sobran ${media} euros al año en la factura de la luz.` : "Te enseño cuánto le sobra a una pyme en la factura de la luz.",
          acciones: [{ tipo: "ir", selector: "#inicio" }, { tipo: "resaltar", selector: "#cifra-media" }] },
        { texto: "Para saber la tuya, subes tu factura aquí. Te enseño un ejemplo.",
          acciones: [{ tipo: "ir", selector: "#factura" }, { tipo: "resaltar", selector: "#subida" }] },
        { texto: "", acciones: [], antes: () => cargarEjemplo("frio") },
        { texto: () => `Esta nave frigorífica recupera ${total()} euros en una factura: la potencia que le sobra y la reactiva que paga de más.`,
          acciones: [{ tipo: "ir", selector: "#resultado" }, { tipo: "resaltar", selector: "#ahorro-total" }, { tipo: "resaltar", selector: ".accion:nth-of-type(1)" }] },
        { texto: "Sin trucos: aquí está la cuenta, con los precios oficiales del BOE. La puedes repetir con una calculadora.",
          acciones: [{ tipo: "abrir", selector: "#como-calculamos" }, { tipo: "resaltar", selector: "#como-calculamos" }] },
        { texto: "Y te dejamos los papeles hechos: cuatro datos, firmas con el dedo, y en un minuto está.",
          acciones: [{ tipo: "ir", selector: "#firma" }, { tipo: "resaltar", selector: "#btn-preparar" }] },
      ];
      return pasos.filter((p) => p.texto || p.antes);
    },
  });
}
