/** Hero: dos caminos, subir la tuya o ver un ejemplo. También el botón de movimiento, la aparición de cada
 *  paso al llegar a la pantalla y el enlace a «cómo calculamos». */
import { reducido } from "./avisos";
import { $ } from "./dom";
import { cargarEjemplo } from "./factura";
import { iniciarBotonMovimiento } from "./fondo";
import { medir } from "./servicio";
import { subir } from "./subida";

const irA = (sel: string) => $(sel).scrollIntoView({ behavior: reducido() ? "auto" : "smooth", block: sel === "#resultado" ? "center" : "start" });

export function iniciarHero() {
  for (const id of ["#archivo-hero", "#archivo-cierre"]) {
    const input = $<HTMLInputElement>(id);
    input.addEventListener("click", () => medir("hero_subir", true));
    input.addEventListener("change", () => { medir("hero_subir", true); irA("#factura"); subir([...(input.files ?? [])]); input.value = ""; });
  }
  iniciarBotonMovimiento();
  // Cada paso aparece cuando llega a la pantalla (con el movimiento en pausa, ya está ahí)
  const io = new IntersectionObserver((es) => {
    for (const e of es) if (e.isIntersecting) { e.target.classList.add("visto"); io.unobserve(e.target); }
  }, { threshold: 0.12, rootMargin: "0px 0px -8% 0px" });
  document.querySelectorAll(".revela").forEach((el) => io.observe(el));
  $("#btn-ejemplo").addEventListener("click", () => { medir("hero_ejemplo"); cargarEjemplo("frio"); irA("#resultado"); });
  $("#enlace-calculo").addEventListener("click", (e) => {
    e.preventDefault();
    const d = $<HTMLDetailsElement>("#como-calculamos"); d.open = true; medir("calculo_visto", true);
    d.scrollIntoView({ behavior: reducido() ? "auto" : "smooth", block: "center" });
  });
  $("#como-calculamos").addEventListener("toggle", (e) => { if ((e.target as HTMLDetailsElement).open) medir("calculo_visto", true); });
  new IntersectionObserver((es, io) => { if (es.some((e) => e.isIntersecting)) { medir("herramienta_vista", true); io.disconnect(); } }, { threshold: 0.35 }).observe($("#factura"));
}
