"""Genera una factura de luz de PRUEBA en PDF, con datos ficticios, para probar la subida.

    python -m scripts.generar_factura_prueba

Escribe la misma factura en dos sitios:
  frontend/public/factura-prueba.pdf   la que abre y sube el botón de la web
  tests/fixtures/factura_prueba.pdf     la que leen los tests del extractor

Ninguno de los datos es real: comercializadora, cliente, dirección y CUPS son inventados
y el documento lo dice en grande. Las cifras son las del perfil «almacén frigorífico» de la web.
"""

from __future__ import annotations

from pathlib import Path

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas

RAIZ = Path(__file__).resolve().parents[1]
DESTINOS = [RAIZ / "frontend" / "public" / "factura-prueba.pdf", RAIZ / "tests" / "fixtures" / "factura_prueba.pdf"]

TINTA = HexColor("#12262E")
AMBAR = HexColor("#E8A317")
VERDE = HexColor("#1F7A6E")
GRIS = HexColor("#5B6B70")
LINEA = HexColor("#D5DADB")
FONDO = HexColor("#F6F4EE")

FACTURA = {
    "numero": "PRUEBA-2026-000731",
    "emision": "05/08/2026",
    "inicio": "01/07/2026",
    "fin": "31/07/2026",
    "tarifa": "6.1TD",
    "cups": "ES0000000000000000AA0F",
    "potencias": [150, 150, 150, 150, 150, 150],           # kW contratados por periodo
    "maximetros": [88.4, 96.0, 91.2, 84.7, 79.3, 72.6],   # kW máximos registrados por periodo
    "activa": [5460, 7140, 6720, 7980, 6300, 8400],        # kWh por periodo (suma 42.000)
    "reactiva_total": 17500,
    "importe_total": 7350.00,
}


def es(n: float, dec: int = 0) -> str:
    """Formato español: 42.000 y 7.350,00."""
    s = f"{n:,.{dec}f}"
    return s.replace(",", "X").replace(".", ",").replace("X", ".")


def generar(ruta: Path) -> None:
    ruta.parent.mkdir(parents=True, exist_ok=True)
    f = FACTURA
    c = canvas.Canvas(str(ruta), pagesize=A4)
    c.setTitle(f"Factura de prueba {f['numero']}")
    c.setAuthor("DSIAProjectI · datos ficticios")
    ancho, alto = A4
    m = 42

    # Marca de agua: que nadie la confunda con una factura real
    c.saveState()
    c.setFillColor(HexColor("#E8A31722"))
    c.setFont("Helvetica-Bold", 64)
    c.translate(ancho / 2, alto / 2)
    c.rotate(35)
    c.drawCentredString(0, 0, "FACTURA DE PRUEBA")
    c.setFont("Helvetica-Bold", 28)
    c.drawCentredString(0, -44, "DATOS FICTICIOS")
    c.restoreState()

    # Cabecera
    c.setFillColor(TINTA)
    c.rect(0, alto - 96, ancho, 96, stroke=0, fill=1)
    c.setFillColor(AMBAR)
    c.rect(0, alto - 100, ancho, 4, stroke=0, fill=1)
    c.setFillColor(white)
    c.setFont("Helvetica-Bold", 18)
    c.drawString(m, alto - 48, "Comercializadora Ejemplo, S.L.")
    c.setFont("Helvetica", 9)
    c.drawString(m, alto - 64, "Empresa ficticia para pruebas · CIF B00000000 · Calle Inventada 1, 46000")
    c.setFont("Helvetica-Bold", 14)
    c.drawRightString(ancho - m, alto - 46, "FACTURA DE ELECTRICIDAD")
    c.setFont("Helvetica", 9)
    c.drawRightString(ancho - m, alto - 62, f"Nº de factura: {f['numero']}")
    c.drawRightString(ancho - m, alto - 76, f"Fecha de emisión: {f['emision']}")

    # Aviso
    y = alto - 128
    c.setFillColor(HexColor("#FFF4DB"))
    c.roundRect(m, y - 6, ancho - 2 * m, 22, 4, stroke=0, fill=1)
    c.setFillColor(HexColor("#7A5300"))
    c.setFont("Helvetica-Bold", 8.5)
    c.drawString(m + 10, y + 1, "DOCUMENTO DE PRUEBA. Todos los datos son ficticios y sirven solo para probar la lectura automática de facturas.")

    # Titular y suministro
    y -= 40
    c.setFillColor(TINTA)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(m, y, "TITULAR")
    c.drawString(ancho / 2 + 10, y, "DATOS DEL SUMINISTRO")
    c.setFont("Helvetica", 9)
    c.setFillColor(GRIS)
    for i, linea in enumerate(["Almacén Frigorífico de Prueba, S.L. (ficticio)", "CIF B99999999", "Polígono Ejemplo, parcela 0", "00000 Localidad Inventada"]):
        c.drawString(m, y - 16 - i * 13, linea)
    filas = [("CUPS", f["cups"]), ("Tarifa de acceso", f["tarifa"]), ("Periodo de facturación", f"{f['inicio']} a {f['fin']}"), ("Días facturados", "31")]
    for i, (k, v) in enumerate(filas):
        c.setFillColor(GRIS)
        c.drawString(ancho / 2 + 10, y - 16 - i * 13, k)
        c.setFillColor(TINTA)
        c.drawRightString(ancho - m, y - 16 - i * 13, v)

    # Tabla por periodos
    y -= 90
    c.setFillColor(TINTA)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(m, y, "DETALLE POR PERIODOS")
    y -= 10
    cols = [m, m + 150] + [m + 150 + 55 * i for i in range(1, 6)] + [ancho - m]
    cab = ["", "P1", "P2", "P3", "P4", "P5", "P6"]
    c.setFillColor(FONDO)
    c.rect(m, y - 18, ancho - 2 * m, 18, stroke=0, fill=1)
    c.setFillColor(TINTA)
    c.setFont("Helvetica-Bold", 8.5)
    for i, t in enumerate(cab):
        if i:
            c.drawRightString(cols[i] + 45, y - 12, t)
    filas_tabla = [
        ("Potencia contratada (kW)", [es(v) for v in f["potencias"]]),
        ("Maxímetro (kW)", [es(v, 1) for v in f["maximetros"]]),
        ("Energía activa (kWh)", [es(v) for v in f["activa"]]),
    ]
    c.setFont("Helvetica", 8.5)
    for r, (nombre, valores) in enumerate(filas_tabla):
        yy = y - 34 - r * 18
        c.setFillColor(GRIS)
        c.drawString(m + 6, yy, nombre)
        c.setFillColor(TINTA)
        for i, v in enumerate(valores):
            c.drawRightString(cols[i + 1] + 45, yy, v)
        c.setStrokeColor(LINEA)
        c.line(m, yy - 6, ancho - m, yy - 6)

    # Resumen de consumo
    y -= 110
    c.setFillColor(TINTA)
    c.setFont("Helvetica-Bold", 10)
    c.drawString(m, y, "RESUMEN DE CONSUMO")
    c.setFont("Helvetica", 9)
    resumen = [
        ("Consumo total de energía activa", f"{es(sum(f['activa']))} kWh"),
        ("Energía reactiva total", f"{es(f['reactiva_total'])} kVArh"),
        ("Potencia máxima demandada", f"{es(max(f['maximetros']), 1)} kW"),
    ]
    for i, (k, v) in enumerate(resumen):
        yy = y - 18 - i * 15
        c.setFillColor(GRIS)
        c.drawString(m, yy, k)
        c.setFillColor(TINTA)
        c.drawRightString(ancho / 2 - 10, yy, v)

    # Importe
    c.setFillColor(TINTA)
    c.roundRect(ancho / 2 + 10, y - 58, ancho / 2 - 10 - m, 70, 6, stroke=0, fill=1)
    c.setFillColor(HexColor("#B9C6C9"))
    c.setFont("Helvetica", 9)
    c.drawString(ancho / 2 + 24, y - 6, "TOTAL A PAGAR")
    c.setFillColor(AMBAR)
    c.setFont("Helvetica-Bold", 24)
    c.drawString(ancho / 2 + 24, y - 36, f"Importe total: {es(f['importe_total'], 2)} €")
    c.setFillColor(HexColor("#B9C6C9"))
    c.setFont("Helvetica", 7.5)
    c.drawString(ancho / 2 + 24, y - 50, "Impuestos incluidos. Cargo en cuenta ficticia el 20/08/2026.")

    # Pie
    c.setStrokeColor(LINEA)
    c.line(m, 70, ancho - m, 70)
    c.setFillColor(GRIS)
    c.setFont("Helvetica", 7.5)
    c.drawString(m, 56, "Factura generada por scripts/generar_factura_prueba.py (DSIAProjectI). No corresponde a ningún cliente ni suministro real.")
    c.setFillColor(VERDE)
    c.drawRightString(ancho - m, 56, "Página 1 de 1")
    c.showPage()
    c.save()


def main() -> None:
    for destino in DESTINOS:
        generar(destino)
        print(f"Escrita {destino.relative_to(RAIZ)}")


if __name__ == "__main__":
    main()
