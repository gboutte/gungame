// Sanity checks for every map: `npx tsx scripts/check-maps.ts` (exit code 1 on error).
// Spawns free and standing on a surface, inside the bounds; lamps on a wall face; summary per map.
import { MAP_LIST, type MapBox } from "../src/shared/map";
import { PLAYER_HEIGHT, PLAYER_RADIUS } from "../src/shared/constants";
import { collidesAt } from "../src/shared/physics";

let errors = 0;
const err = (msg: string) => { errors++; console.log("  ERROR " + msg); };

function groundAt(boxes: readonly MapBox[], x: number, z: number, fromY: number): number {
  let y = -1;
  for (const b of boxes) {
    if (x + PLAYER_RADIUS > b.min[0] && x - PLAYER_RADIUS < b.max[0] && z + PLAYER_RADIUS > b.min[2] && z - PLAYER_RADIUS < b.max[2] &&
        b.max[1] <= fromY + 0.01) y = Math.max(y, b.max[1]);
  }
  return y;
}

for (const map of MAP_LIST) {
  console.log(`${map.id} (${map.name}): ${map.boxes.length} boxes, ${map.spawns.length} spawns, ${map.lamps.length} lamps, ${map.halfX * 2} x ${map.halfZ * 2} m`);
  if (map.boxes[0].kind !== "floor") err("boxes[0] must be the floor");
  for (const [label, list] of [["spawn", map.spawns], ["close", map.closeSpawns]] as const) {
    list.forEach((s, i) => {
      const where = `${label} ${i} (${s.x}, ${s.y}, ${s.z})`;
      if (Math.abs(s.x) > map.halfX - 1 || Math.abs(s.z) > map.halfZ - 1) err(`${where} out of bounds`);
      if (collidesAt(s.x, s.y + 0.01, s.z, map.boxes, PLAYER_HEIGHT)) err(`${where} inside geometry`);
      const g = groundAt(map.boxes, s.x, s.z, s.y);
      if (Math.abs(g - s.y) > 0.02) err(`${where} not on a surface (ground ${g})`);
    });
  }
  for (const [i, l] of map.lamps.entries()) {
    const onFace = map.boxes.some((b) => {
      if (l.y < b.min[1] || l.y > b.max[1] + 0.01) return false;
      if (l.nx) {
        const face = l.nx > 0 ? b.max[0] : b.min[0];
        return Math.abs(face - l.x) < 0.06 && l.z >= b.min[2] - 0.01 && l.z <= b.max[2] + 0.01;
      }
      const face = l.nz > 0 ? b.max[2] : b.min[2];
      return Math.abs(face - l.z) < 0.06 && l.x >= b.min[0] - 0.01 && l.x <= b.max[0] + 0.01;
    });
    if (!onFace) err(`lamp ${i} (${l.x}, ${l.y}, ${l.z}) is not on a wall face`);
  }
  // walls must stay out of reach: highest stand-able top below 5 m + jump (1.3) + margin
  const walls = map.boxes.filter((b) => b.kind === "wall");
  const minWall = Math.min(...walls.map((b) => b.max[1]));
  const reachable = map.spawns.reduce((h, s) => Math.max(h, s.y), 0);
  if (reachable + 1.3 + 1 > minWall) err(`outer walls (${minWall} m) too low for spawns at ${reachable} m`);
}
if (errors) { console.log(`${errors} error(s)`); process.exit(1); }
console.log("OK");
