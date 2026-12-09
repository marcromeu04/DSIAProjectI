/* Sonido con la Web Audio API: todo sintetizado, sin archivos.
   Apagado por defecto; se enciende con el botón (los navegadores exigen un clic).
   - ambiente: zumbido eléctrico de 50 Hz con armónico y un ruido marrón muy suave
   - hora(k): un tono por columna, más agudo cuanto más barata (k = 0 la más barata, 1 la más cara)
   - clac(): el interruptor que salta
   - lectura(ok): acorde al leer bien una factura, tono grave si hay que revisarla */

export function crearSonido() {
  let ctx: AudioContext | null = null;
  let maestro: GainNode | null = null;
  let ambiente: GainNode | null = null;
  let activo = false;
  let ultimoClac = 0;
  let zumbido: GainNode | null = null, brillo: BiquadFilterNode | null = null;
  let viento: GainNode | null = null, vientoFiltro: BiquadFilterNode | null = null;
  let tension = 0.4;                      // 0 barata … 1 cara: cuánto chisporrotea la línea
  let electricidad: GainNode | null = null;
  let temporizadorChispa: number | undefined;

  function montar() {
    ctx = new AudioContext();
    maestro = ctx.createGain(); maestro.gain.value = 0; maestro.connect(ctx.destination);
    ambiente = ctx.createGain(); ambiente.gain.value = 0.5; ambiente.connect(maestro);
    // Zumbido de red: 50 Hz con armónicos; su volumen y su aspereza siguen al precio de la hora
    zumbido = ctx.createGain(); zumbido.gain.value = 0.7;
    brillo = ctx.createBiquadFilter(); brillo.type = "lowpass"; brillo.frequency.value = 260;
    zumbido.connect(brillo).connect(ambiente);
    for (const [f, g, tipo] of [[50, 0.09, "sine"], [100, 0.04, "sine"], [150, 0.02, "sawtooth"], [200, 0.01, "sawtooth"]] as const) {
      const o = ctx.createOscillator(); o.type = tipo; o.frequency.value = f;
      const v = ctx.createGain(); v.gain.value = g;
      o.connect(v).connect(zumbido); o.start();
    }
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.12;
    const prof = ctx.createGain(); prof.gain.value = 0.18;
    lfo.connect(prof).connect(ambiente.gain); lfo.start();
    // Ruido marrón filtrado: el «aire» de la nave
    const largo = ctx.sampleRate * 3, buf = ctx.createBuffer(1, largo, ctx.sampleRate), d = buf.getChannelData(0);
    let ultimo = 0;
    for (let i = 0; i < largo; i++) { const b = Math.random() * 2 - 1; ultimo = (ultimo + 0.02 * b) / 1.02; d[i] = ultimo * 3.2; }
    const ruido = ctx.createBufferSource(); ruido.buffer = buf; ruido.loop = true;
    const filtro = ctx.createBiquadFilter(); filtro.type = "lowpass"; filtro.frequency.value = 420;
    const gr = ctx.createGain(); gr.gain.value = 0.05;
    ruido.connect(filtro).connect(gr).connect(ambiente); ruido.start();
    // Viento del scroll: el mismo ruido, por un filtro que se abre con la velocidad
    viento = ctx.createGain(); viento.gain.value = 0;
    vientoFiltro = ctx.createBiquadFilter(); vientoFiltro.type = "bandpass"; vientoFiltro.frequency.value = 500; vientoFiltro.Q.value = 0.7;
    const ruido2 = ctx.createBufferSource(); ruido2.buffer = buf; ruido2.loop = true; ruido2.playbackRate.value = 1.6;
    ruido2.connect(vientoFiltro).connect(viento).connect(maestro); ruido2.start();
    electricidad = ctx.createGain(); electricidad.gain.value = 1; electricidad.connect(maestro);
    programarChispa();
  }

  /** Un arco: ráfaga de chasquidos diminutos y, a veces, un zap con zumbido áspero. */
  function chispa() {
    if (!ctx || !electricidad || !activo) return;
    const t0 = ctx.currentTime;
    const n = 3 + Math.floor(Math.random() * (6 + tension * 14));
    const dur = 0.04 + Math.random() * (0.12 + tension * 0.25);
    for (let i = 0; i < n; i++) {
      const t = t0 + Math.random() * dur;
      const largo = Math.floor(ctx.sampleRate * (0.001 + Math.random() * 0.006));
      const buf = ctx.createBuffer(1, largo, ctx.sampleRate), d = buf.getChannelData(0);
      for (let j = 0; j < largo; j++) d[j] = (Math.random() * 2 - 1) * (1 - j / largo) ** 2;
      const src = ctx.createBufferSource(); src.buffer = buf;
      const bp = ctx.createBiquadFilter(); bp.type = "bandpass"; bp.frequency.value = 2500 + Math.random() * 4500; bp.Q.value = 1.2;
      const g = ctx.createGain(); g.gain.value = (0.05 + Math.random() * 0.12) * (0.5 + tension);
      src.connect(bp).connect(g).connect(electricidad); src.start(t);
    }
    if (Math.random() < 0.15 + tension * 0.35) {        // zap: descarga corta con zumbido de 100 Hz
      const o = ctx.createOscillator(); o.type = "sawtooth"; o.frequency.setValueAtTime(110 + Math.random() * 40, t0);
      o.frequency.exponentialRampToValueAtTime(60, t0 + 0.22);
      const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = 700;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(0.06 * (0.6 + tension), t0 + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.25);
      o.connect(hp).connect(g).connect(electricidad); o.start(t0); o.stop(t0 + 0.3);
    }
  }
  function programarChispa() {
    // Horas caras: arcos cada ~0,5–1,5 s. Horas baratas: cada ~3–7 s.
    const espera = (0.5 + (1 - tension) * 2.5 + Math.random() * (1 + (1 - tension) * 3)) * 1000;
    temporizadorChispa = window.setTimeout(() => { chispa(); programarChispa(); }, espera);
  }
  void temporizadorChispa;

  function tono(freq: number, dur: number, vol: number, tipo: OscillatorType = "sine", retraso = 0) {
    if (!ctx || !maestro || !activo) return;
    const t = ctx.currentTime + retraso;
    const o = ctx.createOscillator(); o.type = tipo; o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(maestro); o.start(t); o.stop(t + dur + 0.05);
  }

  return {
    get activo() { return activo; },
    async alternar(): Promise<boolean> {
      if (!ctx) montar();
      activo = !activo;
      await ctx!.resume();
      const t = ctx!.currentTime;
      maestro!.gain.cancelScheduledValues(t);
      maestro!.gain.setTargetAtTime(activo ? 0.9 : 0, t, 0.25);   // fundido, sin chasquidos
      return activo;
    },
    /** Velocidad del scroll en px/s: abre el «viento». */
    scroll(v: number) {
      if (!ctx || !viento || !vientoFiltro || !activo) return;
      const k = Math.min(1, Math.abs(v) / 3000);
      const t = ctx.currentTime;
      viento.gain.setTargetAtTime(k * 0.22, t, 0.08);
      vientoFiltro.frequency.setTargetAtTime(400 + k * 1600, t, 0.1);
    },
    /** Precio relativo de la hora que muestra la maqueta (0 barata, 1 cara): zumbido más fuerte y áspero si es cara. */
    precio(k: number) {
      if (!ctx || !zumbido || !brillo) return;
      const t = ctx.currentTime, c = Math.min(1, Math.max(0, k));
      tension = c;
      zumbido.gain.setTargetAtTime(0.45 + c * 0.9, t, 0.4);
      brillo.frequency.setTargetAtTime(180 + c * 900, t, 0.4);
    },
    /** Enciende al cargar la página (si el navegador aún no deja, queda listo y suena al primer gesto). */
    async encender() { if (!activo) return this.alternar(); return true; },
    /** Primer clic, toque o tecla: el navegador ya permite el audio. */
    async reanudar() { if (ctx && ctx.state !== "running") await ctx.resume(); },
    hora(k: number) { tono(1040 - 560 * Math.min(1, Math.max(0, k)), 0.18, 0.05, "sine"); },
    clac() {
      if (!ctx || !maestro || !activo) return;
      const ahora = performance.now();
      if (ahora - ultimoClac < 140) return;  // al arrastrar un mando no suena como una ametralladora
      ultimoClac = ahora;
      const t = ctx.currentTime;
      const buf = ctx.createBuffer(1, ctx.sampleRate * 0.03, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
      const s = ctx.createBufferSource(); s.buffer = buf;
      const hp = ctx.createBiquadFilter(); hp.type = "bandpass"; hp.frequency.value = 2600; hp.Q.value = 0.8;
      const g = ctx.createGain(); g.gain.value = 0.35;
      s.connect(hp).connect(g).connect(maestro); s.start(t);
      tono(130, 0.07, 0.12, "triangle");
      if (Math.random() < 0.5) setTimeout(chispa, 40);   // el interruptor a veces echa chispa
    },
    lectura(ok: boolean) {
      if (ok) { tono(659.25, 0.5, 0.06, "triangle"); tono(987.77, 0.7, 0.05, "triangle", 0.09); tono(1318.5, 0.8, 0.03, "sine", 0.18); }
      else tono(220, 0.45, 0.07, "triangle");
    },
  };
}

export type Sonido = ReturnType<typeof crearSonido>;
