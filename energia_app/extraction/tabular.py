"""CSV, Excel y JSON: las columnas ya vienen con nombre, así que se leen directamente (confianza 1)."""

from __future__ import annotations

import json

import pandas as pd

from energia_app.exceptions import DataLoadError
from energia_app.extraction.base import CAMPOS_FACTURA, ExtractedInvoice, InvoiceExtractor
from energia_app.extraction.registry import register
from energia_app.loader import read_invoice_table


def _filas(frame: pd.DataFrame, nombre: str) -> list[ExtractedInvoice]:
    faltan = [c for c in CAMPOS_FACTURA if c not in frame.columns]
    if faltan:
        raise DataLoadError(f"{nombre}: faltan columnas {faltan}")
    salida = []
    for i, fila in frame.reset_index(drop=True).iterrows():
        campos = {c: (None if pd.isna(fila[c]) else fila[c]) for c in CAMPOS_FACTURA}
        for c in ("fecha_inicio", "fecha_fin"):
            if campos[c] is not None:
                campos[c] = str(pd.to_datetime(campos[c]).date())
        x = ExtractedInvoice(origen=f"{nombre}#{i + 1}", campos={k: v for k, v in campos.items() if v is not None},
                             id_factura=str(fila["id_factura"]) if "id_factura" in frame.columns else None)
        x.confianza = {c: 1.0 for c in x.campos}
        if "sector" in frame.columns and not pd.isna(fila["sector"]):
            x.campos["sector"] = str(fila["sector"])
        salida.append(x)
    return salida


@register
class TabularExtractor(InvoiceExtractor):
    extensiones = ("csv", "xlsx", "json")

    def extract(self, datos: bytes, nombre: str) -> list[ExtractedInvoice]:
        ext = nombre.lower().rsplit(".", 1)[-1]
        try:
            if ext in ("csv", "xlsx"):
                frame = read_invoice_table(datos, ext)
            else:
                cuerpo = json.loads(datos.decode("utf-8"))
                frame = pd.DataFrame(cuerpo if isinstance(cuerpo, list) else [cuerpo])
        except (ValueError, UnicodeDecodeError) as exc:
            raise DataLoadError(f"{nombre}: no se puede leer ({exc})") from exc
        if frame.empty:
            raise DataLoadError(f"{nombre}: no contiene facturas")
        return _filas(frame, nombre)
