import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { defineConfig, devices } from "@playwright/test";

/* Paso UI7 del handoff: el test que ejecuta la página de verdad.
 *
 * Levanta dos servidores y los apaga al terminar:
 *   1) la API (FastAPI) en modo mock, con el modelo y los precios del repositorio;
 *   2) el build del frontend servido con `vite preview`, con VITE_API_URL apuntando a la API,
 *      igual que en Render (la URL se fija al compilar, no hay proxy de Vite en producción).
 *
 * Usa puertos propios, distintos de los de trabajo (5500 la API y 5173 Vite), para no chocar con
 * lo que tengas abierto a mano.
 */

const RAIZ = join(import.meta.dirname, "..");
const PUERTO_API = 5511;
const PUERTO_WEB = 4311;
const API = `http://localhost:${PUERTO_API}`;
const WEB = `http://localhost:${PUERTO_WEB}`;
/** Quita WebGL al navegador: el fondo del hero cae en su imagen CSS. */
const SIN_WEBGL = ["--disable-3d-apis"];

// El test le pide a la API lo mismo que le pide la web, para comparar lo que sale en pantalla.
process.env.E2E_API = API;

/** Intérprete de Python con las dependencias de la API: `$PYTHON`, el `.venv` de esta copia, el del
 *  checkout principal (esta copia es un git worktree y el entorno vive junto al original) o `python`,
 *  que es el caso del CI, donde `setup-python` ya lo deja en el PATH. */
function buscarPython(): string {
  if (process.env.PYTHON) return process.env.PYTHON;
  const raices = [RAIZ];
  try {
    const comun = execFileSync("git", ["-C", RAIZ, "rev-parse", "--path-format=absolute", "--git-common-dir"], { encoding: "utf8" });
    raices.push(dirname(comun.trim()));
  } catch {
    /* sin git: queda `python` */
  }
  return raices.map((r) => join(r, ".venv/bin/python")).find(existsSync) ?? "python";
}

export default defineConfig({
  testDir: "./e2e",
  // Los ficheros acaban en `.e2e.ts`, no en `.test.ts`: así `vitest run` no intenta ejecutarlos.
  testMatch: /.*\.e2e\.ts$/,
  outputDir: "./e2e-resultados",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  workers: 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["list"], ["html", { outputFolder: "e2e-informe", open: "never" }]]
    : [["list"]],
  use: {
    baseURL: WEB,
    // «Reducir movimiento» lo decide el test, no el escritorio de quien lo ejecuta. Activado, la entrada
    // del hero y el scroll suave no animan, así que el test pincha donde pincha un visitante.
    reducedMotion: "reduce",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },
  projects: [
    // El embudo en los dos tamaños, sin WebGL: el fondo cae en su imagen CSS y la página responde al
    // instante (con WebGL por software este navegador va a ~1 fotograma por segundo).
    {
      name: "escritorio",
      testMatch: /embudo\.e2e\.ts$/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 }, acceptDownloads: true, launchOptions: { args: SIN_WEBGL } },
    },
    {
      name: "movil",
      testMatch: /embudo\.e2e\.ts$/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, acceptDownloads: true, launchOptions: { args: SIN_WEBGL } },
    },
    // Y uno con WebGL y movimiento permitido, solo para el fondo del hero.
    {
      name: "fondo",
      testMatch: /fondo\.e2e\.ts$/,
      timeout: 180_000,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 800 }, reducedMotion: "no-preference",
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] } },
    },
  ],
  webServer: [
    {
      // AI_MODE=mock: /explain redacta sin llamar a Hugging Face, así el test no depende de una API externa.
      command: `${buscarPython()} -m uvicorn api.main:app --port ${PUERTO_API}`,
      cwd: RAIZ,
      env: { AI_MODE: "mock", CORS_ORIGINS: WEB, PYTHONUNBUFFERED: "1", REFERIDOS_DB: ":memory:" },
      url: `${API}/health`,
      reuseExistingServer: false,
      timeout: 120_000,
      stdout: "pipe",
      stderr: "pipe",
    },
    {
      // Si el build falla, `preview` no arranca y el test se cae: nunca se prueba un dist viejo.
      command: `npm run build && npm run preview -- --port ${PUERTO_WEB} --strictPort`,
      cwd: join(RAIZ, "frontend"),
      env: { VITE_API_URL: API },
      url: WEB,
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: "pipe",
      stderr: "pipe",
    },
  ],
});
