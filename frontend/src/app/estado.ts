/** Estado compartido de la página: lo que un paso deja y otro lee (el último cálculo, el conjunto anual,
 *  el resumen de la API, si la factura es suya…). Vive en un único objeto para que se vea quién lo toca,
 *  en vez de repartido en variables sueltas. Los detalles internos de cada paso se quedan en su módulo. */
import type { AnualOut, AuditOut, InvoiceIn, Resumen } from "../api/types";

/** Parámetros de la URL (?hero, ?mov, ?fondo, ?ref…): se leen una vez al cargar. */
export const params = new URLSearchParams(location.search);

/** Un cálculo hecho: lo que respondió /audit y la factura que se le mandó. */
export interface Calculo { r: AuditOut; f: InvoiceIn }

export const estado: {
  /** Fondo y animaciones en pausa (lo decide fondo.ts al arrancar y el botón ▶/❚❚). */
  quieto: boolean;
  /** Último resultado pintado. */
  ultimo: Calculo | null;
  /** Auditoría de varias facturas (o de Datadis): manda sobre la potencia de una sola factura. */
  conjunto: AnualOut | null;
  /** Media de ahorro y reglas de precios que publica la API. */
  resumen: Resumen | null;
  /** La factura del formulario es de la persona (subida o tocada a mano), no un ejemplo. */
  esMia: boolean;
  /** Identificador que se manda a /audit con la factura del formulario. */
  idFactura: string;
} = {
  quieto: false,
  ultimo: null,
  conjunto: null,
  resumen: null,
  esMia: false,
  idFactura: "EJEMPLO-FRIO",
};

/** Ahorro total de un cálculo llevado a un año, en euros redondeados. */
export function ahorroAnual({ r, f }: Calculo): number {
  const t = r.ahorro_potencia_eur + r.penalizacion_reactiva_eur;
  const dias = Math.max(1, (Date.parse(f.fecha_fin) - Date.parse(f.fecha_inicio)) / 86_400_000);
  return Math.round((t * 365) / dias);
}
