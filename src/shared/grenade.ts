// Frag grenade: deterministic trajectory shared by the server (authoritative explosion point)
// and the clients (rendering, trajectory preview).
import { MAP_BOXES, type MapBox } from "./map";
import { gridOf, cellOf } from "./boxGrid";

export const GRENADE_RADIUS = 0.12; // collision radius of the grenade itself
/** Kill feed "weapon" id for grenade kills (outside the WEAPONS indices). */
export const GRENADE_WEAPON = 255;
/** Self damage multiplier. */
export const GRENADE_SELF_MULT = 0.5;

const DT = 1 / 120;
const SAMPLE_EVERY = 4; // one path point every 4 steps (30 Hz)

export interface GrenadePath {
  points: [number, number, number][]; // positions every 1/30 s, from the throw to the explosion
  end: [number, number, number];
}

function inside(x: number, y: number, z: number, boxes: readonly MapBox[]): boolean {
  const r = GRENADE_RADIUS;
  // only the boxes of the cells under the grenade: this runs three times a step, 120 steps a second of flight
  const g = gridOf(boxes);
  const ax = cellOf(x - r, g.x0, g.inv, g.nx), bx = cellOf(x + r, g.x0, g.inv, g.nx);
  const az = cellOf(z - r, g.z0, g.inv, g.nz), bz = cellOf(z + r, g.z0, g.inv, g.nz);
  for (let iz = az; iz <= bz; iz++) {
    for (let ix = ax; ix <= bx; ix++) {
      const c = g.cells[ix + iz * g.nx];
      for (let k = 0; k < c.length; k++) {
        const b = boxes[c[k]];
        if (x + r > b.min[0] && x - r < b.max[0] && y + r > b.min[1] && y - r < b.max[1] &&
            z + r > b.min[2] && z - r < b.max[2]) return true;
      }
    }
  }
  return false;
}

/** Throw velocity: look direction * speed, plus half of the thrower's velocity and a small upward lob. */
export function throwVelocity(
  dir: [number, number, number], playerVel: [number, number, number], speed: number,
): [number, number, number] {
  return [
    dir[0] * speed + playerVel[0] * 0.5,
    dir[1] * speed + Math.max(0, playerVel[1]) * 0.5 + 3,
    dir[2] * speed + playerVel[2] * 0.5,
  ];
}

/** Simulates the grenade for `fuse` seconds: bounces on the level, slides and stops on the ground. */
export function simulateGrenade(
  o: [number, number, number], v: [number, number, number], fuse: number, gravity: number, bounce: number,
  boxes: readonly MapBox[] = MAP_BOXES, into?: GrenadePath,
): GrenadePath {
  let [x, y, z] = o;
  let [vx, vy, vz] = v;
  // `into`: reuse its arrays (trajectory preview, recomputed while aiming)
  const points = into ? into.points : [];
  let n = 0;
  const push = () => {
    const p = points[n];
    if (p) { p[0] = x; p[1] = y; p[2] = z; } else points[n] = [x, y, z];
    n++;
  };
  push();
  const steps = Math.max(1, Math.round(fuse / DT));
  for (let i = 1; i <= steps; i++) {
    vy -= gravity * DT;
    // X
    x += vx * DT;
    if (inside(x, y, z, boxes)) { x -= vx * DT; vx = -vx * bounce; }
    // Z
    z += vz * DT;
    if (inside(x, y, z, boxes)) { z -= vz * DT; vz = -vz * bounce; }
    // Y
    y += vy * DT;
    if (inside(x, y, z, boxes)) {
      y -= vy * DT;
      if (vy < 0) {
        // ground contact: bounce (losing some speed), or roll and settle when slow
        const impact = -vy;
        vy = impact * bounce;
        if (vy < 1.2) {
          vy = 0;
          const k = Math.exp(-8 * DT); // rolling friction
          vx *= k; vz *= k;
        } else {
          vx *= 0.6; vz *= 0.6;
        }
        if (Math.hypot(vx, vz) < 0.15) { vx = 0; vz = 0; }
      } else {
        vy = -vy * bounce;
      }
    }
    if (y < -5) break;
    if (i % SAMPLE_EVERY === 0) push();
  }
  push();
  points.length = n;
  if (into) { into.end[0] = x; into.end[1] = y; into.end[2] = z; return into; }
  return { points, end: [x, y, z] };
}

/** Damage at distance d from the explosion (linear falloff to 0 at the radius). */
export function grenadeDamage(d: number, radius: number, maxDamage: number): number {
  if (d >= radius) return 0;
  return maxDamage * (1 - d / radius);
}
