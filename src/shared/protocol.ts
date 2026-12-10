// Message payloads exchanged between client and server.
import type { GameSettings } from "./settings";

export interface JoinOptions {
  name: string;
  roomName?: string;
  isPublic?: boolean;
  settings?: Partial<GameSettings>;
  spectator?: boolean; // join as a spectator (free camera)
}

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
export interface HitConfirmMsg { victim: string; dmg: number; head: boolean; kill: boolean }

/** server -> victim */
export interface DamagedMsg { by: string; dmg: number; fromX: number; fromZ: number }

/** server -> all */
/** client -> server: become a spectator (free camera) or come back in the game.
 *  `at` (room owner only): appear at this spot when coming back (debug). */
export interface SpectateMsg { on: boolean; at?: [number, number, number, number] }

export interface KillMsg {
  killer: string; victim: string; weapon: number; head: boolean; killerName: string; victimName: string;
  killerOnLast: boolean; // the killer just reached the last weapon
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
