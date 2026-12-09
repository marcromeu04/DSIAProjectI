// rayos: plasma eléctrico azul con filamentos que se arrastran, descargas de rayo que caen cada pocos
// segundos (núcleo blanco, halo azul, forma nueva en cada descarga) y chispas ámbar. Hecho para
// Circuito sobre el motor de taste-skill (fx.shader). Los colores salen de la paleta: bg, surface
// (azul eléctrico), ink (núcleo) y accent (ámbar).
import { shader, fallbackCSS } from '../fx.js';

const params = {
  speed:   { default: 1,    min: 0,   max: 4,   step: 0.01 }, // velocidad del plasma
  plasma:  { default: 1.0,  min: 0,   max: 1.5, step: 0.01 }, // brillo de los filamentos
  bolts:   { default: 0.9,  min: 0,   max: 1.5, step: 0.01 }, // intensidad de los rayos
  rate:    { default: 0.85, min: 0,   max: 2,   step: 0.01 }, // descargas por segundo (aprox.)
  sparks:  { default: 0.6,  min: 0,   max: 1,   step: 0.01 }, // chispas ámbar
  calm:    { default: 0.7,  min: 0,   max: 1,   step: 0.01 },
  calmX:   { default: 0.22, min: 0,   max: 1,   step: 0.01 },
  calmY:   { default: 0.55, min: 0,   max: 1,   step: 0.01 },
};

const frag = /* glsl */ `
float ridge(vec2 p) { return 1.0 - abs(fx_noise(p) * 2.0 - 1.0); }

float filamentos(vec2 p, float t) {
  vec2 q = p;
  q += 0.35 * vec2(fx_noise(p * 1.3 + vec2(t * 0.30, 0.0)), fx_noise(p * 1.3 + vec2(0.0, -t * 0.27)));
  float f = 0.0, a = 0.55, s = 1.6;
  for (int i = 0; i < 4; i++) {
    f += a * pow(ridge(q * s + vec2(t * 0.15 * float(i + 1), -t * 0.11)), 6.0);
    s *= 2.03; a *= 0.55;
  }
  return f;
}

// un rayo: línea vertical quebrada desde arriba, con ramas; devuelve (núcleo, halo)
vec2 rayo(vec2 p, float x0, float semilla, float largo) {
  float y = p.y;
  float desv = 0.0, amp = 0.16, fr = 2.3;
  for (int i = 0; i < 5; i++) {
    desv += amp * (fx_noise(vec2(y * fr + semilla * 13.1, semilla * 7.7 + float(i) * 3.1)) * 2.0 - 1.0);
    amp *= 0.5; fr *= 2.1;
  }
  float d = abs(p.x - x0 - desv);
  float tramo = smoothstep(0.5 - largo, 0.5 - largo + 0.06, y); // de arriba hacia abajo
  float nucleo = smoothstep(0.004, 0.0, d) * tramo;
  float halo = (0.012 / (d + 0.012)) * tramo;
  // una rama que sale hacia un lado
  float yb = 0.5 - largo * (0.35 + 0.3 * fract(semilla * 3.7));
  float lado = fract(semilla * 5.3) < 0.5 ? -1.0 : 1.0;
  vec2 pr = p - vec2(x0 + desv, yb);
  float db = abs(pr.x - lado * (-pr.y) * 0.6 - 0.05 * (fx_noise(vec2(pr.y * 9.0, semilla)) - 0.5));
  float rama = step(pr.y, 0.0) * smoothstep(-0.22, 0.0, pr.y);
  nucleo += smoothstep(0.003, 0.0, db) * rama * 0.8;
  halo += (0.006 / (db + 0.01)) * rama * 0.6;
  return vec2(nucleo, halo);
}

void main() {
  vec2 uv = fx_uv();
  vec2 p = fx_p();
  float asp = u_res.x / u_res.y;
  float t = u_time * u_speed;

  // fondo: azul noche con una bruma que respira
  float bruma = fx_fbm(p * 1.2 + vec2(t * 0.05, -t * 0.04));
  vec3 col = mix(u_bg, u_bg2, 0.55 * bruma + 0.25 * (1.0 - uv.y));

  // el ratón enciende el plasma a su alrededor
  vec2 m = (u_mouse.xy - 0.5 * u_res) / u_res.y;
  float cerca = u_mouse.z * exp(-dot(p - m, p - m) * 9.0);

  float f = min(filamentos(p, t), 1.1);
  col += u_azul * f * (0.5 + 1.4 * cerca) * u_plasma;

  // horizonte eléctrico: una franja de luz azul y ámbar al fondo de la escena
  float horizonte = exp(-pow((uv.y - 0.92) * 7.0, 2.0));
  col += mix(u_azul, u_ambar, 0.25 + 0.2 * sin(t * 0.3 + p.x * 2.0)) * horizonte * 0.22 * u_plasma;

  // brasas ámbar que suben despacio
  vec2 gb = p * vec2(26.0, 26.0) + vec2(0.0, -t * 1.6);
  vec2 id = floor(gb), fr = fract(gb) - 0.5;
  float hay = step(0.965, fx_hash(id));
  vec2 jit = vec2(fx_hash(id + 3.1), fx_hash(id + 7.7)) - 0.5;
  float brasa = hay * smoothstep(0.12, 0.0, length(fr - jit * 0.6)) * (0.5 + 0.5 * sin(t * 4.0 + fx_hash(id) * 30.0));
  col += u_ambar * brasa * 1.4 * u_sparks;

  // descargas: tres carriles que caen a ritmos distintos; cada descarga tiene su propia forma
  for (int i = 0; i < 3; i++) {
    float fi = float(i);
    float ritmo = u_rate * (0.7 + 0.35 * fi);
    float ciclo = t * 0.25 * ritmo + fi * 0.37;
    float n = floor(ciclo), fase = fract(ciclo);
    float semilla = fx_hash(vec2(n, fi * 11.0));
    float x0 = (0.15 + 0.75 * fx_hash(vec2(n * 1.7, fi + 2.0)) - 0.5) * asp;
    float parpadeo = step(0.35, fx_noise(vec2(t * 40.0, fi * 9.0)));
    float destello = (exp(-fase * 9.0) * (0.55 + 0.45 * parpadeo) + 0.6 * exp(-abs(fase - 0.06) * 45.0)); // golpe, parpadeo y rebote
    vec2 r = rayo(p, x0, semilla, 0.75 + 0.25 * semilla);
    col += (u_nucleo * r.x * 2.2 + u_azul * r.y * 1.1) * destello * u_bolts;
    col += u_azul * 0.12 * destello * u_bolts;            // el cielo se ilumina un instante
    col += u_ambar * r.x * destello * 0.25 * u_sparks;     // brasa ámbar en el núcleo
    float suelo = 0.5 - (0.75 + 0.25 * semilla);             // donde acaba el rayo
    vec2 impacto = p - vec2(x0, suelo);
    col += u_ambar * exp(-dot(impacto, impacto) * 30.0) * destello * 0.9 * u_sparks;
  }

  // zona tranquila para el texto
  float calma = fx_calm(uv, vec2(u_calmX, u_calmY), 0.35 + 0.4 * u_calm) * u_calm;
  col = mix(col, u_bg, calma * 0.85);

  // viñeta
  col *= 1.0 - 0.35 * smoothstep(0.4, 1.1, length((uv - 0.5) * vec2(asp, 1.0)));
  fxColor = vec4(fx_dither(clamp(col, 0.0, 1.0)), 1.0);
}
`;

const rgb = (hex) => { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.replace(/./g, '$&$&') : h, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

export default {
  id: 'rayos',
  name: 'Rayos',
  family: 'light',
  params,
  mount(el, { palette, params: given, seed }) {
    return shader(el, {
      frag,
      schema: params,
      params: given,
      palette,
      seed,
      still: 2.2,
      pointer: 'window',
      uniforms: ({ palette: P }) => {
        const bg = rgb(P.bg);
        return {
          u_bg: bg,
          u_bg2: bg.map((v, i) => Math.min(1, v * 1.6 + [0.0, 0.01, 0.04][i])),
          u_azul: rgb(P.surface),
          u_nucleo: rgb(P.ink),
          u_ambar: rgb(P.accent),
        };
      },
      fallback: ({ palette: P }) => fallbackCSS({ ...P, accent: P.surface }, { at: '75% 20%', tint: 0.5 }),
    });
  },
};
