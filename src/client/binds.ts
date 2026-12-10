// Rebindable keys. Stored as KeyboardEvent.code (physical position), shown with the player's layout.

export type Action = "forward" | "back" | "left" | "right" | "jump" | "sprint" | "crouch" | "reload" | "melee" | "grenade" | "spectate";

export const ACTIONS: { id: Action; label: string; def: string }[] = [
  { id: "forward", label: "Avancer", def: "KeyW" },
  { id: "back", label: "Reculer", def: "KeyS" },
  { id: "left", label: "Gauche", def: "KeyA" },
  { id: "right", label: "Droite", def: "KeyD" },
  { id: "jump", label: "Sauter", def: "Space" },
  { id: "sprint", label: "Sprinter", def: "ShiftLeft" },
  { id: "crouch", label: "S'accroupir / glisser", def: "KeyC" },
  { id: "reload", label: "Recharger", def: "KeyR" },
  { id: "melee", label: "Coup de couteau", def: "KeyV" },
  { id: "grenade", label: "Grenade (maintenir)", def: "KeyG" },
  { id: "spectate", label: "Spectateur : revenir en jeu", def: "KeyF" },
];

export type Binds = Record<Action, string>;

export const DEFAULT_BINDS: Binds = Object.fromEntries(ACTIONS.map((a) => [a.id, a.def])) as Binds;

export function sanitizeBinds(raw: unknown): Binds {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out = { ...DEFAULT_BINDS };
  for (const a of ACTIONS) if (typeof r[a.id] === "string" && /^[A-Za-z0-9]{2,20}$/.test(r[a.id] as string)) out[a.id] = r[a.id] as string;
  return out;
}

// Real labels for the user's layout (AZERTY shows "Z" for KeyW) when the browser exposes it.
let layout: Map<string, string> | null = null;
const kb = (navigator as Navigator & { keyboard?: { getLayoutMap(): Promise<Map<string, string>> } }).keyboard;
kb?.getLayoutMap?.().then((m) => { layout = m; }).catch(() => {});

const NAMES: Record<string, string> = {
  Space: "Espace", ShiftLeft: "Maj", ShiftRight: "Maj D", ControlLeft: "Ctrl", ControlRight: "Ctrl D",
  AltLeft: "Alt", AltRight: "Alt Gr", Tab: "Tab", CapsLock: "Verr Maj", Enter: "Entrée", Backspace: "Retour",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
};

export function keyLabel(code: string): string {
  if (NAMES[code]) return NAMES[code];
  const l = layout?.get(code);
  if (l) return l.toUpperCase();
  if (code.startsWith("Key")) return code.slice(3);
  if (code.startsWith("Digit")) return code.slice(5);
  if (code.startsWith("Numpad")) return "Pavé " + code.slice(6);
  return code;
}

/** The two Shift (or Ctrl) keys act the same. */
export function sameKey(bound: string, code: string): boolean {
  if (bound === code) return true;
  const pair = (c: string) => c.replace(/(Left|Right)$/, "");
  return /^(Shift|Control|Alt)/.test(bound) && pair(bound) === pair(code);
}
