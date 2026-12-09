from datetime import date

import pytest

from energia_app import metrics
from energia_app.datadis import DatadisCliente, DatadisError, a_facturas, ultimos_meses
from energia_app.identificadores import enmascarar, validar_cups, validar_nif
from energia_app.validator import validate_invoices

CUPS = "ES0021000000000001RK"


def test_ultimos_doce_meses_completos():
    assert ultimos_meses(date(2026, 12, 6)) == ["2025/12"] + [f"2026/{m:02d}" for m in range(1, 12)]


def test_datadis_simulado_se_audita_con_el_pico_del_anio():
    datos = DatadisCliente("mock").suministro(CUPS, "12345678Z", hoy=date(2026, 12, 6))
    filas = validate_invoices(a_facturas(datos))

    assert filas.n_invalid == 0 and filas.n_valid == 12
    r = metrics.audit_conjunto(filas.valid)
    assert r["suficiente"] is True
    assert r["mes_del_pico"].startswith("2026-07")  # el pico es en verano
    assert r["potencia_optima_kw"] == pytest.approx(round(r["maximetro_max_kw"] * 1.05 + 0.4999))


def test_la_reactiva_del_periodo_6_no_cuenta():
    datos = DatadisCliente("mock").suministro(CUPS, "12345678Z", hoy=date(2026, 12, 6))
    fila = a_facturas(datos).iloc[0]
    reac = datos.reactiva[0]
    assert fila["reactiva_kvarh"] == pytest.approx(sum(reac[f"energy_p{i}"] for i in range(1, 6)), abs=0.1)


def test_modo_real_sin_credenciales_falla_con_motivo():
    with pytest.raises(DatadisError, match="DATADIS_USUARIO"):
        DatadisCliente("real").suministro(CUPS, "12345678Z")


@pytest.mark.parametrize("nif,ok", [("12345678Z", True), ("12345678A", False), ("X1234567L", True), ("B12345674", True), ("B12345675", False)])
def test_nif(nif, ok):
    assert validar_nif(nif) is ok


def test_cups_con_control_y_mascara():
    assert validar_cups(CUPS) and not validar_cups("ES0021000000000001RA")
    assert enmascarar(CUPS) == "ES00…01RK"
