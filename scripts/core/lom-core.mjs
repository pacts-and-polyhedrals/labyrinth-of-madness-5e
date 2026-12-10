/**
 * Labyrinth of Madness on the shared maze engine.
 *  - Three boards: the Entry (V, A, B, C), the Middle Reaches (D, E, F) and the Depths (G), joined by stairs and portals.
 *  - Every room is a fixed cluster of 6x6 tiles; every connector of the kit is a doorway on the cluster's edge.
 *  - The passages between rooms are loose corridor tiles. They twist and fold with the sky; the rooms never move
 *    (companion: "adapt only the connective corridors and optional encounters, not puzzle anchors").
 *  - Opening a room's doorway starts that connector's passage. The room at the far end appears when due (d6), turned to
 *    face the heroes. A doorway to a room already on the board lays a run of corridor tiles to it.
 *  - Connectors locked behind a sigil, a key, a lever or a lock are drawn shut until the condition is met.
 *  - The board grows a ring every time three more fixed tiles are placed.
 * Pure logic, no Foundry calls.
 */
import * as M from "./maze-core.mjs";
import { ROOMS, PORTS, SIGILS, TILES } from "./lom-data.mjs";

export { ROOMS, PORTS, SIGILS };
export const BOARDS = {
  entry: { title: "The Entry: Vale, Serpent Halls and Temple", start: "V", letters: "VABC", maxN: 13 },
  mid: { title: "The Middle Reaches: Daergul's Halls, the Waters and the Eyes", start: "D1", letters: "DEF", maxN: 13 },
  depths: { title: "The Depths: the Grand Chamber and the Crypt", start: "G1", letters: "G", maxN: 13 },
};
/** Passages are two-door corridors (straights and bends), so a passage never branches; crossings only appear where the
 *  maze lays a run to join rooms up, and their spare doorways open onto blind alcoves. */
export const CORRIDORS = {
  entry: ["M6", "M7", "M8", "M9", "M10", "M6", "M7"],
  mid: ["M6", "M7", "M8", "M9", "M10", "M6", "M7"],
  depths: ["M6", "M7", "M8", "M9", "M10", "M6", "M7"],
};
/** Companion: "roll d4: 1 quiet 20-ft corridor; 2 cracked mural (one clue about next required gate); 3 supply alcove; 4 patrol from unused local roster". */
export const CORRIDOR_CONTENT = {
  1: { name: "Quiet passage", text: "Twenty feet of worn stone and nothing else. The walls are faintly warm." },
  2: { name: "Cracked mural", text: "A mural, cracked across, shows the next gate the heroes need: give one clue about the next required sigil or key." },
  3: { name: "Supply alcove", text: "A temple supply niche: one potion of healing (or equivalent supplies). Once per board." },
  4: { name: "Patrol", text: "A patrol from the area's unused roster passes through. If the roster is exhausted, only tracks." },
};

export function configureLoM() {
  Object.assign(M.REG, {
    TILES, KEYSTONES: {}, SECTIONS: {}, UNIQUE: new Set(), START: [], HUB: "none", FIXED_START: 0, CROSSINGS: ["M1", "M2"],
    sectionFor: () => "entry", MARK_OF_SESSION: {},
  });
  return M.REG;
}
export const boardOf = rid => ROOMS[rid].section;
export const roomTile = (rid, rr, cc) => `${rid}~${rr}${cc}`;
const roomOfSlot = (st, k) => TILES[st.slots[k]?.code]?.room ?? null;

/* ------------------------------------------------------------------ state */
export function createCampaign({ seed = Date.now(), tier = 1, partySize = 5, maxN = 13 } = {}) {
  const C = { version: 1, seed, tier, partySize, sigils: 0, keys: [], alert: 0, corruption: {}, visited: [], cleared: [], keystones: {},
              board: "entry", boards: {}, found: [], levers: [], log: [], complete: false };
  for (const b of Object.keys(BOARDS)) C.boards[b] = null;
  openBoard(C, "entry", { seed, maxN });
  return C;
}
export function openBoard(C, board, { seed = C.seed, maxN = BOARDS[board].maxN, startRoom = BOARDS[board].start } = {}) {
  if (C.boards[board]) return C.boards[board];
  const st = M.createState({ seed: (seed ^ board.length * 2654435761) >>> 0, maxN, partySize: C.partySize });
  st.board = board; st.rooms = {}; st.passages = {}; st.content = {}; st.alcove = false;
  st.keystone = { session: 0, placed: true, slots: [], entryKey: null, revealsSince: 0, reached: true };   // not used on LoM boards
  layRoomAt(st, startRoom, M.key(0, 0), 0);
  M.maybeExpand(st); syncGates(C, st);
  st.entryKey = M.key(0, 0);
  C.boards[board] = st;
  return st;
}
/** Place a room's cluster with its tile (0,0) at slot `at`, turned q quarter-turns clockwise. No checks. */
function layRoomAt(st, rid, at, q) {
  const R = ROOMS[rid], [ar, ac] = M.parse(at), slots = [];
  for (let rr = 0; rr < R.H; rr++) for (let cc = 0; cc < R.W; cc++) {
    let r = rr, c = cc; for (let i = 0; i < q; i++) [r, c] = [c, -r];
    const k = M.key(ar + r, ac + c);
    M.place(st, k, roomTile(rid, rr, cc), q, { room: rid });
    slots.push(k); st.fixedPlaced++;
  }
  st.rooms[rid] = { slots, q, origin: at };
  return slots;
}
/** Where a room's cluster would go so that connector `pid`'s doorway sits at `at` facing world side `facing`. */
function fitRoom(st, rid, pid, at, facing, occupied = new Set(), { free = false } = {}) {
  const R = ROOMS[rid], [dr0, dc0, dside] = R.doors[pid];
  const q = (M.SIDES.indexOf(facing) - M.SIDES.indexOf(dside) + 4) % 4;
  const [ar, ac] = M.parse(at), out = [];
  for (let rr = 0; rr < R.H; rr++) for (let cc = 0; cc < R.W; cc++) {
    let r = rr - dr0, c = cc - dc0; for (let i = 0; i < q; i++) [r, c] = [c, -r];
    const k = M.key(ar + r, ac + c);
    if (!M.inGrid(k, st.n)) return null;
    if (st.slots[k] && (M.isFixed(st, k) || occupied.has(k))) return null;
    out.push({ k, rr, cc });
  }
  // no doorway may open straight onto another room (that would join rooms the book never joins): neither the new room's
  // doorways onto an existing room, nor an existing room's doorways onto the new room. Only the doorway being joined may.
  const mine = new Set(out.map(o => o.k)), entry = free ? null : M.neighbour(at, facing);
  const doorSides = (rid2, rr, cc, q2) => Object.values(ROOMS[rid2].doors).filter(([r0, c0]) => r0 === rr && c0 === cc).map(([, , sd]) => M.rotSide(sd, q2));
  for (const { k, rr, cc } of out) for (const side of doorSides(rid, rr, cc, q)) {
    const nb = M.neighbour(k, side);
    if (k === at && nb === entry) continue;
    if (st.slots[nb] && M.REG.TILES[st.slots[nb].code]?.room) return null;
  }
  for (const [rid2, pl] of Object.entries(st.rooms)) for (const k2 of pl.slots) {
    const t2 = M.REG.TILES[st.slots[k2]?.code]; if (!t2) continue;
    for (const side of doorSides(rid2, t2.part[0], t2.part[1], st.slots[k2].rot)) {
      const nb = M.neighbour(k2, side);
      if (mine.has(nb) && !(nb === at && k2 === entry)) return null;
    }
  }
  return { q, slots: out };
}
function layRoomFit(st, rid, fit) {
  const slots = [];
  for (const { k, rr, cc } of fit.slots) {
    if (st.slots[k]) st.used = st.used.filter(x => x !== st.slots[k].code);   // a loose tile under the room goes back in the box
    M.place(st, k, roomTile(rid, rr, cc), fit.q, { room: rid }); slots.push(k); st.fixedPlaced++;
  }
  st.rooms[rid] = { slots, q: fit.q, origin: fit.slots[0].k };
  return slots;
}

/* ------------------------------------------------------------------ connectors */
/** Is connector `pid` open for the heroes? Sigils, keys and found secrets/levers. */
export function portOpen(C, pid) {
  const p = PORTS[pid], q = p.req || {};
  if (q.sigil && C.sigils < q.sigil) return false;
  if (q.key && !C.keys.includes(q.key)) return false;
  if ((p.kind === "secret" || p.kind === "locked" || q.found) && !C.found.includes(pid)) return false;
  return true;
}
export const otherEnd = (pid, rid) => PORTS[pid].a === rid ? PORTS[pid].b : PORTS[pid].a;
/** Which connector a doorway carries: a room's own doorway, or a corridor's passage. */
export function portAt(st, k, worldSide) {
  const s = st.slots[k]; if (!s) return null;
  const t = TILES[s.code];
  if (t.room) { const base = M.unrotSide(worldSide, s.rot); const pid = t.doors?.[base]; return pid ? { pid, from: t.room } : null; }
  return s.port ? { pid: s.port, from: s.portFrom } : null;
}
/** The world slot and side of a placed room's doorway for connector pid. */
export function doorOf(st, rid, pid) {
  const R = ROOMS[rid], placed = st.rooms[rid]; if (!placed) return null;
  const [rr, cc, side] = R.doors[pid];
  const k = placed.slots.find(x => st.slots[x]?.code === roomTile(rid, rr, cc));
  return k ? { key: k, side: M.rotSide(side, st.slots[k].rot) } : null;
}

/* ------------------------------------------------------------------ gates */
const gateWord = p => p.req?.found ? "found from the far side" : p.kind === "secret" ? "secret" : p.kind === "locked" ? "locked" : p.req?.sigil ? `sigil ${p.req.sigil}` : p.req?.key ? `${p.req.key} key` : "closed";
/** Draw every connector that is not yet open as a shut gate on its room doorway; open the ones whose condition is met. */
export function syncGates(C, st) {
  for (const rid of Object.keys(st.rooms)) for (const pid of ROOMS[rid].ports) {
    const d = doorOf(st, rid, pid); if (!d) continue;
    const s = st.slots[d.key], base = M.unrotSide(d.side, s.rot);
    const stairy = ["transition", "portal"].includes(PORTS[pid].kind);
    if (portOpen(C, pid)) { if (stairy) s.thresholds[base] = { kind: "stair", faceDown: false, port: pid }; else if (s.thresholds[base]?.kind === "gate") delete s.thresholds[base]; }
    else s.thresholds[base] = { kind: "gate", faceDown: true, port: pid, gate: gateWord(PORTS[pid]) };
  }
}
export function syncAll(C) { for (const st of Object.values(C.boards)) if (st) syncGates(C, st); }

/* ------------------------------------------------------------------ walls, with connectors */
/** maze-core walls, plus: gated room doorways drawn shut (kind 'gated'), and stairs/portals marked. */
export function walls(C, st, pad = 6) {
  const out = M.walls(st, pad);
  for (const w of out) {
    if (w.kind !== "door" || !w.slot || !w.side) continue;
    const pa = portAt(st, w.slot, w.side); if (!pa) { if (st.slots[w.slot]?.code === "M11") {} continue; }
    w.port = pa.pid;
    const p = PORTS[pa.pid];
    if (!portOpen(C, pa.pid)) { w.kind = "gated"; w.gate = gateWord(p); continue; }
    if (p.kind === "transition") w.transition = otherEnd(pa.pid, pa.from);
    if (p.kind === "portal") w.portal = otherEnd(pa.pid, pa.from);
  }
  // tunnels: a forced passage through a wall or the edge works like a portal door
  for (const pid of Object.keys(st.tunnels ?? {})) for (const rid of [PORTS[pid].a, PORTS[pid].b]) {
    const d = doorOf(st, rid, pid); if (!d) continue;
    const seg = out.find(w => w.slot === d.key && w.side === d.side);
    if (seg) Object.assign(seg, { kind: "door", port: pid, portal: otherEnd(pid, rid), tunnel: true });
    else out.push({ c: null, kind: "door", slot: d.key, side: d.side, port: pid, portal: otherEnd(pid, rid), tunnel: true });
  }
  return out;
}

/* ------------------------------------------------------------------ revealing */
function rngOf(st) { const r = M.makeRng(st.rngState); return { ...r, save: () => { st.rngState = r.seed; } }; }
/**
 * The heroes open the doorway on world side `side` of slot `from`. Returns a report:
 *  {kind:'room', room, port, placed}, {kind:'corridor', key, code, port|null, content}, {kind:'link', laid}, {kind:'portal', room, port},
 *  {kind:'transition', room, port, board}, {kind:'gated', port}, {kind:'boundary'}.
 */
export function reveal(C, st, from, side, { occupied = new Set() } = {}) {
  const rng = rngOf(st);
  const at = M.neighbour(from, side), facing = M.OPP[side];
  const pa = portAt(st, from, side);
  if (pa && !portOpen(C, pa.pid)) return { kind: "gated", port: pa.pid };
  if (pa) {
    const p = PORTS[pa.pid], target = otherEnd(pa.pid, pa.from);
    if (p.kind === "transition") return { kind: "transition", port: pa.pid, room: target, board: boardOf(target) };
    if (p.kind === "portal" || st.tunnels?.[pa.pid]) { const tb = boardOf(target) === st.board ? st : null; const r = tb ? placeAnywhere(st, target, pa.pid, occupied, rng) : null; syncGates(C, st); rng.save(); return { kind: "portal", port: pa.pid, room: target, placed: r }; }
  }
  if (!M.inGrid(at, st.n)) { rng.save(); return { kind: "boundary", key: at }; }
  if (st.slots[at]) return { kind: "occupied", key: at };
  st.revealCount++;
  const report = { grew: [] };
  if (pa) {
    const target = otherEnd(pa.pid, pa.from);
    if (st.rooms[target]) {
      // the far room is already on the board: lay a run of corridors to its doorway
      const laid = linkTo(st, from, side, target, pa.pid, occupied);
      if (laid) { rng.save(); report.grew.push(...M.maybeExpand(st)); return { ...report, kind: "link", laid, room: target, port: pa.pid }; }
    } else if (boardOf(target) === st.board) {
      const len = st.passages[pa.pid]?.len ?? 0, total = len + 1 + (C.alert >= 3 ? 1 : 0);
      const due = total >= 2 || rng.die(6) >= 3;
      if (due) {
        let fit = fitRoom(st, target, pa.pid, at, facing, occupied);
        while (!fit && st.n < st.maxN) { st.n += 2; st.nextExpandAt = Math.max(st.nextExpandAt, st.fixedPlaced + 3); report.grew.push(st.n); fit = fitRoom(st, target, pa.pid, at, facing, occupied); }
        if (fit) {
          const placed = layRoomFit(st, target, fit); syncGates(C, st);
          report.grew.push(...M.maybeExpand(st)); rng.save();
          st.log.push({ t: "room", room: target, port: pa.pid });
          return { ...report, kind: "room", room: target, port: pa.pid, placed };
        }
      }
    }
  }
  // a corridor: part of this connector's passage, or a side passage
  let code;
  if (!pa) code = "M11";
  else code = rng.pick(CORRIDORS[st.board]);
  let rots = M.rotationsFacing(code, facing);
  const lively = rots.filter(r => TILES[code].edges.length === 1 || TILES[code].edges.split("").map(e => M.rotSide(e, r)).some(e => e !== facing));
  M.place(st, at, code, rng.pick(lively.length ? lively : rots));
  if (pa) { st.slots[at].port = pa.pid; st.slots[at].portFrom = pa.from; st.passages[pa.pid] = { len: (st.passages[pa.pid]?.len ?? 0) + 1 }; }
  const roll = rng.die(4); let content = roll;
  if (roll === 3 && st.alcove) content = 1; else if (roll === 3) st.alcove = true;
  st.content[at] = content;
  report.grew.push(...M.maybeExpand(st)); rng.save();
  return { ...report, kind: "corridor", key: at, code, port: pa?.pid ?? null, content: CORRIDOR_CONTENT[content] };
}
/** A portal (or teleporter) puts its far room wherever the board has space, nearest the heroes' side. */
export function placeAnywhere(st, rid, pid, occupied = new Set(), rng = M.makeRng(st.rngState)) {
  if (st.rooms[rid]) return st.rooms[rid].slots;
  for (let pass = 0; pass < 3; pass++) {
    const cands = M.gridSlots(st.n).filter(k => pass < 2 ? !st.slots[k] : (!M.isFixed(st, k) && !occupied.has(k)));
    for (const k of cands) for (const f of M.SIDES) { const fit = fitRoom(st, rid, pid, k, f, occupied, { free: true }); if (fit) { const s = layRoomFit(st, rid, fit); M.maybeExpand(st); return s; } }
    if (st.n < st.maxN) { st.n += 2; pass--; continue; }
  }
  return null;
}
/** Lay corridor tiles from the doorway (from, side) to the far room's doorway for connector pid. */
function linkTo(st, from, side, rid, pid, occupied) {
  const d = doorOf(st, rid, pid); if (!d) return null;
  const goal = M.neighbour(d.key, d.side);           // the slot in front of the far doorway
  const start = M.neighbour(from, side);
  const ok = k => M.inGrid(k, st.n) && (!st.slots[k] || (!M.isFixed(st, k) && !occupied.has(k)));
  if (start === d.key) return [];                     // the two doorways already face each other
  if (!ok(start) || (!ok(goal) && goal !== start)) return null;
  const prev = new Map([[start, null]]), q = [start];
  while (q.length) { const k = q.shift(); if (k === goal) break; for (const s of M.SIDES) { const nb = M.neighbour(k, s); if (!prev.has(nb) && ok(nb)) { prev.set(nb, k); q.push(nb); } } }
  if (!prev.has(goal)) return null;
  const laid = [];
  for (let k = goal; k != null; k = prev.get(k)) { if (st.slots[k]) st.used = st.used.filter(x => x !== st.slots[k].code); M.place(st, k, laid.length % 2 ? "M2" : "M1", 0, { port: pid, portFrom: rid }); laid.push(k); }
  st.passages[pid] = { len: (st.passages[pid]?.len ?? 0) + laid.length };
  return laid;
}

/* ------------------------------------------------------------------ sigils, keys and secrets */
/** The heroes claim a sigil in room `rid`. Sigils are strictly sequential. Returns the sigil number or null. */
export function claimSigil(C, rid) {
  const next = C.sigils + 1; if (next > 20 || SIGILS[next] !== rid) return null;
  C.sigils = next; C.log.push({ t: "sigil", n: next, room: rid });
  return next;
}
export const nextSigilRoom = C => C.sigils >= 20 ? null : SIGILS[C.sigils + 1];
/** Keys from the B3 rack: twelve after sigil 5, the ebony key only after sigil 20. */
export function takeKeys(C) {
  if (C.sigils < 5) return [];
  const got = ["bronze", "blue", "red", "bone", "green", "silver", "glass", "iron", "gold", "yellow", "double", "emerald"].filter(k => !C.keys.includes(k));
  if (C.sigils >= 20 && !C.keys.includes("ebony")) got.push("ebony");
  C.keys.push(...got); return got;
}
export function findPort(C, pid) { if (!C.found.includes(pid)) C.found.push(pid); }
/** Alert, companion rules: 0-4. */
export const alertWord = a => ["Home locations", "Guarded", "Patrol", "Siege", "Lockdown"][Math.max(0, Math.min(4, a))];
export function alert(C, delta) { C.alert = Math.max(0, Math.min(4, C.alert + delta)); return C.alert; }

/** The room-graph distance from any room in `fromRooms` to `target`, through connectors that are open. */
export function routeTo(C, fromRooms, target, { searchable = true } = {}) {
  const prev = new Map(fromRooms.map(r => [r, null])), q = [...fromRooms];
  while (q.length) {
    const r = q.shift(); if (r === target) break;
    for (const pid of ROOMS[r].ports) { if (!portOpen(C, pid) && !(searchable && ['secret', 'locked'].includes(PORTS[pid].kind) && (!PORTS[pid].req?.sigil || C.sigils >= PORTS[pid].req.sigil) && (!PORTS[pid].req?.key || C.keys.includes(PORTS[pid].req.key)) && !PORTS[pid].req?.found)) continue; const o = otherEnd(pid, r); if (!prev.has(o)) { prev.set(o, { r, pid }); q.push(o); } }
  }
  if (!prev.has(target)) return null;
  const path = []; for (let x = target; prev.get(x); x = prev.get(x).r) path.unshift({ room: x, via: prev.get(x).pid, from: prev.get(x).r });
  return path;
}

/**
 * A connector's doorway is blocked: it faces a loose tile that does not join it, a room's wall, or the edge of a board
 * that cannot grow. The passage forces its way through (book: "keep previous route reachable using matching connector
 * IDs"): a loose tile turns to join, or is replaced by a crossing; a wall or the edge becomes a short tunnel, and the far
 * room is laid wherever there is space. Returns {turned|replaced|tunnel|grew} or null if nothing was needed.
 */
export function forcePassage(C, st, rid, pid, { occupied = new Set() } = {}) {
  const d = doorOf(st, rid, pid); if (!d || !portOpen(C, pid) || ['transition', 'portal'].includes(PORTS[pid].kind)) return null;
  const front = M.neighbour(d.key, d.side), back = M.OPP[d.side];
  if (!M.inGrid(front, st.n) && st.n < st.maxN) { st.n += 2; return { grew: st.n }; }
  if (M.inGrid(front, st.n) && !st.slots[front]) return null;                        // an ordinary door into darkness
  const frontRoom = st.slots[front] ? M.REG.TILES[st.slots[front].code]?.room : null;
  if (M.inGrid(front, st.n) && st.slots[front] && M.openSides(st, front).has(back) && (!frontRoom || frontRoom === otherEnd(pid, rid))) return null;   // already joined
  if (M.inGrid(front, st.n) && st.slots[front] && !M.isFixed(st, front) && !occupied.has(front)) {
    const was = st.slots[front].rot;
    for (let t = 1; t < 4; t++) { st.slots[front].rot = (was + t) % 4; if (M.openSides(st, front).has(back)) { st.slots[front].port = pid; st.slots[front].portFrom = rid; return { turned: front }; } }
    st.slots[front].rot = was;
    st.used = st.used.filter(x => x !== st.slots[front].code);
    M.place(st, front, "M1", 0, { port: pid, portFrom: rid });
    return { replaced: front };
  }
  // a wall or the edge: a short tunnel
  st.tunnels = st.tunnels ?? {};
  st.tunnels[pid] = true;
  const target = otherEnd(pid, rid);
  if (boardOf(target) === st.board && !st.rooms[target]) { placeAnywhere(st, target, pid, occupied); syncGates(C, st); }
  return { tunnel: pid, room: target };
}

/**
 * The heroes cannot reach a room they need (or any room at all): the maze bends a way back. One loose tile turned if a
 * single turn joins them up; otherwise a run of crossing tiles laid over loose tiles and darkness to one of the room's
 * open doorways. `rid` may be null for "the nearest room". Returns {turned}|{laid}|null.
 */
export function guideToRoom(C, st, from, rid = null, { occupied = new Set() } = {}) {
  const reach0 = M.reachable(st, from);
  const targets = new Set(rid ? (st.rooms[rid]?.slots ?? []) : Object.values(st.rooms).flatMap(r => r.slots));
  if (!targets.size || [...reach0].some(k => targets.has(k))) return null;
  for (const k of Object.keys(st.slots)) {
    if (M.isFixed(st, k) || M.isAnchored(st, k) || occupied.has(k)) continue;
    const was = st.slots[k].rot;
    for (let t = 1; t < 4; t++) { st.slots[k].rot = (was + t) % 4; if ([...M.reachable(st, from)].some(x => targets.has(x))) return { turned: k }; }
    st.slots[k].rot = was;
  }
  const convertible = k => M.inGrid(k, st.n) && (!st.slots[k] || (!M.isFixed(st, k) && !occupied.has(k) && !M.isAnchored(st, k)));
  const prev = new Map(), q = [];
  for (const k of reach0) { prev.set(k, null); q.push(k); }
  let found = null;
  while (q.length && !found) {
    const k = q.shift(), conv = !reach0.has(k);
    for (const s of M.SIDES) {
      const nb = M.neighbour(k, s); if (prev.has(nb)) continue;
      if (!conv && !M.openSides(st, k).has(s) && !(st.slots[k] && !M.isFixed(st, k) && !occupied.has(k))) continue;
      if (targets.has(nb)) { if (M.openSides(st, nb).has(M.OPP[s])) { prev.set(nb, k); found = nb; break; } continue; }
      if (!convertible(nb)) continue;
      prev.set(nb, k); q.push(nb);
    }
  }
  if (!found) return null;
  const laid = [];
  for (let k = prev.get(found); k != null; k = prev.get(k)) {
    if (reach0.has(k) && !st.slots[k]) break;
    if (reach0.has(k) && M.isFixed(st, k)) break;
    if (st.slots[k]) st.used = st.used.filter(x => x !== st.slots[k].code);
    M.place(st, k, laid.length % 2 ? "M2" : "M1", 0); laid.push(k);
    if (reach0.has(k)) break;
  }
  return { laid };
}

/**
 * The passage of connector pid has nowhere left to grow (the board is full of loose tiles): its far room is laid now,
 * over loose tiles nobody is standing on, at the end of the passage. Loose tiles it covers go back in the box.
 */
export function layDue(C, st, pid, { occupied = new Set() } = {}) {
  const p = PORTS[pid]; const ends = [p.a, p.b];
  const placedEnd = ends.find(r => st.rooms[r]); if (!placedEnd) return null;
  const target = otherEnd(pid, placedEnd);
  if (st.rooms[target] || boardOf(target) !== st.board) return null;
  const fronts = [];
  const d = doorOf(st, placedEnd, pid); if (d) fronts.push(d);
  for (const [k, s] of Object.entries(st.slots)) if (s.port === pid) for (const side of M.openSides(st, k)) fronts.push({ key: k, side });
  for (const f of fronts) {
    const at = M.neighbour(f.key, f.side);
    if (!M.inGrid(at, st.n) || (st.slots[at] && (M.isFixed(st, at) || occupied.has(at)))) continue;
    const fit = fitRoom(st, target, pid, at, M.OPP[f.side], occupied);
    if (fit) { const placed = layRoomFit(st, target, fit); syncGates(C, st); M.maybeExpand(st); st.log.push({ t: "due", room: target }); return { room: target, placed }; }
  }
  return null;
}

/** Last resort for a passage that cannot grow or reach its room: a short tunnel, and the far room laid where there is space. */
export function tunnelTo(C, st, pid, { occupied = new Set() } = {}) {
  const p = PORTS[pid], placedEnd = [p.a, p.b].find(r => st.rooms[r]); if (!placedEnd) return null;
  const target = otherEnd(pid, placedEnd); if (boardOf(target) !== st.board) return null;
  st.tunnels = st.tunnels ?? {}; st.tunnels[pid] = true;
  if (!st.rooms[target]) placeAnywhere(st, target, pid, occupied);
  syncGates(C, st);
  return st.rooms[target] ? { tunnel: pid, room: target } : null;
}

/**
 * Keeping it fair in play: for every open connector of a room the heroes can reach whose far room is on this board but
 * out of reach, bend a way to it (guideToRoom), or failing that make the connector a tunnel. Returns what it did.
 */
export function bridgeUnreachable(C, st, from, { occupied = new Set() } = {}) {
  const reach = M.reachable(st, from), done = [];
  const rooms = [...new Set([...reach].map(k => M.REG.TILES[st.slots[k]?.code]?.room).filter(Boolean))];
  for (const rid of rooms) for (const pid of ROOMS[rid].ports) {
    if (!portOpen(C, pid) || ["transition", "portal"].includes(PORTS[pid].kind) || st.tunnels?.[pid]) continue;
    const o = otherEnd(pid, rid); if (!st.rooms[o] || boardOf(o) !== st.board) continue;
    if (st.rooms[o].slots.some(k => M.reachable(st, from).has(k))) continue;
    const g = guideToRoom(C, st, from, o, { occupied });
    if (g) { done.push({ pid, room: o, guided: true }); continue; }
    st.tunnels = st.tunnels ?? {}; st.tunnels[pid] = true; done.push({ pid, room: o, tunnel: true });
  }
  return done;
}
