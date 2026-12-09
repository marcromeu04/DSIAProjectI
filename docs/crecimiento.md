# Crecimiento: leads, bucle viral y contratos sin salir a buscar clientes

Escrito el 6 de diciembre de 2026. Es una estrategia; las cifras de ejemplo están marcadas como tales.

## 0. La idea en una frase

Circuito es una **herramienta gratuita que da una cifra personal** («a tu negocio le sobran X € al año»). Esa cifra:
- es el gancho para que entren;
- es lo que la gente comparte, porque es dinero propio;
- es la puerta a la acción que genera ingresos, la firma de la carta y el presupuesto.

El trabajo es **automatizar los tres tramos**: atraer, que se propague y convertir.

```text
Gestorías / Google / WhatsApp ──► web ──► cifra personal ──► firma ──► contrato (comisión)
        ▲                                     │
        └────── tarjeta + enlace con código ◄─┘   (bucle de invitaciones)
```

## 1. Cómo entran los leads (de más a menos palanca)

| Canal | Por qué funciona | Cómo se hace con Circuito |
|---|---|---|
| **Gestorías, asesorías y despachos laborales** | Cada una lleva cientos de pymes y ya ve sus facturas. Un acuerdo te da cientos de clientes de golpe: es la palanca B2B2B | Enlace propio por gestoría (el mismo sistema de códigos), un panel con «tus clientes han recuperado X €» y una comisión por contrato. Es lo más parecido a «sin esfuerzo»: ellos venden por ti |
| **Instaladores eléctricos** | Ganan con cada batería de condensadores y con los cambios de potencia | Te pagan por lead cualificado (la factura ya auditada), y ellos mismos comparten la herramienta con sus clientes |
| **Comercializadoras** | Pagan por cliente nuevo: es el modelo de los comparadores | Acuerdo de colaborador o agente. Cuando la firma termina en un cambio, cobras comisión |
| **Buscadores (SEO)** | Hay gente que ya busca «bajar potencia contratada», «penalización energía reactiva» o «maxímetro factura» | Páginas que respondan a esas búsquedas con la calculadora dentro, y páginas por sector («cuánto paga de más un taller»), con datos reales y sin relleno |
| **Asociaciones empresariales, cámaras de comercio y polígonos industriales** | Confianza prestada y acceso a muchas empresas de golpe | Una charla o webinar con auditorías en directo; enlace con código de la asociación |
| **WhatsApp y LinkedIn** | Es donde hablan los empresarios en España | La tarjeta con la cifra y el enlace (ya está hecho, ver el apartado 2) |
| **Prensa** | Un estudio con cifras da titulares | «Las pymes pagan de más X € al año en luz», con datos agregados y anónimos de las auditorías, cuando haya volumen real |
| **Anuncios (Google y Meta)** | Rápido para probar mensajes | Solo después de medir la conversión: con el embudo de Grafana se ve cuánto cuesta cada factura leída |

**Lo que no hay que hacer:** enviar correos comerciales a empresas que no lo han pedido. En España la LSSI (art. 21) exige consentimiento previo también para empresas, y la AEPD sanciona. Además de ser ilegal, quema la marca.

## 2. El bucle viral: «pásaselo a otra pyme»

**Ya está construido.** En el paso 02, después del resultado, hay:
1. **Una tarjeta con la cifra personal** (1080 × 1080, lista para WhatsApp, LinkedIn o Instagram): «A mi negocio le sobran 4.742 € al año en la luz. ¿Y el tuyo?».
2. **Un enlace con código anónimo** (`?ref=XXXXXXXX`), que el navegador genera sin pedir datos.
3. **La atribución:** quien llega por el enlace queda asociado, la primera vez, a quien lo compartió. Sus pasos (visita, factura leída, firma y envío) se cuentan para ese código.
4. **El contador:** «Tu enlace ha traído 3 visitas · 1 factura analizada · 0 firmas». Ver que funciona anima a compartir más.
5. **La cadena continúa:** quien llega recibe su propio enlace y su propia tarjeta.

Técnicamente: `POST /eventos` con `ref`, `GET /referidos/{codigo}` y SQLite (`api/referidos.py`). Las métricas `circuito_embudo_total{evento="ref_*"}` permiten calcular el factor viral en Grafana.

### «Compártelo y gana», bien hecho

- **Recompensa doble:** el que invita y el invitado ganan los dos. Por ejemplo, un mes de gestión gratis o un cheque por cada contrato firmado. Funciona mejor que premiar solo al que invita, porque el invitado no se siente «vendido».
- **Se paga por contrato firmado**, no por visita. Así no se puede hacer trampa y la recompensa sale de la comisión que te paga la comercializadora o el instalador.
- **La web ya está preparada:** pon el texto en `VITE_RECOMPENSA` (por ejemplo, «50 € para ti y otros 50 € para quien invitas») y aparece en el bloque. **No se activa hasta tener bases legales**: duración, quién puede participar, cómo se paga y fiscalidad. Se enlazan desde los términos de uso.
- **Lo que no**: nada de premios por compartir sin resultado, ni concursos de «el que más invita».

### Cuánto se puede esperar (y por qué los socios importan más)

El factor viral es **K = invitaciones por usuario × conversión de cada invitación**. Con K > 1 el producto crece solo; en B2B lo normal es K entre 0,1 y 0,4 (orden de magnitud, no un dato medido). El bucle de invitaciones **abarata** cada cliente, pero no sustituye a los canales. Por eso la palanca grande son las gestorías y los instaladores: cada uno trae decenas o cientos.

## 3. Del lead al contrato, sin perseguir a nadie

1. **La web convierte sola:** cifra personal → «Fírmalo» → documentos listos.
2. **Paso siguiente con el máximo valor: «Lo gestionamos por ti».** Con una autorización expresa del cliente, Circuito tramita el cambio de potencia con su comercializadora o el presupuesto con el instalador. Así pasas a ser el **intermediario que cobra la comisión**, como los comparadores. Requiere:
   - acuerdo de agente o colaborador con la comercializadora y con los instaladores;
   - consentimiento RGPD para contactar y tratar los datos (hoy no salen del navegador, y esto cambiaría con su permiso);
   - contrato de mandato con el cliente.
3. **El asesor de voz** resuelve las dudas a cualquier hora sin un comercial.
4. **El recordatorio mensual** trae al cliente de vuelta con cada factura (el hábito, la lección de Rastreator).

## 4. Qué medir (ya está en Grafana)

| Métrica | Fórmula con `circuito_embudo_total` |
|---|---|
| Activación | (`hero_ejemplo` + `ejemplo` + `subida`) / `visita` |
| Conversión | `factura_leida` / `visita` |
| Intención de actuar | `firmado` / `factura_leida` |
| Viralidad | `ref_visita` / (`compartir` + `compartir_whatsapp` + `compartir_linkedin` + `enlace_copiado`) |
| Factor K aproximado | `ref_factura_leida` / `factura_leida` |

## 5. Orden recomendado

1. Publicar en producción (Render) y medir una semana con el embudo.
2. Tres gestorías piloto, con su enlace y su panel.
3. Acuerdo con dos instaladores: pago por lead.
4. Activar «Lo gestionamos por ti» con un acuerdo de comercializadora.
5. Activar la recompensa doble con bases legales revisadas.
6. Páginas SEO por búsqueda y sector, y el primer estudio para prensa cuando haya datos reales.
