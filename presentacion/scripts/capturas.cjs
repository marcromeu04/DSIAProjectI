// Capturas reales de la web para la presentación (por defecto, la de producción).
// Uso: node presentacion/scripts/capturas.cjs [url]   (por defecto https://circuito.m2solvex.com)
const path = require("path");
const { chromium } = require(path.resolve(__dirname, "../../frontend/node_modules/playwright"));
const BASE = (process.argv[2] || "https://circuito.m2solvex.com").replace(/\/$/, "");
const OUT = path.resolve(__dirname, "../assets");
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });

  // 1 · Hero: la media de /resumen en grande y el fondo de rayos en movimiento
  await page.goto(`${BASE}/?hero=rayos&mov=1`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !["0", "¿?"].includes(document.getElementById("cifra-media").textContent), null, { timeout: 90000 });
  await page.waitForFunction(() => !document.getElementById("hero-hora").textContent.includes("--"), null, { timeout: 90000 });
  await espera(4500);
  await page.screenshot({ path: path.join(OUT, "web-hero.png") });

  // 2 · La factura de prueba: resultado con la cuenta a la vista (sin animaciones para que salga nítido)
  await page.evaluate(() => document.documentElement.classList.add("quieto"));
  const antes = await page.textContent("#ahorro-total");
  await page.click("#btn-prueba");
  await page.waitForFunction((a) => { const t = document.getElementById("ahorro-total").textContent; return t !== a && t !== "0,00"; }, antes, { timeout: 60000 });
  await page.evaluate(() => { document.getElementById("como-calculamos").open = true; });
  await espera(1200);
  await page.locator("#paso-resultado .tarjeta").screenshot({ path: path.join(OUT, "web-factura.png") });
  console.log("ahorro factura de prueba:", await page.textContent("#ahorro-total"));

  // 3 · El asistente a mitad del recorrido: el cursor señala la cifra mientras habla
  await page.goto(`${BASE}/?hero=rayos&mov=1&fondo=0`, { waitUntil: "networkidle" });
  await page.waitForFunction(() => !["0", "¿?"].includes(document.getElementById("cifra-media").textContent), null, { timeout: 90000 });
  await page.click("#btn-tour");
  await page.waitForFunction(() => [...document.querySelectorAll(".burbuja.de-asesor")].some((b) => b.textContent.includes("Esta nave frigorífica")), null, { timeout: 90000 });
  await espera(2600);
  await page.screenshot({ path: path.join(OUT, "web-asesor.png") });

  await browser.close();
})();
