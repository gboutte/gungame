// Remote player: animated low-poly character (Quaternius "Toon Shooter Game Kit", CC0: soldier, enemy,
// hazmat; plus "Bastien" and "Théophile", models with their own skeleton that borrow the kit's clips, see retarget.ts)
// tinted with the player's colour, holding the current gun model, with a name tag.
//
// Animation is a small weighted blend of the kit's clips, cross-faded per frame:
//   idle   = Idle (breathing) mixed with a frozen frame of Idle_Shoot (arm raised: gun at the ready),
//            started at a random phase and speed per player so a group never moves in sync
//   shoot  = Idle_Shoot / Run_Shoot
//   walk   = Run_Gun, playback rate following the real ground speed
//   sprint = Run (arms pumping, gun carried low), faster, torso leaning forward
//   crouch = a frozen frame of Duck (bent legs), mixed with Walk when moving
// Speed and sprint are derived here from the interpolated positions (sprint is not synced).
import type { Scene } from "@babylonjs/core/scene";
import { Mesh } from "@babylonjs/core/Meshes/mesh";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import type { InstancedMesh } from "@babylonjs/core/Meshes/instancedMesh";
import "@babylonjs/core/Meshes/instancedMesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { CreatePlane } from "@babylonjs/core/Meshes/Builders/planeBuilder";
import { CreateSphere } from "@babylonjs/core/Meshes/Builders/sphereBuilder";
import { CreateCylinder } from "@babylonjs/core/Meshes/Builders/cylinderBuilder";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { DynamicTexture } from "@babylonjs/core/Materials/Textures/dynamicTexture";
import { Texture } from "@babylonjs/core/Materials/Textures/texture";
import { FresnelParameters } from "@babylonjs/core/Materials/fresnelParameters";
import { Color3, Color4 } from "@babylonjs/core/Maths/math.color";
import { Matrix, Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { Material } from "@babylonjs/core/Materials/material";
import type { AnimationGroup } from "@babylonjs/core/Animations/animationGroup";
import type { AssetContainer } from "@babylonjs/core/assetContainer";
import type { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type { Observer } from "@babylonjs/core/Misc/observable";
import { LoadAssetContainerAsync } from "@babylonjs/core/Loading/sceneLoader";
import { buildWeaponMesh, muzzlePos } from "./models";
import { weldCharacter } from "./avatarMerge";
import { WEAPONS } from "../shared/weapons";
import { DEFAULT_MOVE } from "../shared/movement";
import { PLAYER_COLORS, HEAD_TOP, CROUCH_DROP } from "../shared/constants";
import soldierUrl from "./assets/characters/soldier.glb?url";
import enemyUrl from "./assets/characters/enemy.glb?url";
import hazmatUrl from "./assets/characters/hazmat.glb?url";
import bastienUrl from "./assets/characters/bastien.glb?url";
import theophileUrl from "./assets/characters/theophile.glb?url";

export interface Sample { t: number; x: number; y: number; z: number; yaw: number; pitch: number }

// ----------------------------------------------------------------- shared character assets
// Three outfits of the kit, same skeleton and clips; the part named here takes the player's colour.
// A player's outfit is an index in this list (`Player.outfit`, OUTFIT_COUNT entries).
// `retarget`: a model with its own skeleton and no clips, which borrows the kit's (see retarget.ts).
export const KINDS: { url: string; main: string; retarget?: boolean }[] = [
  { url: soldierUrl, main: "Character_Main" },
  { url: enemyUrl, main: "Enemy_Red" },
  { url: hazmatUrl, main: "Hazmat_Main" },
  { url: bastienUrl, main: "Bastien_Main", retarget: true },
  { url: theophileUrl, main: "Theophile_Main", retarget: true },
];

/** `frames`: on a retargeted model, what turns a rotation written for a kit bone into one for its bone. */
export interface Kit { c: AssetContainer; scale: number; minY: number; frames?: Map<string, Quaternion> }

/** Gives a model with its own skeleton the clips of the kit (`kit`: a container of one of the kit's outfits). */
export function borrowClips(kit: AssetContainer, own: AssetContainer): Promise<Map<string, Quaternion>> {
  return import("./retarget").then((m) => m.retargetClips(kit, own));
}
let kits: Promise<Kit>[] = [];
let kitScene: Scene | null = null;
// Model height (top of the head) is scaled to the head hitbox top.
const MODEL_SCALE_TARGET = HEAD_TOP - 0.02;

function loadKits(scene: Scene): Promise<Kit>[] {
  // A new game is a new scene (and engine): what was loaded for the previous one died with it.
  if (kitScene !== scene) { kitScene = scene; kits = []; tintCache.clear(); shared = null; }
  if (kits.length) return kits;
  // The glTF loader (and the PBR material it brings) is a separate chunk, fetched in the background.
  const loader = import("@babylonjs/loaders/glTF/2.0");
  kits = KINDS.map((k) => loader
    .then(() => LoadAssetContainerAsync(k.url, scene, { pluginExtension: ".glb" }))
    .then((c) => {
      // matte look, consistent with the rest of the game
      for (const m of c.materials) if (isPbr(m)) { m.metallic = 0; m.roughness = 0.9; }
      // one piece per colour in the kit: welded into two meshes (2 draw calls a player instead of up to 10)
      if (!k.retarget) weldCharacter(c, k.main);
      // Scale to the hitbox height, feet on the ground. Measured once, at the origin in the bind pose.
      const root = c.meshes[0];
      root.computeWorldMatrix(true);
      for (const n of root.getDescendants(false)) (n as TransformNode).computeWorldMatrix?.(true);
      const { min, max } = root.getHierarchyBoundingVectors(true);
      return { c, scale: MODEL_SCALE_TARGET / (max.y - min.y), minY: min.y } as Kit;
    }));
  KINDS.forEach((k, i) => {
    if (k.retarget) kits[i] = Promise.all([kits[i], kits[0]]).then(([own, kit]) => borrowClips(kit.c, own.c).then((frames) => ({ ...own, frames })));
  });
  return kits;
}

/** The outfits (in `Player.outfit` order), with the material that takes the player's colour and the fit
 * that puts the head at the hitbox top and the feet on the ground. */
export function characterKits(scene: Scene): Promise<(Kit & { main: string })[]> {
  return Promise.all(loadKits(scene)).then((ks) => ks.map((k, i) => ({ ...k, main: KINDS[i].main })));
}

/**
 * Starts loading the character models (once per scene). Resolves with the soldier's container.
 * `shadows`: the game's shadow generator; with it, the shaders of every model are compiled as soon as it is
 * loaded (see `warm`), not when the first opponent comes into view.
 */
export function preloadCharacters(scene: Scene, shadows?: ShadowGenerator): Promise<AssetContainer> {
  getShared(scene);
  const ks = loadKits(scene);
  if (shadows) for (const k of ks) void k.then((kit) => warm(scene, kit, shadows)).catch(() => undefined);
  return ks[0].then((k) => k.c);
}

/**
 * Compiles what a character needs to be drawn (its skinned material, and the skinned depth shader of the
 * shadows) on a copy that is never shown. The tinted copies of the materials made for each player share
 * these programs: the first enemy on screen no longer costs a compilation in the middle of the match (a
 * hitch, or a player invisible for a few frames).
 * The copy stays in the scene, disabled: the engine frees a program with the last mesh that used it.
 */
async function warm(scene: Scene, k: Kit, shadows: ShadowGenerator) {
  if (scene.isDisposed) return;
  const inst = k.c.instantiateModelsToScene((n) => `warm_${n}`, false, { doNotInstantiate: true });
  for (const g of inst.animationGroups) g.dispose();
  const meshes: AbstractMesh[] = [];
  for (const n of inst.rootNodes) for (const m of n.getChildMeshes(false)) if (m.material && m.getTotalVertices() > 0) meshes.push(m);
  for (const m of meshes) { m.isVisible = false; m.isPickable = false; shadows.addShadowCaster(m, false); }
  try {
    await Promise.all(meshes.map((m) => m.material!.forceCompilationAsync(m)));
    // Not `shadows.forceCompilationAsync`: it walks every caster of the game and fails on those without
    // sub-meshes. `isReady` starts the compilation of the depth shader for one sub-mesh; asked until it is.
    const subs = meshes.flatMap((m) => m.subMeshes ?? []);
    for (let i = 0; i < 600 && !scene.isDisposed && !subs.every((sm) => shadows.isReady(sm, false, false)); i++) {
      await new Promise((r) => setTimeout(r, 16));
    }
  } catch { /* compiled at first use, as before */ }
  if (scene.isDisposed) return;
  for (const m of meshes) shadows.removeShadowCaster(m, false);
  for (const n of inst.rootNodes) n.setEnabled(false);
}

// Held gun: follows the right hand's position but points where the player aims (yaw + pitch),
// so it reads well whatever the animation does with the wrist.
export const GUN_SIZE = 1.3; // a bit chunkier than real size, to match the toon proportions
// Per weapon: grip offset from the hand bone in the player's frame (x right, y up, z forward), and how
// high the idle pose raises the arm (0 = gun at the hip, 1 = arm stretched, Idle_Shoot).
// Small weapons are drawn bigger (scale) so they still show out of the toon fist.
interface Hold { x: number; y: number; z: number; raise: number; scale: number }
const HOLD_PISTOL: Hold = { x: -0.02, y: 0.06, z: 0.1, raise: 0.75, scale: 1.4 };
const HOLD_RIFLE: Hold = { x: -0.03, y: 0.04, z: 0.02, raise: 0.55, scale: 1 };
const HOLD: Record<string, Hold> = {
  pistol: HOLD_PISTOL, revolver: HOLD_PISTOL, deagle: HOLD_PISTOL,
  knife: { x: -0.02, y: 0.05, z: 0.06, raise: 0.35, scale: 1.3 },
};
const holdOf = (level: number) => HOLD[WEAPONS[level]?.id] ?? HOLD_RIFLE;

const CROUCH_BACK = 0.16; // m, the crouched model steps back to centre its head on the hitbox
const CROUCH_FRAME = 0.42; // fraction of the Duck clip used as the crouch pose (head under the crouch hitbox)
const SPRINT_ON = 1.17, SPRINT_OFF = 1.08; // × walk speed, with hysteresis
const SPRINT_LEAN = 0.32; // rad, extra torso bend while sprinting
const FADE = 7; // cross-fade speed (weight per second)

interface PbrLike extends Material { metallic: number; roughness: number; albedoColor: Color3 }
const isPbr = (m: Material): m is PbrLike => "albedoColor" in m;

const AXIS_X = Vector3.Right();
const TMP_Q = new Quaternion();

/** Gives an outfit's main material a player colour. */
export function applyTint(m: Material, hex: string) {
  const c = Color3.FromHexString(hex).toLinearSpace();
  if (isPbr(m)) m.albedoColor = c.scale(0.8);
  else if (m instanceof StandardMaterial) m.diffuseColor = c;
}

const tintCache = new Map<string, Material>();
function tinted(base: Material, hex: string): Material {
  const key = base.uniqueId + hex;
  let m = tintCache.get(key);
  if (!m) {
    m = base.clone(base.name + hex)!;
    applyTint(m, hex);
    tintCache.set(key, m);
  }
  return m;
}

// ----------------------------------------------------------------- shared shield bubble + crown
// Built once per scene; each avatar gets an instance of the bubble (one draw call for all of them,
// tinted per instance) and a clone of the crown (shared geometry and material).
interface Shared { bubble: Mesh; bubbleMat: StandardMaterial; hexTex: DynamicTexture; crown: Mesh; bars: Mesh[] }
let shared: Shared | null = null;
function getShared(scene: Scene): Shared {
  if (kitScene !== scene) loadKits(scene);
  if (shared) return shared;
  // Shield: low-poly faceted shell, additive, honeycomb lines scrolling upwards, bright rim, clear centre
  // (the player behind it and the hitbox stay readable).
  const hexTex = new DynamicTexture("hexTex", { width: 256, height: 256 }, scene, true);
  {
    const ctx = hexTex.getContext() as CanvasRenderingContext2D;
    ctx.fillStyle = "#0b0b0b"; ctx.fillRect(0, 0, 256, 256); // faint fill between the lines
    const r = 256 / 6 / Math.sqrt(3) * 1.0; // 3 hex columns per tile, seamless
    const w = r * Math.sqrt(3), hh = r * 1.5;
    ctx.strokeStyle = "#b0b0b0"; ctx.lineWidth = 4; ctx.lineJoin = "round";
    for (let row = -1; row * hh < 256 + hh; row++) for (let col = -1; col * w < 256 + w; col++) {
      const cx = col * w + (row & 1 ? w / 2 : 0), cy = row * hh;
      ctx.beginPath();
      for (let k = 0; k < 6; k++) { const a = Math.PI / 6 + (k * Math.PI) / 3; ctx.lineTo(cx + Math.cos(a) * r * 0.92, cy + Math.sin(a) * r * 0.92); }
      ctx.closePath(); ctx.stroke();
    }
    hexTex.update();
  }
  hexTex.wrapU = hexTex.wrapV = Texture.WRAP_ADDRESSMODE;
  hexTex.uScale = 3; hexTex.vScale = 2;
  const mat = new StandardMaterial("shieldMat", scene);
  mat.disableLighting = true;
  // colour = the instance's (player colour), alpha = honeycomb lines × rim: clear in the middle
  mat.diffuseColor = Color3.Black();
  mat.emissiveColor = Color3.White(); // unlit: emissive × instance colour
  mat.specularColor = Color3.Black();
  mat.opacityTexture = hexTex;
  hexTex.getAlphaFromRGB = true;
  mat.opacityFresnelParameters = new FresnelParameters({ bias: 0, power: 3.5, leftColor: Color3.White(), rightColor: new Color3(0.2, 0.2, 0.2) });
  mat.backFaceCulling = true;
  mat.disableDepthWrite = true;
  const bubble = CreateSphere("shield", { diameter: 2, segments: 5 }, scene);
  bubble.convertToFlatShadedMesh(); // faceted, low-poly
  bubble.material = mat;
  bubble.registerInstancedBuffer("color", 4);
  bubble.hasVertexAlpha = true; // instance alpha fades it in and out
  bubble.instancedBuffers.color = new Color4(1, 1, 1, 1);
  bubble.isVisible = false;
  bubble.isPickable = false;
  bubble.alwaysSelectAsActiveMesh = true;
  // compiled now, with instances: the first spawn of the match must not hitch
  void mat.forceCompilationAsync(bubble, { useInstances: true }).catch(() => undefined);

  // Crown: a ten-sided gold band with five points, flat shaded, slightly emissive to read from afar.
  const band = CreateCylinder("cb", { height: 0.16, diameterTop: 0.5, diameterBottom: 0.42, tessellation: 10 }, scene);
  const parts: Mesh[] = [band];
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    const spike = CreateCylinder("cs", { height: 0.2, diameterTop: 0, diameterBottom: 0.15, tessellation: 4 }, scene);
    spike.position.set(Math.sin(a) * 0.22, 0.17, Math.cos(a) * 0.22);
    spike.rotation.y = a;
    const gem = CreateSphere("cg", { diameter: 0.09, segments: 2 }, scene);
    gem.position.set(Math.sin(a + Math.PI / 5) * 0.235, 0, Math.cos(a + Math.PI / 5) * 0.235);
    parts.push(spike, gem);
  }
  const crown = Mesh.MergeMeshes(parts, true, true)!;
  crown.convertToFlatShadedMesh();
  const cm = new StandardMaterial("crownMat", scene);
  cm.diffuseColor = Color3.FromHexString("#ffc23d");
  cm.emissiveColor = Color3.FromHexString("#7a4a00");
  cm.specularColor = new Color3(0.6, 0.5, 0.3);
  cm.specularPower = 24;
  cm.fogEnabled = false;
  crown.material = cm;
  crown.isPickable = false;
  crown.setEnabled(false);
  void cm.forceCompilationAsync(crown).catch(() => undefined);

  // Health bar: a unit quad (left edge at x = 0) that every bar part instances, coloured per instance.
  // Two sources: the world one, and one drawn over everything for the hunted leader (like their tag).
  const bars = [0, 2].map((group) => {
    const bm = new StandardMaterial("hpBarMat" + group, scene);
    bm.disableLighting = true;
    bm.diffuseColor = Color3.Black();
    bm.emissiveColor = Color3.White(); // unlit: emissive × instance colour
    bm.specularColor = Color3.Black();
    bm.backFaceCulling = false;
    bm.disableDepthWrite = true;
    bm.fogEnabled = group === 0;
    const q = CreatePlane("hpBar" + group, { size: 1 }, scene);
    q.bakeTransformIntoVertices(Matrix.Translation(0.5, 0, 0));
    q.material = bm;
    q.registerInstancedBuffer("color", 4);
    q.hasVertexAlpha = true;
    q.instancedBuffers.color = new Color4(1, 1, 1, 1);
    q.renderingGroupId = group;
    q.isVisible = false;
    q.isPickable = false;
    q.alwaysSelectAsActiveMesh = true;
    // compiled now, with instances: the first hit of the match must not hitch
    void bm.forceCompilationAsync(q, { useInstances: true }).catch(() => undefined);
    return q;
  });
  shared = { bubble, bubbleMat: mat, hexTex, crown, bars };
  return shared;
}

// Health bar under the name tag, shown only on a damaged, living player. Sizes in metres at close range;
// further away it keeps a constant size on screen (see Avatar.stepBar).
const BAR_W = 0.62, BAR_H = 0.05, BAR_PAD = 0.012;
const BAR_TOP = -0.105;     // top edge, from the centre of the tag: right under the name
const BAR_FAR_H = 9;        // m: beyond, the height stops shrinking on screen
const BAR_FAR_W = 20;       // m: same for the width, later: it stays about as wide as the character
const BAR_LOW = 0.3;        // at or under this fraction the fill turns red
const BAR_GHOST_HOLD = 0.3; // s the lost chunk stays before draining
const BAR_GHOST_RATE = 1.2; // fraction of the bar drained per second
const BAR_BACK = new Color4(0.02, 0.03, 0.04, 0.6);
const BAR_LIGHT = Color3.FromHexString("#f2eee3").toColor4(0.95);
const BAR_RED = Color3.FromHexString("#ff4a3a").toColor4(0.95);
const BAR_LIGHT_GHOST = Color3.FromHexString("#f2eee3").toColor4(0.7);
const BAR_RED_GHOST = Color3.FromHexString("#ff4a3a").toColor4(0.8);
interface Bar { node: TransformNode; ghost: InstancedMesh; fill: InstancedMesh }

function makeBar(src: Mesh, parent: TransformNode, id: string): Bar {
  const node = new TransformNode("hp_" + id, src.getScene());
  node.parent = parent; // the tag: the bar turns to the camera with it
  const part = (color: Color4) => {
    const m = src.createInstance("hpi_" + id);
    m.instancedBuffers.color = color;
    m.parent = node;
    m.isPickable = false;
    return m;
  };
  // created (so drawn) back to front: backing, lost chunk, fill
  const back = part(BAR_BACK);
  back.position.x = -BAR_W / 2 - BAR_PAD;
  back.scaling.set(BAR_W + BAR_PAD * 2, BAR_H + BAR_PAD * 2, 1);
  const ghost = part(BAR_RED_GHOST);
  const fill = part(BAR_LIGHT);
  fill.position.x = -BAR_W / 2;
  node.setEnabled(false);
  return { node, ghost, fill };
}

type Clip = "Idle" | "Aim" | "Idle_Shoot" | "Run" | "Run_Gun" | "Run_Shoot" | "Walk" | "Crouch" | "Death";
const CLIPS: Clip[] = ["Idle", "Aim", "Idle_Shoot", "Run", "Run_Gun", "Run_Shoot", "Walk", "Crouch", "Death"];
const LOCO = new Set<Clip>(["Run", "Run_Gun", "Run_Shoot", "Walk"]);

interface Layer {
  clip: Clip;
  g: AnimationGroup;
  w: number;      // current weight (before normalisation)
  target: number;
  speed: number;  // playback rate
  loop: boolean;
  frozen: number; // >= 0: holds this fraction of the clip (a pose), < 0: plays
  playing: boolean;
  applied: number; // last weight given to the group
}

export class Avatar {
  /** Walk speed of the current match (m/s): above it, a remote player is shown sprinting. */
  static walkSpeed = DEFAULT_MOVE.walkSpeed;

  root: TransformNode;
  private model: TransformNode | null = null;
  private fitScale = 1;
  private meshes: AbstractMesh[] = [];
  private layers = new Map<Clip, Layer>();
  private layerList: Layer[] = [];
  private hand: TransformNode | null = null;
  private torso: TransformNode | null = null;
  private afterAnim: Observer<Scene> | null = null;
  /** Visit room: nobody holds a weapon. Set by the game before any avatar is built. */
  static unarmed = false;
  private weapon: Mesh | null = null;
  private weaponLevel = -1;
  private hold: Hold = HOLD_RIFLE;
  private tag: Mesh;
  private tagTex: DynamicTexture;
  private deathT = -1;
  private shootT = 0;
  private pitch = 0;
  private disposed = false;
  // per-player variation, so that idle players never move in unison
  private idleRate = 0.85 + Math.random() * 0.3;
  // speed from the interpolated samples
  private lastX = 0;
  private lastZ = 0;
  private hasLast = false;
  private spd = 0;
  private sprint = false;
  private lean = 0;   // 0..1, sprint lean + gun carried low
  private crouchK = 0; // 0..1
  private fresh = false;
  // shield bubble
  private bubble: InstancedMesh;
  private bubbleK = 0;   // 0..1 visibility
  private bubblePop = -1; // >= 0: time since the protection ended (pop out)
  private shieldOn = false;
  private color: Color4;
  // health bar (see stepBar)
  private bars: Bar[] = [];
  private barOn = false;
  private hp = -1;     // fraction of the max health, as synced; < 0: unknown, no bar
  private hpFill = 1;  // drawn fill
  private hpGhost = 1; // right end of the chunk just lost
  private hpHold = 0;
  private hpDrawn = -1;
  private ghostDrawn = -1;
  samples: Sample[] = [];
  muzzle: TransformNode;

  constructor(private scene: Scene, public id: string, name: string, readonly colorIdx: number, readonly outfit: number, private weaponMat: Material, private shadows?: ShadowGenerator) {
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

    const sh = getShared(scene);
    this.bars = sh.bars.map((src) => makeBar(src, this.tag, id));
    const c3 = Color3.Lerp(Color3.FromHexString(color), Color3.White(), 0.3); // a bit lighter: reads as energy
    this.color = new Color4(c3.r, c3.g, c3.b, 1);
    this.bubble = sh.bubble.createInstance("shield_" + id);
    this.bubble.instancedBuffers.color = new Color4(0, 0, 0, 1);
    this.bubble.parent = this.root;
    this.bubble.isPickable = false;
    this.bubble.setEnabled(false);
    this.buildCrown(); // hidden; shown when this player leads ("leader hunt")

    loadKits(scene)[outfit % KINDS.length].then((k) => { if (!this.disposed) this.build(k, color); });
  }

  private build(k: Kit, color: string) {
    const inst = k.c.instantiateModelsToScene((n) => `${this.id}_${n}`, false, { doNotInstantiate: true });
    const model = new TransformNode("model", this.scene);
    for (const n of inst.rootNodes) n.parent = model;
    this.model = model;
    this.fitScale = k.scale;
    model.scaling.setAll(k.scale);
    model.position.y = -k.minY * k.scale;
    model.parent = this.root;

    const main = KINDS.find((x) => k.c.materials.some((m) => m.name === x.main))?.main;
    for (const m of model.getChildMeshes(false)) {
      m.isPickable = false;
      if (m.material && m.material.name === main) m.material = tinted(m.material, color);
      this.shadows?.addShadowCaster(m, false);
      this.meshes.push(m);
    }
    const groups = new Map<string, AnimationGroup>();
    for (const g of inst.animationGroups) { g.stop(); groups.set(g.name.replace(`${this.id}_`, ""), g); }
    const add = (clip: Clip, src: string, opts: Partial<Layer> = {}) => {
      let g = groups.get(src);
      if (!g) return;
      if (clip !== src) g = g.clone(`${this.id}_${clip}`, (t) => t); // same clip used twice (a pose)
      const l: Layer = { clip, g, w: 0, target: 0, speed: 1, loop: true, frozen: -1, playing: false, applied: -1, ...opts };
      this.layers.set(clip, l);
      this.layerList.push(l);
    };
    add("Idle", "Idle");
    add("Aim", "Idle_Shoot", { frozen: 0 });
    add("Idle_Shoot", "Idle_Shoot");
    add("Run", "Run");
    add("Run_Gun", "Run_Gun");
    add("Run_Shoot", "Run_Shoot");
    add("Walk", "Walk");
    add("Crouch", "Duck", { frozen: CROUCH_FRAME });
    add("Death", "Death", { loop: false });
    for (const [n, g] of groups) if (!CLIPS.includes(n as Clip)) g.dispose();

    const nodes = model.getChildTransformNodes(false);
    this.hand = nodes.find((n) => n.name.endsWith("Index1.R")) ?? null;
    this.torso = nodes.find((n) => n.name.endsWith("Torso")) ?? null;
    // aim pitch: bend the torso after the animation pose is applied
    this.afterAnim = this.scene.onAfterAnimationsObservable.add(() => this.applyPitch());
    this.fresh = true; // first update: no fade from nothing
    if (this.weaponLevel >= 0) { const l = this.weaponLevel; this.weaponLevel = -1; this.setWeapon(l); }
  }

  private inv = new Matrix();
  private tmp = new Vector3();

  private applyPitch() {
    const t = this.torso;
    if (!t || this.deathT >= 0) return;
    t.rotationQuaternion ??= Quaternion.FromEulerVector(t.rotation);
    t.rotationQuaternion.multiplyInPlace(Quaternion.RotationAxisToRef(AXIS_X, this.pitch * 0.6 * (1 - this.lean) + SPRINT_LEAN * this.lean, TMP_Q));
    if (Avatar.unarmed && this.weapon) { // built before the game knew this is the visit room
      this.shadows?.removeShadowCaster(this.weapon); this.weapon.dispose(); this.weapon = null;
    }
    // gun at the hand, aimed along the view; carried low and across the body while sprinting
    if (this.weapon && this.hand) {
      this.hand.computeWorldMatrix(true);
      this.root.computeWorldMatrix(true).invertToRef(this.inv);
      Vector3.TransformCoordinatesToRef(this.hand.getAbsolutePosition(), this.inv, this.tmp);
      const h = this.hold;
      this.weapon.position.set(this.tmp.x + h.x, this.tmp.y + h.y, this.tmp.z + h.z * (1 - this.lean));
      this.weapon.rotation.x = this.pitch * (1 - this.lean) + 0.85 * this.lean;
      this.weapon.rotation.y = -0.55 * this.lean;
    }
  }

  // ------------------------------------------------------------------ animation layers
  private setTargets(a: Clip, wa: number, b?: Clip, wb = 0) {
    for (const l of this.layerList) l.target = 0;
    const la = this.layers.get(a);
    if (la) la.target = wa;
    if (b) { const lb = this.layers.get(b); if (lb) lb.target = wb; }
  }

  private setRate(c: Clip, r: number) {
    const l = this.layers.get(c);
    if (l) l.speed = r;
  }

  /** Normalised frame position of the locomotion clip currently leading (to keep feet in step). */
  private locoPhase(): number {
    let best: Layer | null = null;
    for (const l of this.layerList) if (LOCO.has(l.clip) && l.playing && (!best || l.w > best.w)) best = l;
    const an = best?.g.animatables[0];
    if (!best || !an) return Math.random();
    return (an.masterFrame - best.g.from) / Math.max(1e-3, best.g.to - best.g.from);
  }

  private stepLayers(dt: number, snap: boolean) {
    let sum = 0;
    for (const l of this.layerList) {
      if (snap) l.w = l.target;
      else if (l.w < l.target) l.w = Math.min(l.target, l.w + FADE * dt);
      else if (l.w > l.target) l.w = Math.max(l.target, l.w - FADE * dt);
      sum += l.w;
    }
    if (sum <= 0) return;
    for (const l of this.layerList) {
      const g = l.g;
      if (l.w <= 0) {
        if (l.playing) { g.stop(); l.playing = false; l.applied = -1; }
        continue;
      }
      const w = l.w / sum;
      if (!l.playing) {
        g.weight = w;
        l.applied = w;
        if (l.frozen >= 0) {
          // a pose: a one-frame loop at that point of the clip
          const f = g.from + (g.to - g.from) * l.frozen;
          g.start(true, 1, f, f + 0.5);
        } else {
          g.start(l.loop, l.speed, g.from, g.to);
          if (l.loop) {
            const ph = LOCO.has(l.clip) ? this.locoPhase() : Math.random();
            g.goToFrame(g.from + (g.to - g.from) * ph);
          }
        }
        l.playing = true;
      } else if (Math.abs(w - l.applied) > 0.005) { g.weight = w; l.applied = w; }
      if (l.frozen < 0 && Math.abs(g.speedRatio - l.speed) > 0.03) g.speedRatio = l.speed;
    }
  }

  // ------------------------------------------------------------------ crown, tag
  private leader = false;
  private crown?: Mesh;
  private crownSpin = 0;

  private buildCrown() {
    const c = getShared(this.scene).crown.clone("crown_" + this.id);
    c.parent = this.root;
    c.position.y = 2.6;
    c.isPickable = false;
    c.renderingGroupId = 2; // seen through walls
    c.setEnabled(false);
    this.crown = c;
  }

  /** "Leader hunt": crown + name tag drawn on top of everything (seen through walls). */
  setLeader(on: boolean) {
    if (on === this.leader) return;
    this.leader = on;
    if (this.crown) this.crown.setEnabled(on);
    for (const b of this.bars) b.node.setEnabled(false); // the other bar takes over at the next update
    this.barOn = false;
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
    if (Avatar.unarmed) return;
    if (level === this.weaponLevel) return;
    this.weaponLevel = level;
    this.hold = holdOf(level);
    if (!this.hand) return; // applied once the model is loaded
    if (this.weapon) { this.shadows?.removeShadowCaster(this.weapon); this.weapon.dispose(); }
    const w = buildWeaponMesh(this.scene, level, this.weaponMat, GUN_SIZE);
    w.parent = this.root;
    w.scaling.setAll(this.hold.scale);
    this.weapon = w;
    this.shadows?.addShadowCaster(w, false);
    const [mx, my, mz] = muzzlePos(WEAPONS[level].id);
    this.muzzle.parent = w;
    this.muzzle.position.set(mx * GUN_SIZE, my * GUN_SIZE, mz * GUN_SIZE);
  }

  setTagVisible(on: boolean) { this.tag.isVisible = on; }

  /** Health as synced by the server, as a fraction of the match's max health. Below 1 on a living player,
   * a bar shows under the name. A negative value hides it (killcam), and the next real one shows as is. */
  setHealth(frac: number) {
    if (frac === this.hp) return;
    const prev = this.hp;
    this.hp = frac;
    if (prev < 0 || frac < 0 || this.deathT >= 0) {
      // first value, or back from the dead: nothing to animate
      this.hpFill = this.hpGhost = frac;
      this.hpHold = 0;
    } else if (frac < prev) {
      // hit: the fill drops at once, the lost chunk stays a moment then drains
      this.hpGhost = Math.max(this.hpGhost, this.hpFill);
      this.hpFill = frac;
      this.hpHold = BAR_GHOST_HOLD;
    }
  }

  private stepBar(dt: number, alive: boolean, x: number, y: number, z: number) {
    const b = this.bars[this.leader ? 1 : 0];
    const on = alive && this.tag.isVisible && this.hp >= 0 && this.hp < 1;
    if (!on) {
      if (this.barOn) { b.node.setEnabled(false); this.barOn = false; }
      return;
    }
    if (!this.barOn) { b.node.setEnabled(true); this.barOn = true; this.hpDrawn = -1; }
    // healing (regeneration): the fill catches up smoothly
    if (this.hpFill < this.hp) this.hpFill = Math.min(this.hp, this.hpFill + Math.max(0.01, (this.hp - this.hpFill) * 10) * dt);
    if (this.hpHold > 0) this.hpHold -= dt;
    else if (this.hpGhost > this.hpFill) this.hpGhost -= BAR_GHOST_RATE * dt;
    if (this.hpGhost < this.hpFill) this.hpGhost = this.hpFill;

    const f = this.hpFill, g = this.hpGhost;
    if (f !== this.hpDrawn || g !== this.ghostDrawn) {
      const low = this.hp <= BAR_LOW;
      b.fill.instancedBuffers.color = low ? BAR_RED : BAR_LIGHT;
      b.fill.scaling.x = Math.max(0.001, BAR_W * f);
      b.fill.scaling.y = BAR_H;
      const chunk = g - f > 0.004;
      if (chunk !== b.ghost.isEnabled(false)) b.ghost.setEnabled(chunk);
      if (chunk) {
        b.ghost.instancedBuffers.color = low ? BAR_LIGHT_GHOST : BAR_RED_GHOST;
        b.ghost.position.x = BAR_W * (f - 0.5);
        b.ghost.scaling.x = BAR_W * (g - f);
        b.ghost.scaling.y = BAR_H;
      }
      this.hpDrawn = f; this.ghostDrawn = g;
    }
    // constant size on screen from a distance, so it still reads when the name no longer does
    const cam = this.scene.activeCamera;
    if (cam) {
      const c = cam.globalPosition;
      const d = Math.hypot(c.x - x, c.y - y - 2.25, c.z - z);
      const kh = Math.min(6, Math.max(1, d / BAR_FAR_H));
      b.node.scaling.set(Math.min(3, Math.max(1, d / BAR_FAR_W)), kh, 1);
      b.node.position.y = BAR_TOP - (BAR_H / 2 + BAR_PAD) * kh;
    }
  }

  /** Time left before the next footstep sound (kept by Game). */
  stepT = 0;
  /** Horizontal speed (m/s), smoothed, from the interpolated positions. */
  get speed(): number { return this.spd; }
  /** Running clearly faster than the walk speed (sprint is not synced: derived from the speed). */
  get sprinting(): boolean { return this.sprint; }

  /** Hidden until the next update with alive = true (spectators, killcam). */
  hide() {
    this.deathT = 99;
    this.root.setEnabled(false);
    this.hasLast = false;
  }
  /** Remote player fired: short shooting pose. */
  fired() { this.shootT = 0.25; }

  /** Interpolated pose update. */
  update(dt: number, s: Sample, moving: boolean, alive: boolean, prot: boolean, crouch = false) {
    // ground speed from the samples (a jump of more than 1.5 m in a frame is a respawn / teleport)
    if (this.hasLast && dt > 0) {
      const d = Math.hypot(s.x - this.lastX, s.z - this.lastZ);
      if (d < 1.5) this.spd += (d / dt - this.spd) * Math.min(1, dt * 6);
    }
    this.lastX = s.x; this.lastZ = s.z; this.hasLast = true;
    const walk = Avatar.walkSpeed;
    this.sprint = alive && !crouch && this.spd > walk * (this.sprint ? SPRINT_OFF : SPRINT_ON);

    this.root.position.set(s.x, s.y, s.z);
    this.root.rotation.y = s.yaw;
    this.pitch = s.pitch;
    this.shootT = Math.max(0, this.shootT - dt);

    const k = Math.min(1, dt * 8);
    this.lean += ((this.sprint ? 1 : 0) - this.lean) * k;
    this.crouchK += ((crouch && alive ? 1 : 0) - this.crouchK) * Math.min(1, dt * 14);

    let snap = false;
    if (!alive) {
      if (this.deathT < 0) { this.deathT = 0; this.tag.isVisible = false; snap = true; }
      this.setTargets("Death", 1);
      this.deathT += dt;
      this.root.setEnabled(this.deathT < 2.5);
    } else {
      if (this.deathT >= 0) { this.deathT = -1; this.tag.isVisible = true; this.root.setEnabled(true); snap = true; }
      const shooting = this.shootT > 0;
      const run = Math.max(0.6, this.spd / walk);
      if (crouch) {
        if (moving) { this.setTargets("Crouch", 0.6, "Walk", 0.4); this.setRate("Walk", Math.min(1.6, Math.max(0.7, this.spd / (walk * 0.5)))); }
        else this.setTargets("Crouch", 0.85, "Idle", 0.15);
      } else if (this.sprint) {
        this.setTargets("Run", 1);
        this.setRate("Run", run * 0.95);
      } else if (moving && Avatar.unarmed) { // visit: empty hands, arms swinging
        this.setTargets("Run", 1);
        this.setRate("Run", Math.min(1.15, run * 0.95));
      } else if (moving) {
        this.setTargets(shooting ? "Run_Shoot" : "Run_Gun", 1);
        this.setRate("Run_Gun", Math.min(1.15, run * 0.95));
        this.setRate("Run_Shoot", Math.min(1.15, run * 0.95));
      } else if (shooting) {
        this.setTargets("Idle_Shoot", 1);
      } else {
        const raise = Avatar.unarmed ? 0 : this.hold.raise; // visit: arms down
        this.setTargets("Idle", 1 - raise, "Aim", raise);
        this.setRate("Idle", this.idleRate);
      }
    }
    if (this.layerList.length) { this.stepLayers(dt, snap || this.fresh); this.fresh = false; }
    // the Duck frame bends the legs; a light squash covers what's left down to the crouch hitbox
    // and a step back, so the head (pushed forward by the pose) stays over its hitbox
    if (this.model) {
      this.model.scaling.y = this.fitScale * (1 - 0.07 * this.crouchK);
      this.model.position.z = -CROUCH_BACK * this.crouchK;
    }

    if (this.crown && this.leader) {
      this.crown.isVisible = alive;
      // keep it readable from far away: grows with the distance to the camera
      const cam = this.scene.activeCamera;
      this.crownSpin += dt * 1.2;
      this.crown.rotation.y = this.crownSpin;
      if (cam) {
        const d = Math.hypot(cam.globalPosition.x - s.x, cam.globalPosition.z - s.z);
        const kk = Math.max(1, d / 8);
        this.crown.scaling.setAll(kk);
        this.crown.position.y = 2.45 - CROUCH_DROP * this.crouchK + 0.2 * kk + Math.sin(this.crownSpin * 2) * 0.04;
      }
    }
    this.updateShield(dt, prot && alive);
    this.stepBar(dt, alive, s.x, s.y, s.z);
  }

  /** Spawn protection: a tinted honeycomb shell that pops in, shimmers, and pops out when it ends. */
  private updateShield(dt: number, on: boolean) {
    if (on && !this.shieldOn) { this.bubblePop = -1; }
    if (!on && this.shieldOn) this.bubblePop = 0;
    this.shieldOn = on;
    let scale: number;
    if (on) {
      this.bubbleK = Math.min(1, this.bubbleK + dt * 7);
      // overshoot on the way in
      const t = this.bubbleK;
      scale = 1 + Math.sin(t * Math.PI) * 0.12 - (1 - t) * 0.4;
    } else if (this.bubblePop >= 0) {
      this.bubblePop += dt;
      const t = Math.min(1, this.bubblePop / 0.18);
      this.bubbleK = 1 - t;
      scale = 1 + t * 0.3;
      if (t >= 1) this.bubblePop = -1;
    } else {
      this.bubbleK = 0;
      scale = 1;
    }
    const b = this.bubble;
    if (this.bubbleK <= 0) { if (b.isEnabled()) b.setEnabled(false); return; }
    if (!b.isEnabled()) b.setEnabled(true);
    // around both hitboxes, lowered with the crouch; never thicker than needed
    const h = HEAD_TOP - CROUCH_DROP * this.crouchK;
    b.position.y = h / 2;
    b.scaling.set(0.62 * scale, (h / 2 + 0.12) * scale, 0.62 * scale);
    const now = performance.now() / 1000;
    const c = b.instancedBuffers.color as Color4;
    c.set(this.color.r, this.color.g, this.color.b, this.bubbleK * (0.75 + Math.sin(now * 6) * 0.15));
    // honeycomb drifting upwards (shared material: an absolute offset, the same for every avatar)
    const tex = getShared(this.scene).hexTex;
    tex.vOffset = (now * 0.25) % 1;
  }

  dispose() {
    this.disposed = true;
    if (this.afterAnim) this.scene.onAfterAnimationsObservable.remove(this.afterAnim);
    for (const l of this.layerList) l.g.dispose();
    this.weapon?.dispose();
    this.tag.material?.dispose();
    this.crown?.dispose();
    this.bubble.dispose();
    this.tagTex.dispose();
    this.root.dispose();
  }
}
