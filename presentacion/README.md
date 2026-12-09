# Presentación · Proyecto III

Diapositivas en HTML (skill `frontend-slides`, escenario fijo de 1920×1080) que se exportan a `docs/presentacion.pdf`.

- `index.html`: las 12 diapositivas. Se navega con las flechas, la barra espaciadora, la rueda o un gesto táctil. `?n=5` abre la quinta.
- `datos/forecast.json` y `datos/quality.json`: respuestas reales de la API (`/forecast` y `/quality`, con datos hasta el 12/10/2026). Ya van copiadas dentro de `index.html`.
- `assets/`: capturas reales de la web en local (`scripts/capturas.cjs`).
- `fonts/`: Inter y Space Grotesk, copiadas de `frontend/node_modules/@fontsource-variable`, para que el PDF no dependa de la red.
- `revision/`: cada página del PDF en PNG, para revisarla.
- `guion.md`: guion de 10 minutos para la exposición del 30 de diciembre, con tiempos y preguntas probables.

Regenerar:

```bash
node presentacion/scripts/capturas.cjs http://localhost:5173   # opcional: web y API levantadas
node presentacion/scripts/exportar-pdf.cjs                     # → docs/presentacion.pdf y revision/
```

Pendiente de rellenar cuando exista: `[URL WEB]`, `[URL API]` y el resultado de Lighthouse en móvil (`[PENDIENTE]`).
