"""Comprueba el Blueprint de Render sin desplegar: si algo de esto falla, Render fallaría."""

from pathlib import Path

import pytest
import yaml

RAIZ = Path(__file__).resolve().parents[2]


@pytest.fixture(scope="module")
def servicios():
    blueprint = yaml.safe_load((RAIZ / "render.yaml").read_text(encoding="utf-8"))
    return {s["name"]: s for s in blueprint["services"]}


def test_hay_api_web_y_front(servicios):
    assert set(servicios) == {"energia-api", "energia-web", "energia-front"}


@pytest.mark.parametrize("nombre", ["energia-api", "energia-web"])
def test_arranca_en_el_puerto_de_render(servicios, nombre):
    start = servicios[nombre]["startCommand"]
    assert "$PORT" in start and "0.0.0.0" in start


@pytest.mark.parametrize("nombre, ruta", [("energia-api", "/health"),
                                          ("energia-web", "/_stcore/health")])
def test_tiene_health_check(servicios, nombre, ruta):
    assert servicios[nombre]["healthCheckPath"] == ruta


@pytest.mark.parametrize("nombre", ["energia-api", "energia-web", "energia-front"])
def test_solo_despliega_con_ci_en_verde(servicios, nombre):
    assert servicios[nombre]["autoDeployTrigger"] == "checksPass"


def test_secretos_fuera_del_yaml(servicios):
    variables = {v["key"]: v for s in servicios.values() for v in s["envVars"]}
    assert variables["HF_TOKEN"] == {"key": "HF_TOKEN", "sync": False}
    assert variables["AI_MODE"]["value"] == "mock"
    assert variables["CORS_ORIGINS"] == {"key": "CORS_ORIGINS", "sync": False}
    assert variables["VITE_API_URL"] == {"key": "VITE_API_URL", "sync": False}


def test_la_clave_de_los_agentes_la_pide_render_en_la_api(servicios):
    """Tiene que estar en el servicio de la API: Render solo inyecta la variable donde se declara."""
    api = {v["key"]: v for v in servicios["energia-api"]["envVars"]}

    assert api["AGENT_API_KEY"] == {"key": "AGENT_API_KEY", "sync": False}


@pytest.mark.parametrize("nombre", ["energia-api", "energia-web"])
def test_los_ficheros_del_build_existen(servicios, nombre):
    for palabra in servicios[nombre]["buildCommand"].split():
        if palabra.endswith(".txt"):
            assert (RAIZ / palabra).is_file(), palabra


def test_python_fijado():
    assert (RAIZ / ".python-version").read_text().strip() == "3.12"


def test_build_refresca_precios_con_respaldo(servicios):
    build = servicios["energia-api"]["buildCommand"]
    assert "scripts.descargar_precios" in build
    assert "||" in build  # si REData falla, el build sigue con el CSV del repo
    assert build.index("descargar_precios") < build.index("energia_app.train")


def test_front_es_estatico_y_reescribe_rutas(servicios):
    front = servicios["energia-front"]
    assert front["runtime"] == "static"
    assert front["staticPublishPath"] == "frontend/dist"
    assert "npm ci" in front["buildCommand"] and "npm run build" in front["buildCommand"]
    assert {"type": "rewrite", "source": "/*", "destination": "/index.html"} in front["routes"]
