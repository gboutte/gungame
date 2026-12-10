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
  EYE_HEIGHT, INPUT_RATE_MS, INTERP_DELAY_MS, RESPAWN_DELAY_MS, CROUCH_DROP, PLAYER_COLORS,
} from "../shared/constants";
import {
  WEAPONS, KNIFE_INDEX, QUICK_MELEE_MS, QUICK_MELEE_COOLDOWN_MS, type WeaponDef,
} from "../shared/weapons";
import { DEFAULT_SETTINGS, grenadesEnabled, settingsSummary, type GameSettings } from "../shared/settings";
import { raycastMap, rayPlayer } from "../shared/physics";
import {
  DEFAULT_MOVE, MOVE_KEYS, applyModifiers, newMoveState, resetMoveState, stepMove, type MoveParams, type MoveState,
} from "../shared/movement";
import type {
  InputMsg, ShootMsg, MeleeMsg, CookMsg, NadeBonusMsg, ThrowMsg, NadeMsg, BoomMsg, ShotFxMsg, HitConfirmMsg, DamagedMsg, KillMsg, WinMsg, EndStat,
  SpawnMsg, CorrectMsg, PongMsg, DevLogMsg, ProgressMsg, FaaahMsg,
} from "../shared/protocol";
import { buildWorld } from "./world";
import { Avatar, preloadCharacters, type Sample } from "./avatar";
import { Fx } from "./fx";
import { ViewModel } from "./viewmodel";
import { Hud, type ScoreRow } from "./hud";
import type { Sfx } from "./audio";
import { DebugOverlay } from "./debug";
import { addHistory } from "./history";
import { Grenades } from "./grenades";
import { GRENADE_RADIUS, simulateGrenade, throwVelocity, type GrenadePath } from "../shared/grenade";
import { DevMenu } from "./devmenu";

export interface Settings { sens: number; volume: number; fov: number; postfx: boolean }

interface PlayerView {
  name: string; color: number; x: number; y: number; z: number; yaw: number; pitch: number; moving: boolean; crouch: boolean; nadeAt: number;
  hp: number; level: number; weapon: number; progress: number;
  kills: number; deaths: number; alive: boolean; protected: boolean; life: number;
  dummy: boolean; god: boolean;
}
interface StateView {
  phase: string; winner: string; restartAt: number; ownerId: string; leaderId?: string; name?: string;
  settings: string; ladder: ArrayLike<number> & Iterable<number>; endsAt: number;
  dev: { closeSpawn: boolean; infiniteAmmo: boolean; fastRespawn: boolean };
  move?: MoveParams;
  players: { get(id: string): PlayerView | undefined; forEach(cb: (p: PlayerView, id: string) => void): void };
}

const BASE_AIM_FOV = 75 * Math.PI / 180;

export class Game {
  private engine: Engine;
  private scene: Scene;
  private camera: FreeCamera;
  private shadows: ShadowGenerator;
  private weaponMat: StandardMaterial;
  private fx: Fx;
  private vm: ViewModel;
  private hud = new Hud();
  private avatars = new Map<string, Avatar>();

  private body: MoveState = newMoveState();
  private baseMove: MoveParams = { ...DEFAULT_MOVE }; // as tuned in F2
  private moveMods = -1; // modifiers the cached moveParams were built with
  private moveParams: MoveParams = { ...DEFAULT_MOVE }; // with the match modifiers (low gravity, fast)
  private eyeDrop = 0; // smoothed crouch camera offset
  private sprintFov = 0; // smoothed sprint FOV bonus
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
    this.engine = new Engine(canvas, true, { stencil: false, powerPreference: "high-performance", audioEngine: false }, false);
    this.engine.setHardwareScalingLevel(1 / Math.min(window.devicePixelRatio || 1, 1.5));
    const scene = (this.scene = new Scene(this.engine));
    scene.skipPointerMovePicking = true;
    scene.skipFrustumClipping = false;
    scene.setRenderingAutoClearDepthStencil(1, true, true, false);

    const cam = (this.camera = new FreeCamera("cam", new Vector3(0, 2, 0), scene));
    cam.minZ = 0.03;
    cam.maxZ = 400;
    cam.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;
    cam.fov = (settings.fov * Math.PI) / 180;
    cam.inputs.clear();

    const hemi = new HemisphericLight("hemi", new Vector3(0.2, 1, 0.1), scene);
    hemi.intensity = 0.75;
    hemi.diffuse = new Color3(1, 0.97, 0.92);
    hemi.groundColor = new Color3(0.45, 0.42, 0.5);
    const sun = new DirectionalLight("sun", new Vector3(-0.45, -1, -0.3), scene);
    sun.position = new Vector3(30, 60, 25);
    sun.intensity = 0.85;
    sun.diffuse = new Color3(1, 0.93, 0.82);

    const { arena } = buildWorld(scene);
    this.shadows = new ShadowGenerator(2048, sun);
    this.shadows.usePercentageCloserFiltering = true;
    this.shadows.filteringQuality = ShadowGenerator.QUALITY_MEDIUM;
    this.shadows.bias = 0.0015;
    this.shadows.normalBias = 0.02;
    this.shadows.darkness = 0.35;
    this.shadows.addShadowCaster(arena, false);

    this.weaponMat = new StandardMaterial("weaponMat", scene);
    this.weaponMat.specularColor = new Color3(0.25, 0.25, 0.25);

    preloadCharacters(scene);
    this.debug = new DebugOverlay(this.engine, scene, room);
    this.devMenu = new DevMenu(room, () => this.toggleDevMenu());
    this.fx = new Fx(scene);
    this.nades = new Grenades(scene, this.fx);
    this.vm = new ViewModel(scene, cam, this.weaponMat);

    this.setPostFx(settings.postfx);
    this.bindInput();
    this.bindNetwork();

    this.engine.runRenderLoop(() => {
      const dt = Math.min(0.05, this.engine.getDeltaTime() / 1000);
      this.update(dt);
      scene.render();
    });
    const onResize = () => this.engine.resize();
    window.addEventListener("resize", onResize);
    this.disposers.push(() => window.removeEventListener("resize", onResize));
    this.hud.show(true);
  }

  // ------------------------------------------------------------- settings

  applySettings(s: Settings) {
    this.settings = s;
    this.sfx.volume = s.volume;
    this.setPostFx(s.postfx);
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
      if (this.postFxWanted && !this.pipeline && !this.scene.isDisposed) this.pipeline = createPostFx(this.engine, this.scene, this.camera);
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

  get isOwner() { return this.state?.ownerId === this.room.sessionId; }

  openOwnerMenu() { if (!this.devMenu.open) this.toggleDevMenu(); }

  /** Players for the pause screen, best first. */
  pausePlayers() {
    const st = this.state;
    if (!st?.players) return [];
    const rows: { id: string; name: string; color: number; level: number; weapon: number; kills: number; me: boolean; owner: boolean; dummy: boolean }[] = [];
    st.players.forEach((p, id) => rows.push({
      id, name: p.name, color: p.color, level: p.level, weapon: p.weapon, kills: p.kills,
      me: id === this.room.sessionId, owner: id === st.ownerId, dummy: !!p.dummy,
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
      if (!this.locked) { this.keys.clear(); this.mouseDown = false; this.aimDown = false; }
      if (this.locked) this.lockKeyboard();
      if (this.locked && this.devMenu.open) this.devMenu.setOpen(false);
      this.onPause(!this.locked && !this.devMenu.open);
    });
    this.on(document, "mousemove", (e) => {
      if (!this.locked) return;
      const fovScale = Math.tan(this.camera.fov / 2) / Math.tan((this.settings.fov * Math.PI) / 360);
      const k = 0.0022 * this.settings.sens * fovScale;
      this.yaw += e.movementX * k;
      this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch + e.movementY * k));
      this.vm.look(e.movementX, e.movementY);
    });
    this.on(document, "mousedown", (e) => {
      if (!this.locked) return;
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
        if (e.code === "Space") this.jumpPressed = true;
        if (e.code === "KeyV") this.meleePressed = true;
        if (e.code === "KeyG" && grenadesEnabled(this.cfg) && !e.repeat) this.nadePress = true;
        if (this.isCrouchKey(e.code)) this.crouchPressed = true;
      }
      this.keys.add(e.code);
      if (e.code === "KeyR") this.startReload();
    });
    this.on(document, "keyup", (e) => {
      if (e.code === "Tab") { e.preventDefault(); this.showScores = false; }
      this.keys.delete(e.code);
      if (e.code === "KeyG" && this.nadeHeld) { this.nadeHeld = false; this.nadeRelease = true; }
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
    return code === "KeyC" || (this.keyboardLocked && !!document.fullscreenElement && (code === "ControlLeft" || code === "ControlRight"));
  }

  private crouchHeld() {
    for (const c of this.keys) if (this.isCrouchKey(c)) return true;
    return false;
  }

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

  private bindNetwork() {
    const room = this.room;
    const cb = Callbacks.get(room as Room<any, any>) as any;
    cb.onAdd("players", (p: PlayerView, id: string) => {
      if (id === room.sessionId || this.avatars.has(id)) return;
      const a = new Avatar(this.scene, id, p.name, p.color, this.weaponMat, this.shadows);
      a.setWeapon(p.weapon);
      this.avatars.set(id, a);
    });
    cb.onRemove("players", (_p: PlayerView, id: string) => {
      this.avatars.get(id)?.dispose();
      this.avatars.delete(id);
    });

    room.onStateChange((state: any) => {
      const t = performance.now();
      let othersMoving = false;
      (state as StateView).players.forEach((p, id) => {
        if (id !== room.sessionId && p.alive && p.moving) othersMoving = true;
        const a = this.avatars.get(id);
        if (!a) return;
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
      this.hud.hitmarker(m.kill);
      this.sfx.hit(m.head, m.kill);
      if (m.backstab && m.kill) {
        this.backstabAt = performance.now();
        this.hud.toast("Dans le dos !", "Coup de couteau mortel");
      }
    });
    room.onMessage("damaged", (m: DamagedMsg) => {
      const ang = Math.atan2(m.fromX - this.body.x, m.fromZ - this.body.z) - this.yaw;
      this.hud.damage(ang);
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
      }
      if (m.killer !== me && m.killerOnLast) {
        this.hud.toast(`${m.killerName} a la dernière arme !`, "Attention…");
      }
      if (m.leaderKill) {
        if (m.killer === me) this.leaderBonus = true;
        else if (m.victim === me) this.hud.toast("Le leader est tombé", `${m.killerName} t'a chassé`);
        else this.hud.toast(`${m.killerName} a abattu le leader`, "+1 arme bonus");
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
      this.hud.toast(this.leaderBonus ? `Leader abattu ! ${name}` : name, back + sub + nade);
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
    room.onMessage("restart", () => { this.endStats = []; this.hud.toast("Nouvelle partie !", "Bonne chance"); });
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
    this.life = life;
    resetMoveState(this.body, x, y, z);
    this.eyeDrop = 0;
    this.yaw = yaw;
    this.pitch = 0;
    this.recoilAccum = 0;
    const w = WEAPONS[this.weapon];
    this.ammo = w.magSize;
    this.reloadUntil = 0;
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
    this.sfx.reload();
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
      t: this.serverNow() - INTERP_DELAY_MS - this.rtt / 2,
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
      if (blood || wall && wall.dist <= dist + 1e-3) this.fx.impact(end, blood ? null : wall!.normal, blood);
    }

    if (!w.melee) {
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
    this.vm.fire(0);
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
      t: this.serverNow() - INTERP_DELAY_MS - this.rtt / 2,
    } satisfies MeleeMsg);
    this.vm.quickStrike();
    this.sfx.shot(knife);
    // local, cosmetic: blood if the stab looks like it connects
    const wall = raycastMap(eye.x, eye.y, eye.z, d.x, d.y, d.z, knife.range);
    const reach = wall ? wall.dist : knife.range;
    for (const a of this.avatars.values()) {
      if (!a.root.isEnabled()) continue;
      const p = a.root.position;
      const hit = rayPlayer(eye.x, eye.y, eye.z, d.x, d.y, d.z, p.x, p.y, p.z, reach, !!this.state.players.get(a.id)?.crouch);
      if (hit) { this.fx.impact(eye.add(d.scale(hit.dist)), null, true); break; }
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
        this.nextBurstAt = now + (w.burstIntervalMs ?? 70);
      } else this.burstLeft = 0;
    }
    if (this.mouseDown && now >= this.nextFireAt && this.burstLeft === 0 && (w.auto || this.triggerReleased)) {
      this.triggerReleased = false;
      if (w.magSize && this.ammo <= 0) {
        this.sfx.dry();
        this.startReload();
        return;
      }
      this.nextFireAt = now + w.fireIntervalMs;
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
      if (m.hitPlayer[i]) this.fx.impact(end, null, true);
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
    this.sfx.shot(w, 1 / (1 + dist * 0.06), Math.sin(rel) * 0.8);
  }

  // ---------------------------------------------------------------- frame

  private isAlive(): boolean {
    const me = this.me;
    if (!me) return false;
    return this.life > me.life || (me.life === this.life && me.alive);
  }

  private update(dt: number) {
    const now = performance.now();
    const me = this.me;
    const state = this.state;
    if (!me || !state) return;

    // Spawn fallback (if the state arrives before / without the spawn message).
    if (me.alive && me.life > this.life) this.applySpawn(me.life, me.x, me.y, me.z, me.yaw);

    if (me.level !== this.level || me.weapon !== this.weapon) {
      this.level = me.level;
      this.weapon = me.weapon;
      const w = WEAPONS[this.weapon];
      this.ammo = w.magSize;
      this.reloadUntil = 0;
      this.burstLeft = 0;
      this.nextFireAt = now + 250;
    }
    if (me.color !== this.myColor) { this.myColor = me.color; this.vm.setColor(PLAYER_COLORS[me.color % PLAYER_COLORS.length]); }
    this.vm.setWeapon(this.weapon);
    const cfg = this.cfg;
    const w = WEAPONS[this.weapon];

    const alive = this.isAlive();
    const playing = state.phase === "playing";
    const control = alive && playing && this.locked;

    // --- movement
    const mv = state.move;
    let moveChanged = this.moveMods !== (cfg.lowGravity ? 1 : 0) + (cfg.fast ? 2 : 0);
    if (mv) for (const k of MOVE_KEYS) if (this.baseMove[k] !== mv[k]) { this.baseMove[k] = mv[k]; moveChanged = true; }
    if (moveChanged) {
      this.moveMods = (cfg.lowGravity ? 1 : 0) + (cfg.fast ? 2 : 0);
      this.moveParams = applyModifiers(this.baseMove, cfg);
    }
    let fx = 0, fz = 0;
    if (control) {
      if (this.key("KeyW", "ArrowUp")) fz += 1;
      if (this.key("KeyS", "ArrowDown")) fz -= 1;
      if (this.key("KeyD", "ArrowRight")) fx += 1;
      if (this.key("KeyA", "ArrowLeft")) fx -= 1;
    }

    if (alive) {
      const ev = stepMove(this.body, {
        fx, fz, yaw: this.yaw,
        sprint: control && this.key("ShiftLeft", "ShiftRight"),
        crouch: control && this.crouchHeld(),
        crouchPressed: control && this.crouchPressed,
        jumpPressed: control && this.jumpPressed,
        aiming: control && this.aimDown && !w.melee,
      }, this.moveParams, dt);
      if (ev.landed > 6) this.sfx.jumpLand();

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
    const aiming = control && this.aimDown && !w.melee && !this.reloadUntil;
    const baseFov = (this.settings.fov * Math.PI) / 180;
    const zoom = BASE_AIM_FOV / w.aimFov;
    const aimFov = 2 * Math.atan(Math.tan(baseFov / 2) / zoom);
    const sprintBonus = this.body.sprinting && Math.hypot(this.body.vx, this.body.vz) > this.moveParams.walkSpeed ? this.moveParams.sprintFov * Math.PI / 180 : 0;
    this.sprintFov += (sprintBonus - this.sprintFov) * Math.min(1, dt * 8);
    const targetFov = aiming ? aimFov : baseFov + this.sprintFov;
    this.camera.fov += (targetFov - this.camera.fov) * Math.min(1, dt * 16);
    this.camera.position.set(this.body.x, this.body.y + this.eyeHeight(), this.body.z);
    this.camera.rotation.set(this.pitch, this.yaw, 0);
    if (!alive && this.deathAt) {
      // death cam: sink and tilt
      const k = Math.min(1, (now - this.deathAt) / 500);
      this.camera.position.y -= k * 1.2;
      this.camera.rotation.z = k * 0.5;
    }

    // --- shooting
    this.handleQuickMelee(now, control);
    this.handleGrenade(now, control, me.nadeAt);
    this.handleShooting(now, control && now >= this.meleeUntil && !this.nadeHeld);

    // --- network: send our position
    if (alive && now - this.lastInputAt >= INPUT_RATE_MS) {
      this.lastInputAt = now;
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
    const renderT = now - INTERP_DELAY_MS;
    state.players.forEach((p, id) => {
      const a = this.avatars.get(id);
      if (!a) return;
      a.setWeapon(p.weapon);
      a.setLeader(state.leaderId === id);
      a.update(dt, this.sample(a.samples, renderT) ?? { t: 0, x: p.x, y: p.y, z: p.z, yaw: p.yaw, pitch: p.pitch }, p.moving, p.alive, p.protected, p.crouch);
    });

    this.fx.update(dt);
    this.nades.update(dt);
    const scoped = aiming && w.id === "sniper" && this.vm.aim > 0.9;
    this.vm.update(dt, Math.hypot(this.body.vx, this.body.vz) > 1, this.body.onGround, aiming, scoped || !alive);

    // --- HUD
    this.hud.setHp(alive ? me.hp : 0, cfg.maxHp);
    this.hud.setLadder([...state.ladder], this.level, me.progress, cfg.killsPerWeapon);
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
    this.hud.setScope(scoped);
    this.hud.setAds(this.vm.aim > 0.5);
    this.hud.setProtected(alive && me.protected);
    const amLeader = state.leaderId === this.room.sessionId;
    if (amLeader && !this.wasLeader) this.hud.toast("Tu es le leader 👑", "Tout le monde te voit à travers les murs !");
    this.wasLeader = amLeader;
    const spread = this.currentSpread(w);
    const px = Math.tan(spread) / Math.tan(this.camera.fov / 2) * (this.canvas.clientWidth / 2);
    this.hud.setSpread(4 + px);
    this.hud.tick(dt, alive ? me.hp / cfg.maxHp * 100 : 100);

    const respawnSec = Math.max(0, Math.ceil((RESPAWN_DELAY_MS - (now - this.deathAt)) / 1000));
    this.hud.death(!alive && playing, this.deathBy, respawnSec);

    const rows = this.scoreRows();
    const ended = state.phase === "ended";
    if (ended) {
      const wi = rows.findIndex((r) => r.name === state.winner);
      if (wi > 0) rows.unshift(...rows.splice(wi, 1));
    }
    this.hud.end(ended, state.winner, rows, Math.max(0, Math.ceil((state.restartAt - this.serverNow()) / 1000)), this.endStats, this.room.sessionId);
    this.hud.scoreboard(this.showScores && !ended, rows, this.room.sessionId, settingsSummary(cfg));

    const dev = state.dev;
    let dummies = 0;
    state.players.forEach((p) => { if (p.dummy) dummies++; });
    const flags = [
      dev?.closeSpawn && "spawn proche", dev?.infiniteAmmo && "munitions infinies",
      dev?.fastRespawn && "réapparition rapide", dummies && `${dummies} mannequin${dummies > 1 ? "s" : ""}`,
    ].filter(Boolean) as string[];
    let gods = 0;
    state.players.forEach((p) => { if (p.god) gods++; });
    if (gods) flags.push(`${gods} invincible${gods > 1 ? "s" : ""}`);
    this.hud.setDevBadge(flags.join(" · "));
    if (this.devMenu.open) {
      if (state.ownerId !== this.room.sessionId) this.toggleDevMenu();
      else this.devMenu.update({
        closeSpawn: !!dev?.closeSpawn, infiniteAmmo: !!dev?.infiniteAmmo, fastRespawn: !!dev?.fastRespawn,
        god: !!me.god, level: this.level, ladder: [...state.ladder], dummies, alive, settings: cfg,
        move: { ...this.baseMove },
      });
    }

    if (this.debug.visible) {
      let interp = 0, n = 0;
      for (const a of this.avatars.values()) { interp += a.samples.filter((s) => s.t >= renderT).length; n++; }
      this.debug.update(dt, {
        x: this.body.x, y: this.body.y, z: this.body.z, speed: Math.hypot(this.body.vx, this.body.vz),
        onGround: this.body.onGround, life: this.life, alive, level: this.level, ammo: this.ammo,
        reloading: !!this.reloadUntil, phase: state.phase, players: rows.length,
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

  private scoreRows(): ScoreRow[] {
    const rows: ScoreRow[] = [];
    this.state.players.forEach((p, id) => rows.push({
      id, name: p.name, color: p.color, level: p.level, weapon: p.weapon, kills: p.kills, deaths: p.deaths, alive: p.alive,
    }));
    rows.sort((a, b) => b.level - a.level || b.kills - a.kills || a.deaths - b.deaths);
    return rows;
  }

  dispose() {
    this.disposers.forEach((d) => d());
    this.debug.dispose();
    this.nades.dispose();
    this.devMenu.dispose();
    if (document.pointerLockElement) document.exitPointerLock();
    for (const a of this.avatars.values()) a.dispose();
    this.avatars.clear();
    this.hud.show(false);
    this.engine.stopRenderLoop();
    this.scene.dispose();
    this.engine.dispose();
  }
}
