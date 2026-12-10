/**
 * Hunters of the Labyrinth of Madness: one role per board at a time, chosen at random (d3) when the heroes arrive and
 * changed after three maze changes, as in the companion's Chapter 2. Pure logic; the Foundry layer moves the tokens.
 */
import * as M from "./maze-core.mjs";
import { ROOMS } from "./lom-data.mjs";

const roomAt = (st, k) => M.REG.TILES[st.slots[k]?.code]?.room ?? null;
export const ROLES = {
  contingent: { name: "The guard contingent", board: "entry", text: "A2’s guards walk the halls (Alert 2 or more). If they see the heroes they raise the alarm (Alert +1) and fall back to report.", spawn: tier => ({ room: "A2" }), needAlert: 2 },
  xxilgh: { name: "Xxilgh, the quasit messenger", board: "any", text: "Invisible more often than not. It keeps two rooms ahead and watches; if it sees the heroes and gets away, Alert +1. Kill it or bargain with it to end revivals.", spawn: () => ({ name: "Quasit", count: 1 }) },
  cube: { name: "The cube", board: "entry", text: "The cube from C6a slides along the passages, never into rooms. Hear it coming: a DC by tier Perception check, or it engulfs the slowest hero.", spawn: tier => ({ name: "Cube", profile: tier, count: 1 }) },
  manticores: { name: "The manticores", board: "mid", text: "Loosed from D2’s pen. Blindsight 60 feet, no flight. They close on the heroes one room per turn.", spawn: tier => ({ name: "Manticore", profile: Math.min(3, tier), count: 2 }) },
  eye: { name: "An eye guardian", board: "mid", text: "One of F2’s guardians drifts through the F rooms and their passages, and nowhere else.", spawn: tier => ({ name: "Eye guardian", profile: tier, count: 1 }), area: "F" },
  aerthun: { name: "Aerthun", board: "depths", text: "The corrupted titan roams the Grand Chamber (G1–G10 and the passages between). He can be distracted, negotiated with, or avoided; nobody has to kill him.", spawn: tier => ({ name: "Aerthun", profile: tier, count: 1 }), area: "G1-10" },
  roster: { name: "The roaming roster", board: "depths", text: "One surviving group of the Grand Chamber’s roster (Chapter 1) hunts at Alert 2 or more. Track each group once.", spawn: tier => ({ roster: tier }), needAlert: 2, area: "G1-10" },
};
export const BY_BOARD = { entry: ["contingent", "xxilgh", "cube"], mid: ["manticores", "eye", "xxilgh"], depths: ["aerthun", "roster", "xxilgh"] };
export const ROSTER = {
  1: [{ name: "Ogre", count: 2 }, { name: "Giant Constrictor Snake", count: 1 }, { name: "Awakened Tree", count: 1 }, { name: "Lamia", count: 1 }],
  2: [{ name: "Troll", count: 2 }, { name: "Shambling Mound", count: 1 }, { name: "Hydra", count: 1 }, { name: "Lamia", count: 1 }],
  3: [{ name: "Troll", count: 3 }, { name: "Shambling Mound", count: 2 }, { name: "Hydra", count: 1 }, { name: "Lamia", count: 1 }],
  4: [{ name: "Troll", count: 4 }, { name: "Shambling Mound", count: 3 }, { name: "Hydra", count: 1 }, { name: "Lamia", count: 1 }],
};
export const CHANGES_PER_ROLE = 3;
export function pickRole(board, alert, rng, current = null) {
  let pool = BY_BOARD[board].filter(r => r !== current);
  pool = pool.map(r => (ROLES[r].needAlert && alert < ROLES[r].needAlert) ? "xxilgh" : r);
  return rng.pick(pool.length ? pool : ["xxilgh"]);
}
export function createRoamer(st, board, alert, rng, current = null) {
  return { role: pickRole(board, alert, rng, current), since: st.mazeChanges, lastSlot: null, prev: null };
}
export const shouldSwitch = (st, R) => st.mazeChanges - R.since >= CHANGES_PER_ROLE;

function allowed(st, R, k) {
  const role = ROLES[R.role], t = M.REG.TILES[st.slots[k]?.code]; if (!t) return false;
  if (R.role === "cube") return !t.room;
  if (role.area === "F") return t.room ? t.room.startsWith("F") : (st.slots[k].port ?? "").length > 0;
  if (role.area === "G1-10") { const r = t.room; if (!r) return true; const n = Number(r.slice(1)); return r.startsWith("G") && n >= 1 && n <= 10; }
  return true;
}
function bfs(st, from) {
  const d = new Map([[from, 0]]), q = [from];
  while (q.length) { const k = q.shift(); for (const s of M.SIDES) { const nb = M.neighbour(k, s); if (!d.has(nb) && M.connected(st, k, s)) { d.set(nb, d.get(k) + 1); q.push(nb); } } }
  return d;
}
export function spawnSlot(st, R, party) {
  const d = bfs(st, party[0] ?? st.entryKey);
  const c = Object.keys(st.slots).filter(k => allowed(st, R, k) && d.has(k) && d.get(k) >= 2).sort((a, b) => d.get(b) - d.get(a));
  if (R.role === "contingent" && st.rooms.A2) return st.rooms.A2.slots[0];
  return c[0] ?? null;
}
/** One move. Returns {to, events:[{type,text}], teleport?}. */
export function stepRole(st, R, party, rng) {
  const here = R.lastSlot, events = [];
  if (!here || !st.slots[here]) return { to: spawnSlot(st, R, party), teleport: true, events: [{ type: "enter", text: `${ROLES[R.role].name} ${R.role === "xxilgh" ? "flits" : "enters"} into the maze.` }] };
  const dP = bfs(st, party[0] ?? here), near = dP.get(here) ?? Infinity;
  const opts = M.SIDES.filter(s => M.connected(st, here, s)).map(s => M.neighbour(here, s)).filter(k => allowed(st, R, k));
  const toward = () => { const p = M.path(st, here, party[0]); return p && p.length > 1 && allowed(st, R, p[1]) ? p[1] : null; };
  if (near === 0) {
    const away = opts.filter(k => !party.includes(k)).sort((a, b) => (dP.get(b) ?? 0) - (dP.get(a) ?? 0))[0];
    if (away) return { to: away, events: [{ type: "withdraw", text: `${ROLES[R.role].name} falls back.` }] };
  }
  if (R.role === "xxilgh") {
    if (near <= 1) { events.push({ type: "spotted", text: "Xxilgh sees the heroes and darts away to report. Alert +1 unless they stop it (it is invisible; see the quasit)." }); const away = opts.sort((a, b) => (dP.get(b) ?? 0) - (dP.get(a) ?? 0))[0]; return { to: away ?? here, events }; }
    if (near > 2) return { to: toward() ?? here, events };
    return { to: here, events: [{ type: "watch", text: "Something unseen watches from two rooms away." }] };
  }
  if (R.role === "manticores" || R.role === "eye" || R.role === "aerthun") {
    const t = toward(); if (t) { if (dP.get(t) === 0) events.push({ type: "contact", text: `${ROLES[R.role].name} reaches the heroes.` }); return { to: t, events }; }
    return { to: rng.pick(opts.length ? opts : [here]), events };
  }
  // contingent, roster, cube: wander, never straight back; alarm when adjacent
  if (near <= 1 && R.role !== "cube") { events.push({ type: "alarm", text: `${ROLES[R.role].name} sees the heroes and raises the alarm (Alert +1).` }); return { to: toward() ?? here, events }; }
  if (near === 2) events.push({ type: "heard", text: `${ROLES[R.role].name}: heard one room away. A careful party can slip past (Stealth at the tier DC).` });
  const choice = opts.filter(k => k !== R.prev);
  return { to: rng.pick(choice.length ? choice : opts.length ? opts : [here]), events };
}
export function waypoints(st, from, to, pad = 6) {
  const [fx, fy] = M.origin(st, from, pad), [tx, ty] = M.origin(st, to, pad);
  const side = M.SIDES.find(s => M.neighbour(from, s) === to);
  const mid = side === "N" ? [fx + 3, fy] : side === "S" ? [fx + 3, fy + 6] : side === "W" ? [fx, fy + 3] : side === "E" ? [fx + 6, fy + 3] : null;
  return [[fx + 3, fy + 3], ...(mid ? [mid] : []), [tx + 3, ty + 3]];
}
