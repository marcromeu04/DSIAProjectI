"""El servidor MCP visto desde fuera: qué petición le llega a la API y qué recibe el agente.

Lo único que se sustituye es el canal (un `httpx.MockTransport`). La URL, la cabecera y
el cuerpo multiparte los sigue construyendo el servidor, así que son lo que se comprueba.
Ningún test usa la red.
"""

import asyncio
import base64
from pathlib import Path

import httpx
import pytest
from mcp.server.mcpserver.exceptions import ToolError

from mcp_server import server
from mcp_server.server import mcp

PDF_PRUEBA = Path(__file__).resolve().parents[1] / "fixtures" / "factura_prueba.pdf"

SUBIDA = {"resultados": [{"nombre": "junio.pdf", "estado": "ok", "repetida": False,
                          "auditoria": {"potencia_contratada_kw": 150.0, "potencia_optima_kw": 101.0,
                                        "ahorro_potencia_eur": 248.5, "penalizacion_reactiva_eur": 0.0}}]}

# Las tres más baratas (03:00, 14:00, 04:00) no son las tres primeras ni van seguidas:
# así el test falla si se devuelven las primeras horas en vez de las más baratas.
PRECIOS = {"00:00": 90.0, "01:00": 70.0, "02:00": 68.0, "03:00": 40.0,
           "04:00": 55.0, "13:00": 120.0, "14:00": 45.0, "15:00": 130.0}
PREVISION = {"dia": "2026-06-03",
             "horas": [{"hora": h, "precio_eur_mwh": p} for h, p in PRECIOS.items()],
             "mejores_horas": ["03:00", "14:00", "04:00"]}


@pytest.fixture(autouse=True)
def entorno(monkeypatch):
    """Lo que un agente pondría en su configuración."""
    monkeypatch.setenv("ENERGIA_API_URL", "https://energia-api.test/")
    monkeypatch.setenv("AGENT_API_KEY", "clave-de-agente")


def simular(monkeypatch, manejar) -> list[httpx.Request]:
    """Pone `manejar` como API y devuelve la lista donde se van guardando sus peticiones."""
    recibidas: list[httpx.Request] = []
    crear_cliente = server.crear_cliente

    def intermediario(peticion: httpx.Request) -> httpx.Response:
        peticion.read()
        recibidas.append(peticion)
        return manejar(peticion)

    monkeypatch.setattr(server, "crear_cliente",
                        lambda: crear_cliente(transporte=httpx.MockTransport(intermediario)))
    return recibidas


def contesta(cuerpo: dict, codigo: int = 200):
    """Una API que siempre responde lo mismo."""
    return lambda _: httpx.Response(codigo, json=cuerpo)


def test_auditar_desde_una_ruta_sube_el_archivo_con_la_clave(monkeypatch):
    recibidas = simular(monkeypatch, contesta(SUBIDA))

    resultado = server.auditar_factura(str(PDF_PRUEBA), "junio.pdf", sector="frio")

    [peticion] = recibidas
    assert peticion.method == "POST"
    assert str(peticion.url) == "https://energia-api.test/invoices/upload"
    assert peticion.headers["X-API-Key"] == "clave-de-agente"
    assert b'filename="junio.pdf"' in peticion.content
    assert PDF_PRUEBA.read_bytes() in peticion.content
    assert b"frio" in peticion.content
    assert resultado == SUBIDA


def test_auditar_desde_base64_sube_los_mismos_bytes(monkeypatch):
    recibidas = simular(monkeypatch, contesta(SUBIDA))
    csv = b"id_factura;tarifa\nF1;3.0TD\n"

    server.auditar_factura(base64.b64encode(csv).decode(), "consumos.csv")

    [peticion] = recibidas
    assert str(peticion.url) == "https://energia-api.test/invoices/upload"
    assert csv in peticion.content
    assert b'name="sector"' not in peticion.content  # sin sector no se manda el campo


@pytest.mark.parametrize("ruta_o_base64", [
    "",
    "   ",
    "/no/existe/factura.pdf",
    "esto no es base64",
], ids=["vacío", "espacios", "ruta inexistente", "texto cualquiera"])
def test_una_entrada_que_no_es_ruta_ni_base64_no_llega_a_la_api(monkeypatch, ruta_o_base64):
    recibidas = simular(monkeypatch, contesta(SUBIDA))

    with pytest.raises(ToolError):
        server.auditar_factura(ruta_o_base64, "factura.pdf")

    assert recibidas == []


def test_un_archivo_de_mas_de_15_mb_no_llega_a_la_api(monkeypatch, tmp_path):
    recibidas = simular(monkeypatch, contesta(SUBIDA))
    grande = tmp_path / "grande.csv"
    grande.write_bytes(b"0" * (15 * 1024 * 1024 + 1))

    with pytest.raises(ToolError, match="15 MB"):
        server.auditar_factura(str(grande), "grande.csv")

    assert recibidas == []


def test_las_horas_mas_baratas_salen_ordenadas_y_con_la_prevision_entera(monkeypatch):
    recibidas = simular(monkeypatch, contesta(PREVISION))

    resultado = server.horas_mas_baratas_manana()

    [peticion] = recibidas
    assert (peticion.method, str(peticion.url)) == ("GET", "https://energia-api.test/forecast")
    assert [h["hora"] for h in resultado["mas_baratas"]] == ["03:00", "14:00", "04:00"]
    assert [h["precio_eur_mwh"] for h in resultado["mas_baratas"]] == [40.0, 45.0, 55.0]
    assert resultado["horas"] == PREVISION["horas"]  # los datos crudos siguen enteros
    assert resultado["dia"] == PREVISION["dia"]


def test_el_estado_dice_que_api_ha_mirado(monkeypatch):
    recibidas = simular(monkeypatch, contesta({"status": "degraded", "model_loaded": False}))

    estado = server.estado_del_servicio()

    assert str(recibidas[0].url) == "https://energia-api.test/health"
    assert estado["status"] == "degraded"  # un servicio a medias se cuenta, no se oculta
    assert estado["model_loaded"] is False
    assert estado["api_url"] == "https://energia-api.test"


def test_sin_clave_no_se_manda_cabecera_y_la_api_es_la_local(monkeypatch):
    monkeypatch.delenv("AGENT_API_KEY")
    monkeypatch.delenv("ENERGIA_API_URL")
    recibidas = simular(monkeypatch, contesta({"status": "ok"}))

    server.estado_del_servicio()

    assert "X-API-Key" not in recibidas[0].headers
    assert str(recibidas[0].url) == "http://localhost:5500/health"


def test_si_la_api_rechaza_la_clave_se_nombra_la_variable(monkeypatch):
    simular(monkeypatch, contesta({"detail": "Falta o no coincide X-API-Key"}, codigo=401))

    with pytest.raises(ToolError, match="AGENT_API_KEY"):
        server.auditar_factura(base64.b64encode(b"x").decode(), "junio.pdf")


def test_un_error_de_la_api_llega_con_su_motivo(monkeypatch):
    simular(monkeypatch, contesta({"detail": "Formato no admitido: nota.docx"}, codigo=415))

    with pytest.raises(ToolError, match="Formato no admitido: nota.docx"):
        server.auditar_factura(base64.b64encode(b"x").decode(), "nota.docx")


def test_si_la_api_no_contesta_se_dice_donde_se_ha_llamado(monkeypatch):
    def caida(peticion: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("conexión rechazada", request=peticion)

    simular(monkeypatch, caida)

    with pytest.raises(ToolError, match="energia-api.test"):
        server.horas_mas_baratas_manana()


def test_las_tres_herramientas_se_publican_con_descripcion():
    herramientas = {h.name: h for h in asyncio.run(mcp.list_tools())}

    assert set(herramientas) == {"auditar_factura", "horas_mas_baratas_manana", "estado_del_servicio"}
    assert all(h.description for h in herramientas.values())
    esquema = herramientas["auditar_factura"].input_schema
    assert esquema["required"] == ["ruta_o_base64", "nombre"]
    assert all(p["description"] for p in esquema["properties"].values())
