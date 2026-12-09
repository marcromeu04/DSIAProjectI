"""Contrato común de los extractores: de un archivo a una o varias facturas con su confianza.

Strategy: cada formato es una clase con el mismo par de métodos. Quien la usa (InvoiceAgent)
no sabe si viene de un CSV o de un PDF.
"""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field

# Campos que necesita la auditoría (los de InvoiceIn, salvo id, sector y provincia, que se completan aparte)
CAMPOS_FACTURA: tuple[str, ...] = (
    "tarifa", "fecha_inicio", "fecha_fin", "potencia_contratada_kw", "potencia_maxima_kw",
    "consumo_kwh", "reactiva_kvarh", "importe_total_eur",
)


@dataclass
class ExtractedInvoice:
    """Lo que se ha podido leer de una factura. Un campo que no se ha encontrado no aparece en `campos`."""

    origen: str
    campos: dict[str, object] = field(default_factory=dict)
    confianza: dict[str, float] = field(default_factory=dict)
    #: desglose por periodo, «P1»…«P6» → kW, solo los periodos que trae la factura; vacío si no lo trae.
    #: Son informativos: la auditoría usa la potencia contratada mayor y el maxímetro mayor, que viajan
    #: en `campos` como potencia_contratada_kw y potencia_maxima_kw (ver DESIGN.md, Parte B).
    potencias_contratadas_kw: dict[str, float] = field(default_factory=dict)
    maximetros_kw: dict[str, float] = field(default_factory=dict)
    id_factura: str | None = None
    cups_enmascarado: str | None = None
    avisos: list[str] = field(default_factory=list)
    #: puesto cuando este archivo no se ha podido o no se debe leer (p. ej. un miembro rechazado de un
    #: ZIP): no es una factura «a revisar» a mano, es un archivo descartado con su motivo
    error: str | None = None
    #: texto del documento, solo en memoria, para que la IA complete huecos; nunca se devuelve ni se guarda
    texto: str = field(default="", repr=False)

    def faltan(self) -> list[str]:
        return [c for c in CAMPOS_FACTURA if self.campos.get(c) in (None, "")]

    def dudosos(self, umbral: float = 0.7) -> list[str]:
        return [c for c in CAMPOS_FACTURA if c in self.campos and self.confianza.get(c, 0.0) < umbral]


class InvoiceExtractor(ABC):
    """Un formato de archivo."""

    #: extensiones que reconoce (sin punto), para el registro y para el mensaje de formatos admitidos
    extensiones: tuple[str, ...] = ()

    def can_handle(self, nombre: str, tipo_mime: str | None = None) -> bool:
        return nombre.lower().rsplit(".", 1)[-1] in self.extensiones

    @abstractmethod
    def extract(self, datos: bytes, nombre: str) -> list[ExtractedInvoice]:
        """Devuelve las facturas que haya en el archivo. Si no se puede leer, lanza DataLoadError."""
