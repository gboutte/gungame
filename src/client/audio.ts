// Procedural sound effects with WebAudio (plus the "faaah" sample).
import type { WeaponDef } from "../shared/weapons";
import faaahUrl from "./assets/sounds/faaah.mp3";

/** The faaah sample is mastered very loud (-12 LUFS, peaks at -0.6 dBFS): about -10 dB brings it near a gunshot. */
const FAAAH_GAIN = 0.32;

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private _volume = 0.6;
  private faaahBuf: AudioBuffer | null = null;
  private faaahLoading = false;
  /** Called when a loud effect plays (shot, explosion, hit taken): the music ducks. */
  onLoud: (() => void) | null = null;

  /** Null until the first user gesture. */
  get context() { return this.ctx; }

  get volume() { return this._volume; }
  set volume(v: number) {
    this._volume = v;
    if (this.ctx) this.master.gain.value = v;
  }

  /** Must be called from a user gesture. */
  unlock() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._volume;
      const comp = this.ctx.createDynamicsCompressor();
      this.master.connect(comp).connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 1;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.loadFaaah();
  }

  private loadFaaah() {
    if (this.faaahLoading || !this.ctx) return;
    this.faaahLoading = true;
    const ctx = this.ctx;
    fetch(faaahUrl)
      .then((r) => r.arrayBuffer())
      .then((b) => ctx.decodeAudioData(b))
      .then((buf) => { this.faaahBuf = buf; })
      .catch(() => { this.faaahLoading = false; }); // retried on the next unlock
  }

  /** Plays the "faaah" sample. rate > 1 = higher and faster. Several can overlap. */
  faaah(gain = 1, pan = 0, rate = 1) {
    const dest = this.out(gain * FAAAH_GAIN, pan);
    if (!dest || !this.faaahBuf) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = this.faaahBuf;
    src.playbackRate.value = rate;
    src.connect(dest);
    src.start();
  }

  private out(gain: number, pan: number): AudioNode | null {
    const ctx = this.ctx;
    if (!ctx || gain < 0.01) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      g.connect(p).connect(this.master);
    } else {
      g.connect(this.master);
    }
    return g;
  }

  /** Looped filtered noise (weather: rain, wind). Returns its stop function; null while audio is locked. */
  noiseLoop(gain: number, lowpass: number, highpass: number): (() => void) | null {
    const ctx = this.ctx;
    if (!ctx) return null;
    const g = ctx.createGain();
    g.gain.value = 0;
    g.gain.linearRampToValueAtTime(gain, ctx.currentTime + 1.5);
    const lp = ctx.createBiquadFilter(); lp.type = "lowpass"; lp.frequency.value = lowpass;
    const hp = ctx.createBiquadFilter(); hp.type = "highpass"; hp.frequency.value = highpass;
    lp.connect(hp).connect(g).connect(this.master);
    // two copies of the 1 s noise at different speeds, so the loop point is not heard
    const srcs = [0.83, 1.21].map((rate) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise; src.loop = true; src.playbackRate.value = rate;
      src.connect(lp); src.start();
      return src;
    });
    return () => { srcs.forEach((x) => x.stop()); g.disconnect(); };
  }

  private noiseBurst(dest: AudioNode, t: number, dur: number, freq: number, q = 0.8, type: BiquadFilterType = "lowpass") {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq * 3, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.4), t + dur);
    f.Q.value = q;
    const env = ctx.createGain();
    env.gain.setValueAtTime(1, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(env).connect(dest);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private tone(dest: AudioNode, t: number, dur: number, f0: number, f1: number, type: OscillatorType = "sine", vol = 1) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(vol, t);
    env.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(env).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  shot(w: WeaponDef, gain = 1, pan = 0) {
    const dest = this.out(w.sound.gain * gain, pan);
    if (!dest) return;
    if (gain > 0.3) this.onLoud?.();
    const t = this.ctx!.currentTime;
    if (w.melee) {
      this.noiseBurst(dest, t, 0.12, 3000, 2, "bandpass");
      return;
    }
    this.noiseBurst(dest, t, w.sound.decay, w.sound.freq, 0.7);
    this.tone(dest, t, w.sound.decay * 0.6, w.sound.freq * 0.25, 40, "triangle", 0.8);
  }

  hit(head: boolean, kill: boolean) {
    const dest = this.out(0.5, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    if (kill) {
      this.tone(dest, t, 0.12, 880, 880, "square", 0.25);
      this.tone(dest, t + 0.08, 0.25, 1320, 1320, "square", 0.25);
    } else {
      this.tone(dest, t, 0.05, head ? 2200 : 1600, head ? 2000 : 1400, "square", 0.25);
    }
  }

  hurt() {
    const dest = this.out(0.5, 0);
    if (!dest) return;
    this.onLoud?.();
    const t = this.ctx!.currentTime;
    this.tone(dest, t, 0.18, 180, 70, "sawtooth", 0.5);
    this.noiseBurst(dest, t, 0.1, 500);
  }

  levelUp() {
    const dest = this.out(0.4, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    [523, 659, 784, 1047].forEach((f, i) => this.tone(dest, t + i * 0.07, 0.18, f, f, "triangle", 0.6));
  }

  reload() {
    const dest = this.out(0.35, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.05, 2500, 3, "bandpass");
    this.noiseBurst(dest, t + 0.25, 0.06, 1800, 3, "bandpass");
  }

  dry() {
    const dest = this.out(0.3, 0);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.03, 3500, 4, "bandpass");
  }

  /** Grenade pin pulled (placeholder sound). */
  pin() {
    const dest = this.out(0.35, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.04, 4200, 5, "bandpass");
    this.tone(dest, t + 0.03, 0.05, 2400, 2000, "square", 0.25);
  }

  /** Cooking grenade beep; k from 0 (just pinned) to 1 (about to go off) raises the pitch. */
  nadeBeep(k: number) {
    const dest = this.out(0.25, 0);
    if (!dest) return;
    const f = 1400 + 900 * k;
    this.tone(dest, this.ctx!.currentTime, 0.05, f, f, "square", 0.3);
  }

  /** Grenade explosion (placeholder sound). */
  explosion(gain = 1, pan = 0) {
    const dest = this.out(0.9 * gain, pan);
    if (!dest) return;
    if (gain > 0.3) this.onLoud?.();
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.7, 500, 0.8);
    this.tone(dest, t, 0.5, 120, 30, "triangle", 1);
  }

  jumpLand() {
    const dest = this.out(0.15, 0);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.08, 300);
  }

  step() {
    const dest = this.out(0.07, 0);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.05, 400 + Math.random() * 200);
  }

  win() {
    const dest = this.out(0.4, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(dest, t + i * 0.12, 0.3, f, f, "triangle", 0.6));
  }
}
