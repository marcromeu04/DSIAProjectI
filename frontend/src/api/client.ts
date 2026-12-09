import type { AnualOut, AsesorOut, DatadisOut, AuditOut, ExplainOut, Forecast, Health, InvoiceIn, LeadIn, Quality, Resumen, UploadResult } from "./types";

/** Error de la API con su código y un mensaje que se puede enseñar tal cual. */
export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
    this.name = "ApiError";
  }
  /** Fallo pasajero: la red, la IA externa (502) o el servidor despertando o sin datos (503). */
  get transitorio(): boolean {
    return this.status === 0 || this.status === 502 || this.status === 503;
  }
}

export interface ClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  reintentos?: number;
  esperaBaseMs?: number;
  fetchImpl?: typeof fetch;
  /** Se llama cuando una petición tarda o falla y se reintenta: la API gratuita de Render se duerme. */
  onDespertando?: (activo: boolean) => void;
}

const MENSAJES: Record<number, string> = {
  0: "No hay conexión con el servidor.",
  502: "El servicio de IA no responde ahora mismo.",
  503: "El servidor no tiene el modelo o los datos cargados todavía.",
};

async function leerDetalle(r: Response): Promise<string> {
  try {
    const cuerpo = await r.json();
    const d = cuerpo?.detail;
    if (typeof d === "string") return d;
    // 422 de Pydantic: lista de campos con su motivo
    if (Array.isArray(d)) return d.map((e) => `${(e.loc ?? []).slice(1).join(".") || "factura"}: ${e.msg}`).join(" · ");
  } catch {
    /* sin cuerpo JSON */
  }
  return MENSAJES[r.status] ?? `Error ${r.status}`;
}

const dormir = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

export function crearCliente(opts: ClientOptions) {
  const base = opts.baseUrl.replace(/\/$/, "");
  const timeoutMs = opts.timeoutMs ?? 25_000;
  const reintentos = opts.reintentos ?? 4;
  const esperaBase = opts.esperaBaseMs ?? 1_500;
  const f = opts.fetchImpl ?? ((...a: Parameters<typeof fetch>) => fetch(...a));

  async function pedir<T>(ruta: string, init?: RequestInit): Promise<T> {
    let ultimo: ApiError | null = null;
    for (let intento = 0; intento <= reintentos; intento++) {
      const ctrl = new AbortController();
      const reloj = setTimeout(() => ctrl.abort(), timeoutMs);
      const aviso = setTimeout(() => opts.onDespertando?.(true), 4_000);
      try {
        // JSON solo cuando el cuerpo es texto; con FormData el navegador pone el multipart y su frontera
        const cabeceras: Record<string, string> = typeof init?.body === "string" ? { "content-type": "application/json" } : {};
        const r = await f(`${base}${ruta}`, { ...init, signal: ctrl.signal, headers: { ...cabeceras, ...((init?.headers as Record<string, string>) ?? {}) } });
        if (r.ok) {
          const datos = (await r.json()) as T;
          clearTimeout(aviso);
          opts.onDespertando?.(false);
          return datos;
        }
        ultimo = new ApiError(r.status, await leerDetalle(r));
      } catch {
        ultimo = new ApiError(0, MENSAJES[0]);
      } finally {
        clearTimeout(reloj);
        clearTimeout(aviso);
      }
      if (!ultimo.transitorio || intento === reintentos) break;
      opts.onDespertando?.(true);
      await dormir(esperaBase * 2 ** intento);
    }
    opts.onDespertando?.(false);
    throw ultimo;
  }

  const post = <T>(ruta: string, cuerpo: unknown) => pedir<T>(ruta, { method: "POST", body: JSON.stringify(cuerpo) });

  return {
    health: () => pedir<Health>("/health"),
    forecast: () => pedir<Forecast>("/forecast"),
    quality: () => pedir<Quality>("/quality"),
    resumen: () => pedir<Resumen>("/resumen"),
    audit: (f: InvoiceIn) => post<AuditOut>("/audit", f),
    explain: (f: InvoiceIn) => post<ExplainOut>("/explain", f),
    asesor: (pregunta: string, factura: InvoiceIn) => post<AsesorOut>("/asesor", { pregunta, factura }),
    auditAnual: (facturas: InvoiceIn[]) => post<AnualOut>("/audit/anual", { facturas }),
    datadisAuditar: (cups: string, nif: string) => post<DatadisOut>("/datadis/auditar", { cups, nif, consentimiento: true }),
    encargo: (e: { nombre: string; contacto: string; cups: string; ahorro_anual_eur?: number; pdf_base64: string; ref?: string; consentimiento: true }) =>
      post<{ id: number; estado: string }>("/encargos", e),
    lead: (l: LeadIn) => post<{ id: number; estado: string }>("/leads", l),
    subir: (archivos: File[], sector?: string) => {
      const datos = new FormData();
      for (const a of archivos) datos.append("files", a, a.name);
      if (sector) datos.append("sector", sector);
      return pedir<{ resultados: UploadResult[] }>("/invoices/upload", { method: "POST", body: datos });
    },
    docsUrl: () => (base.startsWith("http") ? `${base}/docs` : null),
    /** Un paso del embudo, para medir la conversión. Sin reintentos ni esperas: si falla, no pasa nada. */
    evento: (nombre: string, ref?: string) => {
      f(`${base}/eventos`, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify(ref ? { evento: nombre, ref } : { evento: nombre }) }).catch(() => {});
    },
    /** Qué ha traído un enlace de invitación (código anónimo). */
    referidos: (codigo: string) => pedir<{ codigo: string; visita: number; factura_leida: number; firmado: number; documento_enviado: number }>(`/referidos/${encodeURIComponent(codigo)}`),
  };
}

export type Cliente = ReturnType<typeof crearCliente>;
