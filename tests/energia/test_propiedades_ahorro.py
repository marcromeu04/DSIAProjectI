"""Propiedades que el cálculo de ahorro cumple con CUALQUIER factura válida.

Hypothesis genera cientos de facturas al azar (y busca los casos límite) en vez de
probar tres ejemplos escritos a mano.
"""

import pandas as pd
from hypothesis import given, settings
from hypothesis import strategies as st

from energia_app.metrics import with_savings

potencias = st.floats(min_value=15, max_value=500, allow_nan=False)
energias = st.floats(min_value=0, max_value=200_000, allow_nan=False)


def _factura(contratada, maxima, consumo, reactiva, dias):
    inicio = pd.Timestamp("2026-01-01")
    return pd.DataFrame([{
        "id_factura": "F1", "sector": "taller", "provincia": "Madrid", "tarifa": "3.0TD",
        "fecha_inicio": inicio, "fecha_fin": inicio + pd.Timedelta(days=dias),
        "potencia_contratada_kw": contratada, "potencia_maxima_kw": maxima,
        "consumo_kwh": consumo, "reactiva_kvarh": reactiva, "importe_total_eur": 100.0,
    }])


@settings(max_examples=300)
@given(potencias, potencias, energias, energias, st.integers(min_value=1, max_value=62))
def test_ahorro_y_penalizacion_nunca_negativos(contratada, maxima, consumo, reactiva, dias):
    fila = with_savings(_factura(contratada, maxima, consumo, reactiva, dias)).iloc[0]
    assert fila["ahorro_potencia_eur"] >= 0
    assert fila["penalizacion_reactiva_eur"] >= 0


@given(potencias, potencias, st.integers(min_value=1, max_value=62))
def test_potencia_optima_cubre_lo_que_se_usa(contratada, maxima, dias):
    fila = with_savings(_factura(contratada, maxima, 1000, 0, dias)).iloc[0]
    assert fila["potencia_optima_kw"] >= maxima
    assert fila["potencia_optima_kw"] >= 15


@given(potencias, st.integers(min_value=1, max_value=62))
def test_sin_potencia_de_sobra_no_hay_ahorro(maxima, dias):
    fila = with_savings(_factura(maxima, maxima, 1000, 0, dias)).iloc[0]
    assert fila["ahorro_potencia_eur"] == 0


@given(energias, energias, st.floats(min_value=0, max_value=50_000, allow_nan=False))
def test_mas_reactiva_nunca_baja_la_penalizacion(consumo, reactiva, extra):
    base = with_savings(_factura(30, 20, consumo, reactiva, 30)).iloc[0]["penalizacion_reactiva_eur"]
    mas = with_savings(_factura(30, 20, consumo, reactiva + extra, 30)).iloc[0]["penalizacion_reactiva_eur"]
    assert mas >= base


def test_no_modifica_la_factura_de_entrada():
    factura = _factura(40, 20, 1000, 500, 30)
    copia = factura.copy()
    with_savings(factura)
    pd.testing.assert_frame_equal(factura, copia)
