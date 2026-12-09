# Evaluación interna de la web

Fecha: 4 de diciembre de 2026. Esta es la web rediseñada para la conversión: un hero a pantalla completa con fondo en movimiento, una sola acción principal y la herramienta debajo.

## 1. Qué cuenta como conversión

| Paso | Evento (`POST /eventos`) | Qué significa |
|---|---|---|
| Llega | `visita` | Ha cargado la página (una vez por visita) |
| Se interesa | `herramienta_vista` | Ha bajado hasta la tarjeta de la factura |
| **Activa** | `hero_ejemplo`, `ejemplo` | Ha visto un resultado con un ejemplo |
| **Convierte** | `hero_subir`, `subida`, `factura_leida` | Ha subido su factura y la API la ha leído y auditado |
| Se compromete | `accion_marcada`, `explicar`, `ajustes`, `hora_explorada` | Ha interactuado con el resultado o con la previsión |
| Vuelve o difunde | `calendario`, `compartir` | Se ha llevado las horas baratas al calendario o ha compartido el resultado |

- **Dónde se cuenta:** cada evento suma 1 en `circuito_embudo_total{evento}` (Prometheus, `/metrics`).
- **Privacidad:** no se guarda ni IP, ni usuario, ni contenido.
- **Seguridad:** la lista de eventos es cerrada y cualquier otro nombre devuelve 422, así nadie puede llenar Prometheus de etiquetas.

Grafana tiene tres paneles nuevos en `monitoring/grafana/dashboards/energia.json`:
- **Embudo de las últimas 24 h:** una barra por evento.
- **Conversión:** `factura_leida` / `visita`.
- **Activación:** ejemplo o subida / `visita`.

## 2. Pruebas automáticas

| Prueba | Resultado |
|---|---|
| `pytest -q` (incluye los dos tests nuevos de `/eventos`) | 310 passed |
| `ruff check .` | sin avisos |
| `vitest run` | 8 passed |
| Playwright `embudo.e2e.ts`, escritorio 1440 × 900 | passed |
| Playwright `embudo.e2e.ts`, móvil 390 × 844 | passed |
| Playwright `fondo.e2e.ts` (WebGL real: el fondo se pinta y cambia en 2,5 s) | passed |

**Qué recorre el e2e del embudo**, comparando cada cifra con la API:
1. El hero, con la hora más barata y el ahorro del ejemplo.
2. «Ver un ejemplo».
3. La factura del dataset, con las 6 cifras.
4. Marcar una acción.
5. La explicación de la IA.
6. Subir el PDF de prueba desde el hero y recargar: la web recuerda la factura.
7. Recorrer el gráfico con el teclado.
8. Descargar el `.ics`, con un evento por cada hora barata.
9. Que la API haya contado los 11 pasos del embudo.
10. Que no haya ningún error de JavaScript.

## 3. Lighthouse móvil (build de producción, `vite preview`)

| Fondo | Rendimiento | Accesibilidad | Buenas prácticas | SEO | LCP | TBT | CLS |
|---|---|---|---|---|---|---|---|
| Señal (ASCII, canvas 2D) | 92 | 100 | 100 | 91* | 2,4 s | 250 ms | 0 |
| Aurora (WebGL) | 99 | 100 | 100 | 91* | 2,0 s | 0 ms | 0 |

\* El SEO bajaba por la falta de `robots.txt`, que ya está añadido.

El código de la página pesa 9,5 KB comprimidos. Los efectos de fondo se cargan aparte, cada uno con su propio archivo.

## 4. Auditoría de conversión (skill `cro`)

| Dimensión | Estado | Cómo |
|---|---|---|
| Propuesta de valor en 5 s | ✅ | «Tu factura de la luz esconde dinero. Súbela y te decimos cuánto.» |
| Titular | ✅ | Habla del resultado y no de la tecnología. Las cifras concretas van al lado, sacadas de la API: 252 €, ×5,2 y 3 h |
| Llamada a la acción | ✅ | Una principal que se ve sin hacer scroll («Sube tu factura», que abre el selector de archivos directamente) y otra secundaria sin compromiso («Ver un ejemplo») |
| Jerarquía visual | ✅ | Titular enorme, un único color de acción y las cifras en un panel aparte |
| Confianza | ⚠️ | «Gratis · Sin registro · No guardamos el archivo», que es verdad: la API no escribe el archivo y enmascara el CUPS. Además, el estado «Funcionando» y la fuente, Red Eléctrica. **No hay testimonios ni número de usuarios**, porque no existen y no se inventan |
| Objeciones | ✅ | Precio («gratis»), esfuerzo («en segundos», sin formulario) y privacidad. Quien no se atreve a subir nada tiene «Ver un ejemplo» |
| Fricción | ✅ | Ni registro ni formulario. Los números a mano están escondidos en «Ajustar los números». Se puede soltar el archivo en cualquier parte de la página |

**Experimentos A/B propuestos**, medibles con los eventos de arriba:
1. **Titular:** «esconde dinero» frente a «te cobra de más». Métrica: `hero_subir` / `visita`.
2. **Botón:** «Sube tu factura» frente a «Descubre cuánto te sobra». Misma métrica.
3. **Ejemplo al abrir:** mostrar el resultado de ejemplo nada más entrar frente a mostrarlo solo al pedirlo. Métrica: `factura_leida` / `visita`.
4. **Fondo:** Señal frente a Aurora. Métrica: tasa de rebote (`visita` sin `herramienta_vista`).

## 5. Diseño conductual y ética (skill `behavioral-design`)

**Palancas que se usan:**
- **Valor primero:** el ejemplo ya da un resultado sin pedir nada.
- **Una sola acción:** un único botón principal.
- **Progreso y premio:** las acciones se marcan, la barra avanza y salta un aviso.
- **Disparador diario:** el calendario con las horas baratas y el aviso 10 minutos antes.
- **Inversión:** la web recuerda tu factura para la próxima visita.

**Lo que no se hace:**
- Ni falsa escasez ni cuentas atrás inventadas.
- Ni prueba social inventada.
- Ni casillas premarcadas.
- Nada de que cueste salir, y nada de recoger correos.
- Ninguna cifra que no salga de la API. Lo que es un ejemplo se dice que es un ejemplo.
- Con «reducir movimiento» no se anima nada.
- El sonido sigue el criterio del plan: activo por defecto y sin botón.

## 6. Pendiente

- **Embudo real:** las cifras de conversión todavía no existen, porque nadie ha usado la web en producción. Aparecerán en Grafana cuando esté en Render.
- **Fondo:** falta elegir el definitivo (`/fondos.html`). Hoy, por defecto, sale «Señal».

## 7. Cifra media, transparencia y firma (6 de diciembre)

- **Cifra del hero:** sale de `GET /resumen`, que usa `metrics.savings_summary()` sobre las 9.000 facturas válidas del dataset y el mismo motor que `/audit`. La media es de 276 € al año (23 € al mes), el 85 % de las facturas tiene ahorro y supone el 4,3 % del importe. La web dice de dónde sale: facturas sintéticas del proyecto y precios de referencia.
- **Transparencia:** debajo de cada euro se ve la cuenta con los números de la factura (por ejemplo, `(56 − 18) kW × 31 días × 0,07 €/kW·día = 82,46 €`). La cuenta solo aparece si coincide con lo que devuelve la API, y las reglas y precios vienen de `/resumen`, nunca copiados a mano.
- **Firma:** se generan la carta a la comercializadora y la petición de presupuesto con los números de la auditoría. Se validan el NIF, el NIE o el CIF (letra o dígito de control) y el CUPS (letras de control, módulo 529). Hay una vista previa idéntica a lo que se firma, la firma se hace en pantalla y el PDF (jsPDF) se crea en el navegador, sin que ningún dato personal llegue a la API. «Firmar y enviar» comparte el PDF en el móvil; en escritorio lo descarga y abre un correo.
- **Lo que no es todavía de verdad:** los precios (0,07 €/kW·día y 0,04 €/kVArh) son de referencia. Para usarlo con clientes reales hay que sustituirlos por los peajes y cargos oficiales de cada tarifa y periodo.
- Pruebas: pytest 315 passed y e2e 3/3. El embudo ahora cubre la cifra por sector, la cuenta visible y la firma completa hasta el `%PDF` descargado.
