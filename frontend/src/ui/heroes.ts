/** Los fondos de la página, todos en la paleta de la marca: azul eléctrico y ámbar sobre azul noche.
 *  «rayos» es propio (public/fx/rayos); el resto son efectos de taste-skill (MIT, public/fx) afinados.
 *  calmX/calmY dejan tranquila la zona del titular. `tiempo` acelera el reloj del efecto. */
export interface Hero {
  id: string;
  nombre: string;
  idea: string;
  fx: string;
  paleta: { bg: string; surface: string; ink: string; muted: string; accent: string; accentInk: string };
  params: Record<string, number>;
  tiempo?: number;
}

const NOCHE = "#04060D", AZUL = "#2F74FF", AZUL_HONDO = "#0E2466", AMBAR = "#FFB800", HIELO = "#E3ECFF", NIEBLA = "#8D99BA";
const azul = { bg: NOCHE, surface: AZUL_HONDO, ink: HIELO, muted: NIEBLA, accent: AZUL, accentInk: NOCHE };
const ambar = { bg: NOCHE, surface: AZUL_HONDO, ink: HIELO, muted: NIEBLA, accent: AMBAR, accentInk: NOCHE };
const texto = { calm: 0.7, calmX: 0.5, calmY: 0.55 };   // el titular va centrado

export const HEROES: Hero[] = [
  { id: "rayos", nombre: "Rayos", idea: "Plasma eléctrico y descargas de rayo con chispas ámbar (efecto propio)", fx: "rayos",
    paleta: { bg: NOCHE, surface: AZUL, ink: HIELO, muted: NIEBLA, accent: AMBAR, accentInk: NOCHE }, params: { ...texto } },
  { id: "tormenta", nombre: "Tormenta", idea: "Más descargas, menos plasma: tormenta seca", fx: "rayos",
    paleta: { bg: "#03040A", surface: "#4A86FF", ink: "#F2F6FF", muted: NIEBLA, accent: AMBAR, accentInk: NOCHE }, params: { ...texto, rate: 1.3, plasma: 0.35, bolts: 1.3, sparks: 0.9 } },
  { id: "plasma", nombre: "Plasma", idea: "Solo los filamentos eléctricos, sin rayos: tranquilo y vivo", fx: "rayos",
    paleta: { bg: NOCHE, surface: AZUL, ink: HIELO, muted: NIEBLA, accent: AMBAR, accentInk: NOCHE }, params: { ...texto, rate: 0, plasma: 1.3, speed: 1.6, sparks: 0.4 } },
  { id: "circuito", nombre: "Circuito", idea: "Pulsos ámbar corriendo por una placa azul", fx: "grid-pulse",
    paleta: { ...ambar, muted: AZUL, ink: "#9DB8FF" }, params: { ...texto, speed: 220, pulses: 10, glow: 1, trace: 0.9, lineOpacity: 0.2 }, tiempo: 0.9 },
  { id: "aurora", nombre: "Aurora", idea: "Cortinas de luz azul eléctrico", fx: "aurora-curtains",
    paleta: { ...azul, accent: "#3D8BFF" }, params: { ...texto, speed: 0.22 }, tiempo: 4 },
  { id: "malla", nombre: "Malla", idea: "Superficie que se pliega en azul con un brillo ámbar", fx: "gradient-mesh",
    paleta: { ...ambar, surface: "#1340C8" }, params: { ...texto, speed: 0.3 }, tiempo: 4 },
  { id: "orbe", nombre: "Orbe", idea: "Una esfera de energía azul girando", fx: "orb-sphere",
    paleta: azul, params: { ...texto, speed: 0.3, orbX: 0.66, orbY: 0.42, size: 0.32 }, tiempo: 5 },
  { id: "corriente", nombre: "Corriente", idea: "Luz eléctrica ondulando como agua", fx: "caustics",
    paleta: { ...azul, accent: "#4D8DFF", surface: "#0A1A48" }, params: { ...texto, speed: 0.6 }, tiempo: 3 },
  { id: "foco", nombre: "Foco", idea: "Haces de luz ámbar cayendo sobre azul noche", fx: "god-rays",
    paleta: { ...ambar, accent: "#FFC233" }, params: { ...texto, speed: 0.4, originX: 0.72 }, tiempo: 4 },
  { id: "red", nombre: "Red", idea: "Terreno de puntos azules que respira, como una red eléctrica", fx: "dot-terrain",
    paleta: azul, params: { ...texto, speed: 0.4 }, tiempo: 5 },
  { id: "seda", nombre: "Seda", idea: "Pliegues de satén azul con brillo frío", fx: "silk-folds",
    paleta: { ...azul, surface: "#0E1F55" }, params: { ...texto, speed: 0.3 }, tiempo: 4 },
  { id: "lamas", nombre: "Lamas", idea: "Barras de luz ámbar que respiran sobre azul", fx: "soft-light-bars",
    paleta: ambar, params: { ...texto, speed: 1.3, breathe: 0.9, glow: 1.2 }, tiempo: 2 },
  { id: "destello", nombre: "Destello", idea: "Fuga de luz azul eléctrico, como un flash", fx: "film-light-leak",
    paleta: azul, params: { ...texto, breathe: 6 }, tiempo: 3 },
  { id: "relieve", nombre: "Relieve", idea: "Curvas de nivel ámbar sobre azul hondo", fx: "contour-lines",
    paleta: { ...ambar, surface: "#0E1F55" }, params: { ...texto, speed: 0.2 }, tiempo: 10 },
  { id: "senal", nombre: "Señal", idea: "Mapa de caracteres que late en ámbar, como el vídeo del tuit", fx: "ascii-shade",
    paleta: { ...ambar, surface: AZUL }, params: { ...texto, calm: 0.6, speed: 0.5, source: 0, fill: 0.95, scale: 0.85, accent: 0.2, cell: 12 }, tiempo: 9 },
  { id: "billete", nombre: "Billete", idea: "Grabado de billete azul con hilo ámbar", fx: "line-engraving",
    paleta: { ...ambar, ink: "#9DB8FF" }, params: { ...texto, drift: 0.2, size: 0.85 }, tiempo: 3 },
];

/** Sin ?hero=, el fondo es «circuito»: pulsos por la rejilla, despacio. */
export const heroPorId = (id: string | null) => HEROES.find((h) => h.id === id) ?? HEROES.find((h) => h.id === "circuito")!;
