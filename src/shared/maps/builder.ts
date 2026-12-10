// Map description types + a tiny builder used by every map file.
// A map is a list of axis-aligned boxes: the same list is rendered by the client and used for
// collisions, bullet raycasts and grenade bounces on both sides. Keep it pure (no Babylon, no DOM).

/**
 * What a box is: drives the purely visual trims added around it on the client (planks, ribs,
 * pilasters…). Never changes collisions.
 */
export type BoxKind =
  | "floor" | "wall" | "building" | "container" | "crate" | "cover" | "platform" | "stairs" | "pillar"
  | "arch" | "door" | "rail" | "roof" | "block";

export interface MapBox {
  min: [number, number, number];
  max: [number, number, number];
  color: string;
  kind: BoxKind;
}

export interface SpawnPoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** A night wall lamp: (x, y, z) on a wall face, (nx, nz) the face normal (towards where it shines). */
export interface LampDef { x: number; y: number; z: number; nx: number; nz: number; pool?: number }

/** Look of the world outside the walls. */
export type SceneryKind = "hills" | "harbor" | "desert";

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
}

export function spawn(x: number, y: number, z: number, yaw?: number): SpawnPoint {
  // default: facing the centre of the map
  return { x, y, z, yaw: yaw ?? Math.atan2(-x, -z) };
}

/** Collects boxes. Coordinates: x east, z north, y up, metres. */
export class MapBuilder {
  readonly boxes: MapBox[] = [];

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
