// Map registry. Each map is a list of axis-aligned boxes used for rendering on the client and for
// collisions / bullet raycasts / grenade bounces on both client and server (see maps/builder.ts).
// The map is a match setting (`GameSettings.map`), chosen when the room is created.
import { ARENA } from "./maps/arena";
import { DOCKS } from "./maps/docks";
import { DESERT } from "./maps/desert";
import type { MapBox, MapDef, SpawnPoint } from "./maps/builder";

export type { BoxKind, MapBox, MapDef, SpawnPoint, LampDef, SceneryKind, DecorDef, PropName } from "./maps/builder";

/** In the order shown to players. Ids are stored in saved settings: never rename one. */
export const MAP_LIST: readonly MapDef[] = [ARENA, DOCKS, DESERT];
export const MAP_IDS: readonly string[] = MAP_LIST.map((m) => m.id);
export const DEFAULT_MAP_ID = ARENA.id;

/** Unknown or missing id (old saved settings) → the original arena. */
export function getMap(id: string | undefined): MapDef {
  return MAP_LIST.find((m) => m.id === id) ?? ARENA;
}

// ------------------------------------------------------------------ active map (client)
// The client plays one match at a time: the shared helpers (physics, movement, grenades) default
// to these live bindings, set by `setActiveMap` when the match settings are known.
// The server hosts several rooms at once: it never relies on them and passes `map.boxes` explicitly.
export let MAP_BOXES: readonly MapBox[] = ARENA.boxes;
export let SPAWN_POINTS: readonly SpawnPoint[] = ARENA.spawns;
export let CLOSE_SPAWN_POINTS: readonly SpawnPoint[] = ARENA.closeSpawns;

export function setActiveMap(map: MapDef) {
  MAP_BOXES = map.boxes;
  SPAWN_POINTS = map.spawns;
  CLOSE_SPAWN_POINTS = map.closeSpawns;
}
