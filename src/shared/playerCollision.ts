// Collision between players. Each client keeps its own player out of the others (the server only
// refuses the obvious cheats), so nobody is ever moved by a server correction in normal play.
//
// The rule is a soft constraint on the horizontal gap between two vertical cylinders: a player may close
// the gap to another one no faster than `pcStiff * gap`, and an overlap shrinks a little slower than that.
// Walking into someone therefore stops at contact (never inside), an overlap that the network created
// (stale positions, a respawn on top of somebody) resolves smoothly, and moving away or sideways is
// never restricted: no getting stuck.
import { PLAYER_HEIGHT } from "./constants";
import { nudgeBody } from "./physics";
import { MAP_BOXES, type MapBox } from "./map";
import type { MoveParams, MoveState } from "./movement";

/** Another player as an obstacle: feet position, body height and horizontal velocity (m/s, 0 if unknown). */
export interface Solid { x: number; y: number; z: number; h: number; vx: number; vz: number }

/** A received position of a remote player (`t` = local reception time, ms). */
export interface PosSample { t: number; x: number; y: number; z: number }

export const playerCollisionOn = (p: MoveParams): boolean => p.pcOn >= 0.5;

/** Extrapolation is bounded: beyond this the estimate does more harm than good. */
export const MAX_LEAD_MS = 250;
/** An overlap resolves this much slower than `pcStiff`: both players back off at once, each on old news of the other. */
export const OVERLAP_SOFTNESS = 0.3;
/** Overlaps below this are not pushed apart: positions travel rounded to the millimeter. */
const SKIN = 0.004;
/** How far inside us an interpolated position may be without counting as an overlap (m). */
const CORNER_CUT = 0.08;
/** Longest unseen advance assumed for a player who looks still (m). */
export const MIRROR_CAP = 0.35;
/** Fixed part of the age of a received position, on top of the round trip: server tick + send interval (ms). */
export const LEAD_BASE_MS = 25;
const VEL_WINDOW_MS = 100;  // speed is measured over about this much history
const FRESH_MS = 70;        // a moving player sends a new position at least this often...
const STALE_MS = 140;       // ...past this, they have stopped (or are lagging): no extrapolation
const TELEPORT_M = 4;

/** Our own recent positions (a small ring buffer): where were we when the others last heard of us? */
export class Trail {
  private t = new Float64Array(TRAIL_SIZE).fill(-1e12);
  private xs = new Float64Array(TRAIL_SIZE);
  private zs = new Float64Array(TRAIL_SIZE);
  private head = 0;
  x = 0; z = 0; // result of `at`

  push(t: number, x: number, z: number) {
    if (t - this.t[this.head] < TRAIL_STEP_MS) return;
    this.head = (this.head + 1) % TRAIL_SIZE;
    this.t[this.head] = t; this.xs[this.head] = x; this.zs[this.head] = z;
  }
  /** Position at time `t` (the newest one recorded at or before it), in `x`, `z`. `fx`, `fz` if there is none. */
  at(t: number, fx: number, fz: number) {
    this.x = fx; this.z = fz;
    for (let k = 0, i = this.head; k < TRAIL_SIZE; k++, i = (i + TRAIL_SIZE - 1) % TRAIL_SIZE) {
      if (this.t[i] < -1e11) return;
      this.x = this.xs[i]; this.z = this.zs[i];
      if (this.t[i] <= t) return;
    }
  }
  /** After a teleport (spawn, server correction): the past positions mean nothing any more. */
  clear() { this.t.fill(-1e12); }
}
const TRAIL_SIZE = 40, TRAIL_STEP_MS = 8; // > MAX_LEAD_MS + FRESH_MS of history at any frame rate

/**
 * The spot of a remote player that we must not walk into, written to `out`.
 *
 * What we know of them is old: the avatar on screen is `shownMs` behind their last received position,
 * which is itself about `leadMs` old. Colliding with a single old position fails both ways: two players
 * running at each other would pass through each other (each stops against a place the other left long
 * ago), and a player who follows another would run inside the avatar they see. So the obstacle is the
 * nearest to us of:
 *  - where we see them and where they were last heard of (real positions: an overlap with these
 *    pushes us out);
 *  - where they probably are now: the last position extrapolated along their recent velocity, and, when
 *    they are not known to be moving away, moved towards us by as much as we went towards them since
 *    then, up to `MIRROR_CAP` (movement we cannot know yet: two players who step into the same gap at
 *    the same time each take half of it; `mirror` = 0 for players who never move, like dummies).
 *    This estimate stops where they would touch us (their own client blocks them there), so it can stop
 *    us but never push us.
 * `trail`: our own past positions. Returns false when nothing was received yet.
 */
export function leadPosition(
  s: readonly PosSample[], now: number, shownMs: number, leadMs: number, moving: boolean, maxSpeed: number,
  mx: number, mz: number, trail: Trail, mirror: number, minDist: number, out: Solid,
): boolean {
  const n = s.length;
  if (!n) return false;
  const last = s[n - 1];
  out.x = last.x; out.y = last.y; out.z = last.z;
  out.vx = 0; out.vz = 0;
  const age = now - last.t;

  // velocity over the last ~100 ms of samples
  let vx = 0, vz = 0; // m/ms
  if (moving && n >= 2 && age < STALE_MS) {
    let j = n - 2;
    while (j > 0 && last.t - s[j].t < VEL_WINDOW_MS) j--;
    const dtMs = last.t - s[j].t;
    const dist = Math.hypot(last.x - s[j].x, last.z - s[j].z);
    if (dtMs >= 20 && dtMs <= 400 && dist <= TELEPORT_M) {
      const k = Math.min(1, maxSpeed * dtMs / 1000 / (dist || 1)) / dtMs;
      vx = (last.x - s[j].x) * k; vz = (last.z - s[j].z) * k;
      out.vx = vx * 1000; out.vz = vz * 1000;
    }
  }

  // nearest point to us between where we see them and where they were last heard of
  if (shownMs > 0 && n >= 2) {
    const t = now - shownMs;
    let sx = last.x, sz = last.z;
    for (let i = n - 2; i >= 0; i--) {
      const a = s[i], b = s[i + 1];
      if (a.t > t && i > 0) continue;
      const k = Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t || 1)));
      sx = a.x + (b.x - a.x) * k; sz = a.z + (b.z - a.z) * k;
      break;
    }
    const ex = last.x - sx, ez = last.z - sz;
    const ee = ex * ex + ez * ez;
    if (ee > 1e-8 && ee < TELEPORT_M * TELEPORT_M) {
      let k = Math.max(0, Math.min(1, ((mx - sx) * ex + (mz - sz) * ez) / ee));
      // When they go around us, straight lines between their positions cut the corner: that is not an
      // overlap. Between two clear ends, take the nearer end; and forgive what interpolation can cut.
      const dS = Math.hypot(mx - sx, mz - sz), dL = Math.hypot(mx - last.x, mz - last.z);
      if (dS >= minDist - CORNER_CUT && dL >= minDist && Math.hypot(mx - sx - ex * k, mz - sz - ez * k) < minDist) k = dS < dL ? 0 : 1;
      out.x = sx + ex * k; out.z = sz + ez * k;
      const dx = out.x - mx, dz = out.z - mz, dd = Math.hypot(dx, dz);
      if (dd < minDist && dL >= minDist && dd > 1e-4) {
        const to = Math.min(minDist, dd + CORNER_CUT) / dd;
        out.x = mx + dx * to; out.z = mz + dz * to;
      }
    }
  }
  let ux = mx - last.x, uz = mz - last.z; // from their last position towards us
  const d = Math.hypot(ux, uz);
  const dReal = Math.hypot(mx - out.x, mz - out.z);
  if (leadMs <= 0 || dReal <= minDist || d < 1e-4) return true; // a real overlap decides
  ux /= d; uz /= d;

  // where they probably are now
  let lead = Math.min(MAX_LEAD_MS, leadMs + Math.min(age, FRESH_MS));
  trail.at(now - lead, mx, mz);
  if (age > FRESH_MS) lead *= Math.max(0, STALE_MS - age) / (STALE_MS - FRESH_MS);
  let lx = vx * lead, lz = vz * lead;
  const c = lx * ux + lz * uz; // how much of it is towards us
  if (mirror > 0 && c > -0.05) {
    const adv = (mx - trail.x) * -ux + (mz - trail.z) * -uz;
    const extra = Math.min(MIRROR_CAP, adv * mirror) - c;
    if (extra > 0) { lx += ux * extra; lz += uz * extra; }
  }
  const ll = lx * lx + lz * lz;
  if (ll <= 0) return true;
  // ...stopping at the first point of that path that touches us
  const b = -(lx * ux + lz * uz) * d; // (their position - ours) . path
  if (b < 0) {
    const disc = b * b - ll * (d * d - minDist * minDist);
    if (disc > 0) {
      const hit = (-b - Math.sqrt(disc)) / ll;
      if (hit < 1) { lx *= hit; lz *= hit; }
    }
  }
  const px = last.x + lx, pz = last.z + lz;
  if (Math.hypot(mx - px, mz - pz) < dReal) { out.x = px; out.z = pz; }
  return true;
}

/**
 * Keeps `s` out of the other players. Call right after `stepMove`, with the position it started from
 * (`px`, `pz`). Standing on a head is not possible: bodies only collide while their heights overlap,
 * and the push is horizontal, so a player who lands on another one slides off.
 * Returns true when a player was touched.
 */
export function collidePlayers(
  s: MoveState, px: number, pz: number, others: readonly Solid[], count: number,
  p: MoveParams, dt: number, boxes: readonly MapBox[] = MAP_BOXES,
): boolean {
  const R = p.pcRadius * 2;
  const keep = 1 - Math.min(1, p.pcStiff * dt);
  const keepIn = 1 - Math.min(1, p.pcStiff * OVERLAP_SOFTNESS * dt);
  const h = s.h ?? PLAYER_HEIGHT;
  let touched = false;
  for (let i = 0; i < count; i++) {
    const o = others[i];
    if (s.y >= o.y + o.h || s.y + h <= o.y) continue;
    let dx = s.x - o.x, dz = s.z - o.z;
    let d1 = Math.hypot(dx, dz);
    if (d1 >= R * 3) continue;
    const g0 = Math.hypot(px - o.x, pz - o.z) - R;
    const g1 = d1 - R;
    if (g1 >= 0 && g1 >= g0) continue; // apart and not getting closer

    // direction from them to us (falls back on where we came from, then on a fixed axis)
    if (d1 < 1e-4) { dx = px - o.x; dz = pz - o.z; d1 = Math.hypot(dx, dz); }
    if (d1 < 1e-4) { dx = 1; dz = 0; d1 = 1; }
    const nx = dx / d1, nz = dz / d1;

    // the rule is about the closing speed: what they give by moving away from us is ours to take
    const away = Math.max(0, -(o.vx * nx + o.vz * nz));
    const gap = Math.max(0, g0 - away * dt); // gap before they moved
    // smallest gap allowed after this step (an overlap within the rounding of positions is left alone)
    const gMin = g0 > 0 ? gap * keep : g0 > -SKIN ? g0 : g0 * keepIn;
    if (g1 >= gMin) continue;
    touched = true;

    // velocity: nothing faster towards them than the rule allows
    const vn = s.vx * nx + s.vz * nz; // < 0 = towards them
    const allowed = gap * p.pcStiff + (g0 > 0 ? away : 0);
    if (vn < -allowed) {
      // a slide that runs into somebody ends there; a glancing one is deflected and goes on
      if (s.slideT > 0 && -vn > 0.5 * Math.hypot(s.vx, s.vz)) s.slideT = 0;
      const k = -allowed - vn;
      s.vx += nx * k; s.vz += nz * k;
    }
    // position: back out to the allowed gap, stopping at walls
    const push = gMin - g1;
    nudgeBody(s, nx * push, nz * push, boxes);
  }
  return touched;
}

/**
 * Server-side check of a reported move (from `o*` to `n*`) against a player who has not moved for a
 * while: an honest client never enters such a player, so going deeper into them is refused.
 * Moves that leave the overlap are always accepted (a respawn can put two players in the same spot).
 */
export function movesIntoPlayer(
  ox: number, oy: number, oz: number, nx: number, ny: number, nz: number, h: number,
  t: Solid, radius: number,
): boolean {
  const m = 0.1;
  if (ny + m >= t.y + t.h || ny + h <= t.y + m) return false;
  if (oy + m >= t.y + t.h || oy + h <= t.y + m) return false; // dropped in from above: slides off by itself
  const R = radius * 2;
  const pen = R - Math.hypot(nx - t.x, nz - t.z);
  if (pen < SERVER_PEN_TOLERANCE) return false;
  return pen > R - Math.hypot(ox - t.x, oz - t.z) + 0.02;
}

export const SERVER_PEN_TOLERANCE = 0.2;
/** The server only enforces against players who have stood still this long (their position is known to all). */
export const SERVER_STILL_MS = 600;
/** ...and not just after a spawn or the end of a spawn protection (clients learn it a moment later). */
export const SERVER_GHOST_MS = 700;
