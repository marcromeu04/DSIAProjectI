import { defineConfig } from "vite";

// En local, /api se reenvía a la API (uvicorn api.main:app --port 5500): así no hace falta CORS.
// En producción (Render Static Site) la URL de la API llega en VITE_API_URL al hacer el build.
// Publicada con `vite preview` detrás de un túnel (circuito.m2solvex.com), el mismo proxy sirve /api.
const proxy = {
  "/api": {
    target: process.env.API_PROXY_TARGET ?? "http://localhost:5500",
    changeOrigin: true,
    rewrite: (p: string) => p.replace(/^\/api/, ""),
    // Métricas de Prometheus y lectura de leads: solo desde la máquina (hacia fuera, 404)
    bypass: (req: { url?: string }) => (/^\/api\/(metrics|admin)/.test(req.url ?? "") ? false : undefined),
  },
};

export default defineConfig({
  server: { port: 5173, proxy },
  preview: { proxy, allowedHosts: (process.env.PREVIEW_HOSTS ?? "").split(",").filter(Boolean) },
  build: { target: "es2022", chunkSizeWarningLimit: 900 },
  test: { environment: "node" },
} as never);
