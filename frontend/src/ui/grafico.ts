import type { Forecast } from "../api/types";

/** Barras de las 24 horas de mañana en canvas 2D. Las más baratas en ámbar; la elegida, en tinta. */
export function crearGrafico(canvas: HTMLCanvasElement) {
  const g = canvas.getContext("2d")!;
  let datos: Forecast | null = null;
  let elegida = -1;
  let anim = 1; // 0 → 1 la primera vez que llegan datos
  const reducido = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const css = (v: string) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();

  function pintar() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);
    const etiquetas = 18, alto = h - etiquetas;
    const n = 24, hueco = Math.max(2, w * 0.008), ancho = (w - hueco * (n - 1)) / n;
    const precios = datos?.horas.map((x) => x.precio_eur_mwh) ?? Array(n).fill(1);
    const max = Math.max(...precios, 1), min = Math.min(...precios, 0);
    const baratas = new Set(datos?.mejores_horas ?? []);
    const cBase = css("--barra"), cBarata = css("--ambar"), cTinta = css("--tinta"), cTexto = css("--texto-3");
    g.font = `500 11px ${css("--f-texto") || "sans-serif"}`;
    g.textAlign = "center"; g.textBaseline = "bottom";
    for (let i = 0; i < n; i++) {
      const p = precios[i] ?? 0;
      const k = datos ? 0.12 + 0.88 * ((p - min) / (max - min || 1)) : 0.25;
      const bh = Math.max(4, alto * k * anim);
      const x = i * (ancho + hueco), y = alto - bh;
      const hora = datos?.horas[i]?.hora;
      g.fillStyle = i === elegida ? cTinta : hora && baratas.has(hora) ? cBarata : cBase;
      const r = Math.min(6, ancho / 2);
      g.beginPath(); g.roundRect(x, y, ancho, bh, [r, r, 2, 2]); g.fill();
      if (i % 3 === 0) { g.fillStyle = cTexto; g.textAlign = i === 0 ? "left" : "center"; g.fillText(String(i).padStart(2, "0"), i === 0 ? x : x + ancho / 2, h); }
    }
  }

  new ResizeObserver(pintar).observe(canvas);
  return {
    datos(f: Forecast) {
      datos = f;
      if (reducido) { anim = 1; pintar(); return; }
      const t0 = performance.now();
      const paso = (t: number) => {
        const p = Math.min(1, (t - t0) / 700);
        anim = 1 - Math.pow(1 - p, 3);
        pintar();
        if (p < 1) requestAnimationFrame(paso);
      };
      requestAnimationFrame(paso);
    },
    elegir(i: number) { elegida = i; pintar(); },
  };
}
