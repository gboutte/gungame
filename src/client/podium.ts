// End-of-match celebration (DA): the top 3 players on a low-poly podium standing on the central
// platform, a camera move around it and a bit of confetti.
// Everything is built once per scene, when the game starts, and stays disabled until a match ends:
// the only things created at that moment are the (up to 3) clones of cached weapon geometries.
// Caps: 3 soldiers, 3 name tags (one shared texture), CONFETTI_MAX confetti in one draw call, no light.
import type { Scene } from "@babylonjs/core/scene";
import type { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import "@babylonjs/core/Meshes/thinInstanceMesh";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import type { Material } from "@babylonjs/core/Materials/material";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { GUN_SIZE, preloadCharacters } from "./avatar";
import { buildWeaponMesh } from "./models";
import { PLAYER_COLORS, HEAD_TOP } from "../shared/constants";

export interface PodiumEntry { name: string; color: number; weapon: number }

/** Seconds the podium has the screen to itself before the stats card comes up. */
export const PODIUM_INTRO_S = 4;
/** Confetti pool size (thin instances of one quad: one draw call). */
export const CONFETTI_MAX = 160;

/** Where the podium stands on a map: floor point under its centre, and the way it faces (the camera
 * looks at it from that side). Default: top of the arena's central platform, facing +z. */
export interface PodiumSpot { x: number; y: number; z: number; yaw: number }
export const DEFAULT_PODIUM_SPOT: PodiumSpot = { x: 0, y: 2.4, z: 0, yaw: 0 };
// Everything below is in the podium's own frame (origin on the floor at its centre, facing +z).
const ORIGIN = { x: 0, y: 0, z: 0 };
// Steps, in rank order (1st in the middle, 2nd on the viewer's left, 3rd on the right).
const STEP_W = 1.5, STEP_D = 1.4;
const STEPS = [
  { x: 0, h: 1.0, color: "#ffd34d", yaw: 0 },
  { x: STEP_W, h: 0.7, color: "#c9d1dc", yaw: -0.16 },
  { x: -STEP_W, h: 0.45, color: "#d9965b", yaw: 0.16 },
] as const;
const BASE_H = 0.14;
const CAMERA_VFOV = (40 * Math.PI) / 180; // vertical: same framing whatever the window shape
const CONFETTI_COLORS = [...PLAYER_COLORS, "#ffffff", "#ffd34d"];

interface PbrLike extends Material { albedoColor: Color3 }
const isPbr = (m: Material): m is PbrLike => "albedoColor" in m;

interface Slot {
  root: TransformNode;
  model: TransformNode | null;
  mat: Material | null; // this slot's own copy of the tinted material
  anims: Map<string, AnimationGroup>;
  hand: TransformNode | null;
  upperArm: TransformNode | null;
  lowerArm: TransformNode | null;
  weapon: Mesh | null;
  tag: Mesh;
  on: boolean;
}

const AXIS_X = Vector3.Right(), AXIS_Z = Vector3.Forward();
const TMP_Q = new Quaternion();
const TMP_V = new Vector3();
const INV = new Matrix();

function paint(m: Mesh, hex: string, shade = 1) {
  const c = Color3.FromHexString(hex);
  const n = m.getTotalVertices();
  const data = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) data.set([c.r * shade, c.g * shade, c.b * shade, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, data);
}

/** Maps a plane's 0..1 UVs to a sub-rectangle of its texture. */
function cropUVs(m: Mesh, u0: number, v0: number, u1: number, v1: number) {
  const uv = m.getVerticesData(VertexBuffer.UVKind)!;
  for (let i = 0; i < uv.length; i += 2) { uv[i] = u0 + uv[i] * (u1 - u0); uv[i + 1] = v0 + uv[i + 1] * (v1 - v0); }
  m.setVerticesData(VertexBuffer.UVKind, uv);
}

export class Podium {
  /** True while the podium is on screen (from the end of a match to the restart). */
  active = false;
  private root: TransformNode;
  private slots: Slot[] = [];
  private tagTex: DynamicTexture;
  private entries: PodiumEntry[] = [];
  private t = 0;
  private afterAnim: Observer<Scene> | null = null;
  private fit: { scale: number; minY: number } | null = null;
  private disposed = false;

  // confetti (pooled)
  private confetti: Mesh;
  private cMat = new Float32Array(CONFETTI_MAX * 16);
  private cState = new Float32Array(CONFETTI_MAX * 10); // x y z vx vy vz a b spinA spinB

  constructor(private scene: Scene, private weaponMat: Material, private shadows?: ShadowGenerator) {
    this.root = new TransformNode("podium", scene);
    this.place(DEFAULT_PODIUM_SPOT);

    // --- steps: one merged, vertex-coloured mesh
    const parts: Mesh[] = [];
    const box = (x: number, y: number, z: number, w: number, h: number, d: number, hex: string, shade = 1) => {
      const b = CreateBox("pb", { width: w, height: h, depth: d }, scene);
      b.position.set(x, y + h / 2, z);
      paint(b, hex, shade);
      parts.push(b);
    };
    box(0, 0, 0, STEP_W * 3 + 0.7, BASE_H, STEP_D + 0.7, "#2f3442");
    for (const s of STEPS) {
      box(s.x, BASE_H, 0, STEP_W, s.h - 0.1, STEP_D, s.color, 0.86);
      box(s.x, BASE_H + s.h - 0.1, 0, STEP_W + 0.08, 0.1, STEP_D + 0.08, s.color); // lighter cap, slightly wider
    }
    const steps = Mesh.MergeMeshes(parts, true, true)!;
    steps.name = "podiumSteps";
    const sm = new StandardMaterial("podiumMat", scene);
    sm.specularColor = new Color3(0.12, 0.12, 0.12);
    steps.material = sm;
    steps.parent = this.root;
    steps.isPickable = false;
    steps.receiveShadows = true;
    shadows?.addShadowCaster(steps, false);

    // --- rank numbers on the front of the steps: one alpha-tested mesh, one small texture
    const numTex = new DynamicTexture("podiumNum", { width: 384, height: 128 }, scene, true);
    numTex.hasAlpha = true;
    const nctx = numTex.getContext() as CanvasRenderingContext2D;
    nctx.font = "900 112px system-ui, sans-serif";
    nctx.textAlign = "center";
    nctx.textBaseline = "middle";
    nctx.fillStyle = "#2a1f0c";
    for (let i = 0; i < 3; i++) nctx.fillText(String(i + 1), 64 + i * 128, 68);
    numTex.update();
    const nums: Mesh[] = [];
    STEPS.forEach((s, i) => {
      const size = Math.min(0.62, s.h - 0.16);
      const p = CreatePlane("pn", { size }, scene);
      cropUVs(p, i / 3, 0, (i + 1) / 3, 1);
      p.rotation.y = Math.PI; // readable from +z
      p.position.set(s.x, BASE_H + (s.h - 0.1) / 2, STEP_D / 2 + 0.006);
      nums.push(p);
    });
    const numbers = Mesh.MergeMeshes(nums, true, true)!;
    numbers.name = "podiumNumbers";
    const nm = new StandardMaterial("podiumNumMat", scene);
    nm.diffuseTexture = numTex;
    nm.specularColor = Color3.Black();
    numbers.material = nm;
    numbers.parent = this.root;
    numbers.isPickable = false;

    // --- name tags: three billboards sharing one texture (one row each)
    this.tagTex = new DynamicTexture("podiumTags", { width: 512, height: 384 }, scene, false);
    this.tagTex.hasAlpha = true;
    const tm = new StandardMaterial("podiumTagMat", scene);
    tm.diffuseTexture = this.tagTex;
    tm.emissiveColor = new Color3(1, 1, 1);
    tm.disableLighting = true;
    tm.useAlphaFromDiffuseTexture = true;
    tm.backFaceCulling = false;
    tm.fogEnabled = false;

    STEPS.forEach((s, i) => {
      const root = new TransformNode("podiumSlot" + i, scene);
      root.parent = this.root;
      root.position.set(s.x, BASE_H + s.h, 0);
      root.rotation.y = s.yaw;
      const k = i === 0 ? 1.25 : 1;
      const tag = CreatePlane("podiumTag", { width: 1.7 * k, height: 0.425 * k }, scene);
      cropUVs(tag, 0, 1 - (i + 1) / 3, 1, 1 - i / 3);
      tag.material = tm;
      tag.parent = root;
      tag.position.y = HEAD_TOP + (i === 0 ? 0.62 : 0.4);
      tag.billboardMode = Mesh.BILLBOARDMODE_ALL;
      tag.isPickable = false;
      this.slots.push({ root, model: null, mat: null, anims: new Map(), hand: null, upperArm: null, lowerArm: null, weapon: null, tag, on: false });
    });

    // --- confetti: thin instances of one quad, matrices rewritten in place every frame
    const quad = (this.confetti = CreatePlane("confetti", { width: 0.13, height: 0.085 }, scene));
    quad.parent = this.root; // thin instance matrices are in the podium's frame
    const cm = new StandardMaterial("confettiMat", scene);
    cm.backFaceCulling = false;
    cm.twoSidedLighting = true;
    cm.specularColor = Color3.Black();
    cm.emissiveColor = new Color3(0.42, 0.42, 0.42); // stays readable at night
    quad.material = cm;
    quad.isPickable = false;
    quad.alwaysSelectAsActiveMesh = true; // instances are spread around: no per-frame bounds refresh
    const colors = new Float32Array(CONFETTI_MAX * 4);
    for (let i = 0; i < CONFETTI_MAX; i++) {
      const c = Color3.FromHexString(CONFETTI_COLORS[i % CONFETTI_COLORS.length]);
      colors.set([c.r, c.g, c.b, 1], i * 4);
    }
    quad.thinInstanceSetBuffer("matrix", this.cMat, 16, false);
    quad.thinInstanceSetBuffer("color", colors, 4, true);
    quad.thinInstanceCount = CONFETTI_MAX;

    this.root.setEnabled(false);
    this.confetti.setEnabled(false);
    preloadCharacters(scene).then((c) => { if (!this.disposed && !scene.isDisposed) this.buildSoldiers(c); });
  }

  /** Three soldiers instantiated from the shared character asset, hidden until the end of a match. */
  private buildSoldiers(c: AssetContainer) {
    const main = c.materials.find((m) => m.name === "Character_Main");
    this.slots.forEach((s, i) => {
      const inst = c.instantiateModelsToScene((n) => `pod${i}_${n}`, false, { doNotInstantiate: true });
      const model = new TransformNode("podiumModel", this.scene);
      for (const n of inst.rootNodes) n.parent = model;
      if (!this.fit) { // same fit as the in-game avatars: head at the hitbox top, feet on the ground
        model.computeWorldMatrix(true);
        for (const n of model.getDescendants(false)) (n as TransformNode).computeWorldMatrix?.(true);
        const { min, max } = model.getHierarchyBoundingVectors(true);
        this.fit = { scale: (HEAD_TOP - 0.02) / (max.y - min.y), minY: min.y };
      }
      model.scaling.setAll(this.fit.scale);
      model.position.y = -this.fit.minY * this.fit.scale;
      model.parent = s.root;
      s.model = model;
      s.mat = main ? main.clone("podiumTint" + i) : null;
      for (const m of model.getChildMeshes(false) as AbstractMesh[]) {
        m.isPickable = false;
        if (s.mat && m.material === main) m.material = s.mat;
        this.shadows?.addShadowCaster(m, false);
      }
      for (const g of inst.animationGroups) { g.stop(); s.anims.set(g.name.replace(`pod${i}_`, ""), g); }
      const nodes = model.getChildTransformNodes(false);
      s.hand = nodes.find((n) => n.name.endsWith("Index1.R")) ?? null;
      s.upperArm = nodes.find((n) => n.name.endsWith("UpperArm.R")) ?? null;
      s.lowerArm = nodes.find((n) => n.name.endsWith("LowerArm.R")) ?? null;
      model.setEnabled(false);
    });
    if (this.active) this.apply();
  }

  /**
   * One call per frame from the game: shows the podium when a match ends, hides it when the next one
   * starts, and drives the camera in between. `elapsedMs` is the time since the match ended (a player
   * joining late skips the intro). Returns true while the intro runs (stats card to keep hidden).
   */
  sync(ended: boolean, top: readonly PodiumEntry[], dt: number, camera: FreeCamera, elapsedMs: number): boolean {
    if (!ended) { if (this.active) this.hide(); return false; }
    if (!this.active) this.show(top, Math.max(0, elapsedMs / 1000));
    this.update(dt, camera);
    return this.t < PODIUM_INTRO_S;
  }

  show(top: readonly PodiumEntry[], startAt = 0) {
    this.entries = top.slice(0, 3).map((e) => ({ name: e.name, color: e.color, weapon: e.weapon }));
    this.active = true;
    this.t = startAt;
    this.root.setEnabled(true);
    this.confetti.setEnabled(true);
    this.resetConfetti();
    this.afterAnim ??= this.scene.onAfterAnimationsObservable.add(this.pose);
    this.apply();
    setHudChrome(false);
  }

  hide() {
    if (!this.active) return;
    this.active = false;
    this.root.setEnabled(false);
    this.confetti.setEnabled(false);
    if (this.afterAnim) { this.scene.onAfterAnimationsObservable.remove(this.afterAnim); this.afterAnim = null; }
    for (const s of this.slots) {
      s.on = false;
      for (const g of s.anims.values()) g.stop();
      if (s.weapon) { this.shadows?.removeShadowCaster(s.weapon); s.weapon.dispose(); s.weapon = null; }
    }
    setHudChrome(true);
  }

  /** Dresses the slots with the current entries (again once the character asset has loaded). */
  private apply() {
    const ctx = this.tagTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 384);
    ctx.font = "bold 62px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 12;
    ctx.lineJoin = "round";
    ctx.strokeStyle = "rgba(0,0,0,0.78)";
    this.slots.forEach((s, i) => {
      const e = this.entries[i];
      s.on = !!e;
      s.tag.setEnabled(s.on);
      s.model?.setEnabled(s.on);
      if (s.weapon) { this.shadows?.removeShadowCaster(s.weapon); s.weapon.dispose(); s.weapon = null; }
      if (!e) return;
      const hex = PLAYER_COLORS[e.color % PLAYER_COLORS.length];
      ctx.strokeText(e.name, 256, 64 + i * 128, 490);
      ctx.fillStyle = hex;
      ctx.fillText(e.name, 256, 64 + i * 128, 490);
      if (!s.model) return; // asset still loading: apply() runs again when it is there
      if (s.mat) {
        const c = Color3.FromHexString(hex).toLinearSpace();
        if (isPbr(s.mat)) s.mat.albedoColor = c.scale(0.8);
        else if (s.mat instanceof StandardMaterial) s.mat.diffuseColor = c;
      }
      const w = (s.weapon = buildWeaponMesh(this.scene, e.weapon, this.weaponMat, GUN_SIZE));
      w.parent = s.root;
      this.shadows?.addShadowCaster(w, false);
      for (const g of s.anims.values()) g.stop();
      const g = s.anims.get("Idle");
      // each soldier a bit out of phase with the others
      if (g) { g.start(true, i === 0 ? 1.15 : 0.9, g.from, g.to, false); g.goToFrame(g.from + ((g.to - g.from) * i) / 3); }
    });
    this.tagTex.update();
  }

  /** After the animation pose: winner's arm raised, gun put in the right hand. */
  private pose = () => {
    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      if (!s.on || !s.model) continue;
      let gunPitch = 0.5; // 2nd and 3rd: low ready
      if (i === 0) {
        // winner: gun held up, pumping it, with a small hop
        const beat = Math.sin(this.t * 7);
        const hop = Math.max(0, Math.sin(this.t * 7 + 0.6));
        s.model.position.y = -this.fit!.minY * this.fit!.scale + hop * 0.1;
        if (s.upperArm) {
          s.upperArm.rotationQuaternion ??= Quaternion.FromEulerVector(s.upperArm.rotation);
          s.upperArm.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_Z, ARM.upZ, TMP_Q));
          s.upperArm.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_X, ARM.upX + beat * 0.13, TMP_Q));
        }
        if (s.lowerArm) {
          s.lowerArm.rotationQuaternion ??= Quaternion.FromEulerVector(s.lowerArm.rotation);
          s.lowerArm.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_X, ARM.lowX, TMP_Q));
          s.lowerArm.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_Z, ARM.lowZ, TMP_Q));
        }
        gunPitch = ARM.gun + beat * 0.08;
      }
      if (s.weapon && s.hand) {
        s.hand.computeWorldMatrix(true);
        s.root.computeWorldMatrix(true).invertToRef(INV);
        Vector3.TransformCoordinatesToRef(s.hand.getAbsolutePosition(), INV, TMP_V);
        s.weapon.position.copyFrom(TMP_V);
        s.weapon.position.x -= 0.02; s.weapon.position.y += 0.03; s.weapon.position.z += 0.04;
        s.weapon.rotation.x = gunPitch;
      }
    }
  };

  private spot: PodiumSpot = DEFAULT_PODIUM_SPOT;

  /** Moves the podium to the current map's spot (call when the map is built). */
  place(spot: PodiumSpot) {
    this.spot = spot;
    this.root.position.set(spot.x, spot.y, spot.z);
    this.root.rotation.y = spot.yaw;
  }

  private update(dt: number, camera: FreeCamera) {
    this.t += dt;
    this.updateConfetti(dt);

    // camera: a sweep from the side (where the platform has no cover) that closes in on the winner,
    // then a slow sway in front of the podium
    const t = this.t;
    let k = Math.min(1, t / PODIUM_INTRO_S);
    k = k * k * (3 - 2 * k);
    const ang = t < PODIUM_INTRO_S ? -1.25 + 1.53 * k : 0.28 * Math.cos((t - PODIUM_INTRO_S) * 0.45);
    const radius = 10.5 - 3.5 * k;
    const cx = ORIGIN.x + Math.sin(ang) * radius;
    const cy = ORIGIN.y + 1.5 + 0.9 * k; // stays above the covers of the platform (1.1 m)
    const cz = ORIGIN.z + Math.cos(ang) * radius;
    const dx = ORIGIN.x - cx, dy = ORIGIN.y + 1.55 + 0.25 * k - cy, dz = ORIGIN.z - cz;
    // podium frame -> world (rotation about y by the spot's yaw, then translation)
    const sp = this.spot, c = Math.cos(sp.yaw), s = Math.sin(sp.yaw);
    camera.position.set(sp.x + cx * c + cz * s, sp.y + cy, sp.z - cx * s + cz * c);
    camera.rotation.set(-Math.atan2(dy, Math.hypot(dx, dz)), Math.atan2(dx, dz) + sp.yaw, 0);
    // the game camera is in horizontal-fixed mode
    camera.fov = 2 * Math.atan(Math.tan(CAMERA_VFOV / 2) * this.scene.getEngine().getAspectRatio(camera));
  }

  // ---------------------------------------------------------------- confetti

  /** Two poppers at the sides of the podium; what lands is dropped again from above. */
  private resetConfetti() {
    const st = this.cState;
    for (let i = 0; i < CONFETTI_MAX; i++) {
      const o = i * 10, side = i % 2 ? 1 : -1;
      st[o] = ORIGIN.x + side * 3.1; st[o + 1] = ORIGIN.y + 0.3; st[o + 2] = ORIGIN.z + 0.9;
      st[o + 3] = -side * (0.6 + Math.random() * 2.6);
      st[o + 4] = 5 + Math.random() * 4.5;
      st[o + 5] = -0.9 + Math.random() * 1.6;
      st[o + 6] = Math.random() * 6.28; st[o + 7] = Math.random() * 6.28;
      st[o + 8] = 3 + Math.random() * 7; st[o + 9] = 2 + Math.random() * 6;
    }
  }

  private updateConfetti(dt: number) {
    const st = this.cState, m = this.cMat;
    const drag = Math.exp(-dt * 1.6);
    for (let i = 0; i < CONFETTI_MAX; i++) {
      const o = i * 10;
      st[o + 3] *= drag; st[o + 5] *= drag;
      st[o + 4] = Math.max(-1.3, st[o + 4] - 9 * dt); // light paper: low terminal velocity
      const flutter = Math.sin(st[o + 6]) * 0.5;
      st[o] += (st[o + 3] + flutter) * dt; st[o + 1] += st[o + 4] * dt; st[o + 2] += st[o + 5] * dt;
      st[o + 6] += st[o + 8] * dt; st[o + 7] += st[o + 9] * dt;
      if (st[o + 1] < ORIGIN.y + 0.02) { // landed: back to the top, as a slow rain
        st[o] = ORIGIN.x + (Math.random() - 0.5) * 6.5;
        st[o + 1] = ORIGIN.y + 4.2 + Math.random() * 1.6;
        st[o + 2] = ORIGIN.z + (Math.random() - 0.3) * 3.2;
        st[o + 3] = 0; st[o + 4] = -0.4; st[o + 5] = 0;
      }
      // rotation Ry(a) * Rx(b), written straight into the instance buffer
      const ca = Math.cos(st[o + 6]), sa = Math.sin(st[o + 6]), cb = Math.cos(st[o + 7]), sb = Math.sin(st[o + 7]);
      const p = i * 16;
      m[p] = ca; m[p + 1] = 0; m[p + 2] = -sa; m[p + 3] = 0;
      m[p + 4] = sa * sb; m[p + 5] = cb; m[p + 6] = ca * sb; m[p + 7] = 0;
      m[p + 8] = sa * cb; m[p + 9] = -sb; m[p + 10] = ca * cb; m[p + 11] = 0;
      m[p + 12] = st[o]; m[p + 13] = st[o + 1]; m[p + 14] = st[o + 2]; m[p + 15] = 1;
    }
    this.confetti.thinInstanceBufferUpdated("matrix");
  }

  dispose() {
    this.hide();
    this.disposed = true;
    for (const s of this.slots) { for (const g of s.anims.values()) g.dispose(); s.mat?.dispose(); }
    this.tagTex.dispose();
    this.confetti.dispose(false, true);
    this.root.dispose(false, true);
  }
}

/** Winner's raised arm, as extra bone rotations on top of the idle clip (radians; `gun` = barrel pitch). */
export const ARM = { upZ: -0.35, upX: 2.55, lowX: -0.9, lowZ: 0, gun: -1.25 };

// During the celebration the fighting HUD (crosshair, health, ammo, ladder) has nothing to say.
// Written on show / hide only, never per frame.
const HUD_CHROME = ["crosshair", "hpBox", "ammoBox", "ladder"];
function setHudChrome(visible: boolean) {
  for (const id of HUD_CHROME) {
    const el = document.getElementById(id);
    if (el) el.style.visibility = visible ? "" : "hidden";
  }
}
