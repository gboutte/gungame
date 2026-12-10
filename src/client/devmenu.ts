// F2 dev menu: testing options, only usable by the room owner (the server checks it too).
import type { Room } from "@colyseus/sdk";
import { WEAPONS } from "../shared/weapons";
import type { DevAction } from "../shared/protocol";
import type { GameSettings } from "../shared/settings";
import { renderSettingsForm, readSettingsForm } from "./settingsForm";

export interface DevView {
  closeSpawn: boolean; infiniteAmmo: boolean; fastRespawn: boolean;
  god: boolean; level: number; ladder: number[]; dummies: number; alive: boolean; settings: GameSettings;
}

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
  private last = "";
  private lastSettings = "";

  constructor(private room: Room, private onClose: () => void) {
    this.el = document.createElement("div");
    this.el.id = "devmenu";
    this.el.className = "hidden";
    this.main = document.createElement("div");
    this.settingsBox = document.createElement("div");
    const head = document.createElement("header");
    head.className = "dm-head";
    head.innerHTML = `<div><h3>Menu du créateur</h3>
      <p class="sub">Réservé au créateur de la partie. Tout le monde est prévenu des changements.</p></div>
      <button class="btn" data-a="close">Fermer (F2)</button>`;
    const body = document.createElement("div");
    body.className = "dm-body";
    this.settingsBox.className = "dm-block dm-settings";
    this.main.className = "dm-block dm-dev";
    body.append(this.settingsBox, this.main);
    this.el.append(head, body);
    document.body.appendChild(this.el);
    this.el.addEventListener("click", (e) => this.onClick(e));
  }

  setOpen(open: boolean) {
    this.open = open;
    this.el.classList.toggle("hidden", !open);
    this.last = "";
    this.lastSettings = "";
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
    else this.send({ action: a as "addDummy" | "removeDummies" | "bringAll" | "respawnMe" | "restart" });
  }

  update(v: DevView) {
    if (!this.open) return;
    const sKey = JSON.stringify(v.settings);
    if (sKey !== this.lastSettings) {
      // only re-render the form when the applied settings change, so edits in progress are kept
      this.lastSettings = sKey;
      this.settingsBox.innerHTML = `<div class="dm-title"><h3>Paramètres de la partie</h3><small>Appliqués en relançant la partie</small></div>
        <div class="dm-scroll">${renderSettingsForm(v.settings)}</div>
        <button class="btn primary apply" data-a="applySettings">Appliquer et relancer la partie</button>`;
    }
    const key = JSON.stringify({ ...v, settings: undefined });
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

  dispose() {
    this.el.remove();
  }
}
