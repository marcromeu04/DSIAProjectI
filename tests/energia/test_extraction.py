"""Lectura de facturas desde archivos y el InvoiceAgent que las audita."""

import io
import json
import zipfile
from pathlib import Path

import pytest

from energia_app.ai_client import AIClient
from energia_app.exceptions import DataLoadError
from energia_app.extraction import extractor_for
from energia_app.extraction.document import leer_texto_factura, numero_es
from energia_app.invoice_agent import InvoiceAgent

PDF_PRUEBA = Path(__file__).resolve().parents[1] / "fixtures" / "factura_prueba.pdf"
FILA = {"id_factura": "T1", "sector": "frio", "provincia": "", "tarifa": "6.1TD", "fecha_inicio": "2026-07-01",
        "fecha_fin": "2026-08-01", "potencia_contratada_kw": 150, "potencia_maxima_kw": 96, "consumo_kwh": 42000,
        "reactiva_kvarh": 17500, "importe_total_eur": 7350}
MB = 1024 * 1024


def csv_factura(**cambios) -> bytes:
    """La misma factura de FILA como CSV de una fila."""
    fila = {**FILA, **cambios}
    return "\n".join([",".join(fila), ",".join(str(v) for v in fila.values())]).encode()


def zip_con(contenido: dict[str, bytes]) -> bytes:
    """ZIP en memoria, con los nombres tal cual se le pasan (también los que no son seguros)."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for nombre, datos in contenido.items():
            zf.writestr(nombre, datos)
    return buffer.getvalue()


@pytest.mark.parametrize("texto,esperado", [("42.000", 42000), ("7.350,00", 7350), ("96,0", 96), ("88.4", 88.4), ("150", 150)])
def test_numero_es(texto, esperado):
    assert numero_es(texto) == pytest.approx(esperado)


def test_lee_el_pdf_de_prueba_de_verdad():
    [x] = extractor_for("factura.pdf").extract(PDF_PRUEBA.read_bytes(), "factura.pdf")

    assert x.faltan() == []
    assert x.campos == {"tarifa": "6.1TD", "fecha_inicio": "2026-07-01", "fecha_fin": "2026-07-31",
                        "potencia_contratada_kw": 150, "potencia_maxima_kw": 96, "consumo_kwh": 42000,
                        "reactiva_kvarh": 17500, "importe_total_eur": 7350}
    assert x.id_factura == "PRUEBA-2026-000731"
    assert x.cups_enmascarado == "ES00…AA0F"  # el CUPS completo no sale nunca


def test_el_pdf_de_prueba_guarda_los_seis_periodos():
    """La factura trae una tabla P1–P6: se guarda tal cual, aunque la auditoría use solo la mayor."""
    [x] = extractor_for("factura.pdf").extract(PDF_PRUEBA.read_bytes(), "factura.pdf")

    assert x.potencias_contratadas_kw == {"P1": 150, "P2": 150, "P3": 150, "P4": 150, "P5": 150, "P6": 150}
    assert x.maximetros_kw == {"P1": 88.4, "P2": 96.0, "P3": 91.2, "P4": 84.7, "P5": 79.3, "P6": 72.6}
    assert x.campos["potencia_contratada_kw"] == 150  # la mayor de las contratadas
    assert x.campos["potencia_maxima_kw"] == 96.0     # el mayor de los maxímetros


def test_una_factura_sin_desglose_no_se_inventa_periodos():
    sin_tabla = leer_texto_factura("Tarifa 6.1TD\nPotencia contratada 150 kW\nPotencia máxima demandada 96,0 kW")

    assert sin_tabla.campos["potencia_contratada_kw"] == 150  # la auditoría sigue teniendo su cifra
    assert sin_tabla.potencias_contratadas_kw == {} and sin_tabla.maximetros_kw == {}

    # Una línea de importes trae varios números y ninguno es la potencia de P2
    con_importes = leer_texto_factura("Tarifa 3.0TD\nPotencia contratada 150 kW x 3,50 €/kW día = 45,00 €")

    assert con_importes.potencias_contratadas_kw == {}


def test_formato_de_una_linea_por_periodo():
    texto = ("Tarifa 3.0TD\nPeriodo de facturación: 01/03/2026 al 31/03/2026\nPotencia contratada P1: 80 kW\n"
             "Potencia contratada P2: 75 kW\nMaxímetro P1: 51,2 kW\nConsumo total 14.500 kWh\n"
             "Energía reactiva 5.600 kVArh\nTotal a pagar 2.650,00 €")
    x = leer_texto_factura(texto)

    assert x.faltan() == []
    assert x.campos["potencia_contratada_kw"] == 80   # la mayor de los periodos
    assert x.campos["potencia_maxima_kw"] == 51.2
    assert x.potencias_contratadas_kw == {"P1": 80, "P2": 75}  # solo los periodos que trae la factura
    assert x.maximetros_kw == {"P1": 51.2}


def test_lo_que_no_aparece_no_se_inventa():
    x = leer_texto_factura("Tarifa 6.1TD\nImporte total: 100,00 €")

    assert set(x.faltan()) >= {"potencia_contratada_kw", "consumo_kwh", "fecha_inicio"}


def test_csv_y_json(tmp_path):
    assert extractor_for("f.csv").extract(csv_factura(), "f.csv")[0].faltan() == []
    assert extractor_for("f.json").extract(json.dumps([FILA]).encode(), "f.json")[0].campos["tarifa"] == "6.1TD"


def test_csv_sin_columnas_dice_cuales_faltan():
    with pytest.raises(DataLoadError, match="faltan columnas"):
        extractor_for("f.csv").extract(b"tarifa,consumo_kwh\n6.1TD,10\n", "f.csv")


def test_formato_no_admitido():
    with pytest.raises(DataLoadError, match="Formato no admitido"):
        extractor_for("f.docx")


def test_zip_con_dos_csv_da_dos_facturas():
    bruto = zip_con({"enero.csv": csv_factura(id_factura="E1"), "febrero.csv": csv_factura(id_factura="F2")})

    facturas = extractor_for("facturas.zip").extract(bruto, "facturas.zip")

    assert [x.faltan() for x in facturas] == [[], []]
    assert [x.id_factura for x in facturas] == ["E1", "F2"]
    assert [x.origen for x in facturas] == ["facturas.zip/enero.csv#1", "facturas.zip/febrero.csv#1"]


@pytest.mark.parametrize("ruta", ["../x.csv", "sub/../../x.csv", "/etc/x.csv", "C:\\x.csv"])
def test_zip_rechaza_las_rutas_que_escribirian_fuera(ruta):
    [x] = extractor_for("f.zip").extract(zip_con({ruta: csv_factura()}), "f.zip")

    assert "Ruta no permitida" in x.error
    assert x.campos == {}  # ni se ha leído


def test_un_archivo_rechazado_no_arrastra_a_los_demas():
    bruto = zip_con({"../fuera.csv": csv_factura(), "dentro.zip": zip_con({"a.csv": csv_factura()}),
                     "notas.txt": b"hola", "buena.csv": csv_factura()})

    fuera, anidado, notas, buena = extractor_for("f.zip").extract(bruto, "f.zip")

    assert "Ruta no permitida" in fuera.error
    assert "ZIP dentro de ZIP" in anidado.error
    assert "Formato no admitido" in notas.error
    assert buena.faltan() == [] and buena.error is None


def test_el_zip_de_mac_no_cuenta_sus_copias_de_servicio():
    bruto = zip_con({"__MACOSX/._factura.csv": b"basura", "factura.csv": csv_factura()})

    [x] = extractor_for("f.zip").extract(bruto, "f.zip")

    assert x.faltan() == []


def test_zip_con_demasiados_archivos_se_rechaza():
    bruto = zip_con({f"f{i}.csv": csv_factura() for i in range(21)})  # el tope son 20

    with pytest.raises(DataLoadError, match="21 archivos y el máximo es 20"):
        extractor_for("f.zip").extract(bruto, "f.zip")


def test_zip_bomba_se_rechaza_por_lo_que_declara_sin_descomprimirlo():
    """Diez megas y un byte de ceros comprimen a unos kilobytes: el tope de la subida no los frena."""
    bruto = zip_con({"bomba.csv": b"0" * (10 * MB + 1)})

    assert len(bruto) < MB  # comprimido entra de sobra en los 15 MB que admite la petición
    with pytest.raises(DataLoadError, match="máximo por archivo es 10 MB"):
        extractor_for("f.zip").extract(bruto, "f.zip")


def test_zip_que_pasa_de_50_mb_en_total_se_rechaza():
    bruto = zip_con({f"f{i}.csv": b"0" * (9 * MB) for i in range(6)})  # 54 MB descomprimidos

    with pytest.raises(DataLoadError, match="el máximo es 50 MB"):
        extractor_for("f.zip").extract(bruto, "f.zip")


def test_zip_vacio_o_roto_se_rechaza():
    with pytest.raises(DataLoadError, match="no contiene archivos"):
        extractor_for("f.zip").extract(zip_con({}), "f.zip")
    with pytest.raises(DataLoadError, match="no se puede abrir el ZIP"):
        extractor_for("f.zip").extract(b"PK\x03\x04 roto", "f.zip")


def agente():
    return InvoiceAgent(AIClient("mock"), lambda: ["14:00", "15:00", "16:00"])


def test_agente_ok_con_el_pdf():
    [r] = agente().process(PDF_PRUEBA.read_bytes(), "factura.pdf", sector="frio")

    assert r.estado == "ok"
    assert r.auditoria["potencia_optima_kw"] == 101
    # (17.500 - 33 % de 42.000) kVArh * 0,041554 €/kVArh (precio regulado 2026)
    assert r.auditoria["penalizacion_reactiva_eur"] == pytest.approx(3640 * 0.041554, abs=0.01)
    assert "14:00" in r.explicacion["text"]


def test_agente_fuera_de_alcance_con_2_0td():
    fila = {**FILA, "tarifa": "2.0TD"}
    [r] = agente().process(json.dumps(fila).encode(), "f.json")

    assert r.estado == "fuera_de_alcance"
    assert r.auditoria is None


def test_agente_revisar_si_falta_algo_y_no_audita():
    pdf_sin_datos = b"%PDF-1.4 roto"
    [r] = agente().process(pdf_sin_datos, "f.pdf")
    assert r.estado == "error"

    [r] = agente().process(b"x", "foto.jpg")  # sin IA con visión no hay datos: revisar, nunca cifras inventadas
    assert r.estado == "revisar"
    assert r.auditoria is None


def test_agente_audita_cada_factura_del_zip_y_marca_la_rechazada():
    bruto = zip_con({"../fuera.csv": csv_factura(), "buena.csv": csv_factura()})

    fuera, buena = agente().process(bruto, "facturas.zip", sector="frio")

    assert fuera.estado == "error" and "Ruta no permitida" in " ".join(fuera.motivos)
    assert fuera.auditoria is None
    assert buena.estado == "ok" and buena.auditoria["potencia_optima_kw"] == 101


def test_agente_revisar_si_no_pasa_la_validacion():
    fila = {**FILA, "importe_total_eur": 0}
    [r] = agente().process(json.dumps(fila).encode(), "f.json")

    assert r.estado == "revisar"
    assert "importe" in " ".join(r.motivos)
