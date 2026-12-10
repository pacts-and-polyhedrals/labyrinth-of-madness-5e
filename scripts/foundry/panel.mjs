/** The DM's Labyrinth Panel for the Labyrinth of Madness. */
import { MID, setting, setSetting, tier, tierDC } from "../config.mjs";
import * as M from "../core/maze-core.mjs";
import * as L from "../core/lom-core.mjs";
import * as H from "../core/lom-roamers.mjs";
import { loadC, sceneOf } from "./board.mjs";
import { request } from "./net.mjs";
import { esc, partyActors } from "./util.mjs";

const { ApplicationV2 } = foundry.applications.api;
const TIER = ["I", "II", "III", "IV"];
export class LabyrinthPanel extends ApplicationV2 {
  static DEFAULT_OPTIONS = { id: "lom-panel", classes: ["loe-panel"], tag: "div", window: { title: "Labyrinth of Madness", icon: "fa-solid fa-dungeon", resizable: true }, position: { width: 540, height: "auto" } };
  static #i = null;
  static open() { (this.#i ??= new this()).render({ force: true }); }
  static refresh() { if (this.#i?.rendered) this.#i.render(); }
  async _renderHTML() {
    const C = loadC(), b = (label, action, args = {}, cls = "") => `<button type="button" class="loe-btn ${cls}" data-loe-action="${action}" data-loe-args='${esc(JSON.stringify(args))}'>${esc(label)}</button>`;
    let h = `<p>Tier <strong>${TIER[tier() - 1]}</strong> · standard DC <strong>${tierDC()}</strong> (change in the module settings before play).</p>`;
    if (!C) h += `<p>The labyrinth has not begun. Beginning lays the vale (V) on the Entry board and places the party. Rooms appear as doors open; passages move with the maze; rooms never move.</p><div class="loe-row">${b("Begin the labyrinth", "lom.begin", {}, "primary")}</div>`;
    else {
      const st = C.boards[C.board], R = st?.roamer;
      h += `<section class="loe-status">
        <div><span>Board</span><strong>${esc(L.BOARDS[C.board].title.split(":")[0])}</strong></div>
        <div><span>Sigils</span><strong>${C.sigils} / 20</strong> <small>next: ${C.sigils < 20 ? `${C.sigils + 1} in ${L.SIGILS[C.sigils + 1]}` : "all claimed"}</small></div>
        <div><span>Alert</span><strong>${C.alert} · ${esc(L.alertWord(C.alert))}</strong> ${b("−", "lom.alert", { delta: -1 })}${b("+", "lom.alert", { delta: 1 })}</div>
        <div><span>Keys</span><strong>${C.keys.length ? esc(C.keys.join(", ")) : "none"}</strong></div>
        <div><span>Sky</span><strong>${M.SKY[st.sky.colour]}</strong> <small>turn ${st.turn}, ${st.mazeChanges} changes</small></div>
        <div><span>Grid</span><strong>${st.n} × ${st.n}</strong> <small>${st.n >= st.maxN ? "full size" : `grows after ${Math.max(0, st.nextExpandAt - st.fixedPlaced)} more fixed tile(s)`}</small></div>
        <div style="grid-column:1/-1"><span>Hunters</span><strong>${esc(R ? H.ROLES[R.role].name : "none")}</strong></div>
        <div style="grid-column:1/-1"><span>Party</span><strong>${esc(partyActors().map(a => a.name).join(", "))}</strong></div>
        <div style="grid-column:1/-1"><span>Keystones</span><strong>${Object.entries(C.keystones).map(([k, v]) => `${k} ${v}`).join(", ") || "none yet"}</strong></div></section>`;
      h += `<h3>The meaningful turn</h3><div class="loe-row">${b("1–3: Start the turn", "lom.startTurn", {}, "primary")}${b("4: The sky (end the turn)", "lom.endTurn")}${b("Post navigation again", "lom.navigate")}</div>
        <div class="loe-row">${b("Move the hunters", "lom.hunters")}${b("Force a sky change", "lom.forceSky")}${b("The maze relents", "lom.relent")}</div>`;
      h += `<h3>Boards</h3><div class="loe-row">${Object.keys(L.BOARDS).map(k => C.boards[k] && sceneOf(k) ? b(L.BOARDS[k].title.split(":")[0], "lom.goBoard", { board: k }) : "").join("")}</div>`;
      h += `<div class="loe-row">${b("Begin again (new labyrinth)", "lom.begin", {}, "danger")}</div>`;
    }
    const d = document.createElement("div"); d.innerHTML = h; return d;
  }
  _replaceHTML(r, c) { c.replaceChildren(r); }
  _onRender() { this.element.querySelectorAll("[data-loe-action]").forEach(el => el.addEventListener("click", ev => clickAction(ev))); }
}
export async function clickAction(ev) {
  ev.preventDefault();
  const el = ev.currentTarget, action = el.dataset.loeAction; let args = {}; try { args = JSON.parse(el.dataset.loeArgs || "{}"); } catch (e) { /* none */ }
  if (!game.user.isGM) return ui.notifications.warn("Only the DM can use that.");
  if (action === "lom.begin" && loadC()) { const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: "Begin again?" }, content: "<p>This clears the labyrinth state and lays the vale again.</p>" }); if (!ok) return; }
  el.disabled = true;
  try { await request(action, args); } catch (e) { ui.notifications.error(e.message); } finally { el.disabled = false; LabyrinthPanel.refresh(); }
}
