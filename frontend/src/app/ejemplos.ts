/** Facturas de ejemplo de los botones «Prueba con…»: dan resultado sin subir nada. Solo datos. */
import type { InvoiceIn } from "../api/types";

type Ejemplo = Omit<InvoiceIn, "provincia">;

export const EJEMPLOS: Record<string, Ejemplo & { quien: string }> = {
  // Perfiles inventados para ilustrar clientes que no apagan nunca
  frio: { quien: "Una nave frigorífica como esta", id_factura: "EJEMPLO-FRIO", sector: "frio", tarifa: "6.1TD", fecha_inicio: "2026-07-01", fecha_fin: "2026-08-01", potencia_contratada_kw: 150, potencia_maxima_kw: 96, consumo_kwh: 42000, reactiva_kvarh: 17500, importe_total_eur: 7350 },
  obrador: { quien: "Un obrador como este", id_factura: "EJEMPLO-OBRADOR", sector: "obrador", tarifa: "3.0TD", fecha_inicio: "2026-03-01", fecha_fin: "2026-04-01", potencia_contratada_kw: 80, potencia_maxima_kw: 51, consumo_kwh: 14500, reactiva_kvarh: 5600, importe_total_eur: 2650 },
  logistica: { quien: "Un centro logístico como este", id_factura: "EJEMPLO-LOGISTICA", sector: "logistica", tarifa: "6.1TD", fecha_inicio: "2026-05-01", fecha_fin: "2026-06-01", potencia_contratada_kw: 110, potencia_maxima_kw: 64, consumo_kwh: 21000, reactiva_kvarh: 6300, importe_total_eur: 3720 },
  // Fila sintética del CSV de facturas del proyecto (F1603)
  dataset: { quien: "Esta factura del dataset", id_factura: "F1603", sector: "nave", tarifa: "6.1TD", fecha_inicio: "2026-08-08", fecha_fin: "2026-09-08", potencia_contratada_kw: 56, potencia_maxima_kw: 16.8, consumo_kwh: 2034, reactiva_kvarh: 823, importe_total_eur: 412.35 },
};
