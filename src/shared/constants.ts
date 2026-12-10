// Gameplay & network constants shared by client and server.

export const ROOM_NAME = "arena";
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

// Movement (tunable values live in shared/movement.ts)
export const COYOTE_TIME = 0.1; // s: can still jump just after walking off a ledge
export const JUMP_BUFFER = 0.1; // s: a jump pressed just before landing still happens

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

export const PLAYER_COLORS = [
  "#ff5a5f", "#3aa0ff", "#ffc93c", "#4cd97b",
  "#b86bff", "#ff8a3d", "#2ee6d6", "#ff6bd6",
];
