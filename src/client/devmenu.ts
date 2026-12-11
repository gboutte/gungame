// F2 dev menu: testing options, only usable by the room owner (the server checks it too).
import type { Room } from "@colyseus/sdk";
import { WEAPONS } from "../shared/weapons";
import type { DevAction } from "../shared/protocol";
import type { GameSettings } from "../shared/settings";
import { renderSettingsForm, readSettingsForm } from "./settingsForm";
import { mountPresetPicker } from "./presets";
import { DEFAULT_MOVE, MOVE_GROUPS, MOVE_KEYS, MOVE_LIMITS, type MoveParams } from "../shared/movement";

export interface DevView {
  closeSpawn: boolean; infiniteAmmo: boolean; fastRespawn: boolean;
  god: boolean; level: number; ladder: number[]; dummies: number; alive: boolean; settings: GameSettings;
  move: MoveParams;
}

const fmt = (v: number) => String(+v.toFixed(2)).replace(".", ",");

type Toggle = "closeSpawn" | "infiniteAmmo" | "fastRespawn" | "god";

const TOGGLES: { key: Toggle; label: string; hint: string }[] = [
  { key: "closeSpawn", label: "Spawn proche", hint: "Tout le monde réapparaît autour du centre" },
  { key: "infiniteAmmo", label: "Munitions infinies", hint: "Pour tout le monde" },
  { key: "fastRespawn", label: "Réapparition rapide", hint: "0,8 s au lieu de 3 s" },
  { key: "god", label: "Invincible (moi)", hint: "Tu ne prends plus de dégâts" },
];

export class DevMenu {
  open = false;
  private el: HTMLDivElement;
  private main: HTMLDivElement;
  private settingsBox: HTMLDivElement;
  private physicsBox: HTMLDivElement;
  private last = "";
  private lastSettings = "";
  private lastPhysics = "";

  constructor(private room: Room, private onClose: () => void) {
    this.el = document.createElement("div");
    this.el.id = "devmenu";
    this.el.className = "hidden";
    this.main = document.createElement("div");
    this.settingsBox = document.createElement("div");
    this.physicsBox = document.createElement("div");
    const head = document.createElement("header");
    head.className = "dm-head";
    head.innerHTML = `<div><h3>Menu du créateur</h3>
      <p class="sub">Réservé au créateur de la partie. Tout le monde est prévenu des changements.</p></div>
      <button class="btn" data-a="close">Fermer (F2)</button>`;
    const body = document.createElement("div");
    body.className = "dm-body";
    this.settingsBox.className = "dm-block dm-settings";
    this.main.className = "dm-block dm-dev";
    this.physicsBox.className = "dm-block dm-physics";
    body.append(this.settingsBox, this.physicsBox, this.main);
    this.el.append(head, body);
    document.body.appendChild(this.el);
    this.el.addEventListener("click", (e) => this.onClick(e));
    // physics: the slider updates the number while dragging; either one sends on release / Enter / blur
    this.el.addEventListener("input", (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset.move && i.type === "range") (i.closest(".slider")!.querySelector("input[type=number]") as HTMLInputElement).value = i.value;
    });
    this.el.addEventListener("change", (e) => {
      const i = e.target as HTMLInputElement;
      const key = i.dataset.move as keyof MoveParams | undefined;
      if (!key) return;
      const l = MOVE_LIMITS[key];
      const raw = Number(i.value.replace(",", "."));
      if (i.value.trim() === "" || !Number.isFinite(raw)) { this.lastPhysics = ""; return; } // re-render restores the value
      const value = Math.max(l.min, Math.min(l.max, raw));
      for (const f of i.closest(".slider")!.querySelectorAll("input")) f.value = String(value); // shows the clamped value
      this.send({ action: "move", key, value });
    });
    this.el.addEventListener("keydown", (e) => {
      const i = e.target as HTMLInputElement;
      if (i.dataset?.move && i.type === "number" && e.key === "Enter") i.blur();
    });
  }

  setOpen(open: boolean) {
    this.open = open;
    this.el.classList.toggle("hidden", !open);
    this.last = "";
    this.lastSettings = "";
    this.lastPhysics = "";
  }

  private send(m: DevAction) {
    this.room.send("dev", m);
  }

  private onClick(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
    if (!b) return;
    const a = b.dataset.a!;
    if (a === "close") { this.onClose(); return; }
    if (a === "applySettings") {
      this.send({ action: "settings", value: readSettingsForm(this.settingsBox) });
      this.lastSettings = "";
      return;
    }
    if (a === "toggle") this.send({ action: b.dataset.k as Toggle, value: b.dataset.on !== "1" });
    else if (a === "level") this.send({ action: "setLevel", value: Number(b.dataset.v) });
    else if (a === "moveReset") this.send({ action: "moveReset" });
    else this.send({ action: a as "addDummy" | "removeDummies" | "bringAll" | "respawnMe" | "restart" });
  }

  update(v: DevView) {
    if (!this.open) return;
    const sKey = JSON.stringify(v.settings);
    if (sKey !== this.lastSettings) {
      // only re-render the form when the applied settings change, so edits in progress are kept
      this.lastSettings = sKey;
      this.settingsBox.innerHTML = `<div class="dm-title"><h3>Paramètres de la partie</h3><small>Appliqués en relançant la partie (météo et heure : sans relancer)</small></div>
        <div class="dm-scroll"><div class="dm-presets"></div><div class="dm-form">${renderSettingsForm(v.settings)}</div></div>
        <button class="btn primary apply" data-a="applySettings">Appliquer et relancer la partie</button>`;
      const form = this.settingsBox.querySelector<HTMLElement>(".dm-form")!;
      const picker = mountPresetPicker(this.settingsBox.querySelector<HTMLElement>(".dm-presets")!, {
        get: () => readSettingsForm(form),
        set: (s) => { form.innerHTML = renderSettingsForm(s); label(); },
        maps: true,
      });
      // the server applies a change of weather / time of day alone without restarting the match: say so
      const rules = (s: GameSettings) => JSON.stringify({ ...s, weather: "", time: "" });
      const apply = this.settingsBox.querySelector<HTMLElement>(".apply")!;
      const label = () => {
        const s = readSettingsForm(form);
        const skyOnly = rules(s) === rules(v.settings) && (s.weather !== v.settings.weather || s.time !== v.settings.time);
        apply.textContent = skyOnly ? "Appliquer la météo et l'heure (sans relancer)" : "Appliquer et relancer la partie";
      };
      form.addEventListener("change", () => { picker.refresh(); label(); });
    }
    const pKey = JSON.stringify([v.move, v.settings.lowGravity, v.settings.fast]);
    if (pKey !== this.lastPhysics) {
      this.lastPhysics = pKey;
      this.physicsBox.innerHTML = this.renderPhysics(v);
    }
    const key = JSON.stringify({ ...v, settings: undefined, move: undefined });
    if (key === this.last) return;
    this.last = key;
    this.main.innerHTML = `
      <div class="dm-title"><h3>Outils de test</h3><small>Effet immédiat</small></div>
      <div class="dm-scroll">
      <h4>Options</h4>
      <div class="toggles">${TOGGLES.map((t) => `
        <button class="tog${v[t.key] ? " on" : ""}" data-a="toggle" data-k="${t.key}" data-on="${v[t.key] ? 1 : 0}">
          <i></i><span><b>${t.label}</b><small>${t.hint}</small></span>
        </button>`).join("")}
      </div>
      <h4>Mon arme</h4>
      <div class="levels">${v.ladder.map((wi, i) => `
        <button class="btn${i === v.level ? " primary" : ""}" data-a="level" data-v="${i}">${i + 1}. ${WEAPONS[wi]?.name ?? "?"}</button>`).join("")}
      </div>
      <h4>Actions</h4>
      <div class="actions">
        <button class="btn" data-a="addDummy" ${v.dummies >= 6 ? "disabled" : ""}>Ajouter un mannequin <small>(devant moi, ${v.dummies}/6)</small></button>
        <button class="btn" data-a="removeDummies" ${v.dummies ? "" : "disabled"}>Retirer les mannequins</button>
        <button class="btn" data-a="bringAll" ${v.alive ? "" : "disabled"}>Téléporter tout le monde vers moi</button>
        <button class="btn" data-a="respawnMe">Réapparaître</button>
        <button class="btn danger" data-a="restart">Relancer la partie</button>
      </div>
      </div>`;
  }

  private renderPhysics(v: DevView) {
    const mods = [v.settings.lowGravity && "gravité lunaire (×0,4, sauts plus hauts)", v.settings.fast && "vitesse ×1,5"].filter(Boolean);
    const slider = (k: keyof MoveParams) => {
      const l = MOVE_LIMITS[k];
      const changed = Math.abs(v.move[k] - DEFAULT_MOVE[k]) > 1e-4;
      return `<label class="slider${changed ? " changed" : ""}" title="Défaut : ${fmt(DEFAULT_MOVE[k])}">
        <span>${l.label}</span>
        <input type="range" data-move="${k}" min="${l.min}" max="${l.max}" step="${l.step}" value="${v.move[k]}">
        <input type="number" data-move="${k}" min="${l.min}" max="${l.max}" step="any" value="${+v.move[k].toFixed(3)}" title="Entre ${fmt(l.min)} et ${fmt(l.max)}">
      </label>`;
    };
    return `<div class="dm-title"><h3>Physique</h3><small>Effet immédiat, pour tous</small></div>
      <div class="dm-scroll">
      ${mods.length ? `<p class="mods">Modificateurs de la partie appliqués en plus : ${mods.join(", ")}.</p>` : ""}
      ${MOVE_GROUPS.map((g) => `<h4>${g.label}</h4>
        <div class="sliders">${MOVE_KEYS.filter((k) => MOVE_LIMITS[k].group === g.id).map(slider).join("")}</div>`).join("")}
      </div>
      <button class="btn apply" data-a="moveReset">Remettre la physique par défaut</button>`;
  }

  dispose() {
    this.el.remove();
  }
}
