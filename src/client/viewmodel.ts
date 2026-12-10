// First-person weapon, drawn in its own rendering group so it never clips into walls.
// Besides the gun and its arms: a left hand with a knife (quick knife attack) and a right hand holding a
// grenade (G held / throw). Every mesh is built once (per cuff colour) and shown or hidden, never rebuilt
// in a fight; animations are keyframes sampled without allocation.
import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { VertexBuffer } from "@babylonjs/core/Buffers/buffer";
import { Quaternion } from "@babylonjs/core/Maths/math.vector";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import { animateGold, bottomAt, buildWeaponMesh, goldMaterial, grenadeSource, muzzlePos, sightInfo } from "./models";
import { KNIFE_INDEX, WEAPONS } from "../shared/weapons";

const HIP = new Vector3(0.17, -0.17, 0.52);
const HIP_PISTOL = new Vector3(0.15, -0.125, 0.42); // pistols sit higher so both hands show

// Where the support (left) hand goes, as a fraction of the muzzle distance. 0 = pistol two-hand grip.
const SUPPORT: Record<string, number> = {
  pistol: 0, revolver: 0, deagle: 0, smg: 0.62, shotgun: 0.5, ar: 0.5, burst: 0.62, lmg: 0.42, sniper: 0.42,
};
const GLOVE = Color3.FromHexString("#34302c");
const SLEEVE = Color3.FromHexString("#2a2c31");

// ------------------------------------------------------------------ feel per weapon family
type Family = "pistol" | "smg" | "rifle" | "lmg" | "shotgun" | "sniper" | "knife";
const FAMILY: Record<string, Family> = {
  pistol: "pistol", revolver: "pistol", deagle: "pistol", smg: "smg", ar: "rifle", burst: "rifle",
  lmg: "lmg", shotgun: "shotgun", sniper: "sniper", knife: "knife",
};
// recoil: muzzle climb, push back, random yaw / roll per shot, recovery speed
const RECOIL: Record<Family, { up: number; back: number; yaw: number; roll: number; rec: number }> = {
  pistol: { up: 0.17, back: 0.035, yaw: 0.05, roll: 0.08, rec: 15 },
  smg: { up: 0.06, back: 0.03, yaw: 0.06, roll: 0.05, rec: 20 },
  rifle: { up: 0.1, back: 0.05, yaw: 0.04, roll: 0.05, rec: 14 },
  lmg: { up: 0.07, back: 0.06, yaw: 0.07, roll: 0.04, rec: 12 },
  shotgun: { up: 0.2, back: 0.1, yaw: 0.03, roll: 0.08, rec: 8 },
  sniper: { up: 0.22, back: 0.09, yaw: 0.02, roll: 0.04, rec: 7 },
  knife: { up: 0, back: 0, yaw: 0, roll: 0, rec: 14 },
};

// Keyframes: [t, x, y, z, rotX, rotY, rotZ], t from 0 to 1, smoothstep between keys.
type Keys = readonly (readonly number[])[];
// reload, as an offset added to the gun pose
const RELOAD: Record<Family, Keys> = {
  pistol: [[0, 0, 0, 0, 0, 0, 0], [0.18, 0, -0.04, 0, 0.3, 0.1, 0.5], [0.42, 0, -0.06, 0, 0.32, 0.1, 0.55],
    [0.55, 0, -0.025, 0, 0.22, 0.1, 0.5], [0.75, 0, -0.04, -0.02, 0.28, 0.05, 0.45], [0.84, 0, -0.03, 0.01, 0.2, 0, 0.3], [1, 0, 0, 0, 0, 0, 0]],
  smg: [[0, 0, 0, 0, 0, 0, 0], [0.2, -0.03, -0.06, 0, 0.35, 0.25, 0.6], [0.3, -0.03, -0.09, 0, 0.42, 0.25, 0.62],
    [0.58, -0.03, -0.08, 0, 0.4, 0.25, 0.6], [0.64, -0.03, -0.045, 0.01, 0.3, 0.25, 0.55], [0.8, -0.02, -0.05, 0, 0.3, 0.15, 0.2],
    [0.86, -0.01, -0.04, -0.02, 0.25, 0.1, 0.35], [1, 0, 0, 0, 0, 0, 0]],
  rifle: [[0, 0, 0, 0, 0, 0, 0], [0.2, -0.03, -0.06, 0, 0.35, 0.25, 0.6], [0.3, -0.03, -0.09, 0, 0.42, 0.25, 0.62],
    [0.58, -0.03, -0.08, 0, 0.4, 0.25, 0.6], [0.64, -0.03, -0.045, 0.01, 0.3, 0.25, 0.55], [0.8, -0.02, -0.05, 0, 0.3, 0.15, 0.2],
    [0.86, -0.01, -0.04, -0.02, 0.25, 0.1, 0.35], [1, 0, 0, 0, 0, 0, 0]],
  lmg: [[0, 0, 0, 0, 0, 0, 0], [0.15, -0.04, -0.05, -0.02, 0.55, 0.3, 0.3], [0.3, -0.04, -0.08, -0.02, 0.6, 0.3, 0.32],
    [0.6, -0.04, -0.07, -0.02, 0.58, 0.3, 0.3], [0.68, -0.04, -0.04, 0, 0.45, 0.3, 0.3], [0.85, -0.02, -0.05, 0, 0.35, 0.1, 0.1], [1, 0, 0, 0, 0, 0, 0]],
  // shotgun: rolled to show the loading port, one push per shell
  shotgun: [[0, 0, 0, 0, 0, 0, 0], [0.15, 0.01, -0.05, 0, 0.25, 0.05, -0.45], [0.25, 0.01, -0.05, -0.03, 0.27, 0.05, -0.47],
    [0.32, 0.01, -0.05, 0, 0.25, 0.05, -0.45], [0.42, 0.01, -0.05, -0.03, 0.27, 0.05, -0.47], [0.5, 0.01, -0.05, 0, 0.25, 0.05, -0.45],
    [0.6, 0.01, -0.05, -0.03, 0.27, 0.05, -0.47], [0.68, 0.01, -0.05, 0, 0.25, 0.05, -0.45], [0.78, 0.01, -0.05, -0.03, 0.27, 0.05, -0.47],
    [0.86, 0, -0.03, 0, 0.12, 0, -0.1], [1, 0, 0, 0, 0, 0, 0]],
  sniper: [[0, 0, 0, 0, 0, 0, 0], [0.2, -0.03, -0.06, 0, 0.32, 0.2, 0.55], [0.3, -0.03, -0.09, 0, 0.38, 0.2, 0.57],
    [0.55, -0.03, -0.08, 0, 0.36, 0.2, 0.55], [0.62, -0.03, -0.045, 0.01, 0.28, 0.2, 0.5], [0.76, 0, -0.04, 0, 0.15, 0, -0.25],
    [0.84, 0, -0.04, -0.04, 0.15, 0, -0.3], [0.9, 0, -0.03, 0, 0.1, 0, -0.1], [1, 0, 0, 0, 0, 0, 0]],
  knife: [[0, 0, 0, 0, 0, 0, 0], [1, 0, 0, 0, 0, 0, 0]],
};
// knife as the main weapon: offset added to the gun pose, mirrored in x / yaw / roll every other swing
const SLASH: Keys = [[0, 0, 0, 0, 0, 0, 0], [0.22, 0.05, 0.04, -0.03, -0.25, 0.55, 0.45], [0.5, -0.16, 0.0, 0.12, 0.3, -0.85, -0.55],
  [0.68, -0.14, -0.05, 0.06, 0.35, -0.7, -0.5], [1, 0, 0, 0, 0, 0, 0]];
// quick knife (left hand): absolute pose of the knife hand in camera space
const STRIKE: Keys = [[0, -0.36, -0.42, 0.3, 0.6, 1.0, 0.9], [0.2, -0.25, 0.0, 0.44, -0.2, 1.0, 1.1],
  [0.42, 0.0, -0.08, 0.5, -0.75, 0.35, 0.9], [0.58, 0.2, -0.18, 0.46, -0.3, -0.4, 0.6], [0.75, 0.22, -0.32, 0.38, 0.55, -0.6, 0.45],
  [1, 0.15, -0.62, 0.25, 0.8, -0.6, 0.3]];
// grenade (right hand): from out of view to the cocked pose, then the throw
const NADE_HIDDEN = [0, 0.24, -0.5, 0.26, 0.3, 0, 0.2];
const NADE_HOLD = [0, 0.24, -0.15, 0.46, -0.35, -0.3, 0.25];
const THROW: Keys = [NADE_HOLD, [0.2, 0.27, -0.05, 0.36, -0.8, 0.05, 0.3], [0.42, 0.04, -0.04, 0.62, 0.55, -0.2, 0],
  [0.65, -0.04, -0.34, 0.5, 1.0, -0.3, -0.1], [1, 0, -0.62, 0.32, 1.1, -0.3, -0.1]];
const THROW_RELEASE = 0.36; // the grenade leaves the hand
const THROW_DUR = 0.5; // s
// level up: the new gun is turned to show its side, then brought back
const PRESENT: Keys = [[0, 0, 0, 0, 0, 0, 0], [0.25, -0.06, 0.04, -0.04, -0.15, -0.55, -0.75], [0.6, -0.06, 0.05, -0.05, -0.2, -0.6, -0.8],
  [1, 0, 0, 0, 0, 0, 0]];
const PRESENT_DUR = 1.25; // s

const pose = new Float32Array(6);
function sample(keys: Keys, k: number, out: Float32Array) {
  let i = 1;
  while (i < keys.length - 1 && keys[i][0] < k) i++;
  const a = keys[i - 1], b = keys[i];
  let u = (k - a[0]) / (b[0] - a[0] || 1);
  u = Math.max(0, Math.min(1, u));
  u = u * u * (3 - 2 * u);
  for (let j = 0; j < 6; j++) out[j] = a[j + 1] + (b[j + 1] - a[j + 1]) * u;
}

function paint(m: Mesh, c: Color3) {
  const n = m.getTotalVertices();
  const col = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b, 1], i * 4);
  m.setVerticesData(VertexBuffer.ColorKind, col);
}

/** Low-poly forearm from `a` (wrist) to `b` (elbow, off-screen). */
function limb(scene: Scene, a: Vector3, b: Vector3, r: number, c: Color3): Mesh {
  const d = b.subtract(a);
  const m = CreateCylinder("arm", { height: d.length(), diameterTop: r * 2.3, diameterBottom: r * 2, tessellation: 6 }, scene);
  m.position = a.add(b).scale(0.5);
  const up = Vector3.Up();
  const axis = Vector3.Cross(up, d.normalize());
  const ang = Math.acos(Vector3.Dot(up, d.normalize()));
  m.rotationQuaternion = axis.lengthSquared() > 1e-6 ? Quaternion.RotationAxis(axis.normalize(), ang) : Quaternion.Identity();
  paint(m, c);
  return m;
}

function box(scene: Scene, p: Vector3, size: [number, number, number], c: Color3, rotX = 0): Mesh {
  const m = CreateBox("g", { width: size[0], height: size[1], depth: size[2] }, scene);
  m.position.copyFrom(p);
  m.rotation.x = rotX;
  paint(m, c);
  return m;
}

export class ViewModel {
  private root: TransformNode;
  private holder: TransformNode;
  private gun: Mesh | null = null;
  private arms: Mesh | null = null;
  private armsCache = new Map<string, Mesh>(); // per weapon and cuff colour, built once
  private cuff = Color3.FromHexString("#4a6b3a");
  level = -1; // weapon asked for
  private shown = -1; // weapon on screen (differs while the previous one is lowered)
  private golden = false;
  private shownGolden = false;
  private family: Family = "rifle";
  private kick = 0;
  private kickYaw = 0;
  private kickRoll = 0;
  private swayX = 0;
  private swayY = 0;
  private bobT = 0;
  private switchT = 1;
  private lowerT = 0; // > 0: lowering the previous weapon before the swap
  private reloadT = 0;
  private reloadDur = 0;
  private slashT = 0;
  private slashDir = 1;
  private strikeT = 0;
  private presentT = 0;
  private presentNext = false;
  private time = 0;
  aim = 0; // 0..1
  private ads = new Vector3(0, -0.105, 0.36);
  private hip = HIP;
  private pos = new Vector3();
  muzzle = new TransformNode("vmMuzzle");

  // quick knife: left hand with a knife
  private knifeNode: TransformNode;
  private knifeArm: Mesh | null = null;
  // grenade: right hand holding the frag
  /** Set every frame by the game: G is held (aiming a throw). */
  nadeHeld = false;
  private nadeK = 0;
  private throwT = 0;
  private nadeNode: TransformNode;
  private nadeArm: Mesh | null = null;
  private nadeMesh: Mesh;
  private handCache = new Map<string, Mesh>();

  constructor(private scene: Scene, camera: Camera, private weaponMat: Material) {
    this.root = new TransformNode("vm", scene);
    this.root.parent = camera;
    this.holder = new TransformNode("vmh", scene);
    this.holder.parent = this.root;
    this.muzzle.parent = this.holder;

    this.knifeNode = new TransformNode("vmKnife", scene);
    this.knifeNode.parent = this.root;
    const knife = buildWeaponMesh(scene, KNIFE_INDEX, weaponMat);
    knife.parent = this.knifeNode;
    knife.renderingGroupId = 1;
    this.knifeNode.setEnabled(false);

    this.nadeNode = new TransformNode("vmNade", scene);
    this.nadeNode.parent = this.root;
    this.nadeMesh = grenadeSource(scene, weaponMat).clone("vmNadeMesh");
    this.nadeMesh.material = weaponMat;
    this.nadeMesh.isVisible = true;
    this.nadeMesh.parent = this.nadeNode;
    this.nadeMesh.rotation.set(0, Math.PI / 2, 0.2); // lever against the palm, pin ring outward
    this.nadeMesh.renderingGroupId = 1;
    this.nadeNode.setEnabled(false);
    this.buildHands();

    // compile the golden weapon's shader now, out of sight, not when the last rung is reached
    const probe = buildWeaponMesh(scene, 0, goldMaterial(scene), 1, true);
    probe.position.set(0, -50, 0);
    probe.alwaysSelectAsActiveMesh = true;
    scene.onAfterRenderObservable.addOnce(() => probe.dispose());
  }

  /** Player colour, shown as a band on the sleeves. */
  setColor(hex: string) {
    this.cuff = Color3.FromHexString(hex);
    if (this.shown >= 0) this.buildArms(WEAPONS[this.shown].id);
    this.buildHands();
  }

  /** Gloved hands and sleeves holding the current gun (gun frame: +Z forward, origin at the grip). */
  private buildArms(id: string) {
    this.arms?.setEnabled(false);
    const key = `${id}|${this.cuff.toHexString()}`;
    const cached = this.armsCache.get(key);
    if (cached) { cached.setEnabled(true); this.arms = cached; return; }
    const sc = this.scene;
    const parts: Mesh[] = [];
    // right hand wrapped around the grip
    const rw = new Vector3(0.012, -0.075, -0.035);
    parts.push(box(sc, new Vector3(0, -0.045, 0.0), [0.058, 0.08, 0.075], GLOVE, -0.25));
    parts.push(box(sc, new Vector3(-0.024, -0.03, 0.03), [0.018, 0.022, 0.05], GLOVE)); // thumb
    parts.push(limb(sc, rw, new Vector3(0.1, -0.3, -0.38), 0.032, SLEEVE));
    const cuff = this.cuff.scale(0.75);
    parts.push(limb(sc, rw.add(new Vector3(0.004, -0.01, -0.012)), rw.add(new Vector3(0.01, -0.025, -0.03)), 0.035, cuff));
    const sup = SUPPORT[id];
    if (sup !== undefined) {
      const z = sup * muzzlePos(id)[2];
      if (sup === 0) {
        // pistol: support hand cupping the shooting hand
        const lw = new Vector3(-0.03, -0.08, -0.02);
        parts.push(box(sc, new Vector3(-0.028, -0.055, 0.01), [0.05, 0.065, 0.075], GLOVE, -0.25));
        parts.push(limb(sc, lw, new Vector3(-0.2, -0.3, -0.33), 0.032, SLEEVE));
        parts.push(limb(sc, lw.add(new Vector3(-0.004, -0.01, -0.01)), lw.add(new Vector3(-0.012, -0.025, -0.026)), 0.035, cuff));
      } else {
        // rifles: support hand under the handguard
        const y = bottomAt(id, z);
        const lw = new Vector3(-0.035, y - 0.04, z - 0.03);
        parts.push(box(sc, new Vector3(-0.01, y - 0.012, z), [0.055, 0.045, 0.08], GLOVE));
        parts.push(limb(sc, lw, new Vector3(-0.24, -0.3, z - 0.32), 0.032, SLEEVE));
        parts.push(limb(sc, lw.add(new Vector3(-0.008, -0.008, -0.01)), lw.add(new Vector3(-0.02, -0.02, -0.026)), 0.035, cuff));
      }
    }
    this.arms = this.finish(parts, this.holder);
    this.armsCache.set(key, this.arms);
  }

  /** Knife hand (left, origin at the knife grip) and grenade hand (right, origin at the grenade). */
  private buildHands() {
    this.knifeArm?.setEnabled(false);
    this.nadeArm?.setEnabled(false);
    const sc = this.scene;
    const cuff = this.cuff.scale(0.75);
    const c = this.cuff.toHexString();
    let k = this.handCache.get("knife|" + c);
    if (!k) {
      const w = new Vector3(0, -0.012, -0.06);
      k = this.finish([
        box(sc, new Vector3(0, -0.004, -0.012), [0.05, 0.07, 0.075], GLOVE),
        box(sc, new Vector3(0.022, 0.018, 0.008), [0.016, 0.02, 0.045], GLOVE), // thumb on the guard
        limb(sc, w, new Vector3(-0.08, -0.12, -0.4), 0.032, SLEEVE),
        limb(sc, w.add(new Vector3(-0.002, -0.004, -0.012)), w.add(new Vector3(-0.006, -0.01, -0.03)), 0.035, cuff),
      ], this.knifeNode);
      this.handCache.set("knife|" + c, k);
    }
    k.setEnabled(true);
    this.knifeArm = k;
    let n = this.handCache.get("nade|" + c);
    if (!n) {
      const w = new Vector3(0.01, -0.05, -0.065);
      n = this.finish([
        box(sc, new Vector3(0.012, -0.03, -0.022), [0.07, 0.06, 0.07], GLOVE, 0.3), // palm under and behind
        box(sc, new Vector3(-0.03, -0.005, 0.0), [0.022, 0.05, 0.055], GLOVE, 0.2), // fingers around the front
        box(sc, new Vector3(0.035, 0.012, -0.01), [0.018, 0.02, 0.05], GLOVE, -0.4), // thumb on the lever
        limb(sc, w, new Vector3(0.1, -0.28, -0.4), 0.032, SLEEVE),
        limb(sc, w.add(new Vector3(0.002, -0.006, -0.012)), w.add(new Vector3(0.006, -0.016, -0.03)), 0.035, cuff),
      ], this.nadeNode);
      this.handCache.set("nade|" + c, n);
    }
    n.setEnabled(true);
    this.nadeArm = n;
  }

  private finish(parts: Mesh[], parent: TransformNode): Mesh {
    const m = Mesh.MergeMeshes(parts, true, true)!;
    m.convertToFlatShadedMesh();
    m.material = this.weaponMat;
    m.parent = parent;
    m.renderingGroupId = 1;
    m.isPickable = false;
    return m;
  }

  /**
   * instant: skip the lower / raise animation. golden: gold variant (last rung of the ladder).
   * Called every frame; does nothing unless the weapon or its variant changes.
   */
  setWeapon(level: number, instant = false, golden = false) {
    if (level === this.level && golden === this.golden) return;
    const first = this.shown < 0;
    this.level = level;
    this.golden = golden;
    if (instant || first) { this.swap(); this.switchT = instant ? 1 : 0; return; }
    if (this.lowerT <= 0) this.lowerT = 0.0001; // lower the current gun, swap at the bottom (update)
  }

  /** The next weapon change is a level up: show the new gun off once it is raised. */
  present() {
    this.presentNext = true;
  }

  private swap() {
    const level = this.level;
    this.lowerT = 0;
    if (level === this.shown && this.golden === this.shownGolden) return;
    this.shown = level;
    this.shownGolden = this.golden;
    this.gun?.dispose();
    this.gun = this.golden
      ? buildWeaponMesh(this.scene, level, goldMaterial(this.scene), 1, true)
      : buildWeaponMesh(this.scene, level, this.weaponMat);
    this.gun.parent = this.holder;
    this.gun.renderingGroupId = 1;
    const id = WEAPONS[level].id;
    this.family = FAMILY[id] ?? "rifle";
    this.buildArms(id);
    this.hip = SUPPORT[id] === 0 ? HIP_PISTOL : HIP;
    const [mx, my, mz] = muzzlePos(id);
    this.muzzle.position.set(mx, my, mz + 0.02);
    // aim down sights: sight line on the camera axis, stock just in front of the eye
    const sight = sightInfo(id);
    this.ads.set(0, -sight.y, Math.max(0.3, -sight.zMin + 0.14));
    this.switchT = 0;
    this.reloadT = 0;
    this.slashT = 0;
    this.presentT = this.presentNext ? 0.0001 : 0;
    this.presentNext = false;
  }

  /** Quick knife attack (V): the gun swings aside while the left hand slashes with a knife. */
  quickStrike() {
    this.strikeT = 0.0001;
    this.presentT = 0;
  }

  /** The grenade leaves the hand (G released). */
  throwNade() {
    this.throwT = 0.0001;
    this.presentT = 0;
  }

  fire(recoil: number) {
    this.presentT = 0;
    if (WEAPONS[this.shown]?.melee) { this.slashT = 0.0001; this.slashDir = -this.slashDir; return; }
    const r = RECOIL[this.family];
    this.kick = Math.min(1.5, this.kick + 0.4 + recoil * 8);
    this.kickYaw = (Math.random() - 0.5) * 2 * r.yaw;
    this.kickRoll = (Math.random() - 0.5) * 2 * r.roll;
  }

  startReload(ms: number) {
    this.reloadDur = ms / 1000;
    this.reloadT = 0.0001;
    this.presentT = 0;
  }

  look(dx: number, dy: number) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00012));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY + dy * 0.00012));
  }

  update(dt: number, moving: boolean, onGround: boolean, aiming: boolean, hidden: boolean) {
    this.root.setEnabled(!hidden);
    this.time += dt;
    if (this.shownGolden) animateGold(this.scene, this.time);
    const w = WEAPONS[this.shown];
    const busy = this.reloadT > 0 || this.strikeT > 0 || this.throwT > 0 || this.nadeK > 0.05 || this.lowerT > 0;
    const target = aiming && !w?.melee && !busy ? 1 : 0;
    this.aim += (target - this.aim) * Math.min(1, dt * 14);

    if (moving && onGround) this.bobT += dt * 10;
    const bobAmt = (moving && onGround ? 1 : 0) * (1 - this.aim * 0.85);
    const bx = Math.sin(this.bobT) * 0.012 * bobAmt;
    const by = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt;

    const rc = RECOIL[this.family];
    this.kick *= Math.exp(-dt * rc.rec);
    this.swayX *= Math.exp(-dt * 8);
    this.swayY *= Math.exp(-dt * 8);
    this.switchT = Math.min(1, this.switchT + dt * 3.2);

    const pos = Vector3.LerpToRef(this.hip, this.ads, this.aim, this.pos);
    const side = 1 - this.aim * 0.7; // keep the sights lined up when aiming
    let rotX = -this.kick * rc.up;
    let rotY = this.kick * this.kickYaw * side;
    let rotZ = this.kick * this.kickRoll * side;
    let dy = 0;

    if (this.reloadT > 0) {
      this.reloadT += dt;
      const k = Math.min(1, this.reloadT / this.reloadDur);
      sample(RELOAD[this.family], k, pose);
      pos.x += pose[0]; dy += pose[1]; pos.z += pose[2];
      rotX += pose[3]; rotY += pose[4]; rotZ += pose[5];
      if (k >= 1) this.reloadT = 0;
    }
    if (this.slashT > 0) {
      this.slashT += dt;
      const k = Math.min(1, this.slashT / 0.36);
      sample(SLASH, k, pose);
      const s = this.slashDir;
      pos.x += pose[0] * s; dy += pose[1]; pos.z += pose[2];
      rotX += pose[3]; rotY += pose[4] * s; rotZ += pose[5] * s;
      if (k >= 1) this.slashT = 0;
    }
    if (this.presentT > 0) {
      this.presentT += dt;
      const k = Math.min(1, this.presentT / PRESENT_DUR);
      sample(PRESENT, k, pose);
      const a = 1 - this.aim;
      pos.x += pose[0] * a; dy += pose[1] * a; pos.z += pose[2] * a;
      rotX += pose[3] * a; rotY += pose[4] * a; rotZ += pose[5] * a;
      if (k >= 1) this.presentT = 0;
    }

    // quick knife: gun swung down and aside, knife hand across the view
    if (this.strikeT > 0) {
      this.strikeT += dt;
      const k = Math.min(1, this.strikeT / 0.42);
      const g = Math.sin(Math.min(1, k * 1.25) * Math.PI);
      pos.x += 0.05 * g; dy -= 0.12 * g; rotX += 0.3 * g; rotZ -= 0.45 * g; rotY -= 0.2 * g;
      sample(STRIKE, k, pose);
      this.knifeNode.position.set(pose[0], pose[1], pose[2]);
      this.knifeNode.rotation.set(pose[3], pose[4], pose[5]);
      if (!this.knifeNode.isEnabled()) this.knifeNode.setEnabled(true);
      if (k >= 1) { this.strikeT = 0; this.knifeNode.setEnabled(false); }
    }

    // grenade: gun lowered while the hand holds the grenade cocked, then the throw
    let gunDown = 0;
    if (this.throwT > 0) {
      this.throwT += dt;
      const k = Math.min(1, this.throwT / THROW_DUR);
      sample(THROW, k, pose);
      this.nadeMesh.setEnabled(k < THROW_RELEASE);
      gunDown = k < 0.55 ? 1 : 1 - (k - 0.55) / 0.45;
      this.nadeK = 0;
      if (k >= 1) { this.throwT = 0; this.nadeMesh.setEnabled(true); }
    } else {
      this.nadeK = Math.max(0, Math.min(1, this.nadeK + (this.nadeHeld ? dt * 5 : -dt * 6)));
      const u = this.nadeK * this.nadeK * (3 - 2 * this.nadeK);
      for (let j = 0; j < 6; j++) pose[j] = NADE_HIDDEN[j + 1] + (NADE_HOLD[j + 1] - NADE_HIDDEN[j + 1]) * u;
      pose[1] += Math.sin(this.time * 2) * 0.004 * u; // breathing while cocked
      gunDown = u;
    }
    const nadeOn = this.throwT > 0 || this.nadeK > 0;
    if (nadeOn) {
      this.nadeNode.position.set(pose[0] + bx, pose[1] + by, pose[2]);
      this.nadeNode.rotation.set(pose[3], pose[4], pose[5]);
    }
    if (nadeOn !== this.nadeNode.isEnabled()) this.nadeNode.setEnabled(nadeOn);

    // weapon change: lower the old gun, swap at the bottom, raise the new one
    if (this.lowerT > 0) {
      this.lowerT += dt;
      if (this.lowerT >= 0.14) this.swap();
    }
    const low = this.lowerT > 0 ? Math.min(1, this.lowerT / 0.14) : 0;
    const sw = Math.max(1 - this.switchT, low);
    dy -= sw * sw * 0.3;
    rotX += sw * 0.6;
    // grenade in hand: the gun drops out of view, rolled to the right
    dy -= gunDown * 0.5;
    pos.x += gunDown * 0.08;
    rotX += gunDown * 0.7;
    rotZ -= gunDown * 0.35;

    this.holder.position.set(
      pos.x + bx + this.swayX,
      pos.y + by + dy + this.swayY,
      pos.z - this.kick * rc.back,
    );
    this.holder.rotation.set(rotX, rotY, rotZ);
  }

  /** World position of the barrel tip. */
  muzzleWorld(): Vector3 {
    this.muzzle.computeWorldMatrix(true);
    return this.muzzle.getAbsolutePosition().clone();
  }
}
