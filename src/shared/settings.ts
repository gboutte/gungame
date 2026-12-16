// Match settings chosen by the room owner (at creation, then from the F2 menu).
import { WEAPONS } from "./weapons";
import { MAX_PLAYERS } from "./constants";
import { MAP_IDS, MAP_RANDOM, getMap } from "./map";
import { TIME_IDS, TIME_NAMES, TIME_RANDOM, WEATHER_IDS, WEATHER_NAMES, WEATHER_RANDOM, type TimeId, type WeatherId } from "./weather";

export type LadderMode = "normal" | "short" | "random" | "reverse" | "only";

/** Settings of the visit room: no clock, no protection halo, a clear day. */
export const VISIT_SETTINGS = {
  weather: "clear", time: "day", timeLimitMin: 0, spawnProtectionSec: 0, leaderHunt: false, faaah: false, regen: false,
} satisfies Partial<GameSettings>;

/** "Une seule arme" mode (ladder "only"): first to this many kills wins. */
export const KILL_TARGETS = [10, 15, 20, 25, 30, 50] as const;
export const KILLS_PER_WEAPON_MIN = 1;
export const KILLS_PER_WEAPON_MAX = 20;
export const MAX_HP_OPTIONS = [50, 100, 150, 200] as const;

export type KillTarget = (typeof KILL_TARGETS)[number];
/** Value of `onlyWeapon` that draws one weapon for each match. */
export const ONLY_RANDOM = "random";

export interface GameSettings {
  map: string; // map id (shared/map.ts), or MAP_RANDOM: another map drawn for each match
  /** Weather id (shared/weather.ts), or WEATHER_RANDOM: drawn for each match among what the map allows. */
  weather: WeatherId | typeof WEATHER_RANDOM;
  /** Time of day, or TIME_RANDOM: drawn from the room id, then again at each map change. */
  time: TimeId | typeof TIME_RANDOM;
  ladder: LadderMode;
  /** Kills needed on each weapon to move to the next (free field, KILLS_PER_WEAPON_MIN..MAX). */
  killsPerWeapon: number;
  knifeDemote: boolean;
  timeLimitMin: 0 | 5 | 10 | 15;
  maxHp: (typeof MAX_HP_OPTIONS)[number];
  regen: boolean;
  respawnSec: 0 | 3 | 5;
  spawnProtectionSec: 0 | 1.5 | 3;
  maxPlayers: number;
  headshotOnly: boolean;
  instagib: boolean;
  lowGravity: boolean;
  fast: boolean;
  leaderHunt: boolean;
  /** Compass on the HUD: where gunshots come from, and the nearest enemy after a quiet while (client/compass.ts). */
  compass: boolean;
  faaah: boolean;
  /** "only" ladder: weapon id (see WEAPONS) played by everyone, or ONLY_RANDOM. */
  onlyWeapon: string;
  /** "only" ladder: kills needed to win. */
  killTarget: KillTarget;
}

export const DEFAULT_SETTINGS: GameSettings = {
  map: MAP_RANDOM, // a new map drawn for each match unless the owner picks one
  weather: WEATHER_RANDOM,
  time: TIME_RANDOM,
  ladder: "normal",
  killsPerWeapon: 1,
  knifeDemote: false,
  timeLimitMin: 5,
  maxHp: 150,
  regen: false,
  respawnSec: 3,
  spawnProtectionSec: 1.5,
  maxPlayers: MAX_PLAYERS,
  headshotOnly: false,
  instagib: false,
  lowGravity: false,
  fast: false,
  leaderHunt: false,
  compass: true,
  faaah: false, // behind the FEATURE_FAAAH flag; where the flag is on, new rooms and new browsers get it on
  onlyWeapon: "sniper",
  killTarget: 20,
};

/** "Une seule arme" mode: one weapon for the whole match, no ladder, first to `killTarget` kills. */
export const isOnlyWeapon = (s: Pick<GameSettings, "ladder">): boolean => s.ladder === "only";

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
  const kpw = Math.round(Number(r.killsPerWeapon));
  return {
    map: pick(r.map, [...MAP_IDS, MAP_RANDOM], d.map),
    weather: pick(r.weather, [...WEATHER_IDS, WEATHER_RANDOM], d.weather),
    time: pick(r.time, [...TIME_IDS, TIME_RANDOM], d.time),
    ladder: pick(r.ladder, ["normal", "short", "random", "reverse", "only"] as const, d.ladder),
    killsPerWeapon: r.killsPerWeapon != null && Number.isFinite(kpw) ? Math.max(KILLS_PER_WEAPON_MIN, Math.min(KILLS_PER_WEAPON_MAX, kpw)) : d.killsPerWeapon,
    knifeDemote: bool("knifeDemote"),
    timeLimitMin: pick(r.timeLimitMin, [0, 5, 10, 15] as const, d.timeLimitMin),
    maxHp: pick(r.maxHp, MAX_HP_OPTIONS, d.maxHp),
    regen: bool("regen"),
    respawnSec: pick(r.respawnSec, [0, 3, 5] as const, d.respawnSec),
    spawnProtectionSec: pick(r.spawnProtectionSec, [0, 1.5, 3] as const, d.spawnProtectionSec),
    maxPlayers: Number.isFinite(mp) ? Math.max(2, Math.min(MAX_PLAYERS, mp)) : d.maxPlayers,
    headshotOnly: bool("headshotOnly"),
    instagib: bool("instagib"),
    lowGravity: bool("lowGravity"),
    fast: bool("fast"),
    leaderHunt: bool("leaderHunt"),
    compass: bool("compass"),
    faaah: bool("faaah"),
    onlyWeapon: pick(r.onlyWeapon, [...WEAPONS.map((w) => w.id), ONLY_RANDOM], d.onlyWeapon),
    killTarget: pick(r.killTarget, KILL_TARGETS, d.killTarget),
  };
}

const KNIFE = WEAPONS.findIndex((w) => w.melee);
const SHORT = ["pistol", "shotgun", "ar", "sniper"].map((id) => WEAPONS.findIndex((w) => w.id === id));

/**
 * Weapon indices, in order. Ends with the knife, except "reverse" (strongest gun first, ends with the pistol)
 * and "only" (a single entry: `onlyWeapon`, drawn among all weapons when it is ONLY_RANDOM or unknown).
 */
export function buildLadder(mode: LadderMode, rand: () => number = Math.random, onlyWeapon: string = ONLY_RANDOM): number[] {
  if (mode === "only") {
    const i = WEAPONS.findIndex((w) => w.id === onlyWeapon);
    return [i >= 0 ? i : Math.floor(rand() * WEAPONS.length)];
  }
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

/**
 * Short human summary, e.g. for the room list and the scoreboard.
 * `withMap`: false where the map is chosen apart (presets).
 * `drawn`: weapon index in play, to name the weapon when "only" mode drew it at random.
 * `mapInPlay`: id of the map being played, named after "Carte aléatoire" when the map is drawn for each match.
 * `sky`: weather and time of day in play (state `weather` / `amb`), named after the map: "Quai 9 · Pluie · Nuit".
 * Without it only what the settings force is named. Clear weather is never named.
 */
export function settingsSummary(s: GameSettings, drawn?: number, withMap = true, mapInPlay?: string, sky?: { weather?: string; amb?: string }): string {
  const parts: string[] = [];
  if (withMap) {
    parts.push(s.map === MAP_RANDOM ? `Carte aléatoire${mapInPlay ? ` (${getMap(mapInPlay).name})` : ""}` : getMap(s.map).name);
    const w = sky?.weather || (s.weather === WEATHER_RANDOM ? "" : s.weather), t = sky?.amb || (s.time === TIME_RANDOM ? "" : s.time);
    if (w && w !== "clear" && w in WEATHER_NAMES) parts.push(WEATHER_NAMES[w as WeatherId]);
    if (t && t in TIME_NAMES) parts.push(TIME_NAMES[t as TimeId]);
  }
  const only = isOnlyWeapon(s);
  if (only) {
    const w = WEAPONS.find((x) => x.id === s.onlyWeapon) ?? (drawn === undefined ? undefined : WEAPONS[drawn]);
    parts.push(`Une seule arme : ${w ? w.name : "aléatoire"}`, `${s.killTarget} kills pour gagner`);
  } else parts.push(({ normal: "Parcours normal", short: "Parcours court", random: "Armes aléatoires", reverse: "Parcours inversé" } as const)[s.ladder as Exclude<LadderMode, "only">]);
  if (s.leaderHunt) parts.push("Chasse au leader");
  if (!only && s.killsPerWeapon !== DEFAULT_SETTINGS.killsPerWeapon) parts.push(s.killsPerWeapon > 1 ? `${s.killsPerWeapon} kills/arme` : "1 kill/arme");
  if (!only && s.knifeDemote) parts.push("Rétrogradation au couteau");
  if (s.timeLimitMin) parts.push(`${s.timeLimitMin} min`);
  if (s.maxHp !== DEFAULT_SETTINGS.maxHp) parts.push(`${s.maxHp} PV`);
  if (s.regen) parts.push("Régénération");
  if (s.instagib) parts.push("One-shot");
  if (s.headshotOnly) parts.push("Headshots uniquement");
  if (s.lowGravity) parts.push("Gravité lunaire");
  if (s.fast) parts.push("Vitesse x1.5");
  if (!s.compass) parts.push("Sans boussole");
  if (s.faaah) parts.push("Mode faaah");
  return parts.join(" · ");
}
