// "Soukara": an original sun-baked desert village (72 x 72 m), plaster walls, archways and alleys.
//   Mid    — the Grand-Rue, a long north-south street (long sightlines) with a fountain plaza in
//            the middle, a terrace overlooking it on the east side and a high arch at the south lane
//   West   — the souk (ochre walls, terracotta floor): stalls under red/saffron/indigo awnings,
//            a low terrace against the west wall
//   East   — the riad (whitewash, teal doors, tiled courtyard): well, palms, an upper gallery
//   North  — lane behind the houses, a big roof terrace in the north-west, the north gate
//   South  — lane under the arch, the caravanserai yard with a shaded stable and a raised dais
// Side areas are linked to mid by two arched passages beside the plaza and by the two lanes.
import { MapBuilder, spawn, type MapDef, type LampDef } from "./builder";

const C = {
  sand: "#e2c896",
  wall: "#d8bd8e",
  house: "#e0c595",
  houseB: "#d9b884",
  ochre: "#d7a35f",
  terracotta: "#d08c6c",
  white: "#efe6d6",
  adobe: "#b98a5e",
  terrace: "#cdb48a",
  stone: "#cdbb9a",
  teal: "#2f8f8a",
  blue: "#3a6ea5",
  wood: "#8a5a32",
  table: "#9a6a3f",
  red: "#b8442f",
  saffron: "#e0a21f",
  indigo: "#3b4f9a",
  crate: "#c98b46",
  crateDark: "#a86e33",
  palm: "#7a5a3a",
};

const H = 36;
const m = new MapBuilder(H, H, C.sand);
const door = (x0: number, z0: number, x1: number, z1: number, h: number, color: string) => m.rect(x0, z0, x1, z1, h, color, "door");

// ------------------------------------------------------------------ outer walls (7 m)
m.box(0, H + 0.5, H * 2 + 2, 1, 7, C.wall, "wall");
m.box(0, -H - 0.5, H * 2 + 2, 1, 7, C.wall, "wall");
m.box(-H - 0.5, 0, 1, H * 2, 7, C.wall, "wall");
m.box(H + 0.5, 0, 1, H * 2, 7, C.wall, "wall");
// big wooden gates in the north and south walls (decor, flat against the wall)
door(-2.2, H - 0.15, 2.2, H, 4.6, C.wood);
door(-2.2, -H, 2.2, -H + 0.15, 4.6, C.wood);

// ------------------------------------------------------------------ houses along mid
// west side: x -14..-5, plaza x -9..9 / z -8..8, west passage z -3..3 under an arch
m.rect(-14, 8, -5, 20, 5.5, C.house, "building");
m.rect(-14, 3, -9, 8, 5, C.houseB, "building");
m.rect(-14, -8, -9, -3, 5, C.houseB, "building");
m.rect(-14, -20, -5, -8, 6, C.house, "building");
m.rect(-12, -3, -11, 3, 1.6, C.houseB, "arch", 2.8);
// east side: terrace (3.2 m) in front of a taller house, east passage z -1..5 under an arch
m.rect(5, 8, 9, 20, 3.2, C.terrace, "platform");
m.rect(9, 8, 14, 20, 5.5, C.house, "building");
m.rect(9, 5, 14, 8, 5, C.houseB, "building");
m.rect(9, -8, 14, -1, 5, C.houseB, "building");
m.rect(5, -20, 14, -8, 5.5, C.house, "building");
m.rect(11, -1, 12, 5, 1.6, C.houseB, "arch", 2.8);
m.stairs(6.5, 3.8, 0, 1, 1.8, 3.2, C.stone); // outdoor stairs from the plaza up to the terrace
m.rect(5, 8.3, 5.3, 20, 0.9, C.terrace, "cover", 3.2); // parapets
m.rect(5.3, 19.7, 9, 20, 0.9, C.terrace, "cover", 3.2);
m.rect(7.4, 8, 9, 8.3, 0.9, C.terrace, "cover", 3.2);
// high arch over mid at the south lane (out of reach)
m.rect(-5, -20.6, 5, -19.4, 1.2, C.houseB, "arch", 4.2);
// doors on the street
door(-5.15, 12, -5, 13.3, 2.3, C.teal);
door(-5.15, -14, -5, -12.7, 2.3, C.blue);
door(5, -15, 5.15, -13.7, 2.3, C.wood);
door(-9.15, 5, -9, 6.3, 2.2, C.wood);
// fountain in the plaza
m.rect(-2, -2, 2, 2, 0.7, C.stone, "cover");
m.box(0, 0, 0.8, 0.8, 1.6, C.stone, "pillar", 0.7);
m.box(0, 0, 1.8, 1.8, 0.25, C.stone, "block", 2.3);
// cover along mid
m.box(-3.6, 23.5, 1.3, 1.3, 1.2, C.crate, "crate");
m.box(3.4, -23, 1.3, 1.3, 1.2, C.crateDark, "crate");
m.box(3.6, 14, 1.2, 1.2, 1.1, C.crate, "crate");
m.box(-3.5, -12, 1.2, 1.2, 1.1, C.crate, "crate");

// ------------------------------------------------------------------ souk (west, x -36..-14)
m.rect(-H, -20, -31, -6, 5.5, C.ochre, "building");
m.rect(-H, 6, -31, 20, 5.5, C.ochre, "building");
m.rect(-H, -6, -30, 6, 2, C.terrace, "platform"); // low terrace against the west wall
m.stairs(-27.6, 0, -1, 0, 2.4, 2, C.stone);
m.rect(-30.3, -6, -30, -1.2, 0.8, C.terrace, "cover", 2);
m.rect(-30.3, 1.2, -30, 6, 0.8, C.terrace, "cover", 2);
door(-31, -13.6, -30.85, -12.4, 2.3, C.indigo);
door(-31, 12.4, -30.85, 13.6, 2.3, C.red);
// stalls: table + awning on two poles
const stall = (x: number, z: number, cloth: string) => {
  m.rect(x - 0.5, z - 1.3, x + 0.5, z + 1.3, 1, C.table, "cover");
  m.rect(x - 1, z - 1.6, x + 2, z + 1.6, 0.12, cloth, "roof", 2.7);
  m.box(x + 1.85, z - 1.45, 0.12, 0.12, 2.7, C.wood, "pillar");
  m.box(x + 1.85, z + 1.45, 0.12, 0.12, 2.7, C.wood, "pillar");
};
stall(-24, -14, C.red); stall(-24, -8, C.saffron); stall(-24, 8, C.indigo); stall(-24, 14, C.red);
stall(-20, -11, C.indigo); stall(-20, 11, C.saffron);
m.box(-21, 0, 1.4, 1.4, 1.4, C.crate, "crate"); // goods in the souk square
m.box(-19.6, 0.4, 1.2, 1.2, 1.0, C.crateDark, "crate");
m.box(-20.8, 0.2, 1.1, 1.1, 0.9, C.crateDark, "crate", 1.4);

// ------------------------------------------------------------------ north (z 20..36)
m.rect(-H, 26, -18, H, 3.2, C.terrace, "platform"); // roof terrace
m.stairs(-22, 21.8, 0, 1, 2, 3.2, C.stone);
m.rect(-H, 26, -23, 26.3, 0.9, C.terracotta, "cover", 3.2);
m.rect(-21, 26, -18, 26.3, 0.9, C.terracotta, "cover", 3.2);
m.rect(-18.3, 26.3, -18, H, 0.9, C.terracotta, "cover", 3.2);
m.rect(-34, 31, -28, H, 2.6, C.terracotta, "building", 3.2); // roof room
m.rect(-18, 29, -5, H, 5.5, C.terracotta, "building");
m.rect(5, 28, H, H, 5, C.terracotta, "building");
door(-12, 28.85, -10.8, 29, 2.3, C.teal);
door(16, 27.85, 17.2, 28, 2.3, C.blue);
door(28, 27.85, 29.2, 28, 2.3, C.wood);
m.box(-2, 32, 1.4, 1.4, 1.3, C.crate, "crate");
m.box(3, 33.5, 1.2, 1.2, 1.1, C.crateDark, "crate");
m.box(11, 23.5, 1.3, 1.3, 1.2, C.crate, "crate");
m.box(-28, 23, 1.2, 1.2, 1.1, C.crateDark, "crate");

// ------------------------------------------------------------------ riad (east, x 18..36, z -12..12)
m.rect(18, -12, 18.8, -2, 4.5, C.white, "building");
m.rect(18, 2, 18.8, 12, 4.5, C.white, "building");
m.rect(18, -2, 18.8, 2, 1.7, C.white, "arch", 2.8);
m.rect(18.8, 11.2, 25, 12, 4.5, C.white, "building");
m.rect(28, 11.2, H, 12, 4.5, C.white, "building");
m.rect(25, 11.2, 28, 12, 1.7, C.white, "arch", 2.8);
m.rect(18.8, -12, 22, -11.2, 4.5, C.white, "building");
m.rect(25, -12, H, -11.2, 4.5, C.white, "building");
m.rect(22, -12, 25, -11.2, 1.7, C.white, "arch", 2.8);
// upper gallery along the east wall, on pillars, with two stairs
m.rect(31, -11.2, H, 11.2, 0.3, C.terrace, "platform", 2.7);
for (const z of [-6, -1.5, 3, 6.6]) m.box(31.3, z, 0.5, 0.5, 2.7, C.white, "pillar");
m.stairs(26.8, 9, 1, 0, 2, 3, C.stone);
m.stairs(26.8, -9.5, 1, 0, 2, 3, C.stone);
m.rect(31, -8.5, 31.25, 8, 0.9, C.white, "cover", 3);
m.rect(31, 10, 31.25, 11.2, 0.9, C.white, "cover", 3);
m.rect(31, -11.2, 31.25, -10.5, 0.9, C.white, "cover", 3);
// well, palms in planters
m.rect(25, -1.2, 27.4, 1.2, 0.9, C.stone, "cover");
m.box(25.3, 0, 0.25, 0.25, 2.2, C.wood, "pillar", 0.9);
m.box(27.1, 0, 0.25, 0.25, 2.2, C.wood, "pillar", 0.9);
m.rect(25.2, -0.15, 27.2, 0.15, 0.2, C.wood, "block", 3.1);
for (const z of [6, -6]) {
  m.box(22, z, 1.4, 1.4, 0.8, C.teal, "cover");
  m.box(22, z, 0.5, 0.5, 5.4, C.palm, "pillar", 0.8);
}
m.box(28.5, -5, 1.3, 1.3, 1.2, C.crate, "crate");
door(H - 0.15, -10.5, H, -9.3, 2.3, C.teal);
door(18.8, 7, 18.95, 8.2, 2.3, C.teal);
// north-east block and alley houses
m.rect(30, 14, H, 20, 5, C.white, "building");
m.box(16, 15, 1.3, 1.3, 1.2, C.crateDark, "crate");
m.box(16.2, -15.5, 1.4, 1.4, 1.3, C.crate, "crate");

// ------------------------------------------------------------------ south (z -36..-20)
m.rect(-H, -H, -24, -28, 5, C.adobe, "building");
m.rect(-14, -H, -5, -29, 4.5, C.adobe, "building");
door(-30.6, -28, -29.4, -27.85, 2.3, C.wood);
m.rect(28, -20, H, -14, 4.5, C.adobe, "building");
// caravanserai: shaded stable along the south wall, raised dais in the corner
m.rect(8, -H, 22, -32.5, 0.25, C.wood, "roof", 2.9);
for (const x of [8.3, 13, 17.5, 21.7]) m.box(x, -32.8, 0.3, 0.3, 2.9, C.wood, "pillar");
m.box(11, -34.6, 1.4, 1.4, 1.2, C.crate, "crate");
m.box(19.5, -34.4, 1.6, 1.6, 1.4, C.crateDark, "crate");
m.rect(26, -H, H, -28, 2.4, C.adobe, "platform");
m.stairs(29, -25, 0, -1, 2, 2.4, C.stone);
m.rect(26, -28.3, 28, -28, 0.8, C.adobe, "cover", 2.4);
m.rect(30, -28.3, H, -28, 0.8, C.adobe, "cover", 2.4);
m.rect(26, -H, 26.3, -28.3, 0.8, C.adobe, "cover", 2.4);
m.box(14, -27.5, 1.4, 1.4, 1.3, C.crate, "crate");
m.box(22.5, -24, 2.6, 0.7, 1.1, C.stone, "cover");
m.box(-20, -32, 1.4, 1.4, 1.3, C.crate, "crate");
m.box(-18.6, -32.2, 1.2, 1.2, 1.0, C.crateDark, "crate");
m.box(-28, -23, 2.6, 0.7, 1.1, C.stone, "cover");
m.box(0, -31, 2.6, 0.7, 1.1, C.stone, "cover");

// ------------------------------------------------------------------ decor
/** Terracotta jar with its collision box. */
const jar = (x: number, z: number, s = 1) => {
  m.deco({ t: "jar", x, y: 0, z, s });
  m.box(x, z, 0.46 * s, 0.46 * s, 0.82 * s, "#000000", "prop");
};
// mid: jars by the doors, a cart of planks, sand along the walls, lantern strings high across
jar(-5.6, 14.2); jar(-5.6, 14.9, 0.8);
jar(5.6, -12.9); jar(-9.6, 6.9, 0.9);
m.prop("planks", 3.6, 25, { r: 0.4, solid: false });
m.prop("sandbagsSmall", -3.4, 31, { r: 0.1 }); // grain sacks by the north gate
for (const [x, z, r] of [[-4.4, -30, 0], [4.4, 27, 0], [-34.9, 23.5, Math.PI / 2], [34.9, 23, Math.PI / 2], [-12, -34.9, 0], [30, 34.9, 0], [8.6, -24, 0]] as const) {
  m.deco({ t: "sand", x, z, r });
}
m.deco({ t: "cable", a: [-5, 5, -14], b: [5, 5, -14], sag: 0.5, lanterns: true });
m.deco({ t: "cable", a: [-9.5, 5, 20], b: [-9.5, 4.8, 29], sag: 0.6, lanterns: true });
m.deco({ t: "cable", a: [-10, 5.2, -20], b: [-10, 4.4, -29], sag: 0.4, lanterns: true });
m.deco({ t: "cable", a: [15, 4.8, 28], b: [15, 4.8, 20.6], sag: 0.4, lanterns: true });
// roofs: antennas, vents, air conditioners high on the walls
m.deco({ t: "antenna", x: -10, y: 5.5, z: 14, s: 2.2 });
m.deco({ t: "antenna", x: 10, y: 5.5, z: -14, s: 2 });
m.deco({ t: "vent", x: -11, y: 6, z: -15 });
m.deco({ t: "vent", x: 12, y: 5.5, z: 14 });
m.deco({ t: "antenna", x: -12, y: 5.5, z: 33, s: 2.6 });
m.deco({ t: "ac", x: 22, y: 4.2, z: 28, nx: 0, nz: -1, color: "#e8e4dc" });
m.deco({ t: "ac", x: -16, y: 4.4, z: 29, nx: 0, nz: -1, color: "#e8e4dc" });
// souk: rugs, goods on the stalls, grain sacks, jars, cartons
for (const [z, c] of [[-17, "#a8322a"], [9, "#2d3e7a"], [17, "#c0782a"]] as const) m.deco({ t: "rug", x: -31, y: 3.3, z, nx: 1, nz: 0, color: c });
m.deco({ t: "rug", x: -14, y: 3.3, z: 13, nx: -1, nz: 0, color: "#7a2d5a" });
m.deco({ t: "rug", x: -14, y: 3.3, z: -14, nx: -1, nz: 0, color: "#2f6f5f", w: 1.2 });
for (const [x, z] of [[-24, -14], [-24, -8], [-24, 8], [-24, 14], [-20, -11], [-20, 11]]) m.deco({ t: "goods", x, y: 1, z });
m.prop("sandbagsSmall", -30.2, -19, { r: Math.PI / 2 + 0.1 });
m.prop("cartons", -15.2, -18.6, { r: 0.4 });
jar(-30.6, -8.4); jar(-30.6, 8.4, 0.9);
m.prop("palletBroken", -17, 4.6, { r: 0.7, solid: false });
// riad: palms, jars, lantern string over the courtyard
for (const z of [6, -6]) m.deco({ t: "palmTop", x: 22, y: 6.2, z, s: 1 });
jar(19.5, -10.4); jar(19.4, 10.4, 0.9); jar(30.2, 10.6, 0.8);
m.deco({ t: "cable", a: [21, 4.5, 11.2], b: [21, 4.5, -11.2], sag: 0.35, lanterns: true });
// south: caravanserai sacks and barrels, an old car in the potters' yard, debris
m.prop("sandbags", 10.6, -34.4);
m.prop("barrel", 21.4, -30.6); m.prop("barrel", 22.2, -30.3);
m.prop("brokenCar", -20.5, -27.6, { r: 1.35, inset: 0.2 });
m.prop("debris", -10, -24, { r: 0.4, solid: false });
m.prop("planks", 30.5, -24.3, { r: 1.3, solid: false });
m.prop("cartons", 33.8, -34.7, { y: 2.4 });

// ------------------------------------------------------------------ night lanterns
const L = (x: number, y: number, z: number, nx: number, nz: number, pool?: number): LampDef => ({ x, y, z, nx, nz, pool });
const lamps: LampDef[] = [
  L(-5, 3.6, 15, 1, 0, 7), L(5, 3.6, -14, -1, 0, 7), L(-7, 3.6, -8, 0, 1, 7), L(7, 3.6, -8, 0, 1, 7),
  L(-11, 3.6, 29, 0, -1, 7), L(15, 3.6, 28, 0, -1, 7), L(28, 3.6, 28, 0, -1, 7),
  L(-10, 3.6, -20, 0, -1, 7), L(10, 3.6, -20, 0, -1, 7),
  L(-31, 3.6, -15, 1, 0, 7), L(-31, 3.6, 15, 1, 0, 7),
  L(21, 3.4, 11.2, 0, -1, 7), L(18.8, 3.4, -7, 1, 0, 7), L(H, 4.6, 0, -1, 0, 7),
  L(3.5, 5, H, 0, -1), L(-3.5, 5, H, 0, -1), L(-3.5, 4.8, -H, 0, 1), L(31, 5, -H, 0, 1, 7),
  L(-31, 5.2, 31, 0, -1, 7), L(-24, 3.6, -30, 1, 0, 7), L(30, 3.6, 17, -1, 0, 7),
];

export const DESERT: MapDef = {
  id: "desert",
  name: "Soukara",
  desc: "Village du désert : la Grand-Rue et sa fontaine, le souk à l'ouest, le riad à l'est, ruelles et terrasses.",
  boxes: m.boxes,
  spawns: [
    // souk
    spawn(-29, 0, -16), spawn(-28, 0, 17), spawn(-33, 2, 0), spawn(-16, 0, 1),
    // north
    spawn(-24, 3.2, 31), spawn(0, 0, 30), spawn(-10, 0, 23), spawn(13, 0, 23),
    // riad and east
    spawn(24, 0, 8, Math.PI * 0.8), spawn(33.5, 3, -4), spawn(21, 0, -8), spawn(25, 0, 16), spawn(16, 0, -6),
    // south
    spawn(31, 2.4, -32), spawn(15, 0, -34.5), spawn(0, 0, -33), spawn(-18, 0, -30), spawn(-30, 0, -24),
  ],
  closeSpawns: [
    spawn(-6, 0, 0), spawn(6, 0, 0), spawn(0, 0, 5.5), spawn(0, 0, -5.5),
    spawn(-6.5, 0, 6), spawn(6.5, 0, -6), spawn(-6.5, 0, -6), spawn(4, 0, 6),
    spawn(0, 0, 11), spawn(0, 0, -11), spawn(-12, 0, 0), spawn(11, 0, 2),
  ],
  halfX: H,
  halfZ: H,
  floor: {
    tile: 3,
    grout: "#a88f68",
    color: (x, z, odd) => {
      if (x > 18.8 && Math.abs(z) < 11.2) return odd ? "#8fbab4" : "#e8dfd0"; // riad tiles
      if (x < -14 && Math.abs(z) < 20) return odd ? "#c98d64" : "#d39a70"; // souk terracotta
      if (Math.abs(x) < 5 || (Math.abs(x) < 9 && Math.abs(z) < 8)) return odd ? "#cfbb93" : "#d9c7a2"; // paving
      return odd ? "#dcc08b" : "#e2c896"; // sand
    },
  },
  scenery: "desert",
  land: "#d9b77e",
  lamps,
  decor: m.decor,
  podium: { x: -4, y: 0, z: 3, yaw: Math.PI / 2 },
};
