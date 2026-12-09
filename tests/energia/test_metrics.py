import pandas as pd
import pytest

from energia_app import metrics
from energia_app.validator import validate_invoices


@pytest.fixture
def valid(invoices_frame):
    return validate_invoices(invoices_frame).valid


def test_potencia_optima_con_margen_y_suelo(valid):
    out = metrics.with_savings(valid)

    # F1: maximetro 10 kW * 1.05 = 10.5 -> 11, pero el mínimo es 15
    assert out.loc[out["id_factura"] == "F1", "potencia_optima_kw"].iloc[0] == 15


def test_ahorro_potencia_calculado_a_mano(valid):
    # 3.0TD: peaje + cargo 2026 de los seis periodos = 43,318553 €/kW·año -> 0,118681 €/kW·día
    # F1: sobran 30 - 15 = 15 kW durante 30 días -> 15 * 30 * 43,318553 / 365 = 53,41
    # F4: maximetro 18 -> óptima 19, sobra 1 kW * 30 días -> 3,56
    dia = 43.318553 / 365
    assert metrics.total_savings(valid) == pytest.approx(15 * 30 * dia + 1 * 30 * dia)


def test_penalizacion_reactiva_solo_sobre_el_33_por_ciento(valid):
    # F4: 500 - 0.33 * 1000 = 170 kvarh * 0,041554 (cos φ entre 0,80 y 0,95) = 7,06; F1 no llega al 33 %
    assert metrics.total_reactive_penalty(valid) == pytest.approx(170 * 0.041554)


def test_ahorro_por_sector(valid):
    por_sector = metrics.savings_by_sector(valid)

    assert por_sector.iloc[0]["sector"] == "taller"
    assert por_sector["facturas"].sum() == 2


def test_porcentaje_sobredimensionadas(valid):
    assert metrics.oversized_share(valid) == 1.0


def test_porcentaje_sin_facturas(valid):
    assert metrics.oversized_share(valid.iloc[0:0]) == 0.0


def test_precio_medio_pvpc():
    precios = pd.DataFrame({"precio_eur_mwh": [100.0, 200.0, "x"]})

    assert metrics.average_pvpc_price(precios) == 150.0


def test_resumen_de_ahorro_normaliza_a_un_mes(valid):
    resumen = metrics.savings_summary(valid)

    # F1: 53,41 € en 30 días; F4: 3,56 + 7,06 € en 30 días. Por mes: × 30,44 / 30
    dia = 43.318553 / 365
    por_mes = [15 * 30 * dia * 30.44 / 30, (30 * dia + 170 * 0.041554) * 30.44 / 30]
    assert resumen["facturas"] == 2
    assert resumen["media_mensual_eur"] == pytest.approx(sum(por_mes) / 2, abs=0.01)
    assert resumen["media_anual_eur"] == pytest.approx(sum(por_mes) / 2 * 12, abs=0.01)
    assert resumen["pct_con_ahorro"] == 1.0
    assert sum(s["facturas"] for s in resumen["por_sector"]) == 2


def test_resumen_sin_facturas_no_divide_entre_cero(valid):
    assert metrics.savings_summary(valid.iloc[0:0])["facturas"] == 0


def test_las_reglas_son_las_que_usa_el_calculo():
    r = metrics.reglas()

    assert r["eur_kw_dia"]["3.0TD"] == pytest.approx(metrics.EUR_KW_DIA["3.0TD"], abs=1e-6)
    assert (r["eur_kvarh"], r["eur_kvarh_bajo"], r["reactiva_limite"]) == (metrics.EUR_KVARH, metrics.EUR_KVARH_BAJO, metrics.REACTIVA_LIMITE)
    assert any("BOE-A-2025-26348" in f for f in r["fuentes"])


def test_p1_coincide_con_peaje_mas_cargo_del_boe():
    """Peaje (Resolución CNMC 18/12/2025) + cargo (Orden TED/1524/2025) del periodo 1."""
    assert metrics.POTENCIA_EUR_KW_ANIO["3.0TD"][0] == pytest.approx(14.935084 + 5.441843)
    assert metrics.POTENCIA_EUR_KW_ANIO["6.1TD"][0] == pytest.approx(23.946498 + 5.648870)


def test_reactiva_por_encima_del_75_por_ciento_va_al_precio_alto(valid):
    # cos φ < 0,80: 800 kVArh sobre 1000 kWh -> (800 - 330) * 0,062332
    alta = valid.copy()
    alta.loc[alta["id_factura"] == "F4", "reactiva_kvarh"] = 800
    fila = metrics.with_savings(alta).set_index("id_factura").loc["F4"]
    assert fila["penalizacion_reactiva_eur"] == pytest.approx(470 * 0.062332)


def test_la_6_1td_ahorra_mas_por_kw_que_la_3_0td(valid):
    seis = valid.copy()
    seis["tarifa"] = "6.1TD"
    f1 = metrics.with_savings(seis).set_index("id_factura").loc["F1"]
    assert f1["ahorro_potencia_eur"] == pytest.approx(15 * 30 * 60.435081 / 365)


def _anio(potencias_max):
    """12 facturas mensuales de un mismo suministro 3.0TD con 60 kW contratados."""
    filas = []
    for i, pmax in enumerate(potencias_max):
        filas.append({"id_factura": f"M{i}", "sector": "frio", "provincia": "", "tarifa": "3.0TD",
                      "fecha_inicio": f"2026-{i + 1:02d}-01", "fecha_fin": f"2026-{i + 2:02d}-01" if i < 11 else "2027-01-01",
                      "potencia_contratada_kw": 60, "potencia_maxima_kw": pmax, "consumo_kwh": 5000,
                      "reactiva_kvarh": 1000, "importe_total_eur": 900.0})
    return validate_invoices(pd.DataFrame(filas)).valid


def test_con_un_anio_la_potencia_sale_del_pico_de_verano_no_de_un_mes():
    # Invierno a 20 kW, pero en julio el maxímetro llega a 44: la óptima es ceil(44 * 1,05) = 47, no 21
    maximos = [20, 20, 22, 24, 30, 38, 44, 41, 33, 25, 21, 20]
    r = metrics.audit_conjunto(_anio(maximos))

    assert r["facturas"] == 12 and r["suficiente"] is True
    assert r["maximetro_max_kw"] == 44 and r["potencia_optima_kw"] == 47
    assert r["mes_del_pico"] == "2026-07-01"
    assert r["ahorro_potencia_anual_eur"] == pytest.approx((60 - 47) * 365 * 43.318553 / 365, abs=0.01)


def test_con_una_sola_factura_la_recomendacion_es_provisional():
    r = metrics.audit_conjunto(_anio([20] * 12).iloc[:1])

    assert r["suficiente"] is False and r["dias_cubiertos"] == 31
