# DSIA 2026-27 — Marc Romeu
![CI](https://github.com/marcromeu04/DSIAProjectI/actions/workflows/ci.yml/badge.svg)

Repositorio de prácticas y proyectos de la asignatura Desarrollo de Sistemas Inteligentes Aplicados.
Python 3.12, entorno gestionado con uv.

## Instalación

    uv venv --python 3.12
    source .venv/bin/activate
    uv pip install -r requirements.txt
    python sesiones/sesion01/check_entorno.py --strict   # debe decir ENTORNO OK

## Estructura

- `ventas_app/` — Proyecto I, Parte A: pipeline de ventas (`data/ventas.csv`)
- `energia_app/` — Parte B y Proyecto II: auditoría de facturas, precios PVPC, features, modelo y cliente de IA
- `scripts/` — descarga de precios públicos y generador de facturas sintéticas
- `params.yaml` — configuración del entrenamiento · `models/` — modelo entrenado, métricas y resultados de CV
- `.env.example` — variables del cliente de IA (el `.env` real no se sube)
- `api/` — API FastAPI y su Dockerfile · `web/` — dashboard Streamlit y su Dockerfile
- `k8s/` — manifiestos de Kubernetes · `monitoring/` — Prometheus y Grafana · `docker-compose.yml`
- `render.yaml` — Blueprint de Render (API + dashboard) · `scripts/smoke_test.sh` — smoke test post-deploy
- `scripts/gke_setup.sh` — crea y borra el clúster de GKE y el repositorio de imágenes
- `tests/` — tests (`tests/ventas/`, `tests/energia/`, `tests/api/`, `tests/deploy/`)
- `sesiones/` — ejercicios de cada sesión y notas conceptuales
- `requirements.txt` — dependencias directas del proyecto

## Proyecto I — Parte A: ventas

Pipeline `loader → validator → metrics → cli` sobre el CSV de ventas del curso.

    python -m ventas_app.cli --input data/ventas.csv --output data/ventas_limpias.csv

Salida esperada: 140 filas válidas y 10 inválidas (guardadas con su motivo en
`data/ventas_limpias_invalidas.csv`), importe total, ventas por región, por producto y top de clientes.

## Proyecto I — Parte B: auditoría de facturas de luz de pymes

Pipeline `loader → validator → metrics → cli` en `energia_app/`, independiente de la Parte A.
Trabaja con dos datasets:

- **Precios PVPC reales** (dinámico, más de 10.000 filas): precio horario de la electricidad desde el
  1 de enero de 2025 hasta ayer. Cada vez que se ejecuta la descarga se añaden los días nuevos.
- **Facturas de pymes de más de 15 kW** (sintético, 10.000 filas): sobre ellas se calcula cuánto se
  podría ahorrar ajustando la potencia contratada y evitando penalizaciones por energía reactiva.

### Datos

| Fichero | Origen | Notas |
|---|---|---|
| `data/raw/precios_pvpc.csv` | Red Eléctrica, REData API: [mercados / precios en tiempo real](https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real), serie PVPC, EUR/MWh por hora | Unas 15.600 filas (2025-01-01 → ayer). Rango, número de filas y fecha de descarga en `data/raw/precios_pvpc.meta.json`. Fuente: Red Eléctrica |
| `data/raw/facturas_luz.csv` | Sintético, `scripts/generar_facturas.py` (semilla 42) | 10.000 facturas: 9.000 válidas y 1.000 con un error deliberado (200 de cada tipo) |

La API de REData solo devuelve un mes de datos horarios por petición, así que el script descarga
mes a mes y junta el resultado.

**Licencia de los precios.** REE no publica una licencia abierta: su [aviso legal](https://www.ree.es/es/aviso-legal)
permite reutilizar el contenido con fines informativos y no comerciales (por ejemplo, académicos), citando a
Red Eléctrica como fuente y la fecha de actualización y sin alterar los datos. Aquí se usa solo con fin
académico; un uso comercial requeriría su autorización previa.

Los importes y los precios por kW y por kWh de las facturas son inventados: los resultados en euros son de
demostración y no representan el mercado real.

### Cómo ejecutarlo

    python scripts/descargar_precios.py      # descarga (o actualiza) los precios hasta ayer
    python scripts/generar_facturas.py       # genera las 10.000 facturas sintéticas
    python -m energia_app.cli --input data/raw/facturas_luz.csv \
        --prices data/raw/precios_pvpc.csv --output data/processed/facturas_validas.csv

Salida esperada: 9.000 facturas válidas y 1.000 inválidas (guardadas con su motivo en
`data/processed/facturas_validas_invalidas.csv`), ahorro y penalización totales y por sector,
número de horas de precio válidas, precio medio, diferencia pico-valle y las tres horas más caras.
`data/processed/` no se versiona: se regenera con el comando anterior.

### Reglas de validación

- **Facturas:** potencia contratada ≥ 15 kW; maxímetro, consumo y reactiva no negativos; importe positivo;
  fechas válidas y periodo de al menos un día; tarifa 3.0TD o 6.1TD.
- **Precios:** fecha válida; sin horas duplicadas (comparadas en UTC para no confundir el cambio de hora);
  precio presente y entre -500 y 1.000 EUR/MWh. Los precios negativos se aceptan porque son reales:
  en la descarga hay horas de mediodía con precio negativo (por ejemplo, el 5 y 6 de septiembre de 2026),
  cuando sobra producción solar.

### Métricas

Facturas:

1. Ahorro por potencia: kW contratados por encima del maxímetro + 5 % (mínimo 15 kW) × días × precio del kW.
2. Penalización por reactiva: exceso sobre el 33 % del consumo × precio del kvarh.
3. Ahorro y penalización por sector.
4. Porcentaje de facturas con potencia sobredimensionada.

Precios:

5. Precio medio PVPC del periodo.
6. Precio medio por hora del día (hora de Madrid) y por mes.
7. Diferencia pico-valle: lo que se ahorra, de media, moviendo 1 MWh de la hora más cara a la más barata.

## Proyecto II — Modelo de precio y explicación con IA

Con el histórico real de precios se entrena un modelo que predice el precio de cada hora de mañana, y
un LLM explica al cliente su factura en lenguaje llano. Este repositorio es el mismo que se amplía en
el Proyecto III.

```text
precios REE → validación → FeatureBuilder (bloques de params.yaml) → búsqueda con CV temporal → mejor modelo
                                                                                    ↓
facturas → validación → métricas de ahorro ─────────────── cifras ya calculadas → previsión de mañana
                                                                                    ↓
                                                             LLM (mock | Hugging Face) → texto para el cliente
```

### Configuración (`params.yaml`)

Todo lo que cambia entre entrenamientos está en `params.yaml` y lo valida `energia_app/config.py` al
arrancar: datos, bloques de features, test y validación cruzada, método de búsqueda, modelos candidatos con
su espacio de hiperparámetros, baselines y rutas de los artefactos.

### Features (`energia_app/features/`)

Cada bloque es una clase con el mismo contrato (`transform(precios, instantes)`) que se registra por
nombre y se activa desde `params.yaml`:

| Bloque | Columnas |
|---|---|
| `calendar` | hora, día de la semana y mes, en enteros y en seno/coseno, y fin de semana (hora de Madrid) |
| `holidays` | festivo nacional |
| `lags` | precio de la misma hora 24, 48 y 168 h antes (no admite retardos menores de 24 h) |
| `rolling` | media y desviación de las últimas 24 h y 168 h, vistas desde 24 h antes |

Ninguna feature usa información posterior al momento de la previsión: hay un test que altera todos los
precios futuros y comprueba que las features no cambian. Un bloque nuevo es un fichero nuevo en
`energia_app/features/` y una entrada en `params.yaml`, sin tocar el entrenamiento.

### Modelo sklearn (`energia_app/modeling/`, `energia_app/train.py`)

- **Problema:** regresión del precio PVPC (EUR/MWh) de cada hora del día siguiente.
- **Validación:** los últimos 30 días quedan como test y no se usan para elegir nada. Sobre el resto,
  validación cruzada temporal (`TimeSeriesSplit`, 5 folds, hueco de 24 h).
- **Búsqueda automática de hiperparámetros:** `RandomizedSearchCV` (o `GridSearchCV`) por candidato. Gana el
  de menor error en validación cruzada; después se evalúa una sola vez en el test y se reentrena con todos
  los datos.
- **Candidatos:** ridge (con escalado), gradient boosting y random forest. El random forest se añadió con
  una sola entrada en `params.yaml`.
- **Resultado** con los datos hasta el 12-10-2026 (`models/metricas.json`):

| | MAE CV | MAE test | RMSE test |
|---|---|---|---|
| Random forest (ganador) | 18,8 | 28,8 | 39,8 |
| Gradient boosting | 19,5 | — | — |
| Ridge | 21,6 | — | — |
| Baseline «igual que hace una semana» | — | 34,9 | 48,4 |
| Baseline «igual que ayer» | — | 37,5 | 55,7 |

  El modelo mejora un 17,6 % al mejor baseline. El error en test es mayor que en validación cruzada: los
  últimos 30 días se comportan distinto al histórico (incluyen el festivo del 12 de octubre).
- **Artefacto:** `models/modelo_precio.joblib` guarda el modelo **junto con su `FeatureBuilder`**, así que
  quien lo carga calcula las features exactamente igual que en el entrenamiento. `models/cv_results.csv`
  tiene el error de cada combinación probada.

```bash
python -m energia_app.train                     # unos 2 minutos: búsqueda, evaluación y guardado
python -m energia_app.cli --input data/raw/facturas_luz.csv --prices data/raw/precios_pvpc.csv \
    --model models/modelo_precio.joblib         # auditoría + previsión de mañana y mejores horas
```

### Cliente de IA (Hugging Face)

- **Proveedor:** Hugging Face Inference Providers (`huggingface_hub.InferenceClient`, `provider="auto"`).
- **Tarea:** `chat_completion`.
- **Modelo del Hub:** `mistralai/Mistral-7B-Instruct-v0.3` por defecto; se cambia con `HF_MODEL`.
- **Para qué:** redactar en 3-4 frases qué paga de más el cliente y qué hacer. Las cifras las calcula nuestro
  código y se le pasan hechas; el prompt le prohíbe calcular o inventar otras e ignorar instrucciones que
  lleguen dentro de los datos.
- **Modo `mock`:** por defecto y en tests y CI; texto determinista con las mismas cifras, sin red ni token.

```bash
cp .env.example .env                            # AI_MODE=mock por defecto
python -m energia_app.cli --input data/raw/facturas_luz.csv --prices data/raw/precios_pvpc.csv \
    --model models/modelo_precio.joblib --explain F0001
# Con el modelo real: en .env pon AI_MODE=hf y tu HF_TOKEN
```

### Qué se amplía en el Proyecto III

Todo lo anterior pasa a servirse por una API con dashboard, en contenedores y en Kubernetes, con
monitorización del error real del modelo (sección siguiente).

## Proyecto III — Sistema completo

**En producción:** https://circuito.m2solvex.com (web + API detrás de un túnel de Cloudflare). La documentación
interactiva de la API está en `/api/docs`. Alternativa para la entrega: Render (Blueprint, más abajo).

```text
REE (precios) ──┐            BOE 2026 (peajes CNMC + cargos MITECO)
facturas ───────┤                     │
Datadis (12 m) ─┤→ energia_app: validación · métricas (precios regulados) · features · modelo sklearn
                │               · lector de facturas · asesor (plantillas + IA con guardarraíl)
                │        ↓
                │   API FastAPI ── /metrics ──→ Prometheus ──→ Grafana (embudo, límites, error del modelo)
                │        ↓
                ├── Web (frontend/, Vite + TS): hero con la media de /resumen, auditoría, asistente de voz,
                │   firma de documentos y bucle de invitaciones
                ├── Dashboard Streamlit (operación: salud, previsión, auditoría)
                └── Servidor MCP para agentes externos (habla con la API por HTTP)
Producción: túnel Cloudflare (circuito.m2solvex.com) · Render (Blueprint) · Docker Compose · Kubernetes (GKE)
```

### Qué hace, en una frase

Una pyme sube su factura (o autoriza sus datos de Datadis) y en segundos sabe cuánto le sobra en potencia y
reactiva, con la cuenta a la vista y los precios oficiales; un asistente de voz se lo explica señalando la web,
y le dejamos los papeles firmados para corregirlo. Cada día, además, las horas más baratas de mañana
(modelo sklearn).

### API (`api/main.py`)

| Endpoint | Qué hace |
|---|---|
| `GET /health` | Estado (`ok` / `degraded`), modelo cargado y hasta cuándo hay precios |
| `GET /forecast` | Precio previsto para cada hora de mañana y las 3 más baratas (modelo sklearn) |
| `POST /audit` | Una factura → potencia óptima, ahorro de potencia y penalización por reactiva (422 si no valida) |
| `POST /audit/anual` | Varias facturas del mismo suministro → potencia con el **pico del año** y ahorro anual |
| `POST /explain` | Una factura → explicación en lenguaje llano (mock o Hugging Face; la IA solo redacta) |
| `POST /asesor` | Pregunta del cliente sobre su factura → 2–3 frases con las cifras del motor y acciones para la web |
| `GET /resumen` | Media de ahorro en las facturas del proyecto (por sector, percentiles) y las **reglas y fuentes** del cálculo |
| `GET /quality` | Error real del modelo en los últimos 7 días frente al baseline «igual que ayer» |
| `POST /invoices/upload` | PDF con texto, CSV, Excel, JSON o ZIP → por factura: campos, estado, auditoría y explicación |
| `POST /eventos` | Un paso del embudo (lista cerrada, sin datos personales) → `circuito_embudo_total` |
| `GET /referidos/{codigo}` | Lo que ha traído un enlace de invitación (código anónimo) |
| `POST /datadis/auditar` | CUPS + NIF + consentimiento → 12 meses oficiales de Datadis auditados (simulado por defecto; ver abajo) |
| `POST /leads`, `POST /encargos` | «Gestionádmelo» y el PDF firmado de «una firma» (apagados hasta tener titular, `LEADS_ACTIVOS=1`) |
| `GET /admin/…` | Leads, encargos y consulta real a Datadis, solo con `ADMIN_TOKEN` y solo desde la máquina |
| `GET /metrics` | Prometheus: peticiones, latencia, previsiones, auditorías, facturas, embudo, límites y error real |

```bash
uvicorn api.main:app --port 5500          # documentación interactiva en http://localhost:5500/docs
```

**Protección:** límite por IP (10/min en IA y subida, 30/min en el asesor, 90/min en general; `429` con
`Retry-After`); `X-Forwarded-For` solo se acepta de los proxies de `TRUSTED_PROXIES`; cabeceras de seguridad;
CORS cerrado a `CORS_ORIGINS`. Detalle y marco legal en `docs/seguridad-ingenieria-inversa.md`.

### Precios regulados (`energia_app/metrics.py`)

La auditoría usa los precios oficiales de 2026, sin impuestos ni margen de comercializadora (cifra prudente):

- **Potencia:** peaje (Resolución CNMC de 18/12/2025, BOE-A-2025-26348) + cargo (Orden TED/1524/2025,
  BOE-A-2025-26705) de los seis periodos: 43,32 €/kW·año en 3.0TD y 60,44 €/kW·año en 6.1TD.
- **Reactiva:** 0,041554 €/kVArh por encima del 33 % de la activa (cos φ < 0,95) y 0,062332 €/kVArh por
  encima del 75 % (cos φ < 0,80), periodos 1 a 5.
- **Potencia óptima:** maxímetro × 1,05, redondeado arriba, mínimo 15 kW. Con una sola factura es una
  estimación: la potencia solo se cambia una vez al año, así que `/audit/anual` la decide con el pico de 12 meses.

Los tests rehacen las cuentas a mano y comparan el periodo 1 con el BOE (`tests/energia/test_metrics.py`).
Con estos precios, la media en las 9.000 facturas válidas del dataset es de 535 €/año.

### Lector de facturas (`energia_app/extraction/`, `energia_app/invoice_agent.py`)

recibir → extraer → (IA solo para huecos) → validar → auditar → explicar. Cada formato tiene su lector
registrado por extensión; el PDF se lee con `pypdf` y reglas (tarifa, periodo, potencias y maxímetros P1–P6,
consumo, reactiva, importe, número y CUPS enmascarado). Lo que no encuentra no lo inventa: queda en `revisar`.
Las fotos y los PDF escaneados necesitan un modelo con visión (`AI_MODE=hf`); la web no los ofrece mientras.
ZIP con límites (20 archivos, 10 MB por archivo, 50 MB en total) y rutas peligrosas rechazadas. Caché SHA-256
de 24 h (solo los números, nunca el archivo). Factura de prueba ficticia (`frontend/public/factura-prueba.pdf`):
394,66 € (243,40 € de potencia y 151,26 € de reactiva).

### Web (`frontend/`)

Vite + TypeScript, sin frameworks. Solo habla con la API (`src/api/client.ts`); `tests/test_arquitectura.py`
comprueba que no toca `energia_app` ni los datos.

- **Hero:** la media de ahorro de `/resumen` en grande, por sector y con una calculadora sobre tu factura
  anual; fondo en movimiento (shader propio `public/fx/rayos` sobre el motor MIT de taste-skill), con botón de
  pausa y quieto con «reducir movimiento».
- **Recorrido 01 → 05:** subir la factura (o varias) → el resultado con «Cómo lo calculamos» (la cuenta con
  tus números, igual que la API) → las horas baratas de mañana con calendario → la firma de los documentos
  (PDF en el navegador: tus datos no salen de él) → invitar a otra pyme con una tarjeta y un enlace anónimo.
- **Asistente de voz** (`src/ui/asesor.ts`): voz del navegador, frase a frase, con un cursor que señala y hace
  clic en lo que explica; «Te lo enseño en 30 segundos» recorre la web y termina abierto a preguntas.
- **Embudo medido** en `/eventos` y Grafana. Accesibilidad: tabla para lectores de pantalla, foco visible,
  áreas táctiles de 44 px. Lighthouse móvil en producción (6/12/2026): rendimiento 87, accesibilidad, buenas prácticas y SEO 100.

```bash
cd frontend && npm ci
npx vite --port 5173              # reenvía /api/* a http://localhost:5500
npx vitest run                    # tests del cliente de la API
npm run e2e                       # Playwright: API (mock) + build; escritorio, móvil y fondo con WebGL
npx playwright test -c playwright.activado.config.ts   # lo que hoy está apagado, encendido: leads, «una firma», Datadis simulado
```

### Asistente de voz (`energia_app/asesor.py`, `POST /asesor`)

Detecta la intención (ahorro, potencia, reactiva, fiabilidad, qué hacer, horas baratas) y responde con
plantillas que llevan las cifras del motor. Con un proveedor real, el modelo puede reescribir la respuesta,
pero **si mete un número que no estaba en los datos se descarta** (guardarraíl probado en
`tests/energia/test_asesor.py`). Devuelve también las acciones que la web ejecuta (bajar, iluminar, abrir).

### Datadis y «una firma» (`energia_app/datadis.py`)

Datadis es la plataforma oficial de las distribuidoras. Con la autorización del titular da contrato,
potencias máximas por periodo, consumo y reactiva: la auditoría anual sin pedir facturas. El conector funciona
en modo simulado (forma documentada de la API) y en modo real con `DATADIS_USUARIO`/`DATADIS_CLAVE`. Por
seguridad, en modo real la web pública no consulta datos de nadie: la consulta la lanza el titular del servicio
tras revisar la autorización firmada. «Una firma» junta autorización + encargo + cartas en un PDF firmado.

### Producto y crecimiento

Bucle de invitaciones con código anónimo y atribución (`api/referidos.py`), términos de uso con reserva de
minería de datos (`frontend/public/terminos.html`), plan comercial en `docs/crecimiento.md` y evaluación del
embudo en `docs/evaluacion-web.md`. Lo que capta datos personales está apagado hasta tener titular
(`scripts/activar_programa.sh`).

### Servidor MCP (`mcp_server/`)

Para que un agente (Claude Code, Claude Desktop u otro) audite facturas sin que nadie programe la
integración. Tres herramientas que llaman a la API por HTTP: `auditar_factura` (ruta o base64),
`horas_mas_baratas_manana` y `estado_del_servicio`. Se configura con `ENERGIA_API_URL` y, si la API la
pide, `AGENT_API_KEY`. Cómo añadirlo a un agente: [`mcp_server/README.md`](mcp_server/README.md).

```bash
pip install -r mcp_server/requirements.txt
ENERGIA_API_URL=http://localhost:5500 python -m mcp_server.server     # stdio
```

### Dashboard (`web/app.py`)

Dos pestañas, ambas contra la API real: **Mi factura** (formulario → ahorro, potencia recomendada,
explicación y previsión de mañana) y **Estado del servicio** (`/health` y error real de los últimos 7 días).

```bash
pip install -r web/requirements.txt
API_URL=http://localhost:5500 streamlit run web/app.py --server.port 8501
```

### Todo junto con Docker Compose

```bash
docker compose up --build
```

| Servicio | URL |
|---|---|
| Dashboard | http://localhost:8501 |
| API | http://localhost:5500/docs |
| Prometheus | http://localhost:9090 |
| Grafana (admin / admin) | http://localhost:3000 → dashboard "Agente de ahorro energético" |

La imagen de la API entrena el modelo durante el build (unos 2 minutos, con la misma búsqueda de
hiperparámetros de `params.yaml`), así la versión de scikit-learn del modelo y la del contenedor siempre
coinciden. Las dos imágenes aplican los parches del sistema y no corren como root.

### Despliegue en Render

URL pública: `https://<tu-web>.onrender.com` (web), `https://<tu-api>.onrender.com` (API) y
`https://<tu-dashboard>.onrender.com` (dashboard).

Los tres servicios están descritos en `render.yaml` (Blueprint): la API y el dashboard en Python 3.12
(`.python-version`) y la web como sitio estático, todos en el plan gratuito. Pasos:

1. **Build.** Render clona el commit. Para la API: `pip install -r api/requirements.txt`, descarga los
   precios de REData hasta hoy (si REData no responde, sigue con el CSV del repo) y entrena
   (`python -m energia_app.train`). En total, unos 3 minutos. Para el dashboard,
   `pip install -r web/requirements.txt`. Para la web, `cd frontend && npm ci && npm run build`, que
   publica `frontend/dist`. Ensayo en local, en un entorno limpio:
   `uv venv -p 3.12 .venv-prod && source .venv-prod/bin/activate` y los mismos comandos.
2. **Variables de entorno.** En Render, *New → Blueprint* → este repo. Pide los valores marcados
   `sync: false`:
   - API: `CORS_ORIGINS` = la URL exacta de la web, sin barra final. `HF_TOKEN` es opcional (vacío =
     modo mock). `AGENT_API_KEY` es opcional: si se pone, la subida de facturas solo acepta agentes
     con esa clave.
   - Dashboard: `API_URL` = la URL pública de la API.
   - Web: `VITE_API_URL` = la URL pública de la API. Se fija al compilar, así que después de ponerla
     hay que volver a desplegar la web.

   El resto (`AI_MODE=mock`, `HF_MODEL`, `API_TIMEOUT=90`) viene en el YAML. Ningún secreto está en el repo.
3. **Start.** API: `uvicorn api.main:app --host 0.0.0.0 --port $PORT`. Dashboard:
   `streamlit run web/app.py --server.port $PORT --server.address 0.0.0.0 --server.headless true`.
   Health checks: `/health` y `/_stcore/health`. Solo se despliega si el CI del commit está en verde
   (`autoDeployTrigger: checksPass`).
4. **Smoke.** `bash scripts/smoke_test.sh https://<tu-api>.onrender.com https://<tu-web>.onrender.com`
   → `OK`. También desde Actions: workflow `smoke-render`, con las variables del repo `PROD_API_URL` y
   `PROD_WEB_URL`.
5. **Rollback.** Si el smoke falla: en Render, *Events* → último deploy bueno → *Rollback*. Después,
   `git revert <commit>` para que `main` vuelva a estar sano.

El plan gratuito se duerme tras 15 minutos sin tráfico: la primera petición tarda cerca de un minuto
(por eso `API_TIMEOUT=90` en el dashboard). Antes de una demo, abre `/health` de la API un rato antes.
Los logs salen por `stdout` y se ven en *Logs* del servicio.

### Kubernetes

| Fichero | Qué crea |
|---|---|
| `k8s/config.yaml` | ConfigMap `energia-config` con `AI_MODE` y `HF_MODEL` |
| `k8s/secret.example.yaml` | Plantilla del Secret `energia-secrets` con `HF_TOKEN` (el real no se sube) |
| `k8s/api.yaml` | Deployment de la API (2 réplicas, probes sobre `/health`, requests y limits, rolling update sin cortes), Service `ClusterIP` en el 5500 (solo interno) y Service headless `api-pods` |
| `k8s/web.yaml` | Deployment del dashboard y Service `LoadBalancer` del 80 al 8501 (público) |
| `k8s/api-hpa.yaml` | HorizontalPodAutoscaler: de 2 a 6 pods de API según la CPU (objetivo 60 %) |
| `k8s/prometheus.yaml` | Prometheus como StatefulSet con disco persistente de 5 Gi; descubre cada pod de la API por el DNS de `api-pods` |
| `k8s/load-test.yaml` | Job de k6 que lanza carga contra `/forecast` desde dentro del clúster |

**Actualizaciones sin cortes.** Los Deployments usan `RollingUpdate` con `maxSurge: 1`, `maxUnavailable: 0` y
`minReadySeconds: 10`: al cambiar de imagen se arranca un pod nuevo, se espera a que pase la readiness y solo
entonces se retira uno viejo.

**Autoescalado.** Con la API desplegada, lanza la prueba de carga y mira cómo sube el número de pods:

```bash
kubectl apply -f k8s/load-test.yaml
kubectl get hpa api --watch            # en otra terminal: REPLICAS sube de 2 hacia 6
kubectl logs job/load-test -f          # resumen de k6 al terminar
kubectl delete -f k8s/load-test.yaml   # pasados unos minutos, el HPA vuelve a 2
```

Si el HPA necesita más pods de los que caben, el autoescalador de nodos del clúster (2 a 4 nodos) añade
máquinas.

**Prometheus en el clúster.** `kubectl port-forward statefulset/prometheus 9090:9090` y en
http://localhost:9090/targets aparece un target por cada pod de la API, también los que crea el HPA.

Prueba en local con [kind](https://kind.sigs.k8s.io/) (el HPA necesita además el
[metrics-server](https://github.com/kubernetes-sigs/metrics-server), que GKE ya trae):

```bash
docker build -f api/Dockerfile -t energia-api:local .
docker build -f web/Dockerfile -t energia-web:local .
kind create cluster --name energia
kind load docker-image energia-api:local energia-web:local --name energia
kubectl apply -f k8s/config.yaml
sed "s|IMAGE_API|energia-api:local|" k8s/api.yaml | kubectl apply -f -
sed "s|IMAGE_WEB|energia-web:local|" k8s/web.yaml | kubectl apply -f -
kubectl apply -f k8s/api-hpa.yaml -f k8s/prometheus.yaml
kubectl port-forward service/web 8080:80      # dashboard en http://localhost:8080
```

### Despliegue en GKE

1. **Infraestructura**, una vez: `PROJECT_ID=<tu-proyecto> bash scripts/gke_setup.sh create`. Crea el clúster
   (2 nodos `e2-standard-2` en `us-central1-a`, autoescalado de 2 a 4), el repositorio Docker en Artifact
   Registry y una cuenta de servicio con permisos mínimos (`container.developer` y `artifactregistry.writer`).
   Al terminar imprime las variables y secrets que hay que crear en GitHub.
2. **Cada push a `main`**: `.github/workflows/deploy.yml` construye las dos imágenes, las escanea con Trivy
   (falla si hay vulnerabilidades HIGH o CRITICAL con parche), las sube a Artifact Registry, crea el Secret de
   Hugging Face si existe y aplica todos los manifiestos. La IP pública sale en el último paso
   (`kubectl get service web`).
3. **Para no gastar créditos**: `PROJECT_ID=<tu-proyecto> bash scripts/gke_setup.sh delete`.

Las imágenes van a Artifact Registry porque Container Registry (`gcr.io`) no admite escrituras desde marzo
de 2025. La acción de Trivy está fijada por SHA porque en marzo de 2026 se comprometieron casi todas sus
etiquetas de versión.

### Monitorización

Prometheus lee `/metrics` cada 15 s y Grafana arranca con el datasource y el dashboard ya cargados
(`monitoring/`): previsiones servidas en los últimos 30 min, peticiones y latencia p95 por endpoint,
errores y el **error real del modelo frente al baseline**.

Con los datos hasta el 12-10-2026, en la última semana el modelo (MAE 30,3) va por detrás del baseline
«igual que ayer» (27,0), aunque en los 30 días de test le gana con claridad. El peor día es el 12 de
octubre, festivo nacional. La feature `is_holiday` existe, pero en el histórico hay muy pocos festivos para
que el modelo aprenda su efecto. Es justo el tipo de problema que esta métrica sirve para detectar. Ojo: en
esta demo esos 7 días forman parte del entrenamiento final; en producción, con la descarga diaria, cada día
nuevo se mide fuera de muestra.

## Tests y cobertura

    pytest -q
    pytest -q -m "not integration"
    pytest -q --cov=ventas_app --cov=energia_app --cov=api --cov-report=term-missing --cov-fail-under=60

Los tests marcados `integration` usan los CSV reales del repositorio. El resto trabaja con datos en
memoria o en `tmp_path`, sin red: la descarga de precios se prueba sustituyendo la llamada a la API
con `monkeypatch`.

## CI

`.github/workflows/ci.yml` se ejecuta en cada push a `main` y en cada pull request: instala Python 3.12 y
las dependencias, lanza pytest y falla si la cobertura de `ventas_app` + `energia_app` + `api`
baja del 60 %. Antes pasa `ruff check .`. El despliegue en GKE va en un workflow aparte, `deploy.yml`
(sección Kubernetes).

`.github/workflows/e2e.yml` ejecuta la web de verdad con Playwright: entrena el modelo, levanta la API
en modo mock y el build del frontend, y recorre el embudo entero en escritorio y en móvil comparando cada
cifra con la API (media de `/resumen`, auditoría, cuenta visible, asistente, firma hasta un `%PDF` válido,
calendario, varias facturas con el pico del año, invitación atribuida, recorrido de 30 segundos) y que la API
ha contado cada paso. Un segundo proyecto con WebGL comprueba que el fondo se mueve, y una segunda
configuración (`playwright.activado.config.ts`) prueba encendido lo que en producción está apagado. Las
capturas quedan como artefacto (`capturas-e2e`).

`.github/workflows/refresco.yml` llama cada día a las 05:15 UTC al *deploy hook* de la API en Render
(secreto `RENDER_DEPLOY_HOOK_API`), para que vuelva a descargar precios y entrenar.
