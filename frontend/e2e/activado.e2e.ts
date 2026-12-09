import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "@playwright/test";

const API = process.env.E2E_API!, ADMIN = process.env.E2E_ADMIN!, ENCARGOS = process.env.E2E_ENCARGOS!;
const cupsValido = (c: string) => { const L = "TRWAGMYFPDXBNJZSQVHLCKE", r = Number(BigInt(c) % 529n); return `ES${c}${L[Math.floor(r / 23)]}${L[r % 23]}`; };

test("una firma: Datadis confirma 12 meses, se firma todo junto y el encargo llega al titular", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.locator("#invita-recompensa")).toContainText("50 € para ti y 50 € para la pyme que invitas");
  await page.getByRole("button", { name: "Factura del dataset" }).click();
  await expect(page.locator("#aviso-una")).toBeVisible();

  await page.getByRole("button", { name: "Preparar mis papeles" }).click();
  const f = page.locator("#form-firma");
  await f.locator("[name=titular]").fill("Talleres Ejemplo SL");
  await f.locator("[name=nif]").fill("12345678Z");
  await f.locator("[name=cups]").fill(cupsValido("0021000000000001"));
  await f.locator("[name=direccion]").fill("Calle Ejemplo 1");
  const pad = page.locator("#pad"); await pad.scrollIntoViewIfNeeded();
  const c = (await pad.boundingBox())!;
  await page.mouse.move(c.x + 20, c.y + 60); await page.mouse.down();
  for (let i = 1; i < 8; i++) await page.mouse.move(c.x + 20 + i * 25, c.y + 60 + (i % 2 ? -15 : 15));
  await page.mouse.up();
  await page.locator("#acepto").check();

  const boton = page.getByRole("button", { name: "Firmar y que lo gestionen por mí" });
  await expect(page.locator(".titular-nombre").first()).toHaveText("Titular de Prueba");
  await page.locator("#autorizo-datadis").check();
  await page.locator("#encargo-gestion").check();
  await expect(boton).toBeDisabled(); // falta el contacto
  await page.locator("#una-contacto").fill("ana@example.com");
  await expect(boton).toBeEnabled(); // con Datadis no hace falta reconocer «provisional»
  await boton.click();

  await expect(page.locator("#una-estado")).toContainText("se encarga", { timeout: 30_000 });
  await expect(page.locator("#anual")).toContainText("Datos oficiales de Datadis, 12 meses");
  await expect(page.locator("#vista-previa")).toContainText("en mis 12 últimas facturas");

  // El titular lo ve: el lead y el PDF firmado, solo con su clave
  const leads = (await (await request.get(`${API}/admin/leads`, { headers: { "X-Admin-Token": ADMIN } })).json()).leads;
  expect(leads[0].tipo).toBe("encargo");
  expect(leads[0].contacto).toBe("ana@example.com");
  const pdf = readFileSync(join(ENCARGOS, readdirSync(ENCARGOS)[0]));
  expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
  expect((await request.get(`${API}/admin/encargos/${leads[0].id}`)).status()).toBe(401);
});

test("leads: el formulario «gestionádmelo» guarda el contacto con consentimiento", async ({ page, request }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Ver un ejemplo" }).click();
  const form = page.locator("#form-gestion");
  await form.locator("[name=nombre]").fill("Luis Ejemplo");
  await form.locator("[name=contacto]").fill("+34 600 000 000");
  await form.getByRole("button", { name: "Gestionádmelo vosotros" }).click();
  await expect(form.locator(".form-lead-estado")).toContainText("Marca la casilla");
  await form.locator("[name=consentimiento]").check();
  await form.getByRole("button", { name: "Gestionádmelo vosotros" }).click();
  await expect(form.locator(".form-lead-estado")).toContainText("Recibido");
  const leads = (await (await request.get(`${API}/admin/leads`, { headers: { "X-Admin-Token": ADMIN } })).json()).leads;
  expect(leads.some((l: { tipo: string; contacto: string }) => l.tipo === "gestion" && l.contacto === "+34 600 000 000")).toBe(true);
});
