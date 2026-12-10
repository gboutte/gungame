// Ready-made match modes shown as chips in the lobby. "Perso" = whatever the full form says.
import { DEFAULT_SETTINGS, type GameSettings } from "../shared/settings";

export interface Preset { id: string; label: string; desc: string; settings: GameSettings }

export const PRESETS: Preset[] = [
  {
    id: "classic", label: "Classique", desc: "10 armes, 1 kill par arme, sans limite de temps.",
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
    id: "chaos", label: "Chaos", desc: "One-shot, gravité lunaire, vitesse x1.5, réapparition instantanée.",
    settings: { ...DEFAULT_SETTINGS, instagib: true, lowGravity: true, fast: true, respawnSec: 0, spawnProtectionSec: 1.5 },
  },
];

export function matchPreset(s: GameSettings): Preset | null {
  const key = JSON.stringify(s);
  return PRESETS.find((p) => JSON.stringify({ ...p.settings, maxPlayers: s.maxPlayers, faaah: s.faaah }) === key) ?? null;
}
