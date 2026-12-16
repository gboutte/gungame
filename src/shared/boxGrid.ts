// Spatial index over the boxes of a map: a flat grid on the ground plane (x, z), every box listed in the cells
// it covers. Collision, ray casts and the grenade ask it for the few boxes around a point instead of going
// through all of them (705 on Marché Commun).
//
// The queries give the boxes in the order of the array: the collision code resolves box after box, so the
// order is part of its result, and the client and the server must agree to the last bit.
import type { MapBox } from "./map";

const CELL = 4; // metres: a player covers 1 to 4 cells
const PAD = 1e-3; // a box on a cell border is listed on both sides

export interface BoxGrid {
  readonly boxes: readonly MapBox[];
  readonly x0: number; readonly z0: number;
  readonly nx: number; readonly nz: number;
  readonly inv: number;
  /** For each cell (ix + iz * nx), the indices of its boxes, ascending. */
  readonly cells: Int32Array[];
  /** Scratch of the ordered query, and its marks (a box spans several cells). */
  readonly list: Int32Array;
  readonly mark: Int32Array;
  tick: number;
}

const grids = new WeakMap<readonly MapBox[], BoxGrid>();

/** The grid of a set of boxes, built at the first call and kept for as long as the array lives. */
export function gridOf(boxes: readonly MapBox[]): BoxGrid {
  let g = grids.get(boxes);
  if (!g || g.list.length !== boxes.length) { g = build(boxes); grids.set(boxes, g); }
  return g;
}

function build(boxes: readonly MapBox[]): BoxGrid {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const b of boxes) {
    if (b.min[0] < x0) x0 = b.min[0];
    if (b.min[2] < z0) z0 = b.min[2];
    if (b.max[0] > x1) x1 = b.max[0];
    if (b.max[2] > z1) z1 = b.max[2];
  }
  if (!boxes.length) { x0 = z0 = 0; x1 = z1 = 1; }
  x0 -= 1; z0 -= 1; x1 += 1; z1 += 1;
  const inv = 1 / CELL;
  const nx = Math.max(1, Math.ceil((x1 - x0) * inv)), nz = Math.max(1, Math.ceil((z1 - z0) * inv));
  const lists: number[][] = Array.from({ length: nx * nz }, () => []);
  for (let i = 0; i < boxes.length; i++) {
    const b = boxes[i];
    const ax = cellOf(b.min[0] - PAD, x0, inv, nx), bx = cellOf(b.max[0] + PAD, x0, inv, nx);
    const az = cellOf(b.min[2] - PAD, z0, inv, nz), bz = cellOf(b.max[2] + PAD, z0, inv, nz);
    for (let iz = az; iz <= bz; iz++) for (let ix = ax; ix <= bx; ix++) lists[ix + iz * nx].push(i);
  }
  return {
    boxes, x0, z0, nx, nz, inv,
    cells: lists.map((l) => Int32Array.from(l)),
    list: new Int32Array(boxes.length), mark: new Int32Array(boxes.length), tick: 0,
  };
}

/** Cell index along one axis, clamped to the grid (everything outside is empty, the border cells cover it). */
export function cellOf(v: number, origin: number, inv: number, n: number): number {
  const i = Math.floor((v - origin) * inv);
  return i < 0 ? 0 : i >= n ? n - 1 : i;
}

/**
 * The boxes that may touch the rectangle, as indices in ascending order, in `g.list`; returns how many.
 * The list is shared: use it before the next ordered query on this grid.
 */
export function boxesInRect(g: BoxGrid, minX: number, minZ: number, maxX: number, maxZ: number): number {
  const ax = cellOf(minX, g.x0, g.inv, g.nx), bx = cellOf(maxX, g.x0, g.inv, g.nx);
  const az = cellOf(minZ, g.z0, g.inv, g.nz), bz = cellOf(maxZ, g.z0, g.inv, g.nz);
  const list = g.list;
  if (ax === bx && az === bz) {
    const c = g.cells[ax + az * g.nx];
    list.set(c);
    return c.length;
  }
  const mark = g.mark, tick = ++g.tick;
  let n = 0;
  for (let iz = az; iz <= bz; iz++) {
    for (let ix = ax; ix <= bx; ix++) {
      const c = g.cells[ix + iz * g.nx];
      for (let k = 0; k < c.length; k++) {
        const i = c[k];
        if (mark[i] === tick) continue;
        mark[i] = tick;
        // insertion keeps the list sorted: the cells are sorted and mostly hold the same boxes
        let j = n++;
        while (j > 0 && list[j - 1] > i) { list[j] = list[j - 1]; j--; }
        list[j] = i;
      }
    }
  }
  return n;
}
