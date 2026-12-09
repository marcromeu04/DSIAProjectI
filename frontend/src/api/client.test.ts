import { describe, expect, it, vi } from "vitest";
import { ApiError, crearCliente } from "./client";

const respuesta = (status: number, cuerpo: unknown) =>
  new Response(JSON.stringify(cuerpo), { status, headers: { "content-type": "application/json" } });

const factura = {
  id_factura: "T1", sector: "frio", provincia: "", tarifa: "6.1TD" as const, fecha_inicio: "2026-07-01", fecha_fin: "2026-08-01",
  potencia_contratada_kw: 150, potencia_maxima_kw: 96, consumo_kwh: 42000, reactiva_kvarh: 17500, importe_total_eur: 7350,
};

describe("cliente de la API", () => {
  it("reintenta un 503 y devuelve la respuesta buena", async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(respuesta(503, { detail: "No hay modelo cargado" })).mockResolvedValueOnce(respuesta(200, { status: "ok" }));
    const avisos: boolean[] = [];
    const c = crearCliente({ baseUrl: "/api", fetchImpl, esperaBaseMs: 1, onDespertando: (a) => avisos.push(a) });
    await expect(c.health()).resolves.toEqual({ status: "ok" });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(avisos).toContain(true);
    expect(avisos.at(-1)).toBe(false);
  });

  it("apaga el aviso de despertar aunque el cuerpo tarde más que el aviso en leerse", async () => {
    vi.useFakeTimers();
    try {
      let soltar: (v: unknown) => void = () => {};
      const lenta = { ok: true, status: 200, json: () => new Promise((r) => (soltar = r)) } as unknown as Response;
      const avisos: boolean[] = [];
      const c = crearCliente({ baseUrl: "/api", fetchImpl: vi.fn().mockResolvedValue(lenta), onDespertando: (a) => avisos.push(a) });
      const pendiente = c.health();
      await vi.advanceTimersByTimeAsync(5_000);
      soltar({ status: "ok" });
      await expect(pendiente).resolves.toEqual({ status: "ok" });
      expect(avisos.at(-1)).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reintenta los fallos de red", async () => {
    const fetchImpl = vi.fn().mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce(respuesta(200, { dia: "2026-12-01", horas: [], mejores_horas: [] }));
    const c = crearCliente({ baseUrl: "/api", fetchImpl, esperaBaseMs: 1 });
    await expect(c.forecast()).resolves.toMatchObject({ dia: "2026-12-01" });
  });

  it("no reintenta un 422 y enseña el motivo de la validación", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta(422, { detail: "Factura no válida: potencia_maxima_kw negativa" }));
    const c = crearCliente({ baseUrl: "/api", fetchImpl, esperaBaseMs: 1 });
    const error = await c.audit(factura).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(422);
    expect(error.message).toContain("potencia_maxima_kw negativa");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("convierte el 422 de Pydantic en texto legible", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta(422, { detail: [{ loc: ["body", "consumo_kwh"], msg: "Input should be a valid number" }] }));
    const c = crearCliente({ baseUrl: "/api", fetchImpl, esperaBaseMs: 1 });
    const error = await c.audit(factura).catch((e) => e);
    expect(error.message).toBe("consumo_kwh: Input should be a valid number");
  });

  it("tras agotar los reintentos de un 502 da un error claro", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta(502, {}));
    const c = crearCliente({ baseUrl: "/api", fetchImpl, esperaBaseMs: 1, reintentos: 2 });
    const error = await c.explain(factura).catch((e) => e);
    expect(error.status).toBe(502);
    expect(error.message).toBe("El servicio de IA no responde ahora mismo.");
    expect(fetchImpl).toHaveBeenCalledTimes(3);
  });

  it("nunca manda X-API-Key: una clave dentro de una web estática la puede leer cualquiera", async () => {
    vi.stubEnv("VITE_AGENT_API_KEY", "clave-del-build");
    try {
      const fetchImpl = vi.fn().mockResolvedValue(respuesta(200, { status: "ok" }));
      await crearCliente({ baseUrl: "/api", fetchImpl }).health();
      expect(fetchImpl.mock.calls[0][1].headers).not.toHaveProperty("x-api-key");
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("usa la URL base sin barra final y enlaza a /docs solo si es absoluta", async () => {
    const fetchImpl = vi.fn().mockResolvedValue(respuesta(200, {}));
    const c = crearCliente({ baseUrl: "https://api.example.com/", fetchImpl });
    await c.quality();
    expect(fetchImpl.mock.calls[0][0]).toBe("https://api.example.com/quality");
    expect(c.docsUrl()).toBe("https://api.example.com/docs");
    expect(crearCliente({ baseUrl: "/api" }).docsUrl()).toBeNull();
  });
});
