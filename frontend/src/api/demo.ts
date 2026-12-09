import { ApiError } from "./client";
import type { AuditOut, ExplainOut, Forecast, Health, InvoiceIn, Quality } from "./types";

/* Modo demostración (VITE_DEMO=1): la página funciona sin API usando respuestas REALES de la API
   guardadas con scripts/instantanea.mjs. No calcula nada: si la factura no es una de las guardadas,
   lo dice en lugar de inventar una cifra. */

export interface Instantanea {
  capturada: string;
  health: Health;
  forecast: Forecast;
  quality: Quality;
  facturas: { factura: InvoiceIn; audit: AuditOut; explain: ExplainOut }[];
}

const CAMPOS: (keyof InvoiceIn)[] = ["sector", "tarifa", "fecha_inicio", "fecha_fin", "potencia_contratada_kw", "potencia_maxima_kw", "consumo_kwh", "reactiva_kvarh", "importe_total_eur"];

export function crearClienteDemo(d: Instantanea) {
  const buscar = (f: InvoiceIn) => d.facturas.find((g) => CAMPOS.every((k) => String(g.factura[k]) === String(f[k])));
  const fuera = () => new ApiError(0, "Vista de demostración sin servidor: solo responden las cuatro facturas de ejemplo. En la web desplegada cada cambio se recalcula en /audit.");
  return {
    health: async () => d.health,
    forecast: async () => d.forecast,
    quality: async () => d.quality,
    audit: async (f: InvoiceIn) => { const g = buscar(f); if (!g) throw fuera(); return g.audit; },
    explain: async (f: InvoiceIn) => { const g = buscar(f); if (!g) throw fuera(); return g.explain; },
    subir: async (_a: File[], _s?: string): Promise<{ resultados: never[] }> => { throw new ApiError(0, "Vista de demostración sin servidor: la subida de facturas solo funciona con la API en marcha."); },
    docsUrl: () => null,
    datadisAuditar: async (): Promise<never> => { throw new ApiError(0, "Sin Datadis en la demostración"); },
    encargo: async (): Promise<never> => { throw new ApiError(0, "Sin encargos en la demostración"); },
    auditAnual: async (): Promise<never> => { throw new ApiError(0, "Sin auditoría anual en la demostración"); },
    lead: async (): Promise<never> => { throw new ApiError(0, "Sin contacto en la demostración"); },
    asesor: async (): Promise<never> => { throw new ApiError(0, "El asesor de voz necesita la API en marcha"); },
    resumen: async (): Promise<never> => { throw new ApiError(0, "Sin resumen en la vista de demostración"); },
    evento: (_n: string, _r?: string) => {},
    referidos: async (): Promise<never> => { throw new ApiError(0, "Sin invitaciones en la demostración"); },
  };
}
