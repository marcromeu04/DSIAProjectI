/** Paso 04 · Firmar y poner en marcha, todo en el navegador: los datos del titular, qué cartas preparar, la
 *  firma con el dedo, el PDF (descargar o enviar) y, con VITE_UNA_FIRMA=1, «una firma» (Datadis + encargo +
 *  cartas, y el titular del servicio lo gestiona). */
import type { ApiError } from "../api/client";
import { crearPad, documentos, documentosEncargo, generarPdf, validarCups, validarNif, type DatosFirma } from "../ui/firma";
import { fmt } from "../ui/formato";
import { sonido, toast } from "./avisos";
import { $, $$ } from "./dom";
import { estado } from "./estado";
import { descansarFondo } from "./fondo";
import { api, invitadoPor, medir } from "./servicio";

const formFirma = () => $<HTMLFormElement>("#form-firma");
/** El lienzo de la firma; se crea en `iniciarFirma`, antes de que pueda llegar ningún resultado. */
let pad: ReturnType<typeof crearPad>;
/** Campos que la persona ya ha visitado: solo en esos se enseña el error de validación. */
const tocado = new Set<string>();

function datosFirma(): DatosFirma {
  const d = new FormData(formFirma());
  const v = (k: string) => String(d.get(k) ?? "");
  return { titular: v("titular"), nif: v("nif"), cups: v("cups"), direccion: v("direccion"), comercializadora: v("comercializadora"), email: v("email") };
}
function docsElegidos(d: DatosFirma) {
  const { ultimo, conjunto } = estado;
  if (!ultimo) return [];
  // Con varias facturas, la carta usa el pico del año (la potencia solo se cambia una vez cada 12 meses)
  const r = conjunto ? { ...ultimo.r, potencia_optima_kw: conjunto.potencia_optima_kw, ahorro_potencia_eur: conjunto.ahorro_potencia_anual_eur } : ultimo.r;
  const anual = conjunto ? { facturas: conjunto.facturas, dias: conjunto.dias_cubiertos, pico: conjunto.maximetro_max_kw, mes: conjunto.mes_del_pico } : undefined;
  return documentos(d, r, ultimo.f, estado.resumen?.reglas.reactiva_limite, anual)
    .filter((x) => $<HTMLInputElement>(`#doc-${x.clave}`).checked);
}
function faltas(d: DatosFirma): string[] {
  const f: string[] = [];
  if (!estado.ultimo) f.push("calcula primero tu ahorro (paso 02)");
  if (!docsElegidos(d).length) f.push("elige al menos un documento");
  if (!d.titular.trim()) f.push("el titular");
  if (validarNif(d.nif)) f.push("un NIF o CIF válido");
  if (validarCups(d.cups)) f.push("un CUPS válido");
  if (!d.direccion.trim()) f.push("la dirección");
  if (pad.vacio()) f.push("tu firma");
  const provisional = !estado.conjunto?.suficiente && docsElegidos(d).some((x) => x.clave === "potencia");
  $("#provisional-fila").hidden = !provisional;
  if (provisional && !$<HTMLInputElement>("#acepto-provisional").checked) f.push("confirmar que la potencia es provisional (menos de 12 meses de facturas)");
  if (!$<HTMLInputElement>("#acepto").checked) f.push("confirmar los datos y aceptar los términos");
  return f;
}

/** Repinta el paso 04 con el último cálculo y lo que lleva rellenado. Lo llaman también el resultado y la subida. */
export function actualizarFirma() {
  const d = datosFirma();
  if (estado.ultimo) {
    const { r } = estado.ultimo;
    $("#doc-potencia-detalle").textContent = r.ahorro_potencia_eur > 0 ? `para bajar la potencia de ${fmt.num(r.potencia_contratada_kw)} a ${fmt.num(r.potencia_optima_kw)} kW` : "tu potencia ya está bien ajustada";
    $("#doc-potencia-eur").textContent = r.ahorro_potencia_eur > 0 ? fmt.eur(r.ahorro_potencia_eur) : "";
    $("#doc-reactiva-eur").textContent = r.penalizacion_reactiva_eur > 0 ? fmt.eur(r.penalizacion_reactiva_eur) : "";
    for (const [k, eur] of [["potencia", r.ahorro_potencia_eur], ["reactiva", r.penalizacion_reactiva_eur]] as const) {
      const c = $<HTMLInputElement>(`#doc-${k}`); c.disabled = eur <= 0; if (eur <= 0) c.checked = false;
      c.closest(".doc")!.classList.toggle("nada", eur <= 0);
    }
  }
  const docs = docsElegidos(d);
  $("#vista-previa").textContent = docs.length ? docs.map((x) => x.texto).join("\n\n— — —\n\n") : "Elige un documento para ver cómo queda.";
  const form = formFirma();
  for (const [campo, fn] of [["nif", validarNif], ["cups", validarCups]] as const) {
    const msg = tocado.has(campo) ? fn((d as unknown as Record<string, string>)[campo]) : null;
    $(`#${campo}-msg`).textContent = msg ?? "";
    form.elements.namedItem(campo) instanceof HTMLInputElement && (form.elements.namedItem(campo) as HTMLInputElement).setAttribute("aria-invalid", String(!!msg));
  }
  const f = faltas(d);
  for (const id of ["#btn-firmar", "#btn-enviar"]) $<HTMLButtonElement>(id).disabled = f.length > 0;
  // La lista de lo que falta solo aparece cuando la persona ya ha empezado a rellenar: antes, es ruido
  const empezado = tocado.size > 0 || !pad.vacio();
  $("#firma-falta").textContent = !empezado ? "" : f.length ? `Te falta: ${f.join(", ")}.` : "Listo para firmar.";
  actualizarUnaFirma();
}
async function firmar(): Promise<{ blob: Blob; nombre: string; docs: ReturnType<typeof docsElegidos> } | null> {
  const d = datosFirma();
  if (faltas(d).length) return null;
  const docs = docsElegidos(d);
  const blob = await generarPdf(docs, pad.png(), d);
  medir("firmado");
  return { blob, nombre: `circuito-solicitudes-${new Date().toISOString().slice(0, 10)}.pdf`, docs };
}
function descargar(blob: Blob, nombre: string) {
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: nombre });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/* ---------------- «Una firma»: Datadis + encargo + cartas, y el titular lo gestiona (VITE_UNA_FIRMA=1) ---------------- */
const TITULAR = (import.meta.env.VITE_TITULAR as string | undefined) || "Circuito";
const contactoValido = (v: string) => /^([^@\s]+@[^@\s]+\.[^@\s]+|\+?[0-9 ]{9,15})$/.test(v.trim());
function actualizarUnaFirma() {
  const caja = document.getElementById("una-firma");
  if (!caja || caja.hidden) return;
  const d = datosFirma();
  const conDatadis = $<HTMLInputElement>("#autorizo-datadis").checked;
  // Con Datadis la potencia sale de 12 meses oficiales: la casilla de «provisional» no hace falta
  const base = faltas(d).filter((x) => !(conDatadis && x.startsWith("confirmar que la potencia es provisional")));
  const ok = base.length === 0 && $<HTMLInputElement>("#encargo-gestion").checked && contactoValido($<HTMLInputElement>("#una-contacto").value);
  $<HTMLButtonElement>("#btn-una-firma").disabled = !ok;
}
function aBase64(blob: Blob): Promise<string> {
  return new Promise((ok, mal) => {
    const lector = new FileReader();
    lector.onload = () => ok(String(lector.result).split(",")[1] ?? "");
    lector.onerror = () => mal(new Error("No se ha podido preparar el PDF"));
    lector.readAsDataURL(blob);
  });
}
async function unaFirma() {
  const estadoEnvio = $("#una-estado"), boton = $<HTMLButtonElement>("#btn-una-firma");
  const d = datosFirma();
  boton.disabled = true;
  try {
    if ($<HTMLInputElement>("#autorizo-datadis").checked) {
      estadoEnvio.textContent = "Consultando tus datos oficiales en Datadis (12 meses)…";
      const oficial = await api.datadisAuditar(d.cups, d.nif).catch((err: ApiError) => {
        // Con datos reales, la consulta la hace el titular del servicio tras revisar tu autorización firmada
        if (err.status === 403) return null;
        throw err;
      });
      if (oficial) {
        estado.conjunto = oficial;
        $("#anual").hidden = false;
        $("#anual").textContent = `Datos oficiales de Datadis, ${oficial.facturas} meses: tu pico del año fue de ${fmt.num(oficial.maximetro_max_kw, 1)} kW, así que la potencia recomendada es ${fmt.num(oficial.potencia_optima_kw)} kW. Ahorro anual: ${fmt.eur(oficial.ahorro_potencia_anual_eur)} de potencia y ${fmt.eur(oficial.penalizacion_reactiva_anual_eur)} de reactiva.`;
        $("#aviso-una").hidden = true;
        actualizarFirma();
      }
    }
    estadoEnvio.textContent = "Preparando y firmando los documentos…";
    const cartas = docsElegidos(d);
    const extra = documentosEncargo(d, TITULAR, { datadis: $<HTMLInputElement>("#autorizo-datadis").checked, encargo: true, cartas: cartas.map((c) => c.titulo) });
    const pdf = await generarPdf([...extra, ...cartas], pad.png(), d);
    const conjunto = estado.conjunto;
    const anual = conjunto ? conjunto.ahorro_potencia_anual_eur + conjunto.penalizacion_reactiva_anual_eur : undefined;
    await api.encargo({ nombre: d.titular, contacto: $<HTMLInputElement>("#una-contacto").value.trim(), cups: d.cups, ahorro_anual_eur: anual,
      pdf_base64: await aBase64(pdf), ref: invitadoPor, consentimiento: true });
    medir("firmado");
    estadoEnvio.textContent = estado.conjunto?.suficiente
      ? `Hecho. ${TITULAR} se encarga y te avisará en cuanto esté tramitado.`
      : `Hecho. ${TITULAR} revisará tu autorización, comprobará tus 12 meses en Datadis y te enviará el resultado antes de tramitar nada.`;
    sonido.lectura(true);
    toast("Firmado: nos ocupamos nosotros");
  } catch (e) {
    estadoEnvio.textContent = (e as Error).message || "No se ha podido enviar. Inténtalo de nuevo.";
    boton.disabled = false;
  }
}

function abrirPapeles() {
  $("#firma-cuerpo").hidden = false;
  $("#btn-preparar").hidden = true;
  medir("firma_abierta", true);
}

async function enviarPorCorreo() {
  const r = await firmar(); if (!r) return;
  const archivo = new File([r.blob], r.nombre, { type: "application/pdf" });
  try {
    if (navigator.canShare?.({ files: [archivo] })) {
      await navigator.share({ files: [archivo], title: r.docs[0].titulo, text: r.docs.map((x) => x.titulo).join(" · ") });
      medir("documento_enviado"); toast("Enviado"); return;
    }
  } catch { return; /* cancelado */ }
  // En escritorio: se descarga el PDF y se abre un correo con el texto, para adjuntarlo
  descargar(r.blob, r.nombre);
  const d = datosFirma();
  const asunto = encodeURIComponent(r.docs[0].titulo);
  const cuerpo = encodeURIComponent(`${r.docs[0].texto}\n\n(Adjunto el PDF firmado.)`);
  location.href = `mailto:?subject=${asunto}&body=${cuerpo}${d.email ? `&cc=${encodeURIComponent(d.email)}` : ""}`;
  medir("documento_enviado"); toast("PDF descargado: adjúntalo al correo");
}

export function iniciarFirma() {
  pad = crearPad($<HTMLCanvasElement>("#pad"), () => actualizarFirma());
  const form = formFirma();
  $("#btn-preparar").addEventListener("click", () => { abrirPapeles(); ($("#form-firma [name=titular]") as HTMLInputElement).focus(); });
  $("#btn-ponlo").addEventListener("click", () => abrirPapeles());
  if (import.meta.env.VITE_UNA_FIRMA === "1") {
    $("#una-firma").hidden = false;
    document.querySelectorAll(".titular-nombre").forEach((b) => { b.textContent = TITULAR; });
    $$("#autorizo-datadis, #encargo-gestion").forEach((c) => c.addEventListener("change", () => actualizarFirma()));
    $("#una-contacto").addEventListener("input", actualizarUnaFirma);
    $("#btn-una-firma").addEventListener("click", unaFirma);
  }
  form.addEventListener("input", actualizarFirma);
  form.addEventListener("focusout", (e) => { const n = (e.target as HTMLInputElement).name; if (n) { tocado.add(n); actualizarFirma(); } });
  $$("#doc-potencia, #doc-reactiva, #acepto, #acepto-provisional").forEach((c) => c.addEventListener("change", actualizarFirma));
  $("#pad-borrar").addEventListener("click", () => pad.limpiar());
  $("#btn-firmar").addEventListener("click", async () => {
    const r = await firmar(); if (!r) return;
    descargar(r.blob, r.nombre); medir("documento_descargado"); sonido.lectura(true);
    toast("Firmado. El PDF está en tus descargas");
  });
  $("#btn-enviar").addEventListener("click", enviarPorCorreo);
  new IntersectionObserver((es, io) => { if (es.some((e) => e.isIntersecting)) { medir("firma_abierta", true); io.disconnect(); } }, { threshold: 0.3 }).observe($("#firma"));
  // Mientras se rellena y se firma, el fondo descansa: menos batería y la CPU libre para el PDF
  new IntersectionObserver((es) => descansarFondo(es.some((e) => e.isIntersecting)), { threshold: 0.25 }).observe($("#firma .tarjeta"));
  actualizarFirma();
}
