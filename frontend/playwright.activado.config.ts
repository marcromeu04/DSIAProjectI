import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/* El mismo producto con todo lo que hoy está apagado ENCENDIDO (leads, recompensa, «una firma» y Datadis
 * simulado), en puertos propios. Así se prueba antes de activarlo en circuito.m2solvex.com. */
const RAIZ = join(import.meta.dirname, "..");
const PUERTO_API = 5521, PUERTO_WEB = 4321;
const API = `http://localhost:${PUERTO_API}`, WEB = `http://localhost:${PUERTO_WEB}`;
// La config se evalúa también en cada worker: la carpeta se crea una vez y se hereda por el entorno
const ENCARGOS = process.env.E2E_ENCARGOS ?? mkdtempSync(join(tmpdir(), "circuito-encargos-"));
process.env.E2E_API = API;
process.env.E2E_ADMIN = "clave-e2e-solo-pruebas";
process.env.E2E_ENCARGOS = ENCARGOS;

/** $PYTHON, el .venv del checkout principal (en local) o `python` (en el CI, donde setup-python lo deja en el PATH). */
function python(): string {
  if (process.env.PYTHON) return process.env.PYTHON;
  const local = join(process.env.HOME ?? "", "Proyectos/DSIAProjectI/.venv/bin/python");
  return existsSync(local) ? local : "python";
}

export default defineConfig({
  testDir: "./e2e",
  testMatch: /activado\.e2e\.ts$/,
  outputDir: "./e2e-resultados-activado",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  reporter: [["list"]],
  use: { baseURL: WEB, reducedMotion: "reduce", acceptDownloads: true, screenshot: "only-on-failure",
    ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, launchOptions: { args: ["--disable-3d-apis"] } },
  webServer: [
    {
      command: `${python()} -m uvicorn api.main:app --port ${PUERTO_API}`,
      cwd: RAIZ,
      env: { AI_MODE: "mock", CORS_ORIGINS: WEB, REFERIDOS_DB: ":memory:", LEADS_ACTIVOS: "1", ADMIN_TOKEN: process.env.E2E_ADMIN!,
        DATADIS_ACTIVO: "1", DATADIS_MODE: "mock", ENCARGOS_DIR: ENCARGOS, PYTHONUNBUFFERED: "1" },
      url: `${API}/health`, reuseExistingServer: false, timeout: 120_000,
    },
    {
      command: `npx vite build --outDir dist-activado && npx vite preview --outDir dist-activado --port ${PUERTO_WEB} --strictPort`,
      cwd: join(RAIZ, "frontend"),
      env: { VITE_API_URL: API, VITE_LEADS: "1", VITE_UNA_FIRMA: "1", VITE_TITULAR: "Titular de Prueba", VITE_RECOMPENSA: "50 € para ti y 50 € para la pyme que invitas" },
      url: WEB, reuseExistingServer: false, timeout: 180_000,
    },
  ],
});
