// Saved in each player's browser: their own match presets and their last 10 matches.
import { sanitizeSettings, type GameSettings } from "../shared/settings";

export interface SavedPreset { id: string; name: string; settings: GameSettings }
export interface HistoryEntry {
  at: number; // end of the match (ms)
  room: string;
  settings: GameSettings;
  winner: string;
  won: boolean;
  rank: number; // 1-based, among real players
  players: number;
  kills: number;
  deaths: number;
}

const PRESETS_KEY = "gungame.presets";
const HISTORY_KEY = "gungame.history";
const MAX_HISTORY = 10;
const MAX_PRESETS = 12;

function load<T>(key: string): T[] {
  try {
    const v = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

export function loadPresets(): SavedPreset[] {
  return load<SavedPreset>(PRESETS_KEY)
    .filter((p) => p && typeof p.name === "string")
    .map((p) => ({ id: String(p.id), name: p.name.slice(0, 24), settings: sanitizeSettings(p.settings) }));
}

export function savePreset(name: string, settings: GameSettings): SavedPreset {
  const list = loadPresets().filter((p) => p.name.toLowerCase() !== name.toLowerCase());
  const p = { id: Date.now().toString(36), name: name.slice(0, 24), settings };
  localStorage.setItem(PRESETS_KEY, JSON.stringify([p, ...list].slice(0, MAX_PRESETS)));
  return p;
}

export function deletePreset(id: string) {
  localStorage.setItem(PRESETS_KEY, JSON.stringify(loadPresets().filter((p) => p.id !== id)));
}

export function loadHistory(): HistoryEntry[] {
  return load<HistoryEntry>(HISTORY_KEY)
    .filter((h) => h && typeof h.at === "number")
    .map((h) => ({ ...h, settings: sanitizeSettings(h.settings) }));
}

export function addHistory(e: HistoryEntry) {
  localStorage.setItem(HISTORY_KEY, JSON.stringify([e, ...loadHistory()].slice(0, MAX_HISTORY)));
}

export function clearHistory() {
  localStorage.removeItem(HISTORY_KEY);
}
