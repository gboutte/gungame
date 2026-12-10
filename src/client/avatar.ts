// Remote player: animated low-poly soldier (Quaternius "Toon Shooter Game Kit", CC0) tinted with the
// player's colour, holding the current gun model, with a name tag.
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { buildWeaponMesh, muzzlePos } from "./models";
import { WEAPONS } from "../shared/weapons";
import { PLAYER_COLORS, HEAD_TOP, CROUCH_DROP } from "../shared/constants";
import soldierUrl from "./assets/characters/soldier.glb?url";

export interface Sample { t: number; x: number; y: number; z: number; yaw: number; pitch: number }

// ----------------------------------------------------------------- shared character asset
let containerP: Promise<AssetContainer> | null = null;
let containerScene: Scene | null = null;
/** Starts loading the character model (once per scene). */
export function preloadCharacters(scene: Scene): Promise<AssetContainer> {
  // A new game is a new scene (and engine): what was loaded for the previous one died with it.
  if (containerScene !== scene) { containerScene = scene; containerP = null; tintCache.clear(); }
  // The glTF loader (and the PBR material it brings) is a separate chunk, fetched in the background.
  containerP ??= import("@babylonjs/loaders/glTF/2.0")
    .then(() => LoadAssetContainerAsync(soldierUrl, scene, { pluginExtension: ".glb" }))
    .then((c) => {
      // matte look, consistent with the rest of the game
      for (const m of c.materials) if (isPbr(m)) { m.metallic = 0; m.roughness = 0.9; }
      return c;
    });
  return containerP;
}

// Model height (top of the head) is scaled to the head hitbox top.
let fit: { scale: number; minY: number } | null = null;
const MODEL_SCALE_TARGET = HEAD_TOP - 0.02;
// Held gun: follows the right hand's position but points where the player aims (yaw + pitch),
// so it reads well whatever the animation does with the wrist.
export const GUN_SIZE = 1.3; // a bit chunkier than real size, to match the toon proportions
const GUN_OFFSET = new Vector3(-0.02, 0.03, 0.04); // grip relative to the hand bone, in the player's frame

interface PbrLike extends Material { metallic: number; roughness: number; albedoColor: Color3 }
const isPbr = (m: Material): m is PbrLike => "albedoColor" in m;

const AXIS_X = Vector3.Right();
const TMP_Q = new Quaternion();

const tintCache = new Map<string, Material>();
function tinted(base: Material, hex: string): Material {
  const key = base.uniqueId + hex;
  let m = tintCache.get(key);
  if (!m) {
    m = base.clone(base.name + hex)!;
    const c = Color3.FromHexString(hex).toLinearSpace();
    if (isPbr(m)) m.albedoColor = c.scale(0.8);
    else if (m instanceof StandardMaterial) m.diffuseColor = c;
    tintCache.set(key, m);
  }
  return m;
}

type Anim = "Idle" | "Idle_Shoot" | "Run_Gun" | "Run_Shoot" | "Jump_Idle" | "Death" | "HitReact";

export class Avatar {
  root: TransformNode;
  private model: TransformNode | null = null;
  private meshes: AbstractMesh[] = [];
  private anims = new Map<string, AnimationGroup>();
  private current: AnimationGroup | null = null;
  private hand: TransformNode | null = null;
  private torso: TransformNode | null = null;
  private afterAnim: Observer<Scene> | null = null;
  private weapon: Mesh | null = null;
  private weaponLevel = -1;
  private tag: Mesh;
  private tagTex: DynamicTexture;
  private deathT = -1;
  private shootT = 0;
  private pitch = 0;
  private disposed = false;
  samples: Sample[] = [];
  muzzle: TransformNode;

  constructor(private scene: Scene, public id: string, name: string, colorIdx: number, private weaponMat: Material, private shadows?: ShadowGenerator) {
    const color = PLAYER_COLORS[colorIdx % PLAYER_COLORS.length];
    this.root = new TransformNode("p_" + id, scene);
    this.muzzle = new TransformNode("muzzle", scene);
    this.muzzle.parent = this.root;
    this.muzzle.position.set(0.2, 1.3, 0.8);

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
    this.buildCrown(); // hidden; shown when this player leads ("leader hunt")

    preloadCharacters(scene).then((c) => { if (!this.disposed) this.build(c, color); });
  }

  private build(c: AssetContainer, color: string) {
    const inst = c.instantiateModelsToScene((n) => `${this.id}_${n}`, false, { doNotInstantiate: true });
    const model = new TransformNode("model", this.scene);
    for (const n of inst.rootNodes) n.parent = model;
    this.model = model;

    // Scale to the hitbox height, feet on the ground. Measured once, at the origin with fresh world
    // matrices: measuring under the player's root gave a different size depending on where they stood.
    if (!fit) {
      model.computeWorldMatrix(true);
      for (const n of model.getDescendants(false)) (n as TransformNode).computeWorldMatrix?.(true);
      const { min, max } = model.getHierarchyBoundingVectors(true);
      fit = { scale: MODEL_SCALE_TARGET / (max.y - min.y), minY: min.y };
    }
    model.scaling.setAll(fit.scale);
    model.position.y = -fit.minY * fit.scale;
    model.parent = this.root;

    for (const m of model.getChildMeshes(false)) {
      m.isPickable = false;
      if (m.material?.name === "Character_Main") m.material = tinted(m.material, color);
      this.shadows?.addShadowCaster(m, false);
      this.meshes.push(m);
    }
    for (const g of inst.animationGroups) { g.stop(); this.anims.set(g.name.replace(`${this.id}_`, ""), g); }
    const nodes = model.getChildTransformNodes(false);
    this.hand = nodes.find((n) => n.name.endsWith("Index1.R")) ?? null;
    this.torso = nodes.find((n) => n.name.endsWith("Torso")) ?? null;
    // aim pitch: bend the torso after the animation pose is applied
    this.afterAnim = this.scene.onAfterAnimationsObservable.add(() => this.applyPitch());
    this.play("Idle");
    if (this.weaponLevel >= 0) { const l = this.weaponLevel; this.weaponLevel = -1; this.setWeapon(l); }
  }

  private inv = new Matrix();
  private tmp = new Vector3();

  private applyPitch() {
    const t = this.torso;
    if (!t || this.deathT >= 0) return;
    t.rotationQuaternion ??= Quaternion.FromEulerVector(t.rotation);
    t.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_X, this.pitch * 0.6, TMP_Q));
    // gun at the hand, aimed along the view
    if (this.weapon && this.hand) {
      this.hand.computeWorldMatrix(true);
      this.root.computeWorldMatrix(true).invertToRef(this.inv);
      Vector3.TransformCoordinatesToRef(this.hand.getAbsolutePosition(), this.inv, this.tmp);
      this.weapon.position.copyFrom(this.tmp).addInPlace(GUN_OFFSET);
      this.weapon.rotation.x = this.pitch;
    }
  }

  private play(name: Anim, loop = true) {
    const g = this.anims.get(name);
    if (!g || g === this.current) return;
    this.current?.stop();
    g.start(loop, 1, g.from, g.to, false);
    this.current = g;
  }

  private leader = false;
  private crown?: Mesh;

  private buildCrown() {
    {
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
      this.crown.setEnabled(false);
    }
  }

  /** "Leader hunt": crown + name tag drawn on top of everything (seen through walls). */
  setLeader(on: boolean) {
    if (on === this.leader) return;
    this.leader = on;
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
    if (!this.hand) return; // applied once the model is loaded
    if (this.weapon) { this.shadows?.removeShadowCaster(this.weapon); this.weapon.dispose(); }
    const w = buildWeaponMesh(this.scene, level, this.weaponMat, GUN_SIZE);
    w.parent = this.root;
    this.weapon = w;
    this.shadows?.addShadowCaster(w, false);
    const [mx, my, mz] = muzzlePos(WEAPONS[level].id);
    this.muzzle.parent = w;
    this.muzzle.position.set(mx * GUN_SIZE, my * GUN_SIZE, mz * GUN_SIZE);
  }

  setTagVisible(on: boolean) { this.tag.isVisible = on; }

  /** Hidden until the next update with alive = true (spectators, killcam). */
  hide() {
    this.deathT = 99;
    this.root.setEnabled(false);
  }
  /** Remote player fired: short shooting pose. */
  fired() { this.shootT = 0.25; }

  /** Interpolated pose update. */
  update(dt: number, s: Sample, moving: boolean, alive: boolean, prot: boolean, crouch = false) {
    this.root.position.set(s.x, s.y, s.z);
    // Crouch: squash the model so the head matches the lowered hitbox (the kit has no crouch animation).
    if (this.model && fit) {
      const target = fit.scale * (crouch && alive ? (HEAD_TOP - CROUCH_DROP) / HEAD_TOP : 1);
      const sy = this.model.scaling.y + (target - this.model.scaling.y) * Math.min(1, dt * 14);
      this.model.scaling.y = sy;
      this.model.position.y = -fit.minY * sy;
    }
    this.root.rotation.y = s.yaw;
    this.pitch = s.pitch;
    this.shootT = Math.max(0, this.shootT - dt);

    if (!alive) {
      if (this.deathT < 0) { this.deathT = 0; this.play("Death", false); this.tag.isVisible = false; }
      this.deathT += dt;
      this.root.setEnabled(this.deathT < 2.5);
    } else {
      if (this.deathT >= 0) { this.deathT = -1; this.tag.isVisible = true; this.root.setEnabled(true); }
      const shooting = this.shootT > 0;
      this.play(moving ? (shooting ? "Run_Shoot" : "Run_Gun") : "Idle_Shoot");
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
    this.disposed = true;
    if (this.afterAnim) this.scene.onAfterAnimationsObservable.remove(this.afterAnim);
    for (const g of this.anims.values()) g.dispose();
    this.weapon?.dispose();
    this.tag.material?.dispose();
    if (this.crown) { (this.crown.material as StandardMaterial | null)?.diffuseTexture?.dispose(); this.crown.material?.dispose(); this.crown.dispose(); }
    this.tagTex.dispose();
    this.root.dispose();
  }
}
