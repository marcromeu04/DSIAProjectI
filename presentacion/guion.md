# Guion · presentación oral del 30 de diciembre (7 minutos con demo)

El enunciado pide 5–7 minutos más preguntas, con demo de la web. Las cifras son las del PDF: si alguna cambia,
se cambia aquí también. Ten abierta https://circuito.m2solvex.com en otra pestaña antes de empezar (y el
fondo en marcha: botón ▶ arriba a la derecha si el sistema pide reducir movimiento).

| # | Diapositiva | Tiempo | Acumulado |
|---|---|---|---|
| 1 | Portada | 0:20 | 0:20 |
| 2 | El problema | 0:35 | 0:55 |
| 3 | La solución | 0:30 | 1:25 |
| — | **Demo en vivo** («Te lo enseño en 30 segundos» + una pregunta al asistente) | 1:15 | 2:40 |
| 4 | Arquitectura | 0:40 | 3:20 |
| 5 | Los datos | 0:25 | 3:45 |
| 6–7 | Modelo y calidad (juntas) | 0:50 | 4:35 |
| 8 | Auditoría | 0:30 | 5:05 |
| 9 | Asistente y MCP | 0:30 | 5:35 |
| 10 | MLOps | 0:35 | 6:10 |
| 11 | Uso de IA | 0:30 | 6:40 |
| 12 | En producción y lo siguiente | 0:20 | 7:00 |

---

**1 · Portada.** «De media, a una pyme le sobran 535 euros al año en la factura de la luz. Circuito se lo
dice en segundos, se lo explica y le deja los papeles hechos.»

**2 · El problema.** «La luz cuesta 3,5 veces más en la hora cara que en la barata (mediana real de 643 días
de REData). Y en las facturas del proyecto, el 79 % tiene más potencia contratada de la que usa y el 27 % paga
penalización por reactiva.» Aclara que las facturas son sintéticas.

**3 · La solución.** Los tres pasos: auditar con precios del BOE, explicarlo con voz, firmar. «Y cada día, el
precio de mañana con un random forest.»

**Demo.** Cambia a la pestaña. Pulsa «Te lo enseño en 30 segundos» y deja que hable (señala la cifra, carga el
ejemplo, abre la cuenta, baja a la firma). Al terminar pregunta en voz alta o escribe: «¿Es fiable?». Remata:
«Todas estas cifras las da la API; la IA no calcula nada.» Si la red falla, enseña las diapositivas 8 y 9.

**4 · Arquitectura.** De izquierda a derecha: REData y facturas (o Datadis) → validación → features → modelo;
la auditoría usa los precios del BOE. «La web, el asistente y los agentes MCP hablan con la misma API; las
reglas viven en un solo sitio, y un test de arquitectura lo vigila.»

**5 · Los datos.** Precios reales para predecir; precios oficiales para auditar (peaje CNMC + cargo MITECO de
los seis periodos). Para clientes reales, Datadis: 12 meses oficiales con su consentimiento.

**6–7 · Modelo y calidad.** Tres candidatos con validación cruzada temporal; gana el random forest (MAE 18,8 en
CV). En el test de 30 días: 40,24 frente a 49,68 de «igual que ayer», un 19 % menos de error. «Y lo contamos con
honestidad: la semana del festivo del 12 de octubre la regla gana (27,0 frente a 30,3). Por eso medimos el error
real cada día en Grafana.»

**8 · Auditoría.** «La factura de prueba paga 394,66 euros de más en un mes: 49 kW que sobran a 0,1656 euros por
kW y día, y 3.640 kVArh de reactiva a 0,041554.» Remarca: con una factura es una estimación; con 12 meses la
potencia se decide con el pico del año, porque solo se puede cambiar una vez al año.

**9 · Asistente y MCP.** «Responde con plantillas que llevan las cifras del motor. Si un modelo de lenguaje
reescribe y mete un número que no estaba, se descarta: está probado con tests.»

**10 · MLOps.** Docker, Prometheus y Grafana (incluido el embudo y los límites por IP), CI con ruff, 389 tests de
Python y 11 e2e de Playwright que recorren el embudo entero; producción en circuito.m2solvex.com.

**11 · Uso de IA.** En el producto, solo en el borde (redactar, nunca calcular). En el desarrollo, Claude Code:
«y no acepté tal cual» — los precios inventados pasaron a ser los del BOE, y un fallo de seguridad en el límite
por IP lo detectó una revisión y se corrigió.

**12 · Cierre.** «Está en producción y medido. Lo siguiente: el acuerdo con Datadis y los primeros clientes.»
Gracias y preguntas.

---

## Preguntas probables

- **¿Por qué random forest y no algo más complejo?** Ganó en validación cruzada temporal; gradient boosting quedó
  cerca (19,5) y Ridge peor (21,6). Más complejidad no compensaba con este volumen de datos.
- **¿Las cifras de ahorro son reales?** Las reglas y los precios son oficiales (BOE 2026); las facturas del dataset
  son sintéticas. Con una factura real, la cifra es la de esa factura; con Datadis, la de sus 12 meses.
- **¿Qué hace la IA exactamente?** Redacta la explicación y, en el asistente, puede reescribir la respuesta; nunca
  calcula. Si mete una cifra que no viene del motor, se descarta. En modo mock no hay red ni token.
- **¿Y si alguien abusa de la API?** Límite por IP con 429, `X-Forwarded-For` solo desde proxies de confianza,
  métrica y panel en Grafana; los datos personales de la firma no salen del navegador.
- **¿Cómo sabéis que la web usa la API de verdad?** El e2e compara cada cifra de la pantalla con la respuesta de la
  API para los mismos datos, y comprueba que la API ha contado cada paso del embudo.
- **¿Qué pasa con el festivo?** Hay pocos festivos en el histórico; la feature existe pero aprende poco. Es justo lo
  que la métrica de error real detecta.
