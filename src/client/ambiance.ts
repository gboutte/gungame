// Per-game ambiance (DA): picked from the room id so every player of a room sees the same one.
// Only changes values (sky, fog, light colours, grading); the night lamps are baked additive quads,
// not dynamic lights.
import type { Scene } from "@babylonjs/core/scene";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { drawTime } from "../shared/weather";

export type AmbianceId = "day" | "dusk" | "night";

export interface Grade {
  contrast: number; exposure: number; saturation: number;
  hiHue: number; hiDensity: number; shHue: number; shDensity: number;
  vignette: number;
}

export interface Ambiance {
  id: AmbianceId;
  skyTop: string; skyHorizon: string;
  fog: string; fogStart: number; fogEnd: number;
  hemi: { intensity: number; diffuse: string; ground: string };
  sun: { dir: [number, number, number]; intensity: number; diffuse: string };
  disc: { color: string; size: number }; // sun or moon on the sky dome
  land: string; // multiplies the scenery outside the walls (mountains, trees, grass)
  stars: boolean;
  lamps: boolean;
  shadowDarkness: number;
  grade: Grade;
}

export const AMBIANCES: Record<AmbianceId, Ambiance> = {
  day: {
    id: "day",
    skyTop: "#4f9be0", skyHorizon: "#c4e2f6",
    fog: "#bcdcf2", fogStart: 60, fogEnd: 170,
    hemi: { intensity: 0.75, diffuse: "#fff8eb", ground: "#736b80" },
    sun: { dir: [-0.45, -1, -0.3], intensity: 0.85, diffuse: "#ffedd1" },
    disc: { color: "#fff6d8", size: 18 },
    land: "#ffffff",
    stars: false, lamps: false, shadowDarkness: 0.35,
    grade: { contrast: 1.12, exposure: 1, saturation: 14, hiHue: 40, hiDensity: 12, shHue: 220, shDensity: 10, vignette: 1.6 },
  },
  dusk: {
    id: "dusk",
    skyTop: "#33366e", skyHorizon: "#f59a5a",
    fog: "#d98a68", fogStart: 45, fogEnd: 160,
    hemi: { intensity: 0.6, diffuse: "#ffc3a0", ground: "#584a6e" },
    sun: { dir: [-0.85, -0.38, -0.42], intensity: 1.05, diffuse: "#ffa463" },
    disc: { color: "#ffc07a", size: 30 },
    land: "#c98f8a",
    stars: false, lamps: false, shadowDarkness: 0.5,
    grade: { contrast: 1.16, exposure: 1, saturation: 18, hiHue: 30, hiDensity: 22, shHue: 255, shDensity: 22, vignette: 2 },
  },
  night: {
    id: "night",
    skyTop: "#050817", skyHorizon: "#1c2a4c",
    fog: "#16213b", fogStart: 35, fogEnd: 130,
    hemi: { intensity: 0.36, diffuse: "#9fb4f0", ground: "#2a283e" },
    sun: { dir: [-0.3, -1, 0.5], intensity: 0.34, diffuse: "#a6b9ff" },
    disc: { color: "#e6eeff", size: 12 },
    land: "#3c4766",
    stars: true, lamps: true, shadowDarkness: 0.3,
    grade: { contrast: 1.14, exposure: 1.06, saturation: 6, hiHue: 40, hiDensity: 18, shHue: 225, shDensity: 25, vignette: 2.2 },
  },
};

/** `?amb=day|dusk|night` (testing): overrides the time of day drawn by the server. Null when absent or unknown. */
export function ambianceFromUrl(): Ambiance | null {
  const forced = new URLSearchParams(location.search).get("amb");
  return forced && forced in AMBIANCES ? AMBIANCES[forced as AmbianceId] : null;
}

/** Same seed → same ambiance (lab, lobby preview). The game follows the server (`state.amb`). */
export function pickAmbiance(seed: string): Ambiance {
  return ambianceFromUrl() ?? AMBIANCES[drawTime(seed)];
}

export function applyAmbiance(scene: Scene, hemi: HemisphericLight, sun: DirectionalLight, a: Ambiance) {
  hemi.intensity = a.hemi.intensity;
  hemi.diffuse = Color3.FromHexString(a.hemi.diffuse);
  hemi.groundColor = Color3.FromHexString(a.hemi.ground);
  const dir = new Vector3(...a.sun.dir).normalize();
  sun.direction = dir;
  sun.position = dir.scale(-70);
  sun.intensity = a.sun.intensity;
  sun.diffuse = Color3.FromHexString(a.sun.diffuse);
  const fog = Color3.FromHexString(a.fog);
  scene.fogMode = 3; // FOGMODE_LINEAR
  scene.fogColor = fog;
  scene.fogStart = a.fogStart;
  scene.fogEnd = a.fogEnd;
  const h = Color3.FromHexString(a.skyHorizon);
  scene.clearColor = new Color4(h.r, h.g, h.b, 1);
}
