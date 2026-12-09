import { expect, test } from "@playwright/test";
import { captura } from "./ayudas";

/* El fondo del hero con WebGL de verdad: que arranque y que se mueva. */
test("el fondo del hero se pinta y se mueve", async ({ page }, info) => {
  await page.goto("/?hero=aurora");
  const fondo = page.locator("#fondo");
  await expect(fondo.locator("canvas")).toHaveCount(1, { timeout: 60_000 });
  await page.waitForTimeout(2_000);
  const a = await fondo.screenshot();
  await page.waitForTimeout(2_500);
  const b = await fondo.screenshot();
  expect(Buffer.compare(a, b), "dos fotos del fondo separadas 2,5 s deben ser distintas").not.toBe(0);
  await captura(page, info, "fondo");
});
