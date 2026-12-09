import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { Page, TestInfo } from "@playwright/test";

/** Una hora del reloj, «14:00». */
export const HORA = /^([01]\d|2[0-3]):[0-5]\d/;

/** Las capturas quedan aquí para subirlas como artefacto del CI; el informe HTML también las lleva. */
export const CAPTURAS = join(import.meta.dirname, "..", "capturas");

export async function captura(page: Page, info: TestInfo, nombre: string): Promise<void> {
  await mkdir(CAPTURAS, { recursive: true });
  const ruta = join(CAPTURAS, `${info.project.name}-${nombre}.png`);
  await page.screenshot({ path: ruta });
  await info.attach(`${nombre} · ${info.project.name}`, { path: ruta, contentType: "image/png" });
}
