"""PDF y fotos: documentos sin columnas.

PDF con texto → se extrae el texto (pypdf) y un lector de reglas busca cada campo con las etiquetas
habituales de las facturas españolas (potencia contratada P1–P6, maxímetro, energía activa y reactiva,
importe, periodo, tarifa). Es determinista, gratis y no inventa: si un campo no aparece, no se rellena.
Si faltan campos y hay IA real (AI_MODE=hf), se le pide solo lo que falta, con confianza baja.
Fotos y PDF escaneados necesitan una IA con visión: sin ella la factura queda para revisar.
"""

from __future__ import annotations

import io
import re

from energia_app.exceptions import DataLoadError
from energia_app.extraction.base import ExtractedInvoice, InvoiceExtractor
from energia_app.extraction.registry import register

NUM = r"(\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?)"
FECHA = r"(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})"


def numero_es(texto: str) -> float:
    """'42.000' → 42000; '7.350,00' → 7350.0; '96,0' → 96.0; '88.4' → 88.4."""
    t = texto.strip()
    if "," in t:
        return float(t.replace(".", "").replace(",", "."))
    if re.fullmatch(r"\d{1,3}(?:\.\d{3})+", t):
        return float(t.replace(".", ""))
    return float(t)


def _fecha_iso(d: str, m: str, a: str) -> str:
    return f"{int(a):04d}-{int(m):02d}-{int(d):02d}"


def _es_fila_de_tabla(resto: str) -> bool:
    """Una fila de la tabla por periodos solo trae números y unidades: quitados esos, no queda nada.

    Así se distingue «150 150 150 150 150 150» de una línea de importes con varios números
    («150 kW × 3,50 €/kW día = 45,00 €»), donde el segundo número no es la potencia de P2.
    """
    sobra = re.sub(r"kWh?|kVArh?", " ", re.sub(NUM, " ", resto), flags=re.IGNORECASE)
    return not re.sub(r"[\s|:;,.()\[\]-]", "", sobra)


def _valores_fila(texto: str, etiqueta: str) -> tuple[list[float], dict[str, float]]:
    """Números de las líneas que empiezan por la etiqueta, y los que son de un periodo P1…P6.

    Hay dos maneras de dar los periodos y se admiten las dos: una fila de tabla («Maxímetro (kW) 88,4
    96,0 …») los reparte por posición, y una línea por periodo («Maxímetro P1: 51,2 kW») lleva el suyo
    escrito. Un número suelto entre texto (el «Potencia máxima demandada 96,0 kW» del resumen) cuenta
    para el total, pero no se atribuye a ningún periodo: eso sería inventarlo.
    """
    valores: list[float] = []
    periodos: dict[str, float] = {}
    for linea in texto.splitlines():
        m = re.search(etiqueta, linea, re.IGNORECASE)
        if not m:
            continue
        resto = linea[m.end():]
        resto = re.sub(r"\((?:kW|kWh|kVArh)\)", " ", resto, flags=re.IGNORECASE)  # unidades entre paréntesis
        escritos = re.findall(r"\bP([1-6])\b", resto)                             # «P1: 150 kW»
        resto = re.sub(r"P[1-6]\s*[:=]?", " ", resto)
        de_la_linea = [numero_es(x) for x in re.findall(NUM, resto)]
        valores += de_la_linea
        if escritos:  # cada periodo con su número, y lo que no haga pareja se queda fuera
            periodos.update({f"P{p}": v for p, v in zip(escritos, de_la_linea, strict=False)})
        elif 1 < len(de_la_linea) <= 6 and _es_fila_de_tabla(resto):
            periodos.update({f"P{i}": v for i, v in enumerate(de_la_linea, 1)})
    return valores, periodos


def leer_texto_factura(texto: str) -> ExtractedInvoice:
    """Lector de reglas sobre el texto de una factura. Público para poder probarlo sin PDF."""
    x = ExtractedInvoice(origen="pdf")
    alta = 0.95

    m = re.search(r"\b([236]\.[0-4]TD)\b", texto)
    if m:
        x.campos["tarifa"], x.confianza["tarifa"] = m.group(1), alta

    m = re.search(r"per[ií]odo(?: de facturaci[oó]n)?\D{0,40}?" + FECHA + r"\s*(?:a|al|-|–|hasta)\s*" + FECHA, texto, re.IGNORECASE)
    if m:
        x.campos["fecha_inicio"] = _fecha_iso(*m.group(1, 2, 3))
        x.campos["fecha_fin"] = _fecha_iso(*m.group(4, 5, 6))
        x.confianza["fecha_inicio"] = x.confianza["fecha_fin"] = alta

    # Potencias y maxímetros: se guarda el desglose por periodo y para la auditoría cuenta el mayor
    # de cada uno, porque la potencia que hay que contratar tiene que cubrir el periodo más cargado
    # (DESIGN.md, Parte B).
    potencias, por_periodo = _valores_fila(texto, r"potencia contratada")
    if potencias:
        x.campos["potencia_contratada_kw"], x.confianza["potencia_contratada_kw"] = max(potencias), alta
        x.potencias_contratadas_kw = por_periodo
    maximetros, por_periodo = _valores_fila(texto, r"max[ií]metro|potencia m[aá]xima demandada")
    if maximetros:
        x.campos["potencia_maxima_kw"], x.confianza["potencia_maxima_kw"] = max(maximetros), alta
        x.maximetros_kw = por_periodo

    m = re.search(r"(?:consumo total(?: de energ[ií]a activa)?|total energ[ií]a activa|energ[ií]a activa total)\D{0,20}?" + NUM + r"\s*kWh", texto, re.IGNORECASE)
    if m:
        x.campos["consumo_kwh"], x.confianza["consumo_kwh"] = numero_es(m.group(1)), alta
    else:
        activa, _ = _valores_fila(texto, r"energ[ií]a activa")
        if activa:  # sin total: la suma de los periodos, con algo menos de confianza
            x.campos["consumo_kwh"], x.confianza["consumo_kwh"] = sum(activa), 0.8

    m = re.search(r"(?:energ[ií]a reactiva(?: total)?|reactiva total)\D{0,20}?" + NUM + r"\s*kvarh", texto, re.IGNORECASE)
    if m:
        x.campos["reactiva_kvarh"], x.confianza["reactiva_kvarh"] = numero_es(m.group(1)), alta

    m = re.search(r"(?:importe total|total a pagar|total factura)\D{0,20}?" + NUM + r"\s*(?:€|eur)", texto, re.IGNORECASE)
    if m:
        x.campos["importe_total_eur"], x.confianza["importe_total_eur"] = numero_es(m.group(1)), alta

    m = re.search(r"N[ºo°]\s*de\s*factura\s*:?\s*([A-Z0-9][A-Z0-9-]{3,})", texto, re.IGNORECASE)
    if m:
        x.id_factura = m.group(1)

    m = re.search(r"\b(ES\d{16}[A-Z]{2}(?:\d[A-Z])?)\b", texto)
    if m:  # el CUPS identifica un suministro: se devuelve enmascarado y no se guarda
        x.cups_enmascarado = f"{m.group(1)[:4]}…{m.group(1)[-4:]}"
    return x


@register
class PdfExtractor(InvoiceExtractor):
    extensiones = ("pdf",)

    def extract(self, datos: bytes, nombre: str) -> list[ExtractedInvoice]:
        try:
            from pypdf import PdfReader

            lector = PdfReader(io.BytesIO(datos))
            texto = "\n".join((p.extract_text() or "") for p in lector.pages[:5])
        except Exception as exc:  # PDF roto o cifrado
            raise DataLoadError(f"{nombre}: no se puede abrir el PDF ({exc})") from exc
        if len(texto.strip()) < 40:
            x = ExtractedInvoice(origen=nombre)
            x.avisos.append("El PDF no tiene texto (parece escaneado): hace falta la IA con visión para leerlo.")
            return [x]
        x = leer_texto_factura(texto)
        x.origen = nombre
        x.texto = texto  # solo en memoria: por si la IA tiene que completar huecos
        return [x]


@register
class ImagenExtractor(InvoiceExtractor):
    extensiones = ("jpg", "jpeg", "png", "webp")

    def extract(self, datos: bytes, nombre: str) -> list[ExtractedInvoice]:
        x = ExtractedInvoice(origen=nombre)
        x.avisos.append("Las fotos se leen con una IA con visión (AI_MODE=hf). En este servidor no está activa: revisa los datos a mano.")
        return [x]
