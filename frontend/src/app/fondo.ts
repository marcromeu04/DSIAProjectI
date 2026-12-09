/* Fondo de toda la página (?hero=…; ver fondos.html): «rayos» es propio y el resto son efectos de taste-skill
   (MIT, en public/fx). Movimiento: arranca quieto si el sistema pide reducirlo (GNOME con las animaciones
   apagadas, por ejemplo) y el botón ▶/❚❚ lo cambia; la elección se recuerda.
   Este módulo es el dueño de `estado.quieto` y del control del efecto de fondo. */
import { heroPorId } from "../ui/heroes";
import { $ } from "./dom";
import { estado, params } from "./estado";

const CLAVE_MOV = "circuito:movimiento";
let fondoCtrl: { pause(): void; resume(): void } | null = null;
let fxConfig: { ignoreReduced?: boolean; timeScale?: number } | null = null;

/** Decide si se arranca quieto y monta el fondo. Va lo primero: el resto de la página lee `estado.quieto`. */
export function prepararFondo() {
  document.documentElement.dataset.estilo = "electrico";
  const movGuardado = (() => { try { return localStorage.getItem(CLAVE_MOV); } catch { return null; } })();
  estado.quieto = params.get("mov") === "1" ? false : movGuardado ? movGuardado === "off" : matchMedia("(prefers-reduced-motion: reduce)").matches;
  document.documentElement.classList.toggle("quieto", estado.quieto);
  montarFondo();
}

async function montarFondo() {
  const hero = heroPorId(params.get("hero"));
  const el = document.getElementById("fondo");
  if (!el || params.get("fondo") === "0") return;
  try {
    const { default: fx } = await import(/* @vite-ignore */ `${import.meta.env.BASE_URL}fx/fx.js`);
    fxConfig = fx.config;
    fx.config.timeScale = hero.tiempo ?? 3.5;
    fx.config.ignoreReduced = !estado.quieto;
    fondoCtrl = await fx.mount(el, hero.fx, { seed: 7, palette: hero.paleta, params: hero.params });
    if (estado.quieto) fondoCtrl?.pause();
    seguirRaton(el);
  } catch (e) { console.warn("Sin fondo animado:", e); }
}

function ponerMovimiento(activo: boolean) {
  estado.quieto = !activo;
  document.documentElement.classList.toggle("quieto", estado.quieto);
  if (fxConfig) fxConfig.ignoreReduced = activo;
  if (activo) fondoCtrl?.resume(); else fondoCtrl?.pause();
  const b = document.getElementById("btn-movimiento")!;
  b.setAttribute("aria-pressed", String(activo));
  b.setAttribute("aria-label", activo ? "Pausar el fondo" : "Poner el fondo en movimiento");
  try { localStorage.setItem(CLAVE_MOV, activo ? "on" : "off"); } catch { /* sin almacenamiento */ }
}

/** El botón ▶/❚❚ del hero. */
export function iniciarBotonMovimiento() {
  const btnMov = $("#btn-movimiento");
  btnMov.setAttribute("aria-pressed", String(!estado.quieto));
  btnMov.setAttribute("aria-label", estado.quieto ? "Poner el fondo en movimiento" : "Pausar el fondo");
  btnMov.addEventListener("click", () => ponerMovimiento(estado.quieto));
}

/** Deja descansar el fondo mientras otra parte necesita la CPU (si ya está en pausa, no hace nada). */
export function descansarFondo(descansa: boolean) {
  if (estado.quieto) return;
  if (descansa) fondoCtrl?.pause(); else fondoCtrl?.resume();
}

/** El fondo se desplaza un poco con el ratón, salvo con el movimiento en pausa. */
function seguirRaton(el: HTMLElement) {
  let x = 0, y = 0, tx = 0, ty = 0, raf = 0;
  const paso = () => {
    x += (tx - x) * 0.06; y += (ty - y) * 0.06;
    el.style.translate = `${(-x * 28).toFixed(2)}px ${(-y * 20).toFixed(2)}px`;
    raf = Math.abs(tx - x) + Math.abs(ty - y) > 0.001 ? requestAnimationFrame(paso) : 0;
  };
  addEventListener("pointermove", (e) => {
    if (estado.quieto) return;
    tx = e.clientX / innerWidth - 0.5; ty = e.clientY / innerHeight - 0.5;
    if (!raf) raf = requestAnimationFrame(paso);
  }, { passive: true });
}
