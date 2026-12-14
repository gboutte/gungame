// "Marché Commun": an office building and its car park in a business park of Nantes (74 x 34 m),
// modelled on the real plot at 26 bis rue du Marché Commun, turned so the building runs east-west.
//   Centre — the two-storey office building (46 x 12 m), closed for now: a solid block to fight around
//   South  — entrance canopy, planting strip, a row of parking spaces, the main lane
//   East   — two rows of parking spaces either side of a lane, lawn with trees
//   North  — narrow service alley behind the building
//   West   — driveway from the street: gate, hedge, bike shelter
import { MapBuilder, spawn, type MapDef, type LampDef } from "./builder";

const C = {
  asphalt: "#63666b",
  fence: "#8e969c",
  hedge: "#4b7340",
  leaves: "#5c8a47",
  trunk: "#6b4f38",
  facade: "#d8d5ca",
  ends: "#5b646e",
  glass: "#3d586e",
  glassDark: "#2c3640",
  canopy: "#4a525a",
  neighbour: "#565b63",
  roofUnit: "#9aa0a6",
  skylight: "#cfd6da",
  black: "#2a2d31",
  white: "#e6e4dc",
  totem: "#2f6db5",
  carRed: "#b83a3a", carBlue: "#2f5f9e", carGrey: "#8a8f96", carWhite: "#dedcd4",
  carBlack: "#3a3d42", carGreen: "#3f6f55", carSand: "#bfae8a",
};

const HX = 37, HZ = 17;
const m = new MapBuilder(HX, HZ, C.asphalt);

// ------------------------------------------------------------------ boundary (7 m, hedges inside)
m.box(0, HZ + 0.5, HX * 2 + 2, 1, 7, C.fence, "wall");
m.box(0, -HZ - 0.5, HX * 2 + 2, 1, 7, C.fence, "wall");
m.box(-HX - 0.5, 0, 1, HZ * 2, 7, C.fence, "wall");
m.box(HX + 0.5, -8, 1, 18, 7, C.fence, "wall");
m.box(HX + 0.5, 9, 1, 16, 8, C.neighbour, "building"); // the neighbouring workshop
m.rect(-HX, 16.2, 21, HZ, 1.6, C.hedge, "block");
m.rect(-25, -HZ, HX, -16.2, 1.6, C.hedge, "block");
m.rect(-HX, -9, -36.2, 13, 1.6, C.hedge, "block");
m.rect(-HX, -16, -36.85, -10.5, 2, C.black, "door"); // sliding gate on the street (closed)

// ------------------------------------------------------------------ office building (closed)
const BH = 7;
m.rect(-22, -1, 14, 11, BH, C.facade, "building");
m.rect(-27, -1.6, -22, 11.6, BH + 0.8, C.ends, "building"); // stairwell blocks at both ends
m.rect(14, -1.6, 19, 11.6, BH + 0.8, C.ends, "building");
// window bands (two storeys) and doors, flush on the facades
for (const y of [1, 4.3]) {
  m.rect(-21, 11, 13, 11.06, 1.3, C.glass, "block", y);
  m.rect(-27.06, 1, -27, 9, 1.3, C.glass, "block", y);
  m.rect(19, 1, 19.06, 9, 1.3, C.glass, "block", y);
}
m.rect(-21, -1.06, -8, -1, 1.3, C.glass, "block", 1);
m.rect(0, -1.06, 13, -1, 1.3, C.glass, "block", 1);
m.rect(-21, -1.06, 13, -1, 1.3, C.glass, "block", 4.3);
m.rect(-5.6, -1.1, -2.4, -1, 2.5, C.glassDark, "door"); // main entrance
m.rect(15.6, 11.6, 17, 11.7, 2.2, C.glassDark, "door"); // back door
m.rect(-25.4, -1.7, -24, -1.6, 2.2, C.glassDark, "door");
// entrance canopy
m.rect(-7, -4, -1, -1, 0.25, C.canopy, "roof", 2.9);
m.box(-6.8, -3.8, 0.25, 0.25, 2.9, C.canopy, "pillar");
m.box(-1.2, -3.8, 0.25, 0.25, 2.9, C.canopy, "pillar");
// roof: skylights and units (out of reach)
for (const [x, z] of [[-16, 3], [-12, 7], [-7, 4], [-2, 7.5], [3, 3.5], [8, 6.5]]) m.box(x, z, 1.1, 1.1, 0.3, C.skylight, "block", BH);
m.box(-9.5, 8, 1.8, 1.4, 1, C.roofUnit, "block", BH);
m.box(5.5, 8.2, 2.2, 1.4, 1.1, C.roofUnit, "block", BH);
m.box(11, 3, 1.2, 1.2, 0.8, C.roofUnit, "block", BH);

// ------------------------------------------------------------------ helpers
/** A parked car (or van) as boxes: dark underbody, body, cabin. `nose` is the way it points (±1 on its axis). */
const car = (cx: number, cz: number, alongX: boolean, color: string, nose = 1, van = false) => {
  const L = van ? 5.2 : 4.3, W = van ? 2 : 1.8;
  const b = (len: number, wid: number, h: number, col: string, y0: number, off = 0) =>
    m.box(cx + (alongX ? off : 0), cz + (alongX ? 0 : off), alongX ? len : wid, alongX ? wid : len, h, col, "block", y0);
  b(L - 0.5, W - 0.1, 0.3, C.black, 0);
  if (van) {
    b(L, W, 1.9, color, 0.3);
    b(0.08, W - 0.3, 0.7, C.glassDark, 1.3, nose * (L / 2));
  } else {
    b(L, W, 0.6, color, 0.3);
    b(L * 0.52, W - 0.2, 0.55, C.glassDark, 0.9, -nose * 0.3);
  }
};
/** A tree: thin trunk to walk around, crown out of reach. */
const tree = (x: number, z: number, s = 1) => {
  m.box(x, z, 0.4, 0.4, 3, C.trunk, "pillar");
  m.box(x, z, 2.8 * s, 2.8 * s, 2.4 * s, C.leaves, "block", 3);
};
const shrub = (x: number, z: number) => m.box(x, z, 1.2, 1.2, 1, C.hedge, "block");

// ------------------------------------------------------------------ south: planting strip, parking row, lane
for (const x of [-19, -14.5, -10, 3, 7.5, 12]) shrub(x, -2);
// 15 spaces at right angles to the building (x -24..13.5, z -8..-3); the two in front of the door stay free
const slot = (k: number) => -22.75 + 2.5 * k;
for (let k = 0; k <= 15; k++) m.deco({ t: "paint", x: -24 + 2.5 * k, z: -5.5, w: 0.12, d: 5, color: C.white });
car(slot(0), -5.5, false, C.carGrey, 1);
car(slot(1), -5.4, false, C.carRed, -1);
car(slot(4), -5.6, false, C.carBlack, 1);
car(slot(5), -5.5, false, C.carWhite, 1);
car(slot(10), -5.6, false, C.carWhite, 1, true); // van
car(slot(12), -5.4, false, C.carBlue, -1);
car(slot(13), -5.5, false, C.carSand, 1);
m.deco({ t: "hazard", x: -4, z: -5.5, w: 4.6, d: 4.6 });
// along the south hedge: a delivery van, bins, a tree island by the gate
car(9, -15, true, C.carGrey, -1, true);
m.prop("dumpster", -12, -15.4);
m.prop("dumpster", -9.2, -15.4);
tree(-30, -14.5);
m.rect(-32, -16.2, -28, -13, 0.25, C.hedge, "block"); // raised bed
m.prop("roadBarrier", -18, -12.6, { r: 0.08 });
m.prop("cone", -20.4, -12.4); m.prop("cone", 20.5, -10.8); m.prop("cone", 3.2, -13.4);
for (const x of [-18, 18]) {
  m.prop("streetLight", x, -15.9, { r: Math.PI, solid: false });
  m.box(x, -15.9, 0.3, 0.3, 4.5, "#000000", "prop");
}
for (let x = -22; x <= 22; x += 4) m.deco({ t: "paint", x, z: -11, w: 1.8, d: 0.12, color: C.white });
m.deco({ t: "manhole", x: -3, z: -10.2 });
m.deco({ t: "oil", x: 5.6, z: -6.2, s: 0.6 });
m.deco({ t: "oil", x: -16.5, z: -5, s: 0.5 });

// ------------------------------------------------------------------ east: lawn, two parking rows
tree(21, -4.5); tree(17, -6.5, 0.85);
shrub(22.5, -8);
// row against the east boundary (x 32..37, z -12..13) and row by the building (x 20.5..25.5, z 0..12.5)
for (let k = 0; k <= 10; k++) m.deco({ t: "paint", x: 34.5, z: -12 + 2.5 * k, w: 5, d: 0.12, color: C.white });
for (let k = 0; k <= 5; k++) m.deco({ t: "paint", x: 23, z: 2.5 * k, w: 5, d: 0.12, color: C.white });
const eslot = (k: number) => -10.75 + 2.5 * k;
car(34.6, eslot(0), true, C.carGreen, 1);
car(34.5, eslot(2), true, C.carGrey, -1);
car(34.6, eslot(3), true, C.carBlue, 1);
car(34.5, eslot(6), true, C.carBlack, 1);
car(34.6, eslot(8), true, C.carRed, -1);
car(23, 3.75, true, C.carWhite, -1);
car(23.1, 8.75, true, C.carSand, 1);
tree(21, 14.6);
m.prop("streetLight", 30, 16.1, { solid: false });
m.box(30, 16.1, 0.3, 0.3, 4.5, "#000000", "prop");
m.prop("cone", 26.2, -1);
m.deco({ t: "oil", x: 33.8, z: 1.6, s: 0.6 });
m.deco({ t: "grate", x: 28.5, z: 5 });
m.deco({ t: "manhole", x: 28.5, z: -9 });

// ------------------------------------------------------------------ north: service alley
car(-12, 15.1, true, C.carBlue, -1);
m.prop("dumpster", 5, 15.5);
m.prop("pallet", -2, 12.4, { r: 0.2, solid: false });
m.prop("cartonStack", -2, 12.4, { y: 0.12 });
m.prop("cartons", -0.8, 12.1, { r: 0.5 });
m.prop("gasTank", 12.6, 11.7);
m.prop("pallet", -20, 15.4, { solid: false });
m.prop("palletBroken", -18.4, 15.5, { r: 0.7, solid: false });
m.prop("barrel", 18.3, 15.6); m.prop("barrel", 19.2, 15.7);
for (const x of [-17, -5, 9]) m.deco({ t: "ac", x, y: 2.9, z: 11, nx: 0, nz: 1 });
m.deco({ t: "oil", x: -8, z: 13.6, s: 0.5 });
m.deco({ t: "grate", x: 2, z: 13.6 });

// ------------------------------------------------------------------ west: driveway, bike shelter, totem
m.rect(-35.6, 2, -33, 8, 0.15, C.canopy, "roof", 2.3);
for (const z of [2.15, 7.85]) for (const x of [-35.45, -33.15]) m.box(x, z, 0.15, 0.15, 2.3, C.canopy, "pillar");
m.rect(-35.9, 2, -35.8, 8, 1.4, C.fence, "block");
m.box(-33, -8, 0.35, 1.5, 2.4, C.totem, "block"); // company totem by the gate
tree(-33.5, 13.4, 0.9);
shrub(-34.5, -4);
m.prop("cone", -29.6, 9.2);
m.deco({ t: "paint", x: -31, z: -11.5, w: 0.3, d: 3, color: C.white }); // stop line at the gate
m.deco({ t: "manhole", x: -31, z: 3 });

// ------------------------------------------------------------------ night lamps
const L = (x: number, y: number, z: number, nx: number, nz: number, pool?: number): LampDef => ({ x, y, z, nx, nz, pool });
const lamps: LampDef[] = [
  // building
  L(-16, 3.5, -1, 0, -1), L(-4, 3.6, -1, 0, -1, 7), L(8, 3.5, -1, 0, -1),
  L(-14, 3.5, 11, 0, 1, 6), L(2, 3.5, 11, 0, 1, 6), L(16.3, 3, 11.6, 0, 1, 6),
  L(-27, 3.5, 5, -1, 0, 7), L(19, 3.5, 5, 1, 0, 7),
  // boundary
  L(-25, 5, -HZ, 0, 1), L(0, 5, -HZ, 0, 1), L(25, 5, -HZ, 0, 1),
  L(HX, 5, -8, -1, 0), L(HX, 5, 8, -1, 0), L(-28, 5, HZ, 0, -1), L(28, 5, HZ, 0, -1), L(-HX, 5, -13, 1, 0),
];

export const NANTES: MapDef = {
  id: "nantes",
  name: "Marché Commun",
  desc: "Zone d'activité à Nantes : un immeuble de bureaux à contourner, son parking, l'allée de service.",
  boxes: m.boxes,
  spawns: [
    // south lane
    spawn(-30, 0, -11), spawn(-16, 0, -10.5), spawn(-4, 0, -6), spawn(8, 0, -11), spawn(19, 0, -12.5),
    // east car park
    spawn(28.5, 0, -13.5), spawn(28.5, 0, 0), spawn(28.5, 0, 10), spawn(24, 0, 15),
    // north alley
    spawn(-20, 0, 13.5), spawn(-5, 0, 14), spawn(10, 0, 14),
    // west driveway
    spawn(-31, 0, 0), spawn(-31.5, 0, 10.5), spawn(-31, 0, -5.5), spawn(-34.3, 0, 5),
  ],
  closeSpawns: [
    spawn(-4, 0, -5.5, Math.PI), spawn(-2.5, 0, -9, Math.PI), spawn(-6, 0, -10, Math.PI), spawn(0, 0, -11, -Math.PI / 2),
    spawn(-9, 0, -11, Math.PI / 2), spawn(3, 0, -12, -Math.PI / 2), spawn(-4, 0, -13, 0), spawn(-13, 0, -10.5, Math.PI / 2),
    spawn(6, 0, -10, -Math.PI / 2), spawn(-7, 0, -13, 0), spawn(-1.5, 0, -7, Math.PI), spawn(-15, 0, -12.5, Math.PI / 2),
  ],
  halfX: HX,
  halfZ: HZ,
  floor: {
    tile: 2, // tile centres on even coordinates: zones below change on odd ones
    grout: "#4d4f53",
    color: (x, z, odd) => {
      const lawn = odd ? "#6f9c50" : "#78a658", paved = odd ? "#a9a79e" : "#b1afa6";
      if (z > -3 && z < -1 && x > -23 && x < 13) return x > -7 && x < -1 ? paved : lawn; // planting strip, entrance
      if (z > -3 && z < -1 && x < -23 && x > -29) return paved;
      if (x > 13 && x < 25 && z > -9 && z < -1) return lawn; // east lawn
      if (x > 19 && x < 25 && z > 13 && z < 17) return lawn;
      if (x < -35 && z > -9) return lawn; // along the street hedge
      if (z > 15 && x < 21) return lawn; // foot of the north hedge
      if (z > 11 && z < 13 && x > -27 && x < 19) return paved; // pavement behind the building
      if (x > -29 && x < -27 && z > -3 && z < 13) return paved;
      if (z > -9 && z < -3 && x > -25 && x < 13) return odd ? "#5b5e63" : "#606368"; // parking spaces
      if (x > 31 && z > -13 && z < 13) return odd ? "#5b5e63" : "#606368";
      return odd ? "#63666b" : "#696c71"; // asphalt
    },
  },
  scenery: "hills",
  land: "#8f9a84",
  lamps,
  decor: m.decor,
  podium: { x: -4, y: 0, z: -7, yaw: Math.PI },
};
