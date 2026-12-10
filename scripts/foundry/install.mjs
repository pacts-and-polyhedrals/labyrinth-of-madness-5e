/** Installs the companion as journals (the book, Rooms of the Labyrinth), the compact-profile actors and the macros. Safe to run again. */
import { MID, setting, setSetting } from "../config.mjs";
const TITLE = "Labyrinth of Madness";
const data = async f => (await fetch(`modules/${MID}/data/${f}`)).json();
async function folder(name, type, parent = null) {
  return game.folders.find(f => f.type === type && f.name === name && (f.folder?.id ?? null) === (parent?.id ?? null)) ?? Folder.create({ name, type, color: "#4a3a6b", folder: parent?.id ?? null, sorting: "m" });
}
async function installActors() {
  const actors = await data("actors.json"), root = await folder(TITLE, "Actor"), F = {};
  for (const t of [1, 2, 3, 4]) F[t] = await folder(`Compact Profiles · P${t}`, "Actor", root);
  const docs = actors.map(a => ({ ...a, folder: F[a.flags[MID].tier].id }));
  const fresh = docs.filter(d => !game.actors.get(d._id)), old = docs.filter(d => game.actors.get(d._id));
  if (fresh.length) await Actor.createDocuments(fresh, { keepId: true });
  for (const d of old) { const { items, ...rest } = d; await game.actors.get(d._id).update(rest); }
}
async function installJournals() {
  const journals = await data("journals.json"), root = await folder(TITLE, "JournalEntry");
  const F = { book: await folder("The Companion", "JournalEntry", root), rooms: await folder("Rooms of the Labyrinth", "JournalEntry", root) }, sub = {};
  for (const j of journals) if (j.subfolder && !sub[j.subfolder]) sub[j.subfolder] = await folder(j.subfolder, "JournalEntry", F[j.folder] ?? root);
  const docs = journals.map(j => { const { folder: f, subfolder, ...rest } = j; return { ...rest, folder: (subfolder ? sub[subfolder] : F[f] ?? root).id, ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE } }; });
  const fresh = docs.filter(d => !game.journal.get(d._id)), old = docs.filter(d => game.journal.get(d._id));
  if (fresh.length) await JournalEntry.createDocuments(fresh, { keepId: true });
  for (const d of old) { const j = game.journal.get(d._id), { pages, ...rest } = d; await j.update(rest); const have = new Set(j.pages.map(p => p.id));
    const make = pages.filter(p => !have.has(p._id)), upd = pages.filter(p => have.has(p._id));
    if (make.length) await j.createEmbeddedDocuments("JournalEntryPage", make, { keepId: true }); if (upd.length) await j.updateEmbeddedDocuments("JournalEntryPage", upd); }
}
async function installMacros() {
  const root = await folder(TITLE, "Macro");
  for (const m of [{ name: "Labyrinth of Madness Panel", img: `modules/${MID}/assets/markers/fold-cw.webp`, command: `game.modules.get("${MID}").api.panel();` },
                   { name: "LoM: Next Meaningful Turn", img: `modules/${MID}/assets/markers/twist.webp`, command: `game.modules.get("${MID}").api.startTurn();` }]) {
    const have = game.macros.find(x => x.name === m.name && x.getFlag(MID, "macro")); const d = { ...m, type: "script", folder: root.id, flags: { [MID]: { macro: true } } };
    if (have) await have.update(d); else await Macro.create(d);
  }
}
export async function install() {
  try { await installActors(); await installJournals(); await installMacros(); await setSetting("installedVersion", game.modules.get(MID).version);
    ui.notifications.info(`${TITLE} is installed. Choose a tier in the module settings, then open the panel macro.`); }
  catch (e) { console.error(e); ui.notifications.error(`${TITLE}: install failed (${e.message}).`); }
}
export async function offerInstall() {
  const v = game.modules.get(MID).version, have = setting("installedVersion"); if (have === v) return;
  const ok = await foundry.applications.api.DialogV2.confirm({ window: { title: `${TITLE} (5e)` },
    content: `<p>${have ? `Update from ${have} to ${v}?` : "Install the companion into this world?"}</p><p>Adds the companion as journals, <em>Rooms of the Labyrinth</em> (one entry for each of the 71 rooms), 88 compact-profile actors and two macros. Standard monsters are imported from your system's compendiums when a room needs them. You need the original adventure for the room descriptions and maps.</p>` });
  if (ok) await install(); else await setSetting("installedVersion", v);
}
