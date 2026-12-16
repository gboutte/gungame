// Match settings form, used in the lobby ("Créer une partie") and in the F2 menu.
import { DEFAULT_SETTINGS, KILL_TARGETS, KILLS_PER_WEAPON_MAX, KILLS_PER_WEAPON_MIN, MAX_HP_OPTIONS, ONLY_RANDOM, sanitizeSettings, type GameSettings } from "../shared/settings";
import { WEAPONS } from "../shared/weapons";
import { MAX_PLAYERS } from "../shared/constants";
import { NO_FEATURES, type Features } from "../shared/features";
import { TIME_IDS, TIME_NAMES, TIME_RANDOM, WEATHER_IDS, WEATHER_NAMES, WEATHER_RANDOM } from "../shared/weather";

/** `when`: shown only in "Une seule arme" mode ("only") or only with a weapon ladder ("ladder"); see .settings-form in style.css. */
type Field = { key: keyof GameSettings; label: string; hint?: string; feature?: keyof Features; when?: "only" | "ladder" } & (
  | { kind: "select"; options: [string | number, string][] }
  | { kind: "bool" }
  | { kind: "number"; min: number; max: number });

/** Feature flags from the server: fields behind a disabled flag are not shown. */
let features: Features = NO_FEATURES;
export function setFeatures(f: Features) { features = f; }

const FIELDS: (Field | string)[] = [
  "Ambiance",
  { key: "weather", label: "Météo", hint: "Aléatoire : tirée à chaque partie selon la carte, temps clair une fois sur deux", kind: "select", options: [[WEATHER_RANDOM, "Aléatoire"], ...WEATHER_IDS.map((id) => [id, WEATHER_NAMES[id]] as [string, string])] },
  { key: "time", label: "Heure", hint: "Aléatoire : tirée pour la partie, puis à chaque changement de carte", kind: "select", options: [[TIME_RANDOM, "Aléatoire"], ...TIME_IDS.map((id) => [id, TIME_NAMES[id]] as [string, string])] },
  "Règles",
  { key: "ladder", label: "Parcours", kind: "select", options: [["normal", "Normal (10 armes)"], ["short", "Court (5 armes)"], ["random", "Aléatoire (10, ordre au hasard)"], ["reverse", "Inversé (du Magnum au pistolet)"], ["only", "Une seule arme (pas de parcours)"]] },
  { key: "onlyWeapon", label: "Arme", hint: "Tout le monde la garde toute la partie", kind: "select", when: "only", options: [...WEAPONS.map((w) => [w.id, w.name] as [string, string]), [ONLY_RANDOM, "Aléatoire (tirée au sort à chaque partie)"]] },
  { key: "killTarget", label: "Kills pour gagner", kind: "select", when: "only", options: KILL_TARGETS.map((n) => [n, String(n)] as [number, string]) },
  { key: "killsPerWeapon", label: "Kills par arme", hint: `De ${KILLS_PER_WEAPON_MIN} à ${KILLS_PER_WEAPON_MAX}`, when: "ladder", kind: "number", min: KILLS_PER_WEAPON_MIN, max: KILLS_PER_WEAPON_MAX },
  { key: "knifeDemote", label: "Rétrogradation au couteau", when: "ladder", hint: "Tué au couteau = une arme en moins (actif avec le couteau permanent, à venir)", kind: "bool" },
  { key: "timeLimitMin", label: "Limite de temps", hint: "Le plus avancé (ou celui qui a le plus de kills) gagne à la fin", kind: "select", options: [[0, "Aucune"], [5, "5 min"], [10, "10 min"], [15, "15 min"]] },
  "Joueurs",
  { key: "maxHp", label: "PV max", kind: "select", options: MAX_HP_OPTIONS.map((n) => [n, String(n)] as [number, string]) },
  { key: "regen", label: "Régénération", hint: "Après 4 s sans dégâts", kind: "bool" },
  { key: "respawnSec", label: "Réapparition", kind: "select", options: [[0, "Instantanée"], [3, "3 s"], [5, "5 s"]] },
  { key: "spawnProtectionSec", label: "Protection d'apparition", kind: "select", options: [[0, "Aucune"], [1.5, "1,5 s"], [3, "3 s"]] },
  { key: "maxPlayers", label: "Joueurs max", kind: "select", options: Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => [i + 2, String(i + 2)] as [number, string]) },
  { key: "compass", label: "Boussole", hint: "Montre d'où viennent les tirs, et vers où est l'ennemi le plus proche après 12 s sans combat", kind: "bool" },
  "Modificateurs",
  { key: "headshotOnly", label: "Headshots uniquement", kind: "bool" },
  { key: "instagib", label: "One-shot", hint: "Toute touche tue", kind: "bool" },
  { key: "lowGravity", label: "Gravité lunaire", kind: "bool" },
  { key: "fast", label: "Vitesse x1.5", kind: "bool" },
  { key: "leaderHunt", label: "Chasse au leader", hint: "Le 1er est visible à travers les murs ; le tuer fait avancer de 2 armes (ou compte 2 kills en mode une seule arme)", kind: "bool" },
  { key: "faaah", label: "Mode faaah", feature: "faaah", hint: "« Faaah » à chaque mort, chargeur vidé dans le vide, dernier de la partie…", kind: "bool" },
];

export function renderSettingsForm(values: GameSettings = DEFAULT_SETTINGS): string {
  // the map is picked with chips (presets.ts): carried as a hidden value
  const map = `<input type="hidden" data-k="map" value="${String(values.map ?? DEFAULT_SETTINGS.map).replace(/[^a-z0-9_-]/gi, "")}" />`;
  return `<div class="settings-form">${map}${FIELDS.map((f) => {
    if (typeof f === "string") return `<div class="grp">${f}</div>`;
    if (f.feature && !features[f.feature]) return "";
    const hint = f.hint ? `<small>${f.hint}</small>` : "";
    const v = values[f.key];
    const input = f.kind === "bool"
      ? `<input type="checkbox" data-k="${f.key}" ${v ? "checked" : ""} />`
      : f.kind === "number"
      ? `<input type="number" inputmode="numeric" data-k="${f.key}" min="${f.min}" max="${f.max}" step="1" value="${Number(v)}" />`
      : `<select data-k="${f.key}">${f.options.map(([ov, ol]) =>
          `<option value="${ov}" ${String(ov) === String(v) ? "selected" : ""}>${ol}</option>`).join("")}</select>`;
    return `<label class="row${f.when ? " when-" + f.when : ""}"><span>${f.label}${hint}</span>${input}</label>`;
  }).join("")}</div>`;
}

export function readSettingsForm(root: HTMLElement): GameSettings {
  const raw: Record<string, unknown> = {};
  root.querySelectorAll<HTMLInputElement | HTMLSelectElement>("[data-k]").forEach((el) => {
    const k = el.dataset.k!;
    if (el instanceof HTMLInputElement && el.type === "checkbox") raw[k] = el.checked;
    else raw[k] = k === "ladder" || k === "map" || k === "onlyWeapon" || k === "weather" || k === "time" ? el.value : Number(el.value);
  });
  return sanitizeSettings(raw);
}
