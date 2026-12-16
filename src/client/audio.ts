// Sound effects with WebAudio: recorded weapon sounds (gunsounds.ts, loaded after the first gesture), the
// "faaah" sample, and procedural sounds for the rest. The procedural shots stay as the fallback.
import type { WeaponDef } from "../shared/weapons";
import type { GunBank, GunSpec } from "./gunsounds";
import faaahUrl from "./assets/sounds/faaah.mp3";

/** The faaah sample is mastered very loud (-12 LUFS, peaks at -0.6 dBFS): about -10 dB brings it near a gunshot. */
const FAAAH_GAIN = 0.32;
/** Weapon sample voices playing at once (shots, pump, bolt, reload); the oldest one is cut beyond that. */
const MAX_VOICES = 14;
/** Beyond this distance a weapon's "-far" file, when it exists, replaces the muffled close one. */
const FAR_FILE_M = 25;

interface Voice { src: AudioBufferSourceNode; gain: GainNode; key: string; weapon: string }

export class Sfx {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private noise!: AudioBuffer;
  private _volume = 0.6;
  private faaahBuf: AudioBuffer | null = null;
  private faaahLoading = false;
  /** Decoded weapon samples; null while loading or if decoding failed (then the shots are synthesised). */
  bank: GunBank | null = null;
  /** False = always the synthesised shots (listening page). */
  useSamples = true;
  private specs: Record<string, GunSpec> = {};
  private bankLoading = false;
  private voices: Voice[] = [];
  private lastVariant: Record<string, number> = {};
  private reloadVoices: Voice[] = [];
  /** Called when a loud effect plays (shot, explosion, hit taken): the music ducks. */
  onLoud: (() => void) | null = null;

  /** Null until the first user gesture. */
  get context() { return this.ctx; }
  /** Last node before the speakers (the effects compressor): a meter can be plugged here. */
  output: AudioNode | null = null;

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
      this.output = comp;
      const len = this.ctx.sampleRate * 1;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const data = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
    this.loadFaaah();
    this.loadBank();
  }

  private loadBank() {
    if (this.bankLoading || !this.ctx) return;
    this.bankLoading = true;
    const ctx = this.ctx;
    import("./gunsounds")
      .then((m) => { this.specs = m.GUN_SPECS; return m.loadGunBank(ctx); })
      .then((bank) => { this.bank = bank; })
      .catch(() => { this.bankLoading = false; }); // retried on the next unlock
  }

  /**
   * Plays one clip of the bank into `dest`, `delay` seconds from now. Returns its voice, or null
   * when the clip does not exist. `key` + `weapon` say whose shot it is, for the tail ducking in shot().
   */
  private clip(name: string, dest: GainNode, delay = 0, rate = 1, key = "", weapon = ""): Voice | null {
    const at = this.bank?.[name];
    if (!at) return null;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    if (this.voices.length >= MAX_VOICES) {
      const old = this.voices.shift()!;
      old.gain.gain.setTargetAtTime(0, t, 0.008);
      old.src.stop(t + 0.05);
    }
    const src = ctx.createBufferSource();
    src.buffer = at.buffer;
    src.playbackRate.value = rate;
    src.connect(dest);
    src.start(t + delay, at.start, at.dur);
    const voice: Voice = { src, gain: dest, key, weapon };
    this.voices.push(voice);
    src.onended = () => {
      const i = this.voices.indexOf(voice);
      if (i >= 0) this.voices.splice(i, 1);
    };
    return voice;
  }

  /** Low-pass cutoff of a sound heard from `dist` metres: open up close, about 5 kHz at 30 m, 1.2 kHz at 100 m. */
  private static farCutoff(dist: number) {
    return Math.max(500, 20000 / (1 + Math.pow(dist / 12, 1.3)));
  }

  /** Recorded shot. False when this weapon has no sample ready: the caller synthesises it. */
  private sampleShot(w: WeaponDef, gain: number, pan: number, dist: number, key: string): boolean {
    const spec = this.specs[w.id];
    const bank = this.bank;
    if (!this.useSamples || !spec || !bank?.[w.id]) return false;
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    // the previous shot of the same gun steps back: automatic fire stays readable, the last tail rings out
    if (spec.tail < 1) {
      for (const v of this.voices) {
        if (v.key === key && v.weapon === w.id) v.gain.gain.setTargetAtTime(v.gain.gain.value * spec.tail, t, 0.03);
      }
    }
    // a "<id>-far" file, when there is one, is the shot as recorded from far: no filter on top of it
    const far = dist > FAR_FILE_M && bank[w.id + "-far"] ? w.id + "-far" : "";
    let name = far;
    if (!far) {
      let count = 1;
      while (bank[`${w.id}-${count + 1}`]) count++; // <id>, <id>-2, <id>-3…
      let n = 1 + Math.floor(Math.random() * count);
      if (n === this.lastVariant[w.id]) n = 1 + (n % count); // never the same clip twice in a row
      this.lastVariant[w.id] = n;
      name = n === 1 ? w.id : `${w.id}-${n}`;
    }
    const level = spec.gain * gain * (0.88 + Math.random() * 0.12);
    const dest = this.out(level, pan, dist > 4 && !far ? Sfx.farCutoff(dist) : 0);
    if (!dest) return true;
    this.clip(name, dest, 0, 0.97 + Math.random() * 0.06, key, w.id);
    if (spec.after && gain > 0.15) {
      const mech = this.out(spec.after[2] * gain, pan, dist > 4 ? Sfx.farCutoff(dist) : 0);
      if (mech) this.clip(spec.after[0], mech, spec.after[1], 0.97 + Math.random() * 0.06);
    }
    return true;
  }

  /** Plays one named clip of the bank (listening page, knife hit). */
  playClip(name: string, gain = 1, pan = 0, dist = 0) {
    if (!this.ctx || !this.bank) return false;
    const dest = this.out(gain, pan, dist > 4 ? Sfx.farCutoff(dist) : 0);
    return !!dest && !!this.clip(name, dest);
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

  /** A gain node wired to the master, through a panner and a low-pass when asked (lowpass in Hz, 0 = none). */
  private out(gain: number, pan: number, lowpass = 0): GainNode | null {
    const ctx = this.ctx;
    if (!ctx || gain < 0.01) return null;
    const g = ctx.createGain();
    g.gain.value = gain;
    let tail: AudioNode = g;
    if (lowpass > 0 && lowpass < 18000) {
      const f = ctx.createBiquadFilter();
      f.type = "lowpass";
      f.frequency.value = lowpass;
      f.Q.value = 0.5;
      tail = tail.connect(f);
    }
    if (pan) {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.max(-1, Math.min(1, pan));
      tail = tail.connect(p);
    }
    tail.connect(this.master);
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

  /**
   * A weapon fires (or a knife swings). Own shot: defaults. Someone else's: `gain` and `pan` from where it
   * is, `dist` in metres (muffles it), `key` = the shooter's id.
   */
  shot(w: WeaponDef, gain = 1, pan = 0, dist = 0, key = "") {
    if (!this.ctx) return;
    if (gain > 0.3 && !w.melee) this.onLoud?.();
    if (this.sampleShot(w, gain, pan, dist, key)) return;
    const dest = this.out(w.sound.gain * gain, pan, dist > 4 ? Sfx.farCutoff(dist) : 0);
    if (!dest) return;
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

  /** Knife that looks like it connects. */
  knifeHit() {
    if (this.useSamples && this.playClip("knife-hit", 0.55)) return;
    const dest = this.out(0.3, 0);
    if (dest) this.noiseBurst(dest, this.ctx!.currentTime, 0.09, 260);
  }

  /**
   * "reload" starts now (magazine out), "reload-end" is placed so that it finishes with the reload, `ms`
   * long (magazine in, slide). A weapon with its own "<id>-reload" file uses it, with "<id>-reload-end".
   */
  reload(ms = 1300, id = "") {
    this.cancelReload();
    const bank = this.useSamples ? this.bank : null;
    const own = !!bank?.[id + "-reload"];
    const first = own ? id + "-reload" : "reload", last = own ? id + "-reload-end" : "reload-end";
    if (bank?.[first]) {
      const a = this.out(0.38, 0), b = bank[last] ? this.out(0.43, 0) : null;
      const out = a && this.clip(first, a);
      const back = b && this.clip(last, b, Math.max(0.3, ms / 1000 - bank[last].dur));
      if (out) this.reloadVoices.push(out);
      if (back) this.reloadVoices.push(back);
      return;
    }
    const dest = this.out(0.35, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.05, 2500, 3, "bandpass");
    this.noiseBurst(dest, t + 0.25, 0.06, 1800, 3, "bandpass");
  }

  /** The reload was interrupted (death, new weapon): its sounds stop. */
  cancelReload() {
    if (!this.reloadVoices.length) return;
    const t = this.ctx!.currentTime;
    for (const v of this.reloadVoices) {
      v.gain.gain.setTargetAtTime(0, t, 0.01);
      try { v.src.stop(t + 0.06); } catch { /* already over */ }
    }
    this.reloadVoices.length = 0;
  }

  dry() {
    if (this.useSamples && this.playClip("dry", 0.35)) return;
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

  /** Thrown up by a trampoline: a springy rising note over a thump. */
  trampoline() {
    const dest = this.out(0.35, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    this.noiseBurst(dest, t, 0.09, 260);
    this.tone(dest, t, 0.28, 130, 420, "triangle", 0.8);
  }

  step() {
    const dest = this.out(0.07, 0);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.05, 400 + Math.random() * 200);
  }

  /** Someone else's footstep. `lowpass` muffles it (behind a wall), 0 = clear. */
  remoteStep(gain: number, pan: number, lowpass = 0) {
    const dest = this.out(gain, pan, lowpass);
    if (!dest) return;
    this.noiseBurst(dest, this.ctx!.currentTime, 0.07, 520 + Math.random() * 160);
  }

  win() {
    const dest = this.out(0.4, 0);
    if (!dest) return;
    const t = this.ctx!.currentTime;
    [523, 659, 784, 659, 784, 1047].forEach((f, i) => this.tone(dest, t + i * 0.12, 0.3, f, f, "triangle", 0.6));
  }
}
