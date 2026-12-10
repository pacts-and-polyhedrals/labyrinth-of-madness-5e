/**
 * Labyrinth of Madness (5e) — an adaptive, self-building conversion for the dnd5e system. Private-table use.
 * Asmo, Pacts & Polyhedrals (Ben Vale).
 */
import { MID, registerSettings } from "./config.mjs";
import { installSocket, isLeader, request } from "./foundry/net.mjs";
import { configureLoM } from "./core/lom-core.mjs";
import { registerHandlers, stepHunters } from "./foundry/maze.mjs";
import { LabyrinthPanel, clickAction } from "./foundry/panel.mjs";
import { offerInstall, install } from "./foundry/install.mjs";
import { wireRollButtons } from "./foundry/checks.mjs";
import { setting } from "./config.mjs";
const quiet = p => p.catch(e => console.warn(`${MID} |`, e));

Hooks.once("init", () => {
  configureLoM();
  registerSettings();
  game.modules.get(MID).api = { panel: () => LabyrinthPanel.open(), startTurn: () => request("lom.startTurn"), endTurn: () => request("lom.endTurn"), install: () => install() };
});
let timer = null;
Hooks.once("ready", async () => {
  installSocket(); registerHandlers();
  if (game.system?.id !== "dnd5e") ui.notifications.warn("Labyrinth of Madness (5e) is built for the dnd5e system.");
  if (isLeader()) await offerInstall();
  if (setting("roamerPace") === "live") timer = setInterval(() => { if (isLeader() && !game.paused && !game.combat?.started) quiet(request("lom.hunters")); }, Math.max(2, setting("liveSeconds")) * 1000);
});
Hooks.on("updateWall", (wall, changes) => {
  if (!isLeader() || changes.ds !== CONST.WALL_DOOR_STATES.OPEN || !wall.getFlag(MID, "managed")) return;
  quiet(request("lom.door", { sceneId: wall.parent.id, wallId: wall.id }));
});
Hooks.on("updateToken", (doc, changes, options) => {
  if (!isLeader() || options?.[MID]?.carry || !("x" in changes || "y" in changes) || !doc.parent?.getFlag(MID, "board")) return;
  quiet(request("lom.moved", { sceneId: doc.parent.id, tokenId: doc.id }));
});
Hooks.on("renderChatMessageHTML", (message, html) => {
  const root = html instanceof HTMLElement ? html : html[0]; if (!root) return;
  wireRollButtons(message, root);
  root.querySelectorAll("[data-loe-action]").forEach(el => { if (!game.user.isGM) { el.remove(); return; } el.addEventListener("click", clickAction); });
});
Hooks.on("updateSetting", s => { if (s.key === `${MID}.campaign`) LabyrinthPanel.refresh(); });
Hooks.on("getSceneControlButtons", controls => {
  if (!game.user.isGM) return;
  try { const t = controls.tokens ?? controls.token; if (t?.tools) t.tools.lomPanel = { name: "lomPanel", title: "Labyrinth of Madness Panel", icon: "fa-solid fa-dungeon", order: 98, button: true, visible: true, onChange: () => LabyrinthPanel.open() }; } catch (e) { /* use the macro */ }
});
