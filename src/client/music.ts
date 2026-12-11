// Background music: one CC0 recording ("Space City", see assets/CREDITS.md) played in a loop, in the lobby and
// in a match. This module and its file are a separate chunk, fetched after the first user gesture (see
// main.ts). Nothing here runs per frame: the browser decodes one Opus stream and the fades are Web Audio ramps.
//
// An <audio> element cannot loop without a gap, and decoding the whole track into memory would cost 45 MB.
// So two elements play the same file: one bar before the end, the other one starts from the top and the two
// are crossfaded. The track is an exact number of bars, so both stay on the beat during the overlap.
import spaceCity from "./assets/music/space-city.ogg";

/** The file is normalised to -20 LUFS; this is the gain at slider = 100 %. At the default 30 % the music
 *  sits at about -40 LUFS (measured, see REPORT-music.md). */
const LEVEL = 0.335;
const LOOP_S = 4 * 60 / 115; // one bar at 115 BPM: overlap at the loop point
const START_S = 1.5; // fade in when the music starts
const DUCK = 0.4; // gain while a fight is loud
const DUCK_HOLD_S = 1.5;
const CURVE_N = 33;

interface Deck { el: HTMLAudioElement; gain: GainNode; stop: number }

export class Music {
  private decks: Deck[] = [];
  private cur = -1; // deck being heard, -1 = none
  private out: GainNode;
  private duckGain: GainNode;
  private volume = 0;
  private loopTimer = 0; // pending start of the other deck, 0 = none
  private lastDuck = -1;
  private fadeIn = new Float32Array(CURVE_N);
  private fadeOut = new Float32Array(CURVE_N);
  readonly supported: boolean;

  constructor(private ctx: AudioContext, volume: number) {
    this.supported = new Audio().canPlayType('audio/ogg; codecs="opus"') !== "";
    this.out = ctx.createGain();
    this.out.gain.value = 0;
    this.duckGain = ctx.createGain();
    this.duckGain.connect(this.out).connect(ctx.destination); // not through the effects compressor
    for (let i = 0; i < CURVE_N; i++) { // equal power: no dip in the middle of a crossfade
      const k = i / (CURVE_N - 1);
      this.fadeIn[i] = Math.sin(k * Math.PI / 2);
      this.fadeOut[i] = Math.cos(k * Math.PI / 2);
    }
    for (let i = 0; i < 2 && this.supported; i++) {
      const el = new Audio();
      el.preload = i === 0 ? "auto" : "none"; // the second deck reads the same file from the HTTP cache
      el.src = spaceCity;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      ctx.createMediaElementSource(el).connect(gain).connect(this.duckGain);
      const deck: Deck = { el, gain, stop: 0 };
      el.addEventListener("timeupdate", () => {
        if (this.decks[this.cur] !== deck || this.loopTimer) return;
        const left = el.duration - el.currentTime;
        if (left < 20) this.decks[1 - this.cur].el.preload = "auto"; // ready before it is needed
        // timeupdate comes every 250 ms or so: the exact moment is left to a timer
        if (left < LOOP_S + 0.6) this.loopTimer = window.setTimeout(() => this.start(LOOP_S), Math.max(0, left - LOOP_S) * 1000);
      });
      el.addEventListener("ended", () => { if (this.decks[this.cur] === deck) this.start(0.05); });
      this.decks.push(deck);
    }
    this.setVolume(volume);
  }

  /** 0..1, the "Musique" slider. 0 stops the stream. */
  setVolume(v: number) {
    v = Math.max(0, Math.min(1, v));
    const was = this.volume;
    this.volume = v;
    this.out.gain.setTargetAtTime(v * LEVEL, this.ctx.currentTime, 0.03);
    if (!this.supported) return;
    if (v > 0 && this.cur < 0) this.start(START_S);
    else if (v > 0 && was === 0) void this.decks[this.cur].el.play().catch(() => {});
    else if (v === 0 && was > 0) {
      clearTimeout(this.loopTimer);
      this.loopTimer = 0; // set again by the next timeupdate
      for (const d of this.decks) d.el.pause();
    }
  }

  /** A loud effect just played: music steps back for a moment. */
  duck() {
    const t = this.ctx.currentTime;
    if (t - this.lastDuck < 0.3 || this.cur < 0) return;
    this.lastDuck = t;
    const g = this.duckGain.gain;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(DUCK, t, 0.06);
    g.setTargetAtTime(1, t + DUCK_HOLD_S, 0.7);
  }

  /** Starts the idle deck from the top and fades the current one out. */
  private start(fade: number) {
    clearTimeout(this.loopTimer);
    this.loopTimer = 0;
    if (this.volume === 0) return;
    const t = this.ctx.currentTime;
    const old = this.decks[this.cur];
    this.cur = this.cur === 0 ? 1 : 0;
    const deck = this.decks[this.cur];
    clearTimeout(deck.stop);
    if (deck.el.currentTime > 0) deck.el.currentTime = 0;
    deck.gain.gain.cancelScheduledValues(t);
    deck.gain.gain.setValueCurveAtTime(this.fadeIn, t, fade);
    void deck.el.play().catch(() => {});
    if (!old) return;
    old.gain.gain.cancelScheduledValues(t);
    old.gain.gain.setValueCurveAtTime(this.fadeOut, t, fade);
    clearTimeout(old.stop);
    old.stop = window.setTimeout(() => { old.el.pause(); old.el.currentTime = 0; }, fade * 1000 + 150);
  }
}
