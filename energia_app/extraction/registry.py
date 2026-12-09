"""Registro de extractores (mismo patrón que features/registry.py): un formato nuevo es una clase
nueva con @register, sin tocar a quien los usa."""

from __future__ import annotations

from energia_app.exceptions import DataLoadError
from energia_app.extraction.base import InvoiceExtractor

_EXTRACTORES: list[InvoiceExtractor] = []


def register(cls: type[InvoiceExtractor]) -> type[InvoiceExtractor]:
    _EXTRACTORES.append(cls())
    return cls


def formatos_admitidos() -> list[str]:
    return sorted({e for x in _EXTRACTORES for e in x.extensiones})


def extractor_for(nombre: str, tipo_mime: str | None = None) -> InvoiceExtractor:
    for x in _EXTRACTORES:
        if x.can_handle(nombre, tipo_mime):
            return x
    raise DataLoadError(f"Formato no admitido: {nombre}. Admitidos: {', '.join(formatos_admitidos())}")
