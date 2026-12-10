// Message payloads exchanged between client and server.

export interface JoinOptions {
  name: string;
  roomName?: string;
  isPublic?: boolean;
}

export interface RoomMetadata {
  roomName: string;
  isPublic: boolean;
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
  w: number; // weapon level
  o: [number, number, number];
  e: [number, number, number][]; // end points
  hitPlayer: boolean[];
}

/** server -> shooter */
export interface HitConfirmMsg { victim: string; dmg: number; head: boolean; kill: boolean }

/** server -> victim */
export interface DamagedMsg { by: string; dmg: number; fromX: number; fromZ: number }

/** server -> all */
export interface KillMsg {
  killer: string; victim: string; weapon: number; head: boolean; killerName: string; victimName: string;
}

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
  | { action: "addDummy" | "removeDummies" | "bringAll" | "respawnMe" | "restart" };

/** server -> all: someone used the dev menu */
export interface DevLogMsg { by: string; text: string }
