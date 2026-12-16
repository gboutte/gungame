// Map description types + a tiny builder used by every map file.
// A map is a list of axis-aligned boxes: the same list is rendered by the client and used for
// collisions, bullet raycasts and grenade bounces on both sides. Keep it pure (no Babylon, no DOM).
import { PROP_DIMS, type PropName } from "./propDims";
export type { PropName } from "./propDims";

/**
 * What a box is: drives the purely visual trims added around it on the client (planks, ribs,
 * pilasters…). Never changes collisions.
 */
export type BoxKind =
  | "floor" | "wall" | "building" | "container" | "crate" | "cover" | "platform" | "stairs" | "pillar"
  | "arch" | "door" | "rail" | "roof" | "block"
  /** invisible collision box of a prop (the prop itself is drawn from `MapDef.decor`) */
  | "prop";

/**
 * Tiling textures multiplied by the colour of a box: woven glass-fibre covering, rolled paint, painted breeze blocks,
 * worn concrete, square floor tiles, carpet tiles, parquet strips. One mesh (one draw call) per texture used on a map.
 */
export type SurfaceTex = "weave" | "plaster" | "block" | "concrete" | "tiles" | "carpet" | "parquet";

export interface MapBox {
  min: [number, number, number];
  max: [number, number, number];
  color: string;
  kind: BoxKind;
  /** drawn with a tiling texture over its colour */
  tex?: SurfaceTex;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A night wall lamp: (x, y, z) on a wall face, (nx, nz) the face normal (towards where it shines). */
export interface LampDef { x: number; y: number; z: number; nx: number; nz: number; pool?: number }

/**
 * Purely visual dressing, drawn by the client and merged into the static map mesh. Anything a player
 * could walk into has a matching collision box in `boxes` (`MapBuilder.prop` adds it); the rest is
 * flat on the floor, against a wall, or out of reach.
 */
export type DecorDef =
  | { t: "prop"; p: PropName; x: number; y: number; z: number; r: number; s: number }
  | { t: "oil" | "manhole" | "grate" | "sand"; x: number; z: number; y?: number; s?: number; r?: number }
  | { t: "paint" | "hazard"; x: number; z: number; w: number; d: number; y?: number; r?: number; color?: string }
  /** A plain box, visual only: (x, y, z) is its centre, `r` its yaw and `rz` its tilt (radians). */
  | { t: "box"; x: number; y: number; z: number; w: number; h: number; d: number; color: string; r?: number; rz?: number; /** as `MapBox.tex`, unrotated boxes only */ tex?: SurfaceTex }
  /** A picture on a wall (file `assets/signs/<img>.*`, skipped if absent): centre, size, yaw; faces -z at r = 0. */
  | { t: "sign"; img: string; x: number; y: number; z: number; w: number; h: number; r?: number; /** 0..1: lit by itself (indoors) */ glow?: number }
  | { t: "cable"; a: [number, number, number]; b: [number, number, number]; sag?: number; lanterns?: boolean }
  | { t: "flood" | "ac" | "rug"; x: number; y: number; z: number; nx: number; nz: number; color?: string; w?: number; h?: number }
  /** A trampoline (see `PadDef`): centre, radius, height of the mat. */
  | { t: "pad"; x: number; z: number; r: number; y: number }
  | { t: "antenna" | "vent" | "jar" | "palmTop" | "goods"; x: number; y: number; z: number; s?: number; color?: string };

/** A trampoline: whoever stands on it is thrown up. `half`: half its side, `top`: its height, `apex`: how high the feet go. */
export interface PadDef { x: number; z: number; half: number; top: number; apex: number }

/** Look of the world outside the walls. */
export type SceneryKind = "hills" | "harbor" | "desert" | "bizpark";

export interface MapDef {
  id: string;
  name: string; // shown to players
  desc: string;
  /** boxes[0] is the physics floor (rendered as tiles, see `floor`). */
  boxes: readonly MapBox[];
  spawns: readonly SpawnPoint[];
  /** Spawns grouped around the centre, used by the "spawn proche" dev option and dummies. */
  closeSpawns: readonly SpawnPoint[];
  /** Playable area: |x| < halfX, |z| < halfZ (server sanity checks). */
  halfX: number;
  halfZ: number;
  /** Where visitors appear (visit room, see VISIT_ROOM): in front of the entrance, facing it. */
  entrance?: SpawnPoint;
  floor: {
    tile: number;
    grout: string;
    /** Colour of the tile centred on (x, z); `odd` alternates like a checkerboard. */
    color: (x: number, z: number, odd: boolean) => string;
  };
  scenery: SceneryKind;
  /** Colour of the ground outside the walls (before the ambiance tint). */
  land: string;
  lamps: readonly LampDef[];
  decor: readonly DecorDef[];
  /** Trampolines: simulated by `stepMove`, allowed for by the server. */
  pads?: readonly PadDef[];
  /** End-of-match podium: floor point under its centre and the way it faces. Found with
   * scripts/find-podium-spots.ts (podium and its camera path clear of walls). */
  podium: { x: number; y: number; z: number; yaw: number };
}

export function spawn(x: number, y: number, z: number, yaw?: number): SpawnPoint {
  // default: facing the centre of the map
  return { x, y, z, yaw: yaw ?? Math.atan2(-x, -z) };
}

/** Collects boxes. Coordinates: x east, z north, y up, metres. */
export class MapBuilder {
  readonly boxes: MapBox[] = [];
  readonly decor: DecorDef[] = [];

  constructor(halfX: number, halfZ: number, floorColor: string) {
    this.boxes.push({ min: [-halfX, -1, -halfZ], max: [halfX, 0, halfZ], color: floorColor, kind: "floor" });
  }

  /** Box centred on (cx, cz) horizontally, from y0 up to y0 + h. */
  box(cx: number, cz: number, sx: number, sz: number, h: number, color: string, kind: BoxKind, y0 = 0): this {
    this.boxes.push({ min: [cx - sx / 2, y0, cz - sz / 2], max: [cx + sx / 2, y0 + h, cz + sz / 2], color, kind });
    return this;
  }

  /** Box from corner (x0, z0) to corner (x1, z1), in any order. */
  rect(x0: number, z0: number, x1: number, z1: number, h: number, color: string, kind: BoxKind, y0 = 0): this {
    this.boxes.push({
      min: [Math.min(x0, x1), y0, Math.min(z0, z1)], max: [Math.max(x0, x1), y0 + h, Math.max(z0, z1)], color, kind,
    });
    return this;
  }

  /**
   * A prop of the kit at (x, z), turned by `r` radians (Babylon rotation.y convention), standing on
   * `y`. Unless `solid` is false (flat on the floor, against a wall, out of reach), an invisible
   * collision box matching its footprint is added, shrunk by `inset` on each side.
   */
  prop(p: PropName, x: number, z: number, o: { r?: number; y?: number; s?: number; solid?: boolean; inset?: number } = {}): this {
    const r = o.r ?? 0, y = o.y ?? 0, s = o.s ?? 1;
    this.decor.push({ t: "prop", p, x, y, z, r, s });
    if (o.solid === false) return this;
    const [x0, y0, z0, x1, y1, z1] = PROP_DIMS[p];
    const c = Math.cos(r), sn = Math.sin(r), k = o.inset ?? 0.05;
    let ax = Infinity, bx = -Infinity, az = Infinity, bz = -Infinity;
    for (const [px, pz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]]) {
      const wx = (px * c + pz * sn) * s, wz = (-px * sn + pz * c) * s;
      ax = Math.min(ax, wx); bx = Math.max(bx, wx); az = Math.min(az, wz); bz = Math.max(bz, wz);
    }
    this.boxes.push({ min: [x + ax + k, y + y0 * s, z + az + k], max: [x + bx - k, y + y1 * s, z + bz - k], color: "#000000", kind: "prop" });
    return this;
  }

  /** Visual-only box (no collision), same arguments as `box`: for trims no thicker than a few cm, or out of reach. */
  vbox(cx: number, cz: number, sx: number, sz: number, h: number, color: string, y0 = 0, tex?: SurfaceTex): this {
    this.decor.push({ t: "box", x: cx, y: y0 + h / 2, z: cz, w: sx, h, d: sz, color, ...(tex && { tex }) });
    return this;
  }

  /**
   * Cuts the volume `lo`..`hi` out of everything drawn or solid there (unrotated boxes only, never the ground): a hole
   * in a wall with its linings, frames and trims. What is left of each box is split into smaller boxes.
   */
  carve(lo: readonly [number, number, number], hi: readonly [number, number, number]): this {
    const E = 1e-4;
    /** The pieces of a box outside the volume, or null if they do not meet. */
    const cut = (a: number[], b: number[]): [number[], number[]][] | null => {
      for (let i = 0; i < 3; i++) if (b[i] <= lo[i] + E || a[i] >= hi[i] - E) return null;
      const out: [number[], number[]][] = [], p = [...a], q = [...b];
      for (const i of [0, 2, 1]) {
        if (p[i] < lo[i] - E) { const t = [...q]; t[i] = lo[i]; out.push([[...p], t]); p[i] = lo[i]; }
        if (q[i] > hi[i] + E) { const t = [...p]; t[i] = hi[i]; out.push([t, [...q]]); q[i] = hi[i]; }
      }
      return out;
    };
    const boxes = this.boxes.splice(1);
    for (const b of boxes) {
      const parts = cut(b.min, b.max);
      if (!parts) this.boxes.push(b);
      else for (const [min, max] of parts) this.boxes.push({ ...b, min: min as MapBox["min"], max: max as MapBox["max"] });
    }
    const decor = this.decor.splice(0);
    for (const d of decor) {
      const parts = d.t === "box" && !d.r && !d.rz
        ? cut([d.x - d.w / 2, d.y - d.h / 2, d.z - d.d / 2], [d.x + d.w / 2, d.y + d.h / 2, d.z + d.d / 2]) : null;
      if (!parts) this.decor.push(d);
      else for (const [a, b] of parts) {
        this.decor.push({ ...d, x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2, z: (a[2] + b[2]) / 2, w: b[0] - a[0], h: b[1] - a[1], d: b[2] - a[2] } as DecorDef);
      }
    }
    return this;
  }

  deco(d: DecorDef): this {
    this.decor.push(d);
    return this;
  }

  /**
   * Straight stairs climbing from the floor (or `fromY`) to `toY`. (x, z) is the middle of the
   * bottom edge, (dx, dz) the climbing direction (one of ±1 on one axis). Steps are solid columns
   * (no gap underneath) of at most 0.4 m rise and `run` m depth. Returns the distance covered:
   * the landing must start right after it.
   */
  stairs(x: number, z: number, dx: number, dz: number, width: number, toY: number, color: string, fromY = 0, run = 0.6): number {
    const n = Math.ceil((toY - fromY) / 0.4 - 1e-6);
    const rise = (toY - fromY) / n;
    for (let k = 1; k < n; k++) {
      const a = (k - 1) * run, b = k * run;
      const h = fromY + rise * k;
      if (dx) this.rect(x + dx * a, z - width / 2, x + dx * b, z + width / 2, h, color, "stairs");
      else this.rect(x - width / 2, z + dz * a, x + width / 2, z + dz * b, h, color, "stairs");
    }
    return (n - 1) * run;
  }
}
