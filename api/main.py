"""API del agente de ahorro energético: uvicorn api.main:app --port 5500

Expone el núcleo de energia_app sin reescribirlo:
  GET  /health    estado del servicio, del modelo y de los datos
  GET  /forecast  precio previsto para cada hora de mañana y mejores horas
  POST /audit     una factura → ahorro por potencia y penalización por reactiva
  POST /invoices/upload  facturas en cualquier formato (X-API-Key si AGENT_API_KEY está puesta)
  POST /explain   una factura → explicación en lenguaje llano (mock o Hugging Face)
  GET  /quality   error real del modelo en los últimos 7 días con datos
  GET  /metrics   métricas para Prometheus
"""

from __future__ import annotations

import logging
import os
import hashlib
import secrets
import time
from typing import Annotated
from contextlib import asynccontextmanager
from pathlib import Path

import pandas as pd
from dotenv import load_dotenv
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import Response
from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest
from pydantic import BaseModel, Field

from api.leads import Leads
from api.referidos import Referidos
from energia_app import metrics
from energia_app.ai_client import AIClient, AIClientError
from energia_app.asesor import Contexto, responder
from energia_app.datadis import DatadisCliente, DatadisError, a_facturas
from energia_app.identificadores import enmascarar, validar_cups, validar_nif
from energia_app.extraction import formatos_admitidos
from energia_app.invoice_agent import InvoiceAgent
from energia_app.cli import explain_request
from energia_app.features.builder import price_series
from energia_app.loader import load_invoices, load_prices
from energia_app.modeling.bundle import ModelBundle
from energia_app.validator import VALID_TARIFFS, validate_invoices, validate_prices

logger = logging.getLogger("energia_api")


# Pasos del embudo de la web. Solo se cuentan (Prometheus); ni IP, ni usuario, ni contenido.
EVENTOS_EMBUDO = frozenset({
    "visita", "herramienta_vista", "hero_subir", "hero_ejemplo", "ejemplo", "subida", "factura_leida",
    "accion_marcada", "explicar", "compartir", "calendario", "hora_explorada", "ajustes",
    "sector_elegido", "calculadora", "calculo_visto", "asesor_abierto", "asesor_pregunta", "asesor_voz", "tour_iniciado", "tour_completado", "recordatorio_mensual", "compartir_whatsapp", "compartir_linkedin", "enlace_copiado", "firma_abierta", "firmado", "documento_descargado", "documento_enviado",
})


class LimitePorIP:
    """Ventana deslizante en memoria: como mucho `maximo` peticiones por IP cada `ventana` segundos.

    Frena el scraping y la extracción del modelo a base de miles de consultas. En memoria basta para
    una instancia; con varias réplicas, el mismo contador iría en Redis o en el proxy (Cloudflare, WAF).
    """

    def __init__(self, maximo: int, ventana: float = 60.0) -> None:
        self.maximo, self.ventana = maximo, ventana
        self.vistas: dict[str, list[float]] = {}

    def permite(self, clave: str, ahora: float) -> bool:
        lista = [t for t in self.vistas.get(clave, []) if ahora - t < self.ventana]
        if len(lista) >= self.maximo:
            self.vistas[clave] = lista
            return False
        lista.append(ahora)
        self.vistas[clave] = lista
        if len(self.vistas) > 50_000:  # que la memoria no crezca sin límite
            self.vistas = {k: v for k, v in self.vistas.items() if v and ahora - v[-1] < self.ventana}
        return True


# Peticiones por minuto y por IP. Las caras (IA, lectura de documentos) van más justas.
LIMITES = {"/explain": 10, "/invoices/upload": 10, "/asesor": 30, "/eventos": 120, "/leads": 5,
           "/datadis/auditar": 6, "/encargos": 5}
LIMITE_GENERAL = 90
CABECERAS_SEGURIDAD = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Resource-Policy": "same-site",
}


def ip_cliente(request: Request) -> str:
    """IP del cliente. Detrás de un proxy de confianza, la última entrada de X-Forwarded-For (la que
    añade ese proxy, no las que pueda traer la petición); en cualquier otro caso, la de la conexión."""
    par = request.client.host if request.client else "?"
    confianza = {p.strip() for p in os.getenv("TRUSTED_PROXIES", "").split(",") if p.strip()}
    if par in confianza:
        partes = [p.strip() for p in request.headers.get("x-forwarded-for", "").split(",") if p.strip()]
        if partes:
            return partes[-1]
    return par


class EventoIn(BaseModel):
    """Un paso del embudo de conversión de la web."""

    evento: str = Field(max_length=40, examples=["factura_leida"])
    ref: str | None = Field(default=None, max_length=12, description="Código de invitación anónimo, si llegó por un enlace compartido")


class LeadIn(BaseModel):
    """Una pyme que pide que le gestionemos el ahorro, o alguien que reclama su recompensa por invitar."""

    tipo: str = Field(pattern="^(gestion|recompensa)$")
    nombre: str = Field(min_length=2, max_length=80)
    empresa: str = Field(default="", max_length=120)
    contacto: str = Field(min_length=6, max_length=120, pattern=r"^([^@\s]+@[^@\s]+\.[^@\s]+|\+?[0-9 ]{9,15})$",
                          description="Email o teléfono")
    mensaje: str = Field(default="", max_length=500)
    ahorro_anual_eur: float | None = Field(default=None, ge=0, le=10_000_000)
    ref: str | None = Field(default=None, max_length=12)
    codigo_propio: str | None = Field(default=None, max_length=12)
    consentimiento: bool


VERSION_CONSENTIMIENTO_DATADIS = "datadis-v1-2026-12-06"


class DatadisIn(BaseModel):
    """CUPS y NIF del titular, con su consentimiento expreso para consultar Datadis (6 meses, revocable)."""

    cups: str = Field(min_length=20, max_length=26)
    nif: str = Field(min_length=9, max_length=12)
    sector: str = Field(default="sin_indicar", max_length=40)
    consentimiento: bool
    version: str = Field(default=VERSION_CONSENTIMIENTO_DATADIS, max_length=40)


class EncargoIn(BaseModel):
    """El paquete firmado de «una firma»: autorización + encargo de gestión + cartas, en un PDF."""

    nombre: str = Field(min_length=2, max_length=80)
    contacto: str = Field(min_length=6, max_length=120, pattern=r"^([^@\s]+@[^@\s]+\.[^@\s]+|\+?[0-9 ]{9,15})$")
    cups: str = Field(default="", max_length=26)
    ahorro_anual_eur: float | None = Field(default=None, ge=0, le=10_000_000)
    pdf_base64: str = Field(min_length=100, max_length=3_000_000)
    ref: str | None = Field(default=None, max_length=12)
    consentimiento: bool


class FacturasIn(BaseModel):
    """Varias facturas del mismo suministro (idealmente, las de los últimos 12 meses)."""

    facturas: list["InvoiceIn"] = Field(min_length=1, max_length=24)


class AsesorIn(BaseModel):
    """Pregunta al asesor de voz sobre una factura (la que el cliente tiene en pantalla)."""

    pregunta: str = Field(min_length=1, max_length=300, examples=["¿Cuánto voy a ahorrar?"])
    factura: "InvoiceIn"


class InvoiceIn(BaseModel):
    """Una factura, con las mismas columnas que el CSV del Proyecto I."""

    id_factura: str = "WEB"
    sector: str = Field(examples=["carpinteria"])
    provincia: str = ""
    tarifa: str = Field(examples=["3.0TD"])
    fecha_inicio: str = Field(examples=["2026-06-01"])
    fecha_fin: str = Field(examples=["2026-07-01"])
    potencia_contratada_kw: float = Field(examples=[30])
    potencia_maxima_kw: float = Field(examples=[18.5])
    consumo_kwh: float = Field(examples=[2500])
    reactiva_kvarh: float = Field(examples=[900])
    importe_total_eur: float = Field(examples=[480.0])


class Metrics:
    """Métricas Prometheus en un registro propio (así cada app de test empieza de cero)."""

    def __init__(self) -> None:
        self.registry = CollectorRegistry()
        self.requests = Counter("energia_requests_total", "Peticiones por endpoint y código",
                                ["endpoint", "status"], registry=self.registry)
        self.latency = Histogram("energia_request_latency_seconds", "Latencia por endpoint",
                                 ["endpoint"], registry=self.registry)
        self.forecasts = Counter("energia_forecast_count_total", "Previsiones de precio servidas",
                                 registry=self.registry)
        self.audits = Counter("energia_audit_count_total", "Facturas auditadas", registry=self.registry)
        self.uploads = Counter("facturas_procesadas_total", "Facturas subidas y procesadas, por estado",
                               ["estado"], registry=self.registry)
        self.limitadas = Counter("circuito_peticiones_limitadas_total", "Peticiones cortadas por el límite por IP",
                                 ["endpoint"], registry=self.registry)
        self.embudo = Counter("circuito_embudo_total", "Pasos del embudo de la web, por evento",
                              ["evento"], registry=self.registry)
        self.mae_model = Gauge("energia_model_mae_7d", "MAE real del modelo, media de 7 días (EUR/MWh)",
                               registry=self.registry)
        self.mae_baseline = Gauge("energia_baseline_mae_7d", "MAE del baseline, media de 7 días (EUR/MWh)",
                                  registry=self.registry)


def create_app(prices_path: Path | None = None, model_path: Path | None = None) -> FastAPI:
    """Crea la app. Las rutas llegan por argumento (tests) o por entorno (Docker/Kubernetes)."""
    load_dotenv()
    prices_path = Path(prices_path or os.getenv("PRICES_PATH", "data/raw/precios_pvpc.csv"))
    model_path = Path(model_path or os.getenv("MODEL_PATH", "models/modelo_precio.joblib"))
    invoices_path = Path(os.getenv("INVOICES_PATH", "data/raw/facturas_luz.csv"))
    referidos = Referidos(os.getenv("REFERIDOS_DB", "data/referidos.sqlite"))
    leads = Leads(os.getenv("LEADS_DB", os.getenv("REFERIDOS_DB", "data/referidos.sqlite")))
    m = Metrics()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        # Se carga una sola vez al arrancar; si algo falta, el servicio arranca "degraded"
        app.state.prices, app.state.model, app.state.quality, app.state.resumen = None, None, None, None
        try:  # la media de ahorro sale de las facturas del proyecto, con el mismo motor que /audit
            app.state.resumen = metrics.savings_summary(validate_invoices(load_invoices(invoices_path)).valid)
        except Exception as exc:
            logger.error("Sin resumen de ahorro: %s", exc)
        try:
            app.state.model = ModelBundle.load(model_path)
            app.state.prices = price_series(validate_prices(load_prices(prices_path)).valid, app.state.model.target)
            app.state.quality = app.state.model.backtest(app.state.prices, n_days=7)
            m.mae_model.set(app.state.quality["mae_modelo_media"])
            m.mae_baseline.set(app.state.quality["mae_baseline_media"])
        except Exception as exc:  # datos o modelo ausentes: /health lo dirá
            logger.error("Arranque incompleto: %s", exc)
        yield

    app = FastAPI(title="Agente de ahorro energético", version="1.0", lifespan=lifespan)

    # CORS: solo los orígenes de CORS_ORIGINS (separados por comas) pueden llamar desde el navegador.
    # En Render, la URL de energia-front; en local, el servidor de Vite.
    origenes = [o.strip().rstrip("/") for o in os.getenv("CORS_ORIGINS", "http://localhost:5173").split(",") if o.strip()]
    app.add_middleware(CORSMiddleware, allow_origins=origenes, allow_methods=["GET", "POST"],
                       allow_headers=["Content-Type", "X-API-Key"])

    limites = {ruta: LimitePorIP(n) for ruta, n in LIMITES.items()}
    general = LimitePorIP(int(os.getenv("LIMITE_POR_MINUTO", LIMITE_GENERAL)))

    @app.middleware("http")
    async def proteger(request: Request, call_next):
        # Límite por IP. X-Forwarded-For solo cuenta si la conexión llega de un proxy de confianza
        # (TRUSTED_PROXIES, separados por comas); si no, cualquiera podría inventarse una IP por petición.
        ruta = request.url.path
        if ruta not in ("/health", "/metrics") and request.method != "OPTIONS":
            ip = ip_cliente(request)
            limite = limites.get(ruta, general)
            if not limite.permite(ip, time.monotonic()):
                m.limitadas.labels(ruta).inc()
                return Response('{"detail":"Demasiadas peticiones. Prueba en un minuto."}', status_code=429,
                                media_type="application/json", headers={"Retry-After": "60", **CABECERAS_SEGURIDAD})
        response = await call_next(request)
        for k, v in CABECERAS_SEGURIDAD.items():
            response.headers.setdefault(k, v)
        return response

    @app.middleware("http")
    async def observar(request: Request, call_next):
        # Cada petición cuenta y se cronometra; /metrics no se mide a sí mismo
        inicio = time.perf_counter()
        response = await call_next(request)
        if request.url.path != "/metrics":
            m.requests.labels(request.url.path, str(response.status_code)).inc()
            m.latency.labels(request.url.path).observe(time.perf_counter() - inicio)
        return response

    def _requiere(*partes: str) -> None:
        if "prices" in partes and app.state.prices is None:
            raise HTTPException(503, "No hay precios cargados")
        if "model" in partes and app.state.model is None:
            raise HTTPException(503, "No hay modelo cargado: ejecuta python -m energia_app.train")

    def _forecast() -> pd.DataFrame:
        return app.state.model.predict_next_day(app.state.prices)

    def _auditar(factura: InvoiceIn) -> pd.DataFrame:
        result = validate_invoices(pd.DataFrame([factura.model_dump()]))
        if result.n_invalid:
            raise HTTPException(422, f"Factura no válida: {result.invalid['motivo'].iloc[0]}")
        return result.valid

    @app.get("/health")
    def health() -> dict:
        ok = app.state.prices is not None and app.state.model is not None
        return {
            "status": "ok" if ok else "degraded",
            "model_loaded": app.state.model is not None,
            "price_hours": 0 if app.state.prices is None else len(app.state.prices),
            "prices_until": None if app.state.prices is None else str(app.state.prices.index.max()),
            "model": None if app.state.model is None else app.state.model.metadata.get("ganador"),
        }

    @app.get("/forecast")
    def forecast() -> dict:
        _requiere("prices", "model")
        prevision = _forecast()
        m.forecasts.inc()
        baratas = prevision.nsmallest(3, "precio_previsto_eur_mwh")
        return {
            "dia": str(prevision["fecha_hora"].iloc[0].date()),
            "horas": [{"hora": f"{t:%H:%M}", "precio_eur_mwh": float(p)}
                      for t, p in zip(prevision["fecha_hora"], prevision["precio_previsto_eur_mwh"], strict=True)],
            "mejores_horas": [f"{t:%H:%M}" for t in baratas["fecha_hora"]],
        }

    @app.post("/audit")
    def audit(factura: InvoiceIn) -> dict:
        fila = metrics.with_savings(_auditar(factura)).iloc[0]
        m.audits.inc()
        return {
            "id_factura": factura.id_factura,
            "potencia_contratada_kw": float(fila["potencia_contratada_kw"]),
            "potencia_optima_kw": float(fila["potencia_optima_kw"]),
            "ahorro_potencia_eur": round(float(fila["ahorro_potencia_eur"]), 2),
            "penalizacion_reactiva_eur": round(float(fila["penalizacion_reactiva_eur"]), 2),
        }

    @app.post("/audit/anual")
    def audit_anual(entrada: FacturasIn) -> dict:
        """Auditoría con varias facturas: la potencia se recomienda con el pico del año."""
        result = validate_invoices(pd.DataFrame([f.model_dump() for f in entrada.facturas]))
        if result.n_invalid:
            raise HTTPException(422, f"Factura no válida: {result.invalid['motivo'].iloc[0]}")
        if result.valid["tarifa"].nunique() > 1:
            raise HTTPException(422, "Las facturas parecen de suministros distintos (tarifas diferentes)")
        m.audits.inc()
        return metrics.audit_conjunto(result.valid)

    @app.post("/explain")
    def explain(factura: InvoiceIn) -> dict:
        valid = _auditar(factura)
        horas: list[str] = []
        if app.state.prices is not None and app.state.model is not None:
            horas = [f"{t:%H:%M}" for t in _forecast().nsmallest(3, "precio_previsto_eur_mwh")["fecha_hora"]]
        try:
            resp = AIClient.from_env().explain(explain_request(valid, factura.id_factura, horas))
        except AIClientError as exc:
            raise HTTPException(502, str(exc)) from exc
        return {"provider": resp.provider, "model": resp.model, "text": resp.text}

    @app.post("/asesor")
    def asesor(entrada: AsesorIn) -> dict:
        """Responde en 2 o 3 frases cómo ahorra el cliente con su factura, y qué enseñarle en la web."""
        f = entrada.factura
        fila = metrics.with_savings(_auditar(f)).iloc[0]
        horas: list[str] = []
        if app.state.prices is not None and app.state.model is not None:
            horas = [f"{t:%H:%M}" for t in _forecast().nsmallest(3, "precio_previsto_eur_mwh")["fecha_hora"]]
        ctx = Contexto(
            sector=f.sector, tarifa=f.tarifa, dias=int((fila["fecha_fin"] - fila["fecha_inicio"]).days),
            potencia_contratada_kw=float(fila["potencia_contratada_kw"]), potencia_maxima_kw=float(fila["potencia_maxima_kw"]),
            potencia_optima_kw=float(fila["potencia_optima_kw"]),
            ahorro_potencia_eur=round(float(fila["ahorro_potencia_eur"]), 2),
            penalizacion_reactiva_eur=round(float(fila["penalizacion_reactiva_eur"]), 2),
            importe_total_eur=float(fila["importe_total_eur"]), mejores_horas=sorted(horas),
        )
        try:
            ai = AIClient.from_env()
        except AIClientError:
            ai = None
        r = responder(entrada.pregunta, ctx, ai)
        return {"intencion": r.intencion, "texto": r.texto, "acciones": r.acciones, "fuente": r.fuente,
                "provider": "mock" if ai is None or ai.mode == "mock" else "huggingface"}

    @app.get("/quality")
    def quality() -> dict:
        _requiere("prices", "model")
        return app.state.quality

    MAX_SUBIDA = 15 * 1024 * 1024
    cache_subidas: dict[str, tuple[float, list[dict]]] = {}  # sha256 → (cuándo, resultados): idempotencia 24 h

    def _requiere_clave(enviada: str | None) -> None:
        """Puerta para agentes externos. Se lee del entorno en cada petición, así la clave se puede
        rotar sin reiniciar. Si AGENT_API_KEY no está puesta, la subida queda abierta como hasta ahora:
        en la web estática la clave iría dentro del bundle, o sea que sería pública de todos modos.
        """
        esperada = os.getenv("AGENT_API_KEY", "")
        if not esperada:
            return
        # compare_digest: el tiempo de respuesta no delata cuántos caracteres ha acertado quien prueba
        if not enviada or not secrets.compare_digest(enviada.encode(), esperada.encode()):
            raise HTTPException(401, "Falta la cabecera X-API-Key o no coincide")

    @app.post("/invoices/upload")
    async def upload(files: Annotated[list[UploadFile], File()], sector: Annotated[str | None, Form()] = None,
                     x_api_key: Annotated[str | None, Header()] = None) -> dict:
        """Sube una o varias facturas (PDF, CSV, Excel, JSON, foto o un ZIP con varias) y devuelve, por
        factura, los campos leídos, los dudosos, la auditoría y la explicación. Vive solo en memoria."""
        _requiere_clave(x_api_key)
        admitidos = set(formatos_admitidos())
        datos: list[tuple[str, bytes, str | None]] = []
        total = 0
        for f in files:
            nombre = f.filename or "archivo"
            if nombre.lower().rsplit(".", 1)[-1] not in admitidos:
                raise HTTPException(415, f"Formato no admitido: {nombre}. Admitidos: {', '.join(sorted(admitidos))}")
            contenido = await f.read()
            total += len(contenido)
            if total > MAX_SUBIDA:
                raise HTTPException(413, "La subida supera 15 MB")
            datos.append((nombre, contenido, f.content_type))
        horas: list[str] = []
        if app.state.prices is not None and app.state.model is not None:
            horas = [f"{t:%H:%M}" for t in _forecast().nsmallest(3, "precio_previsto_eur_mwh")["fecha_hora"]]
        try:
            ai = AIClient.from_env()
        except AIClientError as exc:
            raise HTTPException(502, str(exc)) from exc
        agente = InvoiceAgent(ai, lambda: horas)
        ahora = time.time()
        resultados = []
        for nombre, contenido, mime in datos:
            clave = hashlib.sha256(contenido + (sector or "").encode()).hexdigest()
            guardado = cache_subidas.get(clave)
            if guardado and ahora - guardado[0] < 24 * 3600:
                resultados += [{**r, "repetida": True} for r in guardado[1]]
                continue
            salida = [r.to_dict() for r in agente.process(contenido, nombre, sector=sector, tipo_mime=mime)]
            cache_subidas[clave] = (ahora, salida)
            for r in salida:
                m.uploads.labels(r["estado"]).inc()
            resultados += [{**r, "repetida": False} for r in salida]
        return {"resultados": resultados}

    @app.get("/resumen")
    def resumen(request: Request) -> dict:
        """Media de ahorro en las facturas del proyecto y las reglas exactas con las que se calcula."""
        if request.app.state.resumen is None:
            raise HTTPException(503, "Resumen no disponible: faltan las facturas del proyecto")
        return {**request.app.state.resumen, "reglas": metrics.reglas(),
                "fuente": "Facturas de ejemplo del proyecto (sintéticas) calculadas con los peajes y cargos regulados de 2026 (BOE)"}

    @app.post("/eventos", status_code=204)
    def evento(e: EventoIn) -> Response:
        if e.evento not in EVENTOS_EMBUDO:
            raise HTTPException(422, f"Evento desconocido: {e.evento}")
        m.embudo.labels(e.evento).inc()
        if e.ref and referidos.sumar(e.ref, e.evento):
            m.embudo.labels(f"ref_{e.evento}").inc()
        return Response(status_code=204)

    @app.post("/leads", status_code=201)
    def nuevo_lead(lead: LeadIn) -> dict:
        """Guarda una petición de contacto. Solo con consentimiento y con el servicio activado por el titular."""
        if os.getenv("LEADS_ACTIVOS") != "1":
            raise HTTPException(503, "Todavía no aceptamos peticiones de contacto")
        if not lead.consentimiento:
            raise HTTPException(422, "Hace falta tu consentimiento para que te contactemos")
        datos = lead.model_dump(exclude={"consentimiento"})
        for k in ("ref", "codigo_propio"):
            if datos[k] and not Referidos.valido(datos[k]):
                datos[k] = None
        lead_id = leads.guardar(datos)
        m.embudo.labels(f"lead_{lead.tipo}").inc()
        logger.info("nuevo lead id=%s tipo=%s", lead_id, lead.tipo)  # sin datos personales en el log
        return {"id": lead_id, "estado": "recibido"}

    def _auditar_datadis(entrada: DatadisIn) -> dict:
        if not entrada.consentimiento:
            raise HTTPException(422, "Hace falta tu consentimiento para consultar tus datos en Datadis")
        if not validar_cups(entrada.cups) or not validar_nif(entrada.nif):
            raise HTTPException(422, "Revisa el CUPS y el NIF: alguno no pasa su control")
        try:
            datos = DatadisCliente.from_env().suministro(entrada.cups.upper().replace(" ", ""), entrada.nif.upper().replace(" ", ""))
        except DatadisError as exc:
            raise HTTPException(502, str(exc)) from exc
        if datos.tarifa not in VALID_TARIFFS:
            raise HTTPException(422, f"Tarifa {datos.tarifa}: este servicio audita 3.0TD y 6.1TD")
        result = validate_invoices(a_facturas(datos, entrada.sector))
        if result.valid.empty:
            raise HTTPException(422, "Datadis no ha devuelto meses suficientes para auditar")
        prueba = leads.guardar_consentimiento(enmascarar(entrada.cups), enmascarar(entrada.nif, 2), entrada.version)
        m.embudo.labels("datadis_auditado").inc()
        meses = [{"mes": str(r.fecha_inicio.date())[:7], "maximetro_kw": float(r.potencia_maxima_kw)} for r in result.valid.itertuples()]
        return {**metrics.audit_conjunto(result.valid), "fuente": "datadis", "meses": meses,
                "consentimiento": {"caduca": prueba["caduca"], "version": prueba["version"]}}

    @app.post("/datadis/auditar")
    def datadis_auditar(entrada: DatadisIn) -> dict:
        """Público solo con datos simulados. Con datos reales, nadie anónimo puede pedir los datos de un CUPS ajeno
        diciendo un NIF: la consulta la lanza el titular del servicio tras revisar la autorización firmada."""
        if os.getenv("DATADIS_ACTIVO") != "1":
            raise HTTPException(503, "La conexión con Datadis todavía no está activa")
        if DatadisCliente.from_env().modo != "mock":
            # Mensaje genérico: no revela si ese CUPS o NIF existe o ha autorizado a nadie
            raise HTTPException(403, "revision_manual: revisaremos tu autorización firmada y te enviaremos el resultado con tus datos oficiales")
        return _auditar_datadis(entrada)

    @app.post("/admin/datadis/auditar")
    def admin_datadis_auditar(entrada: DatadisIn, x_admin_token: Annotated[str | None, Header()] = None) -> dict:
        """Para el titular del servicio, con ADMIN_TOKEN, después de revisar el encargo firmado del cliente."""
        clave = os.getenv("ADMIN_TOKEN")
        if not clave:
            raise HTTPException(404, "Not Found")
        if not x_admin_token or not secrets.compare_digest(x_admin_token, clave):
            raise HTTPException(401, "Clave incorrecta")
        return _auditar_datadis(entrada)

    @app.post("/encargos", status_code=201)
    def nuevo_encargo(e: EncargoIn) -> dict:
        """Guarda el PDF firmado (permisos solo del titular) y crea el lead. Activado con LEADS_ACTIVOS=1."""
        if os.getenv("LEADS_ACTIVOS") != "1":
            raise HTTPException(503, "Todavía no aceptamos encargos")
        if not e.consentimiento:
            raise HTTPException(422, "Hace falta tu consentimiento")
        import base64
        import binascii

        try:
            pdf = base64.b64decode(e.pdf_base64, validate=True)
        except binascii.Error as exc:
            raise HTTPException(422, "El documento no es válido") from exc
        if not pdf.startswith(b"%PDF-"):
            raise HTTPException(422, "El documento no es un PDF")
        carpeta = Path(os.getenv("ENCARGOS_DIR", str(Path.home() / ".local/share/circuito/encargos")))
        carpeta.mkdir(parents=True, exist_ok=True, mode=0o700)
        lead_id = leads.guardar({"tipo": "encargo", "nombre": e.nombre, "contacto": e.contacto, "ahorro_anual_eur": e.ahorro_anual_eur,
                                 "mensaje": f"CUPS {enmascarar(e.cups)}" if e.cups else "",
                                 "ref": e.ref if e.ref and Referidos.valido(e.ref) else None})
        destino = carpeta / f"encargo-{lead_id:05d}.pdf"
        destino.write_bytes(pdf)
        destino.chmod(0o600)
        m.embudo.labels("encargo").inc()
        logger.info("nuevo encargo id=%s", lead_id)
        return {"id": lead_id, "estado": "recibido"}

    @app.get("/admin/encargos/{lead_id}")
    def ver_encargo(lead_id: int, x_admin_token: Annotated[str | None, Header()] = None) -> Response:
        clave = os.getenv("ADMIN_TOKEN")
        if not clave:
            raise HTTPException(404, "Not Found")
        if not x_admin_token or not secrets.compare_digest(x_admin_token, clave):
            raise HTTPException(401, "Clave incorrecta")
        ruta = Path(os.getenv("ENCARGOS_DIR", str(Path.home() / ".local/share/circuito/encargos"))) / f"encargo-{lead_id:05d}.pdf"
        if not ruta.exists():
            raise HTTPException(404, "No existe ese encargo")
        return Response(ruta.read_bytes(), media_type="application/pdf")

    @app.get("/admin/leads")
    def ver_leads(x_admin_token: Annotated[str | None, Header()] = None) -> dict:
        """Solo para el titular, con la clave ADMIN_TOKEN. Sin clave configurada, no existe."""
        clave = os.getenv("ADMIN_TOKEN")
        if not clave:
            raise HTTPException(404, "Not Found")
        if not x_admin_token or not secrets.compare_digest(x_admin_token, clave):
            raise HTTPException(401, "Clave incorrecta")
        return {"leads": leads.listar()}

    @app.get("/referidos/{codigo}")
    def resumen_referidos(codigo: str) -> dict:
        """Qué ha traído un enlace de invitación: visitas, facturas leídas y firmas. Sin datos personales."""
        if not Referidos.valido(codigo):
            raise HTTPException(422, "Código de invitación no válido")
        return {"codigo": codigo, **referidos.resumen(codigo)}

    @app.get("/metrics")
    def prometheus_metrics() -> Response:
        return Response(generate_latest(m.registry), media_type=CONTENT_TYPE_LATEST)

    return app


app = create_app()
