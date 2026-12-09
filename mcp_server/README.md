# Servidor MCP del agente de ahorro energético

Este servidor deja que un agente (Claude Code, Claude Desktop, un agente personal) audite
facturas de luz por su cuenta. El agente ve tres herramientas con su descripción, entiende
los parámetros y llama a la API del proyecto por HTTP. No importa `energia_app`, así que las
cuentas y las reglas son las mismas que usa la web, en un solo sitio.

## Las tres herramientas

| Herramienta | Llama a | Devuelve |
| --- | --- | --- |
| `auditar_factura(ruta_o_base64, nombre, sector=None)` | `POST /invoices/upload` | Una entrada por factura con `estado`, `campos`, `campos_dudosos`, `auditoria`, `explicacion` y `motivos` |
| `horas_mas_baratas_manana()` | `GET /forecast` | La previsión de las 24 horas de mañana y `mas_baratas`, las tres horas más baratas con su precio |
| `estado_del_servicio()` | `GET /health` | `status`, si el modelo está cargado, hasta qué día hay precios y la `api_url` consultada |

`auditar_factura` acepta un PDF, una foto (jpg, png, webp), un CSV, un Excel, un JSON o un
ZIP con varias facturas. Pásale una ruta del disco o el archivo en base64, y el nombre con
su extensión, porque la extensión decide cómo se lee.

## Instalación

```bash
pip install -r mcp_server/requirements.txt
```

Son dos dependencias directas, `mcp` y `httpx`. No necesita pandas ni scikit-learn porque
todo lo calcula la API.

## Configuración

Dos variables de entorno:

| Variable | Por defecto | Para qué |
| --- | --- | --- |
| `ENERGIA_API_URL` | `http://localhost:5500` | La API con la que hablar. En Render, `https://<servicio-api>.onrender.com` |
| `AGENT_API_KEY` | vacía | Si está puesta, viaja en la cabecera `X-API-Key`. La API la exige en `POST /invoices/upload` cuando ella también la tiene puesta |

## Añadirlo a Claude Code

Con un comando, desde la raíz del repositorio:

```bash
claude mcp add energia \
  -e ENERGIA_API_URL=https://energia-api.onrender.com \
  -e AGENT_API_KEY=la-clave-de-la-api \
  -- /ruta/al/repo/.venv/bin/python -m mcp_server.server
```

O a mano, en el `.mcp.json` del repositorio, para que lo tenga todo el equipo:

```json
{
  "mcpServers": {
    "energia": {
      "command": "/ruta/al/repo/.venv/bin/python",
      "args": ["-m", "mcp_server.server"],
      "env": {
        "PYTHONPATH": "/ruta/al/repo",
        "ENERGIA_API_URL": "https://energia-api.onrender.com",
        "AGENT_API_KEY": "la-clave-de-la-api"
      }
    }
  }
}
```

Comprueba que está con `claude mcp list`.

## Añadirlo a Claude Desktop

Abre el fichero de configuración y añade el mismo bloque `mcpServers`. Está en
`~/.config/Claude/claude_desktop_config.json` en Linux,
`~/Library/Application Support/Claude/claude_desktop_config.json` en macOS y
`%APPDATA%\Claude\claude_desktop_config.json` en Windows.

Claude Desktop no hereda tu `PATH` ni tu directorio de trabajo. Escribe la ruta completa del
Python del entorno virtual y deja `PYTHONPATH` con la raíz del repositorio, como en el bloque
de arriba. Reinicia Claude Desktop para que lea el fichero.

## Ejemplo

Pídele al agente que audite una factura:

> Audita esta factura: tests/fixtures/factura_prueba.pdf. El sector es frío industrial.

El agente llama a
`auditar_factura("tests/fixtures/factura_prueba.pdf", "factura_prueba.pdf", sector="frio")`
y recibe esto:

```json
{
  "resultados": [
    {
      "nombre": "factura_prueba.pdf",
      "estado": "ok",
      "repetida": false,
      "campos_dudosos": [],
      "auditoria": {
        "id_factura": "PRUEBA-2026-000731",
        "potencia_contratada_kw": 150.0,
        "potencia_optima_kw": 101.0,
        "ahorro_potencia_eur": 102.9,
        "penalizacion_reactiva_eur": 145.6
      },
      "explicacion": {
        "provider": "mock",
        "text": "Tienes contratados 150 kW y con 101 kW te basta: ahorrarías 102.90 EUR en este periodo. Además pagas 145.60 EUR por energía reactiva. Si puedes mover consumo, hazlo a 14:00, 15:00, 16:00."
      }
    }
  ]
}
```

Con `estado` distinto de `ok`, las cifras no son fiables y `motivos` dice por qué. Una tarifa
2.0TD, la de una casa, vuelve como `fuera_de_alcance`.

## Comprobarlo sin agente

Arranca la API en local y llama a las herramientas como funciones de Python:

```bash
AI_MODE=mock python -m uvicorn api.main:app --port 5501 &
ENERGIA_API_URL=http://localhost:5501 python -c "
from mcp_server.server import auditar_factura, estado_del_servicio, horas_mas_baratas_manana
print(estado_del_servicio())
print(horas_mas_baratas_manana()['mas_baratas'])
print(auditar_factura('tests/fixtures/factura_prueba.pdf', 'factura_prueba.pdf', sector='frio'))
"
```

Para verlo como lo ve un agente, instala el extra de línea de comandos del SDK con
`pip install "mcp[cli]"` y abre el inspector con `mcp dev mcp_server/server.py`.

## Límites y errores

- 15 MB por archivo, el mismo límite que la API. El servidor rechaza el archivo antes de subirlo.
- El archivo no se guarda en ningún sitio. La API lo procesa en memoria y lo tira.
- Los fallos previstos llegan al agente como texto en castellano, no como una traza. Una clave
  rechazada nombra `AGENT_API_KEY`. Una API apagada dice en qué URL se ha buscado. Un formato
  no admitido repite el motivo que da la API.
- El servidor no escribe en la salida estándar, que es el canal del protocolo MCP. Los avisos
  van por la salida de error, donde el agente los recoge como registro.

## Sobre la versión del SDK

`mcp_server/requirements.txt` fija `mcp==2.3.0`. En la versión 2 del SDK oficial, la clase
`FastMCP` pasó a llamarse `MCPServer` y `mcp.server.fastmcp` dejó de existir. El servidor usa
el nombre nuevo. Si subes o bajas de versión mayor, cambia ese import.
