"""Métricas de ahorro (facturas) y de precio (PVPC).

Funciones puras: DataFrame dentro, DataFrame o número fuera. Todas las cuentas
son deterministas y se pueden comprobar a mano; aquí no interviene ningún modelo.
"""

from __future__ import annotations

import math

import pandas as pd

# Precios regulados de 2026 (sin impuestos ni margen de la comercializadora, así que el ahorro es prudente).
# Término de potencia = peaje + cargo, en €/kW y año, periodos P1..P6:
#  - Peajes: Resolución de la CNMC de 18 de diciembre de 2025, anexo I (BOE-A-2025-26348).
#  - Cargos: Orden TED/1524/2025, segmentos tarifarios 2 (3.0TD) y 3 (6.1TD) (BOE-A-2025-26705).
PEAJE_POTENCIA = {
    "3.0TD": (14.935084, 7.894323, 2.502996, 1.907795, 0.535313, 0.535313),
    "6.1TD": (23.946498, 12.687713, 4.747747, 3.339695, 0.070979, 0.062703),
}
CARGO_POTENCIA = {
    "3.0TD": (5.441843, 2.723298, 1.978538, 1.978538, 1.978538, 0.906974),
    "6.1TD": (5.648870, 2.826996, 2.054134, 2.054134, 2.054134, 0.941478),
}
POTENCIA_EUR_KW_ANIO = {t: tuple(round(p + c, 6) for p, c in zip(PEAJE_POTENCIA[t], CARGO_POTENCIA[t], strict=False)) for t in PEAJE_POTENCIA}
# Bajar la potencia en todos los periodos: lo que se ahorra por kW y día es la suma de los seis periodos / 365
EUR_KW_DIA = {t: sum(v) / 365 for t, v in POTENCIA_EUR_KW_ANIO.items()}

# Reactiva inductiva, periodos 1 a 5 (anexo III de la misma resolución de la CNMC):
#   cos φ ≥ 0,95 → 0 €; 0,80 ≤ cos φ < 0,95 → 0,041554 €/kVArh; cos φ < 0,80 → 0,062332 €/kVArh.
# cos φ = 0,95 equivale a reactiva = 33 % de la activa, y cos φ = 0,80 a reactiva = 75 % de la activa.
# Aproximación: la factura trae el total del periodo, no el desglose por periodos.
EUR_KVARH = 0.041554
EUR_KVARH_BAJO = 0.062332
REACTIVA_LIMITE = 0.33  # por encima del 33 % de la activa se paga
REACTIVA_TRAMO_ALTO = 0.75  # por encima del 75 % (cos φ < 0,80), al precio alto
MARGEN_POTENCIA = 1.05  # dejamos un 5 % de margen sobre el maximetro
MIN_POWER_KW = 15


def with_savings(valid: pd.DataFrame) -> pd.DataFrame:
    """Añade potencia óptima, ahorro por potencia y penalización por reactiva."""
    out = valid.copy()  # no modificamos el DataFrame que nos pasan
    # Potencia óptima: lo que de verdad se usó (maxímetro) más un 5 % de margen
    optima = (out["potencia_maxima_kw"] * MARGEN_POTENCIA).apply(math.ceil)
    out["potencia_optima_kw"] = optima.clip(lower=MIN_POWER_KW)

    # Lo que sobra de potencia se paga cada día del periodo
    dias = (out["fecha_fin"] - out["fecha_inicio"]).dt.days
    sobra = (out["potencia_contratada_kw"] - out["potencia_optima_kw"]).clip(lower=0)
    precio_dia = out["tarifa"].map(EUR_KW_DIA).fillna(EUR_KW_DIA["3.0TD"])
    out["ahorro_potencia_eur"] = sobra * dias * precio_dia

    # Solo se paga la reactiva que supera el 33 % de la energía activa; si pasa del 75 %, al precio alto
    exceso = (out["reactiva_kvarh"] - REACTIVA_LIMITE * out["consumo_kwh"]).clip(lower=0)
    ratio = out["reactiva_kvarh"] / out["consumo_kwh"].where(out["consumo_kwh"] > 0)
    precio_kvarh = ratio.gt(REACTIVA_TRAMO_ALTO).map({True: EUR_KVARH_BAJO, False: EUR_KVARH})
    out["penalizacion_reactiva_eur"] = exceso * precio_kvarh
    return out


DIAS_MES = 30.44  # mes medio, para comparar periodos de distinta duración


def reglas() -> dict:
    """Las reglas y los precios con los que se calcula todo, para enseñarlos tal cual en la web."""
    return {
        "potencia_eur_kw_anio": {t: list(v) for t, v in POTENCIA_EUR_KW_ANIO.items()},
        "eur_kw_dia": {t: round(v, 6) for t, v in EUR_KW_DIA.items()},
        "eur_kvarh": EUR_KVARH,
        "eur_kvarh_bajo": EUR_KVARH_BAJO,
        "reactiva_tramo_alto": REACTIVA_TRAMO_ALTO,
        "reactiva_limite": REACTIVA_LIMITE,
        "margen_potencia": MARGEN_POTENCIA,
        "potencia_minima_kw": MIN_POWER_KW,
        "dias_mes": DIAS_MES,
        "fuentes": [
            "Peajes 2026: Resolución CNMC de 18/12/2025, BOE-A-2025-26348",
            "Cargos 2026: Orden TED/1524/2025, BOE-A-2025-26705",
        ],
    }


def savings_summary(valid: pd.DataFrame) -> dict:
    """Cuánto se recupera de media por factura, normalizado a un mes, en total y por sector.

    Mes = (ahorro de potencia + penalización por reactiva) * 30,44 / días del periodo.
    """
    if valid.empty:
        return {"facturas": 0, "media_mensual_eur": 0.0, "mediana_mensual_eur": 0.0, "media_anual_eur": 0.0,
                "pct_con_ahorro": 0.0, "pct_importe": 0.0, "p75_anual_eur": 0.0, "p90_anual_eur": 0.0, "por_sector": []}
    frame = with_savings(valid)
    dias = (frame["fecha_fin"] - frame["fecha_inicio"]).dt.days.clip(lower=1)
    total = frame["ahorro_potencia_eur"] + frame["penalizacion_reactiva_eur"]
    mes = total * DIAS_MES / dias
    importe = frame["importe_total_eur"].sum()
    por_sector = (pd.DataFrame({"sector": frame["sector"], "mes": mes})
                  .groupby("sector")["mes"].agg(["size", "mean"]).sort_values("mean", ascending=False))
    return {
        "facturas": int(len(frame)),
        "media_mensual_eur": round(float(mes.mean()), 2),
        "mediana_mensual_eur": round(float(mes.median()), 2),
        "media_anual_eur": round(float(mes.mean() * 12), 2),
        "pct_con_ahorro": round(float((total > 0).mean()), 4),
        "pct_importe": round(float(total.sum() / importe), 4) if importe > 0 else 0.0,
        "p75_anual_eur": round(float(mes.quantile(0.75) * 12), 2),
        "p90_anual_eur": round(float(mes.quantile(0.90) * 12), 2),
        "por_sector": [{"sector": str(k), "facturas": int(r["size"]), "media_anual_eur": round(float(r["mean"] * 12), 2)}
                       for k, r in por_sector.iterrows()],
    }


DIAS_SUFICIENTES = 330  # «un año» de facturas, con algo de margen por meses cortos


def audit_conjunto(valid: pd.DataFrame) -> dict:
    """Varias facturas del MISMO suministro: la potencia se decide con el pico del año, no con un mes.

    - Potencia óptima = máximo de los maxímetros de todas las facturas * 1,05 (redondeo arriba, mínimo 15).
    - Ahorro de potencia anual = kW que sobran respecto a la contratada de la factura más reciente * 365 días
      * precio por kW y día de su tarifa.
    - Reactiva anual = suma de las penalizaciones de todas las facturas, llevada a 365 días.
    - `suficiente` es False si las facturas cubren menos de ~11 meses: la recomendación es provisional.
    """
    if valid.empty:
        raise ValueError("No hay facturas válidas")
    frame = with_savings(valid).sort_values("fecha_fin")
    ultima = frame.iloc[-1]
    dias = int((frame["fecha_fin"] - frame["fecha_inicio"]).dt.days.clip(lower=1).sum())
    pico = float(frame["potencia_maxima_kw"].max())
    optima = max(math.ceil(pico * MARGEN_POTENCIA), MIN_POWER_KW)
    tarifa = str(ultima["tarifa"])
    sobra = max(0.0, float(ultima["potencia_contratada_kw"]) - optima)
    return {
        "facturas": int(len(frame)),
        "dias_cubiertos": dias,
        "suficiente": dias >= DIAS_SUFICIENTES,
        "tarifa": tarifa,
        "potencia_contratada_kw": float(ultima["potencia_contratada_kw"]),
        "maximetro_max_kw": pico,
        "mes_del_pico": str(frame.loc[frame["potencia_maxima_kw"].idxmax(), "fecha_inicio"].date()),
        "potencia_optima_kw": float(optima),
        "ahorro_potencia_anual_eur": round(sobra * 365 * EUR_KW_DIA.get(tarifa, EUR_KW_DIA["3.0TD"]), 2),
        "penalizacion_reactiva_anual_eur": round(float(frame["penalizacion_reactiva_eur"].sum()) * 365 / dias, 2),
    }


def total_savings(valid: pd.DataFrame) -> float:
    """Ahorro potencial total por ajustar potencia (en euros)."""
    return float(with_savings(valid)["ahorro_potencia_eur"].sum())


def total_reactive_penalty(valid: pd.DataFrame) -> float:
    """Euros pagados de más por energía reactiva."""
    return float(with_savings(valid)["penalizacion_reactiva_eur"].sum())


def savings_by_sector(valid: pd.DataFrame) -> pd.DataFrame:
    """Facturas, ahorro y penalización por sector, de mayor a menor ahorro."""
    frame = with_savings(valid)
    return (frame.groupby("sector", as_index=False)
            .agg(facturas=("id_factura", "count"),
                 ahorro_potencia_eur=("ahorro_potencia_eur", "sum"),
                 penalizacion_reactiva_eur=("penalizacion_reactiva_eur", "sum"))
            .sort_values("ahorro_potencia_eur", ascending=False).reset_index(drop=True))


def oversized_share(valid: pd.DataFrame) -> float:
    """Fracción de facturas con potencia contratada por encima de la óptima."""
    if valid.empty:  # evita dividir entre cero si no hay facturas
        return 0.0
    frame = with_savings(valid)
    return float((frame["ahorro_potencia_eur"] > 0).mean())


def average_pvpc_price(prices: pd.DataFrame) -> float:
    """Precio medio PVPC del periodo descargado (EUR/MWh)."""
    # coerce: si llega algún valor no numérico, se ignora en la media
    return float(pd.to_numeric(prices["precio_eur_mwh"], errors="coerce").mean())


def price_by_hour(prices: pd.DataFrame) -> pd.DataFrame:
    """Precio medio por hora del día (0-23), sobre precios ya validados."""
    # fecha_hora ya viene en hora de Madrid desde validate_prices
    hora = prices["fecha_hora"].dt.hour.rename("hora")
    return (prices.groupby(hora)["precio_eur_mwh"].mean()
            .reset_index().sort_values("hora").reset_index(drop=True))


def price_by_month(prices: pd.DataFrame) -> pd.DataFrame:
    """Precio medio por mes (AAAA-MM)."""
    mes = prices["fecha_hora"].dt.strftime("%Y-%m").rename("mes")
    return prices.groupby(mes)["precio_eur_mwh"].mean().reset_index()


def peak_valley_spread(prices: pd.DataFrame) -> float:
    """Diferencia entre la hora media más cara y la más barata (EUR/MWh).

    Es lo que se ahorra, de media, moviendo 1 MWh de la peor hora a la mejor.
    """
    por_hora = price_by_hour(prices)["precio_eur_mwh"]
    return float(por_hora.max() - por_hora.min())
