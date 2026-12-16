// Compass at the top of the HUD, to find the others: gunshots leave a mark where they came from, and when
// nothing happens for a while a wide band points roughly at the nearest enemy. Positions are never tracked:
// a mark stays where the shot was fired. Fixed pool of nodes, styles written only when they change.
import { PLAYER_COLORS } from "../shared/constants";

const PX_PER_DEG = 2; // the tape in style.css (#compass) is drawn at this scale
const HALF_DEG = 90; // half of what the strip shows; anything further round sits on the nearest edge
const SHOT_MS = 2000;
const FADE_MS = 500;
/** Height difference (m) from which a mark says "above" or "below". */
const FLOOR_DY = 2;
/** Time without shooting, hitting nor being hit before the band shows. */
export const QUIET_MS = 12_000;
/** The band only gives a rough direction: rounded to this many degrees. */
const HINT_STEP = 15;
const POOL = 8;

interface Mark { el: HTMLElement; id: string; x: number; y: number; z: number; until: number; tf: string; op: number; level: string }

/** Angle in degrees, in -180..180. */
const wrap = (deg: number) => ((deg + 180) % 360 + 360) % 360 - 180;

export class Compass {
  private root = document.getElementById("compass")!;
  private tape: HTMLElement;
  private hint: HTMLElement;
  private marks: Mark[] = [];
  private shown = false;
  private tapeX = NaN;
  private hintKey = "";

  constructor() {
    // the nodes are in the page, which outlives a match: start from an empty strip
    this.root.replaceChildren();
    this.root.classList.add("hidden");
    const strip = document.createElement("div");
    strip.className = "strip";
    this.tape = document.createElement("div");
    this.tape.className = "tape";
    for (let d = -180; d <= 540; d += 45) {
      const s = document.createElement("span");
      s.textContent = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"][((d / 45) % 8 + 8) % 8];
      if (d % 90) s.className = "minor";
      s.style.left = `${(d + 180) * PX_PER_DEG}px`;
      this.tape.append(s);
    }
    strip.append(this.tape);
    this.hint = document.createElement("div");
    this.hint.className = "hint hidden";
    this.root.append(strip, this.hint);
    for (let i = 0; i < POOL; i++) {
      const el = document.createElement("i");
      el.className = "mark";
      el.style.opacity = "0";
      this.root.append(el);
      this.marks.push({ el, id: "", x: 0, y: 0, z: 0, until: 0, tf: "", op: 0, level: "" });
    }
  }

  /** Someone else fired from there (y = eye height). One mark per player: automatic fire refreshes it. */
  shot(id: string, color: number, x: number, y: number, z: number, now: number) {
    let m = this.marks[0];
    for (const o of this.marks) {
      if (o.id === id) { m = o; break; }
      if (o.until < m.until) m = o; // otherwise the oldest
    }
    m.id = id; m.x = x; m.y = y; m.z = z; m.until = now + SHOT_MS;
    m.el.style.setProperty("--c", PLAYER_COLORS[color % PLAYER_COLORS.length]);
  }

  clear() { for (const m of this.marks) m.until = 0; }

  /**
   * Every frame. (x, y, z) = our eye, yaw in radians. (hx, hz) = enemy to point at when `hint` is set.
   */
  update(show: boolean, now: number, x: number, y: number, z: number, yaw: number, hint: boolean, hx: number, hz: number) {
    if (show !== this.shown) { this.shown = show; this.root.classList.toggle("hidden", !show); }
    if (!show) return;
    const head = (yaw * 180 / Math.PI % 360 + 360) % 360;
    const tx = Math.round(-(head + 180) * PX_PER_DEG * 2) / 2;
    if (tx !== this.tapeX) { this.tapeX = tx; this.tape.style.transform = `translateX(${tx}px)`; }

    for (const m of this.marks) {
      const left = m.until - now;
      const op = left <= 0 ? 0 : Math.ceil(Math.min(1, left / FADE_MS) * 10) / 10;
      if (op !== m.op) { m.op = op; m.el.style.opacity = String(op); }
      if (!op) continue;
      const rel = wrap(Math.atan2(m.x - x, m.z - z) * 180 / Math.PI - head);
      const tf = `translateX(${Math.round(Math.max(-HALF_DEG, Math.min(HALF_DEG, rel)) * PX_PER_DEG)}px)`;
      if (tf !== m.tf) { m.tf = tf; m.el.style.transform = tf; }
      const dy = m.y - y;
      const level = dy > FLOOR_DY ? "▲" : dy < -FLOOR_DY ? "▼" : "";
      if (level !== m.level) { m.level = level; m.el.dataset.level = level; }
    }

    let key = "", side = 0, hintX = 0;
    if (hint) {
      const bearing = Math.round(Math.atan2(hx - x, hz - z) * 180 / Math.PI / HINT_STEP) * HINT_STEP;
      const rel = wrap(bearing - head);
      side = rel > HALF_DEG ? 1 : rel < -HALF_DEG ? -1 : 0;
      hintX = Math.round(Math.max(-HALF_DEG, Math.min(HALF_DEG, rel)) * PX_PER_DEG);
      key = `${hintX}|${side}`;
    }
    if (key !== this.hintKey) {
      if (!key !== !this.hintKey) this.hint.classList.toggle("hidden", !key);
      this.hintKey = key;
      if (key) {
        this.hint.style.transform = `translateX(${hintX}px)`;
        const txt = side > 0 ? "Ennemi ›" : side < 0 ? "‹ Ennemi" : "Ennemi";
        if (this.hint.textContent !== txt) this.hint.textContent = txt;
      }
    }
  }
}
