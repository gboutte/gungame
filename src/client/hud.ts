// DOM HUD. Writes only when values change, to keep layout work out of the frame loop.
import { GRENADE_WEAPON } from "../shared/grenade";
import { WEAPONS } from "../shared/weapons";
import type { EndStat } from "../shared/protocol";
import { PLAYER_COLORS } from "../shared/constants";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

/** Crosshair style per weapon (see #crosshair[data-style] in style.css). */
const CROSSHAIR: Record<string, string> = {
  pistol: "pistol", revolver: "pistol", deagle: "pistol", smg: "rifle", ar: "rifle",
  burst: "burst", lmg: "lmg", shotgun: "shotgun", sniper: "sniper", knife: "knife",
};

export interface ScoreRow { id: string; name: string; color: number; outfit: number; level: number; weapon: number; kills: number; deaths: number; alive: boolean; away?: boolean }

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

const KILL_HISTORY = 10;

export class Hud {
  private el = {
    hud: $("hud"), crosshair: $("crosshair"), hitmarker: $("hitmarker"), scope: $("scope"),
    vignette: $("vignette"), dmgDir: $("dmgDir"), killfeed: $("killfeed"), toast: $("toast"),
    ladder: $("ladder"), timer: $("timer"), hpFill: $("hpFill"), hpText: $("hpText"), weaponName: $("weaponName"),
    ammoText: $("ammoText"), nadeText: $("nadeText"), protected: $("protected"), deathScreen: $("deathScreen"),
    deathBy: $("deathBy"), respawnIn: $("respawnIn"), scoreboard: $("scoreboard"), sbBody: $("sbBody"),
    endScreen: $("endScreen"), winnerName: $("winnerName"), podium: $("podium"), restartIn: $("restartIn"),
    faaah: $("faaah"), cookGauge: $("cookGauge"), sprintFx: $("sprintFx"), spawnFx: $("spawnFx"), lvlFx: $("lvlFx"),
    sbFeed: $("sbFeed"), sbFeedList: $("sbFeedList"),
  };
  /** Kill feed history for the scoreboard (Tab), most recent first. */
  private kills: { html: string; me: boolean; at: number }[] = [];
  private last: Record<string, unknown> = {};
  private hitTimer = 0;
  private toastTimer = 0;
  private vignette = 0;
  private sprintK = 0;
  // damage direction arcs: a fixed pool of 4, the oldest is reused
  private arcs: HTMLElement[] = [];
  private arcNext = 0;

  constructor() {
    for (let i = 0; i < 4; i++) {
      const a = document.createElement("div");
      a.className = "arc";
      this.el.dmgDir.appendChild(a);
      this.arcs.push(a);
    }
  }

  /** Restarts a CSS animation class (event-time only, never in the frame loop). */
  private replay(el: HTMLElement, cls: string) {
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }

  /**
   * Sprint screen effect (speed lines at the edges + slight darkening). `on` = really sprinting
   * (not aiming); fades in and out. Returns the smoothed strength (0..1) for the camera sway.
   */
  sprint(dt: number, on: boolean): number {
    this.sprintK += ((on ? 1 : 0) - this.sprintK) * Math.min(1, dt * (on ? 5 : 9));
    if (!on && this.sprintK < 0.02) this.sprintK = 0;
    const v = Math.round(this.sprintK * 20) / 20;
    if (this.changed("sprint", v)) {
      this.el.sprintFx.style.opacity = String(v);
      this.el.sprintFx.classList.toggle("on", v > 0);
    }
    return this.sprintK;
  }

  /** Local player (re)spawned: brief cool glow from the screen edges. */
  spawnIn() { this.replay(this.el.spawnFx, "show"); }

  /**
   * Local player reached the next weapon: ring + flash from the centre, the toast pops with the
   * weapon badge, the weapon name punches. `final` (last weapon) is stronger and red-gold.
   */
  levelUp(title: string, sub: string, level: number, final: boolean, melee: boolean) {
    const badge = melee ? "🔪" : final ? "★" : String(level + 1);
    const t = this.el.toast;
    t.innerHTML = `<span class="lvl-badge">${esc(badge)}</span>${esc(title)}` + (sub ? `<small>${esc(sub)}</small>` : "");
    t.classList.add("show");
    t.classList.toggle("final", final);
    this.replay(t, "lvl");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => t.classList.remove("show", "lvl", "final"), final ? 2600 : 2000);
    this.el.lvlFx.classList.toggle("final", final);
    this.replay(this.el.lvlFx, "show");
    this.replay(this.el.weaponName, "punch");
  }


  private changed(key: string, v: unknown): boolean {
    if (this.last[key] === v) return false;
    this.last[key] = v;
    return true;
  }

  show(v: boolean) { this.el.hud.classList.toggle("hidden", !v); }
  /** Visit room: no weapon, so no crosshair, ladder, health nor ammo. */
  setVisit(v: boolean) { if (this.changed("visit", v)) this.el.hud.classList.toggle("visit", v); }

  setHp(hp: number, maxHp: number) {
    if (!this.changed("hp", `${hp}/${maxHp}`)) return;
    const pct = Math.max(0, Math.min(100, (hp / maxHp) * 100));
    this.el.hpText.textContent = String(hp);
    this.el.hpFill.style.width = pct + "%";
    this.el.hpFill.style.background = pct > 60 ? "var(--ok)" : pct > 30 ? "var(--accent)" : "var(--accent2)";
  }

  /** Weapon ladder at the top of the screen + current weapon name. */
  setLadder(ladder: number[], level: number, progress: number, killsPerWeapon: number) {
    const key = `${ladder.join(",")}|${level}|${progress}|${killsPerWeapon}`;
    if (!this.changed("ladder", key)) return;
    const last = ladder.length - 1;
    const w = WEAPONS[ladder[level]];
    if (!w) return;
    const prog = killsPerWeapon > 1 && level < last ? ` (${progress}/${killsPerWeapon})` : "";
    this.el.weaponName.textContent = `${w.name} · ${level + 1}/${ladder.length}${prog}`;
    const auto = CROSSHAIR[w.id] ?? "rifle";
    this.el.crosshair.dataset.style = auto === "knife" || !this.forcedCrosshair ? auto : this.forcedCrosshair;
    this.el.ladder.innerHTML = ladder.map((wi, i) => {
      const name = WEAPONS[wi]?.name ?? "?";
      const icon = WEAPONS[wi]?.melee ? "🔪" : String(i + 1);
      const cls = `step${i === last ? " last" : ""}${i < level ? " done" : ""}${i === level ? " cur" : ""}`;
      const label = i === level ? `${icon === "🔪" ? "🔪" : i + 1 + "."} ${name}${prog}` : icon;
      return `<div class="${cls}" title="${esc(name)}">${esc(label)}</div>`;
    }).join("");
  }

  /**
   * "Une seule arme" mode: no ladder, the top bar shows the weapon and the kills toward the target
   * (and who is ahead, when it is someone else).
   */
  setOnlyWeapon(weapon: number, kills: number, target: number, leadName: string, leadKills: number) {
    const key = `only|${weapon}|${kills}|${target}|${leadName}|${leadKills}`;
    if (!this.changed("ladder", key)) return;
    const w = WEAPONS[weapon];
    if (!w) return;
    const score = `${Math.min(kills, target)}/${target} kills`;
    this.el.weaponName.textContent = `${w.name} · ${score}`;
    const auto = CROSSHAIR[w.id] ?? "rifle";
    this.el.crosshair.dataset.style = auto === "knife" || !this.forcedCrosshair ? auto : this.forcedCrosshair;
    const lead = leadName && leadKills > kills ? `<div class="step last lead" title="En tête">${esc(`1er : ${leadName} · ${Math.min(leadKills, target)}`)}</div>` : "";
    this.el.ladder.innerHTML = `<div class="step cur" title="${esc(w.name)}">${esc(`${w.melee ? "🔪 " : ""}${w.name} · ${score}`)}</div>${lead}`;
  }

  /** Remaining time (ms), or -1 when there is no time limit. */
  setTimer(ms: number) {
    const txt = ms < 0 ? "" : `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, "0")}`;
    if (!this.changed("timer", txt)) return;
    this.el.timer.textContent = txt;
    this.el.timer.classList.toggle("hidden", !txt);
    this.el.timer.classList.toggle("low", ms >= 0 && ms < 30000);
  }

  setAmmo(ammo: number, mag: number, reloading: boolean) {
    const key = `${ammo}/${mag}/${reloading}`;
    if (!this.changed("ammo", key)) return;
    this.el.ammoText.textContent = mag === 0 ? "∞" : reloading ? "Rechargement…" : `${ammo} / ${mag}`;
    this.el.ammoText.classList.toggle("low", mag > 0 && !reloading && ammo <= Math.ceil(mag * 0.25));
  }

  private forcedCrosshair: string | null = null;

  /** Player's crosshair: "auto" keeps the per-weapon style, otherwise one style for every gun (the knife keeps its own). */
  setCrosshair(style: string, color: string, size: number) {
    const map: Record<string, string> = { cross: "rifle", crossdot: "pistol", dot: "dot", circle: "shotgun" };
    this.forcedCrosshair = map[style] ?? null;
    const c = this.el.crosshair;
    c.style.setProperty("--c", color);
    c.style.setProperty("--ch-scale", String(size));
    if (this.forcedCrosshair && c.dataset.style !== "knife") c.dataset.style = this.forcedCrosshair;
    this.last.ladder = undefined; // re-apply the weapon style
  }

  /** Spectator help bar (HTML), or null to hide it. */
  setSpectator(html: string | null) {
    if (!this.changed("spec", html)) return;
    $("specBar").innerHTML = html ?? "";
    $("specBar").classList.toggle("hidden", !html);
    this.el.hud.classList.toggle("spectating", !!html);
  }

  setKillcam(killer: string | null) {
    if (!this.changed("kc", killer)) return;
    $("killcam").classList.toggle("hidden", !killer);
    this.el.hud.classList.toggle("killcam", !!killer);
    if (killer) $("killcamName").textContent = killer;
  }

  /** secondsLeft = 0: grenade ready. */
  /** Seconds before the grenade is ready; negative = no grenade in this match (hidden). */
  setGrenade(secondsLeft: number) {
    if (!this.changed("nade", secondsLeft)) return;
    this.el.nadeText.classList.toggle("hidden", secondsLeft < 0);
    if (secondsLeft < 0) return;
    this.el.nadeText.textContent = secondsLeft <= 0 ? "Grenade prête (G)" : `Grenade : ${secondsLeft} s`;
    this.el.nadeText.classList.toggle("ready", secondsLeft <= 0);
  }

  /** Gauge under the crosshair while a grenade is pinned (fuse left / fuse), null hides it. */
  setCookGauge(left: number | null, fuse = 1) {
    const g = this.el.cookGauge;
    if (left === null) {
      if (this.changed("cookG", -1)) g.classList.add("hidden");
      return;
    }
    const k = Math.max(0, Math.min(1, left / fuse));
    const step = Math.round(k * 100); // write the DOM only on a 1 % change
    if (!this.changed("cookG", step)) return;
    g.classList.remove("hidden");
    g.style.setProperty("--k", String(step / 100));
    g.style.setProperty("--col", k > 0.5 ? "#7ddc6f" : k > 0.25 ? "#ffb347" : "#ff5a4e");
    g.classList.toggle("danger", left <= 1);
    const txt = (Math.ceil(left * 10) / 10).toFixed(1).replace(".", ",");
    if (this.changed("cookT", txt)) (g.lastElementChild as HTMLElement).textContent = txt;
  }

  /** Pinned grenade: fuse left, in seconds. */
  setGrenadeCook(left: number) {
    const tenths = Math.max(0, Math.ceil(left * 10));
    if (!this.changed("nade", `c${tenths}`)) return;
    this.el.nadeText.classList.remove("hidden");
    this.el.nadeText.textContent = `Dégoupillée ! ${(tenths / 10).toFixed(1).replace(".", ",")} s`;
    this.el.nadeText.classList.add("ready");
  }

  setSpread(px: number) {
    const v = Math.round(px);
    if (!this.changed("spread", v)) return;
    this.el.crosshair.style.setProperty("--gap", `${v}px`);
  }

  setAds(on: boolean) {
    if (this.changed("ads", on)) this.el.crosshair.classList.toggle("ads", on);
  }

  setScope(on: boolean) {
    if (!this.changed("scope", on)) return;
    this.el.scope.classList.toggle("hidden", !on);
    this.el.crosshair.style.visibility = on ? "hidden" : "";
  }

  setProtected(on: boolean) {
    if (this.changed("prot", on)) this.el.protected.classList.toggle("hidden", !on);
  }

  hitmarker(kill: boolean) {
    const h = this.el.hitmarker;
    h.classList.toggle("kill", kill);
    h.classList.add("show");
    clearTimeout(this.hitTimer);
    this.hitTimer = window.setTimeout(() => h.classList.remove("show"), kill ? 260 : 110);
  }

  /** We took `dmg` damage from the direction `angle` (radians, relative to where we look). */
  damage(angle: number, dmg = 25) {
    const k = Math.max(0.45, Math.min(1, dmg / 40));
    this.vignette = Math.max(this.vignette, 0.45 + 0.55 * k);
    const arc = this.arcs[this.arcNext];
    this.arcNext = (this.arcNext + 1) % this.arcs.length;
    arc.style.transform = `rotate(${angle}rad) scale(${0.85 + 0.3 * k})`;
    arc.style.setProperty("--k", String(k));
    this.replay(arc, "show");
  }

  tick(dt: number, hp: number) {
    const low = hp < 35;
    this.vignette = Math.max(low ? 0.3 : 0, this.vignette - dt * 2);
    const v = Math.round(this.vignette * 100) / 100;
    if (this.changed("vig", v)) this.el.vignette.style.opacity = String(v);
    if (this.changed("lowhp", low)) this.el.vignette.classList.toggle("low", low);
  }

  killfeed(killer: string, victim: string, weapon: number, head: boolean, involvesMe: boolean, suicide = false) {
    const row = document.createElement("div");
    row.className = "kf" + (involvesMe ? " me" : "");
    const html = suicide
      ? `<span class="w">[${esc(weapon === GRENADE_WEAPON ? "Grenade" : WEAPONS[weapon]?.name ?? "?")}]</span><span>${esc(victim)}</span><span class="hs">SUICIDE</span>`
      : `<span>${esc(killer)}</span><span class="w">[${esc(weapon === GRENADE_WEAPON ? "Grenade" : WEAPONS[weapon]?.name ?? "?")}]</span>${head ? '<span class="hs">TÊTE</span>' : ""}<span>${esc(victim)}</span>`;
    row.innerHTML = html;
    this.kills.unshift({ html, me: involvesMe, at: performance.now() });
    if (this.kills.length > KILL_HISTORY) this.kills.length = KILL_HISTORY;
    this.el.killfeed.prepend(row);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild?.remove();
    setTimeout(() => row.remove(), 6000);
  }

  setDevBadge(text: string) {
    if (!this.changed("dev", text)) return;
    let el = document.getElementById("devBadge");
    if (!el) {
      el = document.createElement("div");
      el.id = "devBadge";
      this.el.hud.appendChild(el);
    }
    el.textContent = text ? `DEV · ${text}` : "";
    el.classList.toggle("hidden", !text);
  }

  devlog(by: string, text: string) {
    const row = document.createElement("div");
    row.className = "kf dev";
    row.innerHTML = `<span class="w">[dev]</span><span>${esc(by)}</span><span class="w">${esc(text)}</span>`;
    this.el.killfeed.prepend(row);
    while (this.el.killfeed.children.length > 5) this.el.killfeed.lastChild?.remove();
    setTimeout(() => row.remove(), 5000);
  }

  toast(title: string, sub = "") {
    this.el.toast.innerHTML = esc(title) + (sub ? `<small>${esc(sub)}</small>` : "");
    this.el.toast.classList.remove("lvl", "final");
    this.el.toast.classList.add("show");
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.el.toast.classList.remove("show"), 2000);
  }

  /** Big animated "FAAAH" for the player it is about. */
  faaah(title: string, sub: string, strong: boolean) {
    const el = this.el.faaah;
    el.innerHTML = `<b>${esc(title)}</b>` + (sub ? `<small>${esc(sub)}</small>` : "");
    el.classList.remove("show");
    el.classList.toggle("strong", strong);
    void el.offsetWidth; // restart the animation
    el.classList.add("show");
  }

  death(show: boolean, by = "", respawnSec = 0) {
    this.el.deathScreen.classList.toggle("hidden", !show);
    if (!show) return;
    if (this.changed("deathBy", by)) this.el.deathBy.textContent = by;
    const txt = respawnSec > 0 ? `Réapparition dans ${respawnSec}…` : "Réapparition…";
    if (this.changed("respawn", txt)) this.el.respawnIn.textContent = txt;
  }

  /** `killTarget` > 0 ("Une seule arme" mode): the weapon column shows the kills toward the target. */
  scoreboard(show: boolean, rows: ScoreRow[], meId: string, summary = "", killTarget = 0) {
    this.el.scoreboard.classList.toggle("hidden", !show);
    if (!show) return;
    if (this.changed("sbTitle", summary)) $("sbTitle").innerHTML = `Scores<small>${esc(summary)}</small>`;
    const html = rows.map((r) =>
      `<tr class="${r.id === meId ? "me" : ""}${r.alive ? "" : " dead"}"><td><span class="dot" style="background:${PLAYER_COLORS[r.color % PLAYER_COLORS.length]}"></span></td><td>${esc(r.name)}${r.away ? " (déconnecté)" : ""}</td><td>${killTarget ? `${Math.min(r.kills, killTarget)}/${killTarget}` : `${r.level + 1}. ${esc(WEAPONS[r.weapon]?.name ?? "?")}`}</td><td>${r.kills}</td><td>${r.deaths}</td></tr>`,
    ).join("");
    if (this.changed("sbHead", killTarget > 0)) $("sbWeaponHead").textContent = killTarget ? "Objectif" : "Arme";
    if (this.changed("sb", html)) this.el.sbBody.innerHTML = html;
    // last kills, with how long ago (rewritten at most once a second)
    const now = performance.now();
    const feed = this.kills.map((k) => {
      const s = Math.floor((now - k.at) / 1000);
      const ago = s < 60 ? `${s} s` : `${Math.floor(s / 60)} min`;
      return `<div class="kf${k.me ? " me" : ""}">${k.html}<span class="ago">${ago}</span></div>`;
    }).join("");
    if (this.changed("sbFeed", feed)) {
      this.el.sbFeed.classList.toggle("hidden", !this.kills.length);
      this.el.sbFeedList.innerHTML = feed;
    }
  }

  /** New match: forget the previous match's kills. */
  clearKillHistory() {
    this.kills.length = 0;
  }

  /** `side`: the 3D podium is on screen, the card goes on the right of it (without its own podium). */
  end(show: boolean, winner = "", rows: ScoreRow[] = [], restartSec = 0, stats: EndStat[] = [], meId = "", side = false, nextMap = "") {
    this.el.endScreen.classList.toggle("hidden", !show);
    this.el.endScreen.classList.toggle("side", show && side);
    if (!show) { this.last.endKey = undefined; return; }
    const key = winner + rows.map((r) => r.id).join() + "|" + stats.length;
    if (this.changed("endKey", key)) {
      $("endStats").innerHTML = stats.length ? renderEndStats(stats, meId) : "";
      this.el.winnerName.textContent = winner;
      const top = rows.slice(0, 3);
      const order = [top[1], top[0], top[2]];
      const cls = ["p2", "p1", "p3"];
      const num = ["2", "1", "3"];
      this.el.podium.innerHTML = order.map((r, i) => r ? `<div class="pod ${cls[i]}"><div class="pname">${esc(r.name)}</div><div class="pstats">${r.kills} kills · ${r.deaths} morts</div><div class="bar">${num[i]}</div></div>` : "").join("");
    }
    const txt = `Nouvelle partie dans ${restartSec}…${nextMap ? `\nProchaine carte : ${nextMap}` : ""}`;
    if (this.changed("restart", txt)) this.el.restartIn.textContent = txt;
  }
}

const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

/** Fun titles: each goes to the best player for that stat (if it is worth mentioning). */
function titles(stats: EndStat[]): { icon: string; title: string; who: string; why: string }[] {
  const out: { icon: string; title: string; who: string; why: string }[] = [];
  const best = (score: (s: EndStat) => number, min: number) => {
    let b: EndStat | null = null;
    for (const s of stats) if (score(s) >= min && (!b || score(s) > score(b))) b = s;
    return b;
  };
  const acc = best((s) => (s.shots >= 10 ? pct(s.hits, s.shots) : -1), 1);
  if (acc) out.push({ icon: "🎯", title: "L'œil de lynx", who: acc.name, why: `${pct(acc.hits, acc.shots)} % de précision` });
  const hs = best((s) => s.heads, 3);
  if (hs) out.push({ icon: "🧠", title: "Tête chercheuse", who: hs.name, why: `${hs.heads} headshots` });
  const st = best((s) => s.bestStreak, 3);
  if (st) out.push({ icon: "🔥", title: "Inarrêtable", who: st.name, why: `série de ${st.bestStreak} kills` });
  const kn = best((s) => s.knifeKills, 1);
  if (kn) out.push({ icon: "🔪", title: "Le boucher", who: kn.name, why: `${kn.knifeKills} kill${kn.knifeKills > 1 ? "s" : ""} au couteau` });
  const lk = best((s) => s.leaderKills, 1);
  if (lk) out.push({ icon: "👑", title: "Chasseur de rois", who: lk.name, why: `${lk.leaderKills} leader${lk.leaderKills > 1 ? "s" : ""} abattu${lk.leaderKills > 1 ? "s" : ""}` });
  const dm = best((s) => s.dmg, 1);
  if (dm) out.push({ icon: "💥", title: "Rouleau compresseur", who: dm.name, why: `${dm.dmg} dégâts infligés` });
  if (stats.length > 1) {
    const dd = best((s) => s.deaths, 3);
    if (dd) out.push({ icon: "🧀", title: "La passoire", who: dd.name, why: `${dd.deaths} morts` });
  }
  return out;
}

function renderEndStats(stats: EndStat[], meId: string): string {
  const t = titles(stats);
  const sorted = [...stats].sort((a, b) => b.level - a.level || b.kills - a.kills);
  return `${t.length ? `<div class="titles">${t.map((x) => `<div class="ttl"><span class="ti">${x.icon}</span><b>${esc(x.title)}</b><span class="tw">${esc(x.who)}</span><small>${esc(x.why)}</small></div>`).join("")}</div>` : ""}
    <table class="stats"><thead><tr><th></th><th>Joueur</th><th>Kills</th><th>Morts</th><th>Précision</th><th>Headshots</th><th>Série</th><th>Dégâts</th><th>Arme fétiche</th></tr></thead><tbody>
    ${sorted.map((s) => `<tr class="${s.id === meId ? "me" : ""}"><td><span class="dot" style="background:${PLAYER_COLORS[s.color % PLAYER_COLORS.length]}"></span></td><td>${esc(s.name)}</td><td>${s.kills}</td><td>${s.deaths}</td><td>${pct(s.hits, s.shots)} %</td><td>${s.heads}</td><td>${s.bestStreak}</td><td>${s.dmg}</td><td>${s.favWeapon === GRENADE_WEAPON ? "Grenade" : s.favWeapon >= 0 ? esc(WEAPONS[s.favWeapon]?.name ?? "?") : "—"}</td></tr>`).join("")}
    </tbody></table>`;
}
