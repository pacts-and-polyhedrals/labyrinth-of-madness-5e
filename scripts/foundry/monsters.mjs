/**
 * Finding creatures to place: the module's own compact-profile actors (P1-P4), named standard monsters imported from
 * the system's compendiums (2014 or 2024 blocks, a setting), and a clearly marked stand-in when nothing is found.
 */
import { MID, setting } from "../config.mjs";

const slug = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
async function monsterFolder() {
  const root = game.folders.find(f => f.type === "Actor" && f.name === "Labyrinth of Madness" && !f.folder)
    ?? await Folder.create({ name: "Labyrinth of Madness", type: "Actor", color: "#4a3a6b" });
  return game.folders.find(f => f.type === "Actor" && f.name === "Standard Monsters" && f.folder?.id === root.id)
    ?? Folder.create({ name: "Standard Monsters", type: "Actor", folder: root.id, color: "#4a3a6b" });
}
const cache = new Map();
/** A world actor for this creature, importing it if needed. profile: 1-4 for compact profiles. */
export async function creatureActor(name, profile = null) {
  const key = profile ? `${slug(name)}-p${profile}` : `std-${slug(name)}`;
  if (cache.has(key) && game.actors.get(cache.get(key))) return game.actors.get(cache.get(key));
  let a = game.actors.find(x => x.getFlag(MID, "key") === key);
  if (!a && !profile) {
    const want = name.toLowerCase(), prefer24 = setting("monsterRules") === "2024";
    const packs = game.packs.filter(p => p.documentName === "Actor").sort((p, q) => {
      const s = x => (x.metadata.packageType === "system" ? 2 : 0) + ((/24|2024|5\.2/.test(x.metadata.name + x.metadata.label)) === prefer24 ? 1 : 0);
      return s(q) - s(p);
    });
    for (const p of packs) {
      const idx = await p.getIndex(); const e = idx.find(i => i.name.toLowerCase() === want);
      if (!e) continue;
      const data = (await p.getDocument(e._id)).toObject();
      data.folder = (await monsterFolder()).id;
      data.flags = { ...(data.flags ?? {}), [MID]: { key, imported: p.collection } };
      a = await Actor.create(data); break;
    }
    if (!a) a = await Actor.create({ name, type: "npc", folder: (await monsterFolder()).id, img: "icons/svg/mystery-man.svg",
      system: { attributes: { hp: { value: 10, max: 10 } }, details: { biography: { value: `<p><b>Stand-in.</b> No “${name}” was found in your compendiums. Use the Monster Manual stat block named in the room card.</p>` } } },
      prototypeToken: { name, disposition: -1, actorLink: false }, flags: { [MID]: { key, standIn: true } } });
  }
  if (a) cache.set(key, a.id);
  return a;
}
/** Token data for n copies centred on points (pixels). */
export async function tokensFor(name, profile, points, { hidden = false, flags = {} } = {}) {
  const a = await creatureActor(name, profile); if (!a) return [];
  const out = [];
  for (const [x, y] of points) {
    const w = (a.prototypeToken?.width || 1) * 50;
    const td = (await a.getTokenDocument({ x: Math.round(x - w), y: Math.round(y - w), hidden })).toObject();
    td.flags = foundry.utils.mergeObject(td.flags ?? {}, { [MID]: flags }, { inplace: false });
    out.push(td);
  }
  return out;
}
