/** Compártelo: el enlace con el código anónimo propio, la tarjeta con la cifra, los botones de WhatsApp,
 *  LinkedIn y copiar, y cuánta gente ha traído el enlace. Las piezas puras están en ui/compartir.ts. */
import { aArchivo, enlaceInvitacion, miCodigo, pintarTarjeta } from "../ui/compartir";
import { fmt } from "../ui/formato";
import { toast } from "./avisos";
import { $ } from "./dom";
import { ahorroAnual, estado } from "./estado";
import { api, medir } from "./servicio";

/** Código propio de este navegador. Se crea después de leer quién invitó (servicio.ts se evalúa antes). */
export const codigoPropio = miCodigo();
const enlacePropio = enlaceInvitacion(codigoPropio);
const tarjeta = () => $<HTMLCanvasElement>("#tarjeta-compartir");

function textoCompartir() {
  if (!estado.ultimo) return "Mira cuánto te sobra en la factura de la luz:";
  const anual = ahorroAnual(estado.ultimo);
  return estado.esMia ? `A mi negocio le sobran ${fmt.miles(anual)} € al año en la luz. Mira el tuyo, es gratis:` : `A una pyme como la mía le sobran ${fmt.miles(anual)} € al año en la luz. Mira el tuyo, es gratis:`;
}

/** Repinta la tarjeta con el último cálculo (otra vez cuando cargan las fuentes). */
export function actualizarInvita() {
  if (!estado.ultimo) return;
  const anual = ahorroAnual(estado.ultimo);
  const pintar = () => pintarTarjeta(tarjeta(), estado.esMia ? "A mi negocio le sobran" : "A una pyme como esta le sobran", anual, enlacePropio);
  pintar(); document.fonts?.ready.then(pintar);
}

async function cargarReferidos() {
  try {
    const r = await api.referidos(codigoPropio);
    const partes = [[r.visita, "visita", "visitas"], [r.factura_leida, "factura analizada", "facturas analizadas"], [r.firmado, "firma", "firmas"]] as const;
    $("#invita-stats").textContent = r.visita + r.factura_leida + r.firmado > 0
      ? `Tu enlace ha traído: ${partes.map(([n, uno, varios]) => `${fmt.num(n)} ${n === 1 ? uno : varios}`).join(" · ")}.`
      : "Aún nadie ha usado tu enlace. El primero que lo abra aparecerá aquí.";
  } catch { $("#invita-stats").textContent = ""; }
}
async function compartirNativo() {
  const texto = textoCompartir();
  medir("compartir");
  try {
    const img = await aArchivo(tarjeta());
    if (img && navigator.canShare?.({ files: [img] })) { await navigator.share({ files: [img], text: `${texto} ${enlacePropio}` }); return; }
    if (navigator.share) { await navigator.share({ title: "Circuito", text: texto, url: enlacePropio }); return; }
  } catch { return; /* cancelado */ }
  await navigator.clipboard?.writeText(`${texto} ${enlacePropio}`); toast("Enlace copiado");
}

export function iniciarCompartir() {
  const recompensa = import.meta.env.VITE_RECOMPENSA as string | undefined;
  if (recompensa) $("#invita-recompensa").textContent = `Por cada pyme que firme con tu enlace: ${recompensa}. Bases en los términos de uso.`;
  $("#btn-compartir").addEventListener("click", compartirNativo);
  $("#compartir-whatsapp").addEventListener("click", () => {
    medir("compartir_whatsapp");
    window.open(`https://wa.me/?text=${encodeURIComponent(`${textoCompartir()} ${enlacePropio}`)}`, "_blank", "noopener");
  });
  $("#compartir-linkedin").addEventListener("click", () => {
    medir("compartir_linkedin");
    window.open(`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(enlacePropio)}`, "_blank", "noopener");
  });
  $("#compartir-copiar").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(`${textoCompartir()} ${enlacePropio}`); toast("Enlace copiado"); } catch { toast(enlacePropio); }
    medir("enlace_copiado");
  });
  cargarReferidos();
}
