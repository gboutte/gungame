// F1 debug overlay: network & rendering stats.
import type { Engine } from "@babylonjs/core/Engines/engine";
import type { Scene } from "@babylonjs/core/scene";
import { SceneInstrumentation } from "@babylonjs/core/Instrumentation/sceneInstrumentation";
import type { Room } from "@colyseus/sdk";
import { PATCH_RATE_MS } from "../shared/constants";

export interface DebugFrame {
  x: number; y: number; z: number; speed: number; onGround: boolean;
  life: number; alive: boolean; level: number; ammo: number; reloading: boolean;
  phase: string; players: number; timeOffset: number; interpSamples: number;
}

const PING_TIMEOUT_MS = 3000;
const WINDOW_MS = 10_000;

function pct(n: number) { return `${(n * 100).toFixed(1)} %`; }
function kb(bytes: number) { return bytes > 1024 ? `${(bytes / 1024).toFixed(1)} Ko/s` : `${Math.round(bytes)} o/s`; }
function cls(v: number, warn: number, bad: number) { return v >= bad ? "bad" : v >= warn ? "warn" : "ok"; }

export class DebugOverlay {
  visible = false;
  private el: HTMLDivElement;
  private instr: SceneInstrumentation | null = null;
  private refreshT = 0;

  // ping
  private pending = new Map<number, number>(); // client send time -> sent at (perf)
  private pings: { t: number; rtt: number | null }[] = [];
  private serverTickMs = 0;

  // patches
  private lastPatch = 0;
  private patchIntervals: { t: number; dt: number }[] = [];

  // bandwidth
  private ws: WebSocket | null = null;
  private bytesIn: { t: number; n: number }[] = [];
  private bytesOut: { t: number; n: number }[] = [];
  private onWsMessage = (e: MessageEvent) => {
    const d = e.data;
    const n = d instanceof ArrayBuffer ? d.byteLength : d instanceof Blob ? d.size : String(d).length;
    this.bytesIn.push({ t: performance.now(), n });
  };

  private corrections: number[] = [];

  constructor(private engine: Engine, private scene: Scene, private room: Room) {
    this.el = document.createElement("div");
    this.el.id = "debug";
    this.el.className = "hidden";
    document.body.appendChild(this.el);
  }

  toggle() {
    this.visible = !this.visible;
    this.el.classList.toggle("hidden", !this.visible);
    if (this.visible && !this.instr) {
      this.instr = new SceneInstrumentation(this.scene);
      this.instr.captureFrameTime = true;
      this.instr.captureRenderTime = true;
    }
    if (this.instr) {
      this.instr.captureFrameTime = this.visible;
      this.instr.captureRenderTime = this.visible;
    }
  }

  // ------------------------------------------------------------- hooks

  onPingSent(c: number) {
    this.pending.set(c, performance.now());
  }

  onPong(c: number, rtt: number, serverTickMs?: number) {
    if (!this.pending.delete(c)) return;
    this.pings.push({ t: performance.now(), rtt });
    if (typeof serverTickMs === "number") this.serverTickMs = serverTickMs;
  }

  /** `active`: another player is moving, so the server should be sending patches at full rate. */
  onPatch(active: boolean) {
    const now = performance.now();
    if (active && this.lastPatch) this.patchIntervals.push({ t: now, dt: now - this.lastPatch });
    this.lastPatch = active ? now : 0;
  }

  onCorrection() {
    this.corrections.push(performance.now());
  }

  // ------------------------------------------------------------- frame

  private hookSocket() {
    const ws = (this.room.connection as unknown as { transport?: { ws?: WebSocket } }).transport?.ws ?? null;
    if (!ws || ws === this.ws || typeof (ws as WebSocket).addEventListener !== "function") return;
    this.ws?.removeEventListener("message", this.onWsMessage);
    this.ws = ws;
    ws.addEventListener("message", this.onWsMessage);
    const send = ws.send.bind(ws);
    ws.send = (data: Parameters<WebSocket["send"]>[0]) => {
      const n = typeof data === "string" ? data.length : data instanceof Blob ? data.size : data.byteLength;
      this.bytesOut.push({ t: performance.now(), n });
      send(data);
    };
  }

  private prune(now: number) {
    // pings without an answer after the timeout count as lost
    for (const [c, sentAt] of this.pending) {
      if (now - sentAt > PING_TIMEOUT_MS) {
        this.pending.delete(c);
        this.pings.push({ t: now, rtt: null });
      }
    }
    const cut = now - WINDOW_MS;
    const drop = <T extends { t: number }>(a: T[]) => { let i = 0; while (i < a.length && a[i].t < cut) i++; if (i) a.splice(0, i); };
    drop(this.pings);
    drop(this.patchIntervals);
    drop(this.bytesIn);
    drop(this.bytesOut);
    while (this.corrections.length && this.corrections[0] < cut) this.corrections.shift();
  }

  update(dt: number, f: DebugFrame) {
    if (!this.visible) return;
    this.hookSocket();
    this.refreshT -= dt;
    if (this.refreshT > 0) return;
    this.refreshT = 0.25;

    const now = performance.now();
    this.prune(now);

    // render
    const fps = this.engine.getFps();
    const frameMs = this.instr?.frameTimeCounter.lastSecAverage ?? 0;
    const renderMs = this.instr?.renderTimeCounter.lastSecAverage ?? 0;
    const drawCalls = this.instr?.drawCallsCounter.current;
    const meshes = this.scene.getActiveMeshes().length;

    // ping
    const ok = this.pings.filter((p) => p.rtt !== null).map((p) => p.rtt!) as number[];
    const lost = this.pings.length - ok.length;
    const loss = this.pings.length ? lost / this.pings.length : 0;
    const last = ok.length ? ok[ok.length - 1] : NaN;
    const min = ok.length ? Math.min(...ok) : NaN;
    const max = ok.length ? Math.max(...ok) : NaN;
    const avg = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : NaN;
    const jitter = ok.length > 1 ? ok.slice(1).reduce((a, v, i) => a + Math.abs(v - ok[i]), 0) / (ok.length - 1) : 0;

    // patches
    const iv = this.patchIntervals.map((p) => p.dt);
    const span = iv.length ? (now - this.patchIntervals[0].t + iv[0]) / 1000 : 1;
    const patchRate = iv.length / Math.max(0.001, span);
    const late = iv.filter((d) => d > PATCH_RATE_MS * 2.5).length;
    const lateRatio = iv.length ? late / iv.length : 0;
    const maxGap = iv.length ? Math.max(...iv) : 0;

    // bandwidth (per second over the window)
    const secs = Math.min(WINDOW_MS, now - (this.bytesIn[0]?.t ?? now)) / 1000 || 1;
    const inRate = this.bytesIn.reduce((a, b) => a + b.n, 0) / secs;
    const outRate = this.bytesOut.reduce((a, b) => a + b.n, 0) / secs;

    const row = (k: string, v: string, c = "") => `<div><span>${k}</span><b class="${c}">${v}</b></div>`;
    const n = (v: number, d = 0) => (Number.isFinite(v) ? v.toFixed(d) : "–");

    this.el.innerHTML =
      `<section><h4>Rendu</h4>` +
      row("FPS", n(fps), fps < 30 ? "bad" : fps < 55 ? "warn" : "ok") +
      row("Frame", `${n(frameMs, 1)} ms`) +
      row("Render", `${n(renderMs, 1)} ms`) +
      row("Draw calls", drawCalls !== undefined ? String(drawCalls) : "–") +
      row("Meshes actifs", String(meshes)) +
      row("Résolution", `${this.engine.getRenderWidth()}×${this.engine.getRenderHeight()}`) +
      `</section><section><h4>Réseau</h4>` +
      row("Ping", `${n(last)} ms`, cls(last, 100, 200)) +
      row("Min / moy / max", `${n(min)} / ${n(avg)} / ${n(max)}`) +
      row("Gigue", `${n(jitter, 1)} ms`, cls(jitter, 15, 40)) +
      row("Pings perdus", `${pct(loss)} (${lost}/${this.pings.length})`, loss > 0 ? "bad" : "ok") +
      (iv.length < 10
        ? row("Patchs/s", "– (personne ne bouge)")
        : row("Patchs/s", `${n(patchRate, 1)} / ${n(1000 / PATCH_RATE_MS)}`, patchRate < 1000 / PATCH_RATE_MS * 0.8 ? "warn" : "ok") +
          row("Patchs en retard", `${pct(lateRatio)} · max ${n(maxGap)} ms`, lateRatio > 0.05 ? "bad" : lateRatio > 0 ? "warn" : "ok")) +
      row("Débit ↓ / ↑", `${kb(inRate)} / ${kb(outRate)}`) +
      row("Corrections pos.", String(this.corrections.length) + " /10s", this.corrections.length ? "warn" : "ok") +
      row("Tick serveur", `${n(this.serverTickMs, 2)} ms`, cls(this.serverTickMs, 10, 25)) +
      row("Décalage horloge", `${n(f.timeOffset)} ms`) +
      row("Buffer interp.", `${f.interpSamples} échant.`) +
      `</section><section><h4>Joueur</h4>` +
      row("Position", `${f.x.toFixed(1)} ${f.y.toFixed(1)} ${f.z.toFixed(1)}`) +
      row("Vitesse", `${f.speed.toFixed(1)} m/s${f.onGround ? "" : " (air)"}`) +
      row("Vie #", `${f.life} ${f.alive ? "" : "(mort)"}`) +
      row("Arme / munitions", `${f.level + 1} · ${f.reloading ? "recharge" : f.ammo}`) +
      row("Partie", `${f.phase} · ${f.players} joueurs`) +
      row("Room", `${this.room.roomId} · ${this.room.sessionId}`) +
      `</section>`;
  }

  dispose() {
    this.ws?.removeEventListener("message", this.onWsMessage);
    this.instr?.dispose();
    this.el.remove();
  }
}
