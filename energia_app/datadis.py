"""Datadis: los datos oficiales del contador (los dan las distribuidoras) para auditar 12 meses sin facturas.

El cliente autoriza tu NIF (o, con acuerdo de partner, da su consentimiento en Circuito) y aquí se descargan:
contrato (potencias y tarifa), potencia máxima por mes y periodo, consumo y reactiva por periodo. Con eso se
construye una fila por mes, igual que una factura, y se audita con metrics.audit_conjunto: el pico del año.

Modos (DATADIS_MODE):
- mock (por defecto): datos simulados con la forma documentada de la API. Tests, CI y demo.
- real: API privada de Datadis con DATADIS_USUARIO y DATADIS_CLAVE (tus credenciales; nunca en el código).
  Los endpoints siguen la referencia comunitaria de la API privada (clientes MIT como ctr-datadis):
  /nikola-auth/tokens/login, /api-private/api/get-supplies-v2, get-contract-detail-v2, get-max-power-v2,
  get-consumption-data-v2 y get-reactive-data-v2, con `authorizedNif` para consultar al cliente autorizado.
  Hay que confirmarlos contra la documentación oficial al tener credenciales.
"""

from __future__ import annotations

import math
import os
from dataclasses import dataclass
from datetime import date

import pandas as pd

BASE = "https://datadis.es"
IMPORTE_DESCONOCIDO = 0.01  # Datadis no da el importe: marcador para el validador; no se usa en ninguna cuenta


class DatadisError(RuntimeError):
    """Datadis no responde, no hay autorización o faltan credenciales."""


def ultimos_meses(hoy: date, n: int = 12) -> list[str]:
    """Los n meses completos anteriores a hoy, como «AAAA/MM», del más antiguo al más reciente."""
    y, m = hoy.year, hoy.month
    meses = []
    for _ in range(n):
        m -= 1
        if m == 0:
            y, m = y - 1, 12
        meses.append(f"{y}/{m:02d}")
    return meses[::-1]


def _tarifa(codigo: str) -> str:
    c = str(codigo).upper().replace(" ", "")
    if "6.1" in c or c.startswith("61"):
        return "6.1TD"
    if "3.0" in c or c.startswith("30"):
        return "3.0TD"
    if "2.0" in c or c.startswith("20"):
        return "2.0TD"
    return c


@dataclass
class DatosSuministro:
    cups: str
    distribuidora: str
    tarifa: str
    potencias_contratadas_kw: list[float]
    max_potencia: list[dict]  # [{date: "aaaa/MM/dd", maxPower: W, period: "1".."6"}]
    consumo: list[dict]  # [{date: "aaaa/MM/dd", consumptionKWh: kWh}] (horario)
    reactiva: list[dict]  # [{date: "aaaa/MM", energy_p1..energy_p6}]


def a_facturas(d: DatosSuministro, sector: str = "sin_indicar") -> pd.DataFrame:
    """Una fila por mes, con las columnas de una factura, lista para validator y metrics."""
    meses = sorted({x["date"][:7] for x in d.max_potencia} | {x["date"][:7] for x in d.reactiva})
    filas = []
    for mes in meses:
        y, m = (int(p) for p in mes.split("/"))
        inicio = date(y, m, 1)
        fin = date(y + (m == 12), 1 if m == 12 else m + 1, 1)
        picos = [x["maxPower"] / 1000 for x in d.max_potencia if x["date"].startswith(mes)]
        consumo = sum(float(x.get("consumptionKWh") or 0) for x in d.consumo if x["date"].startswith(mes))
        reac = next((x for x in d.reactiva if x["date"].startswith(mes)), {})
        # La reactiva se factura en los periodos 1 a 5; en el 6 vale 0 (resolución de peajes 2026)
        reactiva = sum(float(reac.get(f"energy_p{i}") or 0) for i in range(1, 6))
        if not picos:
            continue
        filas.append({
            "id_factura": f"DATADIS-{mes.replace('/', '')}", "sector": sector, "provincia": "", "tarifa": d.tarifa,
            "fecha_inicio": inicio.isoformat(), "fecha_fin": fin.isoformat(),
            "potencia_contratada_kw": max(d.potencias_contratadas_kw), "potencia_maxima_kw": round(max(picos), 3),
            "consumo_kwh": round(consumo, 1), "reactiva_kvarh": round(reactiva, 1), "importe_total_eur": IMPORTE_DESCONOCIDO,
        })
    return pd.DataFrame(filas)


class DatadisCliente:
    def __init__(self, modo: str = "mock", usuario: str | None = None, clave: str | None = None, timeout: float = 30):
        self.modo, self.usuario, self.clave, self.timeout = modo, usuario, clave, timeout
        if modo not in {"mock", "real"}:
            raise DatadisError(f"DATADIS_MODE no soportado: {modo}")

    @classmethod
    def from_env(cls) -> "DatadisCliente":
        return cls(os.getenv("DATADIS_MODE", "mock"), os.getenv("DATADIS_USUARIO"), os.getenv("DATADIS_CLAVE"))

    def suministro(self, cups: str, nif: str, hoy: date | None = None) -> DatosSuministro:
        meses = ultimos_meses(hoy or date.today())
        return self._mock(cups, meses) if self.modo == "mock" else self._real(cups, nif, meses)

    # ------------------------------------------------------------------ simulado
    @staticmethod
    def _mock(cups: str, meses: list[str]) -> DatosSuministro:
        """Una nave con 60 kW contratados, pico en verano (frío) y algo de reactiva. Determinista."""
        maximos, consumo, reactiva = [], [], []
        for mes in meses:
            m = int(mes[5:])
            pico_kw = 24 + 20 * math.exp(-((m - 7.2) ** 2) / 3)  # ~44 kW en julio, ~24 kW en invierno
            maximos.append({"cups": cups, "date": f"{mes}/15", "time": "13:00", "maxPower": round(pico_kw * 1000), "period": "1"})
            consumo.append({"cups": cups, "date": f"{mes}/01", "time": "00:00", "consumptionKWh": round(4200 + 90 * pico_kw, 1)})
            reactiva.append({"date": mes, **{f"energy_p{i}": round(260 + 6 * pico_kw, 1) if i <= 5 else 40.0 for i in range(1, 7)}})
        return DatosSuministro(cups=cups, distribuidora="2", tarifa="3.0TD", potencias_contratadas_kw=[60.0] * 6,
                               max_potencia=maximos, consumo=consumo, reactiva=reactiva)

    # ------------------------------------------------------------------ real
    def _real(self, cups: str, nif: str, meses: list[str]) -> DatosSuministro:
        if not (self.usuario and self.clave):
            raise DatadisError("Faltan DATADIS_USUARIO y DATADIS_CLAVE en el entorno")
        import httpx

        try:
            with httpx.Client(base_url=BASE, timeout=self.timeout) as c:
                r = c.post("/nikola-auth/tokens/login", data={"username": self.usuario, "password": self.clave})
                r.raise_for_status()
                c.headers["Authorization"] = f"Bearer {r.text.strip()}"
                aut = {"authorizedNif": nif}
                sumi = c.get("/api-private/api/get-supplies-v2", params=aut).json().get("supplies", [])
                fila = next((s for s in sumi if s.get("cups", "").upper() == cups.upper()), None)
                if fila is None:
                    raise DatadisError("Ese CUPS no aparece entre los suministros autorizados a este NIF")
                dist = str(fila.get("distributorCode"))
                base = {"cups": cups, "distributorCode": dist, **aut}
                contrato = c.get("/api-private/api/get-contract-detail-v2", params=base).json().get("contract", [{}])[0]
                rango = {**base, "startDate": meses[0], "endDate": meses[-1]}
                maxp = c.get("/api-private/api/get-max-power-v2", params=rango).json().get("maxPower", [])
                cons = c.get("/api-private/api/get-consumption-data-v2",
                             params={**rango, "measurementType": "0", "pointType": str(fila.get("pointType", "5"))}).json().get("timeCurve", [])
                reac = c.get("/api-private/api/get-reactive-data-v2", params=rango).json().get("reactiveEnergy", {}).get("energy", [])
        except httpx.HTTPError as exc:
            raise DatadisError(f"Datadis no ha respondido: {exc}") from exc
        potencias = [float(p) for p in contrato.get("contractedPowerkW", []) if p not in (None, "")]
        if not potencias:
            raise DatadisError("Datadis no ha devuelto las potencias contratadas")
        return DatosSuministro(cups=cups, distribuidora=dist, tarifa=_tarifa(contrato.get("accessFare", "")),
                               potencias_contratadas_kw=potencias, max_potencia=maxp, consumo=cons, reactiva=reac)
