import { MID } from "../config.mjs";
export const esc = v => foundry.utils.escapeHTML(String(v ?? ""));
export const gmIds = () => game.users.filter(u => u.isGM).map(u => u.id);
let LINKS = null;
export async function links() { LINKS ??= await (await fetch(`modules/${MID}/data/links.json`)).json(); return LINKS; }
export function link(uuid, label) { return uuid ? `@UUID[${uuid}]{${label}}` : esc(label); }

/** A button inside a chat card. Clicking it runs `action` on the leader GM with `args` (DM only). */
export function btn(label, action, args = {}, cls = "") {
  return `<button type="button" class="loe-btn ${cls}" data-loe-action="${esc(action)}" data-loe-args='${esc(JSON.stringify(args))}'>${esc(label)}</button>`;
}
/** A card whispered to every DM. */
export async function whisper(title, body, { flags = {}, kind = "gm" } = {}) {
  return ChatMessage.create({ speaker: { alias: "The Labyrinth" }, whisper: gmIds(),
    content: `<div class="loe-card loe-${kind}"><header>${esc(title)}<span class="loe-private">DM only</span></header>${body}</div>`, flags: { [MID]: flags } });
}
/** A card the whole table sees. Never put DM information in one of these. */
export async function announce(title, body, { kind = "public", flags = {} } = {}) {
  return ChatMessage.create({ speaker: { alias: "The Labyrinth" },
    content: `<div class="loe-card loe-${kind}"><header>${esc(title)}</header>${body}</div>`, flags: { [MID]: flags } });
}
export const centre = t => [t.x + (t.width * t.parent.grid.size) / 2, t.y + (t.height * t.parent.grid.size) / 2];
export const isHero = t => t?.actor?.type === "character" || !!t?.actor?.getFlag?.(MID, "party");
export const partyTokens = scene => (scene?.tokens ?? []).filter(isHero);
/** The party: player-owned characters; the six pregenerated heroes only stand in when there is no one else. */
export function partyActors() {
  const own = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner && !a.getFlag(MID, "pregen"));
  if (own.length) return own;
  const owned = game.actors.filter(a => a.type === "character" && a.hasPlayerOwner);
  return owned.length ? owned : game.actors.filter(a => a.getFlag(MID, "pregen"));
}
export const heroActors = () => partyActors();
export function partyLevel() {
  const h = heroActors(); if (!h.length) return 2;
  const lv = a => Number(a.system?.details?.level) || 1;
  return Math.round(h.reduce((n, a) => n + lv(a), 0) / h.length * 10) / 10;
}
/** Apply a level scale (adaptive-5e levelScale) to new token data through the token's actor delta. */
export function scaleTokenData(d, sc) {
  const a = game.actors.get(d.actorId); if (!sc || !a || d.actorLink) return d;
  const max = a.system?.attributes?.hp?.max ?? 1, hp = Math.max(1, Math.round(max * sc.hpMult));
  const upd = { system: { attributes: { hp: { value: hp, max: hp } } } };
  if (sc.attack) upd.system.bonuses = { mwak: { attack: `+${sc.attack}` }, rwak: { attack: `+${sc.attack}` }, msak: { attack: `+${sc.attack}` }, rsak: { attack: `+${sc.attack}` }, spell: { dc: sc.attack } };
  d.delta = foundry.utils.mergeObject(d.delta ?? {}, upd, { inplace: false });
  d.flags = foundry.utils.mergeObject(d.flags ?? {}, { [MID]: { scaled: sc.gap } }, { inplace: false });
  return d;
}
/** The same for creatures already on a scene (unlinked hostile tokens not yet scaled). */
export async function scaleSceneTokens(scene, sc) {
  let n = 0;
  for (const t of scene.tokens) {
    if (!sc || t.actorLink || t.disposition !== -1 || t.getFlag(MID, "scaled") !== undefined || !t.actor) continue;
    const base = game.actors.get(t.actorId); if (!base) continue;
    const hp = Math.max(1, Math.round((base.system?.attributes?.hp?.max ?? 1) * sc.hpMult));
    const upd = { "system.attributes.hp.max": hp, "system.attributes.hp.value": hp };
    if (sc.attack) Object.assign(upd, { "system.bonuses.mwak.attack": `+${sc.attack}`, "system.bonuses.rwak.attack": `+${sc.attack}`, "system.bonuses.spell.dc": sc.attack });
    await t.actor.update(upd);
    await t.setFlag(MID, "scaled", sc.gap); n++;
  }
  return n;
}
export async function actorByKey(key) { return game.actors.find(a => a.getFlag(MID, "key") === key) ?? null; }
/** Make a token for the module actor `key`, centred on (x, y) in pixels. */
export async function tokenData(key, x, y, extra = {}) {
  const a = await actorByKey(key); if (!a) { console.warn(`${MID} | missing actor ${key}; install the campaign content.`); return null; }
  const size = a.prototypeToken.width || 1, g = 100;
  const td = await a.getTokenDocument({ x: Math.round(x - size * g / 2), y: Math.round(y - size * g / 2), ...extra });
  return td.toObject();
}
export const sleep = ms => new Promise(r => setTimeout(r, ms));
/** Pin a journal page (uuid "JournalEntry.X.JournalEntryPage.Y") to the map as a book icon. Visible to the DM only. */
export function noteData(uuid, x, y, text, flags = {}) {
  const m = /^JournalEntry\.([^.]+)(?:\.JournalEntryPage\.([^.]+))?/.exec(uuid ?? ""); if (!m) return null;
  return { entryId: m[1], pageId: m[2] ?? null, x: Math.round(x), y: Math.round(y), text, fontSize: 28, iconSize: 64,
           texture: { src: "icons/svg/book.svg", tint: "#c9a227" }, textAnchor: CONST.TEXT_ANCHOR_POINTS.BOTTOM, global: false,
           flags: { [MID]: flags } };
}
