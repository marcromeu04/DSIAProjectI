/** Compártelo: un enlace con código anónimo y una tarjeta con la cifra de ahorro, lista para WhatsApp,
 *  LinkedIn o el menú de compartir del móvil. El código lo genera el navegador; no lleva datos personales. */
import { fmt } from "./formato";

const CLAVE_CODIGO = "circuito:mi-codigo", CLAVE_ORIGEN = "circuito:ref-origen";
const VALIDO = /^[A-Z0-9]{6,12}$/;
const leer = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const guardar = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } };

/** El código de quien comparte (se crea una vez por navegador). */
export function miCodigo(): string {
  const hay = leer(CLAVE_CODIGO);
  if (hay && VALIDO.test(hay)) return hay;
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sin 0/O ni 1/I, que se confunden al dictarlos
  const bytes = crypto.getRandomValues(new Uint8Array(8));
  const nuevo = Array.from(bytes, (b) => abc[b % abc.length]).join("");
  guardar(CLAVE_CODIGO, nuevo);
  return nuevo;
}

/** Quién le invitó, si llegó por un enlace (primer toque: no se pisa con enlaces posteriores). */
export function refOrigen(params: URLSearchParams): string | undefined {
  const r = (params.get("ref") ?? "").toUpperCase();
  if (VALIDO.test(r) && r !== leer(CLAVE_CODIGO) && !leer(CLAVE_ORIGEN)) guardar(CLAVE_ORIGEN, r);
  return leer(CLAVE_ORIGEN) ?? undefined;
}

export function enlaceInvitacion(codigo: string): string {
  return `${location.origin}${location.pathname}?ref=${codigo}`;
}

/** La tarjeta para compartir, 1080 × 1080: la cifra en grande y la pregunta que engancha. */
export function pintarTarjeta(canvas: HTMLCanvasElement, quien: string, anual: number, enlace: string) {
  const g = canvas.getContext("2d")!;
  const W = canvas.width, H = canvas.height;
  const fondo = g.createRadialGradient(W * 0.75, H * 0.2, 40, W * 0.6, H * 0.4, W * 0.9);
  fondo.addColorStop(0, "#1A3A8C"); fondo.addColorStop(0.45, "#0A1430"); fondo.addColorStop(1, "#04060D");
  g.fillStyle = fondo; g.fillRect(0, 0, W, H);
  // un rayo, la marca
  g.strokeStyle = "rgba(143,180,255,0.55)"; g.lineWidth = 3; g.beginPath();
  let x = W * 0.82, y = 0; g.moveTo(x, y);
  for (let i = 0; i < 9; i++) { x += (i % 2 ? 1 : -1) * (18 + i * 6); y += H * 0.06; g.lineTo(x, y); }
  g.stroke();
  const display = '"Space Grotesk Variable", "Inter Variable", system-ui, sans-serif';
  const texto = '"Inter Variable", system-ui, sans-serif';
  g.textBaseline = "alphabetic";
  g.fillStyle = "#FFB800"; g.font = `600 44px ${display}`; g.fillText("⚡ Circuito", 80, 130);
  g.fillStyle = "#E3ECFF"; g.font = `400 ${quien.length > 26 ? 54 : 64}px ${display}`; g.fillText(quien, 80, 380);
  g.fillStyle = "#FFB800"; g.shadowColor = "rgba(255,184,0,0.45)"; g.shadowBlur = 50;
  g.font = `600 ${anual >= 10000 ? 190 : 230}px ${display}`; g.fillText(`${fmt.miles(anual)} €`, 70, 600);
  g.shadowBlur = 0;
  g.fillStyle = "#E3ECFF"; g.font = `400 64px ${display}`; g.fillText("al año en la factura de la luz.", 80, 700);
  g.fillStyle = "#8D99BA"; g.font = `400 40px ${texto}`; g.fillText("¿Y el tuyo? Súbela y lo sabes en segundos:", 80, 860);
  g.fillStyle = "#FFB800"; g.font = `600 38px ${texto}`; g.fillText(enlace.replace(/^https?:\/\//, ""), 80, 920);
  g.fillStyle = "#5E6A8A"; g.font = `400 26px ${texto}`; g.fillText("Cálculo con los peajes y cargos regulados de 2026 (BOE). Gratis.", 80, 1010);
}

export function aArchivo(canvas: HTMLCanvasElement): Promise<File | null> {
  return new Promise((ok) => canvas.toBlob((b) => ok(b ? new File([b], "mi-ahorro-circuito.png", { type: "image/png" }) : null), "image/png"));
}
