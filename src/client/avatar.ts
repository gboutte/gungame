// Remote player: low-poly body, name tag, weapon, simple walk & death animation.
import { HEAD_TOP, CROUCH_DROP } from "../shared/constants";
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { Material } from "@babylonjs/core/Materials/material";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import { buildWeaponMesh } from "./models";
import { PLAYER_COLORS } from "../shared/constants";

export interface Sample { t: number; x: number; y: number; z: number; yaw: number; pitch: number }

const matCache = new Map<string, StandardMaterial>();
function mat(scene: Scene, hex: string): StandardMaterial {
  let m = matCache.get(hex);
  if (!m) {
    m = new StandardMaterial("pm" + hex, scene);
    m.diffuseColor = Color3.FromHexString(hex);
    m.specularColor = new Color3(0.05, 0.05, 0.05);
    matCache.set(hex, m);
  }
  return m;
}

export class Avatar {
  root: TransformNode;
  private body: TransformNode;
  private head: Mesh;
  private legL: TransformNode;
  private legR: TransformNode;
  private armPivot: TransformNode;
  private weapon: Mesh | null = null;
  private weaponLevel = -1;
  private tag: Mesh;
  private tagTex: DynamicTexture;
  private walkPhase = 0;
  private deathT = -1;
  samples: Sample[] = [];
  muzzle: TransformNode;
  private meshes: Mesh[] = [];

  constructor(private scene: Scene, public id: string, name: string, colorIdx: number, private weaponMat: Material, private shadows?: ShadowGenerator) {
    const color = PLAYER_COLORS[colorIdx % PLAYER_COLORS.length];
    const main = mat(scene, color);
    const dark = mat(scene, "#2a2d36");
    const skin = mat(scene, "#f1c27d");

    this.root = new TransformNode("p_" + id, scene);
    this.body = new TransformNode("body", scene);
    this.body.parent = this.root;

    const box = (n: string, w: number, h: number, d: number, m: StandardMaterial, parent: TransformNode, x: number, y: number, z: number) => {
      const b = CreateBox(n, { width: w, height: h, depth: d }, scene);
      b.material = m; b.parent = parent; b.position.set(x, y, z); b.isPickable = false;
      this.meshes.push(b);
      return b;
    };

    // legs pivot at the hip
    this.legL = new TransformNode("legL", scene); this.legL.parent = this.body; this.legL.position.set(-0.14, 0.8, 0);
    this.legR = new TransformNode("legR", scene); this.legR.parent = this.body; this.legR.position.set(0.14, 0.8, 0);
    box("ll", 0.22, 0.8, 0.24, dark, this.legL, 0, -0.4, 0);
    box("lr", 0.22, 0.8, 0.24, dark, this.legR, 0, -0.4, 0);
    box("torso", 0.6, 0.66, 0.34, main, this.body, 0, 1.13, 0);
    box("belt", 0.62, 0.08, 0.36, dark, this.body, 0, 0.82, 0);
    this.head = box("head", 0.4, 0.4, 0.4, skin, this.body, 0, 1.65, 0);
    box("hair", 0.42, 0.12, 0.42, main, this.head, 0, 0.18, -0.02);
    box("visor", 0.3, 0.08, 0.05, dark, this.head, 0, 0.04, 0.2);

    this.armPivot = new TransformNode("arms", scene);
    this.armPivot.parent = this.body;
    this.armPivot.position.set(0, 1.38, 0);
    box("armR", 0.16, 0.16, 0.5, main, this.armPivot, 0.22, -0.08, 0.22);
    box("armL", 0.16, 0.16, 0.5, main, this.armPivot, -0.12, -0.1, 0.3);
    this.muzzle = new TransformNode("muzzle", scene);
    this.muzzle.parent = this.armPivot;
    this.muzzle.position.set(0.1, -0.05, 1.1);

    // name tag
    this.tagTex = new DynamicTexture("tag", { width: 512, height: 96 }, scene, false);
    this.tagTex.hasAlpha = true;
    const tagMat = new StandardMaterial("tagm", scene);
    tagMat.diffuseTexture = this.tagTex;
    tagMat.emissiveColor = new Color3(1, 1, 1);
    tagMat.disableLighting = true;
    tagMat.useAlphaFromDiffuseTexture = true;
    tagMat.backFaceCulling = false;
    this.tag = CreatePlane("tagp", { width: 1.6, height: 0.3 }, scene);
    this.tag.material = tagMat;
    this.tag.parent = this.root;
    this.tag.position.y = 2.25;
    this.tag.billboardMode = Mesh.BILLBOARDMODE_ALL;
    this.tag.isPickable = false;
    this.setName(name, color);

    for (const m of this.meshes) shadows?.addShadowCaster(m, false);
  }

  private leader = false;
  private crown?: Mesh;

  /** "Leader hunt": crown + name tag drawn on top of everything (seen through walls). */
  setLeader(on: boolean) {
    if (on === this.leader) return;
    this.leader = on;
    if (on && !this.crown) {
      const tex = new DynamicTexture("crown", { width: 256, height: 128 }, this.scene, false);
      tex.hasAlpha = true;
      const ctx = tex.getContext() as CanvasRenderingContext2D;
      ctx.font = "bold 70px system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("👑", 128, 54);
      ctx.font = "bold 30px system-ui, sans-serif";
      ctx.lineWidth = 6;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText("LEADER", 128, 108);
      ctx.fillStyle = "#ffb547";
      ctx.fillText("LEADER", 128, 108);
      tex.update();
      const mat = new StandardMaterial("crownm", this.scene);
      mat.diffuseTexture = tex;
      mat.emissiveColor = new Color3(1, 1, 1);
      mat.disableLighting = true;
      mat.useAlphaFromDiffuseTexture = true;
      mat.backFaceCulling = false;
      mat.fogEnabled = false;
      this.crown = CreatePlane("crownp", { width: 0.9, height: 0.45 }, this.scene);
      this.crown.material = mat;
      this.crown.parent = this.root;
      this.crown.position.y = 2.7;
      this.crown.billboardMode = Mesh.BILLBOARDMODE_ALL;
      this.crown.isPickable = false;
      this.crown.renderingGroupId = 2;
    }
    if (this.crown) this.crown.setEnabled(on);
    this.tag.renderingGroupId = on ? 2 : 0;
    (this.tag.material as StandardMaterial).fogEnabled = !on;
  }

  setName(name: string, color: string) {
    const ctx = this.tagTex.getContext() as CanvasRenderingContext2D;
    ctx.clearRect(0, 0, 512, 96);
    ctx.font = "bold 52px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.lineWidth = 10;
    ctx.strokeStyle = "rgba(0,0,0,0.75)";
    ctx.strokeText(name, 256, 50);
    ctx.fillStyle = color;
    ctx.fillText(name, 256, 50);
    this.tagTex.update();
  }

  setWeapon(level: number) {
    if (level === this.weaponLevel) return;
    this.weaponLevel = level;
    if (this.weapon) { this.shadows?.removeShadowCaster(this.weapon); this.weapon.dispose(); }
    this.weapon = buildWeaponMesh(this.scene, level, this.weaponMat, 1.4);
    this.weapon.parent = this.armPivot;
    this.weapon.position.set(0.18, -0.12, 0.45);
    this.shadows?.addShadowCaster(this.weapon, false);
  }

  setTagVisible(on: boolean) { this.tag.isVisible = on; }

  /** Hidden until the next update with alive = true (spectators, killcam). */
  hide() {
    this.deathT = 99;
    this.root.setEnabled(false);
  }

  /** Interpolated pose update. */
  update(dt: number, s: Sample, moving: boolean, alive: boolean, prot: boolean, crouch = false) {
    this.root.position.set(s.x, s.y, s.z);
    // Crouch: squash the body so the head matches the lowered hitbox (placeholder, the DA may replace it).
    const sy = crouch && alive ? (HEAD_TOP - CROUCH_DROP) / HEAD_TOP : 1;
    this.body.scaling.y += (sy - this.body.scaling.y) * Math.min(1, dt * 14);
    this.root.rotation.y = s.yaw;
    this.armPivot.rotation.x = s.pitch;
    this.head.rotation.x = s.pitch * 0.6;

    if (moving && alive) {
      this.walkPhase += dt * 11;
      const a = Math.sin(this.walkPhase) * 0.7;
      this.legL.rotation.x = a;
      this.legR.rotation.x = -a;
    } else {
      this.legL.rotation.x *= 0.8;
      this.legR.rotation.x *= 0.8;
    }

    if (!alive) {
      if (this.deathT < 0) this.deathT = 0;
      this.deathT += dt;
      const k = Math.min(1, this.deathT / 0.35);
      this.body.rotation.x = -k * Math.PI / 2;
      this.body.position.y = -k * 0.15;
      this.tag.isVisible = false;
      this.root.setEnabled(this.deathT < 2.5);
    } else {
      if (this.deathT >= 0) {
        this.deathT = -1;
        this.body.rotation.x = 0;
        this.body.position.y = 0;
        this.tag.isVisible = true;
        this.root.setEnabled(true);
      }
    }

    if (this.crown) {
      this.crown.isVisible = alive;
      // keep it readable from far away: grows with the distance to the camera
      const cam = this.scene.activeCamera;
      if (cam && this.leader) {
        const d = Math.hypot(cam.globalPosition.x - s.x, cam.globalPosition.z - s.z);
        const k = Math.max(1, d / 7);
        this.crown.scaling.setAll(k);
        this.crown.position.y = 2.5 + 0.25 * k;
      }
    }
    const shieldOn = prot && alive;
    for (const m of this.meshes) {
      if (shieldOn) m.visibility = 0.55 + Math.sin(performance.now() / 80) * 0.2;
      else if (m.visibility !== 1) m.visibility = 1;
    }
  }

  dispose() {
    this.weapon?.dispose();
    this.tag.material?.dispose();
    if (this.crown) { (this.crown.material as StandardMaterial | null)?.diffuseTexture?.dispose(); this.crown.material?.dispose(); this.crown.dispose(); }
    this.tagTex.dispose();
    this.root.dispose();
  }
}
