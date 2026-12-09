/** Asesor de voz, al estilo de los agentes que hacen la demo en vivo: escucha (o lee) la pregunta, responde
 *  en voz alta en dos o tres frases y, mientras habla, le enseña al cliente en la web lo que está diciendo.
 *  La voz la reconoce y la sintetiza el navegador (Web Speech API); las cifras vienen del motor vía API. */
import type { AccionAsesor, AsesorOut } from "../api/types";

/** Un paso del recorrido: lo que dice, lo que enseña y, si hace falta, algo que preparar antes (p. ej. cargar un ejemplo). */
export interface PasoRecorrido { texto: string | (() => string); acciones: AccionAsesor[]; antes?: () => Promise<void> }

interface Opciones {
  preguntar: (pregunta: string) => Promise<AsesorOut>;
  guion?: () => PasoRecorrido[];
  medir: (evento: string, unaVez?: boolean) => void;
  reducido: () => boolean;
}

type Reconocimiento = {
  lang: string; interimResults: boolean; continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null;
  start(): void; stop(): void;
};

export function iniciarAsesor(o: Opciones) {
  const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector<T>(s)!;
  const boton = $<HTMLButtonElement>("#asesor-boton"), panel = $("#asesor"), conv = $("#asesor-conversacion");
  const estado = $("#asesor-estado"), orbe = $("#asesor-orbe"), entrada = $<HTMLInputElement>("#asesor-texto");
  const micro = $<HTMLButtonElement>("#asesor-micro");
  const sintesis: SpeechSynthesis | undefined = "speechSynthesis" in window ? window.speechSynthesis : undefined;
  const SR = (window as unknown as { SpeechRecognition?: new () => Reconocimiento; webkitSpeechRecognition?: new () => Reconocimiento });
  const Clase = SR.SpeechRecognition ?? SR.webkitSpeechRecognition;
  let rec: Reconocimiento | null = null, escuchando = false, saludado = false, turno = 0;

  if (!Clase) { micro.hidden = true; entrada.placeholder = "Escribe tu pregunta"; }

  const voz = () => {
    const voces = sintesis?.getVoices() ?? [];
    return voces.find((v) => v.lang === "es-ES" && /google|natural|neural|mónica|monica|jorge/i.test(v.name))
      ?? voces.find((v) => v.lang === "es-ES") ?? voces.find((v) => v.lang.startsWith("es"));
  };
  /** Habla frase a frase (Chrome corta los textos largos) y avisa cuando empieza cada una, para que la web
   *  enseñe cada cosa justo cuando la nombra. Sin voces en el navegador, simula el ritmo de lectura. */
  function decir(texto: string, alFrase?: (i: number, total: number) => void): Promise<void> {
    const frases = texto.match(/[^.!?]+[.!?]+(\s|$)|[^.!?]+$/g)?.map((f) => f.trim()).filter(Boolean) ?? [texto];
    return new Promise((fin) => {
      let hecho = false;
      const acabar = () => { if (!hecho) { hecho = true; panel.classList.remove("hablando"); fin(); } };
      const simular = () => {
        panel.classList.add("hablando");
        frases.forEach((_f, k) => setTimeout(() => alFrase?.(k, frases.length), frases.slice(0, k).join(" ").split(" ").length * 330));
        setTimeout(acabar, texto.split(" ").length * 330 + 400);
      };
      if (!sintesis || !voz()) return simular();
      sintesis.cancel();
      let empezo = false;
      frases.forEach((f, k) => {
        const u = new SpeechSynthesisUtterance(f);
        u.lang = "es-ES"; u.rate = 1.06; u.pitch = 1;
        const v = voz(); if (v) u.voice = v;
        u.onstart = () => { empezo = true; panel.classList.add("hablando"); alFrase?.(k, frases.length); };
        if (k === frases.length - 1) u.onend = acabar;
        u.onerror = acabar;
        sintesis.speak(u);
      });
      setTimeout(() => { if (!empezo) { sintesis.cancel(); simular(); } }, 1500);
    });
  }

  function burbuja(quien: "tu" | "asesor", texto: string) {
    const p = Object.assign(document.createElement("p"), { className: `burbuja de-${quien}`, textContent: texto });
    conv.append(p); conv.scrollTop = conv.scrollHeight;
    return p;
  }

  /* Cursor del asesor: una flecha que viaja hasta lo que está explicando y hace clic, como en una demo. */
  const cursor = document.createElement("div");
  cursor.className = "cursor-asesor"; cursor.setAttribute("aria-hidden", "true");
  cursor.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24"><path d="M4 2.5 19.5 13l-7 1.2 3.8 7.3-2.6 1.3-3.8-7.3L4 20.4Z" fill="#FFB800" stroke="#04060D" stroke-width="1.4" stroke-linejoin="round"/></svg><span class="cursor-onda"></span>';
  document.body.append(cursor);
  let cursorQuieto: number | undefined;
  const espera = (ms: number) => new Promise((r) => setTimeout(r, o.reducido() ? 0 : ms));
  async function apuntar(el: HTMLElement, clic: boolean) {
    const r = el.getBoundingClientRect();
    const x = Math.min(innerWidth - 40, Math.max(12, r.left + Math.min(r.width * 0.3, 160)));
    const y = Math.min(innerHeight - 40, Math.max(12, r.top + Math.min(r.height / 2, 60)));
    if (!cursor.classList.contains("visible")) {
      const p = orbe.getBoundingClientRect();
      cursor.style.transition = "none";
      cursor.style.transform = `translate(${p.left}px, ${p.top}px)`;
      void cursor.offsetWidth;
      cursor.style.transition = "";
      cursor.classList.add("visible");
    }
    cursor.style.transform = `translate(${x}px, ${y}px)`;
    await espera(750);
    if (clic) { cursor.classList.remove("clic"); void cursor.offsetWidth; cursor.classList.add("clic"); }
    window.clearTimeout(cursorQuieto);
    cursorQuieto = window.setTimeout(() => cursor.classList.remove("visible"), 3500);
  }

  /** Lo que dice, lo enseña: en cada frase, la acción que le toca (bajar, iluminar, abrir) con el cursor. */
  function plan(acciones: AccionAsesor[], frases: number) {
    // Cada frase se lleva una acción visible («ir» va con la siguiente); lo que sobre, con la última frase
    const grupos: AccionAsesor[][] = Array.from({ length: frases }, () => []);
    let k = 0;
    for (const a of acciones) {
      grupos[Math.min(k, frases - 1)].push(a);
      if (a.tipo !== "ir") k++;
    }
    return grupos;
  }
  async function ejecutar(grupo: AccionAsesor[], miTurno: number) {
    for (const a of grupo) {
      if (miTurno !== turno) return;
      const el = document.querySelector<HTMLElement>(a.selector);
      if (!el) continue;
      if (a.tipo === "ir") { el.scrollIntoView({ behavior: o.reducido() ? "auto" : "smooth", block: "center" }); await espera(650); continue; }
      const objetivo = a.tipo === "abrir" ? (el.querySelector<HTMLElement>("summary") ?? el) : el;
      await apuntar(objetivo, a.tipo === "abrir");
      if (miTurno !== turno) return;
      if (a.tipo === "abrir" && el instanceof HTMLDetailsElement) el.open = true;
      if (a.tipo === "resaltar") {
        el.classList.remove("foco"); void el.offsetWidth; el.classList.add("foco");
        setTimeout(() => el.classList.remove("foco"), 4200);
      }
    }
  }

  async function preguntar(pregunta: string, porVoz = false) {
    const q = pregunta.trim();
    if (!q) return;
    const miTurno = ++turno;
    burbuja("tu", q);
    entrada.value = "";
    estado.textContent = "Pensando…";
    o.medir("asesor_pregunta");
    if (porVoz) o.medir("asesor_voz");
    try {
      const r = await o.preguntar(q);
      if (miTurno !== turno) return;
      const b = burbuja("asesor", r.texto);
      b.dataset.intencion = r.intencion;
      estado.textContent = "Hablando…";
      let grupos: AccionAsesor[][] = [];
      await decir(r.texto, (i, n) => {
        if (i === 0) grupos = plan(r.acciones, n);
        ejecutar(grupos[i] ?? [], miTurno);
      });
      if (miTurno !== turno) return;
      estado.textContent = "¿Algo más? Pregúntame lo que quieras";
      // Si preguntó hablando, sigue la conversación por voz sin tocar nada
      if (porVoz && Clase && !panel.hidden) setTimeout(() => { if (miTurno === turno && !escuchando) escuchar(); }, 350);
    } catch (e) {
      burbuja("asesor", (e as Error).message || "No he podido responder ahora mismo.");
      estado.textContent = "Inténtalo de nuevo";
    }
  }

  function abrir() {
    panel.hidden = false; boton.setAttribute("aria-expanded", "true"); boton.classList.add("abierto");
    document.documentElement.classList.add("asesor-abierto");
    o.medir("asesor_abierto", true);
    entrada.focus({ preventScroll: true });
    if (!saludado) {
      saludado = true;
      const hola = "Hola, soy el asesor de Circuito. Pregúntame cuánto vas a ahorrar con tu factura y te lo enseño.";
      burbuja("asesor", hola);
      decir(hola);
    }
  }
  function cerrar() {
    turno++; sintesis?.cancel(); rec?.stop(); cursor.classList.remove("visible");
    panel.hidden = true; panel.classList.remove("hablando", "escuchando");
    document.documentElement.classList.remove("asesor-abierto");
    boton.setAttribute("aria-expanded", "false"); boton.classList.remove("abierto"); boton.focus();
  }

  function escuchar() {
    if (!Clase) return;
    if (escuchando) { rec?.stop(); return; }
    sintesis?.cancel(); turno++;
    rec = new Clase();
    rec.lang = "es-ES"; rec.interimResults = true; rec.continuous = false;
    let final = "";
    rec.onresult = (e) => {
      let parcial = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) final += t; else parcial += t;
      }
      entrada.value = final || parcial;
    };
    rec.onerror = (e) => { estado.textContent = e.error === "not-allowed" ? "Permite el micrófono para hablar, o escribe" : "No te he oído bien, prueba otra vez"; };
    rec.onend = () => {
      escuchando = false; panel.classList.remove("escuchando"); micro.setAttribute("aria-pressed", "false");
      if (final.trim()) preguntar(final, true); else if (estado.textContent === "Te escucho…") estado.textContent = "Pregúntame por tu factura";
    };
    escuchando = true; panel.classList.add("escuchando"); micro.setAttribute("aria-pressed", "true");
    estado.textContent = "Te escucho…";
    rec.start();
  }

  /** «Te lo enseño en 30 segundos»: cada paso, una o dos frases con su gesto; se corta si pregunta algo. */
  async function recorrido() {
    if (!o.guion) return;
    saludado = true;
    abrir();
    const miTurno = ++turno;
    o.medir("tour_iniciado");
    conv.querySelectorAll(".burbuja").forEach((b) => b.remove());
    for (const paso of o.guion()) {
      if (miTurno !== turno || panel.hidden) return;
      estado.textContent = "Te lo enseño…";
      try { await paso.antes?.(); } catch { /* si el ejemplo falla, sigue el recorrido */ }
      if (miTurno !== turno) return;
      const texto = typeof paso.texto === "function" ? paso.texto() : paso.texto;
      if (!texto) continue;
      burbuja("asesor", texto);
      let grupos: AccionAsesor[][] = [];
      await decir(texto, (i, n) => { if (i === 0) grupos = plan(paso.acciones, n); ejecutar(grupos[i] ?? [], miTurno); });
      await espera(300);
    }
    if (miTurno !== turno) return;
    o.medir("tour_completado");
    const cierre = "¿Te ha quedado alguna duda? Pregúntame lo que quieras, por voz o escribiendo.";
    burbuja("asesor", cierre);
    estado.textContent = "Pregúntame lo que quieras";
    await decir(cierre);
    entrada.focus({ preventScroll: true });
  }

  boton.addEventListener("click", () => (panel.hidden ? abrir() : cerrar()));
  document.querySelectorAll<HTMLElement>("[data-recorrido]").forEach((b) => b.addEventListener("click", () => { recorrido(); }));
  $("#asesor-cerrar").addEventListener("click", cerrar);
  micro.addEventListener("click", escuchar);
  $("#asesor-form").addEventListener("submit", (e) => { e.preventDefault(); preguntar(entrada.value); });
  panel.querySelectorAll<HTMLButtonElement>("[data-pregunta]").forEach((b) => b.addEventListener("click", () => preguntar(b.dataset.pregunta!)));
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") cerrar(); });
  orbe.addEventListener("click", escuchar);
  sintesis?.getVoices(); // algunos navegadores cargan las voces tarde
  return { recorrido };
}
