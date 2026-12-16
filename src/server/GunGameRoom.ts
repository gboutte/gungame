import { Room, type Client, type RoomException, type RoomMethodName } from "colyseus";
import { GameState, Player } from "./state";
import {
  MAX_PLAYERS, PATCH_RATE_MS, SERVER_TICK_MS, EYE_HEIGHT, STEP_HEIGHT, CROUCH_DROP,
  MAX_HP, RESPAWN_DELAY_MS, SPAWN_PROTECTION_MS, END_SCREEN_MS, MAX_LAG_COMPENSATION_MS,
  PLAYER_RADIUS, PLAYER_HEIGHT, PLAYER_COLORS, OUTFIT_COUNT, RECONNECT_GRACE_S, RECONNECT_BODY_S, VISIT_ROOM,
} from "../shared/constants";
import {
  WEAPONS, KNIFE_INDEX, QUICK_MELEE_COOLDOWN_MS, isBackstab, meleeDamage, meleeDirs, minShotGapMs, type WeaponDef,
} from "../shared/weapons";
import {
  sanitizeSettings, buildLadder, settingsSummary, DEFAULT_SETTINGS, VISIT_SETTINGS,
  REGEN_DELAY_MS, REGEN_PER_SEC, type GameSettings, grenadesEnabled, isOnlyWeapon, ONLY_RANDOM,
} from "../shared/settings";
import { MAP_RANDOM, VISIT_MAP_ID, drawMapId, getMap, type MapBox, type MapDef, type SpawnPoint } from "../shared/map";
import { TIME_RANDOM, WEATHER_RANDOM, drawTime, drawWeather } from "../shared/weather";
import { raycastMap, rayPlayer } from "../shared/physics";
import { GRENADE_SELF_MULT, GRENADE_WEAPON, grenadeDamage, simulateGrenade } from "../shared/grenade";
import { FEATURES } from "./features";
import {
  DEFAULT_MOVE, MOVE_KEYS, MOVE_LIMITS, applyModifiers, clampMoveParam, jumpVelocity, maxHorizSpeed, type MoveParams,
  onPad, padVelocity,
} from "../shared/movement";
import {
  movesIntoPlayer, playerCollisionOn, SERVER_GHOST_MS, SERVER_STILL_MS, type Solid,
} from "../shared/playerCollision";
import type {
  JoinOptions, RoomMetadata, InputMsg, ShootMsg, ShotFxMsg, HitConfirmMsg, DamagedMsg, KillMsg,
  EndStat, WinMsg, SpectateMsg, LookMsg,
  SpawnMsg, CorrectMsg, MeleeMsg, CookMsg, NadeBonusMsg, ThrowMsg, NadeMsg, BoomMsg, PongMsg, DevAction, DevLogMsg, ProgressMsg, FaaahMsg, FaaahReason,
} from "../shared/protocol";

interface Stats {
  shots: number; hits: number; heads: number; streak: number; bestStreak: number; dmg: number;
  knifeKills: number; leaderKills: number; byWeapon: Record<number, number>;
}
const newStats = (): Stats => ({ shots: 0, hits: 0, heads: 0, streak: 0, bestStreak: 0, dmg: 0, knifeKills: 0, leaderKills: 0, byWeapon: {} });

interface Runtime {
  lastInputAt: number;
  shotReadyAt: number; // rate limiter: the earliest time of the next shot at the nominal rate (server ms)
  ammo: number;
  reloadUntil: number;
  respawnAt: number;
  protectedUntil: number;
  home?: SpawnPoint; // dummies respawn where they were placed
  lastDamageAt: number;
  regenAcc: number;
  stats: Stats;
  lastMeleeAt?: number;
  deathStreak?: number; // deaths in a row without a kill (faaah pitch)
  missedShots?: number; // shots in a row that hit nobody (faaah: whole magazine missed)
  cookAt?: number; // grenade pinned at (server ms), 0 = not cooking
  movedAt?: number; // player collision: last time the position changed
  ghostUntil?: number; // player collision: not enforced before this (spawn, end of the spawn protection)
  padUntil?: number; // trampoline: allowed to rise at `padV` until then (server ms)
  padV?: number;
  lookAt?: number; // last outfit / colour change (server ms)
  pendingLook?: LookMsg; // chosen while alive: applied at the next spawn
  fresh?: boolean; // has neither moved nor attacked since the last spawn (a look change still applies at once)
}

interface SnapPos { x: number; y: number; z: number; yaw: number; crouch: boolean }
interface Snapshot {
  t: number;
  pos: Map<string, SnapPos>;
}

const HISTORY_MS = 1000;

// Reconnection timings, overridable for tests (scripts/test-reconnect.mjs).
const GRACE_S = Number(process.env.RECONNECT_GRACE_S) || RECONNECT_GRACE_S;
const BODY_MS = (Number(process.env.RECONNECT_BODY_S) || RECONNECT_BODY_S) * 1000;

function sanitizeName(raw: unknown, fallback: string, max = 16): string {
  const s = typeof raw === "string" ? raw.replace(/[^\p{L}\p{N} _\-.!?']/gu, "").trim().slice(0, max) : "";
  return s || fallback;
}

/** A valid index below `count` sent by a client (outfit, colour), or -1. */
function lookIndex(raw: unknown, count: number): number {
  return typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw < count ? raw : -1;
}
const LOOK_INTERVAL_MS = 400;

/**
 * Rate limiter of the shots: how far ahead of the nominal rate the arrivals may run. Automatic weapons need
 * room for two or three shots let go at once by the network; a slow weapon gets under half its interval, or
 * it could fire two shots almost together.
 */
function shotBurstMs(gapMs: number): number {
  return gapMs <= 110 ? 150 : Math.min(150, gapMs * 0.45);
}

/** A position or a direction from a client: exactly three finite numbers (a shorter array would be relayed as NaN). */
function isVec3(v: unknown): v is [number, number, number] {
  return Array.isArray(v) && v.length === 3 && v.every(isNum);
}

function isNum(n: unknown): n is number {
  return typeof n === "number" && Number.isFinite(n);
}

/** Generous "is this position inside the level geometry?" check (shrunk body). */
function insideGeometry(boxes: readonly MapBox[], x: number, y: number, z: number, h = PLAYER_HEIGHT): boolean {
  const r = PLAYER_RADIUS - 0.12;
  const y0 = y + 0.15, y1 = y + h - 0.15;
  for (const b of boxes) {
    if (x + r > b.min[0] && x - r < b.max[0] && y1 > b.min[1] && y0 < b.max[1] &&
        z + r > b.min[2] && z - r < b.max[2]) return true;
  }
  return false;
}

/** Height of the highest surface under (x, z) that is not above `fromY` + a step. */
function groundAt(boxes: readonly MapBox[], x: number, z: number, fromY: number): number {
  let y = 0;
  for (const b of boxes) {
    if (x >= b.min[0] && x <= b.max[0] && z >= b.min[2] && z <= b.max[2] && b.max[1] <= fromY + 0.5) y = Math.max(y, b.max[1]);
  }
  return y;
}

export class GunGameRoom extends Room<{ state: GameState; metadata: RoomMetadata }> {
  maxClients = MAX_PLAYERS;
  state = new GameState();

  private rt = new Map<string, Runtime>();
  private history: Snapshot[] = [];
  private tickMs = 0;
  private dummyCount = 0;
  /** After a movement tuning change, the previous (looser) limits stay valid for a moment. */
  private moveGrace = { until: 0, speed: 0, jumpV: 0 };
  private cfg: GameSettings = DEFAULT_SETTINGS;
  /** Map in play (`state.mapId`): collisions, raycasts, spawns. Changes only in `useMap`, between two matches. */
  private map: MapDef = getMap(DEFAULT_SETTINGS.map);
  /** Grenades in flight: they explode at `at` (server time) at the simulated point. */
  private nades: { owner: string; at: number; pos: [number, number, number]; radius: number; damage: number }[] = [];
  private lastTickAt = Date.now();

  private listingName = "";
  private listingPublic = true;
  /** Dropped clients whose body is still in the world: session id -> time of the drop. */
  private droppedAt = new Map<string, number>();

  onCreate(options: JoinOptions) {
    this.patchRate = PATCH_RATE_MS;
    // About 45 messages a second in play. A browser holds its sends back while the link stalls and lets them go
    // at once: 120 closed the socket of an honest player after a 3 s stall.
    this.maxMessagesPerSecond = 300;

    // The visit is told by the name the room was defined under (server/index.ts), never by a client option.
    const visit = this.roomName === VISIT_ROOM;
    this.state.visit = visit;
    if (visit) this.maxClients = Infinity; // one visit for everybody
    const isPublic = options?.isPublic !== false;
    const roomName = visit ? `Visite · ${getMap(VISIT_MAP_ID).name}` : sanitizeName(options?.roomName, `Partie de ${sanitizeName(options?.name, "quelqu'un")}`, 28);
    this.listingName = roomName;
    this.state.name = roomName;
    this.listingPublic = isPublic;
    if (!isPublic) this.setPrivate(true);
    const asked = options?.settings as Partial<GameSettings> | undefined;
    // faaah is on by default where the flag is (a client that sent no choice gets it)
    if (visit) this.applySettings({ ...sanitizeSettings(VISIT_SETTINGS), map: VISIT_MAP_ID }); // its map is not one a match can ask for
    else this.applySettings(sanitizeSettings(FEATURES.faaah && asked?.faaah === undefined ? { ...asked, faaah: true } : asked));
    this.startClock();
    /** Weapons and the dev menu do not exist in the visit. */
    const game = <T>(f: (client: Client, msg: T) => void) => (client: Client, msg: T) => { if (!visit) f(client, msg); };

    this.onMessage("input", (client, msg: InputMsg) => this.handleInput(client, msg));
    this.onMessage("spectate", (client, msg: SpectateMsg) => this.handleSpectate(client, msg));
    this.onMessage("shoot", game((client, msg: ShootMsg) => this.handleShoot(client, msg)));
    this.onMessage("melee", game((client, msg: MeleeMsg) => this.handleMelee(client, msg)));
    this.onMessage("cook", game((client, msg: CookMsg) => this.handleCook(client, msg)));
    this.onMessage("throw", game((client, msg: ThrowMsg) => this.handleThrow(client, msg)));
    this.onMessage("reload", game((client) => this.handleReload(client)));
    this.onMessage("look", (client, msg: LookMsg) => this.handleLook(client, msg));
    this.onMessage("dev", game((client, msg: DevAction) => this.handleDev(client, msg)));
    this.onMessage("ping", (client, c: number) => {
      if (isNum(c)) client.send("pong", { c, s: Date.now(), l: Math.round(this.tickMs * 100) / 100 } satisfies PongMsg);
    });

    this.setTimestep(() => {
      const t0 = performance.now();
      this.tick();
      this.tickMs = this.tickMs * 0.9 + (performance.now() - t0) * 0.1;
    }, SERVER_TICK_MS);
  }

  onJoin(client: Client, options: JoinOptions) {
    const p = new Player();
    p.name = sanitizeName(options?.name, `Joueur${Math.floor(Math.random() * 1000)}`);
    const used = new Set<number>();
    this.state.players.forEach((o) => used.add(o.color));
    let color = 0;
    while (used.has(color) && color < PLAYER_COLORS.length - 1) color++;
    // the colour asked for, unless another player wears it (players must stay distinguishable)
    const wanted = lookIndex(options?.color, PLAYER_COLORS.length);
    p.color = wanted >= 0 && !this.colorTaken(wanted, client.sessionId) ? wanted : color;
    const outfit = lookIndex(options?.outfit, OUTFIT_COUNT);
    p.outfit = outfit >= 0 ? outfit : p.color % OUTFIT_COUNT; // older client: as before, from the colour
    // Late joiners start at the lowest level currently in play.
    let minLevel = Infinity;
    this.state.players.forEach((o) => { if (!o.dummy && !o.spectator) minLevel = Math.min(minLevel, o.level); });
    if (!this.state.ownerId && !this.state.visit) this.state.ownerId = client.sessionId; // the visit has no owner: no F2
    this.setLevel(p, this.state.phase === "playing" && Number.isFinite(minLevel) ? minLevel : 0);

    this.state.players.set(client.sessionId, p);
    this.rt.set(client.sessionId, {
      lastInputAt: Date.now(), shotReadyAt: 0, ammo: this.weaponOf(p).magSize,
      reloadUntil: 0, respawnAt: 0, protectedUntil: 0, lastDamageAt: 0, regenAcc: 0, stats: newStats(),
    });
    if (options?.spectator) { p.spectator = true; p.alive = false; }
    else this.spawn(client.sessionId);
  }

  /** Is this colour worn by another player? Dummies do not count: a player may take a dummy's colour. */
  private colorTaken(color: number, exceptId: string): boolean {
    let taken = false;
    this.state.players.forEach((o, id) => { if (id !== exceptId && !o.dummy && o.color === color) taken = true; });
    return taken;
  }

  /**
   * Outfit / colour changed from the pause menu. Alive: kept for the next spawn (no change of look in the middle
   * of a fight). Dead, spectating, parked, or not moved nor attacked since the spawn ("Prêt ?" screen): at once. A colour worn by another player is refused.
   */
  private handleLook(client: Client, msg: LookMsg) {
    const p = this.state.players.get(client.sessionId);
    const r = this.rt.get(client.sessionId);
    if (!p || !r || !msg) return;
    const now = Date.now();
    if (now - (r.lookAt ?? 0) < LOOK_INTERVAL_MS) return; // every change rebuilds a character on each client
    r.lookAt = now;
    const outfit = lookIndex(msg.outfit, OUTFIT_COUNT);
    const color = lookIndex(msg.color, PLAYER_COLORS.length);
    const want = (r.pendingLook ??= {});
    if (outfit >= 0) want.outfit = outfit;
    if (color >= 0) want.color = color;
    if (!p.alive || r.fresh) this.applyLook(client.sessionId, p, r);
  }

  /** The colour is checked when it is applied: someone may have taken it since the click (the current one stays). */
  private applyLook(id: string, p: Player, r: Runtime) {
    const want = r.pendingLook;
    if (!want) return;
    r.pendingLook = undefined;
    if (want.outfit !== undefined) p.outfit = want.outfit;
    if (want.color !== undefined && !this.colorTaken(want.color, id)) p.color = want.color;
  }

  /**
   * Connection lost without "Quitter" (network drop, reload, closed tab). Colyseus holds the seat for the
   * grace period: it counts in maxClients, keeps the room alive, and only the holder of the client's
   * reconnection token (random, renewed at each connection) can take it back, with the same session id.
   * The Player and its Runtime stay as they are, so score, stats, colour and owner rights need no copy.
   * The body stays in the world for a short while (a network blip changes nothing), then it is parked.
   * When the grace period runs out, Colyseus calls onLeave.
   */
  onDrop(client: Client) {
    this.droppedAt.set(client.sessionId, Date.now());
    this.allowReconnection(client, GRACE_S).catch(() => { /* never came back: onLeave follows */ });
  }

  onReconnect(client: Client) {
    const id = client.sessionId;
    this.droppedAt.delete(id);
    const r = this.rt.get(id);
    const p = this.state.players.get(id);
    if (!r || !p) return;
    if (!this.state.ownerId && !this.state.visit) this.state.ownerId = id; // the owner's seat expired while nobody else was connected
    if (p.away) {
      p.away = false;
      if (!p.spectator) this.spawn(id);
    } else if (p.alive) {
      client.send("spawn", { life: p.life, x: p.x, y: p.y, z: p.z, yaw: p.yaw } satisfies SpawnMsg);
    }
  }

  /** Dropped for too long: out of the world (no target, no respawn, not the leader), seat and score kept. */
  private park(id: string) {
    this.droppedAt.delete(id);
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r) return;
    p.away = true;
    p.alive = false;
    p.protected = false;
    r.respawnAt = 0;
    r.cookAt = 0;
  }

  onLeave(client: Client) {
    this.droppedAt.delete(client.sessionId);
    this.state.players.delete(client.sessionId);
    this.rt.delete(client.sessionId);
    if (this.state.ownerId === client.sessionId) {
      // hand the room over to the player who has been there the longest
      this.state.ownerId = this.clients.find((c) => c.sessionId !== client.sessionId)?.sessionId ?? "";
    }
  }

  // ------------------------------------------------------------------ loop

  private errorsLogged = 0;

  /**
   * Without this hook, an error thrown by the tick or by a timer of one room shuts the whole server down,
   * every other match with it (Colyseus treats it as an uncaught exception of the process). With it, the
   * room logs the error and carries on: the next tick runs. The log is capped, a broken tick fails 30 times a second.
   */
  onUncaughtException(err: RoomException, methodName: RoomMethodName) {
    if (this.errorsLogged++ < 20) console.error(`[room ${this.roomId}] error in ${methodName}:`, err);
  }

  private tick() {
    const now = Date.now();
    this.updateLeader();
    const dt = Math.min(0.2, (now - this.lastTickAt) / 1000);
    this.lastTickAt = now;

    if (this.droppedAt.size) this.droppedAt.forEach((at, id) => { if (now - at >= BODY_MS) this.park(id); });

    // cooked too long: the grenade goes off in the hand
    this.rt.forEach((r, id) => {
      if (!r.cookAt || now < r.cookAt + this.moveParams().nadeFuse * 1000) return;
      r.cookAt = 0;
      const p = this.state.players.get(id);
      if (!p) return;
      const mp = this.moveParams();
      p.nadeAt = now + (this.state.dev.infiniteAmmo ? 500 : mp.nadeRecharge * 1000);
      this.explode({ owner: id, pos: [p.x, p.y + 1.1, p.z], radius: mp.nadeRadius, damage: mp.nadeDamage });
    });

    if (this.nades.length) {
      const due = this.nades.filter((n) => n.at <= now);
      if (due.length) {
        this.nades = this.nades.filter((n) => n.at > now);
        for (const n of due) this.explode(n);
      }
    }

    if (this.state.phase === "ended") {
      if (now >= this.state.restartAt) this.restartMatch();
      return;
    }

    if (this.state.endsAt && now >= this.state.endsAt) {
      this.endByTime();
      return;
    }

    this.state.players.forEach((p, id) => {
      const r = this.rt.get(id);
      if (!r) return;
      if (!p.alive && !p.spectator && r.respawnAt && now >= r.respawnAt) this.spawn(id);
      if (p.protected) r.ghostUntil = now + SERVER_GHOST_MS;
      if (p.protected && now >= r.protectedUntil) p.protected = false;
      if (r.reloadUntil && now >= r.reloadUntil) r.reloadUntil = 0;
      if (this.cfg.regen && p.alive && p.hp < this.cfg.maxHp && now - r.lastDamageAt > REGEN_DELAY_MS) {
        r.regenAcc += REGEN_PER_SEC * dt;
        const add = Math.floor(r.regenAcc);
        if (add > 0) { r.regenAcc -= add; p.hp = Math.min(this.cfg.maxHp, p.hp + add); }
      }
    });
  }

  // -------------------------------------------------------------- settings

  private weaponOf(p: Player): WeaponDef {
    return WEAPONS[p.weapon] ?? WEAPONS[0];
  }

  private get lastLevel() {
    return this.state.ladder.length - 1;
  }

  private setLevel(p: Player, level: number) {
    p.level = Math.max(0, Math.min(this.lastLevel, level));
    p.weapon = this.state.ladder[p.level] ?? 0;
    p.progress = 0;
  }

  private applySettings(s: GameSettings) {
    if (!FEATURES.faaah) s = { ...s, faaah: false };
    const weatherWas = this.cfg?.weather;
    this.cfg = s;
    // a fixed map applies at once; "random" keeps the map in play until the next match start (restartMatch)
    if (s.map !== MAP_RANDOM) { this.state.nextMapId = ""; this.useMap(s.map); }
    else if (!this.state.mapId) this.useMap(drawMapId());
    this.applySky(weatherWas);
    this.mpCache = null;
    this.state.settings = JSON.stringify(s);
    this.state.ladder.splice(0, this.state.ladder.length, ...buildLadder(s.ladder, Math.random, s.onlyWeapon));
    if (!this.state.visit) this.maxClients = s.maxPlayers;
    void this.setMatchmaking({
      ...(this.state.visit ? {} : { maxClients: s.maxPlayers }),
      metadata: { roomName: this.listingName, isPublic: this.listingPublic, summary: this.summary() },
    });
  }

  /** Room list / invitation line: names the weapon, the map, the weather and the time of day of the match in play. */
  private summary() {
    return settingsSummary(this.cfg, this.state.ladder[0], true, this.state.mapId, this.state);
  }

  /** Time of day of the map number `seq` of this room: the setting, or drawn from the room id (and `seq` after a map change). */
  private timeFor(seq: number): string {
    return this.cfg.time !== TIME_RANDOM ? this.cfg.time : drawTime(seq > 0 ? `${this.roomId}:${seq}` : this.roomId);
  }

  /**
   * Puts the weather and the time of day of the settings in the state; the clients follow at once,
   * without a restart. A "random" weather already in play stays (`weatherWas`: the setting before),
   * `restartMatch` draws another one for each match.
   */
  private applySky(weatherWas?: string) {
    const st = this.state;
    if (this.cfg.weather !== WEATHER_RANDOM) st.weather = this.cfg.weather;
    else if (!st.weather || weatherWas !== WEATHER_RANDOM) st.weather = drawWeather(st.mapId);
    st.amb = this.timeFor(st.mapSeq);
    if (st.nextMapId) st.nextAmb = this.timeFor((st.mapSeq + 1) % 256);
  }

  /** Puts a map in play. Only between two matches: positions, grenades and history belong to the old one. */
  private useMap(id: string) {
    const map = getMap(id);
    if (map.id === this.state.mapId) return;
    const first = !this.state.mapId;
    if (!first) this.state.mapSeq = (this.state.mapSeq + 1) % 256;
    this.map = map;
    this.state.mapId = map.id;
    this.history.length = 0;
    // dummies stood where they were placed on the previous map
    let n = 0;
    this.state.players.forEach((p, id) => {
      const r = this.rt.get(id);
      if (p.dummy && r) r.home = map.closeSpawns[n++ % map.closeSpawns.length];
    });
    // the clients learn the map before the `spawn` messages that follow (messages do not wait for the patch)
    if (!first) this.broadcastPatch();
  }

  private startClock() {
    this.state.endsAt = this.cfg.timeLimitMin ? Date.now() + this.cfg.timeLimitMin * 60_000 : 0;
  }

  /** Time is up: the most advanced player wins. */
  private endByTime() {
    let best: [string, Player] | null = null;
    this.state.players.forEach((p, id) => {
      if (p.dummy || p.spectator) return;
      if (!best) { best = [id, p]; return; }
      const b: Player = best[1];
      const better = p.level - b.level || p.progress - b.progress || p.kills - b.kills || b.deaths - p.deaths;
      if (better > 0) best = [id, p];
    });
    if (best) this.endMatch((best as [string, Player])[0]);
    else this.restartMatch();
  }

  private restartMatch() {
    this.nades = [];
    this.state.phase = "playing";
    this.state.winner = "";
    // "Carte aléatoire": another map for each match, never the one just played. It was drawn when the
    // match ended (endMatch); a restart without an end screen (F2, nobody left) draws it here.
    const mapWas = this.state.mapId, ladderWas = this.state.ladder[0], next = this.state.nextMapId;
    const skyWas = this.state.weather + this.state.amb;
    this.state.nextMapId = this.state.nextAmb = "";
    if (this.cfg.map === MAP_RANDOM) this.useMap(next && next !== mapWas ? next : drawMapId(mapWas));
    // "Météo aléatoire": another draw for each match, among what the map in play allows
    if (this.cfg.weather === WEATHER_RANDOM) this.state.weather = drawWeather(this.state.mapId);
    this.state.amb = this.timeFor(this.state.mapSeq);
    if (this.cfg.ladder === "random") this.state.ladder.splice(0, this.state.ladder.length, ...buildLadder("random"));
    // "Une seule arme" with a random weapon: another one for each match
    if (isOnlyWeapon(this.cfg) && this.cfg.onlyWeapon === ONLY_RANDOM) {
      const prev = this.state.ladder[0];
      let next = prev;
      for (let i = 0; i < 8 && next === prev; i++) next = buildLadder("only")[0];
      this.state.ladder.splice(0, this.state.ladder.length, next);
    }
    // the room list names the weapon and the map in play
    if (this.state.ladder[0] !== ladderWas || this.state.mapId !== mapWas || this.state.weather + this.state.amb !== skyWas) void this.setMetadata({ roomName: this.listingName, isPublic: this.listingPublic, summary: this.summary() });
    this.startClock();
    this.state.leaderId = "";
    this.state.players.forEach((p, id) => {
      const r = this.rt.get(id);
      if (r) { r.stats = newStats(); r.deathStreak = 0; r.missedShots = 0; r.cookAt = 0; }
      this.setLevel(p, 0);
      p.kills = 0; p.deaths = 0;
      if (!p.spectator) this.spawn(id);
    });
    this.broadcast("restart", {});
  }

  private spawn(id: string, at?: SpawnPoint) {
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || p.away) return; // parked players come back in onReconnect
    const now = Date.now();
    const pick = at ?? r.home ?? this.pickSpawn(id);
    this.applyLook(id, p, r);
    r.fresh = true;

    p.x = pick.x; p.y = pick.y; p.z = pick.z; p.yaw = pick.yaw; p.pitch = 0;
    p.crouch = false;
    p.nadeAt = 0; // a fresh grenade at each spawn
    p.hp = this.cfg.maxHp;
    p.alive = true;
    p.protected = !p.dummy && this.cfg.spawnProtectionSec > 0;
    p.life++;
    r.protectedUntil = p.protected ? now + this.cfg.spawnProtectionSec * 1000 : 0;
    r.respawnAt = 0;
    r.cookAt = 0;
    r.movedAt = now;
    r.ghostUntil = now + SERVER_GHOST_MS;
    r.lastInputAt = now;
    r.regenAcc = 0;
    r.ammo = this.weaponOf(p).magSize;
    r.reloadUntil = 0;

    this.clients.getById(id)?.send("spawn", { life: p.life, x: p.x, y: p.y, z: p.z, yaw: p.yaw } satisfies SpawnMsg);
  }

  private pickSpawn(id: string): SpawnPoint {
    const door = this.state.visit && this.map.entrance;
    // visitors appear in front of the entrance, spread a little so that a group does not come out of one point
    if (door) return { ...door, x: door.x + (Math.random() - 0.5) * 2.4, z: door.z - Math.random() * 1.6 };
    const points = this.state.dev.closeSpawn ? this.map.closeSpawns : this.map.spawns;

    // Pick among the spawn points farthest from living enemies.
    const enemies: Player[] = [];
    this.state.players.forEach((o, oid) => { if (oid !== id && o.alive) enemies.push(o); });
    const scored = points.map((s) => {
      let d = 1e9;
      for (const e of enemies) d = Math.min(d, Math.hypot(e.x - s.x, e.z - s.z));
      return { s, d };
    }).sort((a, b) => b.d - a.d);
    return scored[Math.floor(Math.random() * Math.min(4, scored.length))].s;
  }

  // -------------------------------------------------------------- messages

  private handleInput(client: Client, m: InputMsg) {
    const p = this.state.players.get(client.sessionId);
    const r = this.rt.get(client.sessionId);
    if (!p || !r || !m || !p.alive || p.spectator || m.life !== p.life) return;
    if (![m.x, m.y, m.z, m.yaw, m.pitch].every(isNum)) return;

    const now = Date.now();
    p.yaw = m.yaw;
    p.pitch = Math.max(-1.55, Math.min(1.55, m.pitch));
    p.moving = !!m.moving;
    p.crouch = !!m.crouch;
    if (this.state.phase === "ended") return; // frozen during the podium

    const dt = Math.min(0.6, Math.max(0.016, (now - r.lastInputAt) / 1000));
    r.lastInputAt = now;
    const mp = this.moveParams();
    const grace = now < this.moveGrace.until;
    const maxSpeed = Math.max(maxHorizSpeed(mp), grace ? this.moveGrace.speed : 0);
    let jumpV = Math.max(jumpVelocity(mp), grace ? this.moveGrace.jumpV : 0);
    // trampoline: known by the accepted position or by the new one (the mat may be touched between two messages)
    if (this.map.pads) for (const pad of this.map.pads) {
      if (!onPad(pad, p.x, p.y, p.z, 0.8) && !onPad(pad, m.x, m.y, m.z, 0.8)) continue;
      r.padV = padVelocity(pad, mp.gravity);
      r.padUntil = now + (r.padV / mp.gravity) * 1000 + 300;
    }
    if (now < (r.padUntil ?? 0)) jumpV = Math.max(jumpV, r.padV ?? 0);
    const horiz = Math.hypot(m.x - p.x, m.z - p.z);
    if (horiz > 0.05) r.fresh = false;
    const up = m.y - p.y;
    const okHoriz = horiz <= maxSpeed * dt * 1.5 + 0.6;
    const okUp = up <= jumpV * dt * 1.3 + STEP_HEIGHT + 0.3;
    const inBounds = Math.abs(m.x) < this.map.halfX && Math.abs(m.z) < this.map.halfZ && m.y > -1 && m.y < 12;
    const h = p.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;

    if (okHoriz && okUp && inBounds && !insideGeometry(this.map.boxes, m.x, m.y, m.z, h) &&
        !(playerCollisionOn(mp) && this.entersPlayer(client.sessionId, p, r, m, h, mp.pcRadius, now))) {
      if (Math.abs(m.x - p.x) + Math.abs(m.z - p.z) > 0.02) r.movedAt = now;
      p.x = m.x; p.y = m.y; p.z = m.z;
    } else {
      client.send("correct", { life: p.life, x: p.x, y: p.y, z: p.z } satisfies CorrectMsg);
    }
  }

  /**
   * Collision between players is predicted by each client (shared/playerCollision.ts). The server only
   * refuses what an honest client never does: going deeper into a player who has been standing still.
   */
  private entersPlayer(id: string, p: Player, r: Runtime, m: InputMsg, h: number, radius: number, now: number): boolean {
    if (p.protected || now < (r.ghostUntil ?? 0)) return false;
    const c = this.pc;
    c.id = id; c.p = p; c.m = m; c.h = h; c.radius = radius; c.now = now; c.hit = false;
    this.state.players.forEach(this.pcEach);
    return c.hit;
  }
  private pc = { id: "", p: null as Player | null, m: null as InputMsg | null, h: 0, radius: 0, now: 0, hit: false,
    solid: { x: 0, y: 0, z: 0, h: 0, vx: 0, vz: 0 } as Solid };
  private pcEach = (o: Player, oid: string) => { // a field: no closure allocated per input message
    const c = this.pc;
    if (c.hit || oid === c.id || !o.alive || o.protected || o.spectator) return;
    const or = this.rt.get(oid);
    if (!or || c.now < (or.ghostUntil ?? 0) || c.now - (or.movedAt ?? 0) < SERVER_STILL_MS) return;
    const t = c.solid, p = c.p!, m = c.m!;
    t.x = o.x; t.y = o.y; t.z = o.z; t.h = o.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;
    c.hit = movesIntoPlayer(p.x, p.y, p.z, m.x, m.y, m.z, c.h, t, c.radius);
  };

  /** Effective movement parameters: F2 tuning + match modifiers. */
  /** Effective movement params (F2 values + match modifiers), cached: read on every input message. */
  private moveParams(): MoveParams {
    if (this.mpCache) return this.mpCache;
    const m = this.state.move;
    const p = { ...DEFAULT_MOVE };
    for (const k of MOVE_KEYS) p[k] = m[k];
    return (this.mpCache = applyModifiers(p, this.cfg));
  }
  private mpCache: MoveParams | null = null; // reset whenever state.move or the settings change

  private handleReload(client: Client) {
    const p = this.state.players.get(client.sessionId);
    const r = this.rt.get(client.sessionId);
    if (!p || !r || !p.alive) return;
    const w = this.weaponOf(p);
    if (!w.magSize || r.reloadUntil || r.ammo === w.magSize) return;
    this.startReload(r, w.magSize, w.reloadMs);
  }

  private startReload(r: Runtime, magSize: number, reloadMs: number) {
    r.reloadUntil = Date.now() + reloadMs * 0.8; // tolerance for latency jitter
    r.ammo = magSize;
  }

  private handleShoot(client: Client, m: ShootMsg) {
    const id = client.sessionId;
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || !m || !p.alive || this.state.phase !== "playing") return;
    if (m.life !== p.life || m.level !== p.level) return;
    r.fresh = false;
    if (!isVec3(m.o) || !Array.isArray(m.d)) return;

    const now = Date.now();
    const w = this.weaponOf(p);

    // Rate limiting & ammo
    // Shots are timed at their arrival, and the network bunches them: two shots fired 70 ms apart can arrive
    // 30 ms apart. So no minimum gap between two arrivals, but a rate: each shot books the weapon for 0.9 gap
    // (clock tolerance), and a shot is refused only when more than `shotBurstMs` are already booked ahead.
    const gap = minShotGapMs(w);
    const ready = Math.max(r.shotReadyAt, now);
    if (ready - now > shotBurstMs(gap)) return;
    if (w.magSize) {
      if (r.reloadUntil && now < r.reloadUntil) return;
      if (r.ammo <= 0) return;
    }
    r.shotReadyAt = ready + gap * 0.9;
    let emptied = false;
    if (w.magSize && !this.state.dev.infiniteAmmo) {
      r.ammo--;
      emptied = r.ammo <= 0;
      if (emptied) this.startReload(r, w.magSize, w.reloadMs);
    }
    if (p.protected) { p.protected = false; r.protectedUntil = 0; }

    // Origin must be close to where the server thinks the eyes are.
    let [ox, oy, oz] = m.o;
    const eyeY = p.y + EYE_HEIGHT - (p.crouch ? CROUCH_DROP : 0);
    if (Math.hypot(ox - p.x, oy - eyeY, oz - p.z) > 1.6) {
      ox = p.x; oy = eyeY; oz = p.z;
    }

    // Lag compensation: positions as seen by the shooter.
    const snap = this.snapshotAt(this.rewindTime(m.t));

    const pellets = m.d.slice(0, w.pellets);
    const damage = new Map<string, { dmg: number; head: boolean; back: boolean }>();
    const ends: [number, number, number][] = [];
    const hitPlayer: boolean[] = [];

    if (w.melee) {
      const dir = pellets[0];
      if (isVec3(dir) && Math.hypot(dir[0], dir[1], dir[2]) > 1e-6) {
        const hit = this.meleeHit(id, ox, oy, oz, dir[0], dir[1], dir[2], w.range, snap);
        ends.push(hit ? hit.end : [ox, oy, oz]);
        hitPlayer.push(!!hit);
        if (hit) {
          const v = this.state.players.get(hit.victim)!;
          const base = this.cfg.instagib ? 999 : meleeDamage(this.cfg.maxHp);
          damage.set(hit.victim, { dmg: hit.back ? Math.max(base, v.hp) : base, head: false, back: hit.back });
        }
      }
    }
    for (const dir of w.melee ? [] : pellets) {
      if (!isVec3(dir)) continue;
      let [dx, dy, dz] = dir;
      const len = Math.hypot(dx, dy, dz);
      if (len < 1e-6) continue;
      dx /= len; dy /= len; dz /= len;

      const wall = raycastMap(ox, oy, oz, dx, dy, dz, w.range, this.map.boxes);
      let best = wall ? wall.dist : w.range;
      let victim: string | null = null;
      let head = false;

      this.state.players.forEach((o, oid) => {
        if (oid === id || !o.alive || o.protected) return;
        const sp = snap?.get(oid) ?? { x: o.x, y: o.y, z: o.z, yaw: o.yaw, crouch: o.crouch };
        const hit = rayPlayer(ox, oy, oz, dx, dy, dz, sp.x, sp.y, sp.z, best, sp.crouch);
        if (hit && hit.dist < best) { best = hit.dist; victim = oid; head = hit.head; }
      });

      ends.push([ox + dx * best, oy + dy * best, oz + dz * best]);
      hitPlayer.push(victim !== null);
      if (victim) {
        // damage falloff for shotgun-type weapons beyond half range
        const falloff = w.pellets > 1 && best > w.range * 0.5 ? 0.6 : 1;
        let d = w.damage * (head ? w.headshotMult : 1) * falloff;
        if (this.cfg.headshotOnly && !head && !w.melee) d = 0;
        else if (this.cfg.instagib) d = 999;
        // knife in the back: one-shot, like the quick knife (V)
        let back = false;
        if (w.melee) {
          const v = this.state.players.get(victim)!;
          const sp = snap?.get(victim) ?? { x: v.x, z: v.z, yaw: v.yaw };
          back = isBackstab(sp.yaw, sp.x, sp.z, p.x, p.z);
          if (back) d = Math.max(d, v.hp);
        }
        const cur = damage.get(victim) ?? { dmg: 0, head: false, back: false };
        cur.dmg += d; cur.head ||= head; cur.back ||= back;
        damage.set(victim, cur);
      }
    }

    r.stats.shots++;
    if (damage.size) r.stats.hits++;
    if ([...damage.values()].some((d) => d.head)) r.stats.heads++;

    if (!w.melee || hitPlayer.some(Boolean)) {
      this.broadcast("shot", { id, w: p.weapon, o: [ox, oy, oz], e: ends, hitPlayer } satisfies ShotFxMsg, { except: client });
    } else {
      this.broadcast("shot", { id, w: p.weapon, o: [ox, oy, oz], e: [], hitPlayer: [] } satisfies ShotFxMsg, { except: client });
    }

    // Faaah mode: a whole magazine (since it was last full) that hit nobody.
    r.missedShots = hitPlayer.some(Boolean) ? 0 : (r.missedShots ?? 0) + 1;
    if (emptied && !w.melee && w.magSize > 1 && r.missedShots >= w.magSize) {
      r.missedShots = 0;
      this.faaah(id, "whiff");
    }

    for (const [vid, { dmg, head, back }] of damage) {
      if (dmg > 0) this.applyDamage(id, vid, Math.round(dmg), head, ox, oz, !!w.melee, undefined, back);
      else this.clients.getById(id)?.send("hit", { victim: vid, dmg: 0, head, kill: false } satisfies HitConfirmMsg);
    }
  }

  // ------------------------------------------------------------ dev menu

  private handleDev(client: Client, m: DevAction) {
    if (!m || client.sessionId !== this.state.ownerId) return;
    const me = this.state.players.get(client.sessionId);
    if (!me) return;
    const dev = this.state.dev;
    const log = (text: string) => this.broadcast("devlog", { by: me.name, text } satisfies DevLogMsg);
    const onOff = (v: boolean) => (v ? "activé" : "désactivé");

    switch (m.action) {
      case "closeSpawn":
        dev.closeSpawn = !!m.value;
        log(`Spawn proche ${onOff(dev.closeSpawn)}`);
        break;
      case "infiniteAmmo":
        dev.infiniteAmmo = !!m.value;
        if (dev.infiniteAmmo) this.state.players.forEach((p) => { p.nadeAt = 0; }); // grenades back at once
        log(`Munitions infinies ${onOff(dev.infiniteAmmo)}`);
        break;
      case "fastRespawn":
        dev.fastRespawn = !!m.value;
        log(`Réapparition rapide ${onOff(dev.fastRespawn)}`);
        break;
      case "god":
        me.god = !!m.value;
        log(`Invincibilité ${onOff(me.god)}`);
        break;
      case "setLevel": {
        this.setLevel(me, Math.floor(Number(m.value) || 0));
        const r = this.rt.get(client.sessionId);
        if (r) { r.ammo = this.weaponOf(me).magSize; r.reloadUntil = 0; r.shotReadyAt = 0; }
        log(`Arme → ${this.weaponOf(me).name}`);
        break;
      }
      case "settings": {
        const s = sanitizeSettings({ ...this.cfg, ...(m.value ?? {}) });
        // only the weather and / or the time of day change: applied live, the match goes on
        const rules = (c: GameSettings) => JSON.stringify({ ...c, weather: "", time: "", faaah: FEATURES.faaah && c.faaah });
        if (rules(s) === rules(this.cfg) && (s.weather !== this.cfg.weather || s.time !== this.cfg.time)) {
          const weatherWas = this.cfg.weather;
          this.cfg = { ...this.cfg, weather: s.weather, time: s.time };
          this.state.settings = JSON.stringify(this.cfg);
          this.applySky(weatherWas);
          void this.setMetadata({ roomName: this.listingName, isPublic: this.listingPublic, summary: this.summary() });
          log(`Météo et heure changées : ${this.summary()}`);
          break;
        }
        this.applySettings(s);
        this.restartMatch();
        log(`Paramètres appliqués, partie relancée : ${this.summary()}`);
        break;
      }
      case "move": {
        const key = m.key as keyof MoveParams;
        if (!MOVE_KEYS.includes(key)) return;
        const value = clampMoveParam(key, Number(m.value));
        if (value === this.state.move[key]) return;
        this.startMoveGrace();
        this.state.move[key] = value;
        this.mpCache = null;
        log(`${MOVE_LIMITS[key].label} → ${+value.toFixed(2)}`);
        break;
      }
      case "moveReset":
        this.startMoveGrace();
        for (const k of MOVE_KEYS) this.state.move[k] = DEFAULT_MOVE[k];
        this.mpCache = null;
        log("Déplacements remis par défaut");
        break;
      case "addDummy":
        if (this.addDummy(me)) log("Mannequin ajouté");
        break;
      case "removeDummies": {
        let n = 0;
        this.state.players.forEach((p, id) => { if (p.dummy) { this.state.players.delete(id); this.rt.delete(id); n++; } });
        if (n) log(`${n} mannequin${n > 1 ? "s" : ""} retiré${n > 1 ? "s" : ""}`);
        break;
      }
      case "bringAll": {
        if (!me.alive) return;
        let i = 0;
        this.state.players.forEach((p, id) => {
          if (id === client.sessionId || p.spectator) return;
          const spot = this.freeSpotNear(me, 3, i++ * 0.9);
          if (spot) this.spawn(id, spot);
        });
        log("Tout le monde téléporté vers lui");
        break;
      }
      case "respawnMe":
        this.spawn(client.sessionId);
        break;
      case "restart":
        if (this.state.phase === "playing") log("Partie relancée");
        this.restartMatch();
        break;
    }
  }

  private startMoveGrace() {
    const mp = this.moveParams();
    const active = Date.now() < this.moveGrace.until;
    this.moveGrace = {
      until: Date.now() + 3000,
      speed: Math.max(maxHorizSpeed(mp), active ? this.moveGrace.speed : 0),
      jumpV: Math.max(jumpVelocity(mp), active ? this.moveGrace.jumpV : 0),
    };
  }

  /** A point `dist` meters around `p` (starting in front, rotated by `angle`) that is not inside a wall. */
  private freeSpotNear(p: Player, dist: number, angle = 0): SpawnPoint | null {
    for (let k = 0; k < 12; k++) {
      const a = p.yaw + angle + k * (Math.PI / 6);
      const x = p.x + Math.sin(a) * dist, z = p.z + Math.cos(a) * dist;
      if (Math.abs(x) > this.map.halfX - 1 || Math.abs(z) > this.map.halfZ - 1 || insideGeometry(this.map.boxes, x, p.y, z)) continue;
      const y = groundAt(this.map.boxes, x, z, p.y);
      if (insideGeometry(this.map.boxes, x, y, z)) continue;
      return { x, y, z, yaw: Math.atan2(p.x - x, p.z - z) };
    }
    return null;
  }

  private addDummy(owner: Player): boolean {
    if (this.dummyCount >= 99) return false;
    let n = 0;
    this.state.players.forEach((p) => { if (p.dummy) n++; });
    if (n >= 6) return false;
    const spot = (owner.alive && this.freeSpotNear(owner, 7, (n % 3 - 1) * 0.35)) || this.map.closeSpawns[n % this.map.closeSpawns.length];
    const id = `dummy_${++this.dummyCount}`;
    const p = new Player();
    p.name = `Mannequin ${this.dummyCount}`;
    p.dummy = true;
    p.color = (this.dummyCount + 3) % PLAYER_COLORS.length;
    // a colour nobody wears yet, when there is one left
    const worn = new Set<number>();
    this.state.players.forEach((o) => worn.add(o.color));
    for (let k = 0; k < PLAYER_COLORS.length && worn.has(p.color); k++) p.color = (p.color + 1) % PLAYER_COLORS.length;
    p.outfit = this.dummyCount % OUTFIT_COUNT;
    this.state.players.set(id, p);
    this.rt.set(id, {
      lastInputAt: Date.now(), shotReadyAt: 0, ammo: 0, reloadUntil: 0, respawnAt: 0, protectedUntil: 0, home: spot,
      lastDamageAt: 0, regenAcc: 0, stats: newStats(),
    });
    this.setLevel(p, 0);
    this.spawn(id);
    return true;
  }

  private readonly bornAt = Date.now();
  /** Room time: ms since the room was created, the timeline of `state.t`. */
  private roomNow() { return Date.now() - this.bornAt; }

  /**
   * Just before a state goes out: stamps it and keeps the positions it carries. The history is thus made of
   * exactly what the clients receive, each entry under the time they read in it.
   */
  onBeforePatch() {
    const t = this.roomNow();
    this.state.t = t;
    if (this.state.visit) return; // nobody shoots there
    const pos = new Map<string, SnapPos>();
    this.state.players.forEach((p, id) => { if (p.alive) pos.set(id, { x: p.x, y: p.y, z: p.z, yaw: p.yaw, crouch: p.crouch }); });
    this.history.push({ t, pos });
    while (this.history.length && this.history[0].t < t - HISTORY_MS) this.history.shift();
  }

  /**
   * Time to rewind to for a shot: the room time the shooter's screen was showing, as sent with the shot,
   * kept within MAX_LAG_COMPENSATION_MS of now.
   */
  private rewindTime(sent: unknown): number {
    const now = this.roomNow();
    let t = isNum(sent) ? sent : now;
    if (t > 1e11) t -= this.bornAt; // a page from before `state.t` sends the server's wall clock
    return Math.max(now - MAX_LAG_COMPENSATION_MS, Math.min(now, t));
  }

  /**
   * Where everybody was at room time `t`: between the two states around it, as the shooter's client drew
   * them (same rule: straight line, the later one alone across a respawn).
   */
  private snapshotAt(t: number): Map<string, SnapPos> | undefined {
    const h = this.history;
    if (!h.length) return undefined;
    if (t <= h[0].t) return h[0].pos;
    let i = h.length - 1;
    while (i > 0 && h[i].t > t) i--;
    const a = h[i], b = h[i + 1];
    if (!b || b.t <= a.t) return a.pos;
    const k = (t - a.t) / (b.t - a.t);
    if (k <= 0) return a.pos;
    const out = new Map<string, SnapPos>();
    b.pos.forEach((pb, id) => {
      const pa = a.pos.get(id);
      if (!pa || Math.hypot(pb.x - pa.x, pb.z - pa.z) > 4) { out.set(id, pb); return; }
      let dyaw = pb.yaw - pa.yaw;
      while (dyaw > Math.PI) dyaw -= Math.PI * 2;
      while (dyaw < -Math.PI) dyaw += Math.PI * 2;
      out.set(id, {
        x: pa.x + (pb.x - pa.x) * k, y: pa.y + (pb.y - pa.y) * k, z: pa.z + (pb.z - pa.z) * k,
        yaw: pa.yaw + dyaw * k, crouch: k < 0.5 ? pa.crouch : pb.crouch,
      });
    });
    // gone from the later state (died in between): still where the shooter saw them
    a.pos.forEach((pa, id) => { if (!out.has(id)) out.set(id, pa); });
    return out;
  }

  /** Grenade throw: validated, then simulated here; the explosion point is authoritative. */
  /** G pressed: pin the grenade. One at a time, only when it is recharged. */
  private handleCook(client: Client, m: CookMsg) {
    const id = client.sessionId;
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || !m || !p.alive || this.state.phase !== "playing" || m.life !== p.life) return;
    r.fresh = false;
    if (!grenadesEnabled(this.cfg) || r.cookAt) return;
    const now = Date.now();
    if (p.nadeAt && now < p.nadeAt - 300) return;
    r.cookAt = now;
  }

  /** The player died with a pinned grenade: it drops where they stood and goes off with what is left of the fuse. */
  private dropCooked(id: string) {
    const r = this.rt.get(id);
    const p = this.state.players.get(id);
    if (!r?.cookAt || !p) return;
    const now = Date.now();
    const mp = this.moveParams();
    const left = mp.nadeFuse - (now - r.cookAt) / 1000;
    r.cookAt = 0;
    p.nadeAt = now + (this.state.dev.infiniteAmmo ? 500 : mp.nadeRecharge * 1000);
    if (left <= 0.05) return;
    const o: [number, number, number] = [p.x, p.y + 1.1, p.z];
    const v: [number, number, number] = [0, 0, 0];
    const gravity = mp.gravity * mp.nadeGravity;
    const path = simulateGrenade(o, v, left, gravity, mp.nadeBounce, this.map.boxes);
    this.nades.push({ owner: id, at: now + left * 1000, pos: path.end, radius: mp.nadeRadius, damage: mp.nadeDamage });
    this.broadcast("nade", { id, o, v, fuse: left, gravity, bounce: mp.nadeBounce } satisfies NadeMsg);
  }

  private handleThrow(client: Client, m: ThrowMsg) {
    const id = client.sessionId;
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || !m || !p.alive || this.state.phase !== "playing" || m.life !== p.life) return;
    r.fresh = false;
    if (!grenadesEnabled(this.cfg)) return;
    if (!isVec3(m.o) || !isVec3(m.v)) return;
    const now = Date.now();
    if (p.nadeAt && now < p.nadeAt - 300) return; // not recharged (small tolerance for clock jitter)
    const mp = this.moveParams();
    let o = m.o as [number, number, number];
    const eyeY = p.y + EYE_HEIGHT - (p.crouch ? CROUCH_DROP : 0);
    if (Math.hypot(o[0] - p.x, o[1] - eyeY, o[2] - p.z) > 1.6) o = [p.x, eyeY, p.z];
    let v = m.v as [number, number, number];
    const maxV = mp.nadeSpeed + maxHorizSpeed(mp) * 0.5 + jumpVelocity(mp) * 0.5 + 5; // + upward lob and margin
    const vl = Math.hypot(...v);
    if (vl > maxV) v = v.map((c) => (c / vl) * maxV) as [number, number, number];

    // fuse left: it started burning when the grenade was pinned (G pressed)
    const fuse = r.cookAt ? mp.nadeFuse - (now - r.cookAt) / 1000 : mp.nadeFuse;
    r.cookAt = 0;
    if (fuse <= 0.05) return; // already gone off in the hand
    // infinite ammo (F2): the grenade comes back almost at once
    p.nadeAt = now + (this.state.dev.infiniteAmmo ? 500 : mp.nadeRecharge * 1000);
    if (p.protected) { p.protected = false; r.protectedUntil = 0; }
    const gravity = mp.gravity * mp.nadeGravity;
    const path = simulateGrenade(o, v, fuse, gravity, mp.nadeBounce, this.map.boxes);
    this.nades.push({ owner: id, at: now + fuse * 1000, pos: path.end, radius: mp.nadeRadius, damage: mp.nadeDamage });
    this.broadcast("nade", {
      id, o, v, fuse, gravity, bounce: mp.nadeBounce,
    } satisfies NadeMsg, { except: client });
  }

  private explode(n: { owner: string; pos: [number, number, number]; radius: number; damage: number }) {
    const [x, y, z] = n.pos;
    this.broadcast("boom", { id: n.owner, x, y, z, r: n.radius } satisfies BoomMsg);
    if (this.state.phase !== "playing" || !this.state.players.get(n.owner)) return;
    const hits: [string, number][] = [];
    this.state.players.forEach((o, oid) => {
      if (!o.alive || o.protected) return;
      const top = o.crouch ? PLAYER_HEIGHT - CROUCH_DROP : PLAYER_HEIGHT;
      // distance to the closest point of the player's body
      const cx = Math.max(o.x - PLAYER_RADIUS, Math.min(x, o.x + PLAYER_RADIUS));
      const cy = Math.max(o.y, Math.min(y, o.y + top));
      const cz = Math.max(o.z - PLAYER_RADIUS, Math.min(z, o.z + PLAYER_RADIUS));
      const d = Math.hypot(cx - x, cy - y, cz - z);
      if (d >= n.radius) return;
      // walls block the blast: at least one of feet / chest / head must be visible from the explosion
      const ey = y + 0.15;
      const visible = [o.y + 0.3, o.y + top * 0.55, o.y + top - 0.15].some((ty) => {
        const dx = o.x - x, dy = ty - ey, dz = o.z - z;
        const len = Math.hypot(dx, dy, dz);
        if (len < 1e-3) return true;
        const wall = raycastMap(x, ey, z, dx / len, dy / len, dz / len, len, this.map.boxes);
        return !wall;
      });
      if (!visible) return;
      let dmg = grenadeDamage(d, n.radius, n.damage);
      if (oid === n.owner) dmg *= GRENADE_SELF_MULT;
      if (dmg >= 1) hits.push([oid, Math.round(dmg)]);
    });
    for (const [vid, dmg] of hits) this.applyDamage(n.owner, vid, dmg, false, x, z, false, GRENADE_WEAPON);
  }

  /** Knife hit: the closest player along a fan of rays around the view (centre ray first), walls included. */
  private meleeHit(id: string, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, range: number,
    snap: ReturnType<GunGameRoom["snapshotAt"]>): { victim: string; dist: number; end: [number, number, number]; back: boolean } | null {
    for (const [rx, ry, rz] of meleeDirs(dx, dy, dz)) {
      const wall = raycastMap(ox, oy, oz, rx, ry, rz, range, this.map.boxes);
      let best = wall ? wall.dist : range;
      let victim: string | null = null;
      this.state.players.forEach((o, oid) => {
        if (oid === id || !o.alive || o.protected) return;
        const sp = snap?.get(oid) ?? { x: o.x, y: o.y, z: o.z, yaw: o.yaw, crouch: o.crouch };
        const hit = rayPlayer(ox, oy, oz, rx, ry, rz, sp.x, sp.y, sp.z, best, sp.crouch);
        if (hit && hit.dist < best) { best = hit.dist; victim = oid; }
      });
      if (victim) {
        const v = this.state.players.get(victim)!;
        const sp = snap?.get(victim) ?? { x: v.x, z: v.z, yaw: v.yaw };
        const p = this.state.players.get(id)!;
        return { victim, dist: best, end: [ox + rx * best, oy + ry * best, oz + rz * best], back: isBackstab(sp.yaw, sp.x, sp.z, p.x, p.z) };
      }
    }
    return null;
  }

  /** Quick knife attack (V): available with any weapon, one-shot in the back. */
  private handleMelee(client: Client, m: MeleeMsg) {
    const id = client.sessionId;
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || !m || !p.alive || this.state.phase !== "playing" || m.life !== p.life) return;
    r.fresh = false;
    if (!isVec3(m.o) || !isVec3(m.d)) return;
    const now = Date.now();
    if (now - (r.lastMeleeAt ?? 0) < QUICK_MELEE_COOLDOWN_MS * 0.7) return;
    r.lastMeleeAt = now;
    if (p.protected) { p.protected = false; r.protectedUntil = 0; }

    const knife = WEAPONS[KNIFE_INDEX];
    let [ox, oy, oz] = m.o;
    const eyeY = p.y + EYE_HEIGHT - (p.crouch ? CROUCH_DROP : 0);
    if (Math.hypot(ox - p.x, oy - eyeY, oz - p.z) > 1.6) { ox = p.x; oy = eyeY; oz = p.z; }
    let [dx, dy, dz] = m.d;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    dx /= len; dy /= len; dz /= len;

    const snap = this.snapshotAt(this.rewindTime(m.t));
    const hit = this.meleeHit(id, ox, oy, oz, dx, dy, dz, knife.range, snap);
    this.broadcast("shot", {
      id, w: KNIFE_INDEX, o: [ox, oy, oz], e: hit ? [hit.end] : [], hitPlayer: hit ? [true] : [],
    } satisfies ShotFxMsg, { except: client });
    if (!hit) return;
    const { victim, back } = hit;
    const v = this.state.players.get(victim)!;
    const dmg = back || this.cfg.instagib ? Math.max(v.hp, meleeDamage(this.cfg.maxHp)) : meleeDamage(this.cfg.maxHp);
    this.applyDamage(id, victim, dmg, false, ox, oz, true, KNIFE_INDEX, back);
  }

  private applyDamage(
    killerId: string, victimId: string, dmg: number, head: boolean, fromX: number, fromZ: number, melee: boolean,
    weaponOverride?: number, backstab = false,
  ) {
    const killer = this.state.players.get(killerId);
    const victim = this.state.players.get(victimId);
    if (!killer || !victim || !victim.alive || this.state.phase !== "playing") return;
    if (victim.god) {
      this.clients.getById(killerId)?.send("hit", { victim: victimId, dmg: 0, head, kill: false } satisfies HitConfirmMsg);
      return;
    }

    const kill = dmg >= victim.hp;
    const krt = this.rt.get(killerId);
    if (krt) krt.stats.dmg += Math.min(dmg, victim.hp);
    victim.hp = kill ? 0 : victim.hp - dmg;
    const vrt = this.rt.get(victimId);
    if (vrt) { vrt.lastDamageAt = Date.now(); vrt.regenAcc = 0; }

    this.clients.getById(killerId)?.send("hit", { victim: victimId, dmg, head, kill, backstab } satisfies HitConfirmMsg);
    this.clients.getById(victimId)?.send("damaged", { by: killerId, dmg, fromX, fromZ } satisfies DamagedMsg);

    if (!kill) return;

    if (killerId === victimId) {
      // suicide (own grenade): a death, no kill, no weapon lost
      this.dropCooked(victimId);
      victim.alive = false;
      victim.deaths++;
      const sr = this.rt.get(victimId);
      if (sr) sr.stats.streak = 0;
      if (sr) sr.respawnAt = Date.now() + Math.max(500, this.cfg.respawnSec * 1000);
      this.broadcast("kill", {
        killer: killerId, victim: victimId, weapon: weaponOverride ?? killer.weapon, head: false,
        killerName: killer.name, victimName: victim.name, killerOnLast: false, demoted: false,
      } satisfies KillMsg);
      this.faaah(victimId, "selfNade");
      return;
    }

    const weapon = weaponOverride ?? killer.weapon;
    this.dropCooked(victimId);
    const only = isOnlyWeapon(this.cfg); // one weapon, no ladder: first to cfg.killTarget kills
    const wasLast = !only && killer.level >= this.lastLevel;
    const victimWasLast = !only && victim.level >= this.lastLevel;
    victim.alive = false;
    victim.deaths++;
    const vr = this.rt.get(victimId);
    const respawnMs = this.state.dev.fastRespawn || victim.dummy ? 800 : Math.max(500, this.cfg.respawnSec * 1000);
    if (vr) vr.respawnAt = Date.now() + respawnMs;
    killer.kills++;
    const wasLeader = this.cfg.leaderHunt && victimId === this.state.leaderId && killerId !== victimId;
    if (krt) {
      const st = krt.stats;
      st.streak++;
      st.bestStreak = Math.max(st.bestStreak, st.streak);
      st.byWeapon[weapon] = (st.byWeapon[weapon] ?? 0) + 1;
      if (melee) st.knifeKills++;
      if (wasLeader) st.leaderKills++;
      // two kills in a row without dying: the grenade is ready again
      if (st.streak % 2 === 0 && grenadesEnabled(this.cfg) && killer.nadeAt > Date.now()) {
        killer.nadeAt = 0;
        this.clients.getById(killerId)?.send("nadeBonus", { streak: st.streak } satisfies NadeBonusMsg);
      }
    }
    if (vr) vr.stats.streak = 0;

    // Knife kill: the victim goes down one weapon.
    // "Une seule arme" + leader hunt: taking the leader down counts as two kills.
    if (only && wasLeader) killer.kills++;
    const onlyLeft = only ? this.cfg.killTarget - killer.kills : Infinity; // kills still needed

    const demoted = melee && this.cfg.knifeDemote && victim.level > 0 && !wasLast;
    if (demoted) this.setLevel(victim, victim.level - 1);

    let levelUp = false;
    if (!wasLast && !only) {
      killer.progress++;
      if (killer.progress >= this.cfg.killsPerWeapon) {
        this.setLevel(killer, killer.level + 1);
        levelUp = true;
      }
      // Leader hunt: one extra weapon for taking the leader down (never skips the last weapon).
      if (wasLeader && killer.level < this.lastLevel) {
        this.setLevel(killer, killer.level + 1);
        levelUp = true;
      }
    }

    this.broadcast("kill", {
      killer: killerId, victim: victimId, weapon, head, killerName: killer.name, victimName: victim.name,
      killerOnLast: only ? onlyLeft === 1 : levelUp && killer.level === this.lastLevel, demoted, leaderKill: wasLeader,
    } satisfies KillMsg);

    const kr0 = this.rt.get(killerId);
    if (kr0) kr0.deathStreak = 0;
    const streak = vr ? (vr.deathStreak = (vr.deathStreak ?? 0) + 1) : 1;
    this.faaah(victimId, victimWasLast ? "lastWeapon" : demoted ? "demoted" : melee ? "knife" : "death", streak);

    if (wasLast || onlyLeft <= 0) {
      this.endMatch(killerId);
      return;
    }
    if (only) return; // same weapon, same magazine: nothing else changes
    if (!levelUp) {
      this.clients.getById(killerId)?.send("progress", { progress: killer.progress, needed: this.cfg.killsPerWeapon } satisfies ProgressMsg);
      return;
    }
    const kr = this.rt.get(killerId);
    if (kr) {
      kr.ammo = this.weaponOf(killer).magSize;
      kr.reloadUntil = 0;
      kr.shotReadyAt = 0;
    }
    this.clients.getById(killerId)?.send("levelup", { level: killer.level });
  }

  private endMatch(winnerId: string) {
    const w = this.state.players.get(winnerId);
    this.state.phase = "ended";
    this.state.winner = w?.name ?? "?";
    this.state.restartAt = Date.now() + END_SCREEN_MS;
    this.state.leaderId = "";
    // "Carte aléatoire": the next map is known from now on, the clients build it during the end screen
    this.state.nextMapId = this.cfg.map === MAP_RANDOM ? drawMapId(this.state.mapId) : "";
    this.state.nextAmb = this.state.nextMapId ? this.timeFor((this.state.mapSeq + 1) % 256) : "";
    const stats: EndStat[] = [];
    this.state.players.forEach((p, id) => {
      const st = this.rt.get(id)?.stats;
      if (!st || p.dummy || (p.spectator && !p.kills && !p.deaths)) return;
      let fav = -1;
      for (const [k, v] of Object.entries(st.byWeapon)) if (fav < 0 || v > (st.byWeapon[fav] ?? 0)) fav = Number(k);
      stats.push({
        id, name: p.name, color: p.color, level: p.level, kills: p.kills, deaths: p.deaths,
        shots: st.shots, hits: st.hits, heads: st.heads, bestStreak: st.bestStreak, dmg: Math.round(st.dmg),
        knifeKills: st.knifeKills, leaderKills: st.leaderKills, favWeapon: fav,
      });
    });
    this.broadcast("win", { id: winnerId, name: this.state.winner, stats } satisfies WinMsg);

    // Faaah mode: the last of the ranking, once the win jingle has started.
    const loser = this.lastPlace(winnerId);
    if (loser) this.clock.setTimeout(() => { if (this.state.phase === "ended") this.faaah(loser, "last"); }, 1200);
  }

  private handleSpectate(client: Client, m: SpectateMsg) {
    const id = client.sessionId;
    const p = this.state.players.get(id);
    const r = this.rt.get(id);
    if (!p || !r || !m || p.dummy) return;
    if (m.on) {
      if (p.spectator) return;
      p.spectator = true;
      p.alive = false;
      p.protected = false;
      r.respawnAt = 0;
      return;
    }
    if (!p.spectator) return;
    p.spectator = false;
    // The room owner may appear right where the free camera is (debug).
    let at: SpawnPoint | undefined;
    const a = m.at;
    if (id === this.state.ownerId && Array.isArray(a) && a.length === 4 && a.every(isNum)) {
      const [x, y, z, yaw] = a;
      if (Math.abs(x) < this.map.halfX - 0.5 && Math.abs(z) < this.map.halfZ - 0.5) {
        const gy = groundAt(this.map.boxes, x, z, y);
        if (!insideGeometry(this.map.boxes, x, gy, z)) at = { x, y: gy, z, yaw };
      }
    }
    if (this.state.phase === "playing") this.spawn(id, at);
  }

  /** "Leader hunt": the single most advanced player (from the 2nd weapon on) is the leader. */
  private updateLeader() {
    if (!this.cfg.leaderHunt || this.state.phase !== "playing") { this.state.leaderId = ""; return; }
    let best: [string, Player] | null = null;
    let tie = false;
    const score = (p: Player) => p.level * 1000 + p.progress * 100 + Math.min(99, p.kills);
    this.state.players.forEach((p, id) => {
      if (p.spectator || p.away) return;
      if (!best || score(p) > score(best[1])) { best = [id, p]; tie = false; }
      else if (score(p) === score(best[1])) tie = true;
    });
    const b = best as [string, Player] | null;
    // "Une seule arme": everyone stays on the first level, the leader is the one with the most kills (2 at least)
    const led = isOnlyWeapon(this.cfg) ? !!b && b[1].kills >= 2 : !!b && b[1].level >= 1;
    this.state.leaderId = b && !tie && led ? b[0] : "";
  }

  /** Lowest-ranked player other than the winner (humans first), if any. */
  private lastPlace(winnerId: string): string | undefined {
    let worst: [string, Player] | undefined;
    for (const humans of [true, false]) {
      this.state.players.forEach((p, id) => {
        if (id === winnerId || p.dummy === humans) return;
        if (!worst) { worst = [id, p]; return; }
        const b = worst[1];
        const worse = b.level - p.level || b.progress - p.progress || b.kills - p.kills || p.deaths - b.deaths;
        if (worse > 0) worst = [id, p];
      });
      if (worst) return worst[0];
    }
    return undefined;
  }

  private faaah(id: string, reason: FaaahReason, streak = 0) {
    if (!this.cfg.faaah) return;
    const p = this.state.players.get(id);
    if (!p) return;
    this.broadcast("faaah", { id, reason, x: p.x, y: p.y, z: p.z, streak } satisfies FaaahMsg);
  }
}
