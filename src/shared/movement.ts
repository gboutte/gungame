// Player movement: tunable parameters + the per-frame movement step (walk, sprint, crouch, slide, jump).
// Shared so the client (prediction) and the server (validation thresholds) always agree on the numbers.
import { PLAYER_HEIGHT, CROUCH_DROP } from "./constants";
import { stepBody, collidesAt, type Body } from "./physics";
import type { MapBox } from "./map";
import { MAP_BOXES, MAP_PADS, type PadDef } from "./map";
import { GRAVITY_MULT_LOW, SPEED_MULT_FAST } from "./settings";

export interface MoveParams {
  walkSpeed: number;     // m/s
  sprintMult: number;    // sprint speed = walkSpeed * sprintMult
  crouchSpeed: number;   // m/s
  groundAccel: number;   // m/s² towards the wished velocity (also the ground friction)
  airControl: number;    // fraction of groundAccel available in the air
  gravity: number;       // m/s²
  jumpHeight: number;    // m
  slideBoost: number;    // slide start speed = sprint speed * slideBoost
  slideTime: number;     // s, speed decays to crouchSpeed over this time
  slideCooldown: number; // s, between two slide starts
  coyoteTime: number;    // s: can still jump just after walking off a ledge
  jumpBuffer: number;    // s: a jump pressed just before landing still happens
  aimSlow: number;       // speed multiplier while aiming down sights
  sprintSpread: number;  // spread multiplier while sprinting
  crouchSpread: number;  // spread multiplier while crouched
  airSpread: number;     // spread multiplier in the air
  sprintFov: number;     // degrees added to the FOV while sprinting
  nadeFuse: number;      // s, grenade fuse from the moment it is pinned (G pressed)
  nadeRadius: number;    // m, blast radius
  nadeDamage: number;    // damage at the center (linear falloff)
  nadeSpeed: number;     // m/s, throw speed
  nadeGravity: number;   // grenade gravity = world gravity * this
  nadeBounce: number;    // 0..1, bounciness
  nadeRecharge: number;  // s, before the next grenade
  pcOn: number;          // collision between players: 1 = on, 0 = off (see shared/playerCollision.ts)
  pcRadius: number;      // m, collision cylinder of a player (two players touch at twice this)
  pcStiff: number;       // 1/s: closing speed allowed per meter of gap, and how fast an overlap resolves
  pcLead: number;        // 0..1: how much of the network delay is compensated when placing the other players
}

export const DEFAULT_MOVE: MoveParams = {
  walkSpeed: 8,
  sprintMult: 1.4,
  crouchSpeed: 4,
  groundAccel: 80,
  airControl: 0.6,
  gravity: 30,
  jumpHeight: 1.3,
  slideBoost: 1.3,
  slideTime: 0.7,
  slideCooldown: 1,
  coyoteTime: 0.1,
  jumpBuffer: 0.1,
  aimSlow: 0.6,
  sprintSpread: 2.5,
  crouchSpread: 0.7,
  airSpread: 2,
  sprintFov: 8,
  nadeFuse: 3,
  nadeRadius: 6,
  nadeDamage: 120,
  nadeSpeed: 22,
  nadeGravity: 0.6,
  nadeBounce: 0.4,
  nadeRecharge: 15,
  pcOn: 1,
  pcRadius: 0.35,
  pcStiff: 12,
  pcLead: 1,
};

export type MoveGroup = "move" | "jump" | "slide" | "aim" | "nade" | "collide";
export const MOVE_GROUPS: { id: MoveGroup; label: string }[] = [
  { id: "move", label: "Déplacement" },
  { id: "jump", label: "Saut et gravité" },
  { id: "slide", label: "Glissade" },
  { id: "aim", label: "Tir en mouvement et caméra" },
  { id: "nade", label: "Grenade" },
  { id: "collide", label: "Collision entre joueurs" },
];

/** Editable range of each parameter (F2 menu), also enforced by the server. */
export const MOVE_LIMITS: Record<keyof MoveParams, { min: number; max: number; step: number; label: string; group: MoveGroup }> = {
  walkSpeed: { min: 4, max: 12, step: 0.5, label: "Vitesse de marche (m/s)", group: "move" },
  sprintMult: { min: 1, max: 2, step: 0.05, label: "Sprint (× marche)", group: "move" },
  crouchSpeed: { min: 1.5, max: 6, step: 0.5, label: "Vitesse accroupi (m/s)", group: "move" },
  groundAccel: { min: 20, max: 150, step: 5, label: "Accélération au sol", group: "move" },
  aimSlow: { min: 0.3, max: 1, step: 0.05, label: "Vitesse en visée (× marche)", group: "move" },
  gravity: { min: 10, max: 50, step: 1, label: "Gravité", group: "jump" },
  jumpHeight: { min: 0.6, max: 2.5, step: 0.1, label: "Hauteur de saut (m)", group: "jump" },
  airControl: { min: 0, max: 1, step: 0.05, label: "Contrôle en l'air", group: "jump" },
  coyoteTime: { min: 0, max: 0.3, step: 0.02, label: "Coyote time (s)", group: "jump" },
  jumpBuffer: { min: 0, max: 0.3, step: 0.02, label: "Buffer de saut (s)", group: "jump" },
  slideBoost: { min: 1, max: 1.8, step: 0.05, label: "Boost (× sprint)", group: "slide" },
  slideTime: { min: 0.3, max: 1.5, step: 0.05, label: "Durée (s)", group: "slide" },
  slideCooldown: { min: 0, max: 3, step: 0.1, label: "Attente entre deux (s)", group: "slide" },
  sprintSpread: { min: 1, max: 5, step: 0.25, label: "Dispersion en sprint (×)", group: "aim" },
  crouchSpread: { min: 0.3, max: 1, step: 0.05, label: "Dispersion accroupi (×)", group: "aim" },
  airSpread: { min: 1, max: 4, step: 0.25, label: "Dispersion en l'air (×)", group: "aim" },
  sprintFov: { min: 0, max: 20, step: 1, label: "FOV en plus au sprint (°)", group: "aim" },
  nadeFuse: { min: 0.5, max: 4, step: 0.1, label: "Délai d'explosion (s)", group: "nade" },
  nadeRadius: { min: 2, max: 10, step: 0.5, label: "Rayon (m)", group: "nade" },
  nadeDamage: { min: 20, max: 250, step: 5, label: "Dégâts au centre", group: "nade" },
  nadeSpeed: { min: 6, max: 35, step: 1, label: "Force du lancer (m/s)", group: "nade" },
  nadeGravity: { min: 0.2, max: 1.5, step: 0.05, label: "Gravité (× monde)", group: "nade" },
  nadeBounce: { min: 0, max: 0.8, step: 0.05, label: "Rebond", group: "nade" },
  nadeRecharge: { min: 2, max: 60, step: 1, label: "Recharge (s)", group: "nade" },
  pcOn: { min: 0, max: 1, step: 1, label: "Activée (0 = non, 1 = oui)", group: "collide" },
  pcRadius: { min: 0.2, max: 0.5, step: 0.01, label: "Rayon du corps (m)", group: "collide" },
  pcStiff: { min: 5, max: 40, step: 1, label: "Fermeté du contact", group: "collide" },
  pcLead: { min: 0, max: 1, step: 0.05, label: "Compensation du délai réseau", group: "collide" },
};

export const MOVE_KEYS = Object.keys(DEFAULT_MOVE) as (keyof MoveParams)[];

export function clampMoveParam(key: keyof MoveParams, v: number): number {
  const l = MOVE_LIMITS[key];
  if (!Number.isFinite(v)) return DEFAULT_MOVE[key];
  return Math.max(l.min, Math.min(l.max, v));
}

export function jumpVelocity(p: MoveParams): number {
  return Math.sqrt(2 * p.gravity * p.jumpHeight);
}

/**
 * Match modifiers (shared/settings.ts) applied on top of the tuned parameters.
 * Low gravity keeps the jump impulse, so players jump higher and float longer.
 */
export function applyModifiers(base: MoveParams, mods: { lowGravity: boolean; fast: boolean }): MoveParams {
  const p = { ...base };
  if (mods.lowGravity) { p.gravity *= GRAVITY_MULT_LOW; p.jumpHeight /= GRAVITY_MULT_LOW; }
  if (mods.fast) { p.walkSpeed *= SPEED_MULT_FAST; p.crouchSpeed *= SPEED_MULT_FAST; }
  return p;
}

/** Feet on the mat of a trampoline. */
export function onPad(pad: PadDef, x: number, y: number, z: number, margin = 0): boolean {
  const r = pad.half + 0.25 + margin;
  return Math.abs(x - pad.x) < r && Math.abs(z - pad.z) < r && Math.abs(y - pad.top) < 0.05 + margin;
}

/** Vertical speed given by a trampoline. */
export function padVelocity(pad: PadDef, gravity: number): number {
  return Math.sqrt(2 * gravity * (pad.apex - pad.top));
}

/** Highest horizontal speed reachable with these parameters (slide start). */
export function maxHorizSpeed(p: MoveParams): number {
  const sprint = p.walkSpeed * p.sprintMult;
  return Math.max(p.walkSpeed, sprint, sprint * p.slideBoost);
}

// ------------------------------------------------------------------ state

export interface MoveState extends Body {
  crouching: boolean;
  sprinting: boolean;
  slideT: number;        // >0 while sliding: time left
  slideSpeed: number;    // speed at slide start
  slideReadyIn: number;  // cooldown left
  sinceGround: number;   // time since last on ground (coyote time)
  jumpQueued: number;    // time left on a buffered jump press
}

export function newMoveState(): MoveState {
  return {
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, onGround: false, h: PLAYER_HEIGHT,
    crouching: false, sprinting: false, slideT: 0, slideSpeed: 0, slideReadyIn: 0, sinceGround: 1, jumpQueued: 0,
  };
}

export function resetMoveState(s: MoveState, x: number, y: number, z: number) {
  Object.assign(s, newMoveState(), { x, y, z });
}

export interface MoveInput {
  fx: number; fz: number;    // local wish direction (right, forward), each in [-1, 1]
  yaw: number;
  sprint: boolean;           // sprint key held
  crouch: boolean;           // crouch key held
  crouchPressed: boolean;    // crouch key went down this frame
  jumpPressed: boolean;      // jump key went down this frame
  aiming: boolean;
}

export interface MoveEvents { jumped: boolean; landed: number; slideStarted: boolean; /** thrown up by a trampoline */ launched: boolean }

const CROUCH_HEIGHT = PLAYER_HEIGHT - CROUCH_DROP;
const SUBSTEP = 1 / 120;

function canStand(s: MoveState, boxes: readonly MapBox[]) {
  return !collidesAt(s.x, s.y + 0.01, s.z, boxes, PLAYER_HEIGHT);
}

/** Advances the player by dt. Returns what happened (for sounds / effects). */
export function stepMove(
  s: MoveState, inp: MoveInput, p: MoveParams, dt: number, boxes: readonly MapBox[] = MAP_BOXES,
  pads: readonly PadDef[] = MAP_PADS,
): MoveEvents {
  const ev: MoveEvents = { jumped: false, landed: 0, slideStarted: false, launched: false };

  let fx = inp.fx, fz = inp.fz;
  const len = Math.hypot(fx, fz);
  if (len > 1) { fx /= len; fz /= len; }

  s.slideReadyIn = Math.max(0, s.slideReadyIn - dt);
  s.sinceGround = s.onGround ? 0 : s.sinceGround + dt;
  if (inp.jumpPressed) s.jumpQueued = p.jumpBuffer;
  else s.jumpQueued = Math.max(0, s.jumpQueued - dt);

  const sprintSpeed = p.walkSpeed * p.sprintMult;
  const horizSpeed = Math.hypot(s.vx, s.vz);

  // --- sprint: forward (diagonals included), not aiming, not crouched
  s.sprinting = inp.sprint && fz > 0.1 && !inp.aiming && !s.crouching && s.slideT <= 0;

  // --- slide: crouch pressed while sprinting fast on the ground
  if (inp.crouchPressed && s.onGround && s.slideT <= 0 && s.slideReadyIn <= 0 &&
      (s.sprinting || inp.sprint) && horizSpeed > p.walkSpeed * 1.05) {
    s.slideT = p.slideTime;
    s.slideSpeed = sprintSpeed * p.slideBoost;
    s.slideReadyIn = p.slideCooldown;
    s.sprinting = false;
    s.crouching = true;
    const k = s.slideSpeed / horizSpeed;
    s.vx *= k; s.vz *= k;
    ev.slideStarted = true;
  }

  // --- slide cancel: releasing the crouch key stands up (if there is room), keeping the momentum
  if (s.slideT > 0 && !inp.crouch) {
    s.slideT = 0;
    if (canStand(s, boxes)) s.crouching = false;
  }

  // --- crouch (stand up only if there is room)
  if (s.slideT <= 0) {
    if (inp.crouch) s.crouching = true;
    else if (s.crouching && canStand(s, boxes)) s.crouching = false;
    if (s.crouching) s.sprinting = false;
  }
  s.h = s.crouching ? CROUCH_HEIGHT : PLAYER_HEIGHT;

  // --- jump (buffered press + coyote time); ends a slide, keeping its momentum
  if (s.jumpQueued > 0 && (s.onGround || s.sinceGround < p.coyoteTime) && s.vy <= 0.01) {
    if (s.crouching && !canStand(s, boxes)) {
      // no room to stand: no jump
    } else {
      s.vy = jumpVelocity(p);
      s.onGround = false;
      s.sinceGround = Infinity; // no second jump from coyote time
      s.jumpQueued = 0;
      s.slideT = 0;
      s.crouching = false;
      s.h = PLAYER_HEIGHT;
      ev.jumped = true;
    }
  }

  // --- horizontal velocity
  if (s.slideT > 0) {
    s.slideT -= dt;
    if (!s.onGround) {
      s.slideT = 0; // slid off a ledge: keep the momentum, back to normal air control
    } else {
      const k = Math.max(0, s.slideT) / p.slideTime;
      const target = p.crouchSpeed + (s.slideSpeed - p.crouchSpeed) * k;
      const cur = Math.hypot(s.vx, s.vz);
      if (cur > 1e-3) { s.vx *= target / cur; s.vz *= target / cur; }
    }
    if (s.slideT <= 0) {
      s.slideT = 0;
      if (!inp.crouch && canStand(s, boxes)) s.crouching = false;
    }
  } else {
    let speed = s.crouching ? p.crouchSpeed : s.sprinting ? sprintSpeed : p.walkSpeed;
    if (inp.aiming && !s.crouching) speed *= p.aimSlow;
    const sin = Math.sin(inp.yaw), cos = Math.cos(inp.yaw);
    const wishX = (fz * sin + fx * cos) * speed;
    const wishZ = (fz * cos - fx * sin) * speed;
    const accel = p.groundAccel * (s.onGround ? 1 : p.airControl) * dt;
    const ax = wishX - s.vx, az = wishZ - s.vz;
    const al = Math.hypot(ax, az);
    if (al > 0) {
      const k = Math.min(1, accel / al);
      s.vx += ax * k;
      s.vz += az * k;
    }
  }
  s.h = s.crouching ? CROUCH_HEIGHT : PLAYER_HEIGHT;

  // --- integrate
  const wasGround = s.onGround;
  const fallSpeed = -s.vy;
  const steps = Math.max(1, Math.ceil(dt / SUBSTEP));
  for (let i = 0; i < steps; i++) stepBody(s, dt / steps, boxes, p.gravity);
  if (!wasGround && s.onGround) ev.landed = fallSpeed;

  // --- trampoline: straight up, the player steers; same height whatever the gravity
  if (s.onGround) for (const pad of pads) {
    if (!onPad(pad, s.x, s.y, s.z)) continue;
    s.vy = padVelocity(pad, p.gravity);
    s.onGround = false;
    s.sinceGround = Infinity;
    s.jumpQueued = 0;
    s.slideT = 0;
    ev.launched = true;
    break;
  }
  return ev;
}
