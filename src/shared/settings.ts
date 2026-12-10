// Match settings chosen by the room owner (at creation, then from the F2 menu).
import { WEAPONS } from "./weapons";
import { MAX_PLAYERS } from "./constants";
import { DEFAULT_MAP_ID, MAP_IDS, getMap } from "./map";

export type LadderMode = "normal" | "short" | "random" | "reverse";

export interface GameSettings {
  map: string; // map id (shared/map.ts), fixed for the life of the room
  ladder: LadderMode;
  killsPerWeapon: 1 | 2;
  knifeDemote: boolean;
  timeLimitMin: 0 | 5 | 10 | 15;
  maxHp: 50 | 100 | 150;
  regen: boolean;
  respawnSec: 0 | 3 | 5;
  spawnProtectionSec: 0 | 1.5 | 3;
  maxPlayers: number;
  headshotOnly: boolean;
  instagib: boolean;
  lowGravity: boolean;
  fast: boolean;
  leaderHunt: boolean;
  faaah: boolean;
}

export const DEFAULT_SETTINGS: GameSettings = {
  map: DEFAULT_MAP_ID,
  ladder: "normal",
  killsPerWeapon: 1,
  knifeDemote: false,
  timeLimitMin: 0,
  maxHp: 100,
  regen: false,
  respawnSec: 3,
  spawnProtectionSec: 1.5,
  maxPlayers: MAX_PLAYERS,
  headshotOnly: false,
  instagib: false,
  lowGravity: false,
  fast: false,
  leaderHunt: false,
  faaah: false, // behind the FEATURE_FAAAH flag
};

/** Precision modes (headshots only, one-shot) have no grenade: area damage defeats their point. */
export const grenadesEnabled = (s: Pick<GameSettings, "headshotOnly" | "instagib">): boolean => !s.headshotOnly && !s.instagib;

export const GRAVITY_MULT_LOW = 0.4;
export const SPEED_MULT_FAST = 1.5;
export const REGEN_DELAY_MS = 4000;
export const REGEN_PER_SEC = 20;

function pick<T>(v: unknown, allowed: readonly T[], def: T): T {
  return allowed.includes(v as T) ? (v as T) : def;
}

/** Accepts anything (client input), returns valid settings. */
export function sanitizeSettings(raw: unknown): GameSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_SETTINGS;
  const bool = (k: keyof GameSettings) => (typeof r[k] === "boolean" ? (r[k] as boolean) : (d[k] as boolean));
  const mp = Math.round(Number(r.maxPlayers));
  return {
    map: pick(r.map, MAP_IDS, d.map),
    ladder: pick(r.ladder, ["normal", "short", "random", "reverse"] as const, d.ladder),
    killsPerWeapon: pick(r.killsPerWeapon, [1, 2] as const, d.killsPerWeapon),
    knifeDemote: bool("knifeDemote"),
    timeLimitMin: pick(r.timeLimitMin, [0, 5, 10, 15] as const, d.timeLimitMin),
    maxHp: pick(r.maxHp, [50, 100, 150] as const, d.maxHp),
    regen: bool("regen"),
    respawnSec: pick(r.respawnSec, [0, 3, 5] as const, d.respawnSec),
    spawnProtectionSec: pick(r.spawnProtectionSec, [0, 1.5, 3] as const, d.spawnProtectionSec),
    maxPlayers: Number.isFinite(mp) ? Math.max(2, Math.min(MAX_PLAYERS, mp)) : d.maxPlayers,
    headshotOnly: bool("headshotOnly"),
    instagib: bool("instagib"),
    lowGravity: bool("lowGravity"),
    fast: bool("fast"),
    leaderHunt: bool("leaderHunt"),
    faaah: bool("faaah"),
  };
}

const KNIFE = WEAPONS.findIndex((w) => w.melee);
const SHORT = ["pistol", "shotgun", "ar", "sniper"].map((id) => WEAPONS.findIndex((w) => w.id === id));

/** Weapon indices, in order. Ends with the knife, except "reverse" (strongest gun first, ends with the pistol). */
export function buildLadder(mode: LadderMode, rand: () => number = Math.random): number[] {
  if (mode === "short") return [...SHORT, KNIFE];
  const guns = WEAPONS.map((_, i) => i).filter((i) => i !== KNIFE);
  if (mode === "reverse") return guns.reverse();
  if (mode === "random") {
    for (let i = guns.length - 1; i > 0; i--) {
      const j = Math.floor(rand() * (i + 1));
      [guns[i], guns[j]] = [guns[j], guns[i]];
    }
  }
  return [...guns, KNIFE];
}

/** Short human summary, e.g. for the room list and the scoreboard. */
export function settingsSummary(s: GameSettings, withMap = true): string {
  const parts: string[] = [];
  if (withMap) parts.push(getMap(s.map).name);
  parts.push(({ normal: "Parcours normal", short: "Parcours court", random: "Armes aléatoires", reverse: "Parcours inversé" } as const)[s.ladder]);
  if (s.leaderHunt) parts.push("Chasse au leader");
  if (s.killsPerWeapon > 1) parts.push(`${s.killsPerWeapon} kills/arme`);
  if (s.knifeDemote) parts.push("Rétrogradation au couteau");
  if (s.timeLimitMin) parts.push(`${s.timeLimitMin} min`);
  if (s.maxHp !== 100) parts.push(`${s.maxHp} PV`);
  if (s.regen) parts.push("Régénération");
  if (s.instagib) parts.push("One-shot");
  if (s.headshotOnly) parts.push("Headshots uniquement");
  if (s.lowGravity) parts.push("Gravité lunaire");
  if (s.fast) parts.push("Vitesse x1.5");
  if (s.faaah) parts.push("Mode faaah");
  return parts.join(" · ");
}
