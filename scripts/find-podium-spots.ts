// Finds, for each map, a podium spot where the podium (≈7 × 3.5 m, 5 m high with the winner) and the
// whole camera path of podium.ts (sweep from the side, radius 10.5 → 7 m, then sway in front) stay clear
// of walls, with a clear line of sight to the podium. Prints the best candidates.
//   npx tsx scripts/find-podium-spots.ts
import { getMap } from "../src/shared/map";
import { raycastMap } from "../src/shared/physics";
import type { MapBox } from "../src/shared/map";

const inside = (boxes: readonly MapBox[], x: number, y: number, z: number, pad = 0.4) =>
  boxes.some((b) => x > b.min[0] - pad && x < b.max[0] + pad && y > b.min[1] - pad && y < b.max[1] + pad && z > b.min[2] - pad && z < b.max[2] + pad);

function groundAt(boxes: readonly MapBox[], x: number, z: number): number {
  let g = 0;
  for (const b of boxes) if (x > b.min[0] && x < b.max[0] && z > b.min[2] && z < b.max[2] && b.max[1] <= 6) g = Math.max(g, b.max[1]);
  return g;
}

// Camera path of podium.ts, in the podium frame (same formulas).
function cameraPath(): [number, number, number][] {
  const out: [number, number, number][] = [];
  for (let t = 0; t <= 12; t += 0.25) {
    let k = Math.min(1, t / 4); k = k * k * (3 - 2 * k);
    const ang = t < 4 ? -1.25 + 1.53 * k : 0.28 * Math.cos((t - 4) * 0.45);
    const r = 10.5 - 3.5 * k;
    out.push([Math.sin(ang) * r, 1.5 + 0.9 * k, Math.cos(ang) * r]);
  }
  return out;
}
const PATH = cameraPath();

for (const id of ["arena", "docks", "desert", "nantes"]) {
  const map = getMap(id);
  const boxes = map.boxes.slice(1); // without the physics floor
  const found: { x: number; y: number; z: number; yaw: number; score: number }[] = [];
  for (let x = -map.halfX + 4; x <= map.halfX - 4; x += 1) {
    for (let z = -map.halfZ + 4; z <= map.halfZ - 4; z += 1) {
      const y = groundAt(boxes, x, z);
      for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
        const c = Math.cos(yaw), s = Math.sin(yaw);
        const w = (lx: number, lz: number) => [x + lx * c + lz * s, z - lx * s + lz * c] as const;
        // podium footprint flat and free up to 5 m
        let ok = true;
        for (let lx = -3.6; lx <= 3.6 && ok; lx += 0.6) for (let lz = -1.8; lz <= 1.8 && ok; lz += 0.6) {
          const [wx, wz] = w(lx, lz);
          if (Math.abs(groundAt(boxes, wx, wz) - y) > 0.05) ok = false;
          for (let ly = 0.2; ly <= 5 && ok; ly += 0.6) if (inside(boxes, wx, y + ly, wz, 0.1)) ok = false;
        }
        if (!ok) continue;
        // camera never inside geometry, and sees the winner's head
        let clear = 0;
        for (const [lx, ly, lz] of PATH) {
          const [wx, wz] = w(lx, lz), wy = y + ly;
          if (Math.abs(wx) > map.halfX - 0.5 || Math.abs(wz) > map.halfZ - 0.5) { ok = false; break; }
          if (inside(boxes, wx, wy, wz, 0.35)) { ok = false; break; }
          const tx = x - wx, ty = y + 2.6 - wy, tz = z - wz, d = Math.hypot(tx, ty, tz);
          if (!raycastMap(wx, wy, wz, tx / d, ty / d, tz / d, d - 0.5, boxes)) clear++;
        }
        if (!ok) continue;
        const score = clear / PATH.length - Math.hypot(x, z) * 0.002; // prefer central spots
        if (clear / PATH.length > 0.9) found.push({ x, y, z, yaw, score });
      }
    }
  }
  found.sort((a, b) => b.score - a.score);
  console.log(id, found.length, "candidates; best:", JSON.stringify(found.slice(0, 5).map((f) => ({ ...f, yaw: +f.yaw.toFixed(3), score: +f.score.toFixed(3) }))));
}
