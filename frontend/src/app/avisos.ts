/** Lo que la página devuelve a la persona al hacer algo: el aviso flotante (toast), el anuncio para lectores
 *  de pantalla, las cifras que cuentan hasta su valor y el sonido. Respetan la pausa de movimiento. */
import { fmt } from "../ui/formato";
import { crearSonido } from "../ui/sonido";
import { $ } from "./dom";
import { estado } from "./estado";

export const reducido = () => estado.quieto;
export const sonido = crearSonido();

/* ---------------- Pequeñas recompensas ---------------- */
let toastT: number | undefined;
export function toast(texto: string) {
  const t = $("#toast");
  t.textContent = texto; t.hidden = false;
  t.classList.remove("sale"); void t.offsetWidth; t.classList.add("sale");
  window.clearTimeout(toastT);
  toastT = window.setTimeout(() => { t.hidden = true; }, 2600);
}
let anuncioT: number | undefined;
export function anunciar(texto: string, espera = 700) {
  window.clearTimeout(anuncioT);
  anuncioT = window.setTimeout(() => { const c = $("#anuncio"); if (c.textContent !== texto) c.textContent = texto; }, espera);
}
/** Cuenta de un número a otro (sube y baja sin saltos). */
const cuentas = new WeakMap<HTMLElement, { v: number; raf: number }>();
export function contar(el: HTMLElement, fin: number, dec = 2, formato: (n: number, d: number) => string = fmt.num) {
  const prev = cuentas.get(el) ?? { v: 0, raf: 0 };
  cancelAnimationFrame(prev.raf);
  if (reducido()) { el.textContent = formato(fin, dec); cuentas.set(el, { v: fin, raf: 0 }); return; }
  const desde = prev.v, t0 = performance.now(), dur = 900;
  const estadoCuenta = { v: desde, raf: 0 };
  const paso = (t: number) => {
    const p = Math.min(1, (t - t0) / dur), k = 1 - Math.pow(1 - p, 4);
    estadoCuenta.v = desde + (fin - desde) * k;
    el.textContent = formato(estadoCuenta.v, dec);
    if (p < 1) estadoCuenta.raf = requestAnimationFrame(paso); else estadoCuenta.v = fin;
  };
  estadoCuenta.raf = requestAnimationFrame(paso);
  cuentas.set(el, estadoCuenta);
}

/** Sonido activo por defecto, sin botón: arranca con el primer gesto si el navegador lo bloquea. */
export function iniciarSonido() {
  sonido.encender();
  const primerGesto = () => {
    for (const ev of ["pointerdown", "keydown", "touchend"]) window.removeEventListener(ev, primerGesto);
    sonido.reanudar();
  };
  for (const ev of ["pointerdown", "keydown", "touchend"]) window.addEventListener(ev, primerGesto);
}
