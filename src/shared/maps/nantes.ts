// "Marché Commun": an office building and its car park in a business park of Nantes (94 x 46 m),
// modelled on the real plot at 26 bis rue du Marché Commun (satellite view + street view), turned so
// the building runs east-west and enlarged by about 15 %. As on the real plot, the south car park is
// not parallel to the building: the row of spaces, the lane and the south hedge run 10° off its
// facade, so the lawn between them widens towards the east (see `P`).
//   Centre — the two-storey office building (60 x 18 m: brick, beige bands, blue cladding on top),
//            closed for now: a solid block to fight around
//   South  — pavement, wedge of lawn, a slanted row of 24 parking spaces, the main lane
//   East   — a row of 12 spaces by the building with a planted island at each end, a lane, a row of
//            16 spaces along the hedge, then a closed gate with the orange container behind it
//   North  — service alley behind the building
//   West   — driveway along the street behind a hedge; the only way out, in the south-west corner,
//            is closed by a container
// No walls: hedges all around, an invisible wall behind them, the neighbours drawn as scenery ("bizpark").
import { MapBuilder, spawn, type MapDef, type LampDef } from "./builder";
import { car, van, gallardo, diavel, warningTriangle } from "./vehicles";

const C = {
  asphalt: "#63666b",
  hedge: "#4b7340", hedgeTop: "#5a8549",
  leaves: "#5c8a47", leavesDark: "#4e7a40", trunk: "#6b4f38",
  brick: "#a3553d", render: "#c2b09a", clad: "#6c87a3", cladDark: "#5a7390",
  frame: "#ecebe6", glass: "#3d586e", glassDark: "#2c3640", shutter: "#dcdcd6",
  canopy: "#4a525a", coping: "#8fa3b5", skylight: "#cfd6da", roofUnit: "#9aa0a6",
  curb: "#b9b7af", white: "#e6e4dc", concrete: "#a9a79e", wood: "#8a6a4a",
  hut: "#e4e2da", totem: "#2f5f9e", binGrey: "#8f969b", binBlue: "#2f6db5", binBlack: "#34373c",
  orange: "#c8552f", blue: "#2f6db5", green: "#3f7f4a",
  carRed: "#b83a3a", carBlue: "#2f5f9e", carGrey: "#8a8f96", carWhite: "#dedcd4",
  carBlack: "#3a3d42", carGreen: "#3f6f55", carSand: "#bfae8a", carSilver: "#b4b9bd",
};

// HZ covers the slanted south boundary (z -17 in the west, -34 in the east); the plot ends at z = 23 in
// the north, the strip beyond is the neighbour's yard.
const HX = 47, HZ = 37, NZ = 23;
const m = new MapBuilder(HX, HZ, C.asphalt);

// ------------------------------------------------------------------ boundary: invisible wall, hedges, containers
for (const [cx, cz, sx, sz] of [[0, NZ + 0.5, HX * 2 + 2, 1], [-HX - 0.5, 0, 1, HZ * 2], [HX + 0.5, 0, 1, HZ * 2]]) {
  m.box(cx, cz, sx, sz, 40, "#000000", "prop");
}
// South car park frame: `u` metres along the row of spaces from its west end, `v` metres south of the
// line of their heads. That line leaves the building's south-west corner 3 m away and drifts south
// (10°, measured on the satellite view).
const ROW_ANG = 0.178, RC = Math.cos(ROW_ANG), RS = Math.sin(ROW_ANG), ROW_Z = -5.7;
const P = (u: number, v: number): [number, number] => [-38 + u * RC - v * RS, ROW_Z - u * RS - v * RC];
/** z of the line of the heads of the south spaces at x. */
const rowZ = (x: number) => ROW_Z - (x + 38) * (RS / RC);
const SPACE_D = 5.6, LANE_END = 12.6; // spaces v 0..5.6, lane to v 12.6, then the hedge
/** z of the south hedge's inner face at x. */
const hedgeZ = (x: number) => rowZ(x) - LANE_END / RC;
const hedge = (x0: number, z0: number, x1: number, z1: number, h = 1.8) => {
  m.rect(x0, z0, x1, z1, h, C.hedge, "block");
  m.vbox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0) - 0.3, Math.abs(z1 - z0) - 0.3, 0.12, C.hedgeTop, h);
};
hedge(-HX, 21.6, HX, NZ);
const GATE_Z0 = hedgeZ(46.3) + 0.4, GATE_Z1 = GATE_Z0 + 6.6; // east gate, at the end of the south lane
hedge(45.6, GATE_Z1 + 0.15, HX, 21.6);
hedge(-HX, -10.3, -45.6, 21.6);
// slanted south hedge: one turned box to look at, 2 m steps to collide with, the invisible wall behind
{
  const [cx, cz] = P(40.5, LANE_END + 0.7);
  m.deco({ t: "box", x: cx, y: 0.9, z: cz, w: 97, h: 1.8, d: 1.4, color: C.hedge, r: ROW_ANG });
  m.deco({ t: "box", x: cx, y: 1.86, z: cz, w: 97, h: 0.12, d: 1.1, color: C.hedgeTop, r: ROW_ANG });
  for (let x = -HX; x < HX; x += 2) {
    const z = hedgeZ(x + 1);
    m.rect(x, z - 1.4, x + 2, z + 0.1, 1.8, "#000000", "prop");
    m.rect(x, z - 2.6, x + 2, z - 1.4, 40, "#000000", "prop");
  }
}
const c20 = (cx: number, cz: number, color: string) => m.box(cx, cz, 2.44, 6.1, 2.6, color, "container");
c20(-46.1, -13.4, C.blue); // the way out to the street
// east gate at the end of the south lane (closed), and the orange container parked right behind it,
// longer than the gate is wide
{
  const GX = 46.3, Z0 = GATE_Z0, Z1 = GATE_Z1, GH = 2;
  m.rect(GX - 0.1, Z0, GX + 0.1, Z1, GH, "#000000", "prop");
  for (const z of [Z0, Z1]) m.box(GX, z, 0.3, 0.3, GH + 0.2, "#3f454c", "pillar");
  for (const y of [0.15, GH - 0.1]) m.vbox(GX, (Z0 + Z1) / 2, 0.08, Z1 - Z0, 0.1, "#3f454c", y);
  for (let z = Z0 + 0.3; z < Z1 - 0.1; z += 0.22) m.vbox(GX, z, 0.05, 0.05, GH - 0.25, "#4f565e", 0.2);
  m.deco({ t: "paint", x: 46.2, z: (Z0 + Z1) / 2, w: 1.7, d: Z1 - Z0, color: "#66696e" });
  m.box(49, (Z0 + Z1) / 2 + 2, 2.44, 12.2, 2.6, C.orange, "container");
}

// ------------------------------------------------------------------ office building (closed)
const BX0 = -37, BX1 = 23, BZ0 = -3, BZ1 = 15, BH = 7.6;
m.rect(BX0, BZ0, BX1, BZ1, BH, C.brick, "block");
// bands all around: beige render at the floor line, blue cladding on the top storey, light coping
const ring = (y0: number, h: number, out: number, color: string) => {
  m.vbox((BX0 + BX1) / 2, BZ0 - out / 2, BX1 - BX0 + 2 * out, out, h, color, y0);
  m.vbox((BX0 + BX1) / 2, BZ1 + out / 2, BX1 - BX0 + 2 * out, out, h, color, y0);
  m.vbox(BX0 - out / 2, (BZ0 + BZ1) / 2, out, BZ1 - BZ0, h, color, y0);
  m.vbox(BX1 + out / 2, (BZ0 + BZ1) / 2, out, BZ1 - BZ0, h, color, y0);
};
ring(0, 0.3, 0.05, "#7c4231");
ring(3.2, 0.6, 0.06, C.render);
ring(5.9, 1.7, 0.1, C.clad);
ring(BH - 0.14, 0.2, 0.16, C.coping);
for (let x = BX0 + 1.5; x < BX1; x += 1.5) { // cladding ribs on the long sides
  m.vbox(x, BZ0 - 0.115, 0.08, 0.03, 1.56, C.cladDark, 5.9);
  m.vbox(x, BZ1 + 0.115, 0.08, 0.03, 1.56, C.cladDark, 5.9);
}
/** A window flush on a facade: (u, y) its centre along the wall, `face` the wall (s/n: u = x, w/e: u = z). */
const win = (face: "s" | "n" | "w" | "e", u: number, y: number, w = 2.2, h = 1.5) => {
  const alongX = face === "s" || face === "n";
  const at = face === "s" ? BZ0 : face === "n" ? BZ1 : face === "w" ? BX0 : BX1;
  const out = face === "s" || face === "w" ? -1 : 1;
  const p = (du: number, pw: number, ph: number, depth: number, color: string, dy = 0) => {
    const o = at + out * depth / 2;
    if (alongX) m.vbox(u + du, o, pw, depth, ph, color, y - ph / 2 + dy);
    else m.vbox(o, u + du, depth, pw, ph, color, y - ph / 2 + dy);
  };
  p(0, w + 0.2, h + 0.2, 0.06, C.frame);
  p(0, w, h, 0.09, C.glass);
  p(0, 0.07, h, 0.11, C.frame);
  p(0, w, 0.06, 0.11, C.frame, 0.15);
  p(0, w + 0.3, 0.07, 0.16, C.render, -h / 2 - 0.13); // sill
};
/** A glazed door on a facade (same conventions as `win`). */
const door = (face: "s" | "n" | "w" | "e", u: number, w = 1.8, h = 2.3, color = C.glassDark) => {
  const alongX = face === "s" || face === "n";
  const at = face === "s" ? BZ0 : face === "n" ? BZ1 : face === "w" ? BX0 : BX1;
  const out = face === "s" || face === "w" ? -1 : 1;
  const p = (du: number, pw: number, ph: number, depth: number, col: string) => {
    const o = at + out * depth / 2;
    if (alongX) m.vbox(u + du, o, pw, depth, ph, col, 0);
    else m.vbox(o, u + du, depth, pw, ph, col, 0);
  };
  p(0, w + 0.2, h + 0.1, 0.06, C.frame);
  p(0, w, h, 0.09, color);
  if (w > 1.2) p(0, 0.06, h, 0.11, C.frame);
};
// long facades: a bay every 4 m. On the south side one entrance per path across the lawn (four on the
// satellite view): two plain glazed doors, and two entrances in a beige frame with a pointed top like
// the one near the east end of the real building.
const SOUTH_DOORS = [-10, 2], SOUTH_PORCHES = [-18, 10], NORTH_DOORS = [-20, 4, 20];
for (let x = -34; x <= 20; x += 4) {
  win("n", x, 4.9);
  if (!NORTH_DOORS.includes(x) && x % 8 !== 2) win("n", x, 1.75);
  if (SOUTH_PORCHES.some((c) => Math.abs(x - c) <= 4)) continue;
  win("s", x, 4.9);
  if (!SOUTH_DOORS.includes(x)) win("s", x, 1.75);
}
for (const x of SOUTH_DOORS) door("s", x, 2.4, 2.5);
for (const c of SOUTH_PORCHES) {
  const F = BZ0 - 0.2; // face of the frame
  m.vbox(c, BZ0 - 0.1, 9, 0.2, 6.4, C.render);
  for (const side of [-1, 1]) {
    m.deco({ t: "box", x: c + side * 2.25, y: 6.95, z: BZ0 - 0.1, w: 4.75, h: 0.5, d: 0.2, color: C.render, rz: -side * 0.3 });
    // a pair of glazed doors with a transom, tall windows above
    const x = c + side * 2;
    m.vbox(x, F - 0.02, 3.3, 0.05, 2.8, C.frame);
    m.vbox(x, F - 0.04, 3.1, 0.05, 2.1, C.glassDark, 0.05);
    m.vbox(x, F - 0.04, 3.1, 0.05, 0.45, C.glass, 2.25);
    for (const dx of [-0.78, 0, 0.78]) m.vbox(x + dx, F - 0.06, 0.07, 0.05, 2.15, C.frame, 0.05);
    m.vbox(x, F - 0.02, 3.3, 0.05, 2.4, C.frame, 3.75);
    m.vbox(x, F - 0.04, 3.1, 0.05, 2.2, C.glass, 3.85);
    for (const dx of [-0.52, 0.52]) m.vbox(x + dx, F - 0.06, 0.07, 0.05, 2.2, C.frame, 3.85);
    m.vbox(x, F - 0.06, 3.1, 0.05, 0.07, C.frame, 4.55);
  }
  m.vbox(c, F - 0.03, 0.6, 0.06, 6.3, C.brick); // brick pier between the two halves
  m.vbox(c, F - 0.07, 7.4, 0.08, 0.85, C.white, 2.88); // sign band
  if (c === 10) { // the two companies of this entrance
    m.deco({ t: "sign", img: "fichepaie", x: c - 2, y: 3.305, z: F - 0.12, w: 2.15, h: 0.78 });
    m.deco({ t: "sign", img: "petanqueshop", x: c + 2, y: 3.305, z: F - 0.12, w: 2.6, h: 0.74 });
  }
  m.vbox(c, F - 0.1, 0.3, 0.2, 0.22, "#3a3d42", 6.25); // floodlight
  // clipped hedges either side of the path, from the pavement to the car park
  for (const side of [-1, 1]) {
    const hx = c + side * 3.6, z1 = rowZ(hx) + 1.9; // stops at the pavement along the spaces
    if (z1 < -6) hedge(hx - 0.6, z1, hx + 0.6, -5.3, 1.4);
    if (c === 10 && side === 1) hedge(hx + 0.6, z1, hx + 3, z1 + 1.2, 1.4); // the east one turns a corner along the pavement
  }
}
for (const x of NORTH_DOORS) door("n", x, 1.1, 2.2, "#55606b");
// west gable (on the street): beige frame with a pointed top, door and roller shutter, upstairs windows
m.vbox(BX0 - 0.1, 6, 0.2, 10, 6.4, C.render);
m.vbox(BX0 - 0.21, 6, 0.04, 8.4, 2.4, C.brick, 0.3); m.vbox(BX0 - 0.21, 6, 0.04, 8.4, 0.7, C.brick, 3.3);
for (const side of [-1, 1]) {
  m.deco({ t: "box", x: BX0 - 0.1, y: 6.95, z: 6 + side * 2.5, w: 5.25, h: 0.5, d: 0.2, color: C.render, r: Math.PI / 2, rz: side * 0.3 });
}
{
  const gx = BX0 - 0.24;
  for (const z of [4.6, 7.4]) {
    m.vbox(gx, z, 0.05, 2.5, 1.8, C.frame, 4);
    m.vbox(gx - 0.02, z, 0.05, 2.3, 1.6, C.glass, 4.1);
    m.vbox(gx - 0.04, z, 0.05, 0.07, 1.6, C.frame, 4.1);
  }
  m.vbox(gx, 4.4, 0.05, 1.7, 2.4, C.frame); m.vbox(gx - 0.02, 4.4, 0.05, 1.5, 2.3, C.glassDark); // glazed door
  m.vbox(gx, 7.6, 0.05, 2.4, 2.6, C.shutter); // roller shutter
  for (let y = 0.3; y < 2.6; y += 0.3) m.vbox(gx - 0.02, 7.6, 0.03, 2.4, 0.03, "#b9b9b3", y);
  m.vbox(BX0 - 0.12, 12.6, 0.05, 1, 0.9, "#8d9499", 6.3); // "26 bis" plate
}
// east gable
for (const z of [1, 6, 11]) win("e", z, 4.9);
win("e", 1, 1.75); win("e", 11, 1.75);
door("e", 6);
// downpipes, roof skylights and units (out of reach)
for (const x of [-28, -12, 6, 18]) { m.vbox(x + 2, BZ0 - 0.07, 0.12, 0.12, 5.9, "#8d9499"); m.vbox(x, BZ1 + 0.07, 0.12, 0.12, 5.9, "#8d9499"); }
for (const [x, z] of [[-24, 4], [-19, 9], [-13, 5], [-7, 10], [-1, 4], [5, 9], [11, 5]]) m.vbox(x, z, 1.2, 1.2, 0.35, C.skylight, BH);
m.vbox(-16, 11, 2, 1.5, 1, C.roofUnit, BH); m.vbox(8, 11.5, 2.4, 1.5, 1.1, C.roofUnit, BH); m.vbox(18, 4, 1.3, 1.3, 0.8, C.roofUnit, BH);
// the small white utility hut by the gable
m.rect(-40.2, 11.2, -37.6, 13.4, 2.3, C.hut, "block");
m.vbox(-38.9, 12.3, 2.8, 2.4, 0.1, "#b9b9b3", 2.3);
m.vbox(-40.23, 12.3, 0.04, 1, 1.9, "#b9b9b3");

// ------------------------------------------------------------------ helpers
/** A tree: thin trunk to walk around, crown out of reach. */
const tree = (x: number, z: number, s = 1) => {
  m.box(x, z, 0.4, 0.4, 3, C.trunk, "pillar");
  m.box(x, z, 3 * s, 3 * s, 2.2 * s, C.leaves, "block", 3);
  m.vbox(x + 0.3 * s, z - 0.2 * s, 2 * s, 2 * s, 1 * s, C.leavesDark, 3 + 2.2 * s);
  m.vbox(x - 0.5 * s, z + 0.4 * s, 1.9 * s, 1.9 * s, 0.7 * s, C.leaves, 2.4);
};
const shrub = (x: number, z: number, s = 1) => {
  m.box(x, z, 1.2 * s, 1.2 * s, 0.9 * s, C.hedge, "block");
  m.vbox(x + 0.1, z - 0.05, 0.8 * s, 0.8 * s, 0.25, C.hedgeTop, 0.9 * s);
};
const bollard = (x: number, z: number) => m.box(x, z, 0.4, 0.4, 0.6, C.concrete, "block");
const bin = (x: number, z: number, lid: string) => {
  m.box(x, z, 0.7, 0.75, 1.05, C.binGrey, "block");
  m.vbox(x, z, 0.76, 0.81, 0.08, lid, 1.05);
};
const lamp = (x: number, z: number, r: number) => {
  m.prop("streetLight", x, z, { r, solid: false });
  m.box(x, z, 0.3, 0.3, 4.5, "#000000", "prop");
};

// ------------------------------------------------------------------ south: pavement, wedge of lawn, 24 slanted spaces, lane
// Smooth surfaces over the tiles, so the slanted edges of the lawn and of the hedge foot are straight.
const SURF = 0.012; // markings sit on these surfaces
{
  const [rx, rz] = P(31.2, SPACE_D / 2), [lx, lz] = P(40.5, (SPACE_D + LANE_END) / 2 + 0.1);
  m.deco({ t: "paint", x: rx, z: rz, w: 62.9, d: SPACE_D, r: ROW_ANG, color: "#5e6166" });
  m.deco({ t: "paint", x: lx, z: lz, w: 97, d: LANE_END - SPACE_D + 0.3, r: ROW_ANG, color: "#66696e" });
  const [px, pz] = P(31.2, -0.9);
  m.deco({ t: "paint", x: px, z: pz, w: 62.9, d: 1.5, r: ROW_ANG, color: "#adaba2" }); // pavement all along the heads of the spaces
  const [bx, bz2] = P(31.2, -1.69);
  m.deco({ t: "box", x: bx, y: 0.03, z: bz2, w: 62.9, h: 0.06, d: 0.1, color: C.curb, r: ROW_ANG }); // its edging on the lawn side
  const [kx, kz] = P(31.2, -0.08);
  m.deco({ t: "box", x: kx, y: 0.065, z: kz, w: 62.9, h: 0.13, d: 0.16, color: C.curb, r: ROW_ANG }); // kerb
}
// the lawn is a wedge: 3 m deep at the west corner, 14 m at the east end. Shrubs where the satellite
// view shows them: one per bed between the paths, and a sign board by the middle path.
shrub(-23, -6.1, 0.7); shrub(-13.6, -6.6, 0.7); shrub(-12, -7.7, 1.1); shrub(-3.4, -8.7, 0.7); shrub(4.8, -9.8);
m.box(0.2, -7.6, 1.6, 0.16, 1.1, "#8d9499", "block", 0.5);
m.vbox(-0.4, -7.6, 0.1, 0.1, 0.5, "#4a4e54"); m.vbox(0.8, -7.6, 0.1, 0.1, 0.5, "#4a4e54");
tree(23, -10.8, 1.1); // the only tree of the lawn, at its east end
lamp(-7, -8.2, 0); lamp(4.4, -9.4, 0);
// a dog mess at the edge of the pavement, just past the corner of the hedge (visual only)
{
  const X = 17.6, Z = rowZ(17.6) + 1.85, BROWN = "#6b4423", DARKER = "#5a381c";
  m.vbox(X, Z, 0.34, 0.3, 0.1, BROWN);
  m.deco({ t: "box", x: X + 0.02, y: 0.15, z: Z - 0.01, w: 0.25, h: 0.1, d: 0.23, color: DARKER, r: 0.5 });
  m.deco({ t: "box", x: X, y: 0.24, z: Z + 0.01, w: 0.16, h: 0.09, d: 0.15, color: BROWN, r: 1 });
  m.deco({ t: "box", x: X + 0.01, y: 0.32, z: Z, w: 0.08, h: 0.08, d: 0.08, color: DARKER, r: 0.3 });
}
// block of letter boxes at the south-west corner of the building, facing the car park
{
  const X = -38.6, Z = -3.7, W = 1.8, GREY = "#8d9499", DOOR = "#b9bdc0";
  m.box(X, Z, W, 0.4, 1.1, GREY, "block", 0.5);
  for (const dx of [-0.8, 0.8]) m.vbox(X + dx, Z, 0.08, 0.3, 0.5, "#4a4e54");
  m.vbox(X, Z, W + 0.1, 0.5, 0.05, "#4a4e54", 1.6); // little roof
  for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) {
    const x = X - 0.66 + i * 0.44, y = 0.56 + j * 0.34;
    m.vbox(x, Z - 0.21, 0.4, 0.02, 0.3, DOOR, y);
    m.vbox(x, Z - 0.225, 0.26, 0.02, 0.03, "#2a2d31", y + 0.21); // slot
  }
}
// the row: 24 spaces 2.6 m wide, square to the row (not to the building)
const S_PITCH = 2.6;
for (let k = 0; k <= 24; k++) {
  const [x, z] = P(k * S_PITCH, SPACE_D / 2);
  m.deco({ t: "paint", x, z, y: SURF, w: 0.12, d: SPACE_D, r: ROW_ANG, color: C.white });
}
const slot = (k: number, du = 0, dv = 0) => P((k + 0.5) * S_PITCH + du, SPACE_D / 2 + dv);
const S_IN = ROW_ANG - Math.PI / 2, S_OUT = ROW_ANG + Math.PI / 2; // nose to the building / to the lane
car(m, ...slot(0), S_IN, C.carSilver);
car(m, ...slot(1, 0, 0.1), S_OUT, C.carBlack);
car(m, ...slot(2, 0, -0.1), S_IN, C.carGrey);
car(m, ...slot(5), S_IN, C.carRed);
car(m, ...slot(8, 0, 0.1), S_OUT, C.carBlue);
car(m, ...slot(11), S_IN, C.carGreen);
van(m, ...slot(14, 0, 0.2), S_IN, C.carWhite);
car(m, ...slot(17, 0, -0.1), S_IN, C.carSand);
car(m, ...slot(20), S_OUT, C.carBlack);
car(m, ...slot(21, 0, 0.1), S_IN, C.carSilver);
{
  const [x, z] = slot(12);
  m.deco({ t: "paint", x, z, y: SURF, w: 2.2, d: 5.2, r: ROW_ANG, color: "#3f6fb0" }); // disabled space by the door
}
// lane: repaired asphalt patches (as on the satellite view), drains; no direction arrows, traffic goes both ways
const mark = (u: number, v: number, w: number, d: number, color: string, r = 0) => {
  const [x, z] = P(u, v);
  m.deco({ t: "paint", x, z, y: SURF, w, d, r: ROW_ANG + r, color });
};
mark(40, 9.2, 7.5, 3.6, "#4c4f54", 0.03);
mark(3, 9.6, 3.4, 2.6, "#4c4f54", 0.05);
{
  const at = (u: number, v: number) => { const [x, z] = P(u, v); return { x, z, y: SURF }; };
  m.deco({ t: "manhole", ...at(30, 8.6) });
  m.deco({ t: "grate", ...at(12, 6.2), r: ROW_ANG });
  m.deco({ t: "grate", ...at(58, 6.2), r: ROW_ANG });
  m.deco({ t: "oil", ...at(6.5 * S_PITCH, 3.2), s: 0.6 });
  m.deco({ t: "oil", ...at(18.5 * S_PITCH, 2.5), s: 0.5 });
}
for (const x of [-36, -6.4, -4.8, 18.6, 22.4]) shrub(x, hedgeZ(x) + 0.7, 0.9); // shrubs at the foot of the south hedge, as on the satellite view

// ------------------------------------------------------------------ east: 12 spaces by the building between two islands, lane, 14 spaces along the hedge
// The row by the building is parallel to its east face and longer than it: it starts level with the
// north facade and ends 14 m south of the south one, where the south lane passes.
const E_PITCH = 2.6, B_Z0 = 13.9;
for (let k = 0; k <= 12; k++) m.deco({ t: "paint", x: 28, z: B_Z0 - k * E_PITCH, w: 6, d: 0.12, color: C.white });
for (let k = 0; k <= 16; k++) m.deco({ t: "paint", x: 42, z: 21 - k * E_PITCH, w: 6, d: 0.12, color: C.white });
/** Space n of the row by the building, counted from the south end (1..12). */
const bz = (n: number) => B_Z0 - (12 - n + 0.5) * E_PITCH;
const az = (k: number) => 21 - (k + 0.5) * E_PITCH;
// planted islands at both ends of the row
const island = (z0: number, z1: number) => {
  m.rect(25, z0, 31, z1, 0.15, "#73a154", "block");
  m.vbox(28, (z0 + z1) / 2, 6.16, Math.abs(z1 - z0) + 0.16, 0.13, C.curb);
};
// the north one is a thin strip level with the north facade: the alley keeps its width past it
island(14.1, 15); island(-20.3, -17.5);
tree(26.6, 14.55, 0.8);
tree(29.5, -19);
car(m, 28, bz(12), Math.PI, C.carWhite);
car(m, 28.1, bz(9), Math.PI, C.carBlack);
gallardo(m, 28, bz(6), 0);
diavel(m, 28.2, bz(5), 0);
car(m, 27.9, bz(2), 0, C.carGreen);
car(m, 42.2, az(4), 0, C.carBlue);
car(m, 42.1, 21 - 9 * E_PITCH, 0, C.carBlack); // badly parked: astride the line between spaces 7 and 8 from the south
car(m, 42.3, az(10), Math.PI, C.carSilver);
car(m, 42.2, az(12), 0, C.carRed);
car(m, 42.1, az(15), Math.PI, C.carSand);
// space 3 from the south: a broken-down car, bonnet up, warning triangle in the lane, oil underneath
car(m, 42.2, az(13), 0, C.carGrey, true);
warningTriangle(m, 37.6, az(13) + 0.3);
m.deco({ t: "oil", x: 43.6, z: az(13) - 0.2, s: 0.8 });
m.deco({ t: "oil", x: 41.2, z: az(13) + 0.5, s: 0.4 });
m.prop("gasCan", 44.6, az(13) + 1.15, { r: 0.6 });
m.prop("cone", 39.2, az(13) - 1.1);
// small patch of grass between the last space and the gate
m.rect(39, -24, 45.6, -20.8, 0.15, "#73a154", "block");
m.vbox(42.3, -22.4, 6.76, 3.36, 0.13, C.curb);
shrub(39.9, -22.4, 0.9);
m.vbox(25.08, -1, 0.16, 31.2, 0.13, C.curb);
lamp(45.1, 3, Math.PI / 2);
m.prop("cone", 33, -11.5);
m.deco({ t: "oil", x: 41.5, z: az(6), s: 0.6 });
m.deco({ t: "grate", x: 35, z: 8 });
m.deco({ t: "manhole", x: 35, z: -6 });

// ------------------------------------------------------------------ north: service alley
m.prop("dumpster", 9, 20.6);
m.prop("dumpster", 12, 20.6);
m.prop("pallet", -4, 16, { r: 0.2, solid: false });
m.prop("cartonStack", -4, 16, { y: 0.12 });
m.prop("cartons", -2.8, 15.7, { r: 0.5 });
m.prop("gasTank", 15.5, 15.7);
m.prop("pallet", -26, 20.6, { solid: false });
m.prop("palletBroken", -24.3, 20.7, { r: 0.7, solid: false });
m.prop("barrel", -14, 20.8); m.prop("barrel", -13.1, 20.9);
car(m, -30, 19.9, Math.PI, C.carGrey);
for (const x of [-24, -6, 10]) m.deco({ t: "ac", x, y: 2.7, z: BZ1, nx: 0, nz: 1 });
lamp(-10, 21.4, 0);
m.deco({ t: "oil", x: -8, z: 18, s: 0.5 });
m.deco({ t: "grate", x: 2, z: 18 });
m.deco({ t: "manhole", x: 20, z: 18.4 });

// ------------------------------------------------------------------ west: driveway along the street
// "26 bis" totem, wheelie bins, concrete bollards at both ways out, a big tree
m.box(-44.6, -7.6, 0.3, 1.3, 3, C.totem, "block");
m.vbox(-44.6, -7.6, 0.34, 1.34, 0.7, C.white, 2.2);
bin(-44.4, 0, C.binGrey); bin(-44.4, 0.9, C.binBlue); bin(-44.4, 1.8, C.binBlack);
for (const z of [-16.8, -10]) bollard(-44.2, z);
tree(-39.9, -8.7, 1.2); // by the first spaces, as seen from the street
m.prop("cone", -41, 14.6);
m.deco({ t: "paint", x: -44.6, z: -13.4, y: SURF, w: 0.3, d: 5, color: C.white }); // give-way lines
m.deco({ t: "manhole", x: -41, z: 3 });

// ------------------------------------------------------------------ night lamps
const L = (x: number, y: number, z: number, nx: number, nz: number, pool?: number): LampDef => ({ x, y, z, nx, nz, pool });
const lamps: LampDef[] = [
  L(-30, 3.6, BZ0, 0, -1), L(-10, 3.6, BZ0, 0, -1, 7), L(2, 3.6, BZ0, 0, -1, 7), L(20, 3.6, BZ0, 0, -1),
  L(-28, 3.6, BZ1, 0, 1, 6), L(-10, 3.6, BZ1, 0, 1, 6), L(8, 3.6, BZ1, 0, 1, 6), L(20, 3.6, BZ1, 0, 1, 6),
  L(BX0 - 0.2, 3.6, 2, -1, 0, 7), L(BX0 - 0.2, 3.6, 10, -1, 0, 7), L(BX1, 3.6, 2, 1, 0, 7), L(BX1, 3.6, 10, 1, 0, 7),
];

/** Spawn in the south car park frame. */
const at = (u: number, v: number, yaw?: number) => { const [x, z] = P(u, v); return spawn(x, 0, z, yaw); };

export const NANTES: MapDef = {
  id: "nantes",
  name: "Marché Commun",
  desc: "Zone d'activité à Nantes : un immeuble de bureaux à contourner, son parking, l'allée de service.",
  boxes: m.boxes,
  spawns: [
    // south lane
    at(8, 9.5), at(48, 9.8), at(66, 9.5), at(84, 9),
    // east car park
    spawn(35, 0, -12), spawn(35, 0, 4), spawn(35, 0, 17.5), spawn(34, 0, -19),
    // north alley
    spawn(-22, 0, 18.3), spawn(-8, 0, 17.6), spawn(6, 0, 18.3), spawn(20, 0, 18.3),
    // west driveway
    spawn(-41.5, 0, -2), spawn(-41.5, 0, 5), spawn(-43, 0, 12.5),
    // pavement in front of the building
    spawn(-20, 0, -4, Math.PI), spawn(5, 0, -4, Math.PI), spawn(-8, 0, -6.5, Math.PI),
  ],
  closeSpawns: [
    spawn(-8, 0, -4.2, Math.PI), spawn(-6.5, 0, -6.8, Math.PI), spawn(-9.5, 0, -7, Math.PI), spawn(-3, 0, -4.2, Math.PI),
    spawn(-13, 0, -4.2, Math.PI), at(30.5, 9.3, 0), at(34.5, 10.4, 0), at(26.5, 10.4, 0),
    at(38, 11.2, -Math.PI / 2), at(22, 9.3, Math.PI / 2), at(42, 9.6, -Math.PI / 2), spawn(-12, 0, -4.2, Math.PI),
  ],
  halfX: HX,
  halfZ: HZ,
  floor: {
    tile: 2, // tile centres on even coordinates: zones below change on odd ones
    grout: "#4d4f53",
    color: (x, z, odd) => {
      const lawn = odd ? "#6f9c50" : "#78a658", paved = odd ? "#a9a79e" : "#b1afa6", space = odd ? "#5b5e63" : "#606368";
      const south = hedgeZ(x);
      if (z > NZ) return odd ? "#5f6267" : "#63666a"; // the north neighbour's yard
      if (z < south - 4) return odd ? "#5f6267" : "#63666a"; // the south neighbour's lane
      if (z > 21 || z < south + 1.5 || x > 45 || x < -45) return lawn; // foot of the hedges
      if (z < -5 && x > -37 && x < 25 && z > rowZ(x) + 0.6) return (x > -21 && x < -15) || (x > -11 && x < -9) || (x > 1 && x < 3) || (x > 7 && x < 13) ? paved : lawn; // lawn wedge, paths to the doors
      if (z > -5 && z < -3 && x > -39 && x < 25) return paved; // pavement along the south facade
      if (x > 23 && x < 25 && z > -5 && z < 15) return paved; // east pavement
      if (x > -39 && x < -37 && z > -5 && z < 15) return paved; // gable apron
      if (x > 25 && x < 31 && z > -17 && z < 15) return space;
      if (x > 39 && x < 45 && z > -21 && z < 21) return space;
      return odd ? "#63666b" : "#696c71"; // asphalt
    },
  },
  scenery: "bizpark",
  land: "#8f9a84",
  lamps,
  decor: m.decor,
  podium: { x: -5, y: 0, z: -10, yaw: -Math.PI / 2 },
};
