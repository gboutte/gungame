// Match modes: built-in presets + the player's own saved presets (browser), as a chip picker
// used in the lobby ("Créer une partie") and in the F2 menu.
import { DEFAULT_SETTINGS, settingsSummary, type GameSettings } from "../shared/settings";
import { loadPresets, savePreset, deletePreset } from "./history";
import { MAP_LIST, MAP_RANDOM, getMap } from "../shared/map";

export interface Preset { id: string; label: string; desc: string; settings: GameSettings }

export const PRESETS: Preset[] = [
  {
    id: "classic", label: "Classique", desc: "10 armes, 2 kills par arme, 150 PV, sans limite de temps.",
    settings: { ...DEFAULT_SETTINGS },
  },
  {
    id: "quick", label: "Rapide", desc: "Parcours de 5 armes, 5 minutes max, réapparition instantanée.",
    settings: { ...DEFAULT_SETTINGS, ladder: "short", timeLimitMin: 5, respawnSec: 0 },
  },
  {
    id: "random", label: "Aléatoire", desc: "10 armes dans un ordre tiré au hasard à chaque partie.",
    settings: { ...DEFAULT_SETTINGS, ladder: "random" },
  },
  {
    id: "reverse", label: "Inversé", desc: "On commence au Magnum et au sniper, on finit au pistolet.",
    settings: { ...DEFAULT_SETTINGS, ladder: "reverse" },
  },
  {
    id: "only", label: "Une seule arme", desc: "Tout le monde au fusil de précision, premier à 20 kills. Change l'arme dans les réglages.",
    settings: { ...DEFAULT_SETTINGS, ladder: "only", onlyWeapon: "sniper", killTarget: 20 },
  },
  {
    id: "hunt", label: "Chasse au leader", desc: "Le 1er est visible à travers les murs ; l'abattre fait avancer de 2 armes.",
    settings: { ...DEFAULT_SETTINGS, leaderHunt: true },
  },
  {
    id: "chaos", label: "Chaos", desc: "One-shot, gravité lunaire, vitesse x1.5, réapparition instantanée.",
    settings: { ...DEFAULT_SETTINGS, instagib: true, lowGravity: true, fast: true, respawnSec: 0, spawnProtectionSec: 1.5 },
  },
];

// the map, weather, time of day, player count and faaah are chosen apart from the mode; the "only weapon" fields count only in that mode
const norm = (s: GameSettings) => JSON.stringify({ ...s, maxPlayers: 0, faaah: false, map: "", weather: "", time: "", ...(s.ladder === "only" ? {} : { onlyWeapon: "", killTarget: 0 }) });
const same = (a: GameSettings, b: GameSettings) => norm(a) === norm(b);

function allPresets(): (Preset & { mine?: boolean })[] {
  return [
    ...PRESETS,
    ...loadPresets().map((p) => ({ id: "u:" + p.id, label: p.name, desc: settingsSummary(p.settings, undefined, false), settings: p.settings, mine: true })),
  ];
}

/** The "Aléatoire" map chip, after the real maps. */
const RANDOM_MAP = { id: MAP_RANDOM, name: "Aléatoire", desc: "Une carte différente à chaque partie, tirée au sort." };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * Chips for every preset (built-in, then the player's own with a delete cross), "Perso", and a
 * "save these settings" inline form. `get`/`set` read and write the settings form it drives.
 * `maps`: also a row of map chips, with "Aléatoire" (another map for each match).
 */
export function mountPresetPicker(root: HTMLElement, opts: {
  get: () => GameSettings;
  set: (s: GameSettings) => void;
  onCustom?: () => void;
  maps?: boolean;
}) {
  root.classList.add("preset-picker");
  const render = () => {
    const cur = opts.get();
    const map = cur.map === MAP_RANDOM ? RANDOM_MAP : getMap(cur.map);
    const maps = opts.maps
      ? `<div class="muted small" style="margin:0 0 4px">Carte</div><div class="chips maps" style="margin-bottom:6px">${[...MAP_LIST, RANDOM_MAP].map((m) =>
          `<button type="button" data-map="${esc(m.id)}" class="${m.id === map.id ? "on" : ""}" title="${esc(m.desc)}">${esc(m.name)}</button>`).join("")}</div>
        <p class="muted small pdesc" style="margin:0 0 12px">${esc(map.desc)}</p><div class="muted small" style="margin:0 0 4px">Règles</div>`
      : "";
    const list = allPresets();
    const match = list.find((p) => same(p.settings, cur));
    root.innerHTML = `${maps}<div class="chips">${list.map((p) => `<span class="chip-wrap${p.mine ? " mine" : ""}"><button type="button" data-p="${esc(p.id)}" class="${match?.id === p.id ? "on" : ""}" title="${esc(p.desc)}">${p.mine ? "★ " : ""}${esc(p.label)}</button>${
        p.mine ? `<button type="button" class="del" data-del="${esc(p.id)}" title="Supprimer ce préréglage" aria-label="Supprimer ${esc(p.label)}">×</button>` : ""}</span>`).join("")}<button type="button" data-p="custom" class="${match ? "" : "on"}">Perso</button>
      </div>
      <p class="muted small pdesc">${esc(match ? match.desc : "Réglages personnalisés : " + settingsSummary(cur, undefined, false))}</p>
      <form class="save-preset">
        <input maxlength="24" placeholder="Nom de mon préréglage" aria-label="Nom du préréglage" />
        <button type="submit" class="btn">★ Enregistrer</button>
      </form>`;
  };
  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const del = t.closest<HTMLElement>("[data-del]");
    if (del) { deletePreset(del.dataset.del!.slice(2)); render(); return; }
    const mb = t.closest<HTMLElement>("[data-map]");
    if (mb) { opts.set({ ...opts.get(), map: mb.dataset.map! }); render(); return; }
    const b = t.closest<HTMLElement>("[data-p]");
    if (!b) return;
    const p = allPresets().find((x) => x.id === b.dataset.p);
    if (p) { const cur = opts.get(); opts.set({ ...p.settings, maxPlayers: cur.maxPlayers, faaah: cur.faaah, map: cur.map, weather: cur.weather, time: cur.time }); if (p.id === "only") opts.onCustom?.(); } // keep player count, faaah, map, weather & time; "only": show the weapon choice
    else opts.onCustom?.();
    render();
  });
  root.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = root.querySelector<HTMLInputElement>(".save-preset input")!;
    const name = input.value.trim();
    if (!name) { input.focus(); return; }
    savePreset(name, opts.get());
    render();
  });
  render();
  return { refresh: render };
}
