import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { captura, HORA } from "./ayudas";

/* El embudo entero, como lo recorre una persona: llega al hero, ve un ejemplo, prueba la factura del
 * dataset, marca una acción, pide la explicación, sube su factura en PDF y se lleva las horas baratas al
 * calendario. Cada cifra de la pantalla se compara con lo que devuelve la API para los mismos datos, y
 * al final se comprueba que la API ha contado cada paso del embudo en /metrics. */

const API = process.env.E2E_API ?? "http://localhost:5511";
const miles = (n: number) => n.toLocaleString("es-ES", { maximumFractionDigits: 0, useGrouping: "always" } as unknown as Intl.NumberFormatOptions);
const es = (n: number, d = 0) => new Intl.NumberFormat("es-ES", { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);

const FRIO = { id_factura: "EJEMPLO-FRIO", sector: "frio", provincia: "", tarifa: "6.1TD", fecha_inicio: "2026-07-01", fecha_fin: "2026-08-01", potencia_contratada_kw: 150, potencia_maxima_kw: 96, consumo_kwh: 42000, reactiva_kvarh: 17500, importe_total_eur: 7350 };
const F1603 = { id_factura: "F1603", sector: "nave", provincia: "", tarifa: "6.1TD", fecha_inicio: "2026-08-08", fecha_fin: "2026-09-08", potencia_contratada_kw: 56, potencia_maxima_kw: 16.8, consumo_kwh: 2034, reactiva_kvarh: 823, importe_total_eur: 412.35 };
/** CUPS con sus dos letras de control (16 cifras módulo 529), como los de verdad. */
function cupsValido(cifras: string): string {
  const L = "TRWAGMYFPDXBNJZSQVHLCKE", r = Number(BigInt(cifras) % 529n);
  return `ES${cifras}${L[Math.floor(r / 23)]}${L[r % 23]}`;
}
interface Auditoria { potencia_contratada_kw: number; potencia_optima_kw: number; ahorro_potencia_eur: number; penalizacion_reactiva_eur: number }
const total = (a: Auditoria) => a.ahorro_potencia_eur + a.penalizacion_reactiva_eur;

test("el embudo funciona de punta a punta y se mide", async ({ page, request }, info) => {
  const erroresJs: string[] = [];
  page.on("pageerror", (e) => erroresJs.push(e.message));
  const metricas = async () => (await (await request.get(`${API}/metrics`)).text());
  const contar = (txt: string, ev: string) => Number(txt.match(new RegExp(`circuito_embudo_total\\{evento="${ev}"\\} ([\\d.]+)`))?.[1] ?? 0);
  const antes = await metricas();

  const prevision = await (await request.get(`${API}/forecast`)).json() as { dia: string; horas: { hora: string; precio_eur_mwh: number }[]; mejores_horas: string[] };
  const barata = prevision.horas.reduce((a, b) => (b.precio_eur_mwh < a.precio_eur_mwh ? b : a));
  const frio = await (await request.post(`${API}/audit`, { data: FRIO })).json() as Auditoria;
  const f1603 = await (await request.post(`${API}/audit`, { data: F1603 })).json() as Auditoria;
  const resumen = await (await request.get(`${API}/resumen`)).json() as { facturas: number; media_anual_eur: number; por_sector: { sector: string; media_anual_eur: number }[] };

  await page.goto("/");

  await test.step("hero: la media de ahorro de /resumen, por tipo de negocio", async () => {
    await expect(page.locator("#hero-titulo")).toContainText("en la factura de la luz.");
    await expect(page.locator("#cifra-media")).toHaveText(miles(resumen.media_anual_eur));
    await expect(page.locator("#resumen-n")).toHaveText(resumen.facturas.toLocaleString("es-ES", { useGrouping: "always" } as unknown as Intl.NumberFormatOptions));
    await expect(page.locator("#hero-fuente")).toContainText("facturas de ejemplo");
    await expect(page.locator("#hero-hora")).toHaveText(barata.hora);
    const taller = resumen.por_sector.find((x) => x.sector === "taller")!;
    await page.getByRole("button", { name: "Taller", exact: true }).click();
    await expect(page.locator("#hero-quien")).toHaveText("A un taller le sobran");
    await expect(page.locator("#cifra-media")).toHaveText(miles(taller.media_anual_eur));
    await expect(page.locator("#inicio").getByText("Calcula el tuyo: sube tu factura", { exact: true })).toBeVisible();
    await captura(page, info, "1-hero");
  });

  await test.step("«Ver un ejemplo» lleva al resultado", async () => {
    await page.getByRole("button", { name: "Ver un ejemplo" }).click();
    await expect(page.locator("#resultado")).toBeInViewport();
    await expect(page.locator("#ahorro-total")).toHaveText(es(total(frio), 2));
    await expect(page.locator("#resultado-de")).toHaveText("Una nave frigorífica como esta");
  });

  await test.step("la factura del dataset da las mismas cifras que /audit", async () => {
    const chip = page.getByRole("button", { name: "Factura del dataset" });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(page.locator("#ahorro-total")).toHaveText(es(total(f1603), 2));
    await expect(page.locator("#ahorro-pct")).toContainText("% del importe de esta factura");
    await expect(page.locator("#ahorro-potencia")).toHaveText(`${es(f1603.ahorro_potencia_eur, 2)} €`);
    await expect(page.locator("#penalizacion")).toHaveText(`${es(f1603.penalizacion_reactiva_eur, 2)} €`);
    await expect(page.locator("#kw-contratada")).toHaveText(`${es(f1603.potencia_contratada_kw)} kW`);
    await expect(page.locator("#kw-optima")).toHaveText(`${es(f1603.potencia_optima_kw)} kW`);
    await expect(page.locator("#error")).toBeHidden();
    // La cuenta, con los números de la factura, da lo mismo que la API
    await expect(page.locator("#calculo-potencia")).toContainText(`= ${es(f1603.ahorro_potencia_eur, 2)} €`);
    await expect(page.locator("#calculo-reactiva")).toContainText(`= ${es(f1603.penalizacion_reactiva_eur, 2)} €`);
  });

  await test.step("marcar una acción suma al progreso", async () => {
    await page.locator(".accion").first().click();
    await expect(page.locator("#progreso-texto")).toContainText(`${es(f1603.ahorro_potencia_eur, 2)} €`);
  });

  await test.step("la explicación la redacta la IA sin calcular", async () => {
    await page.getByRole("button", { name: "Explícamelo en palabras" }).click();
    await expect(page.locator("#explicacion")).toContainText("mock");
    await expect(page.locator("#explicacion")).toContainText("solo redacta, no calcula");
    await captura(page, info, "2-resultado");
  });

  await test.step("asesor de voz: responde con las cifras de la auditoría y enseña lo que dice", async () => {
    await page.getByRole("button", { name: "Pregúntale a Circuito" }).click();
    const panel = page.locator("#asesor");
    await expect(panel).toBeVisible();
    await panel.getByRole("button", { name: "¿Cuánto voy a ahorrar?" }).click();
    const respuesta = panel.locator(".burbuja.de-asesor").last();
    await expect(respuesta).toHaveAttribute("data-intencion", "ahorro");
    await expect(respuesta).toContainText(`${es(total(f1603), 2)} euros`);
    await expect(page.locator("#ahorro-total.foco")).toHaveCount(1, { timeout: 15_000 });
    await panel.getByLabel("Tu pregunta").fill("¿Es fiable? ¿De dónde sale?");
    await panel.getByRole("button", { name: "Enviar pregunta" }).click();
    await expect(panel.locator(".burbuja.de-asesor").last()).toContainText("BOE");
    await expect(page.locator("#como-calculamos")).toHaveAttribute("open", "", { timeout: 15_000 });
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
  });

  await test.step("firmar: los papeles con los números de la auditoría, validados y en PDF", async () => {
    await page.getByRole("button", { name: "Preparar mis papeles" }).click();
    const firmar = page.getByRole("button", { name: "Firmar y descargar PDF" });
    await expect(firmar).toBeDisabled();
    const f = page.locator("#form-firma");
    await f.locator("[name=titular]").fill("Talleres Ejemplo SL");
    await f.locator("[name=nif]").fill("12345678A");
    await f.locator("[name=direccion]").fill("Calle Ejemplo 1");
    await f.locator("[name=cups]").click();
    await expect(page.locator("#nif-msg")).toHaveText("La letra del NIF no cuadra");
    await f.locator("[name=nif]").fill("12345678Z");
    await f.locator("[name=cups]").fill(cupsValido("0021000000000001"));
    await f.locator("[name=titular]").click();
    await expect(page.locator("#nif-msg")).toHaveText("");
    await expect(page.locator("#cups-msg")).toHaveText("");
    await expect(page.locator("#vista-previa")).toContainText(`de ${es(f1603.potencia_contratada_kw)} kW a ${es(f1603.potencia_optima_kw)} kW`);
    await expect(page.locator("#vista-previa")).toContainText("Talleres Ejemplo SL, con NIF 12345678Z");
    const pad = page.locator("#pad");
    await pad.scrollIntoViewIfNeeded();
    const caja = (await pad.boundingBox())!;
    await page.mouse.move(caja.x + 20, caja.y + caja.height / 2);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(caja.x + 20 + i * 25, caja.y + caja.height / 2 + (i % 2 ? -18 : 18));
    await page.mouse.up();
    // Con una sola factura la potencia es provisional: hay que reconocerlo para firmar
    await expect(page.locator("#provisional-fila")).toBeVisible();
    await page.locator("#acepto").check();
    await expect(firmar).toBeDisabled();
    await page.locator("#acepto-provisional").check();
    await expect(firmar).toBeEnabled();
    const [descarga] = await Promise.all([page.waitForEvent("download"), firmar.click()]);
    expect(descarga.suggestedFilename()).toMatch(/^circuito-solicitudes-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect((await readFile(await descarga.path())).subarray(0, 5).toString()).toBe("%PDF-");
  });

  await test.step("subir un PDF desde el hero: se lee, se audita y se guarda para la próxima visita", async () => {
    const pdf = join(import.meta.dirname, "..", "public", "factura-prueba.pdf");
    const subida = await (await request.post(`${API}/invoices/upload`, { multipart: { files: { name: "factura-prueba.pdf", mimeType: "application/pdf", buffer: await readFile(pdf) } } })).json() as { resultados: { auditoria: Auditoria | null }[] };
    const esperado = subida.resultados.find((r) => r.auditoria)!.auditoria!;
    await page.evaluate(() => scrollTo(0, 0));
    await page.locator("#archivo-hero").setInputFiles(pdf);
    await expect(page.locator(".lectura.ok")).toContainText("factura-prueba.pdf");
    await expect(page.locator("#resultado-de")).toHaveText("Tu factura");
    await expect(page.locator("#ahorro-total")).toHaveText(es(total(esperado), 2));
    await page.reload();
    await expect(page.locator("#resultado-de")).toHaveText("Tu factura de la última vez");
    await expect(page.locator("#ahorro-total")).toHaveText(es(total(esperado), 2));
  });

  await test.step("mañana: titular, gráfico que se recorre y calendario", async () => {
    await expect(page.locator("#titular")).toHaveText(`Mañana, la luz más barata será a las ${barata.hora}`);
    await expect(page.locator("canvas#escena")).toBeVisible();
    await expect(page.locator("#dato-escena")).toHaveText(HORA);
    await page.locator("#selector-hora").focus();
    await page.keyboard.press("Home");
    await expect(page.locator("#dato-escena")).toContainText(`${prevision.horas[0].hora} · ${es(prevision.horas[0].precio_eur_mwh)} €/MWh`);
    const [descarga] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Ponlas en mi calendario" }).click()]);
    expect(descarga.suggestedFilename()).toBe(`luz-barata-${prevision.dia}.ics`);
    const ics = await readFile(await descarga.path(), "utf8");
    expect(ics.match(/BEGIN:VEVENT/g)).toHaveLength(prevision.mejores_horas.length);
    await captura(page, info, "3-manana");
  });

  await test.step("la API ha contado cada paso del embudo", async () => {
    await expect.poll(async () => {
      const ahora = await metricas();
      return ["visita", "sector_elegido", "asesor_abierto", "asesor_pregunta", "hero_ejemplo", "ejemplo", "accion_marcada", "explicar", "firma_abierta", "firmado", "documento_descargado", "hero_subir", "subida", "factura_leida", "hora_explorada", "calendario", "herramienta_vista"]
        .filter((ev) => contar(ahora, ev) <= contar(antes, ev));
    }).toEqual([]);
  });

  expect(erroresJs, "la página no debe soltar errores de JavaScript").toEqual([]);
});

test("una invitación se atribuye, de forma anónima, a quien la compartió", async ({ page, request }) => {
  const codigo = `E2E${Date.now().toString(36).toUpperCase().slice(-6)}`;
  await page.goto(`/?ref=${codigo}`);
  await expect.poll(async () => (await (await request.get(`${API}/referidos/${codigo}`)).json()).visita).toBe(1);
  // Quien llega también recibe su propio enlace y su tarjeta para seguir la cadena
  await page.getByRole("button", { name: "Ver un ejemplo" }).click();
  await expect(page.locator("#tarjeta-compartir")).toBeVisible();
  await expect(page.locator("#invita-stats")).toContainText("enlace");
});

test("con varias facturas, la potencia se decide con el pico del año", async ({ page, request }) => {
  const cab = "id_factura,sector,provincia,tarifa,fecha_inicio,fecha_fin,potencia_contratada_kw,potencia_maxima_kw,consumo_kwh,reactiva_kvarh,importe_total_eur";
  const enero = `${cab}\nENE26,frio,,3.0TD,2026-01-01,2026-01-31,60,20,5000,1000,900\n`;
  const julio = `${cab}\nJUL26,frio,,3.0TD,2026-07-01,2026-07-31,60,44,6000,1200,1100\n`;
  const filas = [enero, julio].map((t) => {
    const [, l] = t.trim().split("\n"); const v = l.split(",");
    return { id_factura: v[0], sector: v[1], provincia: "", tarifa: v[3], fecha_inicio: v[4], fecha_fin: v[5],
      potencia_contratada_kw: +v[6], potencia_maxima_kw: +v[7], consumo_kwh: +v[8], reactiva_kvarh: +v[9], importe_total_eur: +v[10] };
  });
  const esperado = await (await request.post(`${API}/audit/anual`, { data: { facturas: filas } })).json() as { potencia_optima_kw: number };
  expect(esperado.potencia_optima_kw).toBe(47); // ceil(44 * 1,05)

  await page.goto("/");
  await page.locator("#archivo").setInputFiles([
    { name: "enero.csv", mimeType: "text/csv", buffer: Buffer.from(enero) },
    { name: "julio.csv", mimeType: "text/csv", buffer: Buffer.from(julio) },
  ]);
  await expect(page.locator("#anual")).toContainText("Con tus 2 facturas");
  await expect(page.locator("#anual")).toContainText("la potencia recomendada es 47 kW");
  await expect(page.locator("#aviso-una")).toBeVisible(); // 2 meses no son un año: sigue siendo provisional
  await page.getByRole("button", { name: "Preparar mis papeles" }).click();
  await page.locator("#form-firma [name=titular]").fill("Frío Ejemplo SL");
  await expect(page.locator("#vista-previa")).toContainText("de 60 kW a 47 kW");
  await expect(page.locator("#vista-previa")).toContainText("en mis 2 últimas facturas");
});


test("«Te lo enseño en 30 segundos»: el asesor recorre la web con el cursor y termina abierto a preguntas", async ({ page, request }) => {
  const frio = await (await request.post(`${API}/audit`, { data: FRIO })).json() as Auditoria;
  await page.goto("/");
  await page.getByRole("button", { name: "Te lo enseño en 30 segundos" }).click();
  const panel = page.locator("#asesor");
  await expect(panel).toBeVisible();
  await expect(panel.locator(".burbuja.de-asesor").first()).toContainText("De media, a una pyme le sobran");
  await expect(panel.locator(".burbuja.de-asesor").filter({ hasText: "Esta nave frigorífica recupera" })).toContainText(es(total(frio), 2), { timeout: 60_000 });
  await expect(page.locator("#como-calculamos")).toHaveAttribute("open", "", { timeout: 60_000 });
  await expect(panel.locator(".burbuja.de-asesor").last()).toContainText("¿Te ha quedado alguna duda?", { timeout: 90_000 });
  await expect(panel.getByLabel("Tu pregunta")).toBeFocused();
});
