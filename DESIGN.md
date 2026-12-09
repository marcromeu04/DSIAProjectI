# DESIGN — principios aplicados (E2 / Proyecto I)

| Principio | Fichero / símbolo | Por qué cumple |
| --- | --- | --- |
| SRP (responsabilidad única) | `ventas_app/loader.py`, `validator.py`, `metrics.py`, `cli.py` | Cada módulo tiene un solo motivo de cambio: formato de entrada, reglas de calidad, KPIs u orquestación. Cambiar una regla no toca el loader ni la CLI. |
| OCP (abierto/cerrado) | `validator._reasons` → lista `rules` | Añadir una regla es añadir una tupla `(máscara, motivo)` a la lista; el bucle que las aplica no se modifica. |
| DIP (inversión de dependencias) | `cli.run` depende de `load_sales` y `validate_sales` (contrato DataFrame) | El pipeline depende de "una función que devuelve un DataFrame con las columnas del contrato", no de "un CSV". Un `load_from_json` que devuelva el mismo contrato encaja sin tocar `metrics`. |

**Funciones puras e I/O en los bordes:** `validator` y `metrics` no leen disco ni imprimen; solo `loader` lee y solo `cli` escribe. Por eso se testean con un DataFrame de 4 filas en memoria.

**Errores explícitos:** `exceptions.py` define `DataLoadError` y `ValidationError`; la CLI los captura y devuelve código de salida 1.

**Clean code:** sin `print` de depuración (`logging`), sin números mágicos (`VALID_REGIONS` como constante con nombre), sin mutación de la entrada (`copy()`).

## Parte B — `energia_app`

| Principio | Fichero / símbolo | Por qué cumple |
| --- | --- | --- |
| SRP | `loader.py`, `validator.py`, `metrics.py`, `cli.py` | Mismo reparto que en la Parte A: formato de entrada, reglas de calidad, cálculos y orquestación. Cambiar el precio del kW solo toca `metrics.py`. |
| OCP | `validator._reasons` y `validator._price_reasons` → listas `rules` | Una regla nueva es una tupla más en la lista; el bucle que las aplica no cambia. Facturas y precios usan el mismo mecanismo. |
| DIP | `cli.run` depende de `load_invoices`, `load_prices`, `validate_invoices` y `validate_prices` (contrato DataFrame) | Si las facturas llegaran de una foto o de otra API en vez de un CSV, bastaría otro loader que devuelva las mismas columnas. |

**Independencia de la Parte A:** `energia_app` no importa nada de `ventas_app`; tiene sus propias excepciones
y su propio contrato de columnas. Comparten el patrón, no el código.

**Datos dinámicos:** `scripts/descargar_precios.py` descarga mes a mes (límite de la API) desde 2025 hasta
ayer y guarda junto al CSV un `.meta.json` con fuente, rango, filas y fecha de descarga. La lógica de partir
el rango (`tramos_mensuales`) es una función pura y se testea sin red.

**Fechas y zona horaria:** los precios llegan con `+01:00` o `+02:00` según la época del año. Se convierten a
UTC para validar (detectar duplicados reales) y a `Europe/Madrid` para medir por hora del día.

**Una regla corregida con datos reales:** la primera versión rechazaba precios ≤ 0 y marcó 34 horas
reales de septiembre de 2026 como inválidas (mediodías con excedente solar). Se cambió la regla a un rango
plausible (-500 a 1.000 EUR/MWh) y se añadió un test con un precio negativo real.

**Cálculo en código, no en un modelo:** las métricas de ahorro son funciones deterministas con constantes con
nombre (`MARGEN_POTENCIA`, `REACTIVA_LIMITE`, `EUR_KW_DIA`, `MAX_PRICE_EUR_MWH`). Cada cifra se puede
reproducir a mano, y los tests lo hacen.

**Los seis periodos y la cifra con la que se audita:** una factura 3.0TD o 6.1TD trae seis potencias
contratadas y seis maxímetros, uno por periodo (P1…P6). El lector de reglas los guarda tal como vienen,
en `ExtractedInvoice.potencias_contratadas_kw` y `maximetros_kw` (`«P1»…«P6» → kW`), y los devuelve en
el resultado de `POST /invoices/upload`. **La auditoría usa la potencia contratada mayor y el maxímetro
mayor**, que son los que viajan en `potencia_contratada_kw` y `potencia_maxima_kw`. El motivo es que la
potencia contratada tiene que cubrir el periodo más cargado: `metrics.with_savings` calcula la óptima
como el maxímetro más un 5 %, y dimensionarla con un periodo más flojo dejaría al periodo punta por
encima de lo contratado. Si la factura no trae el desglose, los dos mapas quedan vacíos. De un número
suelto entre texto no se deduce a qué periodo pertenece, así que no se le atribuye ninguno.

**Limitaciones conocidas**

- Las facturas son sintéticas y los precios por kW y kWh son inventados: los euros son de demostración.
- La auditoría trabaja con una sola potencia y un solo maxímetro (los mayores). Una factura real cobra
  cada periodo a su precio, así que el desglose P1…P6 se lee y se devuelve, pero no se factura periodo
  a periodo.
- Los precios PVPC de REE tienen licencia de uso informativo y no comercial; un uso comercial necesita
  autorización de REE o una fuente con licencia abierta.

## Proyecto II — modelo de precio

| Principio | Dónde | Cómo se cumple |
| --- | --- | --- |
| S | `config.py`, `features/*.py`, `modeling/*.py`, `train.py` | Cada módulo tiene un motivo de cambio: leer la configuración, calcular un grupo de features, crear estimadores, separar datos, buscar hiperparámetros, medir, guardar el artefacto u orquestar. |
| O | `features/registry.py`, `modeling/estimators.py` | Un bloque de features o un modelo nuevo es una clase registrada y una entrada en `params.yaml`. El random forest se añadió así, sin tocar código. |
| L | `features/base.py` (`FeatureBlock.transform`), `modeling/baselines.py` | Todos los bloques cumplen el mismo contrato, que la plantilla comprueba (índice, columnas, UTC). Los baselines son estimadores de sklearn y se evalúan con el mismo código que los modelos. |
| I | `FeatureBlock` | Un único método público. Un bloque no sabe entrenar ni guardar nada. |
| D | `train.train`, `FeatureBuilder` | El entrenamiento recibe la configuración y construye las piezas por nombre; no importa ninguna feature ni ningún modelo concreto. |

**Patrones:** Parameter Object y Value Object (configuración tipada e inmutable), Template Method
(`FeatureBlock.transform`), Registry + Factory (bloques y estimadores por nombre), Strategy (bloques,
estimadores, baselines y método de búsqueda intercambiables), Adapter (festivos sobre la librería
`holidays`, cliente de IA sobre `huggingface_hub`), Composite (`FeatureBuilder` es un bloque hecho de
bloques) y Facade (`python -m energia_app.train`).

**Decisiones de validación:** split temporal y validación cruzada con hueco, porque un KFold aleatorio
entrenaría con el futuro para predecir el pasado. El test solo se mira una vez, después de elegir.

**Riesgo de fuga de información:** ninguna feature puede usar datos posteriores a 24 h antes del instante.
Lo impide `LagFeatures` (rechaza retardos menores) y lo comprueba un test sobre cada bloque y sobre el
builder completo.

**Limitaciones:** el test incluye un festivo y una semana atípica; con tan pocos festivos en el histórico,
la feature `is_holiday` aporta poco. El modelo se reentrena a mano; automatizarlo es trabajo del Proyecto III.
