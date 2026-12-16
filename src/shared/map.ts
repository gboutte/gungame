// Map registry. Each map is a list of axis-aligned boxes used for rendering on the client and for
// collisions / bullet raycasts / grenade bounces on both client and server (see maps/builder.ts).
// The map is a match setting (`GameSettings.map`): one map, or MAP_RANDOM for another one each match.
import { ARENA } from "./maps/arena";
import { DOCKS } from "./maps/docks";
import { DESERT } from "./maps/desert";
import { NANTES, NANTES_VISIT } from "./maps/nantes";
import type { MapBox, MapDef, PadDef, SpawnPoint } from "./maps/builder";

export type { BoxKind, MapBox, MapDef, PadDef, SpawnPoint, LampDef, SceneryKind, DecorDef, PropName } from "./maps/builder";

/** In the order shown to players. Ids are stored in saved settings: never rename one. */
export const MAP_LIST: readonly MapDef[] = [ARENA, DOCKS, DESERT, NANTES];
export const MAP_IDS: readonly string[] = MAP_LIST.map((m) => m.id);
export const DEFAULT_MAP_ID = ARENA.id;
/** Value of the `map` setting that draws another map for each match (the one in play is `GameState.mapId`). */
export const MAP_RANDOM = "random";
/** Map of the visit room (`/?visite`). */
export const VISIT_MAP_ID = NANTES_VISIT.id;
/** Maps that exist without being offered for a match. */
const HIDDEN_MAPS: readonly MapDef[] = [NANTES_VISIT];

/** Unknown or missing id (old saved settings) → the original arena. */
export function getMap(id: string | undefined): MapDef {
  return MAP_LIST.find((m) => m.id === id) ?? HIDDEN_MAPS.find((m) => m.id === id) ?? ARENA;
}

/** A map id drawn at random, never `not` (the map just played). */
export function drawMapId(not?: string, rand: () => number = Math.random): string {
  const pool = MAP_IDS.filter((id) => id !== not);
  return pool[Math.floor(rand() * pool.length)] ?? DEFAULT_MAP_ID;
}

// ------------------------------------------------------------------ active map (client)
// The client plays one match at a time: the shared helpers (physics, movement, grenades) default
// to these live bindings, set by `setActiveMap` when the match settings are known.
// The server hosts several rooms at once: it never relies on them and passes `map.boxes` explicitly.
export let MAP_BOXES: readonly MapBox[] = ARENA.boxes;
export let SPAWN_POINTS: readonly SpawnPoint[] = ARENA.spawns;
export let CLOSE_SPAWN_POINTS: readonly SpawnPoint[] = ARENA.closeSpawns;

export let MAP_PADS: readonly PadDef[] = ARENA.pads ?? [];

export function setActiveMap(map: MapDef) {
  MAP_PADS = map.pads ?? [];
  MAP_BOXES = map.boxes;
  SPAWN_POINTS = map.spawns;
  CLOSE_SPAWN_POINTS = map.closeSpawns;
}
