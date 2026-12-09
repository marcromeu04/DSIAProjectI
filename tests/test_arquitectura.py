"""Fronteras entre capas comprobadas en cada push.

Si un cambio (tuyo o de un agente) cruza una frontera, este test falla y dice cuál.
La regla vive aquí, no en un comentario ni en un documento que nadie relee.
"""

import ast
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parents[1]

# (ficheros, módulos que NO pueden importar, por qué)
REGLAS = [
    ("energia_app/**/*.py", ("api", "web"),
     "el núcleo no sabe que existe una API ni una web"),
    ("web/**/*.py", ("energia_app",),
     "la web solo habla con la API por HTTP (API_URL)"),
    ("mcp_server/**/*.py", ("energia_app", "api", "web"),
     "el servidor MCP solo habla con la API por HTTP (ENERGIA_API_URL)"),
    ("energia_app/features/*.py", ("energia_app.modeling", "energia_app.ai_client", "energia_app.train"),
     "las features no conocen el modelo ni la IA"),
    ("energia_app/modeling/*.py", ("energia_app.ai_client", "energia_app.train", "energia_app.cli"),
     "el modelado no conoce a quien lo orquesta"),
    ("energia_app/loader.py", ("energia_app.features", "energia_app.modeling", "energia_app.ai_client"),
     "leer datos no depende del modelo"),
    ("energia_app/validator.py", ("energia_app.features", "energia_app.modeling", "energia_app.ai_client"),
     "validar no depende del modelo"),
    ("energia_app/metrics.py", ("energia_app.features", "energia_app.modeling", "energia_app.ai_client"),
     "las métricas de negocio no dependen del modelo"),
]


def _modulo(fichero: Path) -> str:
    partes = fichero.relative_to(RAIZ).with_suffix("").parts
    return ".".join(partes[:-1] if partes[-1] == "__init__" else partes)


def _importa(fichero: Path) -> set[str]:
    """Módulos que importa el fichero, con los imports relativos ya resueltos."""
    paquete = _modulo(fichero).rsplit(".", 1)[0] if fichero.name != "__init__.py" else _modulo(fichero)
    vistos = set()
    for nodo in ast.walk(ast.parse(fichero.read_text(encoding="utf-8"))):
        if isinstance(nodo, ast.Import):
            vistos |= {alias.name for alias in nodo.names}
        elif isinstance(nodo, ast.ImportFrom):
            if nodo.level:
                base = paquete.split(".")
                base = base[: len(base) - (nodo.level - 1)]
                vistos.add(".".join(base + ([nodo.module] if nodo.module else [])))
            elif nodo.module:
                vistos.add(nodo.module)
    return vistos


CASOS = [(f, prohibidos, motivo)
         for patron, prohibidos, motivo in REGLAS
         for f in sorted(RAIZ.glob(patron))]


@pytest.mark.parametrize("fichero, prohibidos, motivo", CASOS,
                         ids=[str(c[0].relative_to(RAIZ)) for c in CASOS])
def test_respeta_las_capas(fichero, prohibidos, motivo):
    cruces = sorted(m for m in _importa(fichero)
                    if any(m == p or m.startswith(p + ".") for p in prohibidos))
    assert not cruces, f"{fichero.relative_to(RAIZ)} importa {cruces}: {motivo}"


# El frontend (TypeScript) tampoco puede saltarse la API: nada de importar código o datos
# del núcleo Python. Toda cifra le llega por HTTP desde VITE_API_URL.
FRONT = sorted(p for ext in ("ts", "tsx", "js") for p in (RAIZ / "frontend" / "src").rglob(f"*.{ext}"))
PROHIBIDO_EN_FRONT = ("energia_app", "ventas_app", "data/raw", ".joblib")


@pytest.mark.parametrize("fichero", FRONT, ids=[str(f.relative_to(RAIZ)) for f in FRONT])
def test_frontend_solo_habla_con_la_api(fichero):
    texto = fichero.read_text(encoding="utf-8")
    cruces = [p for p in PROHIBIDO_EN_FRONT if p in texto]
    assert not cruces, f"{fichero.relative_to(RAIZ)} menciona {cruces}: el frontend solo habla con la API por HTTP"
