// "Quai 9": a container terminal at the water's edge (76 x 68 m). Original design.
//   West   — brick warehouse (red + safety yellow), steel mezzanine on pillars, shelving
//   Centre — container yard (multicolour on asphalt), gantry crane holding a container over the plaza
//   North  — control tower deck (3.2 m) looking down the yard, truck parking to its west
//   East   — the quay (light concrete, timber edge): bollards, cargo, raised office quay (1.2 m)
//   South  — loading docks (1.2 m) with trailers backed against them
// A service road (x 16..21) runs the full length between the yard and the quay.
import { MapBuilder, spawn, type MapDef, type LampDef } from "./builder";

const C = {
  floor: "#6e7176",
  fence: "#8e969c",
  brick: "#a5503d",
  steel: "#6e7f8f",
  steelDark: "#4f5d6b",
  yellow: "#e2b229",
  concrete: "#a3a39b",
  quayConcrete: "#b4b4ac",
  tower: "#7d8c99",
  cabin: "#e3e0d6",
  barrier: "#d3cfc4",
  crate: "#c98b46",
  crateDark: "#a86e33",
  shutter: "#8a96a3",
  black: "#2f3338",
  orange: "#c8552f", blue: "#2f6db5", teal: "#2e8b80", ochre: "#d9a032",
  purple: "#7d3f8c", red: "#b83a3a", green: "#3f7f4a", grey: "#8a8f96",
};

const HX = 38, HZ = 34;
const m = new MapBuilder(HX, HZ, C.floor);

// ------------------------------------------------------------------ outer fence (7 m)
m.box(0, HZ + 0.5, HX * 2 + 2, 1, 7, C.fence, "wall");
m.box(0, -HZ - 0.5, HX * 2 + 2, 1, 7, C.fence, "wall");
m.box(-HX - 0.5, 0, 1, HZ * 2, 7, C.fence, "wall");
m.box(HX + 0.5, 0, 1, HZ * 2, 7, C.fence, "wall");

// ------------------------------------------------------------------ warehouse (west)
// interior x -38..-20.6, z -6..26; east wall with two 4 m doorways, one door north and south
const WH = 6.5;
m.rect(-20.6, -6.6, -20, 0.5, WH, C.brick, "building");
m.rect(-20.6, 4.5, -20, 15.5, WH, C.brick, "building");
m.rect(-20.6, 19.5, -20, 26.6, WH, C.brick, "building");
m.rect(-20.6, 0.5, -20, 4.5, WH - 4, C.brick, "building", 4); // lintels
m.rect(-20.6, 15.5, -20, 19.5, WH - 4, C.brick, "building", 4);
m.rect(-38, 26, -31, 26.6, WH, C.brick, "building");
m.rect(-27, 26, -20.6, 26.6, WH, C.brick, "building");
m.rect(-31, 26, -27, 26.6, WH - 4, C.brick, "building", 4);
m.rect(-38, -6.6, -30.5, -6, WH, C.brick, "building");
m.rect(-26.5, -6.6, -20.6, -6, WH, C.brick, "building");
m.rect(-30.5, -6.6, -26.5, -6, WH - 4, C.brick, "building", 4);
// steel mezzanine along the west wall (deck 3.0 m on pillars, walkable underneath)
m.rect(-38, -6, -33, 26, 0.3, C.steel, "platform", 2.7);
for (const z of [-3, 3, 13, 18, 24]) m.box(-33.4, z, 0.4, 0.4, 2.7, C.steelDark, "pillar");
m.stairs(-28.8, 7.5, -1, 0, 2, 3, C.yellow);
m.stairs(-28.8, 21, -1, 0, 2, 3, C.yellow);
m.rect(-33.1, -6, -33, 6.5, 1, C.yellow, "rail", 3);
m.rect(-33.1, 8.5, -33, 20, 1, C.yellow, "rail", 3);
m.rect(-33.1, 22, -33, 26, 1, C.yellow, "rail", 3);
// shelving and goods
m.rect(-27.5, -3.5, -26.3, 3, 2.6, C.steelDark, "block");
m.rect(-27.5, 12, -26.3, 17.5, 2.6, C.steelDark, "block");
m.box(-23.5, 9.5, 1.4, 1.4, 1.4, C.crate, "crate");
m.box(-23.5, 11, 1.4, 1.4, 1.4, C.crate, "crate");
m.box(-23.4, 10.2, 1.2, 1.2, 1.1, C.crateDark, "crate", 1.4);
m.box(-30.5, 0, 1.5, 1.5, 1.2, C.crateDark, "crate");
m.box(-24, 22.5, 1.6, 1.6, 1.5, C.crate, "crate");
m.box(-29.5, 16, 1.3, 1.3, 1.0, C.crateDark, "crate");

// ------------------------------------------------------------------ container yard (centre)
const c20 = (cx: number, cz: number, alongX: boolean, color: string, y0 = 0) =>
  m.box(cx, cz, alongX ? 6.1 : 2.44, alongX ? 2.44 : 6.1, 2.6, color, "container", y0);
const c40 = (cx: number, cz: number, alongX: boolean, color: string, y0 = 0) =>
  m.box(cx, cz, alongX ? 12.2 : 2.44, alongX ? 2.44 : 12.2, 2.6, color, "container", y0);
c40(-13, 11, false, C.orange);
c20(-6.5, 18, true, C.teal); c20(-6.5, 18, true, C.blue, 2.6);
c40(6, 13.5, true, C.teal);
m.box(12.9, 13.5, 1.4, 1.4, 1.75, C.crate, "crate"); // steps up onto the long teal container
m.box(14.3, 13.5, 1.4, 1.4, 0.9, C.crateDark, "crate");
c20(13, 3, false, C.red);
c40(-7, -5, false, C.green); c20(-7, -8.05, false, C.ochre, 2.6);
c20(5, -9, true, C.purple);
c20(14, -10, false, C.blue); c20(14, -10, false, C.grey, 2.6);
c20(-13, -6, false, C.grey);
// gantry crane over the plaza, holding a container out of reach
for (const [x, z] of [[-3, -3], [-3, 8], [10, -3], [10, 8]]) m.box(x, z, 1, 1, 9.4, C.yellow, "pillar");
m.rect(-3.5, -3.5, 10.5, -2.5, 1, C.yellow, "block", 9.4);
m.rect(-3.5, 7.5, 10.5, 8.5, 1, C.yellow, "block", 9.4);
m.rect(2.5, -2.5, 4.5, 7.5, 0.6, C.steelDark, "block", 9.6);
c20(3.5, 2.5, true, C.red, 4.2);
for (const [x, z] of [[1, 1.5], [6, 1.5], [1, 3.5], [6, 3.5]]) m.box(x, z, 0.08, 0.08, 2.6, C.black, "block", 6.8);
// plaza cover
m.box(0.5, 6.4, 2.6, 0.6, 1.1, C.barrier, "cover");
m.box(7.2, -0.5, 0.6, 2.6, 1.1, C.barrier, "cover");
m.box(4.5, -4.2, 1.3, 1.3, 1.3, C.crate, "crate");

// ------------------------------------------------------------------ control tower (north)
m.rect(-6, 27, 8, HZ, 3.2, C.tower, "platform");
m.stairs(1, 22.8, 0, 1, 2.4, 3.2, C.yellow);
m.stairs(12.2, 30.5, -1, 0, 2, 3.2, C.yellow);
m.rect(-6, 31.5, 4, HZ, 2.8, C.cabin, "building", 3.2);
m.rect(-6, 27, -0.2, 27.15, 1, C.yellow, "rail", 3.2);
m.rect(2.2, 27, 8, 27.15, 1, C.yellow, "rail", 3.2);
m.rect(-6, 27.15, -5.85, 31.5, 1, C.yellow, "rail", 3.2);
m.rect(7.85, 27.15, 8, 29.5, 1, C.yellow, "rail", 3.2);
// truck parking west of the tower: a trailer on its wheels (shoot under it, can't crawl under)
c20(-13, 30.5, true, C.purple, 1.1);
m.box(-15.2, 30.5, 1.2, 2.2, 1.1, C.black, "block");
m.box(-10.8, 30.5, 1.2, 2.2, 1.1, C.black, "block");
m.box(-17.5, 23.5, 1.5, 1.5, 1.3, C.crate, "crate");
m.box(-8, 24.5, 3, 0.6, 1.1, C.barrier, "cover");

// ------------------------------------------------------------------ service road (x 16..21)
m.box(18.5, -6, 3, 0.6, 1.1, C.barrier, "cover");
m.box(17.6, 21, 1.3, 1.3, 1.3, C.crateDark, "crate");

// ------------------------------------------------------------------ quay (east)
// raised office quay (1.2 m, jumpable, with steps)
m.rect(26, 20, HX, HZ, 1.2, C.quayConcrete, "platform");
m.stairs(24.8, 24, 1, 0, 3, 1.2, C.yellow);
m.stairs(32, 18.8, 0, 1, 3, 1.2, C.yellow);
m.rect(31, 27, HX, HZ, 3.4, C.cabin, "building", 1.2);
m.box(28, 22.5, 1.4, 1.4, 1.4, C.crate, "crate", 1.2);
m.box(29.4, 22.5, 1.2, 1.2, 1, C.crateDark, "crate", 1.2);
// bollards along the edge
for (const z of [-28, -18, -8, 2, 12]) m.box(36.6, z, 0.6, 0.6, 0.7, C.black, "pillar");
// cargo
c20(24, 6, false, C.blue);
m.box(30, -2, 1.5, 1.5, 1.5, C.crate, "crate");
m.box(31.5, -2, 1.5, 1.5, 1.5, C.crate, "crate");
m.box(30.75, -2, 1.2, 1.2, 1.1, C.crateDark, "crate", 1.5);
m.box(26, -12, 4, 0.6, 1.1, C.barrier, "cover");
c20(33, -22, true, C.green); c20(33, -22, true, C.red, 2.6);
m.box(31, 12, 3, 0.6, 1.1, C.barrier, "cover");
// open shed in the south-east corner (roof out of reach)
m.rect(22, -33.6, 34, -27, 0.3, C.steel, "roof", 3.4);
for (const x of [22.3, 28, 33.7]) m.box(x, -27.3, 0.35, 0.35, 3.4, C.steelDark, "pillar");
m.box(25, -31.5, 1.4, 1.4, 1.4, C.crate, "crate");
m.box(30.5, -32, 1.6, 1.6, 1.1, C.crateDark, "crate");

// ------------------------------------------------------------------ loading docks (south)
m.rect(-18, -HZ, 12, -29, 1.2, C.concrete, "platform");
m.stairs(-20.4, -31.5, 1, 0, 3, 1.2, C.yellow);
m.stairs(4, -27.8, 0, -1, 2.4, 1.2, C.yellow);
for (const x of [-15, -9, -3, 7]) m.rect(x - 1.8, -HZ, x + 1.8, -33.85, 3.4, C.shutter, "door", 1.2); // roller shutters
for (const x of [-16.5, -7.5, 1.5, 10]) m.box(x, -28.9, 0.6, 0.2, 0.5, C.black, "block", 0.5); // dock bumpers
// trailers backed against the dock
c40(-12, -22.85, false, C.orange, 1.1);
m.box(-12, -27.6, 2.2, 1.2, 1.1, C.black, "block");
m.box(-12, -18.3, 2.2, 1.2, 1.1, C.black, "block");
c20(9, -25.9, false, C.teal, 1.1);
m.box(9, -27.9, 2.2, 1.0, 1.1, C.black, "block");
m.box(9, -23.9, 2.2, 1.0, 1.1, C.black, "block");
m.box(-1.5, -22, 1.4, 1.4, 1.3, C.crate, "crate");

// ------------------------------------------------------------------ south-west yard
m.rect(-35, -22, -31, -19.5, 2.2, "#5f7a62", "block"); // generator
m.box(-25, -16, 3, 0.6, 1.1, C.barrier, "cover");
m.box(-30, -11, 1.5, 1.5, 1.4, C.crate, "crate");
m.box(-28.6, -11.2, 1.2, 1.2, 1.0, C.crateDark, "crate");
m.box(-24.5, -29.5, 1.5, 1.5, 1.5, C.crate, "crate");
m.box(-34, -30, 2.6, 0.6, 1.1, C.barrier, "cover");

// ------------------------------------------------------------------ decor
// warehouse: goods under the mezzanine, barrels, walkway line, oil
m.prop("cartonStack", -36.4, -3.8);
m.prop("cartonStack", -36.3, 11.5, { r: 0.4 });
m.prop("cartons", -35.2, 23, { r: -0.2 });
m.prop("barrel", -36.9, 18.6); m.prop("barrel", -36.9, 19.5); m.prop("barrel", -36.1, 19.1);
m.prop("pallet", -30, 4.2, { r: 0.15, solid: false });
m.prop("pallet", -24.5, 3.3, { solid: false });
m.prop("cartons", -24.5, 3.3, { y: 0.12, r: 0.1 });
m.prop("gasCan", -26.9, 4.3, { r: 1.2 });
m.deco({ t: "paint", x: -32.6, z: 10, w: 0.14, d: 32, color: "#e2b229" });
m.deco({ t: "paint", x: -21.6, z: 10, w: 0.14, d: 32, color: "#e2b229" });
m.deco({ t: "oil", x: -25, z: 15.5, s: 0.7 });
m.deco({ t: "oil", x: -31, z: -3, s: 0.5 });
m.deco({ t: "ac", x: -20, y: 4.6, z: 8, nx: 1, nz: 0 });
m.deco({ t: "ac", x: -20, y: 4.6, z: 22.5, nx: 1, nz: 0 });
// yard: crane leg hazard, lane markings, oil, tyres, barrels, a pallet of cartons
for (const [x, z] of [[-3, -3], [-3, 8], [10, -3], [10, 8]]) {
  m.deco({ t: "hazard", x, z: z - 0.75, w: 1.5, d: 0.22 });
  m.deco({ t: "hazard", x, z: z + 0.75, w: 1.5, d: 0.22 });
}
for (const z of [-12, -8, -4, 12, 16, 20]) m.deco({ t: "paint", x: -9.8, z, w: 0.14, d: 2, color: "#e2b229" });
for (const x of [-1, 3, 7, 11]) m.deco({ t: "paint", x, z: 10.6, w: 2, d: 0.14, color: "#e2b229" });
for (const [x, z, s] of [[-2, -10, 0.8], [9.2, 5.6, 0.6], [-10.2, 8, 0.7]]) m.deco({ t: "oil", x, z, s });
m.deco({ t: "manhole", x: 3.5, z: -1.2 });
m.deco({ t: "manhole", x: -10.5, z: 21.5 });
m.prop("tires", -10.9, 3.4, { r: 0.3 });
m.prop("barrel", 1.0, 11.5); m.prop("barrel", 1.85, 11.3); m.prop("barrelSpilled", 9.6, -12.6, { r: 0.5, inset: 0.25 });
m.prop("pallet", 6.6, -5.6, { solid: false });
m.prop("cartonStack", 6.6, -5.6, { y: 0.12 });
m.prop("papers", 5, 0.6, { solid: false });
m.prop("planks", -15.6, -1, { r: 0.2, solid: false });
// north: parking lines, dumpster, power cable from the crane to the tower, roof fixtures
for (const x of [-18.6, -7.4]) m.deco({ t: "paint", x, z: 30.5, w: 0.14, d: 5, color: "#e8e4d8" });
m.prop("dumpster", -7.5, 27.8, { r: Math.PI / 2 });
m.deco({ t: "cable", a: [3.5, 9.4, 8.5], b: [1, 6, 31.5], sag: 1.2 });
m.deco({ t: "antenna", x: 2, y: 6, z: 33, s: 3 });
m.deco({ t: "vent", x: -3, y: 6, z: 33 });
m.deco({ t: "antenna", x: 35, y: 4.6, z: 31, s: 2 });
// service road: centre dashes, cones, barrier, street lights (pole collision only)
for (let z = -30; z <= 30; z += 4) m.deco({ t: "paint", x: 18.5, z, w: 0.14, d: 1.8, color: "#e8e4d8" });
m.prop("cone", 16.8, -2); m.prop("cone", 16.8, 1.6); m.prop("cone", 20.3, -15.2);
m.prop("roadBarrier", 18.5, 9, { r: 0.1 });
for (const z of [-18, 6]) {
  m.prop("streetLight", 16.25, z, { r: -Math.PI / 2, solid: false });
  m.box(16.25, z, 0.3, 0.3, 4.5, "#000000", "prop");
}
// quay: water tank, pipes, tyres, timber edge line, cables to the fence
m.prop("waterTank", 34.5, 16.2);
m.prop("pipes", 26, -6.5);
m.prop("tires", 33.4, -29.4);
m.prop("pallet", 31, 6, { r: 0.4, solid: false });
m.prop("palletBroken", 27.5, -17, { r: 1, solid: false });
m.deco({ t: "hazard", x: 33.9, z: 0, w: 0.25, d: 52, r: 0 });
m.deco({ t: "oil", x: 29, z: -8, s: 0.6 });
m.deco({ t: "grate", x: 22, z: 14 });
m.deco({ t: "cable", a: [34.5, 4.6, 27], b: [HX, 6.8, 18], sag: 0.6 });
// loading docks: edge stripes, goods on the dock, cones by the trailers
m.deco({ t: "hazard", x: -3, z: -29.17, y: 1.2, w: 30, d: 0.3 });
m.prop("pallet", -10, -32.6, { y: 1.2, solid: false });
m.prop("cartonStack", -6.5, -32.9, { y: 1.2 });
m.prop("barrel", -16.2, -32.9, { y: 1.2 }); m.prop("barrel", -15.3, -33.2, { y: 1.2 });
m.prop("cone", -9.6, -16.2); m.prop("cone", 6.6, -22.4);
m.deco({ t: "oil", x: -12, z: -14.2, s: 0.7 });
// south-west yard: broken car, gas tanks by the generator, debris
m.prop("brokenCar", -34.5, -26.3, { r: 0.3, inset: 0.2 });
m.prop("gasTank", -30.4, -21.2); m.prop("gasTank", -30.3, -20.1);
m.prop("debris", -26, -21, { r: 0.6, solid: false });
m.prop("sandbagsSmall", -21.8, -24.5, { r: 0.2 });
// fence tops: floodlights
for (const x of [-26, 0, 26]) m.deco({ t: "flood", x, y: 6.6, z: HZ, nx: 0, nz: -1 });
for (const x of [-20, 20]) m.deco({ t: "flood", x, y: 6.6, z: -HZ, nx: 0, nz: 1 });
for (const z of [-24, 24]) m.deco({ t: "flood", x: -HX, y: 6.6, z, nx: 1, nz: 0 });

// ------------------------------------------------------------------ night lamps
const L = (x: number, y: number, z: number, nx: number, nz: number, pool?: number): LampDef => ({ x, y, z, nx, nz, pool });
const lamps: LampDef[] = [
  // warehouse
  L(-20.6, 4.6, 10, -1, 0), L(-20.6, 4.6, 23, -1, 0), L(-38, 5, 2, 1, 0, 7), L(-38, 5, 16, 1, 0, 7),
  // fence
  L(-14, 5, HZ, 0, -1), L(15, 5, HZ, 0, -1), L(-28, 5.2, -HZ, 0, 1), L(-10, 5.2, -HZ, 0, 1), L(5, 5.2, -HZ, 0, 1),
  L(HX, 5, -12, -1, 0), L(HX, 5, 4, -1, 0), L(-HX, 5, -22, 1, 0), L(-23.5, 5, -6.6, 0, -1),
  // yard and quay
  L(-11.78, 2.2, 11, 1, 0, 6), L(6, 2.2, 12.28, 0, -1, 6), L(12.78, 4, -10, -1, 0, 7), L(-5.78, 2.2, -1, 1, 0, 6),
  L(1, 5.4, 31.5, 0, -1, 8), L(34.5, 3.6, 27, 0, -1, 7), L(24, 2.2, 2.95, 0, -1, 6),
];

export const DOCKS: MapDef = {
  id: "docks",
  name: "Quai 9",
  desc: "Terminal portuaire : entrepôt et mezzanine, parc à conteneurs sous la grue, tour de contrôle, quai.",
  boxes: m.boxes,
  spawns: [
    // warehouse
    spawn(-24, 0, -2), spawn(-35.5, 0, 1), spawn(-24, 0, 24), spawn(-35.5, 3, 15),
    // yard
    spawn(-10.5, 0, -1), spawn(-1.5, 0, 16), spawn(9.5, 0, -5),
    // north
    spawn(-14, 0, 25.5), spawn(-8, 0, 31), spawn(4, 3.2, 29.5, Math.PI),
    // quay
    spawn(36, 0, -14), spawn(29, 0, 8), spawn(28, 1.2, 31), spawn(24, 0, -30),
    // loading docks and south-west
    spawn(-4, 1.2, -31.5), spawn(10, 1.2, -31.5), spawn(-30, 0, -25), spawn(-24, 0, -11),
    // service road
    spawn(18.5, 0, 28), spawn(15, 0, -31),
  ],
  closeSpawns: [
    spawn(0, 0, 1), spawn(7, 0, 3), spawn(3.5, 0, 9.5), spawn(3, 0, -5.5),
    spawn(-2, 0, 5), spawn(8.5, 0, 9.5), spawn(-4, 0, -6), spawn(10, 0, 0),
    spawn(-1, 0, -1.5), spawn(5, 0, -2), spawn(-1.5, 0, 10.5), spawn(8, 0, -6),
  ],
  halfX: HX,
  halfZ: HZ,
  floor: {
    tile: 4,
    grout: "#4f5155",
    color: (x, z, odd) => {
      if (x < -20.6 && z > -6 && z < 26) return odd ? "#b2ada2" : "#bab5aa"; // warehouse
      if (x > 34) return odd ? "#7f6143" : "#8a6a4a"; // timber quay edge
      if (x > 21) return odd ? "#a6aaac" : "#aeb2b4"; // quay
      if (z < -24) return odd ? "#9c9a93" : "#a4a29b"; // loading docks
      return odd ? "#676a6f" : "#6e7176"; // asphalt
    },
  },
  scenery: "harbor",
  land: "#8b8f85",
  lamps,
  decor: m.decor,
  podium: { x: 2, y: 0, z: -1, yaw: 0 },
};
