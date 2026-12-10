// "Arène": the original map (64 x 64 m, rotational symmetry). Gameplay geometry unchanged.
import { MapBuilder, spawn, type MapDef, type LampDef } from "./builder";

const C = {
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

const m = new MapBuilder(32, 32, C.floor);
const B = (cx: number, cz: number, sx: number, sz: number, h: number, color: string, kind: Parameters<MapBuilder["box"]>[6], y0 = 0) =>
  m.box(cx, cz, sx, sz, h, color, kind, y0);

// Outer walls
B(0, -32.5, 66, 1, 7, C.outer, "wall");
B(0, 32.5, 66, 1, 7, C.outer, "wall");
B(-32.5, 0, 1, 64, 7, C.outer, "wall");
B(32.5, 0, 1, 64, 7, C.outer, "wall");

// Central platform with stairs north & south
B(0, 0, 12, 12, 2.4, C.platform, "platform");
for (let i = 1; i <= 5; i++) {
  const h = 2.4 - 0.4 * i;
  const zc = 6 + 0.6 * (i - 1) + 0.3;
  B(0, zc, 4, 0.6, h, C.stairs, "stairs");
  B(0, -zc, 4, 0.6, h, C.stairs, "stairs");
}
// Jump crates east & west of the platform
B(7, 0, 1.6, 1.6, 1.2, C.crate, "crate");
B(-7, 0, 1.6, 1.6, 1.2, C.crate, "crate");
// Platform cover
B(-3.5, 5.6, 3, 0.4, 1.1, C.cover, "cover", 2.4);
B(3.5, 5.6, 3, 0.4, 1.1, C.cover, "cover", 2.4);
B(-3.5, -5.6, 3, 0.4, 1.1, C.cover, "cover", 2.4);
B(3.5, -5.6, 3, 0.4, 1.1, C.cover, "cover", 2.4);
B(5.6, 2.2, 0.4, 2.6, 1.1, C.cover, "cover", 2.4);
B(-5.6, -2.2, 0.4, 2.6, 1.1, C.cover, "cover", 2.4);

// Corner buildings (open roof, two inner walls with doors)
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    B(18 * sx, 20.75 * sz, 0.6, 5.5, 4, C.building, "building");
    B(18 * sx, 29.25 * sz, 0.6, 5.5, 4, C.building, "building");
    B(20.6 * sx, 18 * sz, 5.8, 0.6, 4, C.building, "building");
    B(29.25 * sx, 18 * sz, 5.5, 0.6, 4, C.building, "building");
    // inside cover
    B(28 * sx, 28 * sz, 2.2, 2.2, 1.5, C.crate, "crate");
    B(28.3 * sx, 28.3 * sz, 1.2, 1.2, 1.1, C.crateDark, "crate", 1.5);
    B(22 * sx, 27.5 * sz, 1.4, 1.4, 1.0, C.crateDark, "crate");
  }
}

// Side areas: containers & crates (rotational symmetry)
const [c1, c2, c3, c4] = C.containers;
B(-8, 25, 6.5, 2.6, 2.7, c1, "container");
B(8, 23, 2.6, 6.5, 2.7, c2, "container");
B(0, 27, 3, 3, 1.4, C.crate, "crate");
B(0.2, 27.2, 1.5, 1.5, 1.0, C.crateDark, "crate", 1.4);

B(8, -25, 6.5, 2.6, 2.7, c3, "container");
B(-8, -23, 2.6, 6.5, 2.7, c4, "container");
B(0, -27, 3, 3, 1.4, C.crate, "crate");
B(-0.2, -27.2, 1.5, 1.5, 1.0, C.crateDark, "crate", 1.4);

B(25, -8, 2.6, 6.5, 2.7, c2, "container");
B(23, 8, 6.5, 2.6, 2.7, c3, "container");
B(27, 0, 3, 3, 1.4, C.crate, "crate");

B(-25, 8, 2.6, 6.5, 2.7, c4, "container");
B(-23, -8, 6.5, 2.6, 2.7, c1, "container");
B(-27, 0, 3, 3, 1.4, C.crate, "crate");

// Pillars
for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(11 * sx, 11 * sz, 1.4, 1.4, 4.5, C.pillar, "pillar");

// Mid cover walls
B(14, 0, 0.5, 4, 1.2, C.cover, "cover");
B(-14, 0, 0.5, 4, 1.2, C.cover, "cover");
B(0, 14, 4, 0.5, 1.2, C.cover, "cover");
B(0, -14, 4, 0.5, 1.2, C.cover, "cover");

// Scattered crates
B(11, -4, 1.5, 1.5, 1.5, C.crate, "crate");
B(-11, 4, 1.5, 1.5, 1.5, C.crate, "crate");
B(4, 12, 1.5, 1.5, 1.5, C.crate, "crate");
B(-4, -12, 1.5, 1.5, 1.5, C.crate, "crate");

// ------------------------------------------------------------------ decor (visual, small)
// Solid props stay in the corners of the corner buildings, away from doors, lanes and spawns;
// everything else is flat on the floor, on the walls or out of reach.
for (const sx of [-1, 1]) {
  for (const sz of [-1, 1]) {
    m.prop("barrel", 30.9 * sx, 19.6 * sz); // corner building, back corner
    m.prop("cartons", 19.4 * sx, 30.9 * sz, { r: 0.3 * sx * sz }); // corner building, other back corner
    m.prop("pallet", 30.4 * sx, 23.6 * sz, { r: 0.2, solid: false }); // flat on the floor
    m.deco({ t: "cable", a: [32 * sx, 6.9, 26 * sz], b: [26 * sx, 6.9, 32 * sz], sag: 0.3 }); // over the corner
    m.deco({ t: "antenna", x: 31.6 * sx, y: 7, z: 31.6 * sz, s: 2.6 });
  }
}
for (const [x, z] of [[-8, 22.6], [8, -22.6], [23, 5.6], [-23, -5.6]]) m.deco({ t: "oil", x, z, s: 0.6 });
for (const [x, z] of [[0, 19.5], [0, -19.5], [19.5, 0], [-19.5, 0]]) m.deco({ t: "manhole", x, z });
m.deco({ t: "grate", x: 6.6, z: 3.2, r: Math.PI / 2 });
m.deco({ t: "grate", x: -6.6, z: -3.2, r: Math.PI / 2 });
m.deco({ t: "hazard", x: 0, z: 9.35, w: 4, d: 0.3 });
m.deco({ t: "hazard", x: 0, z: -9.35, w: 4, d: 0.3 });
for (const u of [16.5, 19.5, 22.5]) {
  for (const s of [-1, 1]) {
    m.deco({ t: "paint", x: 0, z: u * s, w: 0.14, d: 1.4 });
    m.deco({ t: "paint", x: u * s, z: 0, w: 1.4, d: 0.14 });
  }
}
for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
  for (const u of [-16, 16]) m.deco({ t: "flood", x: -32 * nx + nz * u, y: 6.6, z: -32 * nz + nx * u, nx, nz });
  m.deco({ t: "ac", x: -32 * nx, y: 5.4, z: -32 * nz, nx, nz });
}

// Night: four lamps on the inner face of each outer wall
const lamps: LampDef[] = [];
for (const [nx, nz] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
  for (const u of [-24, -8, 8, 24]) lamps.push({ x: -32 * nx + nz * u, y: 4.4, z: -32 * nz + nx * u, nx, nz });
}

export const ARENA: MapDef = {
  id: "arena",
  name: "Arène",
  desc: "L'arène d'origine : plateforme centrale, quatre maisons d'angle, conteneurs.",
  boxes: m.boxes,
  spawns: [
    spawn(25, 0, 25), spawn(-25, 0, 25), spawn(25, 0, -25), spawn(-25, 0, -25),
    spawn(4, 0, 30), spawn(-4, 0, -30), spawn(30, 0, -4), spawn(-30, 0, 4),
    spawn(14, 0, 7), spawn(-14, 0, -7), spawn(14, 0, -7), spawn(-14, 0, 7),
    spawn(3, 2.4, 0), spawn(-3, 2.4, 0),
    spawn(8, 0, 30), spawn(-8, 0, -30),
  ],
  closeSpawns: [
    spawn(3, 2.4, 0), spawn(-3, 2.4, 0), spawn(0, 0, 10.5), spawn(0, 0, -10.5),
    spawn(8, 0, 8), spawn(-8, 0, 8), spawn(8, 0, -8), spawn(-8, 0, -8),
    spawn(14, 0, 7), spawn(-14, 0, -7), spawn(14, 0, -7), spawn(-14, 0, 7),
  ],
  halfX: 32,
  halfZ: 32,
  floor: { tile: 4, grout: "#a8977a", color: (_x, _z, odd) => (odd ? "#dfcca2" : "#e9d9b4") },
  scenery: "hills",
  land: "#a7c47a",
  lamps,
  decor: m.decor,
  podium: { x: 0, y: 2.4, z: 0, yaw: 0 }, // top of the central platform
};
