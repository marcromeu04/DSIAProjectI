/** Firmar y poner en marcha: validación de NIF/CIF y CUPS, las cartas con los números de la auditoría,
 *  la zona de firma y el PDF. Todo ocurre en el navegador: ningún dato personal se envía a la API. */
import type { AuditOut, InvoiceIn } from "../api/types";
import { fmt } from "./formato";

const LETRAS = "TRWAGMYFPDXBNJZSQVHLCKE";
const limpia = (v: string) => v.toUpperCase().replace(/[\s.-]/g, "");

/** NIF, NIE o CIF español. Devuelve el motivo si no vale, o null si es correcto. */
export function validarNif(valor: string): string | null {
  const v = limpia(valor);
  if (!v) return "Falta el NIF o CIF";
  if (/^\d{8}[A-Z]$/.test(v)) return LETRAS[Number(v.slice(0, 8)) % 23] === v[8] ? null : "La letra del NIF no cuadra";
  if (/^[XYZ]\d{7}[A-Z]$/.test(v)) {
    const n = Number(String("XYZ".indexOf(v[0])) + v.slice(1, 8));
    return LETRAS[n % 23] === v[8] ? null : "La letra del NIE no cuadra";
  }
  if (/^[ABCDEFGHJNPQRSUVW]\d{7}[0-9A-J]$/.test(v)) {
    const d = v.slice(1, 8).split("").map(Number);
    let suma = 0;
    d.forEach((x, i) => { if (i % 2 === 1) suma += x; else { const y = x * 2; suma += Math.floor(y / 10) + (y % 10); } });
    const control = (10 - (suma % 10)) % 10;
    return v[8] === String(control) || v[8] === "JABCDEFGHI"[control] ? null : "El dígito de control del CIF no cuadra";
  }
  return "No parece un NIF, NIE ni CIF";
}

/** CUPS eléctrico: ES + 16 cifras + 2 letras de control (+ 2 opcionales). */
export function validarCups(valor: string): string | null {
  const v = limpia(valor);
  if (!v) return "Falta el CUPS";
  const m = v.match(/^ES(\d{16})([A-Z]{2})(\d[FPCRXYZ])?$/);
  if (!m) return "El CUPS tiene la forma ES + 16 cifras + 2 letras";
  const r = Number(BigInt(m[1]) % 529n);
  return LETRAS[Math.floor(r / 23)] + LETRAS[r % 23] === m[2] ? null : "Las letras de control del CUPS no cuadran";
}

export interface DatosFirma { titular: string; nif: string; cups: string; direccion: string; comercializadora: string; email: string }
export interface Documento { clave: "potencia" | "reactiva" | "autorizacion" | "encargo"; titulo: string; texto: string }

/** «Una firma»: la autorización para Datadis y el encargo de gestión, que van en el mismo PDF que las cartas. */
export function documentosEncargo(d: DatosFirma, titular: string, opciones: { datadis: boolean; encargo: boolean; cartas: string[] }): Documento[] {
  const docs: Documento[] = [];
  if (opciones.datadis) docs.push({
    clave: "autorizacion",
    titulo: "Autorización de acceso a datos de consumo (Datadis)",
    texto: [
      `${cabecera(d)}, AUTORIZA a ${titular} a consultar y descargar a través de la plataforma Datadis los datos de su suministro: contrato, potencias contratadas, potencias máximas registradas, consumo y energía reactiva.`,
      "",
      "Finalidad: auditar la factura eléctrica y preparar las solicitudes de ahorro de este documento. Los datos no se cederán a terceros con otro fin.",
      "Duración: 6 meses desde hoy. La autorización puede retirarse en cualquier momento, sin coste, escribiendo al contacto indicado en circuito.m2solvex.com.",
      "Base legal: consentimiento expreso del titular del suministro.",
      "",
      pie(d),
    ].join("\n"),
  });
  if (opciones.encargo) docs.push({
    clave: "encargo",
    titulo: "Encargo de gestión",
    texto: [
      `${cabecera(d)}, ENCARGA a ${titular} que, en su nombre, presente y siga hasta su resolución las siguientes solicitudes, firmadas en este mismo documento:`,
      ...opciones.cartas.map((c) => `- ${c}`),
      "",
      `${titular} informará al titular del resultado y de cualquier coste antes de aplicarlo. El titular puede revocar este encargo en cualquier momento.`,
      "",
      pie(d),
    ].join("\n"),
  });
  return docs;
}

const fecha = (iso: string) => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
const hoy = () => new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "long", year: "numeric" }).format(new Date());
const o = (v: string, hueco: string) => v.trim() || hueco;

function cabecera(d: DatosFirma) {
  return `${o(d.titular, "[titular]")}, con NIF ${o(limpia(d.nif), "[NIF]")}, titular del suministro con CUPS ${o(limpia(d.cups), "[CUPS]")}, situado en ${o(d.direccion, "[dirección]")}`;
}
function pie(d: DatosFirma) {
  return [d.email.trim() ? `Contacto: ${d.email.trim()}` : "", `Fecha: ${hoy()}`, "", `Firmado: ${o(d.titular, "[titular]")}`].filter((x, i) => x || i > 0).join("\n");
}

export interface Anual { facturas: number; dias: number; pico: number; mes: string }

export function documentos(d: DatosFirma, r: AuditOut, f: InvoiceIn, limiteReactiva = 0.33, anual?: Anual): Documento[] {
  const docs: Documento[] = [];
  if (r.ahorro_potencia_eur > 0) docs.push({
    clave: "potencia",
    titulo: "Solicitud de modificación de la potencia contratada",
    texto: [
      `A la atención de: ${o(d.comercializadora, "mi comercializadora de electricidad")}`,
      "Asunto: Solicitud de modificación de la potencia contratada",
      "",
      `${cabecera(d)}, solicita:`,
      "",
      `Que se modifique la potencia contratada de ${fmt.num(r.potencia_contratada_kw)} kW a ${fmt.num(r.potencia_optima_kw)} kW en todos los periodos de la tarifa ${f.tarifa}.`,
      "",
      anual
        ? `Motivo: en mis ${anual.facturas} últimas facturas (${fmt.num(Math.round(anual.dias / 30.44))} meses), la potencia máxima registrada (maxímetro) fue de ${fmt.num(anual.pico, Number.isInteger(anual.pico) ? 0 : 1)} kW, en el periodo que empieza el ${fecha(anual.mes)}. Con un margen del 5 %, ${fmt.num(r.potencia_optima_kw)} kW cubren ese uso todo el año.`
        : `Motivo: en la factura del ${fecha(f.fecha_inicio)} al ${fecha(f.fecha_fin)}, la potencia máxima registrada (maxímetro) fue de ${fmt.num(f.potencia_maxima_kw, Number.isInteger(f.potencia_maxima_kw) ? 0 : 1)} kW. Con un margen del 5 %, ${fmt.num(r.potencia_optima_kw)} kW cubren ese uso.`,
      "",
      "Ruego me confirmen la fecha de efecto y, si lo hubiera, el coste del cambio antes de aplicarlo.",
      "",
      pie(d),
    ].join("\n"),
  });
  if (r.penalizacion_reactiva_eur > 0) docs.push({
    clave: "reactiva",
    titulo: "Solicitud de presupuesto de batería de condensadores",
    texto: [
      "A la atención de: instalador electricista",
      "Asunto: Solicitud de presupuesto de batería de condensadores",
      "",
      `${cabecera(d)}, solicita presupuesto para instalar una batería de condensadores que compense la energía reactiva.`,
      "",
      `Datos de la factura del ${fecha(f.fecha_inicio)} al ${fecha(f.fecha_fin)}:`,
      `- Energía activa: ${fmt.num(f.consumo_kwh)} kWh`,
      `- Energía reactiva: ${fmt.num(f.reactiva_kvarh)} kVArh (${fmt.num((f.reactiva_kvarh / Math.max(1, f.consumo_kwh)) * 100)} % de la activa; se penaliza por encima del ${fmt.num(limiteReactiva * 100)} %)`,
      `- Penalización estimada en el periodo: ${fmt.eur(r.penalizacion_reactiva_eur)}`,
      "",
      pie(d),
    ].join("\n"),
  });
  return docs;
}

/** Zona de firma con el dedo o el ratón. */
export function crearPad(canvas: HTMLCanvasElement, alCambiar: () => void) {
  const g = canvas.getContext("2d")!;
  let trazos = 0, dibujando = false, ultimo: [number, number] | null = null;
  const ajustar = () => {
    const dpr = Math.min(2, devicePixelRatio || 1), w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width === Math.round(w * dpr)) return;
    const copia = trazos ? canvas.toDataURL() : null;
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.lineCap = "round"; g.lineJoin = "round"; g.lineWidth = 2.4;
    g.strokeStyle = getComputedStyle(canvas).color || "#111";
    if (copia) { const im = new Image(); im.onload = () => g.drawImage(im, 0, 0, w, h); im.src = copia; }
  };
  new ResizeObserver(ajustar).observe(canvas);
  const punto = (e: PointerEvent): [number, number] => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  canvas.addEventListener("pointerdown", (e) => { dibujando = true; ultimo = punto(e); canvas.setPointerCapture(e.pointerId); e.preventDefault(); });
  canvas.addEventListener("pointermove", (e) => {
    if (!dibujando || !ultimo) return;
    const p = punto(e);
    g.beginPath(); g.moveTo(...ultimo); g.lineTo(...p); g.stroke();
    ultimo = p;
  });
  const fin = () => { if (dibujando) { dibujando = false; trazos++; alCambiar(); } };
  canvas.addEventListener("pointerup", fin);
  canvas.addEventListener("pointercancel", fin);
  return {
    vacio: () => trazos === 0,
    limpiar() { g.clearRect(0, 0, canvas.width, canvas.height); trazos = 0; alCambiar(); },
    /** La firma en tinta oscura sobre transparente, para el PDF. */
    png(): string {
      const c = document.createElement("canvas"); c.width = canvas.width; c.height = canvas.height;
      const x = c.getContext("2d")!; x.drawImage(canvas, 0, 0);
      x.globalCompositeOperation = "source-in"; x.fillStyle = "#14213D"; x.fillRect(0, 0, c.width, c.height);
      return c.toDataURL("image/png");
    },
  };
}

/** Un PDF con una página por documento, la firma y una nota de cómo se ha generado. */
export async function generarPdf(docs: Documento[], firmaPng: string, d: DatosFirma): Promise<Blob> {
  const { jsPDF } = await import("jspdf");
  const pdf = new jsPDF({ unit: "mm", format: "a4" });
  docs.forEach((doc, i) => {
    if (i) pdf.addPage();
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(15);
    pdf.text(doc.titulo, 20, 26);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(11);
    const lineas = pdf.splitTextToSize(doc.texto, 170) as string[];
    pdf.text(lineas, 20, 40, { lineHeightFactor: 1.45 });
    const y = Math.min(250, 40 + lineas.length * 11 * 1.45 * 0.3528 + 4);
    pdf.addImage(firmaPng, "PNG", 20, y, 60, 24);
    pdf.setFontSize(9); pdf.setTextColor(110);
    pdf.text(`${d.titular.trim()} · NIF ${limpia(d.nif)}`, 20, y + 29);
    pdf.text("Documento preparado con Circuito. Firma electrónica simple. Los cálculos siguen reglas fijas y públicas.", 20, 287);
    pdf.setTextColor(0);
  });
  return pdf.output("blob");
}
