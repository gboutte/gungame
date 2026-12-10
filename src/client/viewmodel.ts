// First-person weapon, drawn in its own rendering group so it never clips into walls.
import type { Scene } from "@babylonjs/core/scene";
import type { Camera } from "@babylonjs/core/Cameras/camera";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import { buildWeaponMesh, muzzlePos, sightInfo } from "./models";
import { WEAPONS } from "../shared/weapons";

const HIP = new Vector3(0.17, -0.17, 0.52);

export class ViewModel {
  private root: TransformNode;
  private holder: TransformNode;
  private gun: Mesh | null = null;
  private hand: Mesh;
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
  muzzle = new TransformNode("vmMuzzle");

  constructor(private scene: Scene, camera: Camera, private weaponMat: Material) {
    this.root = new TransformNode("vm", scene);
    this.root.parent = camera;
    this.holder = new TransformNode("vmh", scene);
    this.holder.parent = this.root;
    this.muzzle.parent = this.holder;

    const skin = new StandardMaterial("vmskin", scene);
    skin.diffuseColor = Color3.FromHexString("#f1c27d");
    skin.specularColor = Color3.Black();
    this.hand = CreateBox("hand", { width: 0.07, height: 0.08, depth: 0.1 }, scene);
    this.hand.material = skin;
    this.hand.parent = this.holder;
    this.hand.position.set(0.0, -0.07, -0.02);
    this.hand.renderingGroupId = 1;
    this.hand.isPickable = false;
  }

  setWeapon(level: number) {
    if (level === this.level) return;
    this.level = level;
    this.gun?.dispose();
    this.gun = buildWeaponMesh(this.scene, level, this.weaponMat);
    this.gun.parent = this.holder;
    this.gun.renderingGroupId = 1;
    const [mx, my, mz] = muzzlePos(WEAPONS[level].id);
    this.muzzle.position.set(mx, my, mz + 0.02);
    // aim down sights: sight line on the camera axis, stock just in front of the eye
    const sight = sightInfo(WEAPONS[level].id);
    this.ads.set(0, -sight.y, Math.max(0.3, -sight.zMin + 0.14));
    this.switchT = 0;
    this.reloadT = 0;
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

    const pos = Vector3.Lerp(HIP, this.ads, this.aim);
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
