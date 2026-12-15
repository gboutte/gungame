// Parked vehicles made of visual boxes (decor `box`) that can be turned to any angle, with one or two
// invisible collision boxes around them. A vehicle points along its local +x; `r` is its yaw
// (Babylon rotation.y: r = 0 points east, r = -PI/2 points north).
// A turned vehicle collides as the axis-aligned box around it, trimmed so the corners don't stick out much.
import type { MapBuilder } from "./builder";

/** [local x, centre y, local z, length (x), height, width (z), colour, tilt (rotation around the local z axis)] */
type Part = readonly [number, number, number, number, number, number, string, number?];
/** [length, width, y0, y1, offset along x] */
type Hit = readonly [number, number, number, number, number?];

function place(m: MapBuilder, x: number, z: number, r: number, parts: readonly Part[], hits: readonly Hit[]) {
  const c = Math.cos(r), s = Math.sin(r);
  for (const [lx, y, lz, w, h, d, color, rz] of parts) {
    m.deco({ t: "box", x: x + lx * c + lz * s, y, z: z - lx * s + lz * c, w, h, d, color, r, rz });
  }
  const trim = 0.35 * Math.abs(Math.sin(2 * r));
  for (const [len, wid, y0, y1, off = 0] of hits) {
    const cx = x + off * c, cz = z - off * s;
    const ex = (Math.abs(c) * len + Math.abs(s) * wid) / 2 - trim, ez = (Math.abs(s) * len + Math.abs(c) * wid) / 2 - trim;
    m.boxes.push({ min: [cx - ex, y0, cz - ez], max: [cx + ex, y1, cz + ez], color: "#000000", kind: "prop" });
  }
}

const TYRE = "#1c1d20", HUB = "#9a9ea2", GLASS = "#2c3640", DARK = "#24272b", LAMP = "#f1ecd2", TAIL = "#c0392b";

function wheels(ax: number, half: number, dia: number, wid: number, hub = HUB): Part[] {
  const out: Part[] = [];
  for (const lx of [ax, -ax]) for (const side of [-1, 1]) {
    const o = dia * 0.92; // a square and a smaller one at 45°: reads as round
    out.push([lx, dia / 2, side * half, o, o, wid, TYRE]);
    out.push([lx, dia / 2, side * half, o * 0.78, o * 0.78, wid, TYRE, Math.PI / 4]);
    out.push([lx, dia / 2, side * (half + wid / 2), dia * 0.5, dia * 0.5, 0.03, hub]);
  }
  return out;
}

/** An ordinary hatchback (4.3 x 1.8 x 1.45 m). `hoodUp`: broken down, bonnet propped open over the engine. */
export function car(m: MapBuilder, x: number, z: number, r: number, color: string, hoodUp = false) {
  const L = 4.3, W = 1.8;
  const bonnet: Part[] = hoodUp
    ? [
      [1.37, 1.36, 0, 1.2, 0.08, W - 0.06, color, 0.8], // bonnet, hinged at the windscreen
      [1.55, 0.92, 0, 1.1, 0.05, W - 0.3, DARK], // engine bay
      [1.5, 0.99, 0.2, 0.5, 0.12, 0.6, "#4a4e54"], [1.75, 0.98, -0.45, 0.3, 0.1, 0.3, "#c9a24a"], // engine block, battery
      [1.95, 1.22, -0.7, 0.04, 0.62, 0.04, HUB, 0.35], // prop rod
    ]
    : [[1.55, 0.93, 0, 1.2, 0.08, W - 0.06, color, -0.07]];
  place(m, x, z, r, [
    ...bonnet,
    [0, 0.24, 0, L - 0.7, 0.16, W - 0.12, DARK],
    [0, 0.6, 0, L, 0.6, W, color],
    [-0.3, 1.14, 0, 2.15, 0.48, W - 0.18, GLASS],
    [-0.3, 1.41, 0, 2, 0.07, W - 0.22, color],
    [0.78, 1.14, 0, 0.07, 0.5, W - 0.2, color, 0.5], // windscreen pillars line
    [L / 2 + 0.02, 0.42, 0, 0.06, 0.2, W - 0.1, DARK], [-L / 2 - 0.02, 0.42, 0, 0.06, 0.2, W - 0.1, DARK],
    [L / 2 + 0.01, 0.7, 0.6, 0.04, 0.14, 0.36, LAMP], [L / 2 + 0.01, 0.7, -0.6, 0.04, 0.14, 0.36, LAMP],
    [-L / 2 - 0.01, 0.72, 0.64, 0.04, 0.14, 0.3, TAIL], [-L / 2 - 0.01, 0.72, -0.64, 0.04, 0.14, 0.3, TAIL],
    [-L / 2 - 0.05, 0.5, 0, 0.02, 0.12, 0.5, "#e8e6de"],
    [0.55, 1, W / 2 + 0.07, 0.14, 0.1, 0.14, color], [0.55, 1, -W / 2 - 0.07, 0.14, 0.1, 0.14, color],
    ...wheels(1.35, W / 2 - 0.09, 0.64, 0.2),
  ], [[L, W, 0, 0.92], [2.15, W - 0.18, 0.92, 1.45, -0.3]]);
}

/** Warning triangle standing on the ground, facing along x. */
export function warningTriangle(m: MapBuilder, x: number, z: number) {
  const RED = "#d0342c";
  m.deco({ t: "box", x, y: 0.04, z, w: 0.05, h: 0.05, d: 0.46, color: RED });
  for (const side of [-1, 1]) m.deco({ t: "box", x, y: 0.23, z: z + side * 0.115, w: 0.46, h: 0.05, d: 0.05, color: RED, r: Math.PI / 2, rz: side * 1.05 });
  m.deco({ t: "box", x: x + 0.12, y: 0.02, z, w: 0.3, h: 0.03, d: 0.04, color: "#3a3d42" });
}

/** A delivery van (5.2 x 2 x 2.2 m): tall enough to hide behind standing. */
export function van(m: MapBuilder, x: number, z: number, r: number, color: string) {
  const L = 5.2, W = 2;
  place(m, x, z, r, [
    [0, 0.26, 0, L - 0.8, 0.18, W - 0.12, DARK],
    [-0.45, 1.25, 0, L - 0.9, 1.9, W, color],
    [L / 2 - 0.45, 0.78, 0, 0.9, 0.96, W, color], // nose
    [L / 2 - 0.62, 1.68, 0, 0.75, 0.07, W - 0.1, GLASS, -0.95], // windscreen
    [L / 2 - 0.78, 1.62, 0, 0.5, 0.56, W + 0.02, GLASS], // cab side windows
    [L / 2 + 0.02, 0.46, 0, 0.06, 0.24, W - 0.06, DARK], [-L / 2 - 0.02, 0.46, 0, 0.06, 0.24, W - 0.06, DARK],
    [L / 2 + 0.01, 0.86, 0.72, 0.04, 0.2, 0.3, LAMP], [L / 2 + 0.01, 0.86, -0.72, 0.04, 0.2, 0.3, LAMP],
    [-L / 2 - 0.01, 1.1, 0.9, 0.04, 0.5, 0.12, TAIL], [-L / 2 - 0.01, 1.1, -0.9, 0.04, 0.5, 0.12, TAIL],
    [-L / 2 - 0.02, 1.25, 0, 0.02, 1.7, 0.04, DARK], // rear doors joint
    ...wheels(1.6, W / 2 - 0.1, 0.7, 0.22),
  ], [[L, W, 0, 2.2]]);
}

/** Low white wedge-shaped supercar in the spirit of a Gallardo (4.3 x 1.9 x 1.17 m). */
export function gallardo(m: MapBuilder, x: number, z: number, r: number, color = "#f2f2ee") {
  const W = 1.9;
  place(m, x, z, r, [
    [0, 0.17, 0, 3.9, 0.12, W - 0.14, DARK],
    [0, 0.42, 0, 4.3, 0.38, W, color], // lower body
    [1.42, 0.66, 0, 1.5, 0.12, W - 0.04, color, -0.1], // bonnet, falling to the nose
    [0.55, 0.86, 0, 0.82, 0.05, W - 0.34, GLASS, -0.48], // raked windscreen
    [-0.2, 0.86, 0, 1.15, 0.36, W - 0.3, GLASS], // side glass
    [-0.28, 1.08, 0, 0.95, 0.08, W - 0.36, color], // roof
    [-1.05, 0.9, 0, 0.9, 0.05, W - 0.5, GLASS, 0.3], // rear screen over the engine
    [-1.5, 0.68, 0, 1.3, 0.16, W - 0.04, color, 0.07], // engine deck
    [-1.55, 0.79, 0, 0.7, 0.03, 0.9, DARK, 0.07], // louvres
    [-1.0, 0.86, W / 2 - 0.2, 0.9, 0.22, 0.08, color, 0.3], [-1.0, 0.86, -W / 2 + 0.2, 0.9, 0.22, 0.08, color, 0.3], // buttresses
    [-0.75, 0.47, W / 2 + 0.01, 0.55, 0.2, 0.03, DARK], [-0.75, 0.47, -W / 2 - 0.01, 0.55, 0.2, 0.03, DARK], // side intakes
    [2.16, 0.34, 0.55, 0.03, 0.16, 0.6, DARK], [2.16, 0.34, -0.55, 0.03, 0.16, 0.6, DARK], // front intakes
    [2.0, 0.6, 0.68, 0.36, 0.05, 0.3, "#dfe8ee", -0.1], [2.0, 0.6, -0.68, 0.36, 0.05, 0.3, "#dfe8ee", -0.1], // headlights
    [-2.16, 0.56, 0.6, 0.03, 0.07, 0.56, TAIL], [-2.16, 0.56, -0.6, 0.03, 0.07, 0.56, TAIL],
    [-2.16, 0.4, 0, 0.03, 0.16, 1.5, DARK], // rear grille
    [-2.18, 0.3, 0.5, 0.06, 0.09, 0.22, HUB], [-2.18, 0.3, -0.5, 0.06, 0.09, 0.22, HUB], // exhausts
    [0.42, 0.86, W / 2 + 0.04, 0.12, 0.07, 0.16, color], [0.42, 0.86, -W / 2 - 0.04, 0.12, 0.07, 0.16, color], // mirrors
    ...wheels(1.33, W / 2 - 0.11, 0.68, 0.24, "#3a3d42"),
  ], [[4.3, W, 0, 0.74], [1.9, W - 0.3, 0.74, 1.12, -0.35]]);
}

/** Red power cruiser in the spirit of a Diavel (2.25 x 0.85 x 1.2 m), on its stand. */
export function diavel(m: MapBuilder, x: number, z: number, r: number, color = "#c4161c") {
  const STEEL = "#9a9ea2";
  place(m, x, z, r, [
    [0.8, 0.31, 0, 0.58, 0.58, 0.13, TYRE], [0.8, 0.31, 0, 0.45, 0.45, 0.13, TYRE, Math.PI / 4], [0.8, 0.31, 0, 0.3, 0.3, 0.15, STEEL], // front wheel
    [-0.74, 0.33, 0, 0.61, 0.61, 0.26, TYRE], [-0.74, 0.33, 0, 0.48, 0.48, 0.26, TYRE, Math.PI / 4], [-0.74, 0.33, 0, 0.3, 0.3, 0.28, STEEL], // fat rear wheel
    [0.74, 0.7, 0.1, 0.06, 0.8, 0.05, STEEL, 0.42], [0.74, 0.7, -0.1, 0.06, 0.8, 0.05, STEEL, 0.42], // fork
    [0.84, 0.64, 0, 0.42, 0.04, 0.16, color, -0.2], // front mudguard
    [0.02, 0.46, 0, 0.62, 0.42, 0.34, DARK], // engine
    [0.3, 0.52, 0, 0.1, 0.36, 0.44, "#3a3d42"], // radiator
    [0.05, 0.72, 0.17, 0.85, 0.05, 0.04, color, 0.18], [0.05, 0.72, -0.17, 0.85, 0.05, 0.04, color, 0.18], // trellis frame
    [0.16, 0.9, 0, 0.66, 0.26, 0.42, color, -0.12], // tank
    [0.42, 0.82, 0.24, 0.32, 0.22, 0.07, STEEL], [0.42, 0.82, -0.24, 0.32, 0.22, 0.07, STEEL], // air intakes
    [-0.42, 0.8, 0, 0.56, 0.1, 0.34, "#17181a"], // seat
    [-0.8, 0.86, 0, 0.34, 0.1, 0.26, color, -0.3], // tail
    [-0.95, 0.84, 0, 0.04, 0.05, 0.2, TAIL],
    [0.62, 0.98, 0, 0.14, 0.18, 0.22, DARK], [0.7, 0.98, 0, 0.02, 0.12, 0.16, LAMP], // headlight
    [0.5, 1.1, 0, 0.05, 0.04, 0.8, "#17181a"], // handlebar
    [0.52, 1.17, 0.3, 0.04, 0.1, 0.1, DARK], [0.52, 1.17, -0.3, 0.04, 0.1, 0.1, DARK], // mirrors
    [-0.36, 0.42, -0.22, 0.75, 0.1, 0.1, STEEL, 0.16], [-0.36, 0.3, -0.22, 0.7, 0.1, 0.1, STEEL, 0.1], // twin exhaust
    [-0.4, 0.34, 0.15, 0.72, 0.07, 0.05, STEEL], // swingarm
    [-0.1, 0.14, 0.26, 0.05, 0.3, 0.04, DARK, 0.3], // side stand
  ], [[2.2, 0.55, 0, 1.1]]);
}

/** A bicycle lying flat on the ground, cut in two through the middle of its frame: the halves lie apart. */
export function cutBike(m: MapBuilder, x: number, z: number, r: number, color = "#2f7fc1") {
  const STEEL = "#9a9ea2", Y = 0.03, H = 0.05;
  const c = Math.cos(r), s = Math.sin(r);
  // a wheel lying flat: two squares at 45 degrees read as round; tyre, then the spokes as a darker disc
  const wheel = (wx: number, wz: number, wr: number) => {
    for (const a of [0, Math.PI / 4]) place(m, wx, wz, wr + a, [
      [0, Y, 0, 0.62, H, 0.62, TYRE], [0, Y + 0.004, 0, 0.5, H, 0.5, "#5a5e64"], [0, Y + 0.008, 0, 0.1, H, 0.1, STEEL],
    ], []);
  };
  // rear half: wheel, chain stay, chainring, seat tube with the saddle, stubs of the two cut tubes
  const rx = x - 0.62 * c, rz = z + 0.62 * s, rr = r + 0.3;
  wheel(rx - 0.45 * Math.cos(rr), rz + 0.45 * Math.sin(rr), rr);
  place(m, rx, rz, rr, [
    [-0.2, Y + 0.02, 0, 0.5, H, 0.04, color], [0.05, Y + 0.03, 0, 0.16, H, 0.16, STEEL],
    [0.02, Y + 0.02, 0.24, 0.04, H, 0.5, color], [0.02, Y + 0.03, 0.55, 0.24, 0.07, 0.12, "#17181a"],
    [0.17, Y + 0.02, 0.42, 0.3, H, 0.04, color], [0.2, Y + 0.02, 0.12, 0.3, H, 0.04, color],
  ], []);
  // front half: wheel, fork, handlebar sticking up, stubs of the two cut tubes
  const fx = x + 0.6 * c + 0.12 * s, fz = z - 0.6 * s + 0.12 * c, fr = r - 0.4;
  wheel(fx + 0.45 * Math.cos(fr), fz - 0.45 * Math.sin(fr), fr);
  place(m, fx, fz, fr, [
    [0.42, Y + 0.02, 0.26, 0.04, H, 0.52, color], [0.42, 0.2, 0.52, 0.04, 0.4, 0.04, "#17181a"],
    [0.24, Y + 0.02, 0.46, 0.34, H, 0.04, color], [0.2, Y + 0.02, 0.22, 0.34, H, 0.04, color],
  ], []);
}
