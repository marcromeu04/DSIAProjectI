"""InvoiceAgent: de un archivo subido a una auditoría explicada, siempre en el mismo orden.

    recibir → extraer → (IA solo para huecos) → validar → auditar → explicar

Facade: la API, la CLI o un servidor MCP lo llaman igual. La IA propone, el código comprueba:
lo que se extrae pasa por el mismo validator.py de siempre, y si algo falta o no cuadra la factura
queda en «revisar» con la lista de campos, en lugar de dar una cifra inventada.
"""

from __future__ import annotations

import hashlib
import logging
from dataclasses import asdict, dataclass, field
from typing import Callable

import pandas as pd

from energia_app import metrics
from energia_app.ai_client import AIClient, AIClientError
from energia_app.cli import explain_request
from energia_app.exceptions import DataLoadError
from energia_app.extraction import CAMPOS_FACTURA, ExtractedInvoice, extractor_for
from energia_app.validator import VALID_TARIFFS, validate_invoices

logger = logging.getLogger("energia_agent")

ESTADOS = ("ok", "revisar", "fuera_de_alcance", "error")


@dataclass
class InvoiceResult:
    nombre: str
    estado: str
    campos: dict[str, object] = field(default_factory=dict)
    confianza: dict[str, float] = field(default_factory=dict)
    #: «P1»…«P6» → kW tal como los trae la factura, vacíos si no los trae. La auditoría usa el mayor
    #: de cada uno, que es el que está en `campos` (ver DESIGN.md, Parte B).
    potencias_contratadas_kw: dict[str, float] = field(default_factory=dict)
    maximetros_kw: dict[str, float] = field(default_factory=dict)
    campos_dudosos: list[str] = field(default_factory=list)
    motivos: list[str] = field(default_factory=list)
    auditoria: dict[str, object] | None = None
    explicacion: dict[str, str] | None = None
    cups_enmascarado: str | None = None
    id_factura: str | None = None

    def to_dict(self) -> dict:
        return asdict(self)


class InvoiceAgent:
    def __init__(self, ai_client: AIClient, mejores_horas: Callable[[], list[str]] | None = None):
        self.ai = ai_client
        self.mejores_horas = mejores_horas or (lambda: [])

    def process(self, datos: bytes, nombre: str, sector: str | None = None, tipo_mime: str | None = None) -> list[InvoiceResult]:
        try:
            extraidas = extractor_for(nombre, tipo_mime).extract(datos, nombre)
        except DataLoadError as exc:
            return [InvoiceResult(nombre=nombre, estado="error", motivos=[str(exc)])]
        huella = hashlib.sha256(datos).hexdigest()[:12]
        return [self._una(x, nombre, sector, f"{huella}-{i}") for i, x in enumerate(extraidas)]

    def _una(self, x: ExtractedInvoice, nombre: str, sector: str | None, id_defecto: str) -> InvoiceResult:
        if x.error:  # archivo descartado (p. ej. un miembro rechazado de un ZIP): no hay nada que revisar
            return InvoiceResult(nombre=x.origen or nombre, estado="error", motivos=[x.error])
        # Si faltan campos y hay IA real, se le piden solo esos (con confianza baja: hay que revisarlos)
        if x.faltan() and x.texto:
            try:
                for k, v in self.ai.extract_fields(x.texto, x.faltan()).items():
                    x.campos[k], x.confianza[k] = v, 0.6
            except AIClientError as exc:
                x.avisos.append(f"La IA no ha podido completar los huecos: {exc}")

        r = InvoiceResult(nombre=x.origen or nombre, estado="ok", campos=dict(x.campos), confianza=dict(x.confianza),
                          potencias_contratadas_kw=dict(x.potencias_contratadas_kw), maximetros_kw=dict(x.maximetros_kw),
                          cups_enmascarado=x.cups_enmascarado, id_factura=x.id_factura or id_defecto, motivos=list(x.avisos))
        tarifa = str(x.campos.get("tarifa", ""))
        if tarifa.startswith("2.0"):
            r.estado = "fuera_de_alcance"
            r.motivos.append("Tarifa 2.0TD (menos de 15 kW): es un suministro doméstico o pequeño, fuera del alcance de este servicio.")
            return r
        if tarifa and tarifa not in VALID_TARIFFS:
            r.estado = "fuera_de_alcance"
            r.motivos.append(f"Tarifa {tarifa}: este servicio audita 3.0TD y 6.1TD.")
            return r
        faltan = x.faltan()
        r.campos_dudosos = sorted(set(faltan) | set(x.dudosos()))
        if faltan:
            r.estado = "revisar"
            r.motivos.append(f"No se han podido leer: {', '.join(faltan)}. Complétalos a mano.")
            return r

        fila = {**{c: x.campos[c] for c in CAMPOS_FACTURA}, "id_factura": r.id_factura,
                "sector": sector or str(x.campos.get("sector") or "sin_indicar"), "provincia": ""}
        resultado = validate_invoices(pd.DataFrame([fila]))
        if resultado.n_invalid:
            r.estado = "revisar"
            r.motivos.append(f"Los datos leídos no pasan la validación: {resultado.invalid['motivo'].iloc[0]}.")
            return r
        if r.campos_dudosos:
            r.estado = "revisar"
            r.motivos.append(f"Comprueba estos campos antes de fiarte: {', '.join(r.campos_dudosos)}.")

        auditada = metrics.with_savings(resultado.valid).iloc[0]
        r.auditoria = {
            "id_factura": r.id_factura,
            "potencia_contratada_kw": float(auditada["potencia_contratada_kw"]),
            "potencia_optima_kw": float(auditada["potencia_optima_kw"]),
            "ahorro_potencia_eur": round(float(auditada["ahorro_potencia_eur"]), 2),
            "penalizacion_reactiva_eur": round(float(auditada["penalizacion_reactiva_eur"]), 2),
        }
        try:
            resp = self.ai.explain(explain_request(resultado.valid, r.id_factura, self.mejores_horas()))
            r.explicacion = {"provider": resp.provider, "model": resp.model, "text": resp.text}
        except AIClientError as exc:
            r.motivos.append(f"Sin explicación: {exc}")
        logger.info("factura procesada estado=%s origen=%s", r.estado, nombre.rsplit(".", 1)[-1])
        return r
