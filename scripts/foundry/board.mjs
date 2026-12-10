/**
 * The three boards of the Labyrinth of Madness, each on its own scene: saving the campaign state and drawing a board's
 * state (tiles, walls, doors, lights, markers) onto its scene. Everything the module draws carries flags[MID].managed.
 */
import { MID, PAD, G, ASSET, SKY_TINT, setting, setSetting } from "../config.mjs";
import * as M from "../core/maze-core.mjs";
import * as L from "../core/lom-core.mjs";
import { centre, isHero, partyTokens, partyActors } from "./util.mjs";

const IMG = code => `modules/${MID}/assets/tiles/${code.replace("~", "_")}.webp`;
const LIGHT = { entry: "#7a9cc6", mid: "#b07ad6", depths: "#6fbf5a" };

/* ------------------------------------------------------------------ state */
export const loadC = () => { const s = setting("campaign"); return s ? foundry.utils.deepClone(s) : null; };
export async function saveC(C) {
  for (const st of Object.values(C.boards)) if (st) { for (const s of Object.values(st.slots)) s.uid ??= foundry.utils.randomID(); if (st.log.length > 300) st.log = st.log.slice(-300); }
  if (C.log.length > 300) C.log = C.log.slice(-300);
  await setSetting("campaign", C);
}
export const sceneOf = board => game.scenes.get(setting("scenes")?.[board]) ?? game.scenes.find(s => s.getFlag(MID, "board") === board);
export const boardOfScene = scene => scene?.getFlag(MID, "board") ?? null;

/* ------------------------------------------------------------------ geometry */
export const sq = v => v * G;
export const slotOfToken = (st, t) => { const [x, y] = centre(t); return M.slotAt(st, x / G, y / G, PAD); };
export const slotCentre = (st, k) => { const [ox, oy] = M.origin(st, k, PAD); return [sq(ox + 3), sq(oy + 3)]; };
export function spots(st, k, n, seed = 0) {
  const [cx, cy] = slotCentre(st, k), offs = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [2, 0], [-2, 0], [0, 2]];
  return Array.from({ length: n }, (_, i) => { const [dx, dy] = offs[(i + seed) % offs.length]; return [cx + dx * G, cy + dy * G]; });
}
export function occupiedSlots(st, scene) { const out = new Set(); for (const t of scene?.tokens ?? []) { const k = slotOfToken(st, t); if (k) out.add(k); } return out; }
export const partySlots = (st, scene) => [...new Set(partyTokens(scene).map(t => slotOfToken(st, t)).filter(Boolean))];
export const roomOf = (st, k) => M.REG.TILES[st.slots[k]?.code]?.room ?? null;

/* ------------------------------------------------------------------ scenes */
export async function ensureScene(board) {
  let scene = sceneOf(board);
  const maxN = L.BOARDS[board].maxN, size = sq(maxN * M.TILE + 2 * PAD);
  if (!scene) {
    scene = await Scene.create({
      name: `Labyrinth of Madness · ${L.BOARDS[board].title.split(":")[0]}`, width: size, height: size, padding: 0, backgroundColor: "#050505",
      grid: { size: G, type: CONST.GRID_TYPES.SQUARE, distance: 5, units: "ft", color: "#7a9cc6", alpha: 0.1 },
      tokenVision: true, fog: { exploration: true }, environment: { darknessLevel: 0.75, globalLight: { enabled: false } },
      navigation: true, flags: { [MID]: { board } } });
    const sc = foundry.utils.deepClone(setting("scenes") ?? {}); sc[board] = scene.id; await setSetting("scenes", sc);
  }
  return scene;
}

/* ------------------------------------------------------------------ drawing */
const managed = (coll, kind) => coll.filter(d => d.getFlag(MID, "managed") === kind);
function wallDoc(w) {
  const S = CONST.WALL_SENSE_TYPES, Mv = CONST.WALL_MOVEMENT_TYPES, D = CONST.WALL_DOOR_TYPES;
  const base = { c: w.c.map(v => Math.round(sq(v))), move: Mv.NORMAL, sight: S.NORMAL, light: S.NORMAL, sound: S.NORMAL, door: D.NONE, ds: CONST.WALL_DOOR_STATES.CLOSED,
                 flags: { [MID]: { managed: "wall", kind: w.kind, slot: w.slot, side: w.side ?? null, reveal: w.reveal ?? null, boundary: !!w.boundary, port: w.port ?? null,
                                   transition: w.transition ?? null, portal: w.portal ?? null, gate: w.gate ?? null } } };
  if (w.kind === "chasm") Object.assign(base, { sight: S.NONE, light: S.NONE, sound: S.NONE });
  if (w.kind === "door") base.door = D.DOOR;
  if (w.kind === "gated") { base.door = D.DOOR; base.ds = CONST.WALL_DOOR_STATES.LOCKED; }
  return base;
}
const centred = o => ({ ...o, x: Math.round(o.x + o.width / 2), y: Math.round(o.y + o.height / 2), anchorX: 0.5, anchorY: 0.5 });
const TS = sq(M.TILE), tileX = ox => Math.round(sq(ox) + TS / 2);

export async function draw(C, board, { moves = [], animate = true } = {}) {
  const st = C.boards[board], scene = sceneOf(board); if (!st || !scene) return;
  if (moves.length) await carryTokens(st, scene, moves, animate);
  const want = new Map(Object.entries(st.slots).map(([k, s]) => [s.uid, [k, s]]));
  const tiles = managed(scene.tiles, "tile"), updates = [], creates = [], deletes = [];
  for (const t of tiles) {
    const w = want.get(t.getFlag(MID, "uid"));
    if (!w) { deletes.push(t.id); continue; }
    const [k, s] = w, [ox, oy] = M.origin(st, k, PAD);
    if (t.x !== tileX(ox) || t.y !== tileX(oy) || t.rotation !== s.rot * 90) updates.push({ _id: t.id, x: tileX(ox), y: tileX(oy), anchorX: 0.5, anchorY: 0.5, width: TS, height: TS, rotation: s.rot * 90, [`flags.${MID}.slot`]: k });
    want.delete(t.getFlag(MID, "uid"));
  }
  for (const [uid, [k, s]] of want) {
    const [ox, oy] = M.origin(st, k, PAD);
    creates.push(centred({ texture: { src: IMG(s.code) }, x: sq(ox), y: sq(oy), width: TS, height: TS, rotation: s.rot * 90, sort: 0, flags: { [MID]: { managed: "tile", uid, slot: k, code: s.code } } }));
  }
  if (deletes.length) await scene.deleteEmbeddedDocuments("Tile", deletes);
  if (updates.length) await scene.updateEmbeddedDocuments("Tile", updates);
  if (creates.length) await scene.createEmbeddedDocuments("Tile", creates);
  const old = managed(scene.tiles, "overlay").map(t => t.id); if (old.length) await scene.deleteEmbeddedDocuments("Tile", old);
  const over = [];
  for (const m of st.pending) {
    if (m.type === "twist") { const [cx, cy] = slotCentre(st, m.key); over.push({ texture: { src: ASSET("markers/twist.webp") }, x: cx - 100, y: cy - 100, width: 200, height: 200, sort: 50, alpha: 0.9 }); }
    else { const k = M.key(-m.ring, -m.ring), [ox, oy] = M.origin(st, k, PAD); over.push({ texture: { src: ASSET(`markers/fold-${m.cw ? "cw" : "ccw"}.webp`) }, x: sq(ox) - 150, y: sq(oy) - 150, width: 300, height: 300, sort: 50, alpha: 0.9 }); }
  }
  for (const k of st.anchors) { const [cx, cy] = slotCentre(st, k); over.push({ texture: { src: ASSET("markers/anchor.webp") }, x: cx + 120, y: cy - 280, width: 160, height: 160, sort: 51 }); }
  if (over.length) await scene.createEmbeddedDocuments("Tile", over.map(o => centred({ ...o, flags: { [MID]: { managed: "overlay" } } })));
  const oldWalls = managed(scene.walls, "wall").map(w => w.id); if (oldWalls.length) await scene.deleteEmbeddedDocuments("Wall", oldWalls);
  const newWalls = L.walls(C, st, PAD).filter(w => w.c).map(wallDoc);
  if (newWalls.length) await scene.createEmbeddedDocuments("Wall", newWalls);
  const oldLights = managed(scene.lights, "light").map(l => l.id); if (oldLights.length) await scene.deleteEmbeddedDocuments("AmbientLight", oldLights);
  const lights = Object.entries(st.slots).map(([k, s]) => { const [cx, cy] = slotCentre(st, k), room = roomOf(st, k);
    return { x: cx, y: cy, config: { dim: room ? 4 : 2.5, bright: room ? 1.5 : 0.5, color: room ? LIGHT[board] : "#8a7a5c", alpha: 0.4, animation: { type: "torch", speed: 2, intensity: 2 } }, flags: { [MID]: { managed: "light", slot: k } } }; });
  if (lights.length) await scene.createEmbeddedDocuments("AmbientLight", lights);
  try { await scene.update({ "environment.base.tint": SKY_TINT[st.sky.colour], "environment.base.intensity": 0.35 }); } catch (e) { /* optional */ }
}
async function carryTokens(st, scene, moves, animate) {
  const ups = [];
  for (const t of scene.tokens) {
    const [x, y] = centre(t), k = M.slotAt(st, x / G, y / G, PAD), mv = moves.find(m => m.from === k);
    if (!mv) continue;
    const [nx, ny] = M.carryPoint(st, x / G, y / G, mv, PAD);
    ups.push({ _id: t.id, x: Math.round(sq(nx) - t.width * G / 2), y: Math.round(sq(ny) - t.height * G / 2) });
  }
  if (ups.length) await scene.updateEmbeddedDocuments("Token", ups, { animate, animation: { duration: 900 }, [MID]: { carry: true } });
}

/** Put the party on a board, in a room (creating their tokens there if needed). */
export async function placeParty(C, board, rid) {
  const st = C.boards[board], scene = sceneOf(board); if (!st || !scene) return;
  const k = st.rooms[rid]?.slots?.[0] ?? st.entryKey, party = partyActors(), pts = spots(st, k, party.length, 1);
  const have = new Map(scene.tokens.filter(t => t.actor && party.includes(t.actor)).map(t => [t.actor.id, t]));
  const ups = [], toks = [];
  for (const [i, a] of party.entries()) {
    const w = (a.prototypeToken?.width || 1) * 50, [x, y] = pts[i];
    if (have.has(a.id)) ups.push({ _id: have.get(a.id).id, x: x - w, y: y - w });
    else toks.push((await a.getTokenDocument({ x: x - w, y: y - w })).toObject());
  }
  if (ups.length) await scene.updateEmbeddedDocuments("Token", ups, { animate: false, [MID]: { carry: true } });
  if (toks.length) await scene.createEmbeddedDocuments("Token", toks);
}
