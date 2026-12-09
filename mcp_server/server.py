"""Servidor MCP del agente de ahorro energético: python -m mcp_server.server

Tres herramientas, cada una una llamada a la API del proyecto:

  auditar_factura()            POST /invoices/upload
  horas_mas_baratas_manana()   GET  /forecast
  estado_del_servicio()        GET  /health

Configuración por entorno: ENERGIA_API_URL (por defecto http://localhost:5500) y
AGENT_API_KEY (si está, viaja en la cabecera X-API-Key de todas las llamadas).

Dos reglas de este fichero:
  - Es la frontera. Lo que llega del agente (una ruta, un base64, un tamaño) se comprueba
    aquí; lo que llega de la API se traduce a un `ToolError` con un motivo en castellano,
    que es el único texto de error que el agente llega a leer.
  - Nada escribe en stdout: por ahí van los mensajes del protocolo MCP.
"""

from __future__ import annotations

import base64
import os
from pathlib import Path
from typing import Annotated, Any

import httpx
from mcp.server import MCPServer  # en mcp 1.x esta clase se llamaba FastMCP
from mcp.server.mcpserver.exceptions import ToolError
from pydantic import Field

URL_POR_DEFECTO = "http://localhost:5500"
MAX_SUBIDA = 15 * 1024 * 1024  # el mismo límite que la API, que responde 413 si se pasa
N_BARATAS = 3  # cuántas horas resume horas_mas_baratas_manana
# La API gratuita de Render se duerme a los 15 min y tarda ~1 min en despertar, y una
# factura con IA real tarda más todavía. El connect corto hace que "no hay nadie" falle rápido.
TIEMPO_ESPERA = httpx.Timeout(180.0, connect=15.0)

mcp = MCPServer(
    "energia",
    version="1.0",
    instructions=(
        "Auditoría de facturas de luz de pymes españolas con tarifa 3.0TD o 6.1TD: "
        "dice si la potencia contratada está por encima de la que se usa, cuánto se ahorra "
        "ajustándola y cuánto se paga de más por energía reactiva. También da la previsión "
        "de precio de la luz para mañana. Todas las cifras vienen de la API del proyecto."
    ),
)


def url_api() -> str:
    """La API con la que hablar, sin barra final."""
    return os.getenv("ENERGIA_API_URL", URL_POR_DEFECTO).rstrip("/")


def crear_cliente(transporte: httpx.BaseTransport | None = None) -> httpx.Client:
    """Cliente HTTP contra la API, con la URL y la clave que haya en el entorno.

    `transporte` es el punto por el que se cambia el canal sin tocar nada más:
    los tests le pasan un `httpx.MockTransport` y otra instalación podría pasarle un proxy.
    """
    clave = os.getenv("AGENT_API_KEY", "").strip()
    return httpx.Client(
        base_url=url_api(),
        headers={"X-API-Key": clave} if clave else {},
        timeout=TIEMPO_ESPERA,
        transport=transporte,
    )


def _detalle(respuesta: httpx.Response) -> str:
    """El `detail` de FastAPI si lo hay; si no, el cuerpo recortado."""
    try:
        cuerpo = respuesta.json()
    except ValueError:
        return respuesta.text[:300]
    if isinstance(cuerpo, dict) and "detail" in cuerpo:
        return str(cuerpo["detail"])
    return respuesta.text[:300]


def _pedir(metodo: str, ruta: str, **extras: Any) -> dict:
    """Una llamada a la API. Cualquier fallo sale como ToolError con su motivo."""
    try:
        with crear_cliente() as cliente:
            respuesta = cliente.request(metodo, ruta, **extras)
    except httpx.HTTPError as exc:
        raise ToolError(f"No se puede contactar con la API en {url_api()}: {exc}") from exc
    if respuesta.status_code == 401:
        raise ToolError("La API ha rechazado la clave de agente: revisa AGENT_API_KEY "
                        f"(la que espera {url_api()}).")
    if not respuesta.is_success:
        raise ToolError(f"La API ha respondido {respuesta.status_code} en {ruta}: {_detalle(respuesta)}")
    try:
        return respuesta.json()
    except ValueError as exc:
        raise ToolError(f"La API ha contestado algo que no es JSON en {ruta}.") from exc


def leer_archivo(ruta_o_base64: str, nombre: str) -> bytes:
    """Los bytes de la factura, vengan de una ruta del disco o de un base64.

    Aquí se cae todo lo que la API rechazaría (o lo que no tiene sentido mandar):
    vacío, un texto que no es ni ruta ni base64, o más de 15 MB.
    """
    texto = ruta_o_base64.strip()
    if not texto:
        raise ToolError("Hace falta la ruta del archivo o su contenido en base64.")
    if _es_archivo(texto):
        with Path(texto).open("rb") as archivo:
            datos = archivo.read(MAX_SUBIDA + 1)  # un byte de más basta para saber que se pasa
    else:
        try:
            datos = base64.b64decode(texto, validate=True)
        except ValueError as exc:
            raise ToolError(f"«{texto[:60]}» no es una ruta a un archivo que exista "
                            "ni un base64 válido.") from exc
    if not datos:
        raise ToolError(f"{nombre} está vacío: no hay nada que auditar.")
    if len(datos) > MAX_SUBIDA:
        raise ToolError(f"{nombre} pasa del límite de 15 MB que acepta la API. "
                        "Manda las facturas de una en una o en un ZIP más pequeño.")
    return datos


def _es_archivo(texto: str) -> bool:
    """True si el texto es una ruta a un archivo que existe. Un base64 nunca lo es."""
    try:
        return Path(texto).is_file()
    except (OSError, ValueError):
        return False  # demasiado largo para ser una ruta, o con caracteres imposibles


@mcp.tool()
def auditar_factura(
    ruta_o_base64: Annotated[str, Field(description=(
        "Ruta del archivo en este ordenador (por ejemplo /home/ana/facturas/junio.pdf) "
        "o el contenido del archivo codificado en base64."))],
    nombre: Annotated[str, Field(description=(
        "Nombre del archivo con su extensión (junio.pdf, facturas.zip, consumos.csv): "
        "la extensión decide cómo se lee."))],
    sector: Annotated[str | None, Field(description=(
        "Sector de la empresa en minúsculas y sin acentos (carpinteria, panaderia, taller...). "
        "Opcional: solo afina la explicación."))] = None,
) -> dict:
    """Audita las facturas de luz de una pyme y dice cuánto puede ahorrar.

    Acepta un PDF, una foto (jpg, png, webp), un CSV, un Excel, un JSON o un ZIP con
    varias facturas dentro. Devuelve `resultados` con una entrada por factura:

      - `estado`: "ok" (cifras fiables), "revisar" (faltan campos o hay dudas),
        "fuera_de_alcance" (no es 3.0TD ni 6.1TD; una tarifa 2.0TD de casa cae aquí)
        o "error" (el archivo no se ha podido leer).
      - `campos`: lo leído de la factura. `campos_dudosos`: los que conviene confirmar
        con la empresa antes de darlos por buenos.
      - `potencias_contratadas_kw` y `maximetros_kw`: el desglose por periodo («P1»…«P6» → kW)
        si la factura lo trae, y vacíos si no. La auditoría usa el mayor de cada uno.
      - `auditoria`: `potencia_contratada_kw`, `potencia_optima_kw`,
        `ahorro_potencia_eur` (lo que se ahorraría en el periodo de esa factura si se
        ajustara la potencia) y `penalizacion_reactiva_eur` (lo pagado de más por reactiva).
      - `explicacion.text`: el resumen en lenguaje llano para la empresa.
      - `motivos`: por qué el estado no es "ok".
      - `repetida`: true si la API ya había procesado ese mismo archivo.

    Si el estado no es "ok", cuenta los motivos en vez de dar una cifra como segura.
    Límite de 15 MB por archivo. El archivo no se guarda en ningún sitio: se procesa y se tira.
    """
    datos = leer_archivo(ruta_o_base64, nombre)
    return _pedir("POST", "/invoices/upload",
                  files={"files": (nombre, datos)},
                  data={"sector": sector} if sector else None)


@mcp.tool()
def horas_mas_baratas_manana() -> dict:
    """Dice a qué horas sale más barata la luz mañana, según el modelo del proyecto.

    Devuelve la previsión completa (`dia` y `horas`, con el precio en EUR/MWh de cada una
    de las 24 horas) y, ya resumido, `mas_baratas`: las horas más baratas con su precio,
    de menor a mayor. Sirve para decidir cuándo programar el consumo que se puede mover
    (hornos, bombas, cargas de batería). Son precios previstos, no confirmados.
    """
    prevision = _pedir("GET", "/forecast")
    horas = [h for h in prevision.get("horas", []) if "precio_eur_mwh" in h]
    return {**prevision, "mas_baratas": sorted(horas, key=lambda h: h["precio_eur_mwh"])[:N_BARATAS]}


@mcp.tool()
def estado_del_servicio() -> dict:
    """Comprueba si la API de energía está en pie y con qué datos y modelo trabaja.

    Devuelve `status` ("ok" o "degraded"), si el modelo está cargado, cuántas horas de
    precios tiene y hasta qué día, el modelo ganador y la `api_url` consultada. Úsalo
    cuando otra herramienta falle: "degraded" significa que a la API le faltan los precios
    o el modelo, así que la previsión de mañana no estará disponible aunque auditar sí funcione.
    """
    return {**_pedir("GET", "/health"), "api_url": url_api()}


if __name__ == "__main__":
    mcp.run()  # stdio: la entrada y la salida estándar son el canal del protocolo
