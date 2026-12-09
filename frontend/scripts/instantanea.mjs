// Guarda respuestas reales de la API para el modo demostración (VITE_DEMO=1).
//   node scripts/instantanea.mjs [URL_API]     (por defecto http://localhost:5500)
// Escribe src/api/demo-datos.json, que no se sube a git.
import { readFileSync, writeFileSync } from "node:fs";

const API = (process.argv[2] ?? "http://localhost:5500").replace(/\/$/, "");
const get = async (r) => { const x = await fetch(API + r); if (!x.ok) throw new Error(`${r}: ${x.status}`); return x.json(); };
const post = async (r, cuerpo) => { const x = await fetch(API + r, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(cuerpo) }); if (!x.ok) throw new Error(`${r}: ${x.status}`); return x.json(); };

// Las facturas de ejemplo se leen del propio main.ts para que no se desincronicen
const fuente = readFileSync(new URL("../src/main.ts", import.meta.url), "utf8");
const bloque = fuente.slice(fuente.indexOf("const EJEMPLOS"), fuente.indexOf("};", fuente.indexOf("const EJEMPLOS")));
const facturas = [...bloque.matchAll(/\w+: (\{ id_factura: [^}]+\})/g)].map((m) => ({ ...Function(`return (${m[1]})`)(), provincia: "" }));

const datos = {
  capturada: new Date().toISOString(),
  health: await get("/health"),
  forecast: await get("/forecast"),
  quality: await get("/quality"),
  facturas: [],
};
for (const factura of facturas) datos.facturas.push({ factura, audit: await post("/audit", factura), explain: await post("/explain", factura) });
writeFileSync(new URL("../src/api/demo-datos.json", import.meta.url), JSON.stringify(datos, null, 1));
console.log(`OK: ${datos.facturas.length} facturas, previsión del ${datos.forecast.dia}`);
