// Weather (prototype, lazy chunk): rain, fog, snow, sand wind. Pure data in WEATHERS, like AMBIANCES.
// A weather only tweaks values of what already exists (fog, the two lights, shadow darkness, the
// world material) and adds at most two draw calls: an overcast dome over the sky and ONE mesh for
// every particle (falling streaks / flakes + ground splashes). The particles are animated in the
// vertex shader and wrapped in a box around the camera: nothing is moved or allocated per frame.
// A small height map built from the collision boxes stops rain and snow under roofs and puts the
// splashes on top of whatever is there. Independent from world building: it follows `MAP_BOXES`
// and re-applies itself to a rebuilt world material.
import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import type { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Observer } from "@babylonjs/core/Misc/observable";
import type { Material } from "@babylonjs/core/Materials/material";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { VertexData } from "@babylonjs/core/Meshes/mesh.vertexData";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { ShaderMaterial } from "@babylonjs/core/Materials/shaderMaterial";
import { RawTexture } from "@babylonjs/core/Materials/Textures/rawTexture";
import { Constants } from "@babylonjs/core/Engines/constants";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3, Vector4 } from "@babylonjs/core/Maths/math.vector";
import { MAP_BOXES } from "../shared/map";
import { AMBIANCES, type Ambiance } from "./ambiance";

export type WeatherId = "clear" | "rain" | "fog" | "snow" | "sand";

export interface Precipitation {
  count: number;
  box: [number, number, number]; // m, the volume wrapped around the camera
  vel: [number, number, number]; // m/s (fall + wind)
  size: [number, number]; // m, half extents: width and length of a streak, or the flake (twice the same)
  flake: boolean; // camera-facing diamonds instead of streaks along the velocity
  sway: number; // m, sideways drift of each particle
  color: string; alpha: number;
  /** How much the ambiance tints and darkens the particles (0 = raw colour, 1 = fully lit by it). */
  lit: number;
  splashes: number; // ground rings (rain), 0 = none
}

export interface Weather {
  id: WeatherId;
  label: string; // shown to players (later setting)
  /** Scene fog: `tint` mixed into the ambiance fog colour, distances capped to these. */
  fog: { tint: string; mix: number; start: number; end: number };
  cover: number; // overcast dome over the sky: 0 none, 1 hides the sun / stars completely
  sun: number; hemi: number; // light intensity multipliers
  hemiTint: string; hemiMix: number; // colour of the light from above (snow whitens the top faces)
  fill: number; // 0..1 light from below raised towards the light from above (flat overcast light)
  shadow: number; // 0 keeps the ambiance shadows, 1 removes them (overcast)
  wet: number; // 0..1 darker and shinier world
  fall?: Precipitation;
  sound?: "rain" | "wind";
}

const NONE = { tint: "#ffffff", mix: 0, start: 1e4, end: 1e4 };

export const WEATHERS: Record<WeatherId, Weather> = {
  clear: {
    id: "clear", label: "Dégagé",
    fog: NONE, cover: 0, sun: 1, hemi: 1, hemiTint: "#ffffff", hemiMix: 0, fill: 0, shadow: 0, wet: 0,
  },
  rain: {
    id: "rain", label: "Pluie",
    fog: { tint: "#8f9aa6", mix: 0.75, start: 22, end: 120 },
    cover: 0.92, sun: 0.4, hemi: 0.72, hemiTint: "#cfd8e6", hemiMix: 0.6, fill: 0.9, shadow: 0.55, wet: 1,
    fall: {
      count: 1800, box: [22, 13, 22], vel: [1.6, -17, 0.9], size: [0.009, 0.45], flake: false, sway: 0,
      color: "#dbe6f2", alpha: 0.42, lit: 0.55, splashes: 260,
    },
    sound: "rain",
  },
  fog: {
    id: "fog", label: "Brouillard",
    fog: { tint: "#c3c9cc", mix: 0.9, start: 8, end: 90 },
    cover: 1, sun: 0.5, hemi: 1.05, hemiTint: "#e3e6e8", hemiMix: 0.45, fill: 0.5, shadow: 0.6, wet: 0.25,
  },
  snow: {
    id: "snow", label: "Neige",
    fog: { tint: "#e4ebf2", mix: 0.7, start: 18, end: 115 },
    cover: 0.8, sun: 0.7, hemi: 1.2, hemiTint: "#f4f8ff", hemiMix: 0.85, fill: 0.3, shadow: 0.4, wet: 0,
    fall: {
      count: 1100, box: [24, 13, 24], vel: [0.5, -1.7, 0.25], size: [0.028, 0.028], flake: true, sway: 0.35,
      color: "#ffffff", alpha: 0.9, lit: 0.35, splashes: 0,
    },
  },
  // Bonus for the desert, where snow makes little sense: same particle mesh, blown sideways.
  sand: {
    id: "sand", label: "Vent de sable",
    fog: { tint: "#d9b98a", mix: 0.85, start: 10, end: 95 },
    cover: 0.85, sun: 0.75, hemi: 1.05, hemiTint: "#f2d9ae", hemiMix: 0.6, fill: 0.3, shadow: 0.45, wet: 0,
    fall: {
      count: 800, box: [24, 9, 24], vel: [9, -0.6, 4], size: [0.02, 0.28], flake: false, sway: 0.5,
      color: "#e8cfa0", alpha: 0.3, lit: 0.6, splashes: 0,
    },
    sound: "wind",
  },
};

/** What each map can get when the weather is drawn at random (later step). First = most likely. */
export const MAP_WEATHERS: Record<string, readonly WeatherId[]> = {
  arena: ["clear", "clear", "rain", "fog", "snow"],
  docks: ["clear", "clear", "rain", "fog", "snow"],
  desert: ["clear", "clear", "clear", "sand", "fog"],
};

/** `?weather=rain|fog|snow|sand|clear` (testing). Null when absent or unknown. */
export function weatherFromUrl(): Weather | null {
  const id = new URLSearchParams(location.search).get("weather");
  return id && id in WEATHERS ? WEATHERS[id as WeatherId] : null;
}

/** Not wired yet: same seed and map → same weather for every player of a room. */
export function pickWeather(seed: string, mapId: string): Weather {
  const list = MAP_WEATHERS[mapId] ?? MAP_WEATHERS.arena;
  let h = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ 0x77, 0x01000193); // not the same draw as the ambiance
  return WEATHERS[list[(h >>> 0) % list.length]];
}

export interface WeatherRig {
  hemi: HemisphericLight;
  sun: DirectionalLight;
  shadows?: ShadowGenerator;
  /** Starts a looped filtered noise, returns its stop function (null while audio is locked). */
  noise?: (gain: number, lowpass: number, highpass: number) => (() => void) | null;
}

const VERT = `
precision highp float;
attribute vec3 position; // seed in the unit cube
attribute vec3 normal;   // two random numbers, kind (0 falling, 1 splash)
attribute vec2 uv;       // quad corner, -1..1
uniform mat4 viewProjection;
uniform mat4 view;
uniform vec3 uCam;
uniform vec3 uBox;
uniform vec3 uVel;
uniform vec4 uShape;  // width, length, flake (0/1), sway
uniform vec4 uMap;    // min x, min z, 1 / size x, 1 / size z
uniform vec4 uSplash; // ring radius, cycles per second, range, max height of the height map
uniform float uTime;
uniform sampler2D uHeight;
varying vec2 vUv;
varying vec2 vInfo; // alpha, kind
float ground(vec2 xz) {
  vec2 t = (xz - uMap.xy) * uMap.zw;
  if (t.x < 0.0 || t.y < 0.0 || t.x > 1.0 || t.y > 1.0) return 0.0;
  vec4 h = texture2D(uHeight, t);
  return (h.r * 255.0 * 256.0 + h.g * 255.0) / 65535.0 * uSplash.w;
}
void main() {
  vec3 w;
  float a = 1.0;
  if (normal.z < 0.5) {
    vec3 p = position * uBox + uVel * (uTime * (0.75 + 0.5 * normal.x));
    p.x += sin(uTime * (0.6 + normal.y) + normal.y * 40.0) * uShape.w;
    p.z += cos(uTime * (0.5 + normal.x) + normal.x * 40.0) * uShape.w;
    vec3 rel = mod(p - uCam, uBox) - 0.5 * uBox;
    w = uCam + rel;
    vec3 e = abs(rel) / (0.5 * uBox);
    float d = length(rel);
    a = (1.0 - smoothstep(0.7, 1.0, max(e.x, e.z))) * (1.0 - smoothstep(0.8, 1.0, e.y)) * smoothstep(0.8, 3.0, d);
    a *= step(ground(w.xz), w.y); // under a roof or inside a box: hidden
    vec3 up = vec3(view[0][1], view[1][1], view[2][1]);
    vec3 right = vec3(view[0][0], view[1][0], view[2][0]);
    vec3 axis = mix(normalize(uVel), up, uShape.z);
    vec3 side = mix(normalize(cross(axis, uCam - w)), right, uShape.z);
    float s = mix(1.0, 0.6 + 0.8 * normal.y, uShape.z);
    float wd = max(uShape.x * s, d * 0.0011 * (1.0 - uShape.z)); // far streaks keep about a pixel
    w += side * (uv.x * wd) + axis * (uv.y * uShape.y * s);
  } else {
    float cyc = uTime * uSplash.y * (0.7 + 0.6 * normal.x) + normal.y * 7.0;
    float ph = fract(cyc);
    float id = floor(cyc);
    vec2 h = fract(sin(vec2(id * 12.9898 + position.x * 78.233, id * 39.346 + position.z * 11.135)) * 43758.5453);
    vec2 rel = mod(h * uSplash.z - uCam.xz, uSplash.z) - 0.5 * uSplash.z;
    vec2 xz = uCam.xz + rel;
    w = vec3(xz.x, ground(xz) + 0.03, xz.y);
    a = (1.0 - ph) * (1.0 - smoothstep(0.7, 1.0, length(rel) / (0.5 * uSplash.z)));
    float r = uSplash.x * (0.35 + 0.65 * ph);
    w.x += uv.x * r;
    w.z += uv.y * r;
  }
  vUv = uv;
  vInfo = vec2(a, normal.z);
  gl_Position = viewProjection * vec4(w, 1.0);
}`;

const FRAG = `
precision highp float;
uniform vec4 uColor;
uniform vec4 uShape;
varying vec2 vUv;
varying vec2 vInfo;
void main() {
  float a;
  if (vInfo.y < 0.5) {
    float streak = (1.0 - abs(vUv.x)) * (1.0 - vUv.y * vUv.y);
    float flake = 1.0 - smoothstep(0.75, 1.0, abs(vUv.x) + abs(vUv.y)); // low-poly diamond
    a = mix(streak, flake, uShape.z);
  } else {
    float r = length(vUv);
    a = smoothstep(0.5, 0.78, r) * (1.0 - smoothstep(0.82, 1.0, r)) * 0.8;
  }
  a *= uColor.a * vInfo.x;
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor.rgb, a);
}`;

const HEIGHT_RES = 256;
const luma = (c: Color3) => 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;

export class WeatherFx {
  private amb: Ambiance;
  private dome: Mesh | null = null;
  private drops: Mesh | null = null;
  private dropMat: ShaderMaterial | null = null;
  private height: RawTexture | null = null;
  private heightData = new Uint8Array(HEIGHT_RES * HEIGHT_RES * 4);
  private boxes: unknown = null;
  private time = 0;
  private wetDirty = true;
  private dry = new Map<StandardMaterial, { spec: number; power: number; diffuse: Color3 }>();
  private stopSound: (() => void) | null = null;
  private obsFrame: Observer<Scene>;
  private obsMat: Observer<Material>;
  private mapV = new Vector4();
  private splashV = new Vector4();
  private disposed = false;

  constructor(
    private scene: Scene, private camera: Camera, readonly def: Weather, amb: Ambiance, private rig: WeatherRig,
  ) {
    this.amb = amb;
    if (def.cover > 0) this.buildDome();
    if (def.fall) this.buildDrops(def.fall);
    this.setAmbiance(amb);
    // a rebuilt world (map change) makes a new world material: wet it again on the next frame
    this.obsMat = scene.onNewMaterialAddedObservable.add(() => { this.wetDirty = true; });
    this.obsFrame = scene.onBeforeRenderObservable.add(() => this.update());
  }

  /** Call again after `applyAmbiance` (it resets fog and lights). */
  setAmbiance(amb: Ambiance) {
    this.amb = amb;
    const d = this.def, { scene } = this, { hemi, sun, shadows } = this.rig;
    const ambFog = Color3.FromHexString(amb.fog);
    // the tint follows how bright the ambiance is, so night rain stays dark
    const k = Math.min(1, luma(ambFog) / luma(Color3.FromHexString(AMBIANCES.day.fog)));
    const tint = Color3.FromHexString(d.fog.tint).scale(0.25 + 0.75 * k);
    const fog = Color3.Lerp(ambFog, Color3.Lerp(tint, ambFog, 0.25), d.fog.mix);
    scene.fogColor = fog;
    scene.fogStart = Math.min(amb.fogStart, d.fog.start);
    scene.fogEnd = Math.min(amb.fogEnd, d.fog.end);
    if (d.cover >= 1) scene.clearColor = new Color4(fog.r, fog.g, fog.b, 1);

    sun.intensity = amb.sun.intensity * d.sun;
    hemi.intensity = amb.hemi.intensity * d.hemi;
    const hd = Color3.FromHexString(amb.hemi.diffuse);
    hemi.diffuse = Color3.Lerp(hd, Color3.FromHexString(d.hemiTint).scale(luma(hd)), d.hemiMix); // same brightness, less hue
    hemi.groundColor = Color3.Lerp(Color3.FromHexString(amb.hemi.ground), hemi.diffuse, d.fill);
    if (shadows) shadows.darkness = amb.shadowDarkness + (1 - amb.shadowDarkness) * d.shadow;

    if (this.dome) {
      // horizon = fog colour (far geometry melts into it), zenith a little darker, less opaque
      const pos = this.dome.getVerticesData(VertexBuffer.PositionKind)!;
      const col = new Float32Array((pos.length / 3) * 4);
      const top = Color3.Lerp(fog, Color3.FromHexString(amb.skyTop), 0.18).scale(0.88);
      for (let i = 0; i < pos.length / 3; i++) {
        const t = Math.min(1, Math.max(0, pos[i * 3 + 1] / 300 / 0.6));
        col[i * 4] = fog.r + (top.r - fog.r) * t;
        col[i * 4 + 1] = fog.g + (top.g - fog.g) * t;
        col[i * 4 + 2] = fog.b + (top.b - fog.b) * t;
        col[i * 4 + 3] = 1 + (d.cover - 1) * Math.min(1, t * 3);
      }
      this.dome.setVerticesData(VertexBuffer.ColorKind, col);
    }
    if (this.dropMat && d.fall) {
      const raw = Color3.FromHexString(d.fall.color);
      const lit = Color3.Lerp(fog, Color3.White(), 0.55).scale(0.45 + 0.55 * k);
      const c = Color3.Lerp(raw, new Color3(raw.r * lit.r, raw.g * lit.g, raw.b * lit.b), d.fall.lit);
      this.dropMat.setColor4("uColor", new Color4(c.r, c.g, c.b, d.fall.alpha));
    }
    this.wetDirty = true;
  }

  private buildDome() {
    const dome = CreateSphere("weatherSky", { diameter: 600, segments: 12, sideOrientation: Mesh.BACKSIDE }, this.scene);
    const m = new StandardMaterial("weatherSkyMat", this.scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.diffuseColor = Color3.Black();
    m.specularColor = Color3.Black();
    m.fogEnabled = false;
    m.disableDepthWrite = true;
    dome.material = m;
    dome.hasVertexAlpha = true;
    dome.alphaIndex = 0; // before every other transparent thing (glows, smoke, rain)
    dome.infiniteDistance = true;
    dome.isPickable = false;
    dome.applyFog = false;
    dome.alwaysSelectAsActiveMesh = true;
    this.dome = dome;
  }

  private buildDrops(f: Precipitation) {
    const n = f.count + f.splashes;
    const pos = new Float32Array(n * 12), nor = new Float32Array(n * 12), uv = new Float32Array(n * 8);
    const idx = new Uint32Array(n * 6);
    const corners = [-1, -1, 1, -1, 1, 1, -1, 1];
    for (let i = 0; i < n; i++) {
      const sx = Math.random(), sy = Math.random(), sz = Math.random(), r1 = Math.random(), r2 = Math.random();
      const kind = i < f.count ? 0 : 1;
      for (let v = 0; v < 4; v++) {
        const o = (i * 4 + v) * 3;
        pos[o] = sx; pos[o + 1] = sy; pos[o + 2] = sz;
        nor[o] = r1; nor[o + 1] = r2; nor[o + 2] = kind;
        uv[(i * 4 + v) * 2] = corners[v * 2]; uv[(i * 4 + v) * 2 + 1] = corners[v * 2 + 1];
      }
      idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    }
    const mesh = new Mesh("weatherDrops", this.scene);
    const vd = new VertexData();
    vd.positions = pos; vd.normals = nor; vd.uvs = uv; vd.indices = idx;
    vd.applyToMesh(mesh);
    const mat = new ShaderMaterial("weatherDropsMat", this.scene, { vertexSource: VERT, fragmentSource: FRAG }, {
      attributes: ["position", "normal", "uv"],
      uniforms: ["viewProjection", "view", "uCam", "uBox", "uVel", "uShape", "uMap", "uSplash", "uTime", "uColor"],
      samplers: ["uHeight"],
      needAlphaBlending: true,
    });
    mat.backFaceCulling = false;
    mat.disableDepthWrite = true;
    mat.setVector3("uBox", new Vector3(...f.box));
    mat.setVector3("uVel", new Vector3(...f.vel));
    mat.setVector4("uShape", new Vector4(f.size[0], f.size[1], f.flake ? 1 : 0, f.sway));
    this.height = new RawTexture(
      this.heightData, HEIGHT_RES, HEIGHT_RES, Constants.TEXTUREFORMAT_RGBA, this.scene, false, false,
      Constants.TEXTURE_NEAREST_SAMPLINGMODE,
    );
    this.height.wrapU = this.height.wrapV = Constants.TEXTURE_CLAMP_ADDRESSMODE;
    mat.setTexture("uHeight", this.height);
    mesh.material = mat;
    mesh.isPickable = false;
    mesh.alwaysSelectAsActiveMesh = true; // the vertex shader places it: no meaningful bounding box
    mesh.doNotSyncBoundingInfo = true;
    this.drops = mesh;
    this.dropMat = mat;
  }

  /** Highest box top over each cell of the playable area (16 bits in R and G). */
  private bakeHeights() {
    const boxes = MAP_BOXES;
    this.boxes = boxes;
    if (!this.height || !boxes.length) return;
    const floor = boxes[0];
    const x0 = floor.min[0], z0 = floor.min[2], sx = floor.max[0] - x0, sz = floor.max[2] - z0;
    let top = 1;
    for (const b of boxes) top = Math.max(top, b.max[1]);
    const R = HEIGHT_RES, data = this.heightData;
    data.fill(0);
    for (let i = 1; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.max[1] <= 0) continue;
      const h = Math.round((b.max[1] / top) * 65535);
      const c0 = Math.max(0, Math.ceil(((b.min[0] - x0) / sx) * R - 0.5)), c1 = Math.min(R - 1, Math.floor(((b.max[0] - x0) / sx) * R - 0.5));
      const r0 = Math.max(0, Math.ceil(((b.min[2] - z0) / sz) * R - 0.5)), r1 = Math.min(R - 1, Math.floor(((b.max[2] - z0) / sz) * R - 0.5));
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const o = (r * R + c) * 4;
          if (h > data[o] * 256 + data[o + 1]) { data[o] = h >> 8; data[o + 1] = h & 255; }
        }
      }
    }
    this.height.update(data);
    this.mapV.set(x0, z0, 1 / sx, 1 / sz);
    this.splashV.set(0.17, 2.4, 20, top);
    this.dropMat!.setVector4("uMap", this.mapV);
    this.dropMat!.setVector4("uSplash", this.splashV);
  }

  /**
   * Darker, shinier world. Every material named "worldMat" gets it: a world built ahead for the next
   * match has its own. The builder freezes them; they stay thawed while the weather is on, because the
   * sheen needs another shader variant and a frozen material never looks for it.
   */
  private applyWet(wet = this.def.wet) {
    this.wetDirty = false;
    for (const m of this.scene.materials) {
      if (m.name !== "worldMat") continue;
      const mat = m as StandardMaterial;
      let dry = this.dry.get(mat);
      if (!dry) {
        if (wet <= 0) continue;
        dry = { spec: mat.specularColor.r, power: mat.specularPower, diffuse: mat.diffuseColor.clone() };
        this.dry.set(mat, dry);
      }
      const s = dry.spec + 0.16 * wet;
      mat.unfreeze();
      mat.specularColor.set(s, s, s * 1.05);
      mat.specularPower = dry.power + (90 - dry.power) * wet;
      mat.diffuseColor.set(dry.diffuse.r * (1 - 0.22 * wet), dry.diffuse.g * (1 - 0.2 * wet), dry.diffuse.b * (1 - 0.15 * wet));
      // wet sheen: surfaces seen at a grazing angle (the floor ahead) take the colour of the sky
      if (wet > 0) {
        const f = (mat.emissiveFresnelParameters ??= new FresnelParameters());
        f.isEnabled = true;
        f.power = 4; f.bias = 0.72; // only below ~16 degrees of incidence: the floor a few metres ahead
        f.leftColor.copyFrom(this.scene.fogColor).scaleInPlace(0.5 * wet);
        f.rightColor.set(0, 0, 0);
        mat.emissiveColor.set(1, 1, 1);
        mat.useEmissiveAsIllumination = true;
      } else {
        mat.emissiveFresnelParameters.isEnabled = false;
        mat.emissiveColor.set(0, 0, 0);
        mat.useEmissiveAsIllumination = false;
        this.dry.delete(mat);
      }
      mat.markAsDirty(Constants.MATERIAL_AllDirtyFlag);
    }
  }

  private update() {
    if (this.wetDirty && this.def.wet > 0) this.applyWet();
    const d = this.def;
    if (d.sound && !this.stopSound && this.rig.noise) {
      this.stopSound = d.sound === "rain" ? this.rig.noise(0.11, 5200, 700) : this.rig.noise(0.09, 520, 90);
    }
    if (!this.dropMat) return;
    if (this.boxes !== MAP_BOXES) this.bakeHeights();
    this.time += Math.min(0.05, this.scene.getEngine().getDeltaTime() / 1000);
    this.dropMat.setFloat("uTime", this.time);
    this.dropMat.setVector3("uCam", this.camera.globalPosition);
  }

  /** Puts fog, lights and the world material back to the plain ambiance. */
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.stopSound?.();
    const { scene, amb } = this;
    if (scene.isDisposed) return;
    scene.onBeforeRenderObservable.remove(this.obsFrame);
    scene.onNewMaterialAddedObservable.remove(this.obsMat);
    this.dome?.dispose(false, true);
    this.drops?.dispose(false, true);
    this.height?.dispose();
    this.applyWet(0);
    const { hemi, sun, shadows } = this.rig;
    const fog = Color3.FromHexString(amb.fog), h = Color3.FromHexString(amb.skyHorizon);
    scene.fogColor = fog; scene.fogStart = amb.fogStart; scene.fogEnd = amb.fogEnd;
    scene.clearColor = new Color4(h.r, h.g, h.b, 1);
    sun.intensity = amb.sun.intensity;
    hemi.intensity = amb.hemi.intensity;
    hemi.diffuse = Color3.FromHexString(amb.hemi.diffuse);
    hemi.groundColor = Color3.FromHexString(amb.hemi.ground);
    if (shadows) shadows.darkness = amb.shadowDarkness;
  }
}
