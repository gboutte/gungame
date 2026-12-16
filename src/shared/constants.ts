// Gameplay & network constants shared by client and server.

export const ROOM_NAME = "arena";
/** The visit: one shared room, opened by `/?visite`. Nobody is armed, everyone appears at the map's entrance. */
export const VISIT_ROOM = "visit";
export const MAX_PLAYERS = 8;

export const SERVER_TICK_MS = 1000 / 30; // simulation tick
export const PATCH_RATE_MS = 1000 / 30; // state broadcast
export const INPUT_RATE_MS = 1000 / 30; // client -> server position updates
export const INTERP_DELAY_MS = 100; // remote players are rendered this far in the past

// Player body
export const PLAYER_RADIUS = 0.4;
export const PLAYER_HEIGHT = 1.8;
export const EYE_HEIGHT = 1.62;
export const STEP_HEIGHT = 0.45;

export const CROUCH_DROP = 0.6; // crouching lowers the body, eyes and hitboxes by this much
// Movement values are tunable: see shared/movement.ts

// Hitboxes (relative to feet position)
export const BODY_HALF_WIDTH = 0.38;
export const BODY_TOP = 1.42;
export const HEAD_HALF_WIDTH = 0.24;
export const HEAD_TOP = 1.86;

// Rules
export const MAX_HP = 100;
export const RESPAWN_DELAY_MS = 3000;
export const SPAWN_PROTECTION_MS = 1500;
export const END_SCREEN_MS = 10000;
export const MAX_LAG_COMPENSATION_MS = 300;

// Reconnection (see GunGameRoom.onDrop)
export const RECONNECT_GRACE_S = 120; // a dropped player's seat and score are kept this long
export const RECONNECT_BODY_S = 15; // ...and their body stays in the world this long, then it is parked

/** Character outfits a player can wear (models in client/avatar.ts, same order). */
export const OUTFIT_COUNT = 5;

export const PLAYER_COLORS = [
  "#ff5a5f", "#3aa0ff", "#ffc93c", "#4cd97b",
  "#b86bff", "#ff8a3d", "#2ee6d6", "#ff6bd6",
];
