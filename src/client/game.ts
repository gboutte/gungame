import { Engine } from "@babylonjs/core/Engines/engine";
import { Scene } from "@babylonjs/core/scene";
import { FreeCamera } from "@babylonjs/core/Cameras/freeCamera";
import { Camera } from "@babylonjs/core/Cameras/camera";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { ShadowGenerator } from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import "@babylonjs/core/Lights/Shadows/shadowGeneratorSceneComponent";
import { StandardMaterial } from "@babylonjs/core/Materials/standardMaterial";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import type { DefaultRenderingPipeline } from "@babylonjs/core/PostProcesses/RenderPipeline/Pipelines/defaultRenderingPipeline";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { Callbacks, type Room } from "@colyseus/sdk";

import {
  EYE_HEIGHT, INPUT_RATE_MS, INTERP_DELAY_MS, RESPAWN_DELAY_MS, CROUCH_DROP, PLAYER_COLORS, END_SCREEN_MS,
} from "../shared/constants";
import {
  WEAPONS, KNIFE_INDEX, meleeDirs, QUICK_MELEE_MS, QUICK_MELEE_COOLDOWN_MS, type WeaponDef,
} from "../shared/weapons";
import { DEFAULT_SETTINGS, grenadesEnabled, isOnlyWeapon, settingsSummary, type GameSettings } from "../shared/settings";
import { raycastMap, rayPlayer } from "../shared/physics";
import {
  DEFAULT_MOVE, MOVE_KEYS, applyModifiers, newMoveState, resetMoveState, stepMove, type MoveParams, type MoveState,
} from "../shared/movement";
import type {
  InputMsg, ShootMsg, MeleeMsg, CookMsg, NadeBonusMsg, ThrowMsg, NadeMsg, BoomMsg, ShotFxMsg, HitConfirmMsg, DamagedMsg, KillMsg, WinMsg, EndStat,
  SpawnMsg, CorrectMsg, PongMsg, DevLogMsg, ProgressMsg, FaaahMsg, SpectateMsg,
} from "../shared/protocol";
import { Constants } from "@babylonjs/core/Engines/constants";
import { buildWorldSteps, type World } from "./world";
import { getMap, setActiveMap } from "../shared/map";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { loadDecor, type Decor } from "./props";
import { AMBIANCES, ambianceFromUrl, pickAmbiance, applyAmbiance, type Ambiance, type AmbianceId } from "./ambiance";
import type { Weather, WeatherFx, WeatherRig } from "./weather";
import { Avatar, GUN_SIZE, preloadCharacters, type Sample } from "./avatar";
import { prewarmWeapons } from "./models";
import { Fx } from "./fx";
import { Podium } from "./podium";
import { ViewModel } from "./viewmodel";
import { Compass, QUIET_MS } from "./compass";
import { Hud, type ScoreRow } from "./hud";
import type { Sfx } from "./audio";
import { DebugOverlay } from "./debug";
import { addHistory } from "./history";
import { collidePlayers, leadPosition, playerCollisionOn, Trail, LEAD_BASE_MS, type Solid } from "../shared/playerCollision";
import { PLAYER_HEIGHT } from "../shared/constants";
import { maxHorizSpeed } from "../shared/movement";
import { Grenades } from "./grenades";
import { GRENADE_RADIUS, simulateGrenade, throwVelocity, type GrenadePath } from "../shared/grenade";
import { DevMenu } from "./devmenu";
import { ACTIONS, sameKey, keyLabel, type Action, type Binds } from "./binds";

const KILLCAM_REPLAY_MS = 2200;
const KILLCAM_HOLD_MS = 600;
/**
 * Time given each frame of the end screen to the world of the next map (random map), see `prebuild`:
 * a few milliseconds, or that share of the frame on a machine that is slow anyway, and more in the
 * last seconds so that the build is over when the match restarts.
 */
const PREBUILD_MS = 4, PREBUILD_SHARE = 0.25, PREBUILD_LATE_MS = 12, PREBUILD_LATE_AT = 3000;
/**
 * Time given each frame to the world of the map in play while it is not there yet (arrival in a room, map
 * changed from F2): nothing else is worth drawing, but the page must keep answering (menu, sound, network).
 */
const BUILD_MS = 14, BUILD_SHARE = 0.6;
type Pose = Sample & { alive: boolean; moving: boolean; crouch: boolean; weapon: number };
interface KcFrame { t: number; n: number; ids: string[]; poses: Pose[] }
const KC_FRAMES = 120; // 4 s at 30 Hz
const KC_SLOTS = 16;
const newPose = (): Pose => ({ t: 0, x: 0, y: 0, z: 0, yaw: 0, pitch: 0, alive: false, moving: false, crouch: false, weapon: 0 });
const escHtml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type CrosshairStyle = "auto" | "cross" | "crossdot" | "dot" | "circle";
export interface Settings {
  sens: number; volume: number; fov: number;
  music: number; // 0..1, background music, independent of `volume` (applied by main.ts)
  aimSens: number; // multiplier while aiming
  crosshair: CrosshairStyle; crosshairColor: string; crosshairSize: number;
  killcam: boolean;
  postfx: boolean;
  quality: Quality;
  binds: Binds;
}

/** Graphics quality chosen by the player. "auto": starts high and goes down by itself when the frame rate stays low. */
export type Quality = "auto" | QualityLevel;
export type QualityLevel = "low" | "medium" | "high";
export const QUALITIES: readonly Quality[] = ["auto", "low", "medium", "high"];
/**
 * What each level costs. `scale`: most device pixels drawn per CSS pixel; `shadows`: size of the shadow map
 * (0 = no shadows), redrawn every `every` frames; `postfx`: whether the post-process may run (the player's own
 * switch still decides) and, without it, whether the canvas is antialiased.
 */
const QUALITY: Record<QualityLevel, { scale: number; shadows: number; every: number; postfx: boolean }> = {
  high: { scale: 1.5, shadows: 2048, every: 1, postfx: true },
  medium: { scale: 1.25, shadows: 1024, every: 2, postfx: true },
  low: { scale: 1, shadows: 0, every: 1, postfx: false },
};
/**
 * "auto": the level reached, kept for the page (the next match does not start high again to stutter again).
 * It only goes down: going back up would mean shaders compiled and a visible change in the middle of a fight.
 */
let autoLevel: QualityLevel = "high";
/** Auto: under AUTO_FPS over two windows of AUTO_WINDOW_MS in a row, one level down; nothing judged for AUTO_HOLD_MS after a change. */
const AUTO_FPS = 50, AUTO_WINDOW_MS = 3000, AUTO_HOLD_MS = 8000;
const levelOf = (q: Quality): QualityLevel => (q === "auto" ? autoLevel : q);

interface PlayerView {
  name: string; color: number; outfit: number; x: number; y: number; z: number; yaw: number; pitch: number; moving: boolean; crouch: boolean; nadeAt: number;
  hp: number; level: number; weapon: number; progress: number;
  kills: number; deaths: number; alive: boolean; protected: boolean; life: number;
  dummy: boolean; god: boolean; spectator?: boolean; away?: boolean;
}
interface StateView {
  phase: string; winner: string; restartAt: number; ownerId: string; leaderId?: string; name?: string;
  mapId?: string; mapSeq?: number; // map in play (missing on a server older than this client)
  nextMapId?: string; // end screen of a "random map" room: the map of the next match
  weather?: string; amb?: string; nextAmb?: string; // weather and time of day in play, time of day of the next match
  settings: string; ladder: ArrayLike<number> & Iterable<number>; endsAt: number;
  visit?: boolean; // visit room: nobody is armed
  t?: number; // room time of this state (missing on a server older than this client)
  dev: { closeSpawn: boolean; infiniteAmmo: boolean; fastRespawn: boolean };
  move?: MoveParams;
  players: { get(id: string): PlayerView | undefined; forEach(cb: (p: PlayerView, id: string) => void): void };
}

const BASE_AIM_FOV = 75 * Math.PI / 180;

const NO_ROWS: ScoreRow[] = [];

// Other players' footsteps: heard up to STEP_RANGE m, half as loud and muffled behind a wall.
const STEP_RANGE = 18;
const STEP_GAIN = 0.35;
const STEP_WALL_LOWPASS = 500;
const HINT_EVERY_MS = 250; // how often the nearest enemy is looked for

/**
 * Start of the next firing interval. A shot is fired on the first frame after it was due; counting the
 * interval from that frame lost up to a frame on every shot (a 70 ms weapon fired every 83 ms at 60 fps,
 * every 100 ms at 30 fps). Counted from the time it was due, the rate of fire no longer depends on the
 * frame rate. Not when the shot was due long ago (trigger released, weapon just drawn): no catching up.
 */
function cadence(dueAt: number, now: number): number {
  return now - dueAt < 60 ? dueAt : now;
}

export class Game {
  private engine: Engine;
  private scene: Scene;
  private camera: FreeCamera;
  private shadows: ShadowGenerator;
  private ambiance: Ambiance;
  private hemi: HemisphericLight;
  private sun: DirectionalLight;
  // The map in play (state.mapId) and the world built from it; see syncMap.
  private mapId = "";
  private mapSeq = -1;
  private world: World | null = null;
  /** World of the next map, built hidden during the end screen (see `prebuild`). `world` is set once it is complete. */
  private ahead: { id: string; seq: number; steps: Generator<void, World, void>; world: World | null } | null = null;
  private decor: Decor | undefined; // dressing module (lazy chunk)
  private decorReady = false;
  private weaponMat: StandardMaterial;
  private fx: Fx;
  private podium: Podium; // end-of-match celebration, built once and hidden until a match ends
  private vm: ViewModel;
  private hud = new Hud();
  private compass = new Compass();
  private lastFightAt = 0; // we shot, hit someone, got hit or spawned (performance.now)
  private avatars = new Map<string, Avatar>();
  private ladderCache: number[] = [];
  private devKey = -1;
  private canvasWidth = 0; // read on resize only: no layout read in the frame loop

  private body: MoveState = newMoveState();
  private baseMove: MoveParams = { ...DEFAULT_MOVE }; // as tuned in F2
  private moveMods = -1; // modifiers the cached moveParams were built with
  private moveParams: MoveParams = { ...DEFAULT_MOVE }; // with the match modifiers (low gravity, fast)
  // collision between players (shared/playerCollision.ts): the others as obstacles, rebuilt each frame
  private pcSolids: Solid[] = [];
  private pcCount = 0;
  private pcNow = 0;
  private pcTrail = new Trail(); // our own recent positions
  private eachSolid = (p: PlayerView, id: string) => {
    if (id === this.room.sessionId || !p.alive || p.protected || p.spectator) return;
    const a = this.avatars.get(id);
    if (!a) return;
    if (this.pcCount >= this.pcSolids.length) this.pcSolids.push({ x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0 }); // grows once per player
    const o = this.pcSolids[this.pcCount];
    const mp = this.moveParams;
    if (!leadPosition(a.samples, this.pcNow, INTERP_DELAY_MS, mp.pcLead * (this.rtt + LEAD_BASE_MS), p.moving,
      maxHorizSpeed(mp) * 1.2, this.body.x, this.body.z, this.pcTrail, p.dummy ? 0 : 1, mp.pcRadius * 2, o)) return;
    o.h = p.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;
    this.pcCount++;
  };
  private eyeDrop = 0; // smoothed crouch camera offset
  private sprintFov = 0; // smoothed sprint FOV bonus
  private sprintPhase = 0; // camera sway phase while sprinting (DA)
  private jumpPressed = false;
  private meleePressed = false;
  private meleeUntil = 0; // quick knife attack in progress (no shooting)
  private meleeReadyAt = 0;
  private nades!: Grenades;
  private nadeHeld = false; // G held: grenade pinned, aiming a throw (preview shown)
  private nadePress = false; // G pressed this frame: pin the grenade if it is ready
  private cookStart = 0; // performance.now() when the grenade was pinned, 0 = not cooking
  private nextBeepAt = 0;
  private nadeBonusAt = -1e9; // grenade given back by a kill streak (merged into the level-up toast)
  private levelToastAt = -1e9;
  private nadeRelease = false; // G released: throw this frame
  private nadeLockUntil = 0;
  private previewPath: GrenadePath = { points: [], end: [0, 0, 0] }; // reused by the throw preview
  private previewIn = new Float64Array(9); // throw inputs of the preview on screen
  private previewShown = false;
  private previewAt = 0; // local guard until the server confirms the recharge
  private backstabAt = -1e9;
  private crouchPressed = false;
  private keyboardLocked = false;
  private yaw = 0;
  private pitch = 0;
  private recoilAccum = 0;
  private life = 0;
  private level = 0; // position on the ladder
  private weapon = 0; // weapon index
  private cfgJson = "";
  private cfgCache: GameSettings = DEFAULT_SETTINGS;
  private ammo = 0;
  private reloadUntil = 0;
  private nextFireAt = 0;
  private burstLeft = 0;
  private nextBurstAt = 0;
  private lastInputAt = 0;
  private lastSent = "";
  private lastSentAt = 0;
  private stepTimer = 0;
  private deathBy = "";
  private deathAt = 0;
  private myColor = -1;

  private keys = new Set<string>();
  private mouseDown = false;
  private aimDown = false;
  private triggerReleased = true;
  private locked = false;
  private showScores = false;

  private timeOffset = 0;
  private rtt = 80;
  private pingTimer = 0;
  private disposers: (() => void)[] = [];
  private debug: DebugOverlay;
  private devMenu: DevMenu;

  constructor(
    private canvas: HTMLCanvasElement,
    private room: Room,
    private settings: Settings,
    private sfx: Sfx,
    private onPause: (paused: boolean) => void,
  ) {
    // With the post-process on, the scene is drawn off-screen with its own MSAA (postfx.ts): a multisampled
    // canvas on top of it would only cost memory and a resolve. Chosen once, at the creation of the context:
    // the post-process switched off during a match leaves the picture without antialiasing until the next one.
    // No antialiasing at all at the low quality: four samples a pixel is what a weak GPU cannot afford.
    this.qLevel = levelOf(settings.quality);
    const q = QUALITY[this.qLevel];
    this.engine = new Engine(canvas, q.postfx && !settings.postfx, { stencil: false, powerPreference: "high-performance", audioEngine: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, q.scale));
    const scene = (this.scene = new Scene(this.engine));
    scene.skipPointerMovePicking = true;
    // Babylon prevents the default of every pointerdown on the canvas; Firefox then drops the mousedown /
    // mouseup the game listens to (fire and aim never registered there). Nothing here needs that default blocked.
    scene.preventDefaultOnPointerDown = false;
    scene.preventDefaultOnPointerUp = false;
    scene.skipFrustumClipping = false;
    scene.setRenderingAutoClearDepthStencil(1, true, true, false);

    const cam = (this.camera = new FreeCamera("cam", new Vector3(0, 2, 0), scene));
    cam.minZ = 0.03;
    cam.maxZ = 400;
    cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
    cam.fov = (settings.fov * Math.PI) / 180;
    cam.inputs.clear();
    // Babylon rebuilds the up vector from the whole rotation (yaw and pitch included) only when rotation.z
    // changes, then keeps it: a sprint sway or death tilt while looking down left a tilted up vector, and the
    // view rolled as the player turned. Rebuilt every frame, the roll is exactly rotation.z.
    cam.updateUpVectorFromRotation = true;

    const hemi = (this.hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene));
    const sun = (this.sun = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene));
    // the server draws the time of day (`state.amb`, followed by `syncSky`); before the first state: its draw for a new room
    this.ambiance = AMBIANCES[this.state?.amb as AmbianceId] ?? pickAmbiance(room.roomId);
    if (this.ambForced) this.ambiance = this.ambForced;
    applyAmbiance(scene, hemi, sun, this.ambiance);

    this.shadows = new ShadowGenerator(2048, sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadows.bias = 0.0015;
    this.shadows.normalBias = 0.02;
    this.shadows.darkness = this.ambiance.shadowDarkness;
    // The map comes with the state (`mapId`) and may change between two matches: `syncMap` follows it.
    // The world is built once the dressing (lazy chunk, loaded meanwhile) is there.
    void loadDecor().catch(() => undefined).then((decor) => {
      this.decor = decor;
      this.decorReady = true;
      if (!scene.isDisposed && this.mapId) this.buildMapWorld(); // async: runs after the constructor
    });
    if (this.state?.settings) this.syncMap(); else room.onStateChange.once(() => this.syncMap());

    this.weaponMat = new StandardMaterial("weaponMat", scene);
    this.weaponMat.specularColor = new Color3(0.25, 0.25, 0.25);

    preloadCharacters(scene, this.shadows);
    this.debug = new DebugOverlay(this.engine, scene, room);
    this.devMenu = new DevMenu(room, () => this.toggleDevMenu());
    this.fx = new Fx(scene);
    this.podium = new Podium(scene, this.weaponMat, this.shadows);
    this.nades = new Grenades(scene, this.fx);
    this.vm = new ViewModel(scene, cam, this.weaponMat);
    prewarmWeapons(scene, this.weaponMat, [1, GUN_SIZE]);

    // The weather comes with the state (`weather`); `?weather=` forces one on this client (testing).
    this.weatherRig = { hemi, sun, shadows: this.shadows, noise: (g, lp, hp) => this.sfx.noiseLoop(g, lp, hp) };
    this.weatherForced = new URLSearchParams(location.search).get("weather");
    this.syncSky();

    this.setQuality(this.qLevel, true);
    this.bindInput();
    this.hud.setCrosshair(settings.crosshair, settings.crosshairColor, settings.crosshairSize);
    this.bindNetwork();

    this.engine.runRenderLoop(() => {
      const ms = this.engine.getDeltaTime();
      const dt = Math.min(0.05, ms / 1000);
      this.autoQuality(ms);
      this.update(dt);
      scene.render();
    });
    const onResize = () => { this.engine.resize(); this.canvasWidth = this.canvas.clientWidth; };
    this.canvasWidth = this.canvas.clientWidth;
    window.addEventListener("resize", onResize);
    this.disposers.push(() => window.removeEventListener("resize", onResize));
    this.hud.show(true);
  }

  // ------------------------------------------------------------- settings

  applySettings(s: Settings) {
    this.settings = s;
    this.specKey = "";
    this.refreshHeld();
    this.hud.setCrosshair(s.crosshair, s.crosshairColor, s.crosshairSize);
    this.sfx.volume = s.volume;
    this.setQuality(levelOf(s.quality));
  }

  // ------------------------------------------------------------- graphics quality

  private qLevel: QualityLevel = "high";
  private autoMs = 0;
  private autoFrames = 0;
  private autoBad = 0;
  private autoHoldUntil = 0;

  /** The level in use (what "auto" has come down to). */
  get quality(): QualityLevel { return this.qLevel; }

  /** Puts a quality level in place, also during a match: render scale, shadows, post-process. */
  private setQuality(level: QualityLevel, first = false) {
    const changed = first || level !== this.qLevel;
    this.qLevel = level;
    const q = QUALITY[level];
    this.setPostFx(q.postfx && this.settings.postfx);
    if (!changed) return;
    this.autoHoldUntil = performance.now() + AUTO_HOLD_MS;
    this.autoMs = this.autoFrames = this.autoBad = 0;
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, q.scale));
    const on = q.shadows > 0;
    if (on) {
      if (this.shadows.mapSize !== q.shadows) this.shadows.mapSize = q.shadows; // makes a new shadow map
      const map = this.shadows.getShadowMap();
      if (map) map.refreshRate = q.every;
    }
    if (this.sun.shadowEnabled !== on) {
      this.sun.shadowEnabled = on;
      // The materials of the world are frozen: they would go on reading the shadow map. Have them look at
      // their lights again, once.
      for (const m of this.scene.materials) {
        const frozen = m.isFrozen;
        if (frozen) m.unfreeze();
        m.markAsDirty(Constants.MATERIAL_LightDirtyFlag);
        if (frozen) m.freeze();
      }
    }
  }

  /**
   * "auto": measures the frame rate over windows of a few seconds and steps the quality down when two in a
   * row are too slow. Only while the game is really running: world there, page visible, no build under way.
   */
  private autoQuality(ms: number) {
    if (this.settings.quality !== "auto" || this.qLevel === "low") return;
    const now = performance.now();
    if (!this.world || this.building || now < this.autoHoldUntil || ms > 250 || document.hidden) {
      this.autoMs = this.autoFrames = 0;
      if (ms > 250 || document.hidden) this.autoHoldUntil = Math.max(this.autoHoldUntil, now + 1000); // back from a pause: let it settle
      return;
    }
    this.autoMs += ms;
    this.autoFrames++;
    if (this.autoMs < AUTO_WINDOW_MS) return;
    const fps = (this.autoFrames * 1000) / this.autoMs;
    this.autoMs = this.autoFrames = 0;
    if (fps >= AUTO_FPS) { this.autoBad = 0; return; }
    if (++this.autoBad < 2) return;
    autoLevel = this.qLevel === "high" ? "medium" : "low";
    this.setQuality(autoLevel);
    this.hud.toast("Qualité graphique réduite", autoLevel === "medium" ? "Niveau moyen, pour garder un jeu fluide" : "Niveau bas, pour garder un jeu fluide");
  }

  // ------------------------------------------------------------- weather and time of day

  private weather: WeatherFx | null = null;
  private weatherRig!: WeatherRig;
  private weatherShown = "clear";
  /** `?weather=` / `?amb=`: what this client shows whatever the server drew (testing). */
  private weatherForced: string | null = null;
  private ambForced = ambianceFromUrl();

  /** Testing, from the console: forces a weather on this client; null follows the room again. */
  setWeather(id: string | null) {
    this.weatherForced = id;
    this.syncSky();
  }

  /**
   * Follows the time of day and the weather of the room (`state.amb`, `state.weather`: a new match,
   * or changed in F2 during the match). Called every frame, does something only on a change. Nothing
   * of the arena is rebuilt: values, the sky and the lamps for the time of day; the weather chunk
   * for the weather.
   */
  private syncSky() {
    const state = this.state;
    const amb = this.ambForced ?? AMBIANCES[state?.amb as AmbianceId] ?? this.ambiance;
    if (amb !== this.ambiance) {
      this.ambiance = amb;
      applyAmbiance(this.scene, this.hemi, this.sun, amb);
      this.shadows.darkness = amb.shadowDarkness;
      // grading: set on the live pipeline (a new pipeline would compile its shaders again)
      if (this.pipeline) void import("./postfx").then(({ applyGrade }) => { if (this.pipeline) applyGrade(this.pipeline, this.ambiance.grade); });
      this.world?.setAmbiance(amb);
      this.weather?.setAmbiance(amb); // after applyAmbiance: it reset the fog and the lights
    }
    const id = this.weatherForced ?? state?.weather ?? "clear";
    if (id === this.weatherShown) return;
    this.weatherShown = id;
    this.weather?.dispose();
    this.weather = null;
    if (id === "clear") return;
    void import("./weather").then(({ WEATHERS, WeatherFx }) => {
      const def = (WEATHERS as Record<string, Weather>)[this.weatherShown];
      if (!def || def.id === "clear" || this.weather?.def === def || this.scene.isDisposed) return;
      this.weather?.dispose();
      this.weather = new WeatherFx(this.scene, this.camera, def, this.ambiance, this.weatherRig);
    });
  }

  // ------------------------------------------------------------- map

  /**
   * Follows the map in play: at the first state, then whenever the server puts another one in play
   * (new match of a "random map" room, map changed in F2). The shared physics switch at once, with the
   * spawn position of the same patch; the world is rebuilt in the same frame.
   */
  private syncMap() {
    const state = this.state;
    if (!state?.settings || this.scene.isDisposed) return;
    const id = state.mapId || this.cfg.map, seq = state.mapSeq ?? 0;
    if (id === this.mapId && seq === this.mapSeq) {
      if (this.building) this.build(); else this.prebuild(state);
      return;
    }
    this.mapId = id;
    this.mapSeq = seq;
    const map = getMap(id);
    setActiveMap(map); // shared physics / grenades on this client now use this map
    if (this.world) this.hud.toast("Nouvelle partie !", `Carte : ${map.name}`);
    if (this.decorReady) this.buildMapWorld();
  }

  /**
   * Builds the world of `mapId` in place of the previous one. The only place that creates meshes and
   * materials after the start: it runs between two matches, never during a fight.
   */
  private buildMapWorld() {
    const map = getMap(this.mapId);
    // Built ahead during the end screen: only the swap is left. Anything else built ahead is of no use now.
    let ready: World | null = null;
    const a = this.ahead;
    if (a) {
      this.ahead = null;
      if (a.id === this.mapId && a.seq === this.mapSeq) ready = a.world ?? this.finish(a.steps);
      else this.dropAhead(a);
    }
    if (this.building) { this.finish(this.building).dispose(); this.building = null; } // the map changed again before the end
    if (this.world) {
      this.shadows.removeShadowCaster(this.world.arena, false);
      for (const m of this.world.walls) this.shadows.removeShadowCaster(m, false);
      this.world.dispose();
      this.world = null;
      // what was left on the walls and in the air of the previous map
      this.nades.clear();
      this.fx.clearHoles();
    }
    this.syncSky(); // another map may come with another time of day: the world is built or shown with it
    this.podium.place(map.podium);
    if (ready) {
      ready.setAmbiance(this.ambiance); // does nothing unless the time setting changed during the end screen
      ready.setEnabled(true);
      this.showWorld(ready);
    } else {
      // Built hidden over the next frames (`build`): one go froze the page for the whole build, several
      // seconds on a slow machine with the largest map.
      this.building = buildWorldSteps(this.scene, this.ambiance, map, this.decor, true);
    }
  }

  /** World of the map in play, being built (see `build`). */
  private building: Generator<void, World, void> | null = null;
  private worldWaiters: (() => void)[] = [];

  /** Calls back once the world of the map in play is on screen (at once if it already is). */
  whenWorldReady(cb: () => void) {
    if (this.world) cb(); else this.worldWaiters.push(cb);
  }

  /** A slice of the build of the world in play, each frame until it is complete. */
  private build() {
    const steps = this.building!;
    const until = performance.now() + Math.max(BUILD_MS, Math.min(400, this.engine.getDeltaTime()) * BUILD_SHARE);
    // thousands of boxes are made and merged: no bookkeeping of the active meshes for each one
    this.scene.blockfreeActiveMeshesAndRenderingGroups = true;
    let done: World | null = null;
    do {
      const r = steps.next();
      if (r.done) { done = r.value; break; }
    } while (performance.now() < until);
    this.scene.blockfreeActiveMeshesAndRenderingGroups = false;
    if (!done) return;
    this.building = null;
    done.setAmbiance(this.ambiance); // does nothing unless the time of day changed during the build
    done.setEnabled(true);
    this.showWorld(done);
  }

  private showWorld(world: World) {
    this.world = world;
    this.shadows.addShadowCaster(world.arena, false);
    for (const m of world.walls) this.shadows.addShadowCaster(m, false);
    for (const cb of this.worldWaiters.splice(0)) cb();
  }

  /**
   * End screen of a "random map" room: the server names the next map (`nextMapId`) and its world is
   * built here, hidden, a few milliseconds per frame, so that the restart only has to swap the worlds.
   * Called every frame while the map in play does not change; does nothing outside that end screen.
   */
  private prebuild(state: StateView) {
    const id = state.phase === "ended" ? state.nextMapId ?? "" : "";
    const a = this.ahead;
    if (a && a.id !== id) { this.ahead = null; this.dropAhead(a); } // settings changed during the end screen
    if (!id || !this.world || !this.decorReady) return;
    if (!this.ahead) {
      const seq = (this.mapSeq + 1) % 256; // what `useMap` will make of it on the server
      this.ahead = { id, seq, steps: buildWorldSteps(this.scene, this.ambForced ?? AMBIANCES[state.nextAmb as AmbianceId] ?? this.ambiance, getMap(id), this.decor, true), world: null };
      return; // starts on the next frame: this one already carries the cut to the podium
    }
    if (this.ahead.world) return;
    const late = state.restartAt - this.serverNow() < PREBUILD_LATE_AT;
    const steps = this.ahead.steps;
    const until = performance.now() + Math.max(late ? PREBUILD_LATE_MS : PREBUILD_MS, Math.min(400, this.engine.getDeltaTime()) * PREBUILD_SHARE);
    this.scene.blockfreeActiveMeshesAndRenderingGroups = true;
    do {
      const r = steps.next();
      if (r.done) { this.ahead.world = r.value; break; }
    } while (performance.now() < until);
    this.scene.blockfreeActiveMeshesAndRenderingGroups = false;
  }

  /** Runs what is left of a build in one go (the restart came before the end of the build ahead). */
  private finish(steps: Generator<void, World, void>): World {
    this.scene.blockfreeActiveMeshesAndRenderingGroups = true;
    let r = steps.next();
    while (!r.done) r = steps.next();
    this.scene.blockfreeActiveMeshesAndRenderingGroups = false;
    return r.value;
  }

  /** Frees a world built ahead that will not be used, complete or not. */
  private dropAhead(a: { steps: Generator<void, World, void>; world: World | null }) {
    (a.world ?? this.finish(a.steps)).dispose();
  }

  // ------------------------------------------------------------- post-process

  private pipeline: DefaultRenderingPipeline | null = null;

  private postFxWanted = false;

  /** The post-process code is a separate chunk, loaded the first time it is switched on. */
  private setPostFx(on: boolean) {
    this.postFxWanted = on;
    if (!on) { this.pipeline?.dispose(); this.pipeline = null; return; }
    if (this.pipeline) return;
    import("./postfx").then(({ createPostFx }) => {
      if (this.postFxWanted && !this.pipeline && !this.scene.isDisposed) this.pipeline = createPostFx(this.engine, this.scene, this.camera, this.ambiance.grade);
    });
  }

  /** Resolves false when the browser refused (e.g. Chrome's ~1 s cooldown after leaving the lock). */
  lock(): Promise<boolean> {
    this.sfx.unlock();
    const el = this.canvas as HTMLCanvasElement & { requestPointerLock(o?: { unadjustedMovement?: boolean }): Promise<void> | void };
    const plain = () => Promise.resolve(el.requestPointerLock()).then(() => true, () => false);
    try {
      return Promise.resolve(el.requestPointerLock({ unadjustedMovement: true })).then(() => true, plain);
    } catch {
      return plain();
    }
  }

  private leaderBonus = false;
  private wasLeader = false;
  private endStats: EndStat[] = [];

  private recordHistory(m: WinMsg) {
    const me = this.room.sessionId;
    const ranked = [...m.stats].sort((a, b) => (a.id === m.id ? -1 : b.id === m.id ? 1 : b.level - a.level || b.kills - a.kills));
    const mine = ranked.findIndex((s) => s.id === me);
    if (mine < 0) return;
    addHistory({
      at: Date.now(), room: this.state.name || "Partie", settings: this.cfg, winner: m.name, won: m.id === me,
      rank: mine + 1, players: ranked.length, kills: ranked[mine].kills, deaths: ranked[mine].deaths,
    });
  }

  // ------------------------------------------------------- spectator / killcam

  private spec = { x: 0, y: 12, z: -30, init: false };
  private blurAt = -1e9;
  private specFollow: string | null = null;
  /** Killcam ring buffer, allocated once: KC_FRAMES frames of up to KC_SLOTS poses. */
  private kcFrames: KcFrame[] = Array.from({ length: KC_FRAMES }, () => ({
    t: -1, n: 0, ids: new Array<string>(KC_SLOTS).fill(""), poses: Array.from({ length: KC_SLOTS }, newPose),
  }));
  private kcHead = -1; // index of the latest frame
  private kcCount = 0;
  private kcRec: KcFrame | null = null; // frame being filled this update
  private specKey = "";
  private killcam: { killer: string; name: string; start: number; from: number; to: number } | null = null;
  private ghost: Avatar | null = null;

  get isSpectator() { return !!this.me?.spectator; }

  enterSpectator() {
    if (this.isSpectator) return;
    this.spec = { x: this.camera.position.x, y: this.camera.position.y, z: this.camera.position.z, init: true };
    this.room.send("spectate", { on: true } satisfies SpectateMsg);
  }

  leaveSpectator() {
    if (!this.isSpectator) return;
    const at: [number, number, number, number] = [this.spec.x, this.spec.y - EYE_HEIGHT, this.spec.z, this.yaw];
    this.room.send("spectate", { on: false, at: this.isOwner ? at : undefined } satisfies SpectateMsg);
  }

  private followNext() {
    const ids: string[] = [];
    this.state.players.forEach((p, id) => { if (id !== this.room.sessionId && !p.spectator && this.avatars.has(id)) ids.push(id); });
    if (!ids.length) { this.specFollow = null; return; }
    const i = this.specFollow ? ids.indexOf(this.specFollow) : -1;
    this.specFollow = ids[(i + 1) % ids.length];
  }

  /** Over-the-shoulder camera behind an eye position, pulled in front of walls. */
  private shoulderCam(ex: number, ey: number, ez: number, yaw: number, pitch: number, back: number) {
    const fx = Math.sin(yaw) * Math.cos(pitch), fy = -Math.sin(pitch), fz = Math.cos(yaw) * Math.cos(pitch);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    const dx = -fx * back + rx * 0.45, dy = -fy * back + 0.3, dz = -fz * back + rz * 0.45;
    const len = Math.hypot(dx, dy, dz);
    const hit = raycastMap(ex, ey, ez, dx / len, dy / len, dz / len, len);
    const d = hit ? Math.max(0.15, hit.dist - 0.25) : len;
    this.camera.position.set(ex + (dx / len) * d, ey + (dy / len) * d, ez + (dz / len) * d);
    this.camera.rotation.set(pitch, yaw, 0);
  }

  private updateSpectator(dt: number, state: StateView) {
    const sp = this.spec;
    if (!sp.init) { sp.init = true; this.yaw = 0; this.pitch = 0.35; }
    if (this.specFollow) {
      const p = state.players.get(this.specFollow);
      const a = this.avatars.get(this.specFollow);
      if (!p || p.spectator || !a) this.specFollow = null;
      else {
        const s = this.sample(a.samples, this.roomNow() - INTERP_DELAY_MS) ?? { t: 0, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch };
        this.shoulderCam(s.x, s.y + EYE_HEIGHT - (p.crouch ? CROUCH_DROP : 0), s.z, s.yaw, s.pitch, 2.4);
        sp.x = this.camera.position.x; sp.y = this.camera.position.y; sp.z = this.camera.position.z;
        this.yaw = s.yaw; this.pitch = s.pitch;
        const key = `f|${this.specFollow}|${this.locked}`;
        if (key !== this.specKey) {
          this.specKey = key;
          this.hud.setSpectator(this.locked
            ? `Tu suis <b>${escHtml(p.name)}</b> · Clic : joueur suivant · Clic droit : caméra libre · ${keyLabel(this.settings.binds.spectate)} : revenir en jeu`
            : `Tu suis <b>${escHtml(p.name)}</b> · <b>Clique pour reprendre le contrôle</b>`);
        }
        return;
      }
    }
    let f = 0, r = 0, u = 0;
    if (this.locked) {
      if (this.held("forward") || this.key("ArrowUp")) f += 1;
      if (this.held("back") || this.key("ArrowDown")) f -= 1;
      if (this.held("right") || this.key("ArrowRight")) r += 1;
      if (this.held("left") || this.key("ArrowLeft")) r -= 1;
      if (this.held("jump")) u += 1;
      if (this.crouchHeld()) u -= 1;
    }
    const speed = this.held("sprint") ? 26 : 9;
    const cp = Math.cos(this.pitch);
    const fx = Math.sin(this.yaw) * cp, fy = -Math.sin(this.pitch), fz = Math.cos(this.yaw) * cp;
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    sp.x = Math.max(-45, Math.min(45, sp.x + (fx * f + rx * r) * speed * dt));
    sp.y = Math.max(0.3, Math.min(45, sp.y + (fy * f + u) * speed * dt));
    sp.z = Math.max(-45, Math.min(45, sp.z + (fz * f + rz * r) * speed * dt));
    this.camera.position.set(sp.x, sp.y, sp.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    const key = `free|${this.locked}|${this.isOwner}`;
    if (key === this.specKey) return;
    this.specKey = key;
    const back = this.isOwner ? "apparaître ici" : "revenir en jeu";
    if (!this.locked) { this.hud.setSpectator("<b>Clique pour reprendre le contrôle</b> · Échap : menu"); return; }
    this.hud.setSpectator(`Caméra libre · ${keyLabel(this.settings.binds.forward)}${keyLabel(this.settings.binds.left)}${keyLabel(this.settings.binds.back)}${keyLabel(this.settings.binds.right)} · ${keyLabel(this.settings.binds.jump)} / ${keyLabel(this.settings.binds.crouch)} monter / descendre · ${keyLabel(this.settings.binds.sprint)} rapide · Clic : suivre un joueur · <b>${keyLabel(this.settings.binds.spectate)} : ${back}</b>`);
  }

  /** Starts a new killcam frame (30 Hz), or returns null if it is too early. */
  private fr = { dt: 0, renderT: 0, alive: false };

  /** Per-player update of the render loop (an arrow field: no closure allocated per frame). */
  private eachRemote = (p: PlayerView, id: string) => {
    const f = this.kcRec;
    if (id === this.room.sessionId) {
      if (f && this.fr.alive) this.putPose(f, id, this.body.x, this.body.y, this.body.z, this.yaw, this.pitch,
        true, Math.hypot(this.body.vx, this.body.vz) > 1, this.body.crouching, this.weapon);
      return;
    }
    const a = this.avatars.get(id);
    if (!a) return;
    if (p.spectator || this.podium.active) { a.hide(); return; } // the podium shows its own soldiers
    const smp = this.sample(a.samples, this.fr.renderT) ?? { t: 0, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch };
    if (f) this.putPose(f, id, smp.x, smp.y, smp.z, smp.yaw, smp.pitch, p.alive, p.moving, p.crouch, p.weapon);
    // DA: running dust, death burst, spawn-in, level-up (fx derives speed / grounding itself)
    this.fx.remote(id, smp.x, smp.y, smp.z, p.alive, p.level, !isOnlyWeapon(this.cfg) && p.level >= this.state.ladder.length - 1, this.fr.dt, this.moveParams.walkSpeed, !this.killcam);
    if (this.killcam) return;
    a.setWeapon(p.weapon);
    a.setLeader(this.state.leaderId === id);
    a.setHealth(p.hp / this.cfg.maxHp);
    a.update(this.fr.dt, smp, p.moving, p.alive, p.protected, p.crouch);
    if (p.alive && !p.crouch && a.speed > 2 && this.fr.alive) this.remoteStep(a, smp);
  };

  /** Footsteps of someone running nearby; silent when they crouch, slide or are in the air. */
  private remoteStep(a: Avatar, s: Sample) {
    a.stepT -= this.fr.dt * Math.max(0.6, a.speed / this.moveParams.walkSpeed);
    if (a.stepT > 0) return;
    a.stepT = 0.36;
    const c = this.camera.position;
    const dx = s.x - c.x, dy = s.y + 0.3 - c.y, dz = s.z - c.z;
    const dist = Math.hypot(dx, dy, dz);
    if (dist >= STEP_RANGE || dist < 0.01) return;
    if (!raycastMap(s.x, s.y + 0.2, s.z, 0, -1, 0, 0.5)) return; // in the air
    const wall = raycastMap(c.x, c.y, c.z, dx / dist, dy / dist, dz / dist, dist);
    const near = 1 - dist / STEP_RANGE;
    const pan = Math.sin(Math.atan2(dx, dz) - this.yaw) * 0.8 * Math.min(1, Math.hypot(dx, dz) / 2);
    this.sfx.remoteStep(STEP_GAIN * near * (wall ? 0.5 : 1), pan, wall ? STEP_WALL_LOWPASS : 0);
  }

  private nearest = { at: 0, d: 0, found: false, x: 0, z: 0 };
  private nearestPick = (p: PlayerView, id: string) => {
    if (id === this.room.sessionId || !p.alive || p.spectator || p.away) return;
    const n = this.nearest;
    const d = Math.hypot(p.x - this.body.x, p.y - this.body.y, p.z - this.body.z);
    if (!n.found || d < n.d) { n.found = true; n.d = d; n.x = p.x; n.z = p.z; }
  };

  private updateCompass(now: number, on: boolean) {
    const quiet = on && now - this.lastFightAt > QUIET_MS;
    const n = this.nearest;
    if (quiet && now - n.at >= HINT_EVERY_MS) {
      n.at = now; n.found = false;
      this.state.players.forEach(this.nearestPick);
    }
    this.compass.update(on, now, this.body.x, this.body.y + this.eyeHeight(), this.body.z, this.yaw, quiet && n.found, n.x, n.z);
  }

  private beginFrame(now: number): KcFrame | null {
    if (this.kcHead >= 0 && now - this.kcFrames[this.kcHead].t < 30) return null;
    this.kcHead = (this.kcHead + 1) % KC_FRAMES;
    this.kcCount = Math.min(KC_FRAMES, this.kcCount + 1);
    const f = this.kcFrames[this.kcHead];
    f.t = now;
    f.n = 0;
    return f;
  }

  private putPose(f: KcFrame, id: string, x: number, y: number, z: number, yaw: number, pitch: number,
    alive: boolean, moving: boolean, crouch: boolean, weapon: number) {
    if (f.n >= KC_SLOTS) return;
    const o = f.poses[f.n];
    f.ids[f.n++] = id;
    o.x = x; o.y = y; o.z = z; o.yaw = yaw; o.pitch = pitch; o.t = f.t;
    o.alive = alive; o.moving = moving; o.crouch = crouch; o.weapon = weapon;
  }

  private static poseOf(f: KcFrame, id: string): Pose | null {
    for (let i = 0; i < f.n; i++) if (f.ids[i] === id) return f.poses[i];
    return null;
  }

  /** Replays the last seconds before our death, over the killer's shoulder. */
  private playKillcam(dt: number, now: number, state: StateView, alive: boolean) {
    const kc = this.killcam!;
    const t = kc.from + (now - kc.start);
    if (alive || state.phase !== "playing" || t > kc.to + KILLCAM_HOLD_MS) { this.endKillcam(); return; }
    // latest recorded frame at or before the replay time (walk back from the newest)
    const target = Math.min(t, kc.to);
    let f: KcFrame | null = null;
    for (let i = 0; i < this.kcCount; i++) {
      const fr = this.kcFrames[(this.kcHead - i + KC_FRAMES) % KC_FRAMES];
      f = fr;
      if (fr.t <= target) break;
    }
    if (!f) { this.endKillcam(); return; }
    for (const [id, a] of this.avatars) {
      const pose = Game.poseOf(f, id);
      if (!pose) { a.hide(); continue; }
      a.setWeapon(pose.weapon);
      a.setHealth(-1); // the replay has no health: no bar
      a.update(dt, pose, pose.moving, pose.alive, false, pose.crouch);
    }
    const mine = Game.poseOf(f, this.room.sessionId);
    if (mine && this.ghost) {
      this.ghost.setWeapon(mine.weapon);
      this.ghost.update(dt, mine, mine.moving, true, false, mine.crouch);
    }
    const k = Game.poseOf(f, kc.killer);
    this.avatars.get(kc.killer)?.setTagVisible(false);
    if (k) this.shoulderCam(k.x, k.y + EYE_HEIGHT - (k.crouch ? CROUCH_DROP : 0), k.z, k.yaw, k.pitch, 1.7);
    this.camera.fov = (this.settings.fov * Math.PI) / 180;
    this.hud.setKillcam(kc.name);
  }

  private endKillcam() {
    if (this.killcam) this.avatars.get(this.killcam.killer)?.setTagVisible(true);
    this.killcam = null;
    this.ghost?.hide();
    this.hud.setKillcam(null);
  }

  get isOwner() { return this.state?.ownerId === this.room.sessionId; }

  /** Kills needed to win in "Une seule arme" mode, 0 in a ladder match. */
  get killTarget() { return isOnlyWeapon(this.cfg) ? this.cfg.killTarget : 0; }

  openOwnerMenu() { if (!this.devMenu.open) this.toggleDevMenu(); }

  /** Players for the pause screen, best first. */
  pausePlayers() {
    const st = this.state;
    if (!st?.players) return [];
    const rows: { id: string; name: string; color: number; outfit: number; level: number; weapon: number; kills: number; me: boolean; owner: boolean; dummy: boolean; away: boolean; alive: boolean; life: number }[] = [];
    st.players.forEach((p, id) => rows.push({
      id, name: p.name, color: p.color, outfit: p.outfit, level: p.level, weapon: p.weapon, kills: p.kills,
      me: id === this.room.sessionId, owner: id === st.ownerId, dummy: !!p.dummy, away: !!p.away,
      alive: !!p.alive, life: p.life,
    }));
    return rows.sort((a, b) => b.level - a.level || b.kills - a.kills);
  }

  // ---------------------------------------------------------------- input

  private on<K extends keyof DocumentEventMap>(target: Document | HTMLElement, type: K, fn: (e: DocumentEventMap[K]) => void) {
    target.addEventListener(type, fn as EventListener);
    this.disposers.push(() => target.removeEventListener(type, fn as EventListener));
  }

  private bindInput() {
    this.on(document, "pointerlockchange", () => {
      this.locked = document.pointerLockElement === this.canvas;
      if (!this.locked) { this.keys.clear(); this.refreshHeld(); this.mouseDown = false; this.aimDown = false; }
      if (this.locked) this.lockKeyboard();
      if (this.locked && this.devMenu.open) this.devMenu.setOpen(false);
      // Spectator: losing the mouse because the tab/window lost focus is not a pause request.
      const leftPage = document.hidden || !document.hasFocus() || performance.now() - this.blurAt < 400;
      if (!this.locked && this.isSpectator && leftPage) { this.onPause(false); return; }
      this.onPause(!this.locked && !this.devMenu.open);
    });
    const markBlur = () => { this.blurAt = performance.now(); };
    window.addEventListener("blur", markBlur);
    document.addEventListener("visibilitychange", markBlur);
    this.disposers.push(() => { window.removeEventListener("blur", markBlur); document.removeEventListener("visibilitychange", markBlur); });
    this.on(document, "mousemove", (e) => {
      if (!this.locked) return;
      const fovScale = Math.tan(this.camera.fov / 2) / Math.tan((this.settings.fov * Math.PI) / 360);
      const aimK = this.aimDown && this.vm.aim > 0.5 ? this.settings.aimSens : 1;
      const k = 0.0022 * this.settings.sens * fovScale * aimK;
      this.yaw += e.movementX * k;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + e.movementY * k));
      this.vm.look(e.movementX, e.movementY);
    });
    this.on(document, "mousedown", (e) => {
      if (!this.locked) return;
      if (this.me?.spectator) {
        if (e.button === 0) this.followNext();
        if (e.button === 2) this.specFollow = null;
        return;
      }
      if (e.button === 0) { this.mouseDown = true; }
      if (e.button === 2) this.aimDown = true;
      if (e.button === 1) { e.preventDefault(); this.meleePressed = true; }
    });
    this.on(document, "mouseup", (e) => {
      if (e.button === 0) { this.mouseDown = false; this.triggerReleased = true; }
      if (e.button === 2) this.aimDown = false;
    });
    this.on(document, "contextmenu", (e) => e.preventDefault());
    this.on(document, "keydown", (e) => {
      if (e.code === "Tab") { e.preventDefault(); this.showScores = true; return; }
      if (e.code === "F1") { e.preventDefault(); if (!e.repeat) this.debug.toggle(); return; }
      if (e.code === "F2") { e.preventDefault(); if (!e.repeat) this.toggleDevMenu(); return; }
      if (e.code === "Escape" && this.devMenu.open) { this.devMenu.setOpen(false); this.onPause(true); return; }
      if (!this.locked) return;
      if (!e.repeat) {
        if (this.isBind("jump", e.code)) this.jumpPressed = true;
        if (this.isBind("melee", e.code)) this.meleePressed = true;
        if (this.isBind("grenade", e.code) && grenadesEnabled(this.cfg) && !e.repeat) this.nadePress = true;
        if (this.isCrouchKey(e.code)) this.crouchPressed = true;
        if (this.isBind("spectate", e.code) && this.me?.spectator) this.leaveSpectator();
      }
      // While playing, plain keys belong to the game: Firefox's "search when you start typing" (or "/" and "'")
      // would otherwise open its find bar, take the focus and drop the pointer lock. Shortcuts with Ctrl / Cmd /
      // Alt and the F keys stay with the browser.
      if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.code)) e.preventDefault();
      this.keys.add(e.code);
      this.refreshHeld();
      if (this.isBind("reload", e.code) && !this.state?.visit) this.startReload();
    });
    this.on(document, "keyup", (e) => {
      if (e.code === "Tab") { e.preventDefault(); this.showScores = false; }
      this.keys.delete(e.code);
      this.refreshHeld();
      if (this.isBind("grenade", e.code) && this.nadeHeld) { this.nadeHeld = false; this.nadeRelease = true; }
    });
    this.on(this.canvas, "click", () => { if (!this.locked) this.lock(); });
  }

  /** Ctrl can be used to crouch only when the browser lets us capture it (fullscreen + Keyboard Lock API). */
  private lockKeyboard() {
    const kb = (navigator as Navigator & { keyboard?: { lock(codes?: string[]): Promise<void> } }).keyboard;
    if (!kb?.lock || !document.fullscreenElement) { this.keyboardLocked = false; return; }
    kb.lock().then(() => { this.keyboardLocked = true; }, () => { this.keyboardLocked = false; });
  }

  private isCrouchKey(code: string) {
    return this.isBind("crouch", code) || (this.keyboardLocked && !!document.fullscreenElement && (code === "ControlLeft" || code === "ControlRight"));
  }

  private isBind(a: Action, code: string) { return sameKey(this.settings.binds[a], code); }
  private actHeld = new Set<Action>();
  private crouchDown = false;
  /** Called on key events (not per frame): which actions are held right now. */
  private refreshHeld() {
    this.actHeld.clear();
    this.crouchDown = false;
    for (const c of this.keys) {
      for (const a of ACTIONS) if (this.isBind(a.id, c)) this.actHeld.add(a.id);
      if (this.isCrouchKey(c)) this.crouchDown = true;
    }
  }
  private held(a: Action) { return this.actHeld.has(a); }
  private crouchHeld() { return this.crouchDown; }

  private toggleDevMenu() {
    if (this.devMenu.open) {
      this.devMenu.setOpen(false);
      this.lock();
      return;
    }
    if (this.state?.ownerId !== this.room.sessionId) {
      this.hud.toast("Menu dev", "Réservé au créateur de la partie");
      return;
    }
    this.devMenu.setOpen(true);
    this.onPause(false);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  private key(...codes: string[]) {
    for (const c of codes) if (this.keys.has(c)) return true;
    return false;
  }

  // -------------------------------------------------------------- network

  private get state(): StateView { return this.room.state as unknown as StateView; }
  private get me(): PlayerView | undefined { return this.state?.players?.get(this.room.sessionId); }
  private serverNow() { return Date.now() + this.timeOffset; }

  // Room time (`state.t`, ms on the server) against our own clock. Each patch gives `arrival - t`: the
  // delay of that patch plus the constant gap between the two clocks. The smallest of the last two seconds
  // is the patch that came the most directly; `roomLag` follows it slowly, so that the room time shown
  // never jumps. Without `state.t` (older server) the timeline is our own clock, as before.
  private roomLag = 0;
  private roomTimed = false;
  private leads = new Float64Array(64);
  private leadN = 0;

  /** Time of a state on the timeline of the samples; `local`: performance.now() at its arrival. */
  private onStateTime(t: number | undefined, local: number): number {
    if (typeof t !== "number" || t <= 0) { this.roomTimed = false; this.roomLag = 0; return local; }
    const lead = local - t;
    const L = this.leads;
    if (!this.roomTimed || Math.abs(lead - this.roomLag) > 2000) { // first state, or the tab slept
      this.roomTimed = true;
      this.roomLag = lead;
      this.leadN = 0;
    }
    L[this.leadN++ % L.length] = lead;
    let min = lead;
    for (let i = Math.min(this.leadN, L.length) - 1; i >= 0; i--) if (L[i] < min) min = L[i];
    const d = min - this.roomLag;
    this.roomLag += d < -3 ? -3 : d > 1 ? 1 : d;
    return t;
  }

  /** Room time now (performance.now() based), the timeline of the samples of the other players. */
  private roomNow(local = performance.now()) { return local - this.roomLag; }

  /**
   * Time sent with a shot: the room time the other players were drawn at on the frame the trigger was
   * pulled on. The server rewinds to it.
   */
  private shotTime() {
    return this.roomTimed ? this.fr.renderT : this.serverNow() - INTERP_DELAY_MS - this.rtt / 2;
  }

  /** A player changed outfit or colour (pause menu): their character is rebuilt, where it stands. */
  private redress(old: Avatar, p: PlayerView, id: string): Avatar {
    const a = new Avatar(this.scene, id, p.name, p.color, p.outfit, this.weaponMat, this.shadows);
    a.samples = old.samples;
    a.setWeapon(p.weapon);
    old.dispose();
    this.avatars.set(id, a);
    return a;
  }

  private bindNetwork() {
    const room = this.room;
    const cb = Callbacks.get(room as Room<any, any>) as any;
    cb.onAdd("players", (p: PlayerView, id: string) => {
      if (id === room.sessionId) {
        // our own body for the killcam replay: built now, shown only during a killcam
        if (!this.ghost) { this.ghost = new Avatar(this.scene, id, p.name, p.color, p.outfit, this.weaponMat, this.shadows); this.ghost.hide(); }
        return;
      }
      if (this.avatars.has(id)) return;
      const a = new Avatar(this.scene, id, p.name, p.color, p.outfit, this.weaponMat, this.shadows);
      a.setWeapon(p.weapon);
      this.avatars.set(id, a);
    });
    cb.onRemove("players", (_p: PlayerView, id: string) => {
      this.avatars.get(id)?.dispose();
      this.avatars.delete(id);
      this.fx.forget(id);
    });

    room.onStateChange((state: any) => {
      // The positions are dated by the server (`state.t`), not by their arrival: a patch that is late, or
      // two that come together, would otherwise shift or freeze the players on screen.
      const t = this.onStateTime((state as StateView).t, performance.now());
      let othersMoving = false;
      (state as StateView).players.forEach((p, id) => {
        if (id !== room.sessionId && p.alive && p.moving) othersMoving = true;
        let a = this.avatars.get(id);
        if (!a) return;
        if (a.colorIdx !== p.color || a.outfit !== p.outfit) a = this.redress(a, p, id);
        const s = a.samples;
        const prev = s[s.length - 1];
        if (prev && prev.x === p.x && prev.y === p.y && prev.z === p.z && prev.yaw === p.yaw && prev.pitch === p.pitch && t - prev.t < 200) return;
        s.push({ t, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch });
        if (s.length > 30) s.splice(0, s.length - 30);
      });
      this.debug.onPatch(othersMoving);
    });

    room.onMessage("spawn", (m: SpawnMsg) => this.applySpawn(m.life, m.x, m.y, m.z, m.yaw));
    room.onMessage("correct", (m: CorrectMsg) => {
      if (m.life !== this.life) return;
      this.debug.onCorrection();
      this.body.x = m.x; this.body.y = m.y; this.body.z = m.z;
      this.body.vx = this.body.vy = this.body.vz = 0;
      this.pcTrail.clear();
    });
    room.onMessage("pong", (m: PongMsg) => {
      const now = Date.now();
      const rtt = now - m.c;
      this.debug.onPong(m.c, rtt, m.l);
      this.rtt = this.rtt * 0.7 + rtt * 0.3;
      const offset = m.s + rtt / 2 - now;
      this.timeOffset = this.pingTimer === -1 ? offset : this.timeOffset * 0.8 + offset * 0.2;
    });
    room.onMessage("hit", (m: HitConfirmMsg) => {
      this.lastFightAt = performance.now();
      this.hud.hitmarker(m.kill);
      this.sfx.hit(m.head, m.kill);
      if (m.backstab && m.kill) {
        this.backstabAt = performance.now();
        this.hud.toast("Dans le dos !", "Coup de couteau mortel");
      }
    });
    room.onMessage("damaged", (m: DamagedMsg) => {
      const ang = Math.atan2(m.fromX - this.body.x, m.fromZ - this.body.z) - this.yaw;
      this.lastFightAt = performance.now();
      this.hud.damage(ang, m.dmg);
      this.sfx.hurt();
      this.recoilAccum += 0.02;
      this.pitch -= 0.02;
    });
    room.onMessage("kill", (m: KillMsg) => {
      const me = room.sessionId;
      this.hud.killfeed(m.killerName, m.victimName, m.weapon, m.head, m.killer === me || m.victim === me, m.killer === m.victim);
      if (m.victim === me) {
        this.deathBy = m.killer === me ? "Tu t'es fait exploser" : `par ${m.killerName}`;
        this.deathAt = performance.now();
        this.burstLeft = 0;
        if (m.killer !== me && this.settings.killcam && this.avatars.has(m.killer) && this.kcCount > 10) {
          const now = performance.now();
          this.killcam = { killer: m.killer, name: m.killerName, start: now, from: now - KILLCAM_REPLAY_MS, to: now };
        }
      }
      const only = isOnlyWeapon(this.cfg); // no ladder: kills toward cfg.killTarget
      if (m.killer !== me && m.killerOnLast) {
        if (only) this.hud.toast(`${m.killerName} n'a plus qu'un kill à faire !`, "Attention…");
        else this.hud.toast(`${m.killerName} a la dernière arme !`, "Attention…");
      } else if (only && m.killer === me && m.killerOnLast) {
        this.hud.toast("Plus qu'un kill pour gagner !", m.leaderKill ? "Leader abattu : 2 kills" : "");
      }
      if (m.leaderKill) {
        if (m.killer === me) { if (only) { if (!m.killerOnLast) this.hud.toast("Leader abattu !", "Ça compte pour 2 kills"); } else this.leaderBonus = true; }
        else if (m.victim === me) this.hud.toast("Le leader est tombé", `${m.killerName} t'a chassé`);
        else this.hud.toast(`${m.killerName} a abattu le leader`, only ? "+1 kill bonus" : "+1 arme bonus");
      }
      if (m.victim === me && m.demoted && !this.cfg.faaah) this.hud.toast("Rétrogradé !", `Tué au couteau par ${m.killerName}`);
    });
    room.onMessage("nadeBonus", (m: NadeBonusMsg) => {
      this.nadeBonusAt = performance.now();
      // shown with the level-up toast when there is one, alone otherwise
      setTimeout(() => {
        if (performance.now() - this.levelToastAt > 500) this.hud.toast("Grenade rechargée", `${m.streak} kills d'affilée`);
      }, 250);
    });
    room.onMessage("levelup", (m: { level: number }) => {
      this.sfx.levelUp();
      const ladder = [...this.state.ladder];
      const last = ladder.length - 1;
      const left = (last - m.level) * this.cfg.killsPerWeapon + 1;
      const name = WEAPONS[ladder[m.level]]?.name ?? "";
      const sub = m.level === last ? "Dernière arme : un kill pour gagner !" : `Encore ${left} kill${left > 1 ? "s" : ""} pour gagner`;
      const back = performance.now() - this.backstabAt < 1000 ? "Dans le dos ! · " : "";
      const nade = performance.now() - this.nadeBonusAt < 1000 ? " · Grenade rechargée" : "";
      this.levelToastAt = performance.now();
      this.hud.levelUp(this.leaderBonus ? `Leader abattu ! ${name}` : name, back + sub + nade, m.level, m.level === last, !!WEAPONS[ladder[m.level]]?.melee);
      this.leaderBonus = false;
    });
    room.onMessage("progress", (m: ProgressMsg) => {
      this.hud.toast(`${m.progress} / ${m.needed}`, "Encore un kill pour l'arme suivante");
    });
    room.onMessage("shot", (m: ShotFxMsg) => this.remoteShot(m));
    room.onMessage("win", (m: WinMsg) => {
      this.sfx.win();
      this.endStats = m.stats ?? [];
      this.recordHistory(m);
    });
    room.onMessage("nade", (m: NadeMsg) => this.nades.spawn(m.id, m.o, m.v, m.fuse, m.gravity, m.bounce));
    room.onMessage("boom", (m: BoomMsg) => {
      this.nades.explode(m.id, m.x, m.y, m.z, m.r);
      const dx = m.x - this.body.x, dz = m.z - this.body.z;
      const dist = Math.hypot(dx, m.y - this.body.y, dz);
      this.sfx.explosion(1 / (1 + dist * 0.08), Math.sin(Math.atan2(dx, dz) - this.yaw) * 0.8);
      if (dist < m.r * 2.5 && this.isAlive()) { // camera kick
        const k = 1 - dist / (m.r * 2.5);
        this.recoilAccum += 0.05 * k;
        this.pitch -= 0.05 * k;
      }
    });
    room.onMessage("faaah", (m: FaaahMsg) => this.onFaaah(m));
    room.onMessage("devlog", (m: DevLogMsg) => this.hud.devlog(m.by, m.text));
    room.onMessage("restart", () => { this.endStats = []; this.hud.clearKillHistory(); this.hud.toast("Nouvelle partie !", "Bonne chance"); });
    this.pingTimer = -1;
    this.sendPing();
  }

  private sendPing() {
    const c = Date.now();
    this.debug.onPingSent(c);
    this.room.send("ping", c);
  }

  private applySpawn(life: number, x: number, y: number, z: number, yaw: number) {
    if (life < this.life) return;
    if (life > this.life) { this.hud.spawnIn(); this.fx.spawnIn(x, y, z); } // DA: spawn-in effect
    this.life = life;
    this.lastFightAt = performance.now();
    this.compass.clear();
    resetMoveState(this.body, x, y, z);
    this.pcTrail.clear();
    this.eyeDrop = 0;
    this.yaw = yaw;
    this.pitch = 0;
    this.recoilAccum = 0;
    const w = WEAPONS[this.weapon];
    this.ammo = w.magSize;
    this.reloadUntil = 0;
    this.sfx.cancelReload();
    this.burstLeft = 0;
    this.lastSent = "";
  }

  // ------------------------------------------------------------- shooting

  private startReload() {
    const w = WEAPONS[this.weapon];
    if (!w.magSize || this.reloadUntil || this.ammo >= w.magSize || !this.isAlive()) return;
    this.reloadUntil = performance.now() + w.reloadMs;
    this.burstLeft = 0;
    this.room.send("reload");
    this.vm.startReload(w.reloadMs);
    this.sfx.reload(w.reloadMs, w.id);
  }

  private viewDir(pitch: number, yaw: number): Vector3 {
    const cp = Math.cos(pitch);
    return new Vector3(Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp);
  }

  private fireOne(w: WeaponDef) {
    if (w.magSize && !this.state.dev?.infiniteAmmo) this.ammo--;
    const spread = this.currentSpread(w);

    const fwd = this.viewDir(this.pitch, this.yaw);
    const right = new Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const up = Vector3.Cross(fwd, right).normalize();
    const eye = new Vector3(this.body.x, this.body.y + this.eyeHeight(), this.body.z);

    const dirs: [number, number, number][] = [];
    for (let i = 0; i < w.pellets; i++) {
      const a = Math.tan(spread * Math.sqrt(Math.random()));
      const phi = Math.random() * Math.PI * 2;
      const d = fwd.add(right.scale(Math.cos(phi) * a)).add(up.scale(Math.sin(phi) * a)).normalize();
      dirs.push([d.x, d.y, d.z]);
    }

    this.room.send("shoot", {
      life: this.life, level: this.level, o: [eye.x, eye.y, eye.z], d: dirs,
      t: this.shotTime(),
    } satisfies ShootMsg);

    // Local, cosmetic prediction of the impacts.
    const muzzle = this.vm.muzzleWorld();
    for (const [dx, dy, dz] of dirs) {
      const wall = raycastMap(eye.x, eye.y, eye.z, dx, dy, dz, w.range);
      let dist = wall ? wall.dist : w.range;
      let blood = false;
      for (const a of this.avatars.values()) {
        if (!a.root.isEnabled()) continue;
        const p = a.root.position;
        const hit = rayPlayer(eye.x, eye.y, eye.z, dx, dy, dz, p.x, p.y, p.z, dist, !!this.state.players.get(a.id)?.crouch);
        if (hit && hit.dist < dist) { dist = hit.dist; blood = true; }
      }
      const end = new Vector3(eye.x + dx * dist, eye.y + dy * dist, eye.z + dz * dist);
      if (!w.melee) this.fx.tracer(muzzle, end);
      if (blood || wall && wall.dist <= dist + 1e-3) this.fx.impact(end, blood ? null : wall!.normal, blood, blood ? new Vector3(dx, dy, dz) : undefined);
      if (blood && w.melee) this.sfx.knifeHit();
    }

    if (!w.melee) {
      this.lastFightAt = performance.now();
      this.fx.muzzleFlash(muzzle, 0.12, 1, fwd);
      if (!w.id.includes("revolver") && w.id !== "shotgun") this.fx.casing(muzzle.subtract(fwd.scale(0.3)).addInPlace(right.scale(0.03)).addInPlaceFromFloats(0, -0.02, 0), right);
    }
    this.sfx.shot(w);
    this.vm.fire(w.recoil);
    // recoil: kick the view up; it recovers over time
    this.recoilAccum += w.recoil;
    this.pitch -= w.recoil;
    this.yaw += (Math.random() - 0.5) * w.recoil * 0.4;

    if (w.magSize && this.ammo <= 0) this.startReload();
  }

  /** Current cone half-angle (radians) for weapon w, given the movement state. */
  private currentSpread(w: WeaponDef): number {
    let spread = this.vm.aim > 0.6 ? w.aimSpread : w.spread;
    const moving = Math.hypot(this.body.vx, this.body.vz) > 1;
    if (moving && this.body.slideT <= 0 && !this.body.crouching) spread *= w.moveSpreadMult;
    const mp = this.moveParams;
    if (!this.body.onGround) spread *= mp.airSpread;
    else if (this.body.sprinting) spread *= mp.sprintSpread;
    else if (this.body.crouching && this.body.slideT <= 0) spread *= mp.crouchSpread;
    return spread;
  }

  /** Eye height above the feet, lowered smoothly when crouching. */
  private eyeHeight() {
    return EYE_HEIGHT - this.eyeDrop;
  }

  /** ms before our next grenade (0 = ready). */
  private grenadeReadyIn(now: number, nadeAt: number) {
    return Math.max(0, nadeAt - this.serverNow(), this.nadeLockUntil - now);
  }

  /** Grenade release point and velocity for the current view. */
  private throwParams(): { o: [number, number, number]; v: [number, number, number] } {
    const d = this.viewDir(this.pitch, this.yaw);
    const ex = this.body.x, ey = this.body.y + this.eyeHeight(), ez = this.body.z;
    // released from the right hand (below and to the right of the eyes) so the arc is seen from the side
    const rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
    let o: [number, number, number] = [ex + rx * 0.3 + d.x * 0.3, ey - 0.25 + d.y * 0.3, ez + rz * 0.3 + d.z * 0.3];
    const hx = o[0] - ex, hy = o[1] - ey, hz = o[2] - ez, hl = Math.hypot(hx, hy, hz);
    if (raycastMap(ex, ey, ez, hx / hl, hy / hl, hz / hl, hl + GRENADE_RADIUS)) o = [ex, ey, ez]; // hand in a wall

    const v = throwVelocity([d.x, d.y, d.z], [this.body.vx, this.body.vy, this.body.vz], this.moveParams.nadeSpeed);
    return { o, v };
  }

  /**
   * G pressed: the grenade is pinned and its fuse starts (cooking). G held: trajectory preview with
   * the fuse left. G released: throw. Held too long, it goes off in the hand (decided by the server).
   */
  private handleGrenade(now: number, control: boolean, nadeAt: number) {
    this.vm.nadeHeld = this.nadeHeld; // grenade in hand in the viewmodel (state from the key events)
    const mp = this.moveParams;
    if (this.nadePress) {
      this.nadePress = false;
      if (control && !this.cookStart && this.grenadeReadyIn(now, nadeAt) <= 0) {
        this.nadeHeld = true;
        this.cookStart = now;
        this.nextBeepAt = now + 250;
        this.room.send("cook", { life: this.life } satisfies CookMsg);
        this.sfx.pin();
      }
    }
    const left = this.cookStart ? mp.nadeFuse - (now - this.cookStart) / 1000 : 0;
    if (this.cookStart && (!control || left <= 0)) {
      // died, opened a menu or cooked too long: no throw, the server drops it or makes it go off
      this.cookStart = 0;
      this.nadeHeld = false;
      this.nadeRelease = false;
      this.nadeLockUntil = now + 600; // until the server's recharge time arrives
    }
    if (this.nadeHeld) {
      const k01 = 1 - left / mp.nadeFuse;
      if (now >= this.nextBeepAt) {
        this.sfx.nadeBeep(k01);
        this.nextBeepAt = now + 120 + 380 * (1 - k01);
      }
      const fuse = Math.round(left * 10) / 10; // re-simulate at most every 0.1 s of fuse
      const { o, v } = this.throwParams();
      const k = this.previewIn, g = mp.gravity * mp.nadeGravity;
      const same = Math.abs(k[0] - o[0]) + Math.abs(k[1] - o[1]) + Math.abs(k[2] - o[2]) +
        Math.abs(k[3] - v[0]) + Math.abs(k[4] - v[1]) + Math.abs(k[5] - v[2]) < 0.005 &&
        k[6] === fuse && k[7] === g && k[8] === mp.nadeBounce;
      if ((!same || !this.previewShown) && now - this.previewAt >= 33) {
        k[0] = o[0]; k[1] = o[1]; k[2] = o[2]; k[3] = v[0]; k[4] = v[1]; k[5] = v[2];
        k[6] = fuse; k[7] = g; k[8] = mp.nadeBounce;
        this.previewShown = true;
        this.previewAt = now;
        simulateGrenade(o, v, Math.max(0.05, fuse), g, mp.nadeBounce, undefined, this.previewPath);
        this.nades.setPreview(this.previewPath);
      }
    } else if (this.previewShown) {
      this.previewShown = false;
      this.nades.setPreview(null);
    }
    if (!this.nadeRelease) return;
    this.nadeRelease = false;
    if (!this.cookStart) return;
    this.cookStart = 0;
    if (!control || left <= 0.05) return;
    const { o, v } = this.throwParams();
    this.room.send("throw", { life: this.life, o, v } satisfies ThrowMsg);
    this.nades.spawn(this.room.sessionId, o, v, left, mp.gravity * mp.nadeGravity, mp.nadeBounce);
    this.nadeLockUntil = now + 450; // until the server's recharge time arrives
    this.vm.throwNade();
  }


  /** Quick knife attack (V / middle click), whatever the current weapon. */
  private handleQuickMelee(now: number, control: boolean) {
    const pressed = this.meleePressed;
    this.meleePressed = false;
    if (!pressed || !control || now < this.meleeReadyAt || WEAPONS[this.weapon]?.melee) return;
    this.meleeUntil = now + QUICK_MELEE_MS;
    this.meleeReadyAt = now + QUICK_MELEE_COOLDOWN_MS;
    this.burstLeft = 0;
    const knife = WEAPONS[KNIFE_INDEX];
    const d = this.viewDir(this.pitch, this.yaw);
    const eye = new Vector3(this.body.x, this.body.y + this.eyeHeight(), this.body.z);
    this.room.send("melee", {
      life: this.life, o: [eye.x, eye.y, eye.z], d: [d.x, d.y, d.z],
      t: this.shotTime(),
    } satisfies MeleeMsg);
    this.vm.quickStrike();
    this.sfx.shot(knife);
    // local, cosmetic: blood if the stab looks like it connects
    // same fan of rays as the server (meleeDirs)
    for (const [rx, ry, rz] of meleeDirs(d.x, d.y, d.z)) {
      const wall = raycastMap(eye.x, eye.y, eye.z, rx, ry, rz, knife.range);
      const reach = wall ? wall.dist : knife.range;
      let best = reach;
      for (const a of this.avatars.values()) {
        if (!a.root.isEnabled()) continue;
        const p = a.root.position;
        const hit = rayPlayer(eye.x, eye.y, eye.z, rx, ry, rz, p.x, p.y, p.z, best, !!this.state.players.get(a.id)?.crouch);
        if (hit) best = hit.dist;
      }
      if (best < reach) { this.fx.impact(new Vector3(eye.x + rx * best, eye.y + ry * best, eye.z + rz * best), null, true, new Vector3(rx, ry, rz)); this.sfx.knifeHit(); break; }
    }
  }

  private handleShooting(now: number, canShoot: boolean) {
    const w = WEAPONS[this.weapon];
    if (this.reloadUntil && now >= this.reloadUntil) {
      this.reloadUntil = 0;
      this.ammo = w.magSize;
    }
    if (!canShoot || this.reloadUntil) { this.burstLeft = 0; return; }

    if (this.burstLeft > 0 && now >= this.nextBurstAt) {
      if (this.ammo > 0) {
        this.fireOne(w);
        this.burstLeft--;
        this.nextBurstAt = cadence(this.nextBurstAt, now) + (w.burstIntervalMs ?? 70);
      } else this.burstLeft = 0;
    }
    if (this.mouseDown && now >= this.nextFireAt && this.burstLeft === 0 && (w.auto || this.triggerReleased)) {
      this.triggerReleased = false;
      if (w.magSize && this.ammo <= 0) {
        this.sfx.dry();
        this.startReload();
        return;
      }
      this.nextFireAt = cadence(this.nextFireAt, now) + w.fireIntervalMs;
      this.fireOne(w);
      if (w.burst) {
        this.burstLeft = w.burst - 1;
        this.nextBurstAt = now + (w.burstIntervalMs ?? 70);
      }
    }
  }

  private onFaaah(m: FaaahMsg) {
    const strong = m.reason === "knife" || m.reason === "demoted" || m.reason === "lastWeapon" || m.reason === "last";
    // Pitch climbs with the death streak, plus a little randomness.
    const self = m.reason === "selfNade";
    // own grenade: low and slow ("deflated"), on top of the strong version
    const rate = self ? 0.62 : (1 + Math.min(0.5, 0.07 * Math.max(0, m.streak - 1))) * (0.9 + Math.random() * 0.2);
    const base = strong || self ? 1.4 : 0.9;
    if (self && m.id !== this.room.sessionId) {
      const name = this.state.players.get(m.id)?.name ?? "Quelqu'un";
      this.hud.toast(`${name} s'est fait exploser tout seul`, "Sa propre grenade…");
    }
    if (m.id === this.room.sessionId) {
      this.sfx.faaah(base, 0, rate);
      const a = "A".repeat(3 + (strong || self ? 3 : 0) + Math.min(5, Math.max(0, m.streak - 1)));
      const sub = {
        death: m.streak >= 2 ? `${m.streak} morts d'affilée` : "",
        knife: "Au couteau !",
        demoted: "Rétrogradé !",
        lastWeapon: "Si près du but…",
        whiff: "Tout le chargeur dans le vide",
        last: "Dernier de la partie",
        selfNade: "Ta propre grenade…",
      }[m.reason];
      this.hud.faaah(`F${a}H`, sub, strong || self);
      return;
    }
    const dx = m.x - this.body.x, dz = m.z - this.body.z;
    const dist = Math.hypot(dx, dz);
    const rel = Math.atan2(dx, dz) - this.yaw;
    this.sfx.faaah(base / (1 + dist * 0.05), Math.sin(rel) * 0.8, rate);
  }

  private remoteShot(m: ShotFxMsg) {
    const w = WEAPONS[m.w];
    if (!w) return;
    if (!w.melee) this.compass.shot(m.id, this.state.players.get(m.id)?.color ?? 0, m.o[0], m.o[1], m.o[2], performance.now());
    const a = this.avatars.get(m.id);
    let from = new Vector3(m.o[0], m.o[1], m.o[2]);
    if (a && a.root.isEnabled()) {
      a.setWeapon(m.w);
      a.fired();
      from = a.muzzle.getAbsolutePosition().clone();
      const e0 = m.e[0];
      const dir = e0 ? new Vector3(e0[0] - from.x, e0[1] - from.y, e0[2] - from.z).normalize() : undefined;
      if (!w.melee) this.fx.muzzleFlash(from, 0.3, 0, dir);
    }
    m.e.forEach((e, i) => {
      const end = new Vector3(e[0], e[1], e[2]);
      if (!w.melee) this.fx.tracer(from, end);
      if (m.hitPlayer[i]) {
        const d = end.subtract(new Vector3(m.o[0], m.o[1], m.o[2]));
        this.fx.impact(end, null, true, d.lengthSquared() > 1e-4 ? d.normalize() : undefined);
      }
      else {
        const d = end.subtract(new Vector3(m.o[0], m.o[1], m.o[2]));
        const len = d.length();
        if (len > 0.01 && len < w.range - 0.01) {
          d.scaleInPlace(1 / len);
          const hit = raycastMap(m.o[0], m.o[1], m.o[2], d.x, d.y, d.z, len + 0.05);
          this.fx.impact(end, hit ? hit.normal : null, false);
        }
      }
    });
    const dx = m.o[0] - this.body.x, dz = m.o[2] - this.body.z;
    const dist = Math.hypot(dx, dz);
    const rel = Math.atan2(dx, dz) - this.yaw;
    this.sfx.shot(w, 1 / (1 + dist * 0.06), Math.sin(rel) * 0.8, dist, m.id);
  }

  // ---------------------------------------------------------------- frame

  private isAlive(): boolean {
    const me = this.me;
    if (!me || me.spectator) return false;
    return this.life > me.life || (me.life === this.life && me.alive);
  }

  private update(dt: number) {
    const now = performance.now();
    const me = this.me;
    const state = this.state;
    if (!me || !state) return;
    this.syncMap(); // before any movement: the map may have changed with this patch
    this.syncSky();

    // Spawn fallback (if the state arrives before / without the spawn message).
    if (me.alive && me.life > this.life) this.applySpawn(me.life, me.x, me.y, me.z, me.yaw);

    if (me.level !== this.level || me.weapon !== this.weapon) {
      if (me.level > this.level) this.vm.present();
      this.level = me.level;
      this.weapon = me.weapon;
      const w = WEAPONS[this.weapon];
      this.ammo = w.magSize;
      this.reloadUntil = 0;
      this.sfx.cancelReload();
      this.burstLeft = 0;
      this.nextFireAt = now + 250;
    }
    if (me.color !== this.myColor) { this.myColor = me.color; this.vm.setColor(PLAYER_COLORS[me.color % PLAYER_COLORS.length]); }
    if (this.ghost && !this.killcam && (this.ghost.colorIdx !== me.color || this.ghost.outfit !== me.outfit)) {
      this.ghost.dispose(); // our killcam body follows our outfit and colour
      this.ghost = new Avatar(this.scene, this.room.sessionId, me.name, me.color, me.outfit, this.weaponMat, this.shadows);
      this.ghost.hide();
    }
    const cfg = this.cfg;
    const only = isOnlyWeapon(cfg); // one weapon for the whole match: no "last weapon" look
    this.vm.setWeapon(this.weapon, false, !only && this.level === state.ladder.length - 1);
    const w = WEAPONS[this.weapon];

    const alive = this.isAlive();
    const playing = state.phase === "playing";
    const control = alive && playing && this.locked;
    const visit = !!state.visit; // a walk: no weapon in the hands, on the others or on the HUD
    const armed = control && !visit;
    Avatar.unarmed = visit;
    this.hud.setVisit(visit);

    // --- movement
    const mv = state.move;
    let moveChanged = this.moveMods !== (cfg.lowGravity ? 1 : 0) + (cfg.fast ? 2 : 0);
    if (mv) for (const k of MOVE_KEYS) if (this.baseMove[k] !== mv[k]) { this.baseMove[k] = mv[k]; moveChanged = true; }
    if (moveChanged) {
      this.moveMods = (cfg.lowGravity ? 1 : 0) + (cfg.fast ? 2 : 0);
      this.moveParams = applyModifiers(this.baseMove, cfg);
      Avatar.walkSpeed = this.moveParams.walkSpeed; // remote players above it are shown sprinting
    }
    let fx = 0, fz = 0;
    if (control) {
      if (this.held("forward") || this.key("ArrowUp")) fz += 1;
      if (this.held("back") || this.key("ArrowDown")) fz -= 1;
      if (this.held("right") || this.key("ArrowRight")) fx += 1;
      if (this.held("left") || this.key("ArrowLeft")) fx -= 1;
    }

    if (alive) {
      const px = this.body.x, pz = this.body.z;
      this.pcTrail.push(now, px, pz);
      const ev = stepMove(this.body, {
        fx, fz, yaw: this.yaw,
        sprint: control && this.held("sprint"),
        crouch: control && this.crouchHeld(),
        crouchPressed: control && this.crouchPressed,
        jumpPressed: control && this.jumpPressed,
        aiming: armed && this.aimDown && !w.melee,
      }, this.moveParams, dt);
      if (playerCollisionOn(this.moveParams) && !me.protected) {
        this.pcCount = 0;
        this.pcNow = this.roomNow(now);
        state.players.forEach(this.eachSolid);
        collidePlayers(this.body, px, pz, this.pcSolids, this.pcCount, this.moveParams, dt);
      }
      if (ev.launched) this.sfx.trampoline();
      else if (ev.landed > 6) this.sfx.jumpLand();

      const speed = Math.hypot(this.body.vx, this.body.vz);
      if (this.body.onGround && speed > 2 && this.body.slideT <= 0 && !this.body.crouching) {
        this.stepTimer -= dt * Math.max(0.6, speed / this.moveParams.walkSpeed);
        if (this.stepTimer <= 0) { this.sfx.step(); this.stepTimer = 0.36; }
      }
    } else {
      this.body.crouching = false;
      this.body.sprinting = false;
      this.body.slideT = 0;
    }
    this.jumpPressed = false;
    this.crouchPressed = false;
    this.eyeDrop += ((this.body.crouching ? CROUCH_DROP : 0) - this.eyeDrop) * Math.min(1, dt * 14);

    // --- recoil recovery
    if (this.recoilAccum > 0) {
      const r = this.recoilAccum * Math.min(1, dt * 7);
      this.recoilAccum -= r;
      this.pitch += r;
    }

    // --- camera
    const aiming = armed && this.aimDown && !w.melee && !this.reloadUntil;
    const baseFov = (this.settings.fov * Math.PI) / 180;
    const zoom = BASE_AIM_FOV / w.aimFov;
    const aimFov = 2 * Math.atan(Math.tan(baseFov / 2) / zoom);
    const sprintBonus = this.body.sprinting && Math.hypot(this.body.vx, this.body.vz) > this.moveParams.walkSpeed ? this.moveParams.sprintFov * Math.PI / 180 : 0;
    this.sprintFov += (sprintBonus - this.sprintFov) * Math.min(1, dt * 8);
    const targetFov = aiming ? aimFov : baseFov + this.sprintFov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
    this.camera.position.set(this.body.x, this.body.y + this.eyeHeight(), this.body.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    // DA sprint feel: edge streaks + light camera sway, off when aiming
    const sprintK = this.hud.sprint(dt, alive && !aiming && this.body.sprinting && this.body.onGround && Math.hypot(this.body.vx, this.body.vz) > this.moveParams.walkSpeed);
    if (sprintK > 0) {
      this.sprintPhase += dt * 12;
      this.camera.position.y += Math.abs(Math.sin(this.sprintPhase)) * 0.03 * sprintK;
      this.camera.rotation.z = Math.sin(this.sprintPhase) * 0.007 * sprintK;
    }
    if (!alive && this.deathAt && !me.spectator) {
      // death cam: sink and tilt
      const k = Math.min(1, (now - this.deathAt) / 500);
      this.camera.position.y -= k * 1.2;
      this.camera.rotation.z = k * 0.5;
    }
    if (me.spectator) {
      if (this.killcam) this.endKillcam();
      this.camera.fov = baseFov;
      this.updateSpectator(dt, state);
    } else {
      this.spec.init = false;
      this.specFollow = null;
      if (this.specKey) { this.specKey = ""; this.hud.setSpectator(null); }
    }

    // --- shooting
    this.handleQuickMelee(now, armed);
    this.handleGrenade(now, armed, me.nadeAt);
    this.handleShooting(now, armed && now >= this.meleeUntil && !this.nadeHeld);

    // --- network: send our position
    // Sent on a steady beat: the time left over after a send counts towards the next one, and 2 ms of slack
    // absorb the jitter of the frames. Restarting from `now` made a 60 Hz screen (two frames = 33.3 ms, as
    // often just under as just over) wait a third frame half of the time: 20 Hz, uneven.
    if (alive && now - this.lastInputAt >= INPUT_RATE_MS - 2) {
      this.lastInputAt = now - this.lastInputAt > 2 * INPUT_RATE_MS ? now : this.lastInputAt + INPUT_RATE_MS;
      const moving = Math.hypot(this.body.vx, this.body.vz) > 1;
      const crouch = this.body.crouching;
      const msg: InputMsg = {
        life: this.life,
        x: +this.body.x.toFixed(3), y: +this.body.y.toFixed(3), z: +this.body.z.toFixed(3),
        yaw: +this.yaw.toFixed(3), pitch: +this.pitch.toFixed(3), moving, crouch,
      };
      const key = `${msg.x},${msg.y},${msg.z},${msg.yaw},${msg.pitch},${moving},${crouch}`;
      if (key !== this.lastSent || now - this.lastSentAt > 500) {
        this.room.send("input", msg);
        this.lastSent = key;
        this.lastSentAt = now;
      }
    }
    this.pingTimer += dt;
    if (this.pingTimer > (this.debug.visible ? 0.5 : 2)) { this.pingTimer = 0; this.sendPing(); }

    // --- remote players
    const renderT = this.roomNow(now) - INTERP_DELAY_MS;
    this.fr.dt = dt; this.fr.renderT = renderT; this.fr.alive = alive;
    this.kcRec = this.killcam ? null : this.beginFrame(now);
    state.players.forEach(this.eachRemote);
    if (this.killcam) this.playKillcam(dt, now, state, alive);


    this.fx.update(dt);
    this.nades.update(dt);
    const scoped = aiming && w.id === "sniper" && this.vm.aim > 0.9;
    this.vm.update(dt, Math.hypot(this.body.vx, this.body.vz) > 1, this.body.onGround, aiming, scoped || !alive || this.podium.active || visit);

    // --- HUD
    this.hud.setHp(alive ? me.hp : 0, cfg.maxHp);
    const ladder = this.ladderView(state.ladder);
    if (only) {
      const lead = this.onlyLeader();
      this.hud.setOnlyWeapon(this.weapon, me.kills, cfg.killTarget, lead && lead !== me ? lead.name : "", lead ? lead.kills : 0);
    } else this.hud.setLadder(ladder, this.level, me.progress, cfg.killsPerWeapon);
    this.hud.setTimer(state.endsAt && state.phase === "playing" ? Math.max(0, state.endsAt - this.serverNow()) : -1);
    this.hud.setAmmo(this.ammo, w.magSize, !!this.reloadUntil);
    if (this.cookStart) {
      const left = this.moveParams.nadeFuse - (now - this.cookStart) / 1000;
      this.hud.setGrenadeCook(left);
      this.hud.setCookGauge(left, this.moveParams.nadeFuse);
    } else {
      this.hud.setCookGauge(null);
      this.hud.setGrenade(grenadesEnabled(this.cfg) ? Math.ceil(this.grenadeReadyIn(now, me.nadeAt) / 1000) : -1);
    }
    this.updateCompass(now, alive && playing && !visit && cfg.compass);
    this.hud.setScope(scoped);
    this.hud.setAds(this.vm.aim > 0.5);
    this.hud.setProtected(alive && me.protected);
    const amLeader = state.leaderId === this.room.sessionId;
    if (amLeader && !this.wasLeader) this.hud.toast("Tu es le leader 👑", "Tout le monde te voit à travers les murs !");
    this.wasLeader = amLeader;
    const spread = this.currentSpread(w);
    const px = Math.tan(spread) / Math.tan(this.camera.fov / 2) * (this.canvasWidth / 2);
    this.hud.setSpread(4 + px);
    this.hud.tick(dt, alive ? me.hp / cfg.maxHp * 100 : 100);

    const respawnMs = state.dev?.fastRespawn ? 800 : Math.max(500, cfg.respawnSec * 1000);
    const respawnSec = Math.max(0, Math.ceil((respawnMs - (now - this.deathAt)) / 1000));
    this.hud.death(!alive && playing && !me.spectator && !this.killcam, this.deathBy, respawnSec);

    // Score rows are only built (and sorted) while a screen that shows them is up.
    const ended = state.phase === "ended";
    const showScores = this.showScores && !ended;
    const rows = ended || showScores ? this.scoreRows() : NO_ROWS;
    if (ended) {
      const wi = rows.findIndex((r) => r.name === state.winner);
      if (wi > 0) rows.unshift(...rows.splice(wi, 1));
    }
    // End of match: the 3D podium drives the camera. Window 16:10 or wider: the stats card shows at once on
    // the right and the podium is framed in the space left of it.
    const side = this.engine.getAspectRatio(this.camera) >= 1.6;
    this.podium.shift = side ? -0.4 : 0; this.podium.zoom = side ? 1.3 : 1;
    // narrower: the card would hide the podium, so the podium has the screen alone for a few seconds first
    const podiumIntro = this.podium.sync(ended, rows, dt, this.camera, END_SCREEN_MS - (state.restartAt - this.serverNow()));
    this.hud.end(ended && (side || !podiumIntro), state.winner, rows, Math.max(0, Math.ceil((state.restartAt - this.serverNow()) / 1000)), this.endStats, this.room.sessionId, side, state.nextMapId ? getMap(state.nextMapId).name : "");
    this.hud.scoreboard(showScores, rows, this.room.sessionId, showScores ? settingsSummary(cfg, ladder[0], true, state.mapId, state) : "", only ? cfg.killTarget : 0);

    const dev = state.dev;
    let dummies = 0, gods = 0, players = 0;
    state.players.forEach((p) => { players++; if (p.dummy) dummies++; if (p.god) gods++; });
    // the badge text is rebuilt only when one of its inputs changes
    const devKey = (dev?.closeSpawn ? 1 : 0) | (dev?.infiniteAmmo ? 2 : 0) | (dev?.fastRespawn ? 4 : 0) | (dummies << 3) | (gods << 11);
    if (devKey !== this.devKey) {
      this.devKey = devKey;
      const flags = [
        dev?.closeSpawn && "spawn proche", dev?.infiniteAmmo && "munitions infinies",
        dev?.fastRespawn && "réapparition rapide", dummies && `${dummies} mannequin${dummies > 1 ? "s" : ""}`,
        gods && `${gods} invincible${gods > 1 ? "s" : ""}`,
      ].filter(Boolean) as string[];
      this.hud.setDevBadge(flags.join(" · "));
    }
    if (this.devMenu.open) {
      if (state.ownerId !== this.room.sessionId) this.toggleDevMenu();
      else this.devMenu.update({
        closeSpawn: !!dev?.closeSpawn, infiniteAmmo: !!dev?.infiniteAmmo, fastRespawn: !!dev?.fastRespawn,
        god: !!me.god, level: this.level, ladder, dummies, alive, settings: cfg,
        move: { ...this.baseMove },
      });
    }

    if (this.debug.visible) {
      let interp = 0, n = 0;
      for (const a of this.avatars.values()) { interp += a.samples.filter((s) => s.t >= renderT).length; n++; }
      this.debug.update(dt, {
        x: this.body.x, y: this.body.y, z: this.body.z, speed: Math.hypot(this.body.vx, this.body.vz),
        onGround: this.body.onGround, life: this.life, alive, level: this.level, ammo: this.ammo,
        reloading: !!this.reloadUntil, phase: state.phase, players,
        timeOffset: this.timeOffset, interpSamples: n ? Math.round(interp / n) : 0,
      });
    }
  }

  private get cfg(): GameSettings {
    const json = this.state?.settings ?? "";
    if (json !== this.cfgJson) {
      this.cfgJson = json;
      try { this.cfgCache = { ...DEFAULT_SETTINGS, ...JSON.parse(json || "{}") }; } catch { this.cfgCache = DEFAULT_SETTINGS; }
    }
    return this.cfgCache;
  }

  private sample(s: Sample[], t: number): Sample | null {
    if (!s.length) return null;
    if (t <= s[0].t) return s[0];
    for (let i = s.length - 1; i >= 0; i--) {
      if (s[i].t <= t) {
        const a = s[i], b = s[i + 1];
        if (!b) return a;
        if (Math.hypot(b.x - a.x, b.z - a.z) > 4) return b; // teleport (respawn)
        const k = (t - a.t) / (b.t - a.t || 1);
        let dyaw = b.yaw - a.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        return {
          t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k,
          yaw: a.yaw + dyaw * k, pitch: a.pitch + (b.pitch - a.pitch) * k,
        };
      }
    }
    return s[0];
  }

  /** The ladder as a plain array, re-created only when the server changes it. */
  private ladderView(src: ArrayLike<number>): number[] {
    const cur = this.ladderCache;
    let same = cur.length === src.length;
    for (let i = 0; same && i < cur.length; i++) same = cur[i] === src[i];
    if (!same) this.ladderCache = Array.from(src);
    return this.ladderCache;
  }

  /** "Une seule arme": the player with the most kills (first found on a tie), without allocating. */
  private onlyLeader(): PlayerView | null {
    this.leadBest = null;
    this.state.players.forEach(this.leadPick);
    return this.leadBest;
  }
  private leadBest: PlayerView | null = null;
  private leadPick = (p: PlayerView) => {
    if (!p.spectator && !p.dummy && (!this.leadBest || p.kills > this.leadBest.kills)) this.leadBest = p;
  };

  private scoreRows(): ScoreRow[] {
    const rows: ScoreRow[] = [];
    this.state.players.forEach((p, id) => !p.spectator && rows.push({
      id, name: p.name, color: p.color, outfit: p.outfit, level: p.level, weapon: p.weapon, kills: p.kills, deaths: p.deaths, alive: p.alive, away: !!p.away,
    }));
    rows.sort((a, b) => b.level - a.level || b.kills - a.kills || a.deaths - b.deaths);
    return rows;
  }

  dispose() {
    this.disposers.forEach((d) => d());
    this.debug.dispose();
    this.podium.dispose(); // also gives the HUD back if we leave during the celebration
    this.nades.dispose();
    this.weather?.dispose();
    this.devMenu.dispose();
    if (document.pointerLockElement) document.exitPointerLock();
    for (const a of this.avatars.values()) a.dispose();
    this.ghost?.dispose();
    this.avatars.clear();
    this.hud.show(false);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
