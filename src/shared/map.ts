// The arena, described as axis-aligned boxes. Used for rendering on the client
// and for collisions / bullet raycasts on both client and server.

export interface MapBox {
  min: [number, number, number];
  max: [number, number, number];
  color: string;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export const MAP_COLORS = {
  floor: "#e9d9b4",
  outer: "#d0754f",
  platform: "#8c9db3",
  stairs: "#a9b8cb",
  cover: "#e7b75f",
  building: "#f3efe4",
  crate: "#c98b46",
  crateDark: "#a86e33",
  pillar: "#7a5c8e",
  containers: ["#3d8b7d", "#d9534f", "#4a6fa5", "#f0ad4e"],
};

const C = MAP_COLORS;
const boxes: MapBox[] = [];

/** Box centered on (cx, cz) horizontally, from y0 up to y0 + h. */
function B(cx: number, cz: number, sx: number, sz: number, h: number, color: string, y0 = 0) {
  boxes.push({
    min: [cx - sx / 2, y0, cz - sz / 2],
    max: [cx + sx / 2, y0 + h, cz + sz / 2],
    color,
  });
}

// Floor
boxes.push({ min: [-32, -1, -32], max: [32, 0, 32], color: C.floor });

// Outer walls
B(0, -32.5, 66, 1, 7, C.outer);
B(0, 32.5, 66, 1, 7, C.outer);
B(-32.5, 0, 1, 64, 7, C.outer);
B(32.5, 0, 1, 64, 7, C.outer);

// Central platform with stairs north & south
B(0, 0, 12, 12, 2.4, C.platform);
for (let i = 1; i <= 5; i++) {
  const h = 2.4 - 0.4 * i;
  const zc = 6 + 0.6 * (i - 1) + 0.3;
  B(0, zc, 4, 0.6, h, C.stairs);
  B(0, -zc, 4, 0.6, h, C.stairs);
}
// Jump crates east & west of the platform
B(7, 0, 1.6, 1.6, 1.2, C.crate);
B(-7, 0, 1.6, 1.6, 1.2, C.crate);
// Platform cover
B(-3.5, 5.6, 3, 0.4, 1.1, C.cover, 2.4);
B(3.5, 5.6, 3, 0.4, 1.1, C.cover, 2.4);
B(-3.5, -5.6, 3, 0.4, 1.1, C.cover, 2.4);
B(3.5, -5.6, 3, 0.4, 1.1, C.cover, 2.4);
B(5.6, 2.2, 0.4, 2.6, 1.1, C.cover, 2.4);
B(-5.6, -2.2, 0.4, 2.6, 1.1, C.cover, 2.4);

// Corner buildings (open roof, two inner walls with doors)
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    B(18 * sx, 20.75 * sz, 0.6, 5.5, 4, C.building);
    B(18 * sx, 29.25 * sz, 0.6, 5.5, 4, C.building);
    B(20.6 * sx, 18 * sz, 5.8, 0.6, 4, C.building);
    B(29.25 * sx, 18 * sz, 5.5, 0.6, 4, C.building);
    // inside cover
    B(28 * sx, 28 * sz, 2.2, 2.2, 1.5, C.crate);
    B(28.3 * sx, 28.3 * sz, 1.2, 1.2, 1.1, C.crateDark, 1.5);
    B(22 * sx, 27.5 * sz, 1.4, 1.4, 1.0, C.crateDark);
  }
}

// Side areas: containers & crates (rotational symmetry)
const [c1, c2, c3, c4] = C.containers;
B(-8, 25, 6.5, 2.6, 2.7, c1);
B(8, 23, 2.6, 6.5, 2.7, c2);
B(0, 27, 3, 3, 1.4, C.crate);
B(0.2, 27.2, 1.5, 1.5, 1.0, C.crateDark, 1.4);

B(8, -25, 6.5, 2.6, 2.7, c3);
B(-8, -23, 2.6, 6.5, 2.7, c4);
B(0, -27, 3, 3, 1.4, C.crate);
B(-0.2, -27.2, 1.5, 1.5, 1.0, C.crateDark, 1.4);

B(25, -8, 2.6, 6.5, 2.7, c2);
B(23, 8, 6.5, 2.6, 2.7, c3);
B(27, 0, 3, 3, 1.4, C.crate);

B(-25, 8, 2.6, 6.5, 2.7, c4);
B(-23, -8, 6.5, 2.6, 2.7, c1);
B(-27, 0, 3, 3, 1.4, C.crate);

// Pillars
for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(11 * sx, 11 * sz, 1.4, 1.4, 4.5, C.pillar);

// Mid cover walls
B(14, 0, 0.5, 4, 1.2, C.cover);
B(-14, 0, 0.5, 4, 1.2, C.cover);
B(0, 14, 4, 0.5, 1.2, C.cover);
B(0, -14, 4, 0.5, 1.2, C.cover);

// Scattered crates
B(11, -4, 1.5, 1.5, 1.5, C.crate);
B(-11, 4, 1.5, 1.5, 1.5, C.crate);
B(4, 12, 1.5, 1.5, 1.5, C.crate);
B(-4, -12, 1.5, 1.5, 1.5, C.crate);

export const MAP_BOXES: readonly MapBox[] = boxes;

function sp(x: number, y: number, z: number): SpawnPoint {
  return { x, y, z, yaw: Math.atan2(-x, -z) };
}

export const SPAWN_POINTS: readonly SpawnPoint[] = [
  sp(25, 0, 25), sp(-25, 0, 25), sp(25, 0, -25), sp(-25, 0, -25),
  sp(4, 0, 30), sp(-4, 0, -30), sp(30, 0, -4), sp(-30, 0, 4),
  sp(14, 0, 7), sp(-14, 0, -7), sp(14, 0, -7), sp(-14, 0, 7),
  sp(3, 2.4, 0), sp(-3, 2.4, 0),
  sp(8, 0, 30), sp(-8, 0, -30),
];

/** Spawns grouped around the center, used by the "spawn proche" dev option. */
export const CLOSE_SPAWN_POINTS: readonly SpawnPoint[] = [
  sp(3, 2.4, 0), sp(-3, 2.4, 0), sp(0, 0, 10.5), sp(0, 0, -10.5),
  sp(8, 0, 8), sp(-8, 0, 8), sp(8, 0, -8), sp(-8, 0, -8),
  sp(14, 0, 7), sp(-14, 0, -7), sp(14, 0, -7), sp(-14, 0, 7),
];
