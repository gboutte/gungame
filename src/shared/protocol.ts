// Message payloads exchanged between client and server.
import type { GameSettings } from "./settings";

export interface JoinOptions {
  name: string;
  roomName?: string;
  isPublic?: boolean;
  settings?: Partial<GameSettings>;
  spectator?: boolean; // join as a spectator (free camera)
  outfit?: number; // wanted outfit (0..OUTFIT_COUNT-1); left out: the server picks one
  color?: number; // wanted colour (index in PLAYER_COLORS); given if no other player has it, else the first free one
}

/** client -> server: change of outfit and/or colour during a match (pause menu). Same rules as on join. */
export interface LookMsg { outfit?: number; color?: number }

export interface RoomMetadata {
  roomName: string;
  isPublic: boolean;
  summary: string;
}

/** client -> server, ~30 Hz */
export interface InputMsg {
  life: number; // spawn counter; stale updates from a previous life are ignored
  x: number; y: number; z: number;
  yaw: number; pitch: number;
  moving: boolean;
  crouch?: boolean; // crouching or sliding (lower hitboxes)
}

/** client -> server */
export interface ShootMsg {
  life: number;
  level: number; // weapon level the client fired with
  o: [number, number, number]; // eye position
  d: [number, number, number][]; // one direction per pellet
  t: number; // server time of the world the client was looking at (lag compensation)
}

/** server -> others: visual/audio of a shot */
export interface ShotFxMsg {
  id: string;
  w: number; // weapon index
  o: [number, number, number];
  e: [number, number, number][]; // end points
  hitPlayer: boolean[];
}

/** server -> shooter */
export interface HitConfirmMsg { victim: string; dmg: number; head: boolean; kill: boolean; backstab?: boolean }

/** client -> server: grenade throw */
/** G pressed: the grenade is pinned, its fuse runs from now (server time of reception). */
export interface CookMsg { life: number }
/** Two kills in a row: the grenade is ready again. */
export interface NadeBonusMsg { streak: number }

export interface ThrowMsg {
  life: number;
  o: [number, number, number]; // release point (eyes)
  v: [number, number, number]; // initial velocity
}

/** server -> others: a grenade was thrown (clients replay the same deterministic trajectory) */
export interface NadeMsg {
  id: string; // thrower
  o: [number, number, number];
  v: [number, number, number];
  fuse: number; gravity: number; bounce: number;
}

/** server -> all: a grenade exploded */
export interface BoomMsg { id: string; x: number; y: number; z: number; r: number }

/** client -> server: quick knife attack (V), whatever the current weapon */
export interface MeleeMsg {
  life: number;
  o: [number, number, number]; // eye position
  d: [number, number, number]; // look direction
  t: number; // server time of the world the client was looking at (lag compensation)
}

/** server -> victim */
export interface DamagedMsg { by: string; dmg: number; fromX: number; fromZ: number }

/** server -> all */
/** client -> server: become a spectator (free camera) or come back in the game.
 *  `at` (room owner only): appear at this spot when coming back (debug). */
export interface SpectateMsg { on: boolean; at?: [number, number, number, number] }

export interface KillMsg {
  killer: string; victim: string; weapon: number; head: boolean; killerName: string; victimName: string;
  killerOnLast: boolean; // the killer just reached the last weapon ("Une seule arme": is one kill away from winning)
  demoted: boolean; // knife kill made the victim go down one weapon
  leaderKill?: boolean; // "leader hunt": the victim was the leader (bonus weapon)
}

/** Per-player match stats, sent with the "win" message. */
export interface EndStat {
  id: string; name: string; color: number; level: number; kills: number; deaths: number;
  shots: number; hits: number; heads: number; bestStreak: number; dmg: number;
  knifeKills: number; leaderKills: number; favWeapon: number; // -1 = none
}
export interface WinMsg { id: string; name: string; stats: EndStat[] }

/** server -> one client: teleport (spawn / correction) */
export interface SpawnMsg { life: number; x: number; y: number; z: number; yaw: number }
export interface CorrectMsg { life: number; x: number; y: number; z: number }

export interface PongMsg { c: number; s: number; l?: number } // l = avg server tick duration (ms)

/** client (room owner) -> server: F2 dev menu */
export type DevAction =
  | { action: "closeSpawn" | "infiniteAmmo" | "fastRespawn" | "god"; value: boolean }
  | { action: "setLevel"; value: number }
  | { action: "move"; key: string; value: number }
  | { action: "moveReset" }
  | { action: "addDummy" | "removeDummies" | "bringAll" | "respawnMe" | "restart" }
  | { action: "settings"; value: Partial<GameSettings> };

/** server -> all: someone used the dev menu */
export interface DevLogMsg { by: string; text: string }

/** server -> killer when a kill did not change weapon yet (kills per weapon > 1) */
export interface ProgressMsg { progress: number; needed: number }

/** Why a "faaah" plays (faaah mode). knife, demoted and lastWeapon are the humiliating, louder ones. */
export type FaaahReason = "death" | "knife" | "demoted" | "lastWeapon" | "whiff" | "last" | "selfNade";

/** server -> all (faaah mode): player `id` deserves a "faaah", heard from (x, y, z) */
export interface FaaahMsg {
  id: string; reason: FaaahReason; x: number; y: number; z: number;
  streak: number; // deaths in a row without a kill (death reasons only, else 0)
}
