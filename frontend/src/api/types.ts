/** Contrato con la API (api/main.py). Si la API cambia, esto falla al compilar. */

export interface Health {
  status: "ok" | "degraded";
  model_loaded: boolean;
  price_hours: number;
  prices_until: string | null;
  model: string | null;
}

export interface HourPrice {
  hora: string; // "HH:MM"
  precio_eur_mwh: number;
}

export interface Forecast {
  dia: string; // "YYYY-MM-DD"
  horas: HourPrice[];
  mejores_horas: string[];
}

export type Tarifa = "3.0TD" | "6.1TD";

export interface InvoiceIn {
  id_factura: string;
  sector: string;
  provincia: string;
  tarifa: Tarifa;
  fecha_inicio: string;
  fecha_fin: string;
  potencia_contratada_kw: number;
  potencia_maxima_kw: number;
  consumo_kwh: number;
  reactiva_kvarh: number;
  importe_total_eur: number;
}

export interface AuditOut {
  id_factura: string;
  potencia_contratada_kw: number;
  potencia_optima_kw: number;
  ahorro_potencia_eur: number;
  penalizacion_reactiva_eur: number;
}

export interface ExplainOut {
  provider: string;
  model: string;
  text: string;
}

export interface UploadResult {
  nombre: string;
  estado: "ok" | "revisar" | "fuera_de_alcance" | "error";
  campos: Partial<Record<"tarifa" | "fecha_inicio" | "fecha_fin" | "potencia_contratada_kw" | "potencia_maxima_kw" | "consumo_kwh" | "reactiva_kvarh" | "importe_total_eur" | "sector", string | number>>;
  confianza: Record<string, number>;
  campos_dudosos: string[];
  motivos: string[];
  auditoria: AuditOut | null;
  explicacion: ExplainOut | null;
  cups_enmascarado: string | null;
  id_factura: string | null;
  repetida: boolean;
}

export interface QualityDay {
  dia: string;
  horas: number;
  mae_modelo: number;
  mae_baseline: number;
}

export interface Quality {
  dias: QualityDay[];
  mae_modelo_media: number;
  mae_baseline_media: number;
}

export interface AnualOut {
  facturas: number; dias_cubiertos: number; suficiente: boolean; tarifa: string;
  potencia_contratada_kw: number; maximetro_max_kw: number; mes_del_pico: string; potencia_optima_kw: number;
  ahorro_potencia_anual_eur: number; penalizacion_reactiva_anual_eur: number;
}

export interface DatadisOut extends AnualOut { fuente: "datadis"; meses: { mes: string; maximetro_kw: number }[]; consentimiento: { caduca: string; version: string } }

export interface LeadIn {
  tipo: "gestion" | "recompensa"; nombre: string; empresa?: string; contacto: string; mensaje?: string;
  ahorro_anual_eur?: number; ref?: string; codigo_propio?: string; consentimiento: boolean;
}

export interface AccionAsesor { tipo: "ir" | "resaltar" | "abrir"; selector: string }
export interface AsesorOut { intencion: string; texto: string; acciones: AccionAsesor[]; fuente: "plantilla" | "ia"; provider: string }

export interface Resumen {
  facturas: number;
  media_mensual_eur: number;
  mediana_mensual_eur: number;
  media_anual_eur: number;
  pct_con_ahorro: number;
  pct_importe: number;
  p75_anual_eur: number;
  p90_anual_eur: number;
  por_sector: { sector: string; facturas: number; media_anual_eur: number }[];
  reglas: {
    potencia_eur_kw_anio: Record<string, number[]>;
    eur_kw_dia: Record<string, number>;
    eur_kvarh: number;
    eur_kvarh_bajo: number;
    reactiva_limite: number;
    reactiva_tramo_alto: number;
    margen_potencia: number;
    potencia_minima_kw: number;
    dias_mes: number;
    fuentes: string[];
  };
  fuente: string;
}
