// The gun game ladder: each kill advances you to the next weapon.
// The first player to get a kill with the last weapon (knife) wins.

export interface WeaponDef {
  id: string;
  name: string;
  damage: number; // per bullet / pellet
  headshotMult: number;
  fireIntervalMs: number;
  auto: boolean;
  pellets: number;
  spread: number; // radians, hip fire cone (half-angle)
  aimSpread: number; // radians when aiming
  moveSpreadMult: number; // spread multiplier while moving
  magSize: number; // 0 = infinite (melee)
  reloadMs: number;
  range: number;
  recoil: number; // view kick (radians)
  burst?: number; // shots per trigger pull
  burstIntervalMs?: number;
  aimFov: number; // camera fov while aiming (radians)
  melee?: boolean;
  // view model look
  color: string;
  accent: string;
  sound: { freq: number; decay: number; noise: number; gain: number };
}

const DEG = Math.PI / 180;

export const WEAPONS: WeaponDef[] = [
  {
    id: "pistol", name: "Pistolet", damage: 28, headshotMult: 2.2, fireIntervalMs: 220, auto: false,
    pellets: 1, spread: 1.2 * DEG, aimSpread: 0.3 * DEG, moveSpreadMult: 1.6, magSize: 12, reloadMs: 1300,
    range: 120, recoil: 1.6 * DEG, aimFov: 60 * DEG, color: "#3a3f4b", accent: "#9aa4b8",
    sound: { freq: 900, decay: 0.12, noise: 0.8, gain: 0.5 },
  },
  {
    id: "revolver", name: "Revolver", damage: 55, headshotMult: 2, fireIntervalMs: 520, auto: false,
    pellets: 1, spread: 1.0 * DEG, aimSpread: 0.15 * DEG, moveSpreadMult: 2, magSize: 6, reloadMs: 2000,
    range: 150, recoil: 4 * DEG, aimFov: 55 * DEG, color: "#6b4a2b", accent: "#c9c9c9",
    sound: { freq: 400, decay: 0.3, noise: 1, gain: 0.7 },
  },
  {
    id: "smg", name: "Mitraillette", damage: 17, headshotMult: 1.6, fireIntervalMs: 70, auto: true,
    pellets: 1, spread: 2.6 * DEG, aimSpread: 1.4 * DEG, moveSpreadMult: 1.2, magSize: 32, reloadMs: 1700,
    range: 80, recoil: 0.8 * DEG, aimFov: 62 * DEG, color: "#2b2f36", accent: "#ff8a3d",
    sound: { freq: 1300, decay: 0.07, noise: 0.7, gain: 0.35 },
  },
  {
    id: "shotgun", name: "Fusil à pompe", damage: 16, headshotMult: 1.4, fireIntervalMs: 850, auto: false,
    pellets: 9, spread: 5.5 * DEG, aimSpread: 4 * DEG, moveSpreadMult: 1, magSize: 6, reloadMs: 2200,
    range: 40, recoil: 6 * DEG, aimFov: 64 * DEG, color: "#5a3a22", accent: "#2b2b2b",
    sound: { freq: 250, decay: 0.4, noise: 1, gain: 0.8 },
  },
  {
    id: "ar", name: "Fusil d'assaut", damage: 24, headshotMult: 1.8, fireIntervalMs: 105, auto: true,
    pellets: 1, spread: 2.0 * DEG, aimSpread: 0.5 * DEG, moveSpreadMult: 1.8, magSize: 30, reloadMs: 2000,
    range: 150, recoil: 1.1 * DEG, aimFov: 50 * DEG, color: "#4b5320", accent: "#1f1f1f",
    sound: { freq: 700, decay: 0.12, noise: 0.9, gain: 0.5 },
  },
  {
    id: "burst", name: "Fusil rafale", damage: 30, headshotMult: 1.8, fireIntervalMs: 380, auto: false,
    pellets: 1, spread: 1.6 * DEG, aimSpread: 0.35 * DEG, moveSpreadMult: 1.8, magSize: 24, reloadMs: 2100,
    range: 150, recoil: 1.0 * DEG, burst: 3, burstIntervalMs: 70, aimFov: 48 * DEG,
    color: "#d9d4c7", accent: "#3a3f4b",
    sound: { freq: 800, decay: 0.1, noise: 0.9, gain: 0.45 },
  },
  {
    id: "lmg", name: "Mitrailleuse", damage: 22, headshotMult: 1.6, fireIntervalMs: 80, auto: true,
    pellets: 1, spread: 3.0 * DEG, aimSpread: 1.2 * DEG, moveSpreadMult: 1.6, magSize: 75, reloadMs: 3500,
    range: 130, recoil: 0.9 * DEG, aimFov: 55 * DEG, color: "#30343a", accent: "#c4a35a",
    sound: { freq: 500, decay: 0.12, noise: 1, gain: 0.55 },
  },
  {
    id: "sniper", name: "Fusil de précision", damage: 95, headshotMult: 2, fireIntervalMs: 1300, auto: false,
    pellets: 1, spread: 6 * DEG, aimSpread: 0, moveSpreadMult: 1.5, magSize: 5, reloadMs: 2600,
    range: 400, recoil: 5 * DEG, aimFov: 18 * DEG, color: "#2f4f3a", accent: "#151515",
    sound: { freq: 200, decay: 0.6, noise: 1, gain: 0.9 },
  },
  {
    id: "deagle", name: "Magnum", damage: 48, headshotMult: 2.2, fireIntervalMs: 420, auto: false,
    pellets: 1, spread: 1.5 * DEG, aimSpread: 0.4 * DEG, moveSpreadMult: 2, magSize: 7, reloadMs: 1800,
    range: 140, recoil: 5 * DEG, aimFov: 55 * DEG, color: "#b9b9b9", accent: "#3a3a3a",
    sound: { freq: 320, decay: 0.28, noise: 1, gain: 0.75 },
  },
  {
    id: "knife", name: "Couteau", damage: 55, headshotMult: 1, fireIntervalMs: 420, auto: true,
    pellets: 1, spread: 0, aimSpread: 0, moveSpreadMult: 1, magSize: 0, reloadMs: 0,
    range: 2.5, recoil: 0, aimFov: 70 * DEG, melee: true, color: "#cfd6df", accent: "#2b2b2b",
    sound: { freq: 2400, decay: 0.08, noise: 0.5, gain: 0.25 },
  },
];

export const LAST_LEVEL = WEAPONS.length - 1;

export function weaponForLevel(level: number): WeaponDef {
  return WEAPONS[Math.max(0, Math.min(LAST_LEVEL, level))];
}

/** Shortest time a trigger pull (incl. burst) occupies: used by the server rate limiter. */
export function minShotGapMs(w: WeaponDef): number {
  return w.burst ? (w.burstIntervalMs ?? w.fireIntervalMs) : w.fireIntervalMs;
}

// ------------------------------------------------------------ quick melee
// Knife attack available at any time (V / middle click), without switching weapon.

export const KNIFE_INDEX = WEAPONS.findIndex((w) => w.melee);
export const QUICK_MELEE_MS = 550; // client: no shooting during the stab
export const QUICK_MELEE_COOLDOWN_MS = 650;
/** Backstab: attacker within this half-angle behind the victim (radians) kills in one hit. */
export const BACKSTAB_HALF_ANGLE = Math.PI / 4;

/** Is the attacker (ax, az) behind a victim at (vx, vz) looking towards `victimYaw`? */
/**
 * Knife reach: one ray was easy to slip past. Rays fanned around the view direction (yaw, pitch offsets in
 * radians, centre first so the target under the crosshair wins) make a swing near a player connect.
 */
const MELEE_FAN: readonly [number, number][] = [
  [0, 0], [0.14, 0], [-0.14, 0], [0, 0.14], [0, -0.14], [0.28, 0], [-0.28, 0],
  [0.14, 0.14], [-0.14, 0.14], [0.14, -0.14], [-0.14, -0.14], [0, 0.28], [0, -0.28],
];
export function meleeDirs(dx: number, dy: number, dz: number): [number, number, number][] {
  const yaw = Math.atan2(dx, dz), pitch = Math.asin(Math.max(-1, Math.min(1, -dy)));
  return MELEE_FAN.map(([a, b]) => {
    const y = yaw + a, p = Math.max(-1.55, Math.min(1.55, pitch + b)), cp = Math.cos(p);
    return [Math.sin(y) * cp, -Math.sin(p), Math.cos(y) * cp];
  });
}

/** Knife damage follows the match's max HP, so it always takes two stabs from the front (55 at 100 HP). */
export const meleeDamage = (maxHp: number): number => Math.ceil(WEAPONS[KNIFE_INDEX].damage * maxHp / 100);

export function isBackstab(victimYaw: number, vx: number, vz: number, ax: number, az: number): boolean {
  const dx = ax - vx, dz = az - vz;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return false;
  const facing = (Math.sin(victimYaw) * dx + Math.cos(victimYaw) * dz) / len; // 1 = in front, -1 = behind
  return facing < -Math.cos(BACKSTAB_HALF_ANGLE);
}
