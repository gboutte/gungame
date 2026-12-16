import { Client, type Room } from "@colyseus/sdk";
import { ROOM_NAME, VISIT_ROOM, PLAYER_COLORS, OUTFIT_COUNT, RECONNECT_GRACE_S } from "../shared/constants";
import { weaponAssetsReady } from "./models";
import type { JoinOptions, LookMsg } from "../shared/protocol";
import { Game, QUALITIES, type Settings } from "./game";
import { ACTIONS, DEFAULT_BINDS, sanitizeBinds, keyLabel, type Action } from "./binds";
import { Sfx } from "./audio";
import { renderSettingsForm, readSettingsForm, setFeatures } from "./settingsForm";
import { NO_FEATURES, type Features } from "../shared/features";
import { sanitizeSettings, type GameSettings } from "../shared/settings";
import { PRESETS, mountPresetPicker } from "./presets";
import { loadHistory, clearHistory } from "./history";
import { settingsSummary } from "../shared/settings";
import { WEAPONS } from "../shared/weapons";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const devPort = import.meta.env.VITE_SERVER_PORT ?? "2567";
const endpoint = import.meta.env.DEV ? `${location.protocol}//${location.hostname}:${devPort}` : location.origin;
const client = new Client(endpoint);
const sfx = new Sfx();

const canvas = $<HTMLCanvasElement>("game");
const lobby = $("lobby");
const pause = $("pause");
const connecting = $("connecting");
const nameInput = $<HTMLInputElement>("nameInput");
const roomNameInput = $<HTMLInputElement>("roomNameInput");
const roomList = $("roomList");
const lobbyError = $("lobbyError");
const inviteBox = $("inviteBox");

// ------------------------------------------------------------------ settings

const SETTINGS_KEY = "gungame.settings";
const DEFAULT_PREFS: Settings = {
  sens: 1, volume: 0.6, music: 0.3, fov: 95, aimSens: 1,
  crosshair: "auto", crosshairColor: "#ffffff", crosshairSize: 1, killcam: true, postfx: true, quality: "auto", binds: { ...DEFAULT_BINDS },
};
const settings: Settings = (() => {
  let raw: Record<string, unknown> = {};
  try { raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}"); } catch { /* reset */ }
  const s = { ...DEFAULT_PREFS, ...raw } as Settings;
  s.binds = sanitizeBinds(raw.binds);
  if (!["auto", "cross", "crossdot", "dot", "circle"].includes(s.crosshair)) s.crosshair = "auto";
  if (!/^#[0-9a-f]{6}$/i.test(s.crosshairColor)) s.crosshairColor = "#ffffff";
  if (!(s.music >= 0 && s.music <= 1)) s.music = DEFAULT_PREFS.music;
  if (!QUALITIES.includes(s.quality)) s.quality = DEFAULT_PREFS.quality;
  return s;
})();
sfx.volume = settings.volume;

// Background music: its code and files are a separate chunk, fetched after the first click or key press
// (browsers refuse sound before that anyway), so it costs nothing at page load.
let music: import("./music").Music | null = null;
let musicAsked = false;
function startMusic() {
  sfx.unlock();
  const ctx = sfx.context;
  if (musicAsked || !ctx) return;
  musicAsked = true;
  import("./music").then((m) => {
    music = new m.Music(ctx, settings.music);
    sfx.onLoud = () => music!.duck();
    if (import.meta.env.DEV) (window as any).__music = music;
  }).catch(() => { musicAsked = false; });
}
addEventListener("pointerdown", startMusic, { once: true });
addEventListener("keydown", startMusic, { once: true });

function saveSettings() {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  game?.applySettings(settings);
  music?.setVolume(settings.music);
}

type NumKey = "sens" | "volume" | "music" | "fov" | "aimSens" | "crosshairSize";
function bindSlider(id: string, valId: string, key: NumKey, fmt: (v: number) => string) {
  const s = $<HTMLInputElement>(id);
  const v = $(valId);
  s.value = String(settings[key]);
  v.textContent = fmt(settings[key]);
  s.addEventListener("input", () => {
    settings[key] = Number(s.value);
    v.textContent = fmt(settings[key]);
    saveSettings();
    if (key === "crosshairSize") drawCrossPreview();
  });
}
bindSlider("sensSlider", "sensVal", "sens", (v) => v.toFixed(2));
bindSlider("aimSensSlider", "aimSensVal", "aimSens", (v) => `x${v.toFixed(2)}`);
bindSlider("volSlider", "volVal", "volume", (v) => `${Math.round(v * 100)}%`);
bindSlider("musicSlider", "musicVal", "music", (v) => (v > 0 ? `${Math.round(v * 100)}%` : "coupée"));
// Big music on/off buttons (lobby top right, pause menu): off remembers the level to come back to
const MUSIC_LAST_KEY = "gungame.musicLast";
const NOTE_SVG = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M9 18.5a3 3 0 1 1-2-2.83V5l12-2.5v12a3 3 0 1 1-2-2.83V6.9L9 8.6z"/></svg>';
const MUTE_SLASH = '<svg class="slash" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path stroke="currentColor" stroke-width="2.4" stroke-linecap="round" d="M3 3l18 18"/></svg>';
function refreshMusicButtons() {
  const on = settings.music > 0;
  document.querySelectorAll<HTMLButtonElement>("[data-music-toggle]").forEach((b) => {
    b.setAttribute("aria-pressed", String(on));
    b.classList.toggle("off", !on);
    b.innerHTML = `<span class="ico">${NOTE_SVG}${on ? "" : MUTE_SLASH}</span>${on ? "Musique" : "Musique coupée"}`;
    b.title = on ? "Couper la musique" : "Remettre la musique";
  });
}
document.querySelectorAll<HTMLButtonElement>("[data-music-toggle]").forEach((b) => b.addEventListener("click", (e) => {
  e.stopPropagation(); // the pause backdrop resumes on click
  if (settings.music > 0) { localStorage.setItem(MUSIC_LAST_KEY, String(settings.music)); settings.music = 0; }
  else { const last = Number(localStorage.getItem(MUSIC_LAST_KEY)); settings.music = last > 0 && last <= 1 ? last : DEFAULT_PREFS.music; }
  const slider = $<HTMLInputElement>("musicSlider");
  slider.value = String(settings.music);
  slider.dispatchEvent(new Event("input")); // label, save and live volume, as if the slider moved
}));
$("musicSlider").addEventListener("input", refreshMusicButtons);
refreshMusicButtons();
bindSlider("fovSlider", "fovVal", "fov", (v) => `${v}°`);
bindSlider("chSizeSlider", "chSizeVal", "crosshairSize", (v) => `x${v.toFixed(1)}`);

// graphics quality
const drawQuality = () => document.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => b.classList.toggle("on", b.dataset.q === settings.quality));
document.querySelectorAll<HTMLButtonElement>("[data-q]").forEach((b) => b.addEventListener("click", () => {
  settings.quality = b.dataset.q as Settings["quality"];
  saveSettings(); drawQuality();
}));
drawQuality();

// crosshair style & colour
const CH_COLORS = ["#ffffff", "#52ff7a", "#ffe14d", "#ff4fd8", "#4fe3ff", "#ff5a5f"];
const PREVIEW_STYLE: Record<string, string> = { auto: "rifle", cross: "rifle", crossdot: "pistol", dot: "dot", circle: "shotgun" };
function drawCrossPreview() {
  document.querySelectorAll<HTMLButtonElement>("[data-ch]").forEach((b) => b.classList.toggle("on", b.dataset.ch === settings.crosshair));
  document.querySelectorAll<HTMLButtonElement>("[data-chc]").forEach((b) => b.classList.toggle("on", b.dataset.chc === settings.crosshairColor));
  const p = $("chPreview");
  p.dataset.style = PREVIEW_STYLE[settings.crosshair] ?? "rifle";
  p.style.setProperty("--c", settings.crosshairColor);
  p.style.scale = String(1.6 * settings.crosshairSize);
}
$("chColors").innerHTML = CH_COLORS.map((c) => `<button type="button" data-chc="${c}" style="--c:${c}" aria-label="Couleur ${c}"></button>`).join("");
document.querySelectorAll<HTMLButtonElement>("[data-ch]").forEach((b) => b.addEventListener("click", () => {
  settings.crosshair = b.dataset.ch as Settings["crosshair"];
  saveSettings(); drawCrossPreview();
}));
$("chColors").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-chc]");
  if (!b) return;
  settings.crosshairColor = b.dataset.chc!;
  saveSettings(); drawCrossPreview();
});
drawCrossPreview();

const killcamToggle = $<HTMLInputElement>("killcamToggle");
killcamToggle.checked = settings.killcam;
killcamToggle.addEventListener("change", () => { settings.killcam = killcamToggle.checked; saveSettings(); });

// key bindings
let rebinding: Action | null = null;
function renderBinds() {
  $("bindList").innerHTML = ACTIONS.map((a) => {
    const dup = ACTIONS.some((o) => o.id !== a.id && o.id !== "spectate" && a.id !== "spectate" && settings.binds[o.id] === settings.binds[a.id]);
    return `<div class="bind-row"><span>${a.label}</span><button type="button" class="btn key${rebinding === a.id ? " wait" : ""}${dup ? " dup" : ""}" data-bind="${a.id}">${rebinding === a.id ? "Appuie sur une touche…" : `<kbd>${keyLabel(settings.binds[a.id])}</kbd>`}</button></div>`;
  }).join("");
}
$("bindList").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-bind]");
  if (!b) return;
  rebinding = b.dataset.bind as Action;
  renderBinds();
});
document.addEventListener("keydown", (e) => {
  if (!rebinding) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  if (e.code !== "Escape" && !/^F\d+$/.test(e.code) && e.code !== "Tab") settings.binds[rebinding] = e.code;
  rebinding = null;
  saveSettings();
  renderBinds();
}, true);
$("resetBinds").addEventListener("click", () => { settings.binds = { ...DEFAULT_BINDS }; rebinding = null; saveSettings(); renderBinds(); });
renderBinds();
setTimeout(renderBinds, 500); // the keyboard layout map arrives asynchronously

const postfxToggle = $<HTMLInputElement>("postfxToggle");
postfxToggle.checked = settings.postfx;
postfxToggle.addEventListener("change", () => { settings.postfx = postfxToggle.checked; saveSettings(); });

// --------------------------------------------------------------------- lobby

const createSettings = $("createSettings");
const MATCH_KEY = "gungame.match";
const FAAAH_DEFAULT_KEY = "gungame.faaahDefault"; // set once faaah has been turned on by default

function setMatchSettings(v: GameSettings) {
  createSettings.innerHTML = renderSettingsForm(v);
  localStorage.setItem(MATCH_KEY, JSON.stringify(v));
}
setMatchSettings(sanitizeSettings(JSON.parse(localStorage.getItem(MATCH_KEY) || "{}")));
const picker = mountPresetPicker($("presets"), {
  get: () => readSettingsForm(createSettings),
  set: setMatchSettings,
  onCustom: () => { ($("settingsDetails") as HTMLDetailsElement).open = true; },
  maps: true,
});
createSettings.addEventListener("change", () => {
  localStorage.setItem(MATCH_KEY, JSON.stringify(readSettingsForm(createSettings)));
  picker.refresh();
});

// ------------------------------------------------------------ match history

function renderHistory() {
  const list = loadHistory();
  $("historyCard").classList.toggle("hidden", !list.length);
  const fmt = new Intl.DateTimeFormat("fr-FR", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  $("historyList").replaceChildren(...list.map((h, i) => {
    const li = document.createElement("li");
    const res = document.createElement("span");
    res.className = "hres" + (h.won ? " won" : "");
    res.textContent = h.won ? "🏆" : `${h.rank}e`;
    res.title = h.won ? "Victoire" : `${h.rank}e sur ${h.players}`;
    const info = document.createElement("span");
    info.className = "rinfo";
    const t = document.createElement("span");
    t.className = "rname";
    t.textContent = h.room;
    const sub = document.createElement("span");
    sub.className = "rsum";
    sub.textContent = `${fmt.format(h.at)} · ${h.kills} kills / ${h.deaths} morts · ${h.won ? "victoire" : "gagnant : " + h.winner} · ${settingsSummary(h.settings)}`;
    sub.title = sub.textContent;
    info.append(t, sub);
    const btn = document.createElement("button");
    btn.className = "btn";
    btn.textContent = "Reprendre ces règles";
    btn.dataset.h = String(i);
    li.append(res, info, btn);
    return li;
  }));
}
$("historyList").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-h]");
  if (!b) return;
  const h = loadHistory()[Number(b.dataset.h)];
  if (!h) return;
  setMatchSettings(h.settings);
  picker.refresh();
  $("createCard").scrollIntoView({ behavior: "smooth", block: "center" });
  $("createCard").classList.remove("pulse");
  void $("createCard").offsetWidth;
  $("createCard").classList.add("pulse");
});
$("clearHistory").addEventListener("click", () => { clearHistory(); renderHistory(); });
// Feature flags: re-render once known, to show the options they unlock.
fetch("/api/features")
  .then((r) => r.json())
  .then((f: Partial<Features>) => {
    const next = { ...NO_FEATURES, ...f };
    setFeatures(next);
    if (Object.values(next).some(Boolean)) {
      const saved = sanitizeSettings(JSON.parse(localStorage.getItem(MATCH_KEY) || "{}"));
      // faaah is on by default where the flag is: turned on once per browser, then the player's choice is kept
      if (next.faaah && !localStorage.getItem(FAAAH_DEFAULT_KEY)) { saved.faaah = true; localStorage.setItem(FAAAH_DEFAULT_KEY, "1"); }
      setMatchSettings(saved);
      picker.refresh();
    }
  })
  .catch(() => { /* no flags */ });

let isPublic = localStorage.getItem("gungame.public") !== "0";
const visButtons = document.querySelectorAll<HTMLButtonElement>("[data-vis]");
function syncVis() {
  visButtons.forEach((b) => {
    const on = (b.dataset.vis === "public") === isPublic;
    b.classList.toggle("on", on);
    b.setAttribute("aria-checked", String(on));
  });
}
visButtons.forEach((b) => b.addEventListener("click", () => {
  isPublic = b.dataset.vis === "public";
  localStorage.setItem("gungame.public", isPublic ? "1" : "0");
  syncVis();
}));
syncVis();

nameInput.value = localStorage.getItem("gungame.name") || "";
nameInput.addEventListener("input", () => localStorage.setItem("gungame.name", nameInput.value.trim()));

// ------------------------------------------------------- look (outfit + colour)
// Kept in localStorage like the pseudo and sent when joining. The server gives the colour if no other
// player of the room wears it (else the first free one); the saved choice stays the player's preference.

const LOOK_KEY = "gungame.look";
const OUTFIT_NAMES = ["Soldat", "Mercenaire", "Hazmat", "Bastien", "Théophile"]; // order of KINDS in avatar.ts
const COLOR_NAMES = ["rouge", "bleu", "jaune", "vert", "violet", "orange", "turquoise", "rose"]; // order of PLAYER_COLORS
const validIdx = (v: unknown, n: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n;
const look: { outfit: number; color: number } = (() => {
  let raw: { outfit?: unknown; color?: unknown } = {};
  try { raw = JSON.parse(localStorage.getItem(LOOK_KEY) || "{}") ?? {}; } catch { /* reset */ }
  // nothing saved yet (first visit, or data from before this choice existed): drawn once, then kept
  const l = {
    outfit: validIdx(raw.outfit, OUTFIT_COUNT) ? raw.outfit : Math.floor(Math.random() * OUTFIT_COUNT),
    color: validIdx(raw.color, PLAYER_COLORS.length) ? raw.color : Math.floor(Math.random() * PLAYER_COLORS.length),
  };
  if (l.outfit !== raw.outfit || l.color !== raw.color) try { localStorage.setItem(LOOK_KEY, JSON.stringify(l)); } catch { /* storage blocked */ }
  return l;
})();

/** Outfit chips and colour swatches. `taken`: colours worn by other players (in a room), not selectable. */
function renderLook(el: HTMLElement, sel: { outfit: number; color: number }, taken?: ReadonlySet<number>) {
  const key = `${sel.outfit}|${sel.color}|${taken ? [...taken].join() : ""}`;
  if (el.dataset.key === key) return;
  el.dataset.key = key;
  el.innerHTML = `<div><span class="lbl">Tenue</span><div class="chips" role="radiogroup" aria-label="Tenue">${OUTFIT_NAMES.map((n, i) =>
    `<button type="button" role="radio" aria-checked="${i === sel.outfit}" data-outfit="${i}"${i === sel.outfit ? ' class="on"' : ""}>${n}</button>`).join("")}</div></div>
    <div><span class="lbl">Couleur</span><div class="swatches" role="radiogroup" aria-label="Couleur">${PLAYER_COLORS.map((c, i) => {
    const off = !!taken?.has(i) && i !== sel.color;
    return `<button type="button" role="radio" aria-checked="${i === sel.color}" data-color="${i}" style="--c:${c}" class="${i === sel.color ? "on" : ""}${off ? " taken" : ""}"${off ? " disabled" : ""} title="${COLOR_NAMES[i]}${off ? " (déjà pris)" : ""}" aria-label="${COLOR_NAMES[i]}"></button>`;
  }).join("")}</div></div>`;
}

// Lobby preview: its own small 3D view, in a separate chunk, alive only while the lobby is shown.
let preview: import("./lookPreview").LookPreview | null = null;
let previewWanted = false;
function mountPreview() {
  previewWanted = true;
  if (preview) return;
  import("./lookPreview").then(({ LookPreview }) => {
    if (!previewWanted || preview) return;
    const c = document.createElement("canvas");
    $("lookPreview").replaceChildren(c);
    preview = new LookPreview(c);
    preview.set(look.outfit, PLAYER_COLORS[look.color]);
  }).catch(() => { /* no WebGL to spare: the pickers are enough */ });
}
function unmountPreview() {
  previewWanted = false;
  preview?.dispose();
  preview = null;
  $("lookPreview").replaceChildren();
}

function syncLook() {
  renderLook($("lobbyLook"), look);
  preview?.set(look.outfit, PLAYER_COLORS[look.color]);
}
syncLook();

// In a room: only what was clicked is sent (the server limits the rate, so the last choice goes out a bit later
// if needed), and the pause menu shows the click at once, then what the server decided. Alive, the server keeps
// the change for the next spawn: the click stays shown, with a note, until that life ends.
const LOOK_SEND_MS = 450;
let lookOut: LookMsg = {};
let lookShown: LookMsg = {};
let lookShownUntil = 0;
let lookLife = -1;
let lookSentAt = 0;
let lookTimer = 0;
function sendLook() {
  clearTimeout(lookTimer);
  const wait = lookSentAt + LOOK_SEND_MS - performance.now();
  if (wait > 0) { lookTimer = window.setTimeout(sendLook, wait); return; }
  if (!room) { lookOut = {}; return; }
  lookSentAt = performance.now();
  room.send("look", lookOut);
  lookOut = {};
}
function onLookClick(e: Event) {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-outfit],[data-color]");
  if (!b || b.disabled) return;
  const change: LookMsg = b.dataset.outfit !== undefined ? { outfit: Number(b.dataset.outfit) } : { color: Number(b.dataset.color) };
  Object.assign(look, change);
  try { localStorage.setItem(LOOK_KEY, JSON.stringify(look)); } catch { /* storage blocked */ }
  syncLook();
  if (!room) return;
  Object.assign(lookOut, change);
  Object.assign(lookShown, change);
  lookShownUntil = performance.now() + 1500;
  lookLife = game?.pausePlayers().find((p) => p.me)?.life ?? -1;
  sendLook();
  renderPause();
  window.setTimeout(renderPause, 750); // by then the server has applied it, or is holding it
}
$("lobbyLook").addEventListener("click", onLookClick);
$("pauseLook").addEventListener("click", onLookClick);

/** `/?visite` opens the visit of the map (the shared VISIT_ROOM). */
const VISIT_PARAM = "visite";
let inviteId = new URLSearchParams(location.search).get("r");

async function showInvite(refresh = false) {
  if (!inviteId) { inviteBox.classList.add("hidden"); return; }
  inviteBox.classList.remove("hidden");
  if (!refresh) {
    $("inviteName").textContent = "Partie privée";
    $("inviteMeta").textContent = "Chargement…";
  }
  const res = await fetch(`/api/rooms/${encodeURIComponent(inviteId)}`).catch(() => null);
  if (!res || (res.status !== 404 && !res.ok)) { $("inviteMeta").textContent = "Serveur injoignable…"; return; } // retried by the lobby timer
  try {
    if (!res.ok) throw new Error();
    const r: { name: string; clients: number; maxClients: number; summary: string } = await res.json();
    $("inviteName").textContent = r.name;
    $("inviteMeta").textContent = `${r.clients}/${r.maxClients} joueur${r.clients > 1 ? "s" : ""}${r.summary ? " · " + r.summary : ""}`;
    $<HTMLButtonElement>("joinInviteBtn").disabled = r.clients >= r.maxClients && !seatFor(inviteId); // our held seat counts in `clients`
  } catch {
    $("inviteMeta").textContent = "Cette partie n'existe plus.";
    $<HTMLButtonElement>("joinInviteBtn").disabled = true;
  }
}

function playerName(): string | null {
  const n = nameInput.value.trim();
  if (!n) {
    lobbyError.textContent = "Choisis un pseudo d'abord.";
    nameInput.focus();
    return null;
  }
  return n;
}

type RoomInfo = { roomId: string; clients: number; maxClients: number; name: string; summary?: string };
let roomsTimer = 0;
let publicRooms: RoomInfo[] = [];

function syncQuick() {
  const open = publicRooms.filter((r) => r.clients < r.maxClients);
  const best = open.sort((a, b) => b.clients - a.clients)[0];
  $("quickHint").textContent = best ? `Rejoint « ${best.name} » (${best.clients}/${best.maxClients})` : "Crée une partie publique";
}

async function refreshRooms() {
  try {
    const res = await fetch("/api/rooms");
    const rooms: RoomInfo[] = await res.json();
    publicRooms = rooms;
    syncQuick();
    $("roomsCount").textContent = rooms.length ? (() => { const n = rooms.reduce((a, r) => a + r.clients, 0); return `${n} joueur${n > 1 ? "s" : ""} en ligne`; })() : "";
    if (!rooms.length) {
      roomList.innerHTML = `<li class="empty">Aucune partie publique pour l'instant.<br>Crée la tienne ou clique sur « Jouer maintenant ».</li>`;
      return;
    }
    roomList.replaceChildren(...rooms.map((r) => {
      const li = document.createElement("li");
      const info = document.createElement("span");
      info.className = "rinfo";
      const name = document.createElement("span");
      name.className = "rname";
      name.textContent = r.name;
      const sum = document.createElement("span");
      sum.className = "rsum";
      sum.textContent = r.summary ?? "";
      info.append(name, sum);
      const count = document.createElement("span");
      count.className = "rcount";
      count.innerHTML = `${r.clients}/${r.maxClients}<span class="bar"><i style="width:${(r.clients / r.maxClients) * 100}%"></i></span>`;
      li.classList.toggle("full", r.clients >= r.maxClients);
      const btn = document.createElement("button");
      btn.className = "btn";
      btn.textContent = r.clients >= r.maxClients ? "Pleine" : "Rejoindre";
      btn.disabled = r.clients >= r.maxClients;
      btn.onclick = () => join(enter(r.roomId, { name: playerName()!, ...look }), btn);
      const watch = document.createElement("button");
      watch.className = "btn ghost";
      watch.textContent = "Regarder";
      watch.title = "Rejoindre en spectateur (caméra libre)";
      watch.onclick = () => join(() => client.joinById(r.roomId, { name: playerName()!, spectator: true, ...look } satisfies JoinOptions), watch);
      li.append(info, count, watch, btn);
      return li;
    }));
  } catch {
    roomList.innerHTML = `<li class="empty">Serveur injoignable…</li>`;
  }
}

function showLobby(error = "") {
  lobby.classList.remove("hidden");
  pause.classList.add("hidden");
  connecting.classList.add("hidden");
  lobbyError.textContent = error;
  mountPreview();
  renderHistory();
  picker.refresh();
  showInvite();
  refreshRooms();
  clearInterval(roomsTimer);
  roomsTimer = window.setInterval(() => { refreshRooms(); if (inviteId) showInvite(true); }, 3000);
}

function createRoom(btn: HTMLElement, opts: { isPublic: boolean; settings: GameSettings; roomName?: string }) {
  const name = playerName();
  if (!name) return;
  join(() => client.create(ROOM_NAME, {
    name,
    ...look,
    roomName: opts.roomName || `La partie de ${name}`,
    isPublic: opts.isPublic,
    settings: opts.settings,
  } satisfies JoinOptions), btn);
}

/** The creation form's settings. Before /api/features has answered, the faaah box is not in the form yet:
 *  the player's saved choice is sent if there is one, otherwise nothing (the server applies its default). */
function formSettings(): GameSettings {
  const s = readSettingsForm(createSettings);
  if (createSettings.querySelector("[data-k=faaah]")) return s;
  const { faaah: _, ...rest } = s;
  const saved = localStorage.getItem(FAAAH_DEFAULT_KEY) ? (JSON.parse(localStorage.getItem(MATCH_KEY) || "{}") as Partial<GameSettings>).faaah : undefined;
  return (saved === undefined ? rest : { ...rest, faaah: saved }) as GameSettings;
}

$("createBtn").addEventListener("click", (e) => createRoom(e.currentTarget as HTMLElement, {
  isPublic, settings: formSettings(), roomName: roomNameInput.value.trim(),
}));

// Quick play: the fullest public room with a free slot, otherwise a new public room with the default rules.
$("quickBtn").addEventListener("click", async (e) => {
  const btn = e.currentTarget as HTMLElement;
  if (!playerName()) return;
  await refreshRooms();
  const best = publicRooms.filter((r) => r.clients < r.maxClients).sort((a, b) => b.clients - a.clients)[0];
  if (best) join(enter(best.roomId, { name: playerName()!, ...look }), btn);
  else { const { faaah: _, ...rules } = PRESETS[0].settings; createRoom(btn, { isPublic: true, settings: rules as GameSettings }); } // no faaah choice: the server's default (on where the flag is)
});

$("watchInviteBtn").addEventListener("click", (e) => {
  const name = playerName();
  if (!name || !inviteId) return;
  const id = inviteId;
  join(() => client.joinById(id, { name, spectator: true, ...look } satisfies JoinOptions), e.currentTarget as HTMLElement);
});

$("joinInviteBtn").addEventListener("click", (e) => {
  const name = playerName();
  if (!name || !inviteId) return;
  join(enter(inviteId, { name, ...look }), e.currentTarget as HTMLElement);
});

// Paste a link (…/?r=ID) or a bare room id.
$("codeForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const raw = $<HTMLInputElement>("codeInput").value.trim();
  if (!raw) return;
  let id = raw;
  try { id = new URL(raw).searchParams.get("r") ?? raw; } catch { /* not a URL */ }
  id = id.replace(/[^A-Za-z0-9_-]/g, "");
  if (!id || !playerName()) return;
  join(enter(id, { name: playerName()!, ...look }), (e.target as HTMLFormElement).querySelector("button")!);
});

nameInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") (inviteId ? $("joinInviteBtn") : $("quickBtn")).click();
});

// ---------------------------------------------------------------------- game

let game: Game | null = null;
let room: Room | null = null;

// ------------------------------------------------------------ reconnection
// The server holds a dropped player's seat for RECONNECT_GRACE_S (GunGameRoom.onDrop). Taking it back needs
// the room's reconnection token. It lives in sessionStorage for this tab (page reload) and in localStorage, so
// the same browser can take the seat back from another tab, through the room list or an invite link.
// A token in use by a live tab is never tried (seatInUse): the server would close that tab's connection.

interface Seat { roomId: string; token: string; t: number; visit?: boolean }
const SEAT_KEY = "gungame.seat"; // sessionStorage: this tab's seat
const SEATS_KEY = "gungame.seats"; // localStorage: seats of all tabs, `t` = last time the tab was seen in the room
const SEAT_GONE = "seat-gone";
const seatChannel = "BroadcastChannel" in window ? new BroadcastChannel("gungame.seat") : null;

function readStore<T>(store: () => Storage, key: string): T | null {
  try { return JSON.parse(store().getItem(key) || "null"); } catch { return null; }
}
function writeStore(store: () => Storage, key: string, value: unknown) {
  try { if (value == null) store().removeItem(key); else store().setItem(key, JSON.stringify(value)); } catch { /* storage blocked: no resume */ }
}
const tabSeat = () => readStore<Seat>(() => sessionStorage, SEAT_KEY);
const storedSeats = () => (readStore<Seat[]>(() => localStorage, SEATS_KEY) ?? [])
  .filter((s) => s && typeof s.token === "string" && Date.now() - s.t < RECONNECT_GRACE_S * 1000);
const storeSeats = (seats: Seat[]) => writeStore(() => localStorage, SEATS_KEY, seats.slice(0, 8));
function seatFor(roomId: string | null): Seat | null {
  const mine = tabSeat();
  if (mine && mine.roomId === roomId) return mine;
  return storedSeats().find((s) => s.roomId === roomId) ?? null;
}
function saveSeat(r: Room) {
  const old = tabSeat()?.token;
  const seat: Seat = { roomId: r.roomId, token: r.reconnectionToken, t: Date.now(), ...(r.name === VISIT_ROOM ? { visit: true } : {}) };
  writeStore(() => sessionStorage, SEAT_KEY, seat);
  storeSeats([seat, ...storedSeats().filter((s) => s.token !== old && s.token !== seat.token)]);
}
/** Still in the room: keeps the stored seat from looking expired. A closed tab cannot be relied on to say goodbye. */
function touchSeat() {
  const mine = tabSeat();
  if (room && mine) storeSeats([{ ...mine, t: Date.now() }, ...storedSeats().filter((s) => s.token !== mine.token)]);
}
function forgetSeat(token = tabSeat()?.token) {
  if (!token) return;
  if (tabSeat()?.token === token) writeStore(() => sessionStorage, SEAT_KEY, null);
  storeSeats(storedSeats().filter((s) => s.token !== token));
}
window.addEventListener("pagehide", touchSeat);
seatChannel?.addEventListener("message", (e) => {
  const ask = (e.data as { ask?: string } | null)?.ask;
  if (ask && room && tabSeat()?.token === ask) seatChannel.postMessage({ used: ask });
});
/** Is another tab of this browser connected with this token (duplicated tab)? */
function seatInUse(token: string): Promise<boolean> {
  if (!seatChannel) return Promise.resolve(false);
  return new Promise((resolve) => {
    const done = (used: boolean) => { seatChannel.removeEventListener("message", on); clearTimeout(timer); resolve(used); };
    const on = (e: MessageEvent) => { if ((e.data as { used?: string } | null)?.used === token) done(true); };
    const timer = window.setTimeout(() => done(false), 500); // a busy or background tab answers late
    seatChannel.addEventListener("message", on);
    seatChannel.postMessage({ ask: token });
  });
}
/** Our held seat in this room, if there is one and the server still accepts it. */
async function takeSeat(roomId: string): Promise<Room | null> {
  const seat = seatFor(roomId);
  if (!seat) return null;
  if (await seatInUse(seat.token)) {
    if (tabSeat()?.token === seat.token) writeStore(() => sessionStorage, SEAT_KEY, null); // duplicated tab: not ours
    return null;
  }
  try {
    const r = await client.reconnect(seat.token);
    storeSeats(storedSeats().filter((s) => s.token !== seat.token)); // used up: join() stores the new token
    return r;
  } catch (e) {
    if (typeof (e as { code?: unknown }).code !== "number") throw e; // server unreachable: the seat may still be there
    forgetSeat(seat.token); // refused: expired, or the room is gone
    return null;
  }
}
/** Join a room by id: back on our held seat if we have one, as a new player otherwise. */
const enter = (roomId: string, opts: JoinOptions) => async () => (await takeSeat(roomId)) ?? client.joinById(roomId, opts);

// A chunk loaded on demand (decor, character loader, shaders, post-process) is gone from the server after a
// deploy: this tab runs the previous version. Nothing can be fetched any more, so offer to reload, once.
let staleShown = false;
window.addEventListener("vite:preloadError", (e) => {
  e.preventDefault(); // otherwise the import error is thrown again as an unhandled rejection
  if (staleShown) return;
  staleShown = true;
  const bar = document.createElement("div");
  bar.className = "stale-version";
  bar.textContent = "Une nouvelle version du jeu est en ligne. ";
  const btn = document.createElement("button");
  btn.textContent = "Recharger";
  btn.addEventListener("click", () => location.reload());
  bar.append(btn);
  document.body.append(bar);
});

/** "Reconnexion…" over the game while the connection is down (reuses the "Connexion…" screen). */
function showReconnecting(on: boolean) {
  connecting.classList.toggle("hidden", !on);
  $("connectingText").textContent = on ? "Connexion perdue. Reconnexion…" : "Connexion…";
  $("reconnectQuit").classList.toggle("hidden", !on);
}
const STALE_MS = 6000; // no news from the server for this long: the link is dead even if the socket has not noticed
// SDK retries: 0.2, 0.4, 0.8, 1.6, 3.2 s then every 5 s. Keep trying for as long as the server holds the seat.
const RECONNECT_RETRIES = 5 + Math.ceil((RECONNECT_GRACE_S - 6) / 5);

let joining = false;
async function join(fn: () => Promise<Room>, btn?: HTMLElement, resume = false) {
  if ((!resume && !playerName()) || joining) return;
  joining = true;
  sfx.unlock();
  lobbyError.textContent = "";
  btn?.classList.add("loading");
  connecting.classList.remove("hidden");
  try {
    [room] = await Promise.all([fn(), weaponAssetsReady]); // weapon models: separate chunk, fetched at startup
  } catch (e) {
    joining = false;
    btn?.classList.remove("loading");
    connecting.classList.add("hidden");
    const msg = e instanceof Error ? e.message : String(e);
    lobbyError.textContent = msg === SEAT_GONE
      ? "Ta place dans cette partie n'est plus gardée. Tu peux la rejoindre à nouveau."
      : /not found|introuvable|locked|full/i.test(msg)
      ? "Cette partie n'existe plus ou est pleine."
      : `Impossible de rejoindre : ${msg}`;
    return;
  }
  joining = false;
  btn?.classList.remove("loading");
  clearInterval(roomsTimer);
  connecting.classList.add("hidden");
  lobby.classList.add("hidden");
  unmountPreview(); // its WebGL context is given back before the game takes one
  const keep = new URLSearchParams(location.search);
  // testing: `?amb=` and `?weather=` force the time of day and the weather on this client (game.ts `syncSky`)
  const forced = ["amb", "weather"].map((k) => (keep.get(k) ? `&${k}=${encodeURIComponent(keep.get(k)!)}` : "")).join("");
  // the visit is one room for everybody: its address is `/?visite`, whatever the room id
  const here = room.name === VISIT_ROOM ? VISIT_PARAM : `r=${room.roomId}`;
  history.replaceState(null, "", `/?${here}${keep.has("debug") ? "&debug" : ""}${forced}`);
  $<HTMLInputElement>("inviteLink").value = `${location.origin}/?${here}`;

  $("pauseRoom").textContent = "";
  game = new Game(canvas, room, settings, sfx, (paused) => setPaused(paused));
  startMusic(); // joined by pressing Enter after a reload: the listeners above may not have run yet
  if (new URLSearchParams(location.search).has("debug") || import.meta.env.DEV) (window as any).__game = game;
  // the world is built over the next frames: say so until it is there
  setPaused(true, "Chargement de la carte…");
  const g = game;
  g.whenWorldReady(() => { if (game === g && $("pauseTitle").textContent === "Chargement de la carte…") $("pauseTitle").textContent = "Prêt ?"; });

  const r = room;
  saveSeat(r);
  // The colour asked for is worn by someone else in this room: say which one we got instead.
  $("lookNotice").classList.add("hidden");
  lookOut = {}; lookShown = {}; lookShownUntil = 0; lookLife = -1;
  const wanted = look.color;
  const checkColor = () => {
    if (room !== r || resume) return;
    const mine = game?.pausePlayers().find((p) => p.me);
    if (!mine) { r.onStateChange.once(checkColor); return; }
    if (mine.color === wanted) return;
    $("lookNotice").textContent = `Le ${COLOR_NAMES[wanted]} est déjà pris dans cette partie : tu joues en ${COLOR_NAMES[mine.color % COLOR_NAMES.length]}. Tu peux changer dans l'onglet « Apparence ».`;
    $("lookNotice").classList.remove("hidden");
  };
  checkColor();
  r.reconnection.maxRetries = RECONNECT_RETRIES;
  let lastRx = performance.now();
  const heard = () => { lastRx = performance.now(); };
  r.onStateChange(heard);
  r.onMessage("pong", heard);
  document.addEventListener("visibilitychange", heard); // timers are throttled in a hidden tab: no false alarm when it comes back
  let beat = 0;
  const watch = window.setInterval(() => {
    if (room !== r) { clearInterval(watch); document.removeEventListener("visibilitychange", heard); return; }
    if (++beat % 10 === 0) touchSeat();
    if (document.visibilityState !== "visible") return;
    // own ping: the game's stops with the render loop (window covered, tab in the background)
    if (beat % 2 === 0 && !r.reconnection.isReconnecting) r.send("ping", Date.now());
    showReconnecting(r.reconnection.isReconnecting || performance.now() - lastRx > STALE_MS);
  }, 1000);
  r.onDrop(() => { if (room === r) showReconnecting(true); });
  r.onReconnect(() => {
    if (room !== r) return;
    saveSeat(r); // the token changes at each connection
    heard();
    showReconnecting(false);
  });

  r.onLeave((code) => {
    if (room !== r) return;
    room = null;
    game?.dispose();
    game = null;
    showReconnecting(false);
    if (code === 1000 || code === 4000) {
      forgetSeat();
      history.replaceState(null, "", "/");
      inviteId = null;
      showLobby();
      return;
    }
    // Connection lost for good on this page. The room stays in the lobby's invite card: "Rejoindre" takes the
    // held seat back if the server still has it, and joins as a new player otherwise.
    if (r.name === VISIT_ROOM) { inviteId = null; showLobby("Connexion au serveur perdue. Recharge la page pour reprendre la visite."); return; }
    inviteId = r.roomId;
    showLobby(`Connexion au serveur perdue. Ta place est gardée ${Math.round(RECONNECT_GRACE_S / 60)} minutes : clique sur « Rejoindre » pour reprendre.`);
  });
}

function quitRoom() {
  const r = room;
  room = null;
  game?.dispose();
  game = null;
  showReconnecting(false);
  forgetSeat();
  history.replaceState(null, "", "/");
  inviteId = null;
  showLobby();
  return r?.leave(true);
}
$("reconnectQuit").addEventListener("click", quitRoom);

// ---------------------------------------------------------------------- pause

let pauseTimer = 0;
let quitArmed = 0;

function setPaused(paused: boolean, title = "En pause") {
  pause.classList.toggle("hidden", !paused);
  clearInterval(pauseTimer);
  disarmQuit();
  if (!paused) { $("lookNotice").classList.add("hidden"); return; }
  $("pauseTitle").textContent = title;
  $("pauseHint").classList.remove("flash");
  $("pauseHint").innerHTML = "Clique n'importe où ou appuie sur <kbd>Entrée</kbd> pour reprendre";
  renderPause();
  pauseTimer = window.setInterval(renderPause, 1000);
}

function renderPause() {
  if (!game || !room) return;
  const players = game.pausePlayers();
  const killTarget = game.killTarget; // "Une seule arme" mode: no ladder position to show
  const st = room.state as { name?: string };
  $("pauseRoom").textContent = `${st.name || "Partie"} · ${players.filter((p) => !p.dummy).length} joueur${players.filter((p) => !p.dummy).length > 1 ? "s" : ""}`;
  $("ownerBtn").classList.toggle("hidden", !game.isOwner);
  $("specBtn").textContent = game.isSpectator ? "Revenir en jeu" : "Passer spectateur";
  const mine = players.find((p) => p.me);
  if (mine) {
    const taken = new Set(players.filter((p) => !p.me && !p.dummy).map((p) => p.color));
    if (lookShown.outfit === mine.outfit) delete lookShown.outfit;
    if (lookShown.color === mine.color || taken.has(lookShown.color!)) delete lookShown.color;
    const waiting = mine.alive && mine.life === lookLife; // same life as the click: the server is holding it
    if (!waiting && performance.now() >= lookShownUntil) lookShown = {};
    renderLook($("pauseLook"), { outfit: lookShown.outfit ?? mine.outfit, color: lookShown.color ?? mine.color }, taken);
    const settled = performance.now() >= lookShownUntil - 800; // not before the server had time to apply it
    $("lookPending").classList.toggle("hidden", !waiting || !settled || !Object.keys(lookShown).length);
  }
  const list = $("pausePlayers");
  list.replaceChildren(...players.map((p) => {
    const li = document.createElement("li");
    li.classList.toggle("me", p.me);
    const dot = document.createElement("span");
    dot.className = "dot";
    dot.style.background = PLAYER_COLORS[p.color % PLAYER_COLORS.length];
    const n = document.createElement("span");
    n.className = "pn";
    n.textContent = p.name + (p.me ? " (toi)" : "");
    const w = document.createElement("span");
    w.className = "pw";
    if (room?.name === VISIT_ROOM) w.textContent = p.away ? "déconnecté" : ""; // a walk: no weapon, no score
    else w.textContent = `${p.away ? "déconnecté · " : ""}${killTarget ? `${Math.min(p.kills, killTarget)}/${killTarget} kills` : `${p.level + 1}. ${WEAPONS[p.weapon]?.name ?? "?"} · ${p.kills} kills`}`;
    li.append(dot, n);
    if (p.owner) { const c = document.createElement("span"); c.className = "crown"; c.title = "Créateur"; c.textContent = "👑"; li.append(c); }
    li.append(w);
    return li;
  }));
}

async function resume() {
  if (!game) return;
  const ok = await game.lock();
  if (!ok) flashHint("Le navigateur bloque la souris une seconde après Échap : reclique dans un instant.");
}

function flashHint(html: string) {
  const h = $("pauseHint");
  h.innerHTML = html;
  h.classList.remove("flash");
  void h.offsetWidth;
  h.classList.add("flash");
}

$("resumeBtn").addEventListener("click", resume);
// click on the dimmed backdrop (outside the card) resumes too
pause.addEventListener("click", (e) => { if (e.target === pause) resume(); });

document.addEventListener("keydown", (e) => {
  if (pause.classList.contains("hidden") || !game) return;
  const t = e.target as HTMLElement;
  const typing = t instanceof HTMLInputElement && t.type !== "range";
  if ((e.key === "Enter" || (e.code === "Space" && !typing)) && !(t instanceof HTMLButtonElement)) {
    e.preventDefault();
    resume();
  } else if (e.key === "Escape") {
    // Browsers don't let Échap re-capture the mouse (it is reserved to *release* it).
    flashHint("Échap ne peut pas reprendre la souris : clique ou appuie sur <kbd>Entrée</kbd>");
  }
});

document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((b) => b.addEventListener("click", () => {
  document.querySelectorAll<HTMLButtonElement>(".tabs button").forEach((x) => x.classList.toggle("on", x === b));
  document.querySelectorAll<HTMLElement>(".tab-panel").forEach((p) => p.classList.toggle("hidden", p.dataset.panel !== b.dataset.tab));
}));

$("ownerBtn").addEventListener("click", () => game?.openOwnerMenu());
$("specBtn").addEventListener("click", async () => {
  if (!game) return;
  if (game.isSpectator) game.leaveSpectator();
  else game.enterSpectator();
  await resume();
});

function disarmQuit() {
  clearTimeout(quitArmed);
  quitArmed = 0;
  $("quitBtn").classList.remove("confirm");
  $("quitBtn").textContent = room?.name === VISIT_ROOM ? "Quitter la visite" : "Quitter la partie";
}

$("copyBtn").addEventListener("click", async () => {
  const input = $<HTMLInputElement>("inviteLink");
  try {
    await navigator.clipboard.writeText(input.value);
  } catch {
    input.select();
    document.execCommand("copy");
  }
  $("copyBtn").textContent = "Copié ✓";
  setTimeout(() => ($("copyBtn").textContent = "Copier le lien"), 1500);
});

$("quitBtn").addEventListener("click", async () => {
  if (!quitArmed) {
    $("quitBtn").classList.add("confirm");
    $("quitBtn").textContent = "Confirmer : quitter ?";
    quitArmed = window.setTimeout(disarmQuit, 3000);
    return;
  }
  disarmQuit();
  await quitRoom();
});

showLobby();
// Page reloaded while in a room: straight back on the same seat.
const reloaded = tabSeat();
if (new URLSearchParams(location.search).has(VISIT_PARAM)) {
  // `/?visite`: straight into the shared visit, on our seat if the page was reloaded, without going through the lobby
  if (!nameInput.value.trim()) nameInput.value = "Visiteur";
  const opts = { name: nameInput.value.trim(), ...look } satisfies JoinOptions;
  void join(async () => (reloaded?.visit ? await takeSeat(reloaded.roomId) : null) ?? client.joinOrCreate(VISIT_ROOM, opts));
} else if (reloaded) {
  inviteId ??= reloaded.roomId;
  void join(async () => {
    const r = await takeSeat(reloaded.roomId);
    if (!r) throw new Error(SEAT_GONE);
    return r;
  }, undefined, true).then(() => { if (!room) showInvite(); });
}
