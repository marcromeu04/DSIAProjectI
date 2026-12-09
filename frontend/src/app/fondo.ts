/* Fondo de toda la página (?hero=…; ver fondos.html): «rayos» es propio y el resto son efectos de taste-skill
   (MIT, en public/fx). Movimiento: siempre en marcha, sin botón (el fondo es parte de la marca).
   Este módulo es el dueño de `estado.quieto` y del control del efecto de fondo. */
import { heroPorId } from "../ui/heroes";
import { estado, params } from "./estado";

let fondoCtrl: { pause(): void; resume(): void } | null = null;

/** Monta el fondo, siempre en movimiento (sin botón de pausa). Va lo primero: el resto lee `estado.quieto`. */
export function prepararFondo() {
  document.documentElement.dataset.estilo = "electrico";
  estado.quieto = false;
  montarFondo();
}

async function montarFondo() {
  const hero = heroPorId(params.get("hero"));
  const el = document.getElementById("fondo");
  if (!el || params.get("fondo") === "0") return;
  try {
    const { default: fx } = await import(/* @vite-ignore */ `${import.meta.env.BASE_URL}fx/fx.js`);
    fx.config.timeScale = hero.tiempo ?? 3.5;
    fx.config.ignoreReduced = true;
    fondoCtrl = await fx.mount(el, hero.fx, { seed: 7, palette: hero.paleta, params: hero.params });
    seguirRaton(el);
  } catch (e) { console.warn("Sin fondo animado:", e); }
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
