import io
import zipfile

import pytest
from fastapi.testclient import TestClient

from api.main import create_app
from energia_app.train import train
from tests.energia.features.helpers import serie_utc
from tests.energia.modeling.helpers import small_config

FACTURA = {
    "id_factura": "F1", "sector": "taller", "tarifa": "3.0TD",
    "fecha_inicio": "2026-01-01", "fecha_fin": "2026-01-31",
    "potencia_contratada_kw": 30, "potencia_maxima_kw": 10.0,
    "consumo_kwh": 1000, "reactiva_kvarh": 500, "importe_total_eur": 300.0,
}


@pytest.fixture
def rutas(tmp_path):
    """CSV de precios sintéticos y un modelo pequeño entrenado con ellos."""
    serie = serie_utc()
    csv = tmp_path / "precios.csv"
    serie.rename("precio_eur_mwh").rename_axis("fecha_hora").reset_index().assign(
        fecha_hora=lambda d: d["fecha_hora"].map(lambda t: t.isoformat())).to_csv(csv, index=False)
    bundle, _, _ = train(small_config()[0], serie)
    ruta_modelo = tmp_path / "modelo.joblib"
    bundle.save(ruta_modelo)
    return csv, ruta_modelo


@pytest.fixture
def client(rutas, monkeypatch):
    monkeypatch.setenv("AI_MODE", "mock")
    with TestClient(create_app(*rutas)) as c:  # el "with" ejecuta el arranque (lifespan)
        yield c


def test_health_ok(client):
    body = client.get("/health").json()

    assert body["status"] == "ok"
    assert body["model_loaded"] is True
    assert body["price_hours"] == 42 * 24


def test_health_degraded_sin_modelo(rutas, tmp_path):
    with TestClient(create_app(rutas[0], tmp_path / "no_existe.joblib")) as c:
        body = c.get("/health").json()

    assert body["status"] == "degraded" and body["model_loaded"] is False


def test_forecast_sin_modelo_devuelve_503(rutas, tmp_path):
    with TestClient(create_app(rutas[0], tmp_path / "no_existe.joblib")) as c:
        assert c.get("/forecast").status_code == 503


def test_forecast_da_24_horas_y_3_mejores(client):
    body = client.get("/forecast").json()

    assert len(body["horas"]) == 24
    assert len(body["mejores_horas"]) == 3


def test_audit_calcula_ahorro_y_reactiva(client):
    # Mismas cuentas que test_metrics: 15 kW de más * 30 días * 43,318553 €/kW·año / 365 = 53,41; reactiva 7,06
    body = client.post("/audit", json=FACTURA).json()

    assert body["potencia_optima_kw"] == 15
    assert body["ahorro_potencia_eur"] == pytest.approx(15 * 30 * 43.318553 / 365, abs=0.01)
    assert body["penalizacion_reactiva_eur"] == pytest.approx(170 * 0.041554, abs=0.01)


def test_audit_factura_invalida_devuelve_422_con_motivo(client):
    respuesta = client.post("/audit", json={**FACTURA, "potencia_contratada_kw": 10})

    assert respuesta.status_code == 422
    assert "15 kW" in respuesta.json()["detail"]


def test_audit_falta_un_campo_devuelve_422(client):
    sin_tarifa = {k: v for k, v in FACTURA.items() if k != "tarifa"}

    assert client.post("/audit", json=sin_tarifa).status_code == 422


def test_explain_en_mock_usa_las_cifras(client):
    body = client.post("/explain", json=FACTURA).json()

    assert body["provider"] == "mock"
    assert "53.41 EUR" in body["text"]


def test_explain_con_hf_sin_token_devuelve_502(client, monkeypatch):
    monkeypatch.setenv("AI_MODE", "hf")
    monkeypatch.delenv("HF_TOKEN", raising=False)

    assert client.post("/explain", json=FACTURA).status_code == 502


def test_quality_da_media_de_7_dias(client):
    body = client.get("/quality").json()

    assert len(body["dias"]) == 7
    assert body["mae_modelo_media"] > 0


def test_metrics_cuenta_previsiones_y_peticiones(client):
    client.get("/forecast")
    client.get("/forecast")

    texto = client.get("/metrics").text

    assert "energia_forecast_count_total 2.0" in texto
    assert 'energia_requests_total{endpoint="/forecast",status="200"} 2.0' in texto
    assert "energia_model_mae_7d" in texto


def test_cors_permite_el_origen_configurado(rutas, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://energia-front.onrender.com, http://localhost:5173")
    with TestClient(create_app(*rutas)) as c:
        r = c.get("/health", headers={"Origin": "https://energia-front.onrender.com"})
        # x-api-key entre las cabeceras permitidas: si no, el navegador no dejaría mandar la clave
        previo = c.options("/audit", headers={"Origin": "http://localhost:5173",
                                              "Access-Control-Request-Method": "POST",
                                              "Access-Control-Request-Headers": "content-type, x-api-key"})

    assert r.headers["access-control-allow-origin"] == "https://energia-front.onrender.com"
    assert previo.status_code == 200
    assert previo.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_cors_rechaza_otros_origenes(rutas, monkeypatch):
    monkeypatch.setenv("CORS_ORIGINS", "https://energia-front.onrender.com")
    with TestClient(create_app(*rutas)) as c:
        r = c.get("/health", headers={"Origin": "https://otra-web.example.com"})

    assert r.status_code == 200  # la API responde, pero el navegador no dejará leerla
    assert "access-control-allow-origin" not in r.headers


PDF_PRUEBA = __import__("pathlib").Path(__file__).resolve().parents[1] / "fixtures" / "factura_prueba.pdf"


def csv_factura(**cambios) -> bytes:
    fila = {**FACTURA, **cambios}
    return "\n".join([",".join(fila), ",".join(str(v) for v in fila.values())]).encode()


def zip_de_facturas(*nombres: str) -> bytes:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for i, nombre in enumerate(nombres):
            zf.writestr(nombre, csv_factura(id_factura=f"Z{i}"))
    return buffer.getvalue()


def subir(client, nombre: str, contenido: bytes, **extra):
    return client.post("/invoices/upload", files={"files": (nombre, contenido, "application/octet-stream")}, **extra)


def test_subir_pdf_lo_lee_y_audita(client):
    r = client.post("/invoices/upload", files={"files": ("factura.pdf", PDF_PRUEBA.read_bytes(), "application/pdf")}, data={"sector": "frio"})

    assert r.status_code == 200
    [res] = r.json()["resultados"]
    assert res["estado"] == "ok"
    assert res["campos"]["potencia_contratada_kw"] == 150
    assert res["auditoria"]["potencia_optima_kw"] == 101
    assert res["repetida"] is False
    # El desglose por periodo viaja en la respuesta; la auditoría sigue hecha con la mayor
    assert res["potencias_contratadas_kw"] == {f"P{i}": 150 for i in range(1, 7)}
    assert res["maximetros_kw"]["P2"] == 96.0


def test_subir_el_mismo_archivo_no_lo_procesa_dos_veces(client):
    archivo = {"files": ("factura.pdf", PDF_PRUEBA.read_bytes(), "application/pdf")}
    client.post("/invoices/upload", files=archivo)
    segunda = client.post("/invoices/upload", files=archivo).json()["resultados"][0]

    assert segunda["repetida"] is True
    assert 'facturas_procesadas_total{estado="ok"} 1.0' in client.get("/metrics").text


def test_subir_formato_no_admitido_da_415(client):
    r = client.post("/invoices/upload", files={"files": ("nota.docx", b"x", "application/octet-stream")})
    assert r.status_code == 415


def test_subir_mas_de_15_mb_da_413(client):
    grande = b"0" * (15 * 1024 * 1024 + 1)
    r = client.post("/invoices/upload", files={"files": ("f.csv", grande, "text/csv")})
    assert r.status_code == 413


def test_subir_un_zip_audita_cada_factura_de_dentro(client):
    r = subir(client, "facturas.zip", zip_de_facturas("enero.csv", "febrero.csv"))

    assert r.status_code == 200
    resultados = r.json()["resultados"]
    assert [x["estado"] for x in resultados] == ["ok", "ok"]
    assert [x["nombre"] for x in resultados] == ["facturas.zip/enero.csv#1", "facturas.zip/febrero.csv#1"]
    assert resultados[0]["auditoria"]["potencia_optima_kw"] == 15


def test_un_zip_con_una_ruta_maliciosa_no_tumba_la_subida(client):
    """El ZIP no se rechaza con un 4xx: cada archivo trae su estado, igual que un PDF ilegible."""
    bruto = zip_de_facturas("../fuera.csv", "buena.csv")

    r = subir(client, "facturas.zip", bruto)

    assert r.status_code == 200
    fuera, buena = r.json()["resultados"]
    assert fuera["estado"] == "error" and "Ruta no permitida" in " ".join(fuera["motivos"])
    assert buena["estado"] == "ok"


def test_subida_sin_clave_da_401_cuando_hay_clave_configurada(client, monkeypatch):
    monkeypatch.setenv("AGENT_API_KEY", "secreta")

    assert subir(client, "f.csv", csv_factura()).status_code == 401


def test_subida_con_la_clave_equivocada_da_401(client, monkeypatch):
    monkeypatch.setenv("AGENT_API_KEY", "secreta")

    assert subir(client, "f.csv", csv_factura(), headers={"X-API-Key": "otra"}).status_code == 401


def test_subida_con_la_clave_buena_pasa(client, monkeypatch):
    monkeypatch.setenv("AGENT_API_KEY", "secreta")

    r = subir(client, "f.csv", csv_factura(), headers={"X-API-Key": "secreta"})

    assert r.status_code == 200
    assert r.json()["resultados"][0]["estado"] == "ok"


def test_sin_la_variable_la_subida_queda_abierta(client, monkeypatch):
    """Así siguen funcionando el desarrollo local y la web estática de hoy."""
    monkeypatch.delenv("AGENT_API_KEY", raising=False)

    assert subir(client, "f.csv", csv_factura()).status_code == 200


def test_evento_del_embudo_se_cuenta_en_metrics(client):
    assert client.post("/eventos", json={"evento": "factura_leida"}).status_code == 204
    assert client.post("/eventos", json={"evento": "factura_leida"}).status_code == 204

    metricas = client.get("/metrics").text

    assert 'circuito_embudo_total{evento="factura_leida"} 2.0' in metricas


def test_evento_desconocido_da_422_y_no_se_cuenta(client):
    """Una lista cerrada: nadie puede llenar Prometheus de etiquetas inventadas."""
    assert client.post("/eventos", json={"evento": "lo-que-sea"}).status_code == 422
    assert client.post("/eventos", json={"evento": "x" * 41}).status_code == 422

    assert "lo-que-sea" not in client.get("/metrics").text


def test_resumen_da_la_media_y_las_reglas(client):
    body = client.get("/resumen").json()

    assert body["facturas"] > 0
    assert body["media_anual_eur"] == pytest.approx(body["media_mensual_eur"] * 12, abs=0.05)
    assert 0 <= body["pct_con_ahorro"] <= 1
    assert body["reglas"]["eur_kw_dia"]["3.0TD"] == pytest.approx(43.318553 / 365, abs=1e-6)
    assert "sintéticas" in body["fuente"] and "BOE" in body["fuente"]


def test_cabeceras_de_seguridad_en_cada_respuesta(client):
    r = client.get("/health")

    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["X-Frame-Options"] == "DENY"


def test_el_limite_por_ip_corta_con_429_y_se_cuenta(client):
    """/explain admite 10 por minuto y por IP: la 11.ª se corta, así no se puede vaciar el modelo a consultas."""
    codigos = [client.post("/explain", json=FACTURA).status_code for _ in range(11)]

    assert codigos[:10] == [200] * 10
    assert codigos[10] == 429
    assert 'circuito_peticiones_limitadas_total{endpoint="/explain"} 1.0' in client.get("/metrics").text


def test_x_forwarded_for_inventado_no_salta_el_limite(client, monkeypatch):
    """Sin proxy de confianza, cambiar la cabecera en cada petición no da un cupo nuevo."""
    monkeypatch.delenv("TRUSTED_PROXIES", raising=False)
    codigos = [client.post("/explain", json=FACTURA, headers={"X-Forwarded-For": f"9.9.9.{i}"}).status_code for i in range(11)]

    assert codigos[10] == 429


def test_la_ip_real_detras_del_proxy_tiene_su_propio_limite(client, monkeypatch):
    monkeypatch.setenv("TRUSTED_PROXIES", "testclient")  # el «proxy» es el cliente de pruebas
    for _ in range(10):
        client.post("/explain", json=FACTURA, headers={"X-Forwarded-For": "1.1.1.1"})

    assert client.post("/explain", json=FACTURA, headers={"X-Forwarded-For": "1.1.1.1"}).status_code == 429
    assert client.post("/explain", json=FACTURA, headers={"X-Forwarded-For": "2.2.2.2"}).status_code == 200


def test_ventana_deslizante_vuelve_a_dejar_pasar():
    from api.main import LimitePorIP

    lim = LimitePorIP(2, ventana=60)
    assert lim.permite("ip", 0) and lim.permite("ip", 1)
    assert not lim.permite("ip", 2)
    assert lim.permite("ip", 61.5)


def test_asesor_responde_con_las_cifras_de_audit_y_acciones(client):
    auditoria = client.post("/audit", json=FACTURA).json()
    body = client.post("/asesor", json={"pregunta": "¿Cuánto voy a ahorrar?", "factura": FACTURA}).json()

    total = auditoria["ahorro_potencia_eur"] + auditoria["penalizacion_reactiva_eur"]
    assert f"{total:.2f}".replace(".", ",") in body["texto"]
    assert body["intencion"] == "ahorro" and body["provider"] == "mock"
    assert any(a["tipo"] == "ir" for a in body["acciones"])


def test_asesor_con_factura_invalida_da_422(client):
    r = client.post("/asesor", json={"pregunta": "hola", "factura": {**FACTURA, "potencia_contratada_kw": 5}})
    assert r.status_code == 422


def test_la_api_atribuye_los_eventos_al_enlace_y_lo_cuenta(rutas, monkeypatch, tmp_path):
    monkeypatch.setenv("REFERIDOS_DB", str(tmp_path / "ref.sqlite"))
    monkeypatch.setenv("AI_MODE", "mock")
    with TestClient(create_app(*rutas)) as c:
        for ev in ("visita", "visita", "factura_leida"):
            assert c.post("/eventos", json={"evento": ev, "ref": "INVITA42"}).status_code == 204
        assert c.post("/eventos", json={"evento": "visita"}).status_code == 204  # sin enlace: no cuenta

        assert c.get("/referidos/INVITA42").json() == {"codigo": "INVITA42", "visita": 2, "factura_leida": 1, "firmado": 0, "documento_enviado": 0}
        assert c.get("/referidos/mal").status_code == 422
        assert 'circuito_embudo_total{evento="ref_visita"} 2.0' in c.get("/metrics").text


LEAD = {"tipo": "gestion", "nombre": "Ana Ejemplo", "empresa": "Talleres Ejemplo SL", "contacto": "ana@example.com",
        "ahorro_anual_eur": 2371.0, "consentimiento": True}


def test_leads_apagados_hasta_que_el_titular_los_active(client, monkeypatch):
    monkeypatch.delenv("LEADS_ACTIVOS", raising=False)
    assert client.post("/leads", json=LEAD).status_code == 503


def test_lead_con_consentimiento_se_guarda_y_solo_lo_lee_el_titular(client, monkeypatch):
    monkeypatch.setenv("LEADS_ACTIVOS", "1")
    monkeypatch.setenv("ADMIN_TOKEN", "clave-larga-de-prueba")

    assert client.post("/leads", json=LEAD).status_code == 201
    assert client.post("/leads", json={**LEAD, "consentimiento": False}).status_code == 422
    assert client.post("/leads", json={**LEAD, "contacto": "no-vale"}).status_code == 422

    assert client.get("/admin/leads").status_code == 401
    assert client.get("/admin/leads", headers={"X-Admin-Token": "otra"}).status_code == 401
    leidos = client.get("/admin/leads", headers={"X-Admin-Token": "clave-larga-de-prueba"}).json()["leads"]
    assert leidos[0]["contacto"] == "ana@example.com" and leidos[0]["tipo"] == "gestion"


def test_sin_admin_token_la_lectura_de_leads_no_existe(client, monkeypatch):
    monkeypatch.delenv("ADMIN_TOKEN", raising=False)
    assert client.get("/admin/leads", headers={"X-Admin-Token": "x"}).status_code == 404


def test_audit_anual_usa_el_pico_de_todas_las_facturas(client):
    invierno = {**FACTURA, "id_factura": "E", "potencia_maxima_kw": 10.0}
    verano = {**FACTURA, "id_factura": "J", "fecha_inicio": "2026-07-01", "fecha_fin": "2026-07-31", "potencia_maxima_kw": 25.0}
    body = client.post("/audit/anual", json={"facturas": [invierno, verano]}).json()

    assert body["potencia_optima_kw"] == 27  # ceil(25 * 1,05), no los 15 que saldrían de enero
    assert body["facturas"] == 2 and body["suficiente"] is False


def test_audit_anual_rechaza_suministros_mezclados(client):
    otra = {**FACTURA, "id_factura": "X", "tarifa": "6.1TD"}
    assert client.post("/audit/anual", json={"facturas": [FACTURA, otra]}).status_code == 422


def test_datadis_apagado_por_defecto(client, monkeypatch):
    monkeypatch.delenv("DATADIS_ACTIVO", raising=False)
    r = client.post("/datadis/auditar", json={"cups": "ES0021000000000001RK", "nif": "12345678Z", "consentimiento": True})
    assert r.status_code == 503


def test_datadis_audita_doce_meses_y_guarda_la_prueba_del_consentimiento(client, monkeypatch):
    monkeypatch.setenv("DATADIS_ACTIVO", "1")
    monkeypatch.setenv("DATADIS_MODE", "mock")
    base = {"cups": "ES0021000000000001RK", "nif": "12345678Z"}

    assert client.post("/datadis/auditar", json={**base, "consentimiento": False}).status_code == 422
    assert client.post("/datadis/auditar", json={**base, "nif": "12345678A", "consentimiento": True}).status_code == 422
    body = client.post("/datadis/auditar", json={**base, "consentimiento": True}).json()

    assert body["fuente"] == "datadis" and body["suficiente"] is True and len(body["meses"]) == 12
    assert body["consentimiento"]["version"].startswith("datadis-v1")


def test_encargo_guarda_el_pdf_firmado_solo_para_el_titular(client, monkeypatch, tmp_path):
    import base64

    monkeypatch.setenv("LEADS_ACTIVOS", "1")
    monkeypatch.setenv("ADMIN_TOKEN", "clave-larga-de-prueba")
    monkeypatch.setenv("ENCARGOS_DIR", str(tmp_path / "encargos"))
    pdf = b"%PDF-1.4\n" + b"x" * 200
    datos = {"nombre": "Ana Ejemplo", "contacto": "ana@example.com", "cups": "ES0021000000000001RK", "consentimiento": True,
             "pdf_base64": base64.b64encode(pdf).decode()}

    assert client.post("/encargos", json={**datos, "pdf_base64": base64.b64encode(b"no es pdf" * 20).decode()}).status_code == 422
    r = client.post("/encargos", json=datos)
    assert r.status_code == 201
    i = r.json()["id"]
    fichero = tmp_path / "encargos" / f"encargo-{i:05d}.pdf"
    assert fichero.read_bytes() == pdf and oct(fichero.stat().st_mode)[-3:] == "600"
    assert client.get(f"/admin/encargos/{i}").status_code == 401
    assert client.get(f"/admin/encargos/{i}", headers={"X-Admin-Token": "clave-larga-de-prueba"}).content == pdf



def test_con_datadis_real_la_web_publica_no_consulta_datos_de_nadie(client, monkeypatch):
    """Sin verificar al titular, un anónimo no puede pedir los datos de un CUPS ajeno diciendo un NIF."""
    monkeypatch.setenv("DATADIS_ACTIVO", "1")
    monkeypatch.setenv("DATADIS_MODE", "real")
    r = client.post("/datadis/auditar", json={"cups": "ES0021000000000001RK", "nif": "12345678Z", "consentimiento": True})

    assert r.status_code == 403 and r.json()["detail"].startswith("revision_manual")


def test_la_consulta_real_la_lanza_el_titular_con_su_clave(client, monkeypatch):
    monkeypatch.setenv("DATADIS_ACTIVO", "1")
    monkeypatch.setenv("DATADIS_MODE", "mock")
    monkeypatch.setenv("ADMIN_TOKEN", "clave-larga-de-prueba")
    datos = {"cups": "ES0021000000000001RK", "nif": "12345678Z", "consentimiento": True}

    assert client.post("/admin/datadis/auditar", json=datos).status_code == 401
    assert client.post("/admin/datadis/auditar", json=datos, headers={"X-Admin-Token": "clave-larga-de-prueba"}).json()["fuente"] == "datadis"
