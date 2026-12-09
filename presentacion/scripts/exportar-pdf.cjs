// Exporta presentacion/index.html a docs/presentacion.pdf (texto vectorial, una página por diapositiva)
// y guarda una captura PNG de cada página en presentacion/revision/ para revisarlas.
// Uso: node presentacion/scripts/exportar-pdf.cjs
const path = require("path");
const fs = require("fs");
const { chromium } = require(path.resolve(__dirname, "../../frontend/node_modules/playwright"));
const RAIZ = path.resolve(__dirname, "..");
const PDF = path.resolve(RAIZ, "../docs/presentacion.pdf");
const REV = path.join(RAIZ, "revision");
(async () => {
  fs.mkdirSync(REV, { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const url = "file://" + path.join(RAIZ, "index.html");
  await page.goto(url, { waitUntil: "networkidle" });
  await page.evaluate(() => document.fonts.ready);
  const n = await page.locator(".slide").count();
  for (let i = 1; i <= n; i++) {
    await page.goto(url + "?n=" + i, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(REV, `diapo-${String(i).padStart(2, "0")}.png`) });
  }
  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: PDF, width: "1920px", height: "1080px", printBackground: true, preferCSSPageSize: true });
  console.log(`${n} diapositivas → ${PDF}`);
  await browser.close();
})();
