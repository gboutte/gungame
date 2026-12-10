// Tiny deterministic AABB physics shared by client (prediction) and server (validation).
import {
  PLAYER_RADIUS, PLAYER_HEIGHT, STEP_HEIGHT, CROUCH_DROP,
  BODY_HALF_WIDTH, BODY_TOP, HEAD_HALF_WIDTH, HEAD_TOP,
} from "./constants";
import { MAP_BOXES, type MapBox } from "./map";

export interface Body {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  onGround: boolean;
  h?: number; // body height (crouching), PLAYER_HEIGHT by default
}

const EPS = 1e-4;

function overlaps(b: MapBox, x: number, y: number, z: number, h = PLAYER_HEIGHT): boolean {
  return (
    x + PLAYER_RADIUS > b.min[0] && x - PLAYER_RADIUS < b.max[0] &&
    y + h > b.min[1] && y < b.max[1] &&
    z + PLAYER_RADIUS > b.min[2] && z - PLAYER_RADIUS < b.max[2]
  );
}

export function collidesAt(
  x: number, y: number, z: number, boxes: readonly MapBox[] = MAP_BOXES, h = PLAYER_HEIGHT,
): boolean {
  for (const b of boxes) if (overlaps(b, x, y, z, h)) return true;
  return false;
}

/** Integrates gravity and velocity, resolving collisions axis by axis with step-up. */
export function stepBody(body: Body, dt: number, boxes: readonly MapBox[], gravity: number): void {
  const h = body.h ?? PLAYER_HEIGHT;
  body.vy -= gravity * dt;
  if (body.vy < -40) body.vy = -40;

  // --- Y axis
  const wasOnGround = body.onGround;
  body.onGround = false;
  body.y += body.vy * dt;
  for (const b of boxes) {
    if (!overlaps(b, body.x, body.y, body.z, h)) continue;
    if (body.vy <= 0) {
      body.y = b.max[1];
      body.onGround = true;
    } else {
      body.y = b.min[1] - h - EPS;
    }
    body.vy = 0;
  }

  // --- X and Z axes with step-up
  const canStep = wasOnGround || body.onGround;
  moveAxis(body, 0, body.vx * dt, canStep, boxes, h);
  moveAxis(body, 2, body.vz * dt, canStep, boxes, h);
}

function moveAxis(body: Body, axis: 0 | 2, delta: number, canStep: boolean, boxes: readonly MapBox[], h: number) {
  if (delta === 0) return;
  if (axis === 0) body.x += delta; else body.z += delta;
  for (const b of boxes) {
    if (!overlaps(b, body.x, body.y, body.z, h)) continue;
    const rise = b.max[1] - body.y;
    if (canStep && rise > 0 && rise <= STEP_HEIGHT && !collidesAt(body.x, b.max[1] + EPS, body.z, boxes, h)) {
      body.y = b.max[1] + EPS;
      continue;
    }
    if (axis === 0) {
      body.x = delta > 0 ? b.min[0] - PLAYER_RADIUS - EPS : b.max[0] + PLAYER_RADIUS + EPS;
      body.vx = 0;
    } else {
      body.z = delta > 0 ? b.min[2] - PLAYER_RADIUS - EPS : b.max[2] + PLAYER_RADIUS + EPS;
      body.vz = 0;
    }
  }
}

/** Moves a body horizontally, stopping at walls (no step-up), without touching its velocity: a push from another player. */
export function nudgeBody(body: Body, dx: number, dz: number, boxes: readonly MapBox[] = MAP_BOXES): void {
  const vx = body.vx, vz = body.vz;
  const h = body.h ?? PLAYER_HEIGHT;
  moveAxis(body, 0, dx, false, boxes, h);
  moveAxis(body, 2, dz, false, boxes, h);
  body.vx = vx; body.vz = vz;
}

// ---------------------------------------------------------------- raycasts

/** Ray vs AABB (slab method). Returns distance along the (normalized) ray or -1. */
export function rayBox(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number,
  maxDist: number,
): number {
  let tmin = 0;
  let tmax = maxDist;
  const o = [ox, oy, oz], d = [dx, dy, dz], mn = [minX, minY, minZ], mx = [maxX, maxY, maxZ];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (o[i] < mn[i] || o[i] > mx[i]) return -1;
    } else {
      const inv = 1 / d[i];
      let t1 = (mn[i] - o[i]) * inv;
      let t2 = (mx[i] - o[i]) * inv;
      if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
      if (t1 > tmin) tmin = t1;
      if (t2 < tmax) tmax = t2;
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}

export interface MapHit { dist: number; normal: [number, number, number] }

export function raycastMap(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, maxDist: number,
  boxes: readonly MapBox[] = MAP_BOXES,
): MapHit | null {
  let best = maxDist;
  let hitBox: MapBox | null = null;
  for (const b of boxes) {
    const t = rayBox(ox, oy, oz, dx, dy, dz, b.min[0], b.min[1], b.min[2], b.max[0], b.max[1], b.max[2], best);
    if (t >= 0 && t < best) { best = t; hitBox = b; }
  }
  if (!hitBox) return null;
  // normal: the face closest to the hit point
  const px = ox + dx * best, py = oy + dy * best, pz = oz + dz * best;
  const faces: [number, [number, number, number]][] = [
    [Math.abs(px - hitBox.min[0]), [-1, 0, 0]], [Math.abs(px - hitBox.max[0]), [1, 0, 0]],
    [Math.abs(py - hitBox.min[1]), [0, -1, 0]], [Math.abs(py - hitBox.max[1]), [0, 1, 0]],
    [Math.abs(pz - hitBox.min[2]), [0, 0, -1]], [Math.abs(pz - hitBox.max[2]), [0, 0, 1]],
  ];
  faces.sort((a, b) => a[0] - b[0]);
  return { dist: best, normal: faces[0][1] };
}

/** Ray vs a player's hitboxes at feet position (x,y,z). Returns {dist, head} or null. */
export function rayPlayer(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number,
  x: number, y: number, z: number, maxDist: number, crouch = false,
): { dist: number; head: boolean } | null {
  const drop = crouch ? CROUCH_DROP : 0;
  const head = rayBox(ox, oy, oz, dx, dy, dz,
    x - HEAD_HALF_WIDTH, y + BODY_TOP - drop, z - HEAD_HALF_WIDTH,
    x + HEAD_HALF_WIDTH, y + HEAD_TOP - drop, z + HEAD_HALF_WIDTH, maxDist);
  const body = rayBox(ox, oy, oz, dx, dy, dz,
    x - BODY_HALF_WIDTH, y, z - BODY_HALF_WIDTH,
    x + BODY_HALF_WIDTH, y + BODY_TOP - drop, z + BODY_HALF_WIDTH, maxDist);
  if (head < 0 && body < 0) return null;
  if (head >= 0 && (body < 0 || head <= body)) return { dist: head, head: true };
  return { dist: body, head: false };
}
