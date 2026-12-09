"""Extracción de facturas desde archivos (CSV, Excel, JSON, PDF, fotos, ZIP).

Importar el paquete registra todos los extractores; `extractor_for` elige el que toca.
"""

from energia_app.extraction import archive, document, tabular  # noqa: F401  (registran sus clases)
from energia_app.extraction.base import CAMPOS_FACTURA, ExtractedInvoice, InvoiceExtractor
from energia_app.extraction.registry import extractor_for, formatos_admitidos

__all__ = ["CAMPOS_FACTURA", "ExtractedInvoice", "InvoiceExtractor", "extractor_for", "formatos_admitidos"]
