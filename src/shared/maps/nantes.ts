// "Marché Commun": an office building and its car park in a business park of Nantes (101 x 49 m),
// modelled on the real plot at 26 bis rue du Marché Commun (satellite view + street view), turned so
// the building runs east-west and enlarged by about 15 %. As on the real plot, the south car park is
// not parallel to the building: the row of spaces, the lane and the south hedge run 10° off its
// facade, so the lawn between them widens towards the east (see `P`).
//   Centre — the two-storey office building (65 x 23 m, 10.4 m high: brick, beige bands, blue cladding
//            on top); its east part can be entered on both floors
//   South  — pavement, wedge of lawn, a slanted row of 24 parking spaces, the main lane
//   East   — a row of 12 spaces by the building with a planted island at each end, a lane, a row of
//            16 spaces along the hedge, then a closed gate with the orange container behind it
//   North  — service alley behind the building
//   West   — driveway along the street behind a hedge; the only way out, in the south-west corner,
//            is closed by a container
// No walls: hedges all around, an invisible wall behind them, the neighbours drawn as scenery ("bizpark").
//
// UNITS. Everything below is written in the units of the first plan (parking spaces 2.6 m wide, ceilings
// at 3.9 m and 7.6 m), then enlarged in one go at the end of the file, see "plan units to metres":
//   - horizontally, every position and size is multiplied by K (spaces 2.8 m wide, same layout);
//   - inside the building, heights go through `lift` (higher ceilings, doors, windows and furniture
//     keep their size).
// Vehicles, kit props and the second flight of stairs are placed at their real size (`fixed`).
import { MapBuilder, spawn, type MapDef, type LampDef, type PadDef, type SpawnPoint, type SurfaceTex } from "./builder";
import { car as car0, van as van0, gallardo as gallardo0, diavel as diavel0, cutBike as cutBike0, warningTriangle as warningTriangle0 } from "./vehicles";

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

/** Horizontal scale: parking spaces 2.6 -> 2.8 m wide, the building and the plot grow with them. */
const K = 2.8 / 2.6;
/** For the scenery drawn around the plot (client). */
export const NANTES_SCALE = K;

// TWO VERSIONS of the map come out of this one description (see CLAUDE.md, "Marché Commun : deux versions"):
//   - the visit (`GAME` false): the place as it is, only the Pétanque Shop and the Fiche-Paie.net floor
//     can be entered. Nothing under `if (GAME)` may change it.
//   - the game (`GAME` true): the same, plus what makes matches play better; all of it is under `GAME`
//     (search for it), most of it in the section "game version: the west part".
// The body of `build` is not indented, so that both versions keep one history.
function build(GAME: boolean): MapDef {
// HZ covers the slanted south boundary (z -17 in the west, -34 in the east); the plot ends at z = 23 in
// the north, the strip beyond is the neighbour's yard.
const HX = 47, HZ = 37, NZ = 26;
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
hedge(-HX, NZ - 1.4, HX, NZ);
const GATE_Z0 = hedgeZ(46.3) + 0.4, GATE_Z1 = GATE_Z0 + 6.6; // east gate, at the end of the south lane
hedge(45.6, GATE_Z1 + 0.15, HX, NZ - 1.4);
hedge(-HX, -10.3, -45.6, NZ - 1.4);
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

// ------------------------------------------------------------------ office building
// Closed, except the ground floor of the east unit (x SX..BX1, the Pétanque Shop), see "shop interior".
const BX0 = -37, BX1 = 23, BZ0 = -3, BZ1 = 18, BH = 9.2;
const SX = 10, CEIL = 3.9; // west wall of the shop unit, its ceiling
const SHOP_DOOR: [number, number] = [10.4, 13.6], EAST_DOOR: [number, number] = [5.1, 6.9];
// West of the shop, the left-hand doors of the same entrance open on a corridor with the stairs to the
// upper floor, whose landing is an L-shaped corridor; see "corridor, stairs and upstairs landing".
const GX0 = 7;                     // ground corridor: x GX0..SX, from the south facade to z = ZN
const UX0 = -2.5, UX1 = 0.2;       // upstairs, north-south leg: x UX0..UX1
const UZ0 = 5, UZ1 = 8.5, ZN = 13.6, SZ0 = 10.2; // upstairs east-west leg: z UZ0..UZ1; stair hall: z SZ0..ZN
const GCEIL = 3.6, SLAB = 4.3, UP = 4.5, UTOP = 7.6; // entrance ceiling, underside of the upper corridor, upper floor, its ceiling
const HALL_DOOR: [number, number] = [7.5, 9.6], BACK_DOOR: [number, number] = GAME ? [19.1, 20.9] : [19.45, 20.55];
// Volumes: the closed west part; east of x = UX0 a roof slab over everything, the north strip behind the
// stairs, and the closed part of the upper floor above the warehouse. The rest is hollow: see the three
// interior sections below.
const WING = 13.1, NWZ = 8; // upstairs: west limit of the east wing, south limit of the closed part
// Small room left of that entrance, behind its own narrow door in the same porch: x SR_X0..SMALL_DOOR[1],
// from the facade to z = SR_Z1. The entrance corridor is a little narrower along it.
const SMALL_DOOR: [number, number] = [6.4, 7.4], SR_X0 = 4.2, SR_Z1 = 2, SMALL_H = 2.15;
// Game version only: doorways opened in the closed parts (from, to along the wall), and the tall hall of the second
// staircase, open up to the roof: x G_HX0..UX0 - 0.3, z from the south facade to G_HZ1, ceiling at ROOF. South of the stair hall, the canteen: x UX0..G_CX1, south facade to z = UZ0.
const G_PORCH: [[number, number], [number, number]] = [[-20.7, -18.4], [-17.6, -14.4]];
const G_SOUTH: [number, number] = [-11.2, -8.8], G_CANTEEN: [number, number] = [1, 3], G_WEST: [number, number] = [7.9, 10.3];
const G_NORTH: [number, number][] = [[-30.9, -29.1], [-20.9, -19.1], [-6.9, -5.1]];
const G_CX1 = 4;
/** Windows: half width, sill of the ground and upper floors, top upstairs. The game version has them wide, low and taller than a player, to be jumped through. */
const WIN_HW = GAME ? 1.4 : 1.1, WIN_LOW = GAME ? 0.8 : 1.35, WIN_UP = GAME ? 5.3 : 5.35, WIN_TOP = GAME ? 7.25 : 6.85;
/** Furniture too small to be cover (chairs, plants, bins): in the game version nothing to bump into, only something to look at. */
const soft = (x: number, z: number, sx: number, sz: number, h: number, color: string, y = 0) => { if (GAME) m.vbox(x, z, sx, sz, h, color, y); else m.box(x, z, sx, sz, h, color, "block", y); };
const CABINET_H = GAME ? 1.15 : 1.3; // low cabinets: in the game version one can jump on them
/** Centres of the open windows of these rooms; some stand a little off the 4 m bays, clear of a partition. */
const G_WIN_S = [-34, -30, -25.3, -6], G_WIN_N = [-34, -25.3, -22.6, -17.4, -14, -10], G_WIN_HIGH = [-10, -6], G_WIN_CANTEEN = -0.95;
/** Upper floor of the west part: open windows of the bays (south, north), of the porch (from, to) and of the west gable. */
const G_UP_S = [-34, -30, -26], G_UP_N = [-34, -30, -26, -22, -18, -14, -10, -6];
const G_UP_PORCH: [number, number][] = [[-21.55, -18.45], [-17.55, -14.45]], G_UP_W: [number, number][] = [[4.95, 7.25], [7.75, 10.05]];
const G_HX0 = -11.9, G_HZ1 = 7.6, ROOF = 8.8;

// ------------------------------------------------------------------ plan units to metres
/** Heights in the building, plan -> real: nothing moves below 2.9 m, then each ceiling is raised. */
const LIFT: readonly (readonly [number, number])[] = [
  [2.9, 2.9], [GCEIL, 4.1], [CEIL, 4.4], [SLAB, 4.8], [UP, 5], [7.1, 7.6], [UTOP, 8.8], [BH, 10.4],
];
const lift = (y: number) => {
  if (y <= LIFT[0][0]) return y;
  for (let i = 1; i < LIFT.length; i++) {
    const [a0, b0] = LIFT[i - 1], [a1, b1] = LIFT[i];
    if (y <= a1) return b0 + (y - a0) * (b1 - b0) / (a1 - a0);
  }
  const [a, b] = LIFT[LIFT.length - 1];
  return y + b - a;
};
/** In plan units: on or inside the building (its facade trims included). */
const inBuilding = (x: number, z: number) => x > BX0 - 0.7 && x < BX1 + 0.7 && z > BZ0 - 0.7 && z < BZ1 + 0.7;
/** Boxes and decor already in metres: the final conversion leaves them alone. */
const FIXED = new Set<object>();
const fixed = (fn: () => void) => {
  const b = m.boxes.length, d = m.decor.length;
  fn();
  for (let i = b; i < m.boxes.length; i++) FIXED.add(m.boxes[i]);
  for (let i = d; i < m.decor.length; i++) FIXED.add(m.decor[i]);
};
/** A vehicle helper taking plan coordinates: the vehicle keeps its real size. */
const real = <A extends unknown[]>(f: (b: MapBuilder, x: number, z: number, ...a: A) => void) =>
  (b: MapBuilder, x: number, z: number, ...a: A) => fixed(() => f(b, x * K, z * K, ...a));
const car = real(car0), van = real(van0), gallardo = real(gallardo0), diavel = real(diavel0), cutBike = real(cutBike0), warningTriangle = real(warningTriangle0);
{ // kit props too
  const prop0 = m.prop.bind(m);
  m.prop = (p, x, z, o = {}) => {
    fixed(() => prop0(p, x * K, z * K, { ...o, y: inBuilding(x, z) ? lift(o.y ?? 0) : o.y }));
    return m;
  };
}
/** Something solid that is not a plain block: an invisible box to collide with, a box to look at. */
const mass = (x0: number, z0: number, x1: number, z1: number, y0: number, y1: number, color: string = C.brick) => {
  m.rect(x0, z0, x1, z1, y1 - y0, "#000000", "prop", y0);
  m.vbox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(z1 - z0), y1 - y0, color, y0);
};
if (!GAME) m.rect(BX0, BZ0, UX0, BZ1, BH, C.brick, "block");
else { // hollow ground floor (see "game version: the west part"), the upper storey closed around the tall hall
  // floor slab and roof; the outer walls and the rooms of the upper storey are in that section too
  for (const [a, b] of [[CEIL, UP], [UTOP, BH]]) {
    m.rect(BX0, BZ0, G_HX0, BZ1, b - a, C.brick, "block", a);
    m.rect(G_HX0, G_HZ1, UX0, BZ1, b - a, C.brick, "block", a);
  }
  let x0 = G_HX0;
  for (const c of G_WIN_HIGH) { // high windows
    m.rect(x0, BZ0, c - WIN_HW, BZ0 + 0.3, BH - CEIL, C.brick, "block", CEIL);
    m.rect(c - WIN_HW, BZ0, c + WIN_HW, BZ0 + 0.3, WIN_UP - CEIL, C.brick, "block", CEIL); m.rect(c - WIN_HW, BZ0, c + WIN_HW, BZ0 + 0.3, BH - WIN_TOP, C.brick, "block", WIN_TOP);
    x0 = c + WIN_HW;
  }
  m.rect(x0, BZ0, UX0, BZ0 + 0.3, BH - CEIL, C.brick, "block", CEIL);
  m.rect(G_HX0, BZ0 + 0.3, UX0, G_HZ1, BH - ROOF, C.brick, "block", ROOF);
}
m.rect(UX0, BZ0, BX1, BZ1, BH - UTOP, C.brick, "block", UTOP);
m.rect(UX0, ZN, SX, BZ1, UTOP, C.brick, "block");
m.rect(SX, NWZ, WING, BZ1, UTOP - CEIL, C.brick, "block", CEIL); // no room above the warehouse
if (!GAME) mass(UX0, BZ0, SR_X0, UZ0, 0, UP);
else { mass(G_CX1, BZ0, SR_X0, UZ0, 0, UP); mass(UX0, BZ0, G_CX1, UZ0, GCEIL, UP); } // the canteen
mass(SR_X0, SR_Z1, GX0, UZ0, 0, UP); // full, except the small room
mass(SR_X0, BZ0, SMALL_DOOR[0], BZ0 + 0.3, 0, UP); mass(SMALL_DOOR[0], BZ0, GX0, BZ0 + 0.3, SMALL_H, UP);
mass(SR_X0, BZ0 + 0.3, GX0, SR_Z1, GCEIL, UP);
mass(GX0, BZ0, SX, UZ0, GCEIL, UP); mass(SX, BZ0, BX1, BZ1, CEIL, UP); // under the upper floor
// bands all around: beige render at the floor line, blue cladding on the top storey, light coping
const ring = (y0: number, h: number, out: number, color: string) => {
  m.vbox((BX0 + BX1) / 2, BZ0 - out / 2, BX1 - BX0 + 2 * out, out, h, color, y0);
  m.vbox((BX0 + BX1) / 2, BZ1 + out / 2, BX1 - BX0 + 2 * out, out, h, color, y0);
  m.vbox(BX0 - out / 2, (BZ0 + BZ1) / 2, out, BZ1 - BZ0, h, color, y0);
  m.vbox(BX1 + out / 2, (BZ0 + BZ1) / 2, out, BZ1 - BZ0, h, color, y0);
};
{ // plinth, cut at the two open doors of the shop
  const P = "#7c4231", o = 0.05;
  /** A length of plinth along x, cut at the doorways. */
  const strip = (z: number, a0: number, a1: number, cuts: [number, number][]) => {
    let at = a0;
    for (const [c0, c1] of cuts) { m.vbox((at + c0) / 2, z, c0 - at, o, 0.3, P); at = c1; }
    m.vbox((at + a1) / 2, z, a1 - at, o, 0.3, P);
  };
  strip(BZ1 + o / 2, BX0, BACK_DOOR[0], GAME ? G_NORTH : []);
  m.vbox((BACK_DOOR[1] + BX1) / 2, BZ1 + o / 2, BX1 - BACK_DOOR[1], o, 0.3, P);
  if (!GAME) m.vbox(BX0 - o / 2, (BZ0 + BZ1) / 2, o, BZ1 - BZ0, 0.3, P);
  else { m.vbox(BX0 - o / 2, (BZ0 + G_WEST[0]) / 2, o, G_WEST[0] - BZ0, 0.3, P); m.vbox(BX0 - o / 2, (G_WEST[1] + BZ1) / 2, o, BZ1 - G_WEST[1], 0.3, P); }
  strip(BZ0 - o / 2, BX0, HALL_DOOR[0], GAME ? [...G_PORCH, G_SOUTH, G_CANTEEN, SMALL_DOOR] : [SMALL_DOOR]);
  m.vbox((HALL_DOOR[1] + SHOP_DOOR[0]) / 2, BZ0 - o / 2, SHOP_DOOR[0] - HALL_DOOR[1], o, 0.3, P);
  m.vbox((SHOP_DOOR[1] + BX1) / 2, BZ0 - o / 2, BX1 - SHOP_DOOR[1], o, 0.3, P);
  m.vbox(BX1 + o / 2, (BZ0 + EAST_DOOR[0]) / 2, o, EAST_DOOR[0] - BZ0, 0.3, P);
  m.vbox(BX1 + o / 2, (EAST_DOOR[1] + BZ1) / 2, o, BZ1 - EAST_DOOR[1], 0.3, P);
}
ring(3.9, 0.6, 0.06, C.render);
ring(7.5, 1.7, 0.1, C.clad);
ring(BH - 0.14, 0.2, 0.16, C.coping);
for (let x = BX0 + 1.5; x < BX1; x += 1.5) { // cladding ribs on the long sides
  m.vbox(x, BZ0 - 0.115, 0.08, 0.03, 1.56, C.cladDark, 7.5);
  m.vbox(x, BZ1 + 0.115, 0.08, 0.03, 1.56, C.cladDark, 7.5);
}
/** A window flush on a facade: (u, y) its centre along the wall, `face` the wall (s/n: u = x, w/e: u = z). */
const win = (face: "s" | "n" | "w" | "e", u: number, y: number, w = 2.2, h = 1.5, open = false) => {
  const alongX = face === "s" || face === "n";
  const at = face === "s" ? BZ0 : face === "n" ? BZ1 : face === "w" ? BX0 : BX1;
  const out = face === "s" || face === "w" ? -1 : 1;
  const p = (du: number, pw: number, ph: number, depth: number, color: string, dy = 0) => {
    const o = at + out * depth / 2;
    if (alongX) m.vbox(u + du, o, pw, depth, ph, color, y - ph / 2 + dy);
    else m.vbox(o, u + du, depth, pw, ph, color, y - ph / 2 + dy);
  };
  if (open) { // no glazing: only the frame around the opening
    for (const s of [-1, 1]) { p(s * (w / 2 + 0.05), 0.1, h + 0.2, 0.06, C.frame); p(0, w + 0.2, 0.1, 0.06, C.frame, s * (h / 2 + 0.05)); }
  } else {
    p(0, w + 0.2, h + 0.2, 0.06, C.frame);
    p(0, w, h, 0.09, C.glass);
    p(0, 0.07, h, 0.11, C.frame);
    p(0, w, 0.06, 0.11, C.frame, 0.15);
  }
  p(0, w + 0.3, 0.07, 0.16, C.render, -h / 2 - 0.13); // sill
};
/** The open windows, and all those of the upper row, which go with them. */
const winLow = (face: "s" | "n" | "e", u: number) => win(face, u, (WIN_LOW + 2.85) / 2, 2 * WIN_HW, 2.85 - WIN_LOW, true);
const winUp = (face: "s" | "n" | "e", u: number, open: boolean) => win(face, u, (WIN_UP + WIN_TOP) / 2, 2 * WIN_HW, WIN_TOP - WIN_UP, open);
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
  const west = GAME && x < 4; // the ground floor of the game version: its windows are listed apart
  if (x !== 14) winUp("n", x, x === 18 || (GAME && G_UP_N.includes(x))); // 14: an open one at 14.95 instead, see "east gable"
  if (!NORTH_DOORS.includes(x) && x % 8 !== 2 && (!west || x === -2)) { if (x > SX) winLow("n", x); else win("n", x, 2.1); }
  if (SOUTH_PORCHES.some((c) => Math.abs(x - c) <= 4)) continue;
  winUp("s", x, x === 2 || x === 18 || (GAME && (G_WIN_HIGH.includes(x) || G_UP_S.includes(x))));
  if (!SOUTH_DOORS.includes(x) && !west) { if (x > SX) winLow("s", x); else win("s", x, 2.1); }
}
if (GAME) {
  for (const x of [...G_WIN_S, G_WIN_CANTEEN]) winLow("s", x);
  for (const x of G_WIN_N) winLow("n", x);
}
/** An open doorway on the south (-1) or north (1) facade: frame, and one leaf swung outwards. */
const openDoor = (side: 1 | -1, [d0, d1]: [number, number], h: number) => {
  const z = (side < 0 ? BZ0 : BZ1) + side * 0.03;
  m.vbox((d0 + d1) / 2, z, d1 - d0 + 0.2, 0.06, 0.12, C.frame, h);
  for (const x of [d0, d1]) m.vbox(x, z, 0.1, 0.06, h, C.frame);
  const len = Math.min(1.1, d1 - d0 - 0.1);
  m.vbox(d0 - 0.03, z + side * (len / 2 + 0.03), 0.05, len, h - 0.15, "#55606b", 0.03);
};
for (const x of SOUTH_DOORS) { if (GAME) openDoor(-1, x === -10 ? G_SOUTH : G_CANTEEN, 2.3); else door("s", x, 2.4, 2.5); }
for (const c of SOUTH_PORCHES) {
  const F = BZ0 - 0.2; // face of the frame
  const up = c === 10; // upstairs the tall windows of this entrance are openings
  const open = up || GAME; // its doors are open: the stair hall and the shop; in the game version the west entrance too
  const [LD, RD] = up ? [HALL_DOOR, SHOP_DOOR] : G_PORCH;
  if (!open) m.vbox(c, BZ0 - 0.1, 9, 0.2, 8, C.render);
  else {
    // the frame, with the two doorways and the two tall windows above them cut out
    const fr = (x0: number, x1: number, y0: number, y1: number) => { if (x1 - x0 > 0.01) m.vbox((x0 + x1) / 2, BZ0 - 0.1, x1 - x0, 0.2, y1 - y0, C.render, y0); };
    if (up) { fr(c - 4.5, SMALL_DOOR[0], 0, SMALL_H); fr(c - 4.5, c - 3.55, SMALL_H, 8); } else fr(c - 4.5, c - 3.55, 0, 8); fr(c - 0.45, c + 0.45, 0, 8); fr(c + 3.55, c + 4.5, 0, 8);
    for (const [x0, x1, d0, d1] of [[c - 3.55, c - 0.45, ...LD], [c + 0.45, c + 3.55, ...RD]]) {
      if (up && x0 < c - 3) { fr(SMALL_DOOR[1], d0, 0, 2.3); fr(x0, SMALL_DOOR[1], SMALL_H, 2.3); } else fr(x0, Math.max(x0, d0), 0, 2.3); fr(Math.min(x1, d1), x1, 0, 2.3);
      fr(x0, x1, 2.3, 5.05); fr(x0, x1, 7.25, 8);
          }
  }
  for (const side of [-1, 1]) {
    m.deco({ t: "box", x: c + side * 2.25, y: 8.55, z: BZ0 - 0.1, w: 4.75, h: 0.5, d: 0.2, color: C.render, rz: -side * 0.3 });
    // a pair of glazed doors with a transom, tall windows above
    const x = c + side * 2;
    if (open) {
      // open doorway: frame, transom, the leaves swung outwards (the left-hand one keeps a fixed pane)
      m.vbox(x, F - 0.02, 3.3, 0.05, 0.5, C.frame, 2.3);
      m.vbox(x, F - 0.04, 3.1, 0.05, 0.4, C.glass, 2.35);
      const [d0, d1] = side === 1 ? RD : LD;
      for (const [dx, sgn] of [[d0, -1], [d1, 1]]) {
        const lx = dx + sgn * 0.03, len = (d1 - d0) / 2 - 0.05;
        m.vbox(dx, F - 0.02, 0.1, 0.06, 2.3, C.frame);
        m.vbox(lx, F - len / 2 - 0.05, 0.05, len, 2.2, C.glassDark, 0.05);
        m.vbox(lx, F - len / 2 - 0.05, 0.07, len + 0.05, 0.06, C.frame, 2.22);
        m.vbox(lx, F - len - 0.07, 0.07, 0.06, 2.25, C.frame);
      }
      if (side === -1 && up) { // the narrow door of the small room, its leaf swung outwards
        const [s0, s1] = SMALL_DOOR;
        for (const dx of [s0 + 0.03, s1 - 0.01]) m.vbox(dx, F - 0.02, 0.06, 0.06, 2.3, C.frame);
        m.vbox((s0 + s1) / 2, F - 0.02, s1 - s0, 0.06, 2.3 - SMALL_H, C.frame, SMALL_H);
        m.vbox(s0 - 0.03, F - 0.5, 0.05, 0.9, SMALL_H - 0.1, C.glassDark, 0.05);
        m.vbox(s0 - 0.03, F - 0.97, 0.07, 0.06, SMALL_H - 0.05, C.frame); m.vbox(s0 - 0.03, F - 0.5, 0.07, 0.95, 0.06, C.frame, SMALL_H - 0.08);
      } else if (side === -1) { m.vbox((x - 1.65 + d0) / 2, F - 0.02, d0 - (x - 1.65), 0.05, 2.3, C.frame); m.vbox((x - 1.6 + d0) / 2, F - 0.04, d0 - (x - 1.6) - 0.1, 0.05, 2.1, C.glassDark, 0.05); }
    } else {
      m.vbox(x, F - 0.02, 3.3, 0.05, 2.8, C.frame);
      m.vbox(x, F - 0.04, 3.1, 0.05, 2.1, C.glassDark, 0.05);
      m.vbox(x, F - 0.04, 3.1, 0.05, 0.45, C.glass, 2.25);
      for (const dx of [-0.78, 0, 0.78]) m.vbox(x + dx, F - 0.06, 0.07, 0.05, 2.15, C.frame, 0.05);
    }
    if (open) { // upstairs these are openings: only the frame
      for (const dx of [-1.6, 1.6]) m.vbox(x + dx, F - 0.02, 0.1, 0.05, 2.4, C.frame, 4.95);
      for (const y of [4.95, 7.25]) m.vbox(x, F - 0.02, 3.3, 0.05, 0.1, C.frame, y);
    } else {
      m.vbox(x, F - 0.02, 3.3, 0.05, 2.4, C.frame, 4.95);
      m.vbox(x, F - 0.04, 3.1, 0.05, 2.2, C.glass, 5.05);
      for (const dx of [-0.52, 0.52]) m.vbox(x + dx, F - 0.06, 0.07, 0.05, 2.2, C.frame, 5.05);
      m.vbox(x, F - 0.06, 3.1, 0.05, 0.07, C.frame, 5.75);
    }
  }
  m.vbox(c, F - 0.03, 0.6, 0.06, 7.9, C.brick); // brick pier between the two halves
  m.vbox(c, F - 0.07, 7.4, 0.08, 0.85, C.white, 2.88); // sign band
  if (c === 10) { // the two companies of this entrance
    m.deco({ t: "sign", img: "fichepaie", x: c - 2, y: 3.305, z: F - 0.12, w: 2.15, h: 0.78 });
    m.deco({ t: "sign", img: "petanqueshop", x: c + 2, y: 3.305, z: F - 0.12, w: 2.9, h: 0.47 });
  }
  m.vbox(c, F - 0.1, 0.3, 0.2, 0.22, "#3a3d42", 7.85); // floodlight
  // clipped hedges either side of the path, from the pavement to the car park
  for (const side of [-1, 1]) {
    const hx = c + side * 3.6, z1 = rowZ(hx) + 1.9; // stops at the pavement along the spaces
    if (z1 < -6) hedge(hx - 0.6, z1, hx + 0.6, -5.3, 1.4);
    if (c === 10 && side === 1) hedge(hx + 0.6, z1, hx + 3, z1 + 1.2, 1.4); // the east one turns a corner along the pavement
  }
}
for (const x of NORTH_DOORS) if (x !== 20) { if (!GAME || x !== -20) door("n", x, 1.1, 2.2, "#55606b"); }
if (GAME) for (const d of G_NORTH) openDoor(1, d, 2.2);
// the back door of the shop's warehouse is open: frame and the leaf swung out
m.vbox(20, BZ1 + 0.03, BACK_DOOR[1] - BACK_DOOR[0] + 0.2, 0.06, 0.12, C.frame, 2.2);
for (const x of BACK_DOOR) m.vbox(x, BZ1 + 0.03, 0.1, 0.06, 2.3, C.frame);
m.vbox(BACK_DOOR[0] - 0.03, BZ1 + 0.58, 0.05, 1.05, 2.15, "#55606b", 0.03);
// west gable (on the street): beige frame with a pointed top, door and roller shutter, upstairs windows
if (!GAME) { m.vbox(BX0 - 0.1, 7.5, 0.2, 10, 8, C.render); m.vbox(BX0 - 0.21, 7.5, 0.04, 8.4, 2.4, C.brick, 0.3); }
else { // the same, cut out at the roller shutter, which is up
  const [g0, g1] = G_WEST, GT = 2.5, [[a0, a1], [b0, b1]] = G_UP_W;
  const fr = (z0: number, z1: number, y0: number, y1: number) => m.vbox(BX0 - 0.1, (z0 + z1) / 2, 0.2, z1 - z0, y1 - y0, C.render, y0);
  fr(2.5, g0, 0, WIN_UP); fr(g1, 12.5, 0, WIN_UP); fr(g0, g1, GT, WIN_UP); fr(2.5, 12.5, WIN_TOP, 8); // and around the two upstairs windows
  fr(2.5, a0, WIN_UP, WIN_TOP); fr(a1, b0, WIN_UP, WIN_TOP); fr(b1, 12.5, WIN_UP, WIN_TOP);
  m.vbox(BX0 - 0.21, (3.3 + g0) / 2, 0.04, g0 - 3.3, 2.4, C.brick, 0.3); m.vbox(BX0 - 0.21, (g1 + 11.7) / 2, 0.04, 11.7 - g1, 2.4, C.brick, 0.3);
  m.vbox(BX0 - 0.21, (g0 + g1) / 2, 0.04, g1 - g0, 2.7 - GT, C.brick, GT);
}
m.vbox(BX0 - 0.21, 7.5, 0.04, 8.4, 0.7, C.brick, 4);
for (const side of [-1, 1]) {
  m.deco({ t: "box", x: BX0 - 0.1, y: 8.55, z: 7.5 + side * 2.5, w: 5.25, h: 0.5, d: 0.2, color: C.render, r: Math.PI / 2, rz: side * 0.3 });
}
{
  const gx = BX0 - 0.24;
  for (const z of [6.1, 8.9]) {
    if (GAME) { // open: only the frame
      for (const d of [-1.2, 1.2]) m.vbox(gx, z + d, 0.05, 0.1, WIN_TOP - WIN_UP + 0.2, C.frame, WIN_UP - 0.1);
      for (const y of [WIN_UP - 0.1, WIN_TOP]) m.vbox(gx, z, 0.05, 2.5, 0.1, C.frame, y);
      continue;
    }
    m.vbox(gx, z, 0.05, 2.5, 1.8, C.frame, 5.3);
    m.vbox(gx - 0.02, z, 0.05, 2.3, 1.6, C.glass, 5.4);
    m.vbox(gx - 0.04, z, 0.05, 0.07, 1.6, C.frame, 5.4);
  }
  m.vbox(gx, 5.9, 0.05, 1.7, 2.4, C.frame); m.vbox(gx - 0.02, 5.9, 0.05, 1.5, 2.3, C.glassDark); // glazed door
  if (GAME) { // rolled up in its box; the frame of the opening
    m.vbox(gx - 0.05, 9.1, 0.32, 2.6, 0.32, C.shutter, 2.5);
    for (const z of G_WEST) m.vbox(gx + 0.08, z, 0.26, 0.1, 2.5, "#8d9499");
  } else {
    m.vbox(gx, 9.1, 0.05, 2.4, 2.6, C.shutter); // roller shutter
    for (let y = 0.3; y < 2.6; y += 0.3) m.vbox(gx - 0.02, 9.1, 0.03, 2.4, 0.03, "#b9b9b3", y);
  }
  m.vbox(BX0 - 0.12, 15.6, 0.05, 1, 0.9, "#8d9499", 7.9); // "26 bis" plate
}
// east gable
for (const z of [7.25, 11]) winUp("e", z, true); // none in the meeting room; 7.25: in the middle of the break room
for (const x of [14.95, 21.05]) winUp("n", x, true); // the other two north windows of the open space (with 18), off the 4 m grid: clear of its corners
for (const z of [1, 11, 15.5]) winLow("e", z);
// the east door (end of the shop's corridor) is open: frame and one leaf swung out
m.vbox(BX1 + 0.03, 6, 0.06, 2, 0.12, C.frame, 2.2);
for (const z of EAST_DOOR) m.vbox(BX1 + 0.03, z, 0.06, 0.1, 2.3, C.frame);
m.vbox(BX1 + 0.85, EAST_DOOR[1] + 0.05, 1.6, 0.05, 2.15, "#55606b", 0.03);
// downpipes, roof skylights and units (out of reach)
const PIPES: Record<number, number> = GAME ? { [-28]: -27.7, [-12]: -12.5, 6: 4.9 } : { 6: 4.9 }; // in the game version, clear of the open door and window
for (const x of [-28, -12, 6, 18]) { m.vbox(PIPES[x] ?? x + 2, BZ0 - 0.07, 0.12, 0.12, 7.5, "#8d9499"); m.vbox(x === 18 ? 12 : x, BZ1 + 0.07, 0.12, 0.12, 7.5, "#8d9499"); }
for (const [x, z] of [[-24, 4], [-19, 9], [-13, 5], [-7, 10], [-1, 4], [5, 9], [11, 5]]) m.vbox(x, z, 1.2, 1.2, 0.35, C.skylight, BH);
m.vbox(-16, 11, 2, 1.5, 1, C.roofUnit, BH); m.vbox(8, 11.5, 2.4, 1.5, 1.1, C.roofUnit, BH); m.vbox(18, 4, 1.3, 1.3, 0.8, C.roofUnit, BH);

// ------------------------------------------------------------------ shop interior (ground floor of the east unit)
// Reception behind the right-hand doors of the east entrance, with its counter; behind the counter a
// double door to the boules warehouse (north) and its engraving machine; a corridor to the east door;
// an office in the south-east corner, entered from the corridor.
{
  const IN = "#e9e6dc", IN2 = "#d9d6cc", T = 0.3;
  /** A wall piece: something to look at, an invisible box to collide with. */
  const wall = (x0: number, z0: number, x1: number, z1: number, color = IN, y0 = 0, h = CEIL - y0) => {
    m.rect(x0, z0, x1, z1, h, "#000000", "prop", y0);
    m.vbox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(z1 - z0), h, color, y0);
  };
  const X1 = BX1 - T, Z0 = BZ0 + T, Z1 = BZ1 - T, XW = SX + T; // inner faces
  // shell: brick outside, a light lining inside; doors and windows are real openings
  type Hole = [number, number, number, number]; // from, to along the wall, bottom, top
  /** An outer wall along x (`alongX`) or z, between a0 and a1, `f0..f1` its thickness, lined on the `inner` side. */
  const shell = (alongX: boolean, f0: number, f1: number, a0: number, a1: number, inner: number, holes: Hole[]) => {
    const piece = (p0: number, p1: number, y0: number, y1: number) => {
      if (p1 - p0 < 0.01 || y1 - y0 < 0.01) return;
      if (alongX) { wall(p0, f0, p1, f1, C.brick, y0, y1 - y0); m.vbox((p0 + p1) / 2, inner, p1 - p0, 0.02, y1 - y0, IN, y0); }
      else { wall(f0, p0, f1, p1, C.brick, y0, y1 - y0); m.vbox(inner, (p0 + p1) / 2, 0.02, p1 - p0, y1 - y0, IN, y0); }
    };
    let at = a0;
    for (const [h0, h1, y0, y1] of [...holes].sort((p, q) => p[0] - q[0])) {
      piece(at, h0, 0, CEIL); piece(h0, h1, 0, y0); piece(h0, h1, y1, CEIL);
      at = h1;
    }
    piece(at, a1, 0, CEIL);
  };
  const W = (c: number): Hole => [c - WIN_HW, c + WIN_HW, WIN_LOW, 2.85]; // the ground-floor windows
  shell(true, BZ0, Z0, SX, BX1, Z0 + 0.01, [[SHOP_DOOR[0], SHOP_DOOR[1], 0, 2.3], W(18)]);
  shell(false, X1, BX1, Z0, Z1, X1 - 0.01, [[EAST_DOOR[0], EAST_DOOR[1], 0, 2.2], W(1), W(11), W(15.5)]);
  shell(true, Z1, BZ1, SX, BX1, Z1 - 0.01, [[BACK_DOOR[0], BACK_DOOR[1], 0, 2.2], W(14)]);
  wall(SX, BZ0, XW, BZ1, C.brick);
  m.vbox(XW + 0.01, (BZ0 + BZ1) / 2, 0.02, BZ1 - BZ0 - 0.6, CEIL, IN);
  m.vbox(16.5, (BZ0 + BZ1) / 2, 12.4, BZ1 - BZ0 - 0.6, 0.06, "#f1efe8", CEIL - 0.06); // ceiling
  // partitions
  const WZ = 7, OZ = 5, OX = 16; // warehouse wall, office north wall, office west wall
  wall(XW, WZ - 0.1, 10.8, WZ + 0.1); wall(13.2, WZ - 0.1, X1, WZ + 0.1); wall(10.8, WZ - 0.1, 13.2, WZ + 0.1, IN, 2.2);
  wall(OX - 0.1, Z0, OX + 0.1, OZ + 0.1);
  const [od0, od1] = GAME ? [16.35, 18.15] : [16.6, 18]; // office door
  wall(OX + 0.1, OZ - 0.1, od0, OZ + 0.1); wall(od1, OZ - 0.1, X1, OZ + 0.1); wall(od0, OZ - 0.1, od1, OZ + 0.1, IN, 2.2);
  // open door leaves (visual): the warehouse double door, the office door
  m.vbox(10.85, WZ + 0.7, 0.05, 1.2, 2.15, "#8d9499", 0.02); m.vbox(13.15, WZ + 0.7, 0.05, 1.2, 2.15, "#8d9499", 0.02);
  m.vbox(od1 - 0.05, OZ - 0.75, 0.05, 1.3, 2.15, "#b08a5a", 0.02);
  // floors: light tiles in the reception and the corridor, bare concrete in the warehouse, carpet in the office
  m.deco({ t: "paint", x: 16.5, z: 2, w: 12.4, d: 9.8, y: 0.004, color: "#cfcbbd" });
  m.deco({ t: "paint", x: 16.5, z: (7.1 + BZ1 - 0.3) / 2, w: 12.4, d: BZ1 - 0.3 - 7.1, y: 0.004, color: "#8e9093" });
  m.deco({ t: "paint", x: 19.4, z: 1.1, w: 6.6, d: 7.6, y: 0.008, color: "#5d6f86" });
  m.deco({ t: "paint", x: 12, z: -2, w: 2.2, d: 1.1, y: 0.012, color: "#3a3d42" }); // doormat
  for (const [x, z] of [[13, 1], [13, 4.6], [19.5, 1], [13.5, 11], [19.5, 11], [19.5, 6], [13.5, 15.5], [19.5, 15.5]]) m.vbox(x, z, 1.2, 0.3, 0.05, "#fffdf2", CEIL - 0.12); // ceiling lights

  // --- reception: counter (east-west, in front of the warehouse door), display of boules, a bench
  m.box(12.2, 5.3, 3.8, 0.7, 1.05, "#9a3b2e", "block");
  m.vbox(12.2, 5.3, 4, 0.9, 0.06, "#e9e6dc", 1.05);
  m.vbox(11.2, 5.4, 0.5, 0.35, 0.4, "#2a2d31", 1.11); m.vbox(11.2, 5.22, 0.44, 0.03, 0.3, "#7fb6d6", 1.18); // till
  m.vbox(13.2, 5.3, 0.3, 0.3, 0.08, "#b9bdc0", 1.11); m.vbox(13.2, 5.3, 0.16, 0.16, 0.16, "#8d9499", 1.19); // a boule on its stand
  const boules = (x: number, z: number, y: number, n: number, alongX: boolean, steel = "#a9aeb3") => {
    for (let i = 0; i < n; i++) m.vbox(x + (alongX ? i * 0.22 : 0), z + (alongX ? 0 : i * 0.22), 0.15, 0.15, 0.15, i % 4 === 3 ? "#c9a24a" : steel, y);
  };
  m.rect(XW, -2.2, XW + 0.45, 2.6, 1.9, "#000000", "prop");
  m.vbox(XW + 0.03, 0.2, 0.05, 4.8, 1.9, "#6b4f38");
  for (const y of [0.1, 0.7, 1.3, 1.85]) m.vbox(XW + 0.22, 0.2, 0.44, 4.8, 0.05, "#8a6a4a", y);
  for (const y of [0.15, 0.75, 1.35]) { boules(XW + 0.22, -2, y, 8, false); boules(XW + 0.22, 0.4, y, 9, false, "#7d8388"); }
  m.box(15.5, -0.6, 0.5, 1.8, 0.45, C.wood, "block");
  // --- warehouse: racks of cartons of boules, pallets, the engraving machine
  const rack = (x0: number, z0: number, len: number) => {
    m.rect(x0, z0, x0 + len, z0 + 0.8, 2.4, "#000000", "prop");
    for (const dx of [0.04, len / 2, len - 0.04]) for (const dz of [0.05, 0.75]) m.vbox(x0 + dx, z0 + dz, 0.08, 0.08, 2.4, "#2f5f9e");
    for (const y of [0.12, 0.9, 1.65, 2.34]) m.vbox(x0 + len / 2, z0 + 0.4, len, 0.8, 0.06, "#c8752f", y);
    for (const y of [0.18, 0.96, 1.71]) for (let x = x0 + 0.4; x < x0 + len - 0.3; x += 0.75) {
      const k = Math.round(x * 7 + y * 13) % 5;
      if (k === 0) boules(x - 0.2, z0 + 0.4, y, 3, true);
      else m.vbox(x, z0 + 0.4, 0.6, 0.62, k > 2 ? 0.5 : 0.36, k % 2 ? "#b08a5a" : "#a07a4c", y);
    }
  };
  rack(GAME ? 10.32 : 10.6, 16.8, 2.1); rack(16.2, 16.8, 2.8); rack(13.2, 11.6, 4.4); rack(13.2, 12.4, 4.4); rack(GAME ? 10.32 : 10.6, 14.2, 0.9);
  const px = GAME ? 10.8 : 11.4;
  m.prop("pallet", px, 9.6, { r: 0.1, solid: false }); m.prop("cartonStack", px, 9.6, { y: 0.12 });
  m.prop("pallet", 21.8, 14, { r: 1.5, solid: false }); m.prop("cartons", 21.8, 14, { y: 0.12, r: 0.4, solid: !GAME });
  m.prop("cartons", 15, 8.2, { r: 0.7, solid: !GAME });
  {
    // engraving machine: cabinet with a glazed hood, the laser gantry over a boule held in a chuck, control desk
    const X = GAME ? 19.9 : 20.2, Z = 9.6, CX = X - (GAME ? 1.8 : 2.1), B = "#3d6a8a", D = "#2a2d31";
    m.box(X, Z, 3, 1.5, 1, B, "block");
    m.rect(X - 1.5, Z - 0.75, X + 1.5, Z + 0.75, 1.3, "#000000", "prop", 1);
    m.vbox(X, Z, 3.04, 1.54, 0.08, D, 1);
    for (const dx of [-1.45, 1.45]) for (const dz of [-0.7, 0.7]) m.vbox(X + dx, Z + dz, 0.1, 0.1, 1.2, D, 1.08);
    m.vbox(X, Z, 3, 1.5, 0.08, D, 2.2);
    m.vbox(X, Z + 0.72, 2.8, 0.03, 1.12, "#9fc4d8", 1.08); m.vbox(X + 1.47, Z, 0.03, 1.3, 1.12, "#9fc4d8", 1.08); m.vbox(X - 1.47, Z, 0.03, 1.3, 1.12, "#9fc4d8", 1.08);
    m.vbox(X, Z, 2.7, 0.14, 0.14, "#c9ccd0", 1.9); // gantry rail
    m.vbox(X - 0.3, Z, 0.3, 0.3, 0.45, "#c8452f", 1.5); m.vbox(X - 0.3, Z, 0.06, 0.06, 0.12, "#f1c232", 1.38); // laser head
    m.vbox(X - 0.3, Z, 0.5, 0.5, 0.1, "#6c7075", 1.08); m.vbox(X - 0.3, Z, 0.2, 0.2, 0.2, "#b9bdc0", 1.18); // chuck and boule
    m.vbox(X + 0.9, Z - 0.1, 0.6, 0.5, 0.3, "#6c7075", 1.08);
    m.vbox(X, Z - 0.76, 1.2, 0.03, 0.3, "#f1c232", 0.5); // warning stripe
    m.box(CX, Z - 0.3, 0.6, 0.6, 1.1, "#c9ccd0", "block"); // control desk
    m.vbox(CX, Z - 0.3, 0.5, 0.06, 0.4, D, 1.15); m.vbox(CX, Z - 0.34, 0.42, 0.02, 0.3, "#6fd08a", 1.2);
    m.vbox(CX, Z - 0.5, 0.12, 0.12, 0.08, "#c8452f", 1.1);
    m.vbox(X + 1.1, Z + 0.3, 0.3, 0.3, CEIL - 2.28, "#8d9499", 2.28); // extraction duct to the ceiling
  }
  // --- office: desk with two screens, chair, filing cabinets, a plant
  const dd = GAME ? 0.2 : 0; // the game version: more room behind the desk
  m.box(20.6 + dd, -1.2 + dd, 2.2, 0.9, 0.75, C.wood, "block"); m.box(GAME ? 22.25 : 21.9, 0.4, 0.9, 2.2, 0.75, C.wood, "block");
  for (const x of [20.2, 21]) { m.vbox(x + dd, -1.45 + dd, 0.08, 0.08, 0.2, "#2a2d31", 0.75); m.vbox(x + dd, -1.47 + dd, 0.7, 0.04, 0.42, "#2a2d31", 0.92); m.vbox(x + dd, -1.44 + dd, 0.62, 0.02, 0.34, "#7fb6d6", 0.96); }
  m.vbox(20.6 + dd, -1 + dd, 0.5, 0.16, 0.03, "#3a3d42", 0.75);
  soft(20.4, 0.1, 0.55, 0.55, 0.48, "#3a3d42"); m.vbox(20.4, 0.38, 0.55, 0.08, 0.6, "#3a3d42", 0.48); // chair
  m.box(16.5, 0.5, 0.6, 2.4, CABINET_H, "#8d9499", "block");
  for (const z of [-0.3, 0.5, 1.3]) for (const y of GAME ? [0.25, 0.6, 0.95] : [0.25, 0.68, 1.1]) m.vbox(16.82, z, 0.02, 0.7, 0.34, "#a3a9ae", y - 0.17);
  soft(22.2, 4.3, 0.5, 0.5, 0.5, "#b0603a"); m.vbox(22.2, 4.3, 0.7, 0.7, 0.8, "#4e7a40", 0.5); m.vbox(22.15, 4.35, 0.4, 0.4, 0.35, "#5c8a47", 1.3);
  m.vbox(19.5, OZ - 0.12, 1.6, 0.03, 1, "#f4f2ea", 1.2); m.vbox(19.5, OZ - 0.14, 1.4, 0.02, 0.08, "#c8452f", 1.9); // whiteboard
}

// ------------------------------------------------------------------ corridor, stairs and upstairs landing
// Behind the left-hand doors of the east entrance: room for two bins, the corridor, a
// straight flight at the far end, a corner landing, then the flight turns left (west) and arrives at the north end
// of the upstairs corridor. That corridor is an L: south along x UX0..UX1, then east to the shop's wall.
// Its two doors (south, and east at the end) lead to the upper floor, see below.
{
  const IN = "#e4e1d6", FL = "#75808c", T = 0.3, MID = 2; // FL: the carpet, from the first step up
  const solid = (x0: number, z0: number, x1: number, z1: number, color = IN, y0 = 0, h = GCEIL - y0) => {
    m.rect(x0, z0, x1, z1, h, "#000000", "prop", y0);
    m.vbox((x0 + x1) / 2, (z0 + z1) / 2, Math.abs(x1 - x0), Math.abs(z1 - z0), h, color, y0);
  };
  // south wall around the doorway
  solid(SMALL_DOOR[1], BZ0, HALL_DOOR[0], BZ0 + T, C.brick); solid(GX0, BZ0, SMALL_DOOR[1], BZ0 + T, C.brick, SMALL_H);
  solid(SMALL_DOOR[1], BZ0 + T, HALL_DOOR[0], SR_Z1 + 0.1); solid(GX0, SR_Z1, SMALL_DOOR[1], SR_Z1 + 0.1); // partition of the small room
  solid(HALL_DOOR[1], BZ0, SX, BZ0 + T, C.brick);
  solid(HALL_DOOR[0], BZ0, HALL_DOOR[1], BZ0 + T, C.brick, 2.3);
  // masses under the upper floor, the slab over the ground corridor, the core the stairs turn around
  solid(UX0, UZ0, UX1, ZN, IN, 0, UP);
  solid(UX1, UZ0, GX0, UZ1, IN, 0, UP);
  solid(GX0, UZ0, SX, UZ1, IN, SLAB, UP - SLAB);
  m.vbox(8.5, UZ0 + 0.005, 3, 0.02, SLAB - GCEIL, IN, GCEIL);
  solid(UX1, UZ1, GX0, SZ0, IN, 0, UTOP);
  solid(GX0, UZ1 - 0.1, SX, UZ1 + 0.1, IN, UP, UTOP - UP); // upstairs wall above the stairwell
  // linings of the brick masses around
  m.vbox(GX0 + 0.01, (SR_Z1 + 0.1 + UZ0) / 2, 0.02, UZ0 - SR_Z1 - 0.1, GCEIL, IN);
  { // the small room: linings, floor, and what a caretaker keeps there
    const z0 = BZ0 + T, x1 = SMALL_DOOR[1], zc = (z0 + SR_Z1) / 2, xc = (SR_X0 + x1) / 2;
    m.vbox(SR_X0 + 0.01, zc, 0.02, SR_Z1 - z0, GCEIL, IN); m.vbox((SR_X0 + GX0) / 2, SR_Z1 - 0.01, GX0 - SR_X0, 0.02, GCEIL, IN);
    m.vbox((SR_X0 + SMALL_DOOR[0]) / 2, z0 + 0.01, SMALL_DOOR[0] - SR_X0, 0.02, GCEIL, IN); m.vbox((SMALL_DOOR[0] + GX0) / 2, z0 + 0.01, GX0 - SMALL_DOOR[0], 0.02, GCEIL - SMALL_H, IN, SMALL_H);
    m.vbox((SR_X0 + GX0) / 2, zc, GX0 - SR_X0, SR_Z1 - z0, 0.05, "#f1efe8", GCEIL - 0.05); m.vbox(5.6, zc, 0.3, 1.2, 0.05, "#fffdf2", GCEIL - 0.12);
    m.deco({ t: "paint", x: xc, z: zc, w: x1 - SR_X0, d: SR_Z1 - z0, y: 0.008, color: "#9a9b98" });
    const cz = GAME ? 0.65 : 0.4; // clear of the hole M5
    m.box(SR_X0 + 0.25, cz, 0.5, 2.6, 2, "#8d9499", "block"); // metal cupboards
    for (const dz of [-0.65, 0, 0.65]) m.vbox(SR_X0 + 0.51, cz + dz, 0.02, 0.03, 1.9, "#5d646b", 0.05);
    m.box(6.2, SR_Z1 - 0.3, 1.1, 0.5, 0.9, C.wood, "block"); m.vbox(6, SR_Z1 - 0.3, 0.4, 0.3, 0.3, "#c8452f", 0.9); // bench, tool box
  }
  m.vbox(SX - 0.01, (BZ0 + UZ0) / 2, 0.02, UZ0 - BZ0, GCEIL, IN); m.vbox(SX - 0.01, (UZ0 + NWZ) / 2, 0.02, NWZ - UZ0, SLAB, IN);
  m.vbox(SX - 0.01, (NWZ + ZN) / 2, 0.02, ZN - NWZ, UTOP, IN);
  m.vbox((UX0 + SX) / 2, ZN - 0.01, SX - UX0, 0.02, UTOP, IN);
  m.vbox(UX0 + 0.01, (UZ0 + ZN) / 2, 0.02, ZN - UZ0, UTOP, IN);
  m.vbox(8.5, BZ0 + T + 0.01, 3, 0.02, GCEIL - 2.3, IN, 2.3);  m.vbox(9.8, BZ0 + T + 0.01, 0.4, 0.02, 2.3, IN);
  m.vbox(8.5, (BZ0 + UZ0) / 2, 3, UZ0 - BZ0, 0.05, "#f1efe8", GCEIL - 0.05); // ceilings
  m.vbox((UX0 + SX) / 2, (UZ0 + ZN) / 2, SX - UX0, ZN - UZ0, 0.05, "#f1efe8", UTOP - 0.05);
  // entrance: doormat, two bins against the wall, letter boxes
  m.deco({ t: "paint", x: 8.6, z: -2.1, w: 1.6, d: 0.9, y: 0.02, color: "#3a3d42" });
  for (const [z, lid] of [[-1.2, "#d8b13a"], [-0.6, "#4f7fb5"]] as const) { soft(7.74, z, 0.44, 0.5, 0.9, "#565b62"); m.vbox(7.75, z, 0.48, 0.54, 0.07, lid, 0.9); }
  m.vbox(SX - 0.1, -1.6, 0.16, 1.6, 0.9, "#8d9499", 1); for (let i = 0; i < 4; i++) m.vbox(SX - 0.19, -2.2 + i * 0.4, 0.02, 0.34, 0.36, "#b9bdc0", 1.05 + (i % 2) * 0.42);
  // a straight flight at the end of the corridor, up to the corner landing, then the flight to the left
  const stair0 = m.boxes.length;
  const RUN = 0.7, r1 = (Math.ceil(MID / 0.4 - 1e-6) - 1) * RUN;
  m.stairs(8.5, SZ0 - r1, 0, 1, SX - GX0, MID, FL, 0, RUN);
  m.rect(GX0, SZ0, SX, ZN, MID, FL, "stairs");
  const zc = (SZ0 + ZN) / 2;
  // in metres: `lift` would stretch some steps beyond what a player can climb
  fixed(() => {
    const r2 = m.stairs(GX0 * K, zc * K, -1, 0, (ZN - SZ0) * K, lift(UP), FL, MID);
    m.rect(UX1 * K, SZ0 * K, GX0 * K - r2, ZN * K, lift(UP), FL, "stairs");
  });
  m.vbox(8.5, (BZ0 + SZ0 - r1) / 2, 3, SZ0 - r1 - BZ0, 0.013, "#f4f3ee", 0, "tiles"); // white tiles up to the first step
  for (let i = stair0; i < m.boxes.length; i++) if (m.boxes[i].kind === "stairs") m.boxes[i].tex = "carpet";
  m.vbox(SX - 0.08, GAME ? 1.2 : 3, 0.12, 1.2, 0.6, "#f4f2ea", 0.2); // radiator (game version: clear of the hole M7)
  // upstairs corridor: carpet, a plant, lights
  m.vbox((UX0 + UX1) / 2, (UZ0 - 0.1 + ZN) / 2, UX1 - UX0, ZN - UZ0 + 0.1, 0.013, FL, UP, "carpet");
  m.vbox((UX1 + 6.3) / 2, (UZ0 - 0.1 + UZ1) / 2, 6.3 - UX1, UZ1 - UZ0 + 0.1, 0.013, FL, UP, "carpet"); // up to the door of the hall
  soft(UX0 + 0.45, UZ0 + 0.45, 0.5, 0.5, 0.5, "#b0603a", UP); m.vbox(UX0 + 0.45, UZ0 + 0.45, 0.7, 0.7, 0.9, "#4e7a40", UP + 0.5);
  for (const [x, z, y] of [[8.5, -1, GCEIL], [8.5, 3, GCEIL], [8.5, 11, UTOP], [3.5, zc, UTOP], [-1.15, 10, UTOP], [3, 6.75, UTOP], [8, 6.75, UTOP]]) m.vbox(x, z, 0.3, 1.2, 0.05, "#fffdf2", y - 0.12);
}

// ------------------------------------------------------------------ upper floor (east part)
// From the corridor at the top of the stairs: south door to the open-plan office; east door to a hall
// with the toilets in its corner, an office to the south, and a way into the east wing: the big meeting
// room at its south end, a corridor running north along the archives and the break room, and the north
// office: six desks in the wing plus the part above the warehouse.
// One small room of the wing is closed.
{
  const IN = "#e4e1d6", T = 0.3, PX = 6.2, CX = 15.7, NR = 12, X1 = BX1 - T; // office | hall partition, wing corridor, north room
  type Hole = [number, number, number, number]; // from, to along the wall, bottom, top
  const D = (a: number, b: number): Hole => [a, b, UP, UP + 2.2];
  const W = (c: number): Hole => [c - WIN_HW, c + WIN_HW, WIN_UP, WIN_TOP];
  const FRAME = "#454a52"; // door frames: anthracite
  /** A wall of the upper floor along x (`alongX`) or z, `f0..f1` thick, from a0 to a1, with openings; `line`: where its lining goes. */
  const run = (alongX: boolean, f0: number, f1: number, a0: number, a1: number, color: string, holes: Hole[], line?: number) => {
    const piece = (p0: number, p1: number, y0: number, y1: number) => {
      if (p1 - p0 < 0.01 || y1 - y0 < 0.01) return;
      if (alongX) mass(p0, f0, p1, f1, y0, y1, color); else mass(f0, p0, f1, p1, y0, y1, color);
      if (line === undefined) return;
      if (alongX) m.vbox((p0 + p1) / 2, line, p1 - p0, 0.02, y1 - y0, IN, y0); else m.vbox(line, (p0 + p1) / 2, 0.02, p1 - p0, y1 - y0, IN, y0);
    };
    let at = a0;
    for (const [h0, h1, y0, y1] of [...holes].sort((p, q) => p[0] - q[0])) {
      piece(at, h0, UP, UTOP); piece(h0, h1, UP, y0); piece(h0, h1, y1, UTOP);
      at = h1;
      if (y0 > UP + 0.01 || color === C.brick) continue;
      // door frame around the opening, proud of both faces: on walls of one colour the doorways must read from any angle
      const FW = 0.09, th = f1 - f0 + 0.06, mid = (f0 + f1) / 2;
      const bar = (c: number, len: number, h: number, y: number, t = th) => { if (alongX) m.vbox(c, mid, len, t, h, FRAME, y); else m.vbox(mid, c, t, len, h, FRAME, y); };
      // 1 cm into the opening and past each other: no face of the frame lies in the plane of a wall face or of another bar
      const IN_ = 0.01;
      bar(h0 - FW / 2 + IN_ / 2, FW + IN_, y1 - UP, UP); bar(h1 + FW / 2 - IN_ / 2, FW + IN_, y1 - UP, UP);
      bar((h0 + h1) / 2, h1 - h0 + 2 * FW + 0.02, FW + IN_, y1 - IN_, th + 0.01);
    }
    piece(at, a1, UP, UTOP);
  };
  const BAY: [number, number] = [6.8, 9.8]; // wide bay window between the hall and the south office, without panes
  // outer walls, windows open
  run(true, BZ0, BZ0 + T, UX0, BX1, C.brick, [W(2), [6.45, 9.55, 5.05, 7.25], [10.45, 13.55, 5.05, 7.25], W(18)], BZ0 + T + 0.01);
  run(false, X1, BX1, BZ0 + T, BZ1 - T, C.brick, [W(7.25), W(11)], X1 - 0.01);
  run(true, BZ1 - T, BZ1, WING, BX1, C.brick, [W(14.95), W(18), W(21.05)], BZ1 - T - 0.01);
  m.vbox(UX0 + 0.01, (BZ0 + UZ0) / 2, 0.02, UZ0 - BZ0, UTOP - UP, IN, UP);
  m.vbox((SX + WING) / 2, NWZ - 0.01, WING - SX, 0.02, UTOP - UP, IN, UP); m.vbox(WING + 0.01, (NWZ + BZ1) / 2, 0.02, BZ1 - NWZ, UTOP - UP, IN, UP);
  run(true, UZ0 - 0.2, UZ0, UX0, PX, IN, [D(-1.2, 2.3)]);                 // open-plan office | corridor
  run(false, PX, PX + 0.2, BZ0 + T, UZ1 - 0.1, IN, [D(5.5, 7.9)], PX - 0.01);        // corridor and open-plan office | hall, south office
  m.vbox(SX - 0.01, (NWZ + UZ1) / 2, 0.02, UZ1 - NWZ, UTOP - UP, IN, UP);
  run(true, 1.9, 2.1, PX + 0.2, CX, IN, [[...BAY, UP + 0.5, UP + 2.2], D(10.3, 12.5), GAME ? D(13.84, 15.5) : D(13.8, 15.2)]); // also the meeting room's door, at the end of the wing corridor
  { // frame and mullions of the bay window
    const [b0, b1] = BAY, c = (b0 + b1) / 2;
    for (const y of [UP + 0.46, UP + 2.14]) m.vbox(c, 2, b1 - b0 + 0.16, 0.27, 0.1, FRAME, y);
    for (const x of [b0 - 0.03, b0 + (b1 - b0) / 3, b1 - (b1 - b0) / 3, b1 + 0.03]) m.vbox(x, 2, 0.08, 0.26, 1.7, FRAME, UP + 0.48);
  }
  run(false, 13.55, 13.75, BZ0 + T, 1.9, IN, []);                         // south office | meeting room, right after the tall window of the entrance
  run(false, WING - 0.1, WING + 0.1, 4.1, NWZ, IN, []);                   // toilets | wing corridor
  run(false, 10, 10.2, 4.1, NWZ, IN, []);                                 // toilets, west
  run(true, 4.1, 4.3, 10.2, WING - 0.1, IN, [D(11, 12.2)]);               // toilets, south
  run(true, 5.9, 6.1, 10.2, WING - 0.1, IN, [D(10.4, 11.35), D(11.9, 12.85)]); // the two cubicles
  run(false, 11.55, 11.7, 6.1, NWZ, IN, []);
  run(false, CX - 0.1, CX + 0.1, 2.1, NR - 0.1, IN, [D(3.5, 4.7), GAME ? D(6.1, 7.9) : D(6.4, 7.6)]); // wing corridor | archives (small), break room
  for (const z of [3, 5.3, 9.2]) run(true, z - 0.1, z + 0.1, CX + 0.1, X1, IN, []);
  run(true, NR - 0.1, NR + 0.1, WING, CX + 0.1, IN, [GAME ? D(13.5, 15.3) : D(13.4, 14.6)]); // the office runs on south along the east wall, to z 9.3
  //           // north office
  run(true, 5.2, 5.4, WING + 0.1, CX - 0.1, IN, [GAME ? D(13.5, 15.3) : D(13.7, 15.1)]);         // door across the wing corridor
  // ceilings, carpets, tiles in the toilets
  m.vbox((UX0 + SX) / 2, (BZ0 + UZ0) / 2, SX - UX0, UZ0 - BZ0, 0.05, "#f1efe8", UTOP - 0.05);
  m.vbox((SX + BX1) / 2, (BZ0 + BZ1) / 2, BX1 - SX, BZ1 - BZ0, 0.05, "#f1efe8", UTOP - 0.05);
  { // west office: oak parquet, plain warm white paint, the west wall in sage green, a dark skirting
    const Z0 = BZ0 + T, Z1 = UZ0 - 0.2, TH = 0.016, OFF = 0.02; // in front of the linings, behind the door frames
    m.vbox((UX0 + PX + 0.1) / 2, (BZ0 + UZ0 - 0.1) / 2, PX + 0.1 - UX0, UZ0 - 0.1 - BZ0, 0.013, "#c79a66", UP, "parquet");
    for (const [y0, y1, th, wall, west, tex] of [[UP, UP + 0.12, 0.04, "#454a52", "#454a52", undefined], [UP + 0.12, UTOP, TH, "#f1ece0", "#9fb0a2", "plaster"]] as const) {
      const h = y1 - y0, off = th === TH ? OFF : th / 2;
      m.vbox(UX0 + off, (Z0 + Z1) / 2, th, Z1 - Z0, h, west, y0, tex);
      m.vbox(PX - off, (Z0 + Z1) / 2, th, Z1 - Z0, h, wall, y0, tex);
      const along = (z: number, a: number, b: number, b0 = y0, b1 = y1) => { if (b1 - b0 > 0.01) m.vbox((a + b) / 2, z, b - a, th, b1 - b0, wall, b0, tex); };
      along(Z1 - off, UX0, -1.2 - (th === TH ? 0 : 0.09)); along(Z1 - off, 2.3 + (th === TH ? 0 : 0.09), PX); along(Z1 - off, -1.2, 2.3, Math.max(y0, UP + 2.2)); // around the door
      const w0 = 2 - WIN_HW, w1 = 2 + WIN_HW; along(Z0 + off, UX0, w0); along(Z0 + off, w1, PX); along(Z0 + off, w0, w1, y0, Math.min(y1, WIN_UP)); along(Z0 + off, w0, w1, Math.max(y0, WIN_TOP)); // around the window
    }
  }
  // not over the stairwell (x PX..SX north of the corridor): it would hang there as a floor to walk through
  const OAK = "#d3d2ce"; // light grey parquet, from the hall to the far end of the wing
  m.vbox((PX + 0.1 + SX) / 2, (BZ0 + UZ1) / 2, SX - PX - 0.1, UZ1 - BZ0, 0.013, OAK, UP, "parquet");
  m.vbox((SX + BX1) / 2, (BZ0 + BZ1) / 2, BX1 - SX, BZ1 - BZ0, 0.013, OAK, UP, "parquet");
  m.vbox(11.65, 6.05, 2.9, 3.7, 0.022, "#f4f3ee", UP, "tiles"); // toilets
  // furniture
  const desk = (x: number, z: number, face: 1 | -1) => { // the chair is on the `face` side along z
    m.box(x, z, 1.8, 0.8, 0.75, C.wood, "block", UP);
    m.vbox(x, z - face * 0.25, 0.08, 0.08, 0.2, "#2a2d31", UP + 0.75); m.vbox(x, z - face * 0.27, 0.7, 0.04, 0.42, "#2a2d31", UP + 0.92); m.vbox(x, z - face * 0.24, 0.62, 0.02, 0.34, "#7fb6d6", UP + 0.96);
    soft(x, z + face * 0.9, 0.5, 0.5, 0.48, "#3a3d42", UP); m.vbox(x, z + face * 1.14, 0.5, 0.08, 0.55, "#3a3d42", UP + 0.48);
  };
  const deskZ = (x: number, z: number, face: 1 | -1) => { // long side along z, the chair on the `face` side along x
    m.box(x, z, 0.8, 1.8, 0.75, C.wood, "block", UP);
    m.vbox(x - face * 0.25, z, 0.08, 0.08, 0.2, "#2a2d31", UP + 0.75); m.vbox(x - face * 0.27, z, 0.04, 0.7, 0.42, "#2a2d31", UP + 0.92); m.vbox(x - face * 0.24, z, 0.02, 0.62, 0.34, "#7fb6d6", UP + 0.96);
    soft(x + face * 0.9, z, 0.5, 0.5, 0.48, "#3a3d42", UP); m.vbox(x + face * 1.14, z, 0.08, 0.5, 0.55, "#3a3d42", UP + 0.48);
  };
  const plant = (x: number, z: number) => { soft(x, z, 0.5, 0.5, 0.5, "#b0603a", UP); m.vbox(x, z, 0.7, 0.7, 0.9, "#4e7a40", UP + 0.5); };
  const lights = (list: number[][]) => { for (const [x, z] of list) m.vbox(x, z, 1.2, 0.3, 0.05, "#fffdf2", UTOP - 0.12); };
  // open-plan office: desks back to back, cabinets on the west wall
  for (const x of GAME ? [0.4, 2.2, 4] : [-0.6, 1.8, 4.2]) { desk(x, 0.2, -1); desk(x, 1.05, 1); }
  m.box(UX0 + 0.35, -0.5, 0.6, 3, CABINET_H, "#8d9499", "block", UP); plant(5.6, -2.1); plant(UX0 + 0.5, 4.2);
  lights([[0, -1], [4, -1], [0, 2.8], [4, 2.8]]);
  // south office
  deskZ(8.5, -0.3, -1); deskZ(9.3, -0.3, 1); deskZ(13.15, GAME ? 0.05 : -0.3, -1); m.box(13.25, 1.4, 0.6, 0.9, CABINET_H, "#8d9499", "block", UP);
  // hall: sofa, low table, water fountain, coffee machine, two technical cupboards (doors shut)
  m.box(PX + 0.85, 3.4, 0.8, 2, 0.45, "#b5533c", "block", UP); m.vbox(PX + 0.53, 3.4, 0.16, 2, 0.5, "#96422f", UP + 0.45);
  m.box(8.3, 3.4, 0.6, 1, 0.4, C.wood, "block", UP);
  soft(6.75, 8.16, 0.4, 0.4, 1.1, "#c9ccd0", UP); m.vbox(6.75, 8.16, 0.3, 0.3, 0.4, "#7fb6d6", UP + 1.1);
  m.box(9.68, 4.75, 0.6, 1.2, 0.9, "#8d9499", "block", UP); m.vbox(9.68, 4.55, 0.3, 0.3, 0.35, "#2a2d31", UP + 0.9);
  /** A shut plain white door on a wall face at `f`, the room being on its `side`: frame, leaf, handle. */
  const cupboardDoor = (alongX: boolean, f: number, side: 1 | -1, c: number, w: number) => {
    const put = (du: number, pw: number, h: number, y: number, depth: number, color: string) => {
      const o = f + side * depth / 2;
      if (alongX) m.vbox(c + du, o, pw, depth, h, color, UP + y); else m.vbox(o, c + du, depth, pw, h, color, UP + y);
    };
    put(0, w + 0.18, 2.2, 0, 0.03, FRAME);
    put(0, w, 2.1, 0.01, 0.05, "#f7f6f2");
    put(w / 2 - 0.12, 0.04, 0.16, 0.95, 0.09, "#2a2d31");
  };
  cupboardDoor(true, UZ1 - 0.1, -1, 8.2, 0.9);                        // in the wall on the left as one comes in
  mass(9.3, 5.5, 10, UZ1 - 0.1, UP, UTOP, IN); cupboardDoor(false, 9.3, -1, 6.95, 0.9); // facing the doorway, built out from the toilets' wall
  // toilets: a washbasin, and a pan in each cubicle
  soft(10.6, 4.75, 0.6, 0.45, 0.85, "#f4f2ea", UP); m.vbox(10.23, 4.75, 0.03, 0.5, 0.6, "#bcd6e6", UP + 1.2);
  for (const x of [10.88, 12.38]) { soft(x, 7.45, 0.45, 0.6, 0.42, "#f4f2ea", UP); m.vbox(x, 7.78, 0.45, 0.2, 0.4, "#f4f2ea", UP + 0.42); }
  lights([[8.2, 5.5], [9.8, 3], [11.65, 5], [8.5, 0], [11.5, 0]]);
  // wing: the meeting room (big table, chairs, screen), the archives, the break room
  m.box(18.2, -0.7, 4.6, 1.5, 0.75, C.wood, "block", UP);
  for (const x of [16.5, 17.65, 18.8, 19.95]) for (const dz of [-1.15, 1.15]) m.vbox(x, -0.7 + dz, 0.5, 0.5, 0.48, "#3a3d42", UP);
  // board with the company logo, on the north wall: the picture is the board (white, cut flush with the
  // text on both sides, white margin above and below); the box behind only gives it a thickness
  m.vbox(19.3, 2.88, 1.9 / K, 0.04, 1.007, "#ffffff", UP + 1.1);
  m.deco({ t: "sign", img: "dotnet", x: 19.3, y: UP + 1.6035, z: 2.85, w: 1.9, h: 1.007, glow: 0.6 });
  const [bx, bs] = GAME ? [13.75, -1] : [X1, 1]; // whiteboard on the east wall, blown open in the game version (M4): then on the west one
  m.vbox(bx - bs * 0.03, -0.4, 0.03, 2, 1.1, "#f4f2ea", UP + 1.1); m.vbox(bx - bs * 0.05, -0.4, 0.02, 1.8, 0.06, "#8d9499", UP + 1.04);
  const shelf = GAME ? 21.2 : 20.9;
  for (const z of [3.35, 4.95]) {
    m.box(shelf, z, 3, 0.5, 1.9, "#8d9499", "block", UP);
    for (const y of [0.5, 1.0, 1.5]) for (let i = 0; i < 7; i++) m.vbox(shelf - 1.2 + i * 0.4, z + (z < 4 ? 0.27 : -0.27), 0.32, 0.04, 0.36, i % 3 ? "#b08a5a" : "#3f6fb0", UP + y - 0.2);
  }
  m.prop("cartons", GAME ? 22.2 : 22.6, 4.15, { y: UP, r: 0.5, solid: !GAME });
  const [tx, tz] = GAME ? [20.6, 6.95] : [21.2, 7.2];
  m.box(tx, tz, 1.4, 0.8, 0.75, "#e9e6dc", "block", UP);
  for (const dx of [-1.05, 1.05]) m.vbox(tx + dx, tz, 0.45, 0.45, 0.48, "#c8452f", UP);
  m.box(22.3, 8.75, 0.7, 0.6, 1.8, "#f4f2ea", "block", UP); m.box(19.3, 8.8, 1.6, 0.5, 0.9, "#8d9499", "block", UP);
  m.vbox(19.1, 8.8, 0.3, 0.3, 0.35, "#2a2d31", UP + 0.9); // coffee machine
  // north open-plan office: six desks face to face, more desks along the east wall of its south part
  for (const x of GAME ? [18.2, 20, 21.8] : [17.6, 19.7, 21.8]) { desk(x, 14.85, -1); desk(x, 15.7, 1); }
  for (const x of GAME ? [19.15, 20.95] : [19.4, 21.6]) desk(x, GAME ? 9.7 : 9.85, 1); // along the south wall: the east wall has a window
  // small sofa against the west wall (the closed part), by the door
  m.box(WING + 0.45, 15, 0.9, 1.6, 0.45, "#b5533c", "block", UP); m.vbox(WING + 0.1, 15, 0.2, 1.6, 0.5, "#96422f", UP + 0.45);
  for (const dz of [-0.72, 0.72]) m.vbox(WING + 0.45, 15 + dz, 0.9, 0.16, 0.2, "#96422f", UP + 0.45);
  plant(13.45, 16.3); if (GAME) m.box(CX + 0.4, 11.2, 0.6, 1.2, CABINET_H, "#8d9499", "block", UP); else m.box(22.3, 13.2, 0.6, 0.9, 1.3, "#8d9499", "block", UP);
  lights([[14.4, 3.5], [14.4, 9.5], [18.2, -0.7], [19.5, 4.15], [19.5, 7.2], [15, 15.3], [18, 15.3], [21, 15.3], [19.5, 10.8]]);
}

// ------------------------------------------------------------------ game version: the west part
// Not in the visit. The ground floor of the closed west part (x BX0..UX0) becomes four rooms in a row,
// so that the building can be crossed instead of walked around:
//   garage (west, behind the roller shutter of the gable) | entrance hall (south, behind the west porch)
//   and store room (north, with a door on the alley) | offices (east, with the south door at x = -10).
// The south half of the offices is a hall open up to the roof; a second staircase climbs in the middle
// of it, to the rooms of the upper storey above, joined to the east part by a hole in the wall (M1). Next to it, a canteen with its own door on the south side.
if (GAME) {
  const IN = "#e4e1d6", FRAME = "#454a52", FL = "#9c988c", T = 0.3;
  const W0 = BX0 + T, S0 = BZ0 + T, N0 = BZ1 - T; // inner faces of the outer walls
  const GA = -27, EA = -12, MZ = 8; // garage | hall and store, hall | store, hall and store | offices
  type Hole = [number, number, number, number?]; // from, to along the wall, top, and bottom for a window
  const W = (c: number): Hole => [c - WIN_HW, c + WIN_HW, 2.85, WIN_LOW];
  /** A wall along x (`alongX`) or z, `f0..f1` thick, from a0 to a1, with doorways. What shows of it in a room is its `face`. */
  const wall = (alongX: boolean, f0: number, f1: number, a0: number, a1: number, color: string, holes: Hole[], base = 0, ceil = CEIL) => {
    const piece = (p0: number, p1: number, y0: number, y1: number) => {
      if (p1 - p0 < 0.01 || y1 - y0 < 0.01) return;
      if (alongX) mass(p0, f0, p1, f1, y0, y1, color); else mass(f0, p0, f1, p1, y0, y1, color);
    };
    let at = a0;
    for (const [h0, h1, top, low = base] of [...holes].sort((p, q) => p[0] - q[0])) {
      piece(at, h0, base, ceil); piece(h0, h1, base, low); piece(h0, h1, top, ceil);
      at = h1;
      if (color === C.brick || low > base) continue; // facade doorways have their frame outside
      const FW = 0.09, th = f1 - f0 + 0.06, mid = (f0 + f1) / 2;
      const bar = (c: number, len: number, h: number, y: number, t = th) => { if (alongX) m.vbox(c, mid, len, t, h, FRAME, y); else m.vbox(mid, c, t, len, h, FRAME, y); };
      bar(h0 - FW / 2 + 0.005, FW + 0.01, top - base, base); bar(h1 + FW / 2 - 0.005, FW + 0.01, top - base, base);
      bar((h0 + h1) / 2, h1 - h0 + 2 * FW + 0.02, FW + 0.01, top - 0.01, th + 0.01);
    }
    piece(at, a1, base, ceil);
  };
  const WEST: Hole[] = [[...G_WEST, 2.5]], SOUTH: Hole[] = [[...G_PORCH[0], 2.3], [...G_PORCH[1], 2.3], [...G_SOUTH, 2.3], ...G_WIN_S.map(W)];
  const NORTH: Hole[] = [...G_NORTH.map(([a, b]): Hole => [a, b, 2.2]), ...G_WIN_N.map(W)];
  const GA_HOLES: Hole[] = [[0, 3, 2.4], [11, 14, 2.4]], MZ_HOLES: Hole[] = [[-25.5, -23.3, 2.4], [-16.5, -14.3, 2.4]];
  const EA_HOLES: Hole[] = [[-1.8, 0.6, 2.4], [4.6, 7.2, 2.4], [12.5, 15, 2.4]]; // none across the end of the MZ partition
  wall(true, BZ0, S0, BX0, UX0, C.brick, SOUTH); wall(true, N0, BZ1, BX0, UX0, C.brick, NORTH); wall(false, BX0, W0, S0, N0, C.brick, WEST);
  // partitions, with wide doorways
  wall(false, GA - 0.1, GA + 0.1, S0, N0, IN, GA_HOLES); wall(true, MZ - 0.1, MZ + 0.1, GA + 0.1, EA - 0.1, IN, MZ_HOLES); wall(false, EA - 0.1, EA + 0.1, S0, N0, IN, EA_HOLES);

  // What shows of the walls, room by room: horizontal bands (bottom, top, colour, texture, thickness) from floor to ceiling.
  type Band = [number, number, string, SurfaceTex?, number?];
  /** One face of a room: along x or z at `f`, the room being on the `side` of it, from a0 to a1, cut around the doorways. */
  const face = (alongX: boolean, f: number, side: 1 | -1, a0: number, a1: number, bands: Band[], holes: Hole[] = []) => {
    for (const [y0, y1, color, tex, th = 0.02] of bands) {
      const put = (p0: number, p1: number, b: number, t: number) => {
        if (p1 - p0 < 0.01 || t - b < 0.01) return;
        const c = f + side * th / 2;
        if (alongX) m.vbox((p0 + p1) / 2, c, p1 - p0, th, t - b, color, b, tex); else m.vbox(c, (p0 + p1) / 2, th, p1 - p0, t - b, color, b, tex);
      };
      let at = a0;
      for (const [h0, h1, top, low = 0] of holes.filter((h) => h[1] > a0 && h[0] < a1).sort((p, q) => p[0] - q[0])) {
        put(at, h0, y0, y1); put(h0, h1, y0, Math.min(y1, low)); put(h0, h1, Math.max(y0, top), y1);
        at = h1;
      }
      put(at, a1, y0, y1);
    }
  };
  const room = (x0: number, z0: number, x1: number, z1: number, bands: Band[], w: Hole[], e: Hole[], s: Hole[], n: Hole[]) => {
    face(false, x0, 1, z0, z1, bands, w); face(false, x1, -1, z0, z1, bands, e); face(true, z0, 1, x0, x1, bands, s); face(true, z1, -1, x0, x1, bands, n);
  };
  // garage and store room: painted blocks, a darker washable base; hall: dark panelling under a rail; offices: plain paint on a skirting
  const blocks = (base: string, line: string): Band[] => [[0, 1.2, base, "block"], [1.2, 1.28, line, undefined, 0.025], [1.28, CEIL, "#f0eee6", "block"]];
  const HALL_W: Band[] = [[0, 0.12, "#2f3a42", undefined, 0.035], [0.12, 1.05, "#4f7480", "plaster"], [1.05, 1.13, "#e9e6dc", undefined, 0.04], [1.13, CEIL, "#f1ede2", "plaster"]];
  const OFFICE_W: Band[] = [[0, 0.12, "#454a52", undefined, 0.035], [0.12, CEIL, "#ece9df", "plaster"]];
  room(W0, S0, GA - 0.1, N0, blocks("#8798a3", "#d8a93a"), WEST, GA_HOLES, SOUTH, NORTH);
  room(GA + 0.1, S0, EA - 0.1, MZ - 0.1, HALL_W, GA_HOLES, EA_HOLES, SOUTH, MZ_HOLES);
  room(GA + 0.1, MZ + 0.1, EA - 0.1, N0, blocks("#9a9b8d", "#b3563c"), GA_HOLES, EA_HOLES, MZ_HOLES, NORTH);
  const LX = UX0 - T, PLAIN = "#ece9df", LOW_W: Band[] = [OFFICE_W[0], [0.12, CEIL, PLAIN, "plaster"]];
  const CANTEEN: Hole = [-1.9, 0.3, 2.4];
  // openings of the upper storey on the tall hall: the top of the stairs, and two wide bays over a parapet (the north one tall enough to enter from the trampoline T5)
  const ST: [number, number] = [-11.2 / K, -9.26 / K]; // x of the second flight
  const BAY_W: Hole = [-1.4, 3, UP + 2.3, UP + 0.9], HALL_N: Hole[] = [[...ST, UP + 2.4, UP], [-7.4, -3.8, UP + 2.9, UP + 0.9]];
  wall(false, LX, UX0, S0, G_HZ1, IN, [CANTEEN]); mass(LX, S0, UX0, G_HZ1, CEIL, ROOF, IN);
  const high = (a: number, holes: Hole[]): [Band[], Hole[]] => [[[a, ROOF, PLAIN, "plaster"]], holes];
  face(false, G_HX0, 1, S0, G_HZ1, LOW_W, EA_HOLES); face(false, G_HX0, 1, S0, G_HZ1, ...high(CEIL, [BAY_W]));
  face(false, LX, -1, S0, G_HZ1, LOW_W, [CANTEEN]); face(false, LX, -1, S0, G_HZ1, ...high(CEIL, []));
  face(true, S0, 1, G_HX0, LX, OFFICE_W, SOUTH); face(true, S0, 1, G_HX0, LX, ...high(CEIL, G_WIN_HIGH.map((c): Hole => [c - WIN_HW, c + WIN_HW, WIN_TOP, WIN_UP])));
  face(true, G_HZ1, -1, G_HX0, LX, ...high(CEIL - 0.06, HALL_N));
  // the offices proper, under the normal ceiling
  face(false, G_HX0, 1, G_HZ1, N0, OFFICE_W, EA_HOLES); face(false, UX0, -1, G_HZ1, N0, OFFICE_W);
  face(true, N0, -1, G_HX0, UX0, OFFICE_W, NORTH); face(true, G_HZ1, 1, LX, UX0, OFFICE_W);

  { // the canteen, between the tall hall and the small room: its own door outside, a doorway to the tall hall
    const X1 = G_CX1, holes: Hole[] = [[...G_CANTEEN, 2.3], W(G_WIN_CANTEEN)];
    const bands: Band[] = [[0, 0.12, "#454a52", undefined, 0.035], [0.12, 1.2, "#c9a24a", "plaster"], [1.2, GCEIL, "#f1ede2", "plaster"]];
    for (const [a, b, top, low = 0] of holes) { mass(a, BZ0, b, S0, top, GCEIL); if (low) mass(a, BZ0, b, S0, 0, low); }
    mass(UX0, BZ0, holes[1][0], S0, 0, GCEIL); mass(holes[1][1], BZ0, G_CANTEEN[0], S0, 0, GCEIL); mass(G_CANTEEN[1], BZ0, X1, S0, 0, GCEIL);
    room(UX0, S0, X1, UZ0, bands, [CANTEEN], [], holes, []);
    m.vbox((UX0 + X1) / 2, (S0 + UZ0) / 2, X1 - UX0, UZ0 - S0, 0.05, "#f1efe8", GCEIL - 0.05);
    m.vbox((UX0 + X1) / 2, (S0 + UZ0) / 2, X1 - UX0, UZ0 - S0, 0.013, "#ddd6c6", 0, "tiles");
    m.vbox((LX + UX0) / 2, (CANTEEN[0] + CANTEEN[1]) / 2, T, CANTEEN[1] - CANTEEN[0], 0.013, FRAME);
    for (const x of [-0.8, 2.2]) m.vbox(x, 1.2, 0.3, 1.2, 0.05, "#fffdf2", GCEIL - 0.12);
    m.box(0.75, UZ0 - 0.35, 6.5, 0.7, 0.95, "#4f7480", "block"); m.vbox(0.75, UZ0 - 0.36, 6.5, 0.74, 0.05, "#e9e6dc", 0.95); // counter
    m.vbox(-0.6, UZ0 - 0.3, 0.5, 0.4, 0.35, "#2a2d31", 1); m.vbox(2, UZ0 - 0.3, 0.5, 0.4, 0.45, "#b9bdc0", 1);
    m.box(3.5, 2.4, 0.8, 1, 1.9, "#c8452f", "block"); m.vbox(3.09, 2.4, 0.02, 0.8, 1.2, "#f4f2ea", 0.5); // drinks machine
    for (const [x, z] of [[-1.1, 2.3], [1.4, 1.7]]) { // tables and stools
      m.box(x, z, 1.1, 1.1, 0.75, C.wood, "block");
      for (const d of [-0.85, 0.85]) soft(x + d, z, 0.4, 0.4, 0.48, "#3a3d42");
    }
  }
  // ceilings, floors
  const ceil = (x0: number, z0: number, x1: number, z1: number) => m.vbox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.06, "#f1efe8", CEIL - 0.06);
  ceil(W0, S0, G_HX0, N0); ceil(G_HX0, G_HZ1, UX0, N0);
  m.vbox((G_HX0 + LX) / 2, (S0 + G_HZ1) / 2, LX - G_HX0, G_HZ1 - S0, 0.06, "#f1efe8", ROOF - 0.06);
  const floor = (x0: number, z0: number, x1: number, z1: number, color: string, tex?: SurfaceTex) => m.vbox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.013, color, 0, tex);
  floor(W0, S0, GA - 0.1, N0, "#a3a4a3", "concrete"); floor(GA + 0.1, S0, EA - 0.1, MZ - 0.1, "#ddd6c6", "tiles"); floor(GA + 0.1, MZ + 0.1, EA - 0.1, N0, "#aeaba2", "concrete");
  floor(EA + 0.1, S0, UX0, N0, "#667c95", "carpet");
  // thresholds: the thickness of the partitions, between two floors
  for (const [a, b] of GA_HOLES) floor(GA - 0.1, a, GA + 0.1, b, FRAME);
  for (const [a, b] of EA_HOLES) floor(EA - 0.1, a, EA + 0.1, b, FRAME);
  for (const [a, b] of MZ_HOLES) floor(a, MZ - 0.1, b, MZ + 0.1, FRAME);
  // garage: the bay of the van, painted on the slab, and a drop of oil
  for (const z of [7.6, 10.6]) m.deco({ t: "paint", x: -31.6, z, w: 5.4, d: 0.1, y: 0.01, color: "#d8a93a" });
  m.deco({ t: "oil", x: -33.6, z: 6.4, y: 0.014, s: 0.28 });
  for (const [x, z] of [[-32, 2], [-32, 9], [-32, 15], [-23, 2.5], [-16, 2.5], [-23, 13], [-16, 13], [-7, 10], [-7, 14.5]]) m.vbox(x, z, 1.2, 0.3, 0.05, "#fffdf2", CEIL - 0.12);
  for (const [x, z] of [[-9.5, -0.4], [-5, -0.4], [-9.5, 5.6], [-5, 5.6]]) { // pendants of the tall hall
    m.vbox(x, z, 0.04, 0.04, ROOF - 6.2, "#2a2d31", 6.2); m.vbox(x, z, 0.8, 0.8, 0.25, "#454a52", 5.95); m.vbox(x, z, 0.66, 0.66, 0.04, "#fffdf2", 5.91);
  }

  // --- the second staircase, in the middle of the tall hall: a flight going west, a landing one can walk under, and
  // a flight north to the upper storey. Wooden treads on dark slabs, solid pale guards. In metres, as the first
  // one: `lift` would stretch some steps beyond what a player can climb.
  fixed(() => {
    const TOP = lift(UP), MID = TOP / 2, N = 7, RUN = 0.6, TH = 0.4, GUARD = 0.9, G = 0.06;
    const xw = ST[0] * K, xe = ST[1] * K, zt = G_HZ1 * K, zb = zt - (N - 1) * RUN, za = zb - (xe - xw); // second flight; its top, its foot; landing
    const slab = (ax: number, az: number, bx: number, bz: number, y: number) => {
      const low = Math.max(0, y - TH);
      m.rect(ax, az, bx, bz, y - low, "#4d545c", "stairs", low);
      m.vbox((ax + bx) / 2, (az + bz) / 2, bx - ax + 0.04, bz - az + 0.04, 0.05, C.wood, y - 0.04);
    };
    const guard = (ax: number, az: number, bx: number, bz: number, y: number) => {
      const low = Math.max(0, y - TH - 0.02), w = bx - ax, d = bz - az;
      m.rect(ax, az, bx, bz, y + GUARD - low, "#000000", "prop", low);
      m.vbox((ax + bx) / 2, (az + bz) / 2, w, d, y + GUARD - low, "#e9e6dc", low);
      m.vbox((ax + bx) / 2, (az + bz) / 2, w + (w < d ? 0.06 : 0), d + (w < d ? 0 : 0.06), 0.06, C.wood, y + GUARD);
    };
    for (let k = 1; k < N; k++) {
      const y = MID * k / N, b = xe + (N - k) * RUN, a = b - RUN; // first flight, westwards
      slab(a, za, b, zb, y); guard(a, za - G, b, za, y); guard(a + (k === N - 1 ? G : 0), zb, b, zb + G, y);
      const u = MID + y, c = zb + (k - 1) * RUN; // second flight, northwards
      slab(xw, c, xe, c + RUN, u); guard(xw - G, c, xw, c + RUN, u); guard(xe, c, xe + G, c + RUN, u);
    }
    slab(xw, za, xe, zb, MID); guard(xw - G, za - G, xw, zb, MID); guard(xw, za - G, xe, za, MID);
    for (const x of [xw + 0.1, xe - 0.1]) m.rect(x - 0.08, za, x + 0.08, za + 0.16, MID - TH, "#454a52", "pillar");
  });

  // --- upper storey, joined to the east part by the hole M1: three large rooms.
  //   training room (north-east, at the top of the stairs) | archives (north-west) | open-plan office (south-west)
  {
    const PZ = 7.5, X1 = G_HX0 - 0.1; // open-plan office | archives; west rooms | training room and tall hall
    const up = (c: number): Hole => [c - WIN_HW, c + WIN_HW, WIN_TOP, WIN_UP], d = (a: number, b: number): Hole => [a, b, UP + 2.2, UP];
    const US: Hole[] = [...G_UP_S.map(up), ...G_UP_PORCH.map(([a, b]): Hole => [a, b, 7.25, 5.05])], UN = G_UP_N.map(up), UW = G_UP_W.map(([a, b]): Hole => [a, b, WIN_TOP, WIN_UP]);
    const PZ_HOLES = [d(-34.2, -31.8), d(-17.6, -15.2)], X1_HOLES = [BAY_W, d(10.4, 12.8)];
    wall(true, BZ0, S0, BX0, G_HX0, C.brick, US, UP, UTOP); wall(true, N0, BZ1, BX0, UX0, C.brick, UN, UP, UTOP); wall(false, BX0, W0, S0, N0, C.brick, UW, UP, UTOP);
    wall(false, X1 - 0.1, G_HX0, S0, N0, IN, X1_HOLES, UP, UTOP); wall(true, PZ - 0.1, PZ + 0.1, W0, X1 - 0.1, IN, PZ_HOLES, UP, UTOP);
    wall(true, G_HZ1, G_HZ1 + 0.2, G_HX0, LX, IN, HALL_N, UP, UTOP); mass(LX, G_HZ1, UX0, N0, UP, UTOP, IN);
    const paint = (color: string, base: string): Band[] => [[UP, UP + 0.12, base, undefined, 0.035], [UP + 0.12, UTOP, color, "plaster"]];
    const A = paint("#ece9df", "#454a52"), B = paint("#e6ebe8", "#3f5a63"), R = paint("#dfdcd2", "#5d646b");
    room(G_HX0, G_HZ1 + 0.2, LX, N0, A, X1_HOLES, [], HALL_N, UN);
    room(W0, S0, X1 - 0.1, PZ - 0.1, B, UW, X1_HOLES, US, PZ_HOLES);
    room(W0, PZ + 0.1, X1 - 0.1, N0, R, UW, X1_HOLES, PZ_HOLES, UN);
    const slab = (x0: number, z0: number, x1: number, z1: number, color: string, tex?: SurfaceTex) => {
      m.vbox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.013, color, UP, tex); m.vbox((x0 + x1) / 2, (z0 + z1) / 2, x1 - x0, z1 - z0, 0.05, "#f1efe8", UTOP - 0.05);
    };
    slab(G_HX0, G_HZ1, LX, N0, "#667c95", "carpet"); slab(W0, S0, X1 - 0.1, PZ - 0.1, "#6f8a80", "carpet"); slab(W0, PZ + 0.1, X1 - 0.1, N0, "#c9c4b6", "tiles");
    for (const h of PZ_HOLES) m.vbox((h[0] + h[1]) / 2, PZ, h[1] - h[0], 0.2, 0.013, FRAME, UP);
    m.vbox(X1, 11.6, 0.2, 2.4, 0.013, FRAME, UP);
    // parapets of the two bays on the tall hall: a wooden rail
    m.vbox(X1, (BAY_W[0] + BAY_W[1]) / 2, 0.3, BAY_W[1] - BAY_W[0], 0.06, C.wood, UP + 0.9); m.vbox(-5.6, G_HZ1 + 0.1, 3.6, 0.3, 0.06, C.wood, UP + 0.9);
    for (const [x, z] of [[-9.5, 12], [-5.5, 12], [-9.5, 15.5], [-5.5, 15.5], [-33, 2.5], [-26.5, 2.5], [-20, 2.5], [-14.5, 2.5], [-33, 12.5], [-26.5, 12.5], [-20, 12.5], [-14.5, 12.5]]) m.vbox(x, z, 1.2, 0.3, 0.05, "#fffdf2", UTOP - 0.12);

    const desk = (x: number, z: number, f: 1 | -1) => { // the chair is on the `f` side along z
      m.box(x, z, 1.8, 0.8, 0.75, C.wood, "block", UP);
      m.vbox(x, z - f * 0.25, 0.08, 0.08, 0.2, "#2a2d31", UP + 0.75); m.vbox(x, z - f * 0.27, 0.7, 0.04, 0.42, "#2a2d31", UP + 0.92); m.vbox(x, z - f * 0.24, 0.62, 0.02, 0.34, "#7fb6d6", UP + 0.96);
      soft(x, z + f * 0.9, 0.5, 0.5, 0.48, "#3a3d42", UP); m.vbox(x, z + f * 1.14, 0.5, 0.08, 0.55, "#3a3d42", UP + 0.48);
    };
    const plant = (x: number, z: number) => { soft(x, z, 0.5, 0.5, 0.5, "#b0603a", UP); m.vbox(x, z, 0.7, 0.7, 0.9, "#4e7a40", UP + 0.5); };
    // training room: tables facing the board on the east wall
    m.vbox(LX - 0.04, 12.6, 0.05, 4.4, 1.5, "#f7f6f2", UP + 0.9); m.vbox(LX - 0.06, 12.6, 0.1, 4.4, 0.06, "#8d9499", UP + 0.86);
    for (const x of [-8.6, -6]) for (const z of [10.7, 14.5]) {
      m.box(x, z, 0.8, 2.4, 0.75, C.wood, "block", UP);
      for (const e of [-0.6, 0.6]) { soft(x - 0.85, z + e, 0.5, 0.5, 0.48, "#3a3d42", UP); m.vbox(x - 1.09, z + e, 0.08, 0.5, 0.55, "#3a3d42", UP + 0.48); }
    }
    plant(-3.3, 17.1); plant(-11.3, 17.1);
    // open-plan office: islands of four desks split by screens, two pillars, low cabinets, a sofa by the bay
    for (const x of [-32.5, -24.5]) {
      for (const e of [-0.9, 0.9]) { desk(x + e, 1.6, -1); desk(x + e, 2.5, 1); }
      m.box(x, 2.05, 3.6, 0.08, 1.15, "#4f7480", "block", UP);
    }
    for (const x of [-28.5, -20]) mass(x - 0.3, 2, x + 0.3, 2.6, UP, UTOP, IN);
    m.box(-22.5, 7.1, 4, 0.6, 1.15, "#8d9499", "block", UP); m.box(-18, -1.5, 0.6, 2.4, 1.15, "#8d9499", "block", UP);
    m.box(-15.8, 4.6, 2, 0.8, 0.45, "#b5533c", "block", UP); m.vbox(-15.8, 4.93, 2, 0.16, 0.5, "#96422f", UP + 0.45); m.box(-15.8, 3.2, 1, 0.6, 0.4, C.wood, "block", UP);
    plant(-36.2, -2.2); plant(-12.8, 6.8); plant(-27.8, 6.9);
    // archives: rows of shelves to fight between, boxes by the doors
    for (const x of [-33, -29.5, -26, -22.5, -19]) {
      const z = x === -29.5 ? 13.8 : x === -22.5 ? 12.9 : 12.2; // -22.5: room to land behind the hole F3
      m.rect(x - 0.35, z - 2.2, x + 0.35, z + 2.2, 2.1, "#000000", "prop", UP);
      for (const e of [-2.16, 0, 2.16]) m.vbox(x, z + e, 0.7, 0.06, 2.1, "#8d9499", UP);
      for (const y of [0.05, 0.72, 1.39, 2.06]) m.vbox(x, z, 0.7, 4.4, 0.04, "#8d9499", UP + y);
      for (const y of [0.09, 0.76, 1.43]) for (let i = 0; i < 6; i++) m.vbox(x, z - 1.8 + i * 0.72, 0.6, 0.62, 0.34 + ((i * 7 + Math.round(y * 10)) % 3) * 0.08, ["#b08a5a", "#4f7480", "#a07a4c", "#9a4d3c"][(i + Math.round(y * 3) - Math.round(x)) & 3], UP + y);
    }
    for (const [x, z, y] of [[-14, 15.8, 0], [-14, 14.7, 0], [-14, 15.3, 1], [-36.2, 17.2, 0]]) { m.box(x, z, 1, 1, 1, "#a07a4c", "block", UP + y); m.vbox(x, z, 1.04, 0.1, 1, "#8a6a4a", UP + y); }
  }

  // --- cover. Garage: a van facing the way out, a workbench, tyres and barrels, pallets
  const crate = (x: number, z: number, s = 1.1, y = 0, color = "#a07a4c") => { m.box(x, z, s, s, s, color, "block", y); m.vbox(x, z, s + 0.04, 0.1, s, "#8a6a4a", y); m.vbox(x, z, 0.1, s + 0.04, s, "#8a6a4a", y); };
  van(m, -31.6, 9.1, Math.PI, C.carWhite);
  m.box(-32.5, -2.25, 6, 0.8, 0.9, C.wood, "block"); m.vbox(-32.5, -2.25, 6.1, 0.9, 0.06, "#6c7075", 0.9);
  m.vbox(-34, -2.3, 0.5, 0.35, 0.3, "#c8452f", 0.96); m.vbox(-31.5, -2.3, 0.9, 0.4, 0.22, "#2f5f9e", 0.96); // tool boxes
  m.vbox(GA - 0.15, 7, 0.03, 4, 1.1, "#8d9499", 1.5); // tool board
  m.prop("barrel", -36.35, 17.35); m.prop("barrel", -35.75, 17.35); m.prop("barrel", -36.35, 16.75);
  m.prop("pallet", -27.6, 17.2, { solid: false }); m.prop("cartonStack", -27.6, 17.2, { y: 0.12 });
  m.prop("pallet", -28.6, 4.6, { r: 1.5, solid: false }); m.prop("cartons", -28.6, 4.6, { y: 0.12, r: 0.3, solid: false });
  for (const z of [1.2, 2]) for (let y = 0; y < 0.8; y += 0.26) m.vbox(-36.3, z, 0.7, 0.7, 0.24, "#2a2d31", y); // tyres
  m.rect(-36.7, 0.8, -35.9, 2.4, 0.78, "#000000", "prop");
  // entrance hall: reception desk facing the doors, two square pillars at its ends, benches, planters
  m.box(-20.4, 3.6, 4.4, 0.8, 1.05, "#3d6a8a", "block"); m.vbox(-20.4, 3.6, 4.4, 1, 0.06, "#e9e6dc", 1.05);
  for (const x of [-22.9, -17.9]) mass(x - 0.3, 3.3, x + 0.3, 3.9, 0, CEIL, IN); // at the ends of the desk: in line with no doorway
  m.box(-26.2, -0.9, 0.6, 2, 0.45, C.wood, "block"); m.box(-12.8, 2.6, 0.6, 2, 0.45, C.wood, "block");
  for (const [x, z] of [[-26.3, 7.3], [-12.7, -2.2], [-22.5, -2.2]]) { soft(x, z, 0.6, 0.6, 0.55, "#b0603a"); m.vbox(x, z, 0.8, 0.8, 0.9, "#4e7a40", 0.55); }
  // store room: crates in two staggered rows, a rack of cartons
  crate(-23.6, 11.4); crate(-23.6, 12.5); crate(-23.6, 11.95, 1, 1.1); crate(-17.8, 13.6); crate(-16.7, 13.6); crate(-17.2, 13.6, 1, 1.1);
  crate(-12.75, 17.05, 1.3); crate(-12.85, 8.85, 1.3);
  const RX = GA + 0.5; // the rack, against the garage wall
  m.rect(RX - 0.4, 14.3, RX + 0.4, 17.5, 2.4, "#000000", "prop");
  for (const z of [14.35, 15.9, 17.45]) m.vbox(RX, z, 0.8, 0.08, 2.4, "#2f5f9e");
  for (const y of [0.12, 0.9, 1.65, 2.34]) m.vbox(RX, 15.9, 0.8, 3.2, 0.06, "#c8752f", y);
  for (const y of [0.18, 0.96, 1.71]) for (let z = 14.8; z < 17.3; z += 0.72) m.vbox(RX, z, 0.62, 0.58, y > 1 ? 0.36 : 0.5, Math.round(z * 4) % 2 ? "#b08a5a" : "#a07a4c", y);
  // offices: desks back to back, cabinets, a photocopier
  for (const [x, z] of [[-8.6, 11.2], [-8.6, 12.05], [-8.6, 15], [-8.6, 15.85]]) {
    m.box(x, z, 1.8, 0.8, 0.75, C.wood, "block");
    const f = z === 11.2 || z === 15 ? -1 : 1;
    m.vbox(x, z - f * 0.27, 0.7, 0.04, 0.42, "#2a2d31", 0.92); m.vbox(x, z - f * 0.24, 0.62, 0.02, 0.34, "#7fb6d6", 0.96); m.vbox(x, z - f * 0.25, 0.08, 0.08, 0.2, "#2a2d31", 0.75);
  }
  m.box(-2.8, 11.5, 0.6, 3, 1.15, "#8d9499", "block"); m.box(-11.4, 17.3, 0.9, 0.8, 1.1, "#c9ccd0", "block"); m.vbox(-11.4, 17.3, 0.8, 0.7, 0.1, "#2a2d31", 1.1);
}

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
lamp(GAME ? -5 : -7, -8.2, 0); lamp(4.4, -9.4, 0);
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
// the row: 24 spaces 2.6 wide (2.8 m once enlarged), square to the row (not to the building)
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
const E_PITCH = 2.6, B_Z0 = 16.9, A_Z0 = 24;
for (let k = 0; k <= 12; k++) m.deco({ t: "paint", x: 28, z: B_Z0 - k * E_PITCH, w: 6, d: 0.12, color: C.white });
for (let k = 0; k <= 16; k++) m.deco({ t: "paint", x: 42, z: A_Z0 - k * E_PITCH, w: 6, d: 0.12, color: C.white });
/** Space n of the row by the building, counted from the south end (1..12). */
const bz = (n: number) => B_Z0 - (12 - n + 0.5) * E_PITCH;
const az = (k: number) => A_Z0 - (k + 0.5) * E_PITCH;
// planted islands at both ends of the row
const island = (z0: number, z1: number) => {
  m.rect(25, z0, 31, z1, 0.15, "#73a154", "block");
  m.vbox(28, (z0 + z1) / 2, 6.16, Math.abs(z1 - z0) + 0.16, 0.13, C.curb);
};
// the north one is a thin strip level with the north facade: the alley keeps its width past it
island(B_Z0 + 0.2, B_Z0 + 1.1); island(-17.3, -14.5);
tree(26.6, B_Z0 + 0.65, 0.8);
tree(29.5, -16);
car(m, 28, bz(12), Math.PI, C.carWhite);
car(m, 28.1, bz(9), Math.PI, C.carBlack);
gallardo(m, 28, bz(6), 0);
diavel(m, 28.2, bz(5), 0);
cutBike(m, 34, -4, 0.5); // lying in the east alley, sawn in two
// outside the plot, on the street pavement: a "for sale" board on a wooden post, a chainsaw left stuck
// in the cut it has started through the post (visual only; metres)
fixed(() => {
  const X = -HX * K - 1.1, Z = -21.6, WOOD = "#8a6a4a", CUT = 0.85;
  m.vbox(X, Z, 0.16, 0.16, 2.7, WOOD);
  m.vbox(X + 0.1, Z, 0.04, 1.2, 0.8, "#f4f2ea", 1.75);
  m.deco({ t: "sign", img: "avendre", x: X + 0.125, y: 2.15, z: Z, w: 1.14, h: 0.76, r: -Math.PI / 2 });
  m.vbox(X, Z + 0.035, 0.17, 0.1, 0.035, "#3b2a18", CUT); // the kerf, a bit more than half way through
  m.vbox(X, Z + 0.3, 0.09, 0.62, 0.02, "#9a9ea2", CUT + 0.008); // guide bar
  m.vbox(X, Z + 0.3, 0.1, 0.64, 0.012, "#2a2d31", CUT + 0.012); // chain
  m.vbox(X, Z + 0.78, 0.24, 0.36, 0.24, "#e8642a", CUT - 0.1); // engine
  m.vbox(X, Z + 0.74, 0.3, 0.05, 0.3, "#2a2d31", CUT - 0.08); // front handle
  m.vbox(X, Z + 1.02, 0.07, 0.2, 0.07, "#2a2d31", CUT + 0.05); // rear handle
  m.vbox(X, Z + 1.11, 0.07, 0.05, 0.2, "#2a2d31", CUT - 0.1);
  for (const [dx, dz, w] of [[0.12, 0.1, 0.3], [-0.15, 0.2, 0.22], [0.05, -0.12, 0.18]]) m.deco({ t: "paint", x: X + dx, z: Z + dz, w, d: w * 0.8, y: 0.002, r: dx * 9, color: "#d9c08c" }); // sawdust
});
car(m, 27.9, bz(2), 0, C.carGreen);
car(m, 42.2, az(4), 0, C.carBlue);
car(m, 42.1, A_Z0 - 9 * E_PITCH, 0, C.carBlack); // badly parked: astride the line between spaces 7 and 8 from the south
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
m.rect(39, -24, 45.6, -17.8, 0.15, "#73a154", "block");
m.vbox(42.3, -20.9, 6.76, 6.36, 0.13, C.curb);
shrub(39.9, -22.4, 0.9);
m.vbox(25.08, 2, 0.16, 31.2, 0.13, C.curb);
lamp(45.1, 3, Math.PI / 2);
m.prop("cone", 33, -11.5);
m.deco({ t: "oil", x: 41.5, z: az(6), s: 0.6 });
m.deco({ t: "grate", x: 35, z: 8 });
m.deco({ t: "manhole", x: 35, z: -6 });

// ------------------------------------------------------------------ north: service alley
m.prop("dumpster", 9, 23.6);
m.prop("dumpster", 12, 23.6);
m.prop("pallet", -4, 19, { r: 0.2, solid: false });
m.prop("cartonStack", -4, 19, { y: 0.12 });
m.prop("cartons", -2.8, 18.7, { r: 0.5 });
m.prop("gasTank", 15.5, 18.7);
m.prop("pallet", -26, 23.6, { solid: false });
m.prop("palletBroken", -24.3, 23.7, { r: 0.7, solid: false });
m.prop("barrel", -14, 23.8); m.prop("barrel", -13.1, 23.9);
car(m, -30, 22.9, Math.PI, C.carGrey);
for (const x of GAME ? [-6, 10] : [-24, -6, 10]) m.deco({ t: "ac", x, y: 2.7, z: BZ1, nx: 0, nz: 1 });
lamp(-10, 24.4, 0);
m.deco({ t: "oil", x: -8, z: 21, s: 0.5 });
m.deco({ t: "grate", x: 2, z: 21 });
m.deco({ t: "manhole", x: 20, z: 18.4 });

// ------------------------------------------------------------------ west: driveway along the street
// "26 bis" totem, wheelie bins, concrete bollards at both ways out, a big tree
m.box(-44.6, -7.6, 0.3, 1.3, 3, C.totem, "block");
m.vbox(-44.6, -7.6, 0.34, 1.34, 0.7, C.white, 2.2);
bin(-44.4, 0, C.binGrey); bin(-44.4, 0.9, C.binBlue); bin(-44.4, 1.8, C.binBlack);
for (const z of [-16.8, -10]) bollard(-44.2, z);
tree(-39.9, -8.7, 1.2); // by the first spaces, as seen from the street
m.prop("cone", -41, 17.6);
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

// White woven wall covering: the upper floor from the hall eastwards (hall, offices, meeting room, wing), and the
// way to it, i.e. the entrance corridor, its stairs and the corridor upstairs. The west office has its own walls.
const OFFICE_WALL = "#e4e1d6", WOVEN_WHITE = "#f7f6f2", WOVEN_X0 = 6.2; // the corridor | hall partition
/** On the way from the entrance to the hall: the corridor from the street door, the stair hall, the corridor upstairs. */
const onWay = (x: number, z: number) => x > UX0 - 0.02 && x < SX + 0.02 && z > BZ0 && z < ZN + 0.02 && (x > SMALL_DOOR[1] || z > SR_Z1 + 0.02);
const woven = (x: number, z: number, y0: number) => (x >= WOVEN_X0 && y0 >= UP - 0.01) || onWay(x, z);
for (const b of m.boxes) if (b.color === OFFICE_WALL && woven((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2, b.min[1])) { b.color = WOVEN_WHITE; b.tex = "weave"; }
for (const d of m.decor) {
  if (d.t === "box" && d.color === OFFICE_WALL && !d.tex && !d.r && !d.rz && woven(d.x, d.z, d.y - d.h / 2)) { d.color = WOVEN_WHITE; d.tex = "weave"; }
}

// ------------------------------------------------------------------ plan units to metres, applied
for (const b of m.boxes) {
  if (FIXED.has(b)) continue;
  const up = inBuilding((b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2);
  for (const v of [b.min, b.max]) { v[0] *= K; v[2] *= K; if (up) v[1] = lift(v[1]); }
}
for (const d of m.decor) {
  if (FIXED.has(d)) continue;
  if (d.t === "cable") throw new Error("nantes: cable decor is not converted");
  const up = inBuilding(d.x, d.z);
  d.x *= K; d.z *= K;
  if (d.t === "box") {
    d.w *= K; d.d *= K;
    if (up && !d.rz) { const y0 = lift(d.y - d.h / 2), y1 = lift(d.y + d.h / 2); d.y = (y0 + y1) / 2; d.h = y1 - y0; }
    else if (up) d.y = lift(d.y);
  } else {
    if (d.t === "paint" || d.t === "hazard") { d.w *= K; d.d *= K; }
    if (up && d.y !== undefined) d.y = lift(d.y);
  }
}
// ------------------------------------------------------------------ game version: blasted walls and windows, trampolines
// Done last, in metres: each hole is cut out of everything standing in the wall (see `MapBuilder.carve`), then dressed
// with broken edges, soot and rubble. The numbers (M walls, F windows, T trampolines) are those of the plan.
const pads: PadDef[] = [];
if (GAME) {
  const UPM = lift(UP);
  let seed = 1;
  const rnd = (a: number, b: number) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * (seed / 2147483647); };
  /**
   * A hole through a wall: `alongX` the way the wall runs, `f0..f1` its thickness and `c` the middle of the hole along
   * it, in plan units; `y0` its foot, `w` x `h` its size, in metres. `core`: colour of the broken edge. `drop`: heights of
   * the ground on the two sides (f0, f1), where the rubble lies; null for none.
   */
  const blast = (alongX: boolean, f0: number, f1: number, c: number, y0: number, w: number, h: number, core: string, o: { glass?: boolean; out?: number; drop?: [number | null, number | null] } = {}) => {
    const a = f0 * K, b = f1 * K, mid = c * K, out = o.out ?? 0.06, hw = w / 2;
    /** Outline, from the foot up: [bottom, top, half width]. Full width up to the head of a player. */
    const steps: [number, number, number][] = [[0, h - 0.7, hw], [h - 0.7, h - 0.3, hw * 0.8], [h - 0.3, h, hw * 0.45]];
    for (const [s0, s1, s] of steps) {
      if (alongX) m.carve([mid - s, y0 + s0, a - out], [mid + s, y0 + s1, b + out]);
      else m.carve([a - out, y0 + s0, mid - s], [b + out, y0 + s1, mid + s]);
    }
    if (o.glass) { // what is left of the window frame outside goes too: it would hang over the narrower top of the hole
      const [s0, s1] = f1 === BX1 || f1 === BZ1 ? [b + 0.001, b + out] : [a - out, a - 0.001];
      if (alongX) m.carve([mid - hw, y0, s0], [mid + hw, y0 + h, s1]); else m.carve([s0, y0, mid - hw], [s1, y0 + h, mid + hw]);
    }
    const r0 = alongX ? 0 : Math.PI / 2, t = (a + b) / 2, th = b - a;
    /** A broken piece in the wall at (u along it, v up): turned in the plane of the wall. */
    const shard = (u: number, v: number, sw: number, sh: number, depth: number, color: string, rz: number) =>
      m.deco({ t: "box", x: alongX ? u : t, y: v, z: alongX ? t : u, w: sw, h: sh, d: depth, color, r: r0, rz });
    const edge: [number, number][] = []; // points along the outline
    for (const s of [-1, 1]) {
      for (let v = 0.15; v < h - 0.7; v += 0.3) edge.push([s * hw, v]);
      edge.push([s * hw * 0.9, h - 0.68], [s * hw * 0.8, h - 0.45], [s * hw * 0.62, h - 0.28], [s * hw * 0.45, h - 0.14], [s * hw * 0.22, h]);
    }
    for (const [u, v] of edge) {
      const ux = u === 0 ? 0 : Math.sign(u), up = v > h - 0.75 ? 1 : 0;
      shard(mid + u + ux * rnd(0.08, 0.14), y0 + v + up * 0.08, rnd(0.2, 0.32), rnd(0.2, 0.32), th + rnd(0.03, 0.05), "#5d5751", rnd(-0.7, 0.7)); // soot
      shard(mid + u + ux * rnd(0, 0.05), y0 + v + up * 0.03, rnd(0.16, 0.28), rnd(0.16, 0.28), th + rnd(0.07, 0.14), rnd(0, 1) < 0.7 ? core : "#b9b2a4", rnd(-0.8, 0.8));
      if (o.glass && rnd(0, 1) < 0.45) shard(mid + u - ux * 0.06, y0 + v, rnd(0.05, 0.09), rnd(0.2, 0.34), 0.03, "#bcd6e6", rnd(-0.9, 0.9));
    }
    // what is left underfoot, then rubble on both sides: too low to be in the way
    const flat = (u: number, d: number, y: number, pw: number, pd: number, color: string) =>
      m.deco({ t: "box", x: alongX ? u : d, y, z: alongX ? d : u, w: alongX ? pw : pd, h: 0.018, d: alongX ? pd : pw, color });
    flat(mid, t, y0 + 0.012, w - 0.02, th + 0.1, "#8b857b");
    const drop = o.drop ?? [y0, y0];
    for (const [side, y] of [[-1, drop[0]], [1, drop[1]]] as const) {
      if (y === null) continue;
      for (let i = 0; i < 11; i++) {
        const u = mid + rnd(-hw - 0.2, hw + 0.2), d = (side < 0 ? a : b) + side * rnd(0.1, 1.1), s = rnd(0.08, 0.24);
        m.deco({ t: "box", x: alongX ? u : d, y: y + s * 0.28, z: alongX ? d : u, w: s * 1.3, h: s * 0.6, d: s, color: o.glass && i % 4 === 0 ? "#bcd6e6" : i % 3 ? core : "#b9b2a4", r: rnd(0, 3), rz: rnd(-0.25, 0.25) });
      }
    }
  };
  const BRICK = "#8f4a35", PLASTER = "#c4bbaa";
  // walls
  blast(false, UX0 - 0.3, UX0, 9.2, UPM, 2.3, 2.6, PLASTER);                                // M1 training room | corridor of the east part
  blast(false, UX0 - 0.3, UX0, 2.8, UPM, 2.3, 2.6, PLASTER, { drop: [0, UPM] });            // M2 west office, down to the tall hall
  blast(true, 9.1, 9.3, 17, UPM, 2.3, 2.6, PLASTER);                                        // M3 break room | open space
  blast(false, BX1 - 0.3, BX1, -0.4, UPM, 2.3, 2.6, BRICK, { out: 0.3, drop: [UPM, 0] });   // M4 meeting room, down to the east car park
  blast(false, G_CX1, SR_X0, -1.68, 0, 1.95, 2.5, PLASTER);                                 // M5 canteen | small room
  blast(false, SMALL_DOOR[1], HALL_DOOR[0], 0.6, 0, 2.1, 2.5, PLASTER);                     // M6 small room | entrance corridor
  blast(false, SX, SX + 0.3, 3.7, 0, 2.3, 2.6, PLASTER);                                    // M7 entrance corridor | shop
  { // M8: a tunnel through the closed part, from the open space to the landing of the stairs, 3 m lower
    const z0 = 12.15 * K, z1 = 13.5 * K, x0 = SX * K, x1 = WING * K, top = UPM + 2.35;
    m.carve([x0 - 0.06, UPM, z0], [x1 + 0.06, top, z1]);
    for (const x of [x0, x1]) for (const z of [z0, z1]) for (let v = 0.12; v < 2.5; v += 0.3) {
      m.deco({ t: "box", x: x + (x === x0 ? 0.06 : -0.06), y: UPM + v, z: z + (z === z0 ? -0.06 : 0.06), w: rnd(0.18, 0.3), h: rnd(0.16, 0.3), d: 0.24, color: rnd(0, 1) < 0.6 ? BRICK : "#b9b2a4", r: Math.PI / 2, rz: rnd(-0.7, 0.7) });
    }
    for (const x of [x0, x1]) for (let z = z0; z <= z1 + 0.01; z += (z1 - z0) / 5) m.deco({ t: "box", x: x + (x === x0 ? 0.06 : -0.06), y: top + 0.05, z, w: rnd(0.2, 0.32), h: rnd(0.18, 0.28), d: 0.24, color: BRICK, r: Math.PI / 2, rz: rnd(-0.7, 0.7) });
    for (let i = 0; i < 16; i++) { const s = rnd(0.08, 0.2); m.deco({ t: "box", x: rnd(x0 + 0.2, x1 + 0.8), y: UPM + 0.02 + s * 0.28, z: rnd(z0 + 0.1, z1 - 0.1), w: s * 1.3, h: s * 0.6, d: s, color: i % 3 ? BRICK : "#b9b2a4", r: rnd(0, 3), rz: rnd(-0.25, 0.25) }); }
  }
  // windows, down to the floor
  const F = { glass: true, out: 0.3 };
  blast(true, BZ0, BZ0 + 0.3, -30, UPM, 3.4, 3.2, BRICK, { ...F, drop: [0, UPM] });         // F1 open-plan office, south
  blast(true, BZ0, BZ0 + 0.3, 2, UPM, 3.4, 3.2, BRICK, { ...F, drop: [0, UPM] });           // F2 west office, south
  blast(true, BZ1 - 0.3, BZ1, -22, UPM, 3.4, 3.2, BRICK, { ...F, drop: [UPM, 0] });         // F3 archives, north
  blast(false, BX1 - 0.3, BX1, 11, UPM, 3.4, 3.2, BRICK, { ...F, drop: [UPM, 0] });         // F4 open space, east
  blast(true, BZ0, BZ0 + 0.3, -6, 0, 3.7, 8.3, BRICK, F);                                   // F5 tall hall, both levels
  blast(true, BZ1 - 0.3, BZ1, 14, 0, 3.3, 3.1, BRICK, F);                                   // F6 warehouse of the shop, north
  // trampolines: centre in plan units, height reached by the feet in metres
  const trampoline = (x: number, z: number, apex: number) => {
    const half = 0.75, top = 0.35;
    m.box(x * K, z * K, half * 2, half * 2, top, "#000000", "prop");
    m.deco({ t: "pad", x: x * K, z: z * K, r: 0.85, y: top });
    pads.push({ x: x * K, z: z * K, half, top, apex });
  };
  trampoline(-30, -5.6, 6.2);   // T1, to F1
  trampoline(2, -5.6, 6.2);     // T2, to F2
  trampoline(-22, 20.4, 6.2);   // T3, to F3
  trampoline(25.6, 11, 6.2);    // T4, to F4
  trampoline(-6.4, 5.8, 6.7);   // T5, inside the tall hall, over the parapet of the training room
  trampoline(-39.6, 6.1, 6.7);  // T6, to the south window of the west gable
}

const toMetres = (s: SpawnPoint): SpawnPoint => ({ ...s, x: s.x * K, z: s.z * K });
const UP_Y = 5; // floor of the upper storey, in metres (`UP` once lifted)

return {
  id: GAME ? "nantes" : "nantes-visit",
  name: GAME ? "Marché Commun" : "Marché Commun (visite)",
  desc: GAME
    ? "Zone d'activité à Nantes : un immeuble de bureaux à traverser ou à contourner, son parking, l'allée de service."
    : "Zone d'activité à Nantes : un immeuble de bureaux, son parking, l'allée de service.",
  boxes: m.boxes,
  spawns: ([
    // south lane
    at(8, 9.5), at(48, 9.8), at(66, 9.5), at(84, 9),
    // east car park
    spawn(35, 0, -12), spawn(35, 0, 4), spawn(35, 0, 20.5), spawn(34, 0, -19),
    // north alley
    spawn(GAME ? -25 : -22, 0, 21.3), spawn(-8, 0, 20.6), spawn(6, 0, 21.3), spawn(20, 0, 21.3),
    // west driveway
    spawn(-41.5, 0, -2), spawn(-41.5, 0, 5), spawn(-43, 0, 12.5),
    // pavement in front of the building
    spawn(-20, 0, -4, Math.PI), spawn(5, 0, -4, Math.PI), spawn(-8, 0, -6.5, Math.PI),
    // game version, inside the building, spread over both floors and from west to east.
    // Ground floor: garage, store room, west hall, offices by the second staircase, shop reception, shop warehouse
    ...(GAME ? [
      spawn(-34, 0, 12.5, Math.PI / 2), spawn(-19.5, 0, 11, Math.PI), spawn(-22, 0, 2, Math.PI / 2),
      spawn(-4.5, 0, 6, -Math.PI / 2), spawn(13, 0, 1, 0), spawn(14, 0, 16, Math.PI / 2),
    ] : []),
    // Upper floor (y in metres, the top of the slab): west open-plan office, archives, training room, north
    // open-plan office, hall, north and south of the east wing
    ...(GAME ? [
      spawn(-31, UP_Y, 6, Math.PI / 2), spawn(-35, UP_Y, 12, 0), spawn(-17, UP_Y, 14, Math.PI),
      spawn(-10, UP_Y, 11, Math.PI), spawn(2, UP_Y, 7, Math.PI / 2), spawn(19, UP_Y, 12, -Math.PI / 2),
      spawn(18, UP_Y, 1, -Math.PI / 2),
    ] : []),
  ] as SpawnPoint[]).map(toMetres),
  closeSpawns: ([
    spawn(-8, 0, -4.2, Math.PI), spawn(-6.5, 0, -6.8, Math.PI), spawn(-9.5, 0, -7, Math.PI), spawn(-3, 0, -4.2, Math.PI),
    spawn(-13, 0, -4.2, Math.PI), at(30.5, 9.3, 0), at(34.5, 10.4, 0), at(26.5, 10.4, 0),
    at(38, 11.2, -Math.PI / 2), at(22, 9.3, Math.PI / 2), at(42, 9.6, -Math.PI / 2), spawn(-12, 0, -4.2, Math.PI),
  ] as SpawnPoint[]).map(toMetres),
  halfX: HX * K,
  halfZ: HZ * K,
  // on the pavement in front of the left-hand doors of the east entrance: the stairs to the upper floor
  entrance: toMetres(spawn((HALL_DOOR[0] + HALL_DOOR[1]) / 2, 0, BZ0 - 2.6, 0)),
  floor: {
    tile: 2 * K, // in plan units, tile centres on even coordinates: zones below change on odd ones
    grout: "#4d4f53",
    color: (rx, rz, odd) => {
      const x = rx / K, z = rz / K; // back to plan units
      const lawn = odd ? "#6f9c50" : "#78a658", paved = odd ? "#a9a79e" : "#b1afa6", space = odd ? "#5b5e63" : "#606368";
      const south = hedgeZ(x);
      if (z > NZ) return odd ? "#5f6267" : "#63666a"; // the north neighbour's yard
      if (z < south - 4) return odd ? "#5f6267" : "#63666a"; // the south neighbour's lane
      if (z > NZ - 2 || z < south + 1.5 || x > 45 || x < -45) return lawn; // foot of the hedges
      if (z < -5 && x > -37 && x < 25 && z > rowZ(x) + 0.6) return (x > -21 && x < -15) || (x > -11 && x < -9) || (x > 1 && x < 3) || (x > 7 && x < 13) ? paved : lawn; // lawn wedge, paths to the doors
      if (z > -5 && z < -3 && x > -39 && x < 25) return paved; // pavement along the south facade
      if (x > 23 && x < 25 && z > -5 && z < BZ1) return paved; // east pavement
      if (x > -39 && x < -37 && z > -5 && z < BZ1) return paved; // gable apron
      if (x > 25 && x < 31 && z > -14 && z < 17) return space;
      if (x > 39 && x < 45 && z > -18 && z < 24) return space;
      return odd ? "#63666b" : "#696c71"; // asphalt
    },
  },
  scenery: "bizpark",
  land: "#8f9a84",
  lamps: lamps.map((l) => ({ ...l, x: l.x * K, y: lift(l.y), z: l.z * K })),
  decor: m.decor,
  ...(GAME && { pads }),
  podium: { x: -5 * K, y: 0, z: -10 * K, yaw: -Math.PI / 2 },
};
}

/** Game version: played in matches. Its id is the one saved in the players' settings. */
export const NANTES = build(true);
/** Visit version (`/?visite`): the place as it is. Not in the list of maps offered for a match. */
export const NANTES_VISIT = build(false);
