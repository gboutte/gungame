// First-person weapon, drawn in its own rendering group so it never clips into walls.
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
import { bottomAt, buildWeaponMesh, muzzlePos, sightInfo } from "./models";
import { WEAPONS } from "../shared/weapons";

const HIP = new Vector3(0.17, -0.17, 0.52);
const HIP_PISTOL = new Vector3(0.15, -0.125, 0.42); // pistols sit higher so both hands show

// Where the support (left) hand goes, as a fraction of the muzzle distance. 0 = pistol two-hand grip.
const SUPPORT: Record<string, number> = {
  pistol: 0, revolver: 0, deagle: 0, smg: 0.62, shotgun: 0.5, ar: 0.5, burst: 0.62, lmg: 0.42, sniper: 0.42,
};
const GLOVE = Color3.FromHexString("#34302c");
const SLEEVE = Color3.FromHexString("#2a2c31");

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
  level = -1;
  private kick = 0;
  private swayX = 0;
  private swayY = 0;
  private bobT = 0;
  private switchT = 1;
  private reloadT = 0;
  private reloadDur = 0;
  private slashT = 0;
  aim = 0; // 0..1
  private ads = new Vector3(0, -0.105, 0.36);
  private hip = HIP;
  muzzle = new TransformNode("vmMuzzle");

  constructor(private scene: Scene, camera: Camera, private weaponMat: Material) {
    this.root = new TransformNode("vm", scene);
    this.root.parent = camera;
    this.holder = new TransformNode("vmh", scene);
    this.holder.parent = this.root;
    this.muzzle.parent = this.holder;
  }

  /** Player colour, shown as a band on the sleeves. */
  setColor(hex: string) {
    this.cuff = Color3.FromHexString(hex);
    if (this.level >= 0) this.buildArms(WEAPONS[this.level].id);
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
    const m = Mesh.MergeMeshes(parts, true, true)!;
    m.convertToFlatShadedMesh();
    m.material = this.weaponMat;
    m.parent = this.holder;
    m.renderingGroupId = 1;
    m.isPickable = false;
    this.armsCache.set(key, m);
    this.arms = m;
  }

  /** instant: skip the draw animation (quick knife attack). */
  setWeapon(level: number, instant = false) {
    if (level === this.level) return;
    this.level = level;
    this.gun?.dispose();
    this.gun = buildWeaponMesh(this.scene, level, this.weaponMat);
    this.gun.parent = this.holder;
    this.gun.renderingGroupId = 1;
    this.buildArms(WEAPONS[level].id);
    this.hip = SUPPORT[WEAPONS[level].id] === 0 ? HIP_PISTOL : HIP;
    const [mx, my, mz] = muzzlePos(WEAPONS[level].id);
    this.muzzle.position.set(mx, my, mz + 0.02);
    // aim down sights: sight line on the camera axis, stock just in front of the eye
    const sight = sightInfo(WEAPONS[level].id);
    this.ads.set(0, -sight.y, Math.max(0.3, -sight.zMin + 0.14));
    this.switchT = instant ? 1 : 0;
    this.reloadT = 0;
  }

  /** Quick knife attack (V): strike motion with the current weapon, no model rebuild. */
  quickStrike() {
    this.slashT = 0.001;
  }

  fire(recoil: number) {
    if (WEAPONS[this.level]?.melee) { this.slashT = 0.001; return; }
    this.kick = Math.min(1.5, this.kick + 0.4 + recoil * 8);
  }

  startReload(ms: number) {
    this.reloadDur = ms / 1000;
    this.reloadT = 0.0001;
  }

  look(dx: number, dy: number) {
    this.swayX = Math.max(-0.04, Math.min(0.04, this.swayX - dx * 0.00012));
    this.swayY = Math.max(-0.04, Math.min(0.04, this.swayY + dy * 0.00012));
  }

  update(dt: number, moving: boolean, onGround: boolean, aiming: boolean, hidden: boolean) {
    this.root.setEnabled(!hidden);
    const w = WEAPONS[this.level];
    const target = aiming && !w?.melee && this.reloadT <= 0 ? 1 : 0;
    this.aim += (target - this.aim) * Math.min(1, dt * 14);

    if (moving && onGround) this.bobT += dt * 10;
    const bobAmt = (moving && onGround ? 1 : 0) * (1 - this.aim * 0.85);
    const bx = Math.sin(this.bobT) * 0.012 * bobAmt;
    const by = -Math.abs(Math.cos(this.bobT)) * 0.012 * bobAmt;

    this.kick *= Math.exp(-dt * 14);
    this.swayX *= Math.exp(-dt * 8);
    this.swayY *= Math.exp(-dt * 8);
    this.switchT = Math.min(1, this.switchT + dt * 3);

    const pos = Vector3.Lerp(this.hip, this.ads, this.aim);
    let rotX = -this.kick * 0.12;
    let rotY = 0;
    let rotZ = 0;
    let dy = 0;

    if (this.reloadT > 0) {
      this.reloadT += dt;
      const k = Math.min(1, this.reloadT / this.reloadDur);
      const s = Math.sin(k * Math.PI);
      rotX += s * 0.6;
      rotZ += s * 0.4;
      dy -= s * 0.08;
      if (k >= 1) this.reloadT = 0;
    }
    if (this.slashT > 0) {
      this.slashT += dt;
      const k = Math.min(1, this.slashT / 0.25);
      const s = Math.sin(k * Math.PI);
      rotY -= s * 0.9;
      rotX += s * 0.5;
      pos.x -= s * 0.12;
      pos.z += s * 0.12;
      if (k >= 1) this.slashT = 0;
    }
    const sw = 1 - this.switchT;
    dy -= sw * sw * 0.3;
    rotX += sw * 0.6;

    this.holder.position.set(
      pos.x + bx + this.swayX,
      pos.y + by + dy + this.swayY,
      pos.z - this.kick * 0.05,
    );
    this.holder.rotation.set(rotX, rotY, rotZ);
  }

  /** World position of the barrel tip. */
  muzzleWorld(): Vector3 {
    this.muzzle.computeWorldMatrix(true);
    return this.muzzle.getAbsolutePosition().clone();
  }
}
