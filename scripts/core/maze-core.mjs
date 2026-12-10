/**
 * The Labyrinth of Oblivion's End, as pure data. No Foundry calls live here, so every rule can be tested in Node.
 *
 * Geometry (identical to the book and the printed Tile Kit)
 *  - A map tile is 6 x 6 squares. Every edge has one doorway: the middle two squares (2-4).
 *  - Two tiles connect only where BOTH touching edges are open (Law 4, the True Gate Rule).
 *  - Slots are keyed "r,c" with the Four Doors at "0,0". The board is n x n (3, 5, 7, ...) around it.
 *  - FIXED tiles never move: the centre, set-piece rooms (keystone) and water (Law 1). Anchored tiles hold for one move.
 *  - A TWIST turns one tile 90 degrees clockwise. A FOLD moves every unfixed slot of ONE ring one step round,
 *    clockwise or anticlockwise; the darkness of unrevealed slots moves too. Heroes ride their tile.
 *  - The grid grows one ring every time three more fixed tiles have been placed (module rule).
 */
/** Adventure registry: tiles, keystones, sections and the starting layout. Filled by the adventure's config module. */
export const REG = { TILES: {}, KEYSTONES: {}, SECTIONS: {}, UNIQUE: new Set(), START: [{ key: "0,0", code: "B", rot: 0 }], HUB: "0,0", FIXED_START: 1,
  sectionFor: s => "start", MARK_OF_SESSION: {}, CROSSINGS: ["C1", "C2"] };
const TILES = new Proxy({}, { get: (_, k) => REG.TILES[k], has: (_, k) => k in REG.TILES, ownKeys: () => Reflect.ownKeys(REG.TILES), getOwnPropertyDescriptor: (_, k) => Object.getOwnPropertyDescriptor(REG.TILES, k) });

export const SIDES = ["N", "E", "S", "W"];
export const OPP = { N: "S", S: "N", E: "W", W: "E" };
export const DELTA = { N: [-1, 0], S: [1, 0], E: [0, 1], W: [0, -1] };
export const SKY = ["Black", "Red", "Crimson", "Green"];
export const TILE = 6;            // squares per tile edge
export const DOOR = [2, 4];       // doorway span along an edge

export const key = (r, c) => `${r},${c}`;
export const parse = k => k.split(",").map(Number);
export const rotSide = (s, r) => SIDES[(SIDES.indexOf(s) + ((r % 4) + 4)) % 4];
export const unrotSide = (s, r) => SIDES[(SIDES.indexOf(s) - (r % 4) + 8) % 4];
export const ringOf = k => { const [r, c] = parse(k); return Math.max(Math.abs(r), Math.abs(c)); };
export const half = n => (n - 1) / 2;
export const inGrid = (k, n) => ringOf(k) <= half(n);

/** Slots of one ring, clockwise from its north-west corner. */
export function ringSlots(ring) {
  if (ring === 0) return [key(0, 0)];
  const out = [];
  for (let c = -ring; c <= ring; c++) out.push(key(-ring, c));
  for (let r = -ring + 1; r <= ring; r++) out.push(key(r, ring));
  for (let c = ring - 1; c >= -ring; c--) out.push(key(ring, c));
  for (let r = ring - 1; r > -ring; r--) out.push(key(r, -ring));
  return out;
}
export function gridSlots(n) {
  const out = [];
  for (let ring = 0; ring <= half(n); ring++) out.push(...ringSlots(ring));
  return out;
}
export function neighbour(k, side) { const [r, c] = parse(k), [dr, dc] = DELTA[side]; return key(r + dr, c + dc); }

/* ------------------------------------------------------------------ random */
export function makeRng(seed = Date.now()) {
  let s = (Number(seed) >>> 0) || 1;
  const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
  return { next, int: n => Math.floor(next() * n), pick: a => a[Math.floor(next() * a.length)], die: n => 1 + Math.floor(next() * n),
           get seed() { return s; } };
}

/* ------------------------------------------------------------------ set pieces */
/** Keystone set pieces by session. Offsets in the cluster's base orientation; the first tile is entered from its `entry` side. */
export const KEYSTONES = new Proxy({}, { get: (_, k) => REG.KEYSTONES[k] });
export const LAWS = {
  river: "The river knows downhill, even when gravity lies.",
  angle: "In green light, painted thresholds are unreliable. A thrown pebble or a stream of water will show you the real floor.",
  reflection: "A true reflection follows. An imitation leads.",
  bridge: "A true gate can be opened from either side, and has a place to arrive.",
};
/** Tiles that may be drawn as ordinary rooms, by section (Adaptive Adventuring 9.5: start, middle, end). */
export const SECTIONS = new Proxy({}, { get: (_, k) => REG.SECTIONS[k] });
export const sectionFor = session => REG.sectionFor(session);
const UNIQUE = { has: c => REG.UNIQUE.has(c) };

/* ------------------------------------------------------------------ state */
export function createState({ seed = Date.now(), maxN = 9, partySize = 5 } = {}) {
  const st = {
    version: 1, seed, rngState: seed, n: 3, maxN, partySize,
    slots: {}, used: [], fixedPlaced: 0, nextExpandAt: 3,
    sky: { colour: 3, changes: 0 }, pending: [], anchors: [],
    pressure: 0, marks: { river: false, angle: false, reflection: false, bridge: false },
    session: 1, keystone: { session: 1, placed: false, slots: [], entryKey: null, revealsSince: 0, reached: false },
    entryKey: key(0, 0), revealCount: 0, mazeChanges: 0, turn: 0, lw: {}, log: [], complete: false,
  };
  for (const t of REG.START) place(st, t.key, t.code, t.rot, t.extra ?? {});
  st.fixedPlaced = REG.FIXED_START;
  return st;
}
function rngOf(st) { const r = makeRng(st.rngState); return { ...r, save: () => { st.rngState = r.seed; } }; }

export function place(st, k, code, rot, extra = {}) {
  st.slots[k] = { code, rot: ((rot % 4) + 4) % 4, thresholds: {}, ...extra };
  if (UNIQUE.has(code) && !st.used.includes(code)) st.used.push(code);
  if (code.startsWith("LW")) st.lw[k] = { track: 0, gap: "S", shadow: 1 };
  return st.slots[k];
}
export const tileOf = (st, k) => st.slots[k] ? TILES[st.slots[k].code] : null;
export const isFixed = (st, k) => { const t = tileOf(st, k); return k === REG.HUB || !!t?.fixed || !!st.slots[k]?.fixed; };
export const isAnchored = (st, k) => st.anchors.includes(k);

/** Open sides of a placed tile in world directions, after thresholds. */
export function openSides(st, k) {
  const s = st.slots[k]; if (!s) return new Set();
  const t = TILES[s.code], out = new Set();
  for (const b of t.edges) out.add(rotSide(b, s.rot));
  for (const [b, th] of Object.entries(s.thresholds || {})) {
    const w = rotSide(b, s.rot);
    if (th.kind === "painted" || th.kind === "gate" || th.kind === "stair") out.delete(w);
    if (th.kind === "secret" && !th.faceDown) out.add(w);
  }
  return out;
}
export function connected(st, a, side) {
  const b = neighbour(a, side);
  return !!st.slots[b] && openSides(st, a).has(side) && openSides(st, b).has(OPP[side]);
}
/** Slots reachable from `from` through connected doorways. */
export function reachable(st, from) {
  const seen = new Set([from]), stack = [from];
  while (stack.length) {
    const k = stack.pop();
    for (const s of SIDES) { const nb = neighbour(k, s); if (!seen.has(nb) && connected(st, k, s)) { seen.add(nb); stack.push(nb); } }
  }
  return seen;
}
/** Shortest slot path from a to b through connected doorways (inclusive), or null. */
export function path(st, a, b, { allow = null } = {}) {
  const prev = new Map([[a, null]]), q = [a];
  while (q.length) {
    const k = q.shift(); if (k === b) break;
    for (const s of SIDES) {
      const nb = neighbour(k, s);
      if (prev.has(nb) || !connected(st, k, s)) continue;
      if (allow && nb !== b && !allow(nb)) continue;
      prev.set(nb, k); q.push(nb);
    }
  }
  if (!prev.has(b)) return null;
  const out = []; for (let k = b; k != null; k = prev.get(k)) out.unshift(k);
  return out;
}

/* ------------------------------------------------------------------ thresholds */
export function setThreshold(st, k, worldSide, kind, faceDown = true) {
  const s = st.slots[k]; if (!s) return;
  s.thresholds[unrotSide(worldSide, s.rot)] = { kind, faceDown };
}
export function thresholdAt(st, k, worldSide) {
  const s = st.slots[k]; if (!s) return null;
  return s.thresholds?.[unrotSide(worldSide, s.rot)] ?? null;
}
/** Flip one threshold. Returns its kind. True and Solid are simply removed. */
export function flipThreshold(st, k, worldSide) {
  const s = st.slots[k]; const b = unrotSide(worldSide, s.rot); const th = s.thresholds[b]; if (!th) return null;
  if (th.kind === "true" || th.kind === "solid") delete s.thresholds[b];
  else th.faceDown = false;
  return th.kind;
}
/** Face-down thresholds within `dist` slots of `from` (by grid distance). */
export function thresholdsNear(st, from, dist = 2) {
  const [r0, c0] = parse(from), out = [];
  for (const [k, s] of Object.entries(st.slots)) {
    const [r, c] = parse(k); if (Math.abs(r - r0) + Math.abs(c - c0) > dist) continue;
    for (const [b, th] of Object.entries(s.thresholds || {})) if (th.faceDown) out.push({ key: k, side: rotSide(b, s.rot), kind: th.kind });
  }
  return out;
}

/* ------------------------------------------------------------------ growth */
export function maybeExpand(st) {
  const grew = [];
  while (st.fixedPlaced >= st.nextExpandAt && st.n < st.maxN) {
    st.n += 2; st.nextExpandAt += 3; grew.push(st.n);
    st.log.push({ t: "expand", n: st.n });
  }
  return grew;
}

/* ------------------------------------------------------------------ revealing */
/** Rotations of `code` that put a doorway on world side `need`. */
export function rotationsFacing(code, need) {
  const out = []; for (let r = 0; r < 4; r++) if (TILES[code].edges.split("").some(e => rotSide(e, r) === need)) out.push(r);
  return out;
}
export function keystoneDue(st, rng) {
  const ks = st.keystone; if (ks.placed || st.session > 5) return false;
  if (st.session === 1 && st.revealCount < 1) return false;
  const n = ks.revealsSince, push = st.pressure >= 3 ? 1 : 0;
  if (n + push < 2) return false;
  const p = Math.min(1, (n + push - 1) / 3);
  return rng.next() < p;
}

/** Try to lay a keystone cluster with its entry tile at `at`, entered from world side `from` (the side facing the party). */
export function layCluster(st, session, at, from, { occupied = new Set(), clear = false } = {}) {
  const def = KEYSTONES[session]; if (!def) return null;
  // The cluster turns so its entry side faces the party.
  const q = (SIDES.indexOf(from) - SIDES.indexOf(def.entry) + 4) % 4;
  const [ar, ac] = parse(at);
  const turn = (dr, dc) => { let r = dr, c = dc; for (let i = 0; i < q; i++) [r, c] = [c, -r]; return [r, c]; };
  const all = [...def.tiles, ...(def.attach || [])].map(t => { const [dr, dc] = turn(t.dr, t.dc); return { ...t, k: key(ar + dr, ac + dc) }; });
  const core = all.slice(0, def.tiles.length);
  for (const t of all) {
    const optional = !core.includes(t);
    if (!inGrid(t.k, st.n)) { if (optional) { t.skip = true; continue; } return null; }
    const there = st.slots[t.k];
    if (there && t.k !== at) {
      const removable = clear && !isFixed(st, t.k) && !occupied.has(t.k) && !st.anchors.includes(t.k);
      if (optional && !removable) { t.skip = true; continue; }
      if (!removable) return null;
    }
  }
  const placed = [];
  for (const t of all) {
    if (t.skip) continue;
    if (st.slots[t.k] && t.k !== at) { const c = st.slots[t.k].code; st.used = st.used.filter(x => x !== c); }
    place(st, t.k, t.code, q, { keystone: session });
    if (TILES[t.code].fixed) st.fixedPlaced++;
    placed.push(t.k);
  }
  for (const th of def.thresholds || []) {
    const [dr, dc] = turn(th.dr, th.dc), k = key(ar + dr, ac + dc);
    if (st.slots[k]) setThreshold(st, k, rotSide(th.side, q), th.kind, true);
  }
  st.keystone = { session, placed: true, slots: placed.filter(k => core.some(c => c.k === k)), entryKey: at, revealsSince: 0, reached: false };
  return placed;
}

/**
 * The party opens the doorway on world side `side` of slot `from`. Lays what lies beyond and returns a report:
 * {kind:'room'|'keystone'|'boundary', key, code, placed:[], grew:[]}. The caller supplies occupied slots (tokens).
 */
export function reveal(st, from, side, { occupied = new Set() } = {}) {
  const rng = rngOf(st);
  const at = neighbour(from, side), facing = OPP[side];
  if (!inGrid(at, st.n)) {
    const roll = rng.die(6); rng.save();
    const imitation = !st.marks.reflection && roll <= 2;
    return { kind: "boundary", key: at, imitation, known: st.marks.reflection };
  }
  if (st.slots[at]) return { kind: "occupied", key: at };
  st.revealCount++;
  const report = { kind: "room", key: at, placed: [], grew: [] };
  let laid = null;
  if (keystoneDue(st, rng)) {
    laid = layCluster(st, st.session, at, facing, { occupied });
    while (!laid && st.n < st.maxN) { st.n += 2; st.nextExpandAt = Math.max(st.nextExpandAt, st.fixedPlaced + 3); report.grew.push(st.n); laid = layCluster(st, st.session, at, facing, { occupied }); }
    // Too close to the edge: the keystone waits for a better doorway, unless the party has searched a long time.
    if (!laid && st.keystone.revealsSince >= 10) laid = layCluster(st, st.session, at, facing, { occupied, clear: true });
  }
  if (laid) {
    report.kind = "keystone"; report.placed = laid; report.code = st.slots[at].code; report.session = st.session;
  } else {
    st.keystone.revealsSince++;
    const sec = SECTIONS[sectionFor(st.session)];
    const specials = sec.specials.filter(c => !st.used.includes(c));
    const useSpecial = specials.length && rng.next() < 0.3;
    let code = useSpecial ? rng.pick(specials) : rng.pick(sec.corridors);
    let rots = rotationsFacing(code, facing);
    // Prefer orientations that keep exploring (more than one doorway), unless it is a dead end by design.
    const lively = rots.filter(r => TILES[code].edges.length === 1 || TILES[code].edges.split("").map(e => rotSide(e, r)).some(e => e !== facing));
    const rot = rng.pick(lively.length ? lively : rots);
    place(st, at, code, rot);
    if (TILES[code].fixed) st.fixedPlaced++;
    // Painted thresholds and secret passages scatter once the Angle Law is in play (sessions 2+).
    if (st.session >= 2 && !TILES[code].fixed && rng.next() < 0.25) {
      const open = [...openSides(st, at)].filter(s => s !== facing);
      const closed = SIDES.filter(s => !openSides(st, at).has(s));
      const roll = rng.next();
      if (roll < 0.45 && open.length) setThreshold(st, at, rng.pick(open), "true");
      else if (roll < 0.8 && open.length) setThreshold(st, at, rng.pick(open), "painted");
      else if (closed.length) setThreshold(st, at, rng.pick(closed), rng.next() < 0.6 ? "secret" : "solid");
    }
    report.code = code; report.placed = [at];
  }
  report.grew.push(...maybeExpand(st));
  rng.save();
  st.log.push({ t: "reveal", key: at, code: st.slots[at]?.code, kind: report.kind });
  return report;
}

/* ------------------------------------------------------------------ the sky */
/** Roll the sky die. Returns {roll, changed, colour, marker}. */
export function rollSky(st, { forced = false } = {}) {
  const rng = rngOf(st);
  const roll = rng.die(6), need = st.pressure >= 2 ? 4 : 5;
  const out = { roll, changed: forced || roll >= need, colour: st.sky.colour, marker: null };
  if (out.changed) {
    st.sky.colour = (st.sky.colour + 1) % 4; st.sky.changes++; out.colour = st.sky.colour;
    if (st.sky.changes === 1) {
      // Tile Kit: a d8 for the direction from the Four Doors (1 = north, clockwise) and a d4 for the distance,
      // stopping at the edge of the board.
      const DIRS = [[-1, 0], [-1, 1], [0, 1], [1, 1], [1, 0], [1, -1], [0, -1], [-1, -1]];
      const [dr, dc] = DIRS[rng.die(8) - 1], dist = Math.min(rng.die(4), half(st.n));
      const k = key(dr * dist, dc * dist);
      out.marker = { type: "twist", key: k, holds: isFixed(st, k) || !st.slots[k] };
      if (!out.marker.holds) st.pending.push(out.marker);
    } else {
      let ring = rng.die(4); while (ring > half(st.n)) ring = rng.die(4);   // d4, re-rolling anything beyond the outer ring
      const cw = st.sky.colour === 1 || st.sky.colour === 2;
      out.marker = { type: "fold", ring, cw };
      st.pending.push(out.marker); st.sky.changes = 0;
    }
  }
  rng.save();
  return out;
}

/* ------------------------------------------------------------------ moving the maze */
/** Turn a tile 90 degrees clockwise. Returns {moved:{k:{k, turn:1}}} or null. */
export function twist(st, k) {
  if (!st.slots[k] || isFixed(st, k) || isAnchored(st, k)) return null;
  st.slots[k].rot = (st.slots[k].rot + 1) % 4;
  if (st.lw[k]) {} // living walls are fixed rooms; never twisted
  return { type: "twist", moves: [{ from: k, to: k, turn: 1 }] };
}
/** Turn one ring one step. Every unfixed, unanchored slot (revealed or dark) moves; fixed slots are skipped. */
export function fold(st, ring, cw = true) {
  const slots = ringSlots(ring).filter(k => !isFixed(st, k) && !isAnchored(st, k));
  if (slots.length < 2) return null;
  const order = cw ? slots : [...slots].reverse();
  const vals = order.map(k => st.slots[k] ?? null);
  const moves = [];
  for (let i = 0; i < order.length; i++) {
    const to = order[(i + 1) % order.length];
    if (vals[i]) moves.push({ from: order[i], to, turn: 0 });
  }
  for (const k of order) delete st.slots[k];
  order.forEach((k, i) => { const v = vals[(i - 1 + order.length) % order.length]; if (v) st.slots[k] = v; });
  return { type: "fold", ring, cw, moves };
}
/** Resolve every pending marker at the start of a meaningful turn. Returns the list of applied movements. */
export function resolvePending(st) {
  const applied = [];
  for (const m of st.pending) {
    const r = m.type === "twist" ? twist(st, m.key) : fold(st, m.ring, m.cw);
    if (r) { applied.push(r); st.mazeChanges++; }
    else applied.push({ type: m.type, held: true, key: m.key, ring: m.ring });
  }
  st.pending = []; st.anchors = [];
  // the Living Walls slide every turn
  for (const v of Object.values(st.lw)) { v.track = v.shadow; v.gap = v.gap === "S" ? "N" : "S"; v.shadow = (v.shadow + 1) % 3; }
  st.turn++;
  return applied;
}
/** A successful navigation check may turn one unfixed tile beside the party (Find the Hinge). */
export function hinge(st, k, cw = true) {
  if (!st.slots[k] || isFixed(st, k)) return false;
  st.slots[k].rot = (st.slots[k].rot + (cw ? 1 : 3)) % 4; return true;
}

/* ------------------------------------------------------------------ walls */
const rotPt = (x, y, r) => { for (let i = 0; i < r; i++) [x, y] = [TILE - y, x]; return [x, y]; };
export const origin = (st, k, pad = 6) => { const [r, c] = parse(k), K = half(st.maxN); return [pad + (c + K) * TILE, pad + (r + K) * TILE]; };
function doorSeg(ox, oy, side) {
  const [a, b] = DOOR;
  if (side === "N") return [ox + a, oy, ox + b, oy];
  if (side === "S") return [ox + a, oy + TILE, ox + b, oy + TILE];
  if (side === "W") return [ox, oy + a, ox, oy + b];
  return [ox + TILE, oy + a, ox + TILE, oy + b];
}
/**
 * Every wall the board needs, in squares: [{c:[x1,y1,x2,y2], kind:'solid'|'chasm'|'door'|'secret'|'painted'|'bar', ...}]
 * Doors carry what opening them means: {reveal:k} into darkness, {boundary:true} at the edge of the grid.
 */
export function walls(st, pad = 6) {
  const out = [];
  for (const [k, s] of Object.entries(st.slots)) {
    const t = TILES[s.code], [ox, oy] = origin(st, k, pad);
    for (const [x1, y1, x2, y2, kind] of t.walls) {
      const [a, b] = rotPt(x1, y1, s.rot), [c, d] = rotPt(x2, y2, s.rot);
      out.push({ c: [ox + a, oy + b, ox + c, oy + d], kind, slot: k });
    }
    const open = openSides(st, k);
    for (const side of SIDES) {
      const th = thresholdAt(st, k, side), nb = neighbour(k, side), seg = doorSeg(ox, oy, side);
      const baseOpen = t.edges.split("").map(e => rotSide(e, s.rot)).includes(side);
      if (th?.kind === "stair") { out.push({ c: seg, kind: "door", slot: k, side, port: th.port, stair: true }); continue; }
      if (th?.kind === "gate") { out.push({ c: seg, kind: "gated", slot: k, side, port: th.port, gate: th.gate }); continue; }
      if (th?.kind === "painted") { out.push({ c: seg, kind: th.faceDown ? "painted" : "solid", slot: k, side }); continue; }
      if (th?.kind === "secret" && th.faceDown && !baseOpen) { out.push({ c: seg, kind: "secret", slot: k, side }); continue; }
      if (!open.has(side)) continue;
      if (st.slots[nb]) {
        if (!openSides(st, nb).has(OPP[side])) out.push({ c: seg, kind: "solid", slot: k, side });
        // painted on the neighbour's side is drawn by the neighbour; a connection needs no wall
      } else if (inGrid(nb, st.n)) out.push({ c: seg, kind: "door", slot: k, side, reveal: nb });
      else out.push({ c: seg, kind: "door", slot: k, side, boundary: true });
    }
    // Living Walls: a wall bar on its track, with a one-square gap at one end
    const lw = st.lw[k];
    if (lw) {
      const x = [1.7, 3.0, 4.3][lw.track], y1 = lw.gap === "N" ? 1.8 : 0.8, y2 = lw.gap === "N" ? 5.2 : 4.2;
      const [a, b] = rotPt(x, y1, s.rot), [c, d] = rotPt(x, y2, s.rot);
      out.push({ c: [ox + a, oy + b, ox + c, oy + d], kind: "bar", slot: k });
    }
  }
  // the same doorway seen from both tiles produces one door, not two
  // (a doorway beats a plain wall when both tiles draw the same segment)
  const best = new Map(), rank = w => w.kind === "solid" ? 0 : 1;
  for (const w of out) {
    const a = w.c.map(v => Math.round(v * 100)), id = a.join(":"), id2 = [a[2], a[3], a[0], a[1]].join(":");
    const k = best.has(id2) ? id2 : id, have = best.get(k);
    if (!have || rank(w) > rank(have)) best.set(k, w);
  }
  return [...best.values()];
}

/** Where a point (in squares) lies on the board: its slot key, or null. */
export function slotAt(st, x, y, pad = 6) {
  const K = half(st.maxN), c = Math.floor((x - pad) / TILE) - K, r = Math.floor((y - pad) / TILE) - K;
  return inGrid(key(r, c), st.maxN) ? key(r, c) : null;
}
/** Where a point travels when its tile moves: same place on the destination tile, turned if the tile turned. */
export function carryPoint(st, x, y, move, pad = 6) {
  const [fx, fy] = origin(st, move.from, pad), [tx, ty] = origin(st, move.to, pad);
  let lx = x - fx, ly = y - fy;
  for (let i = 0; i < (move.turn || 0); i++) [lx, ly] = [TILE - ly, lx];
  return [tx + lx, ty + ly];
}

/* ------------------------------------------------------------------ progress */
export const MARK_OF_SESSION = new Proxy({}, { get: (_, k) => REG.MARK_OF_SESSION[k] });
/** The keystone task is settled: outcome 'success' | 'hard' | 'missed'. Earns the mark and opens the next session. */
export function settleKeystone(st, outcome) {
  const s = st.session, mark = MARK_OF_SESSION[s];
  if (mark) st.marks[mark] = true;               // the book never takes a mark away; a missed task still teaches
  st.keystone.outcome = outcome;
  st.entryKey = st.keystone.entryKey ?? st.entryKey;
  st.log.push({ t: "keystone", session: s, outcome });
  if (s >= 5) { st.complete = true; return { session: s, mark, complete: true }; }
  st.session = s + 1;
  st.keystone = { session: s + 1, placed: false, slots: [], entryKey: null, revealsSince: 0, reached: false };
  return { session: s, mark, next: s + 1 };
}

/**
 * The maze relents (book, Chapter 2 and the Tile Kit's "Keeping It Fair"): after the party has been stuck for two
 * meaningful turns, turn one tile in their favour. Prefers a turn that opens a way into darkness; otherwise one that
 * connects a new room. Returns {key, rot} or null.
 */
export function relent(st, from) {
  const reach = reachable(st, from);
  const darkDoors = () => walls(st).filter(w => w.kind === "door" && w.reveal && reachable(st, from).has(w.slot)).length;
  if (darkDoors()) return null;
  const candidates = new Set();
  for (const k of reach) { candidates.add(k); for (const s of SIDES) candidates.add(neighbour(k, s)); }
  const tries = [...candidates].filter(k => st.slots[k] && !isFixed(st, k));
  for (const pass of ["dark", "room"]) {
    for (const k of tries) {
      const was = st.slots[k].rot;
      for (let t = 1; t < 4; t++) {
        st.slots[k].rot = (was + t) % 4;
        const ok = pass === "dark" ? darkDoors() > 0 : reachable(st, from).size > reach.size;
        if (ok) { st.log.push({ t: "relent", key: k }); return { key: k, rot: st.slots[k].rot }; }
      }
      st.slots[k].rot = was;
    }
  }
  if (st.n < st.maxN) { st.n += 2; st.log.push({ t: "expand", n: st.n, relent: true }); return { grew: st.n }; }
  // Last of all, a painted wall flakes away: a secret passage, already found, from a reachable room into darkness.
  for (const k of reach) for (const s of SIDES) {
    const nb = neighbour(k, s);
    if (st.slots[nb] || !inGrid(nb, st.n) || openSides(st, k).has(s)) continue;
    const th = thresholdAt(st, k, s);
    if (th?.kind === "painted") { th.faceDown = false; th.kind = "true"; delete st.slots[k].thresholds[unrotSide(s, st.slots[k].rot)]; }
    else setThreshold(st, k, s, "secret", false);
    if (openSides(st, k).has(s)) { st.log.push({ t: "relent", key: k, secret: s }); return { key: k, secret: s }; }
  }
  return null;
}

/* ------------------------------------------------------------------ keeping the keystone in reach (v2 rules) */
/**
 * The keystone is overdue: it has not appeared and the heroes can reach no doorway into darkness (the board is full,
 * or every dark slot is walled off). The maze makes room: the set piece is laid over ordinary tiles next to the
 * heroes' reachable rooms, turned to face them. Cleared tiles go back in the box. Returns the layCluster result or null.
 */
export function overdueKeystone(st, from, { occupied = new Set() } = {}) {
  if (st.keystone.placed || st.session > 5) return null;
  const reach = reachable(st, from);
  const tries = [];
  for (const k of reach) for (const s of SIDES) {
    if (!openSides(st, k).has(s)) continue;              // only through a doorway the heroes can walk out of
    const at = neighbour(k, s);
    if (!inGrid(at, st.n) || reach.has(at)) continue;
    if (st.slots[at] && (isFixed(st, at) || occupied.has(at) || st.anchors.includes(at))) continue;
    tries.push({ at, from: OPP[s] });
  }
  for (const clear of [false, true]) for (const t of tries) {
    if (st.slots[t.at] && !clear) continue;
    const prev = st.slots[t.at];
    if (prev) { st.used = st.used.filter(x => x !== prev.code); delete st.slots[t.at]; }
    const laid = layCluster(st, st.session, t.at, t.from, { occupied, clear });
    if (laid) { st.log.push({ t: "overdue", key: t.at }); maybeExpand(st); return laid; }
    if (prev) { st.slots[t.at] = prev; if (!st.used.includes(prev.code) && REG.UNIQUE.has(prev.code)) st.used.push(prev.code); }
  }
  return null;
}
/**
 * The keystone is on the table but the heroes cannot reach it. First try one turn of one unfixed tile that opens a way;
 * otherwise lay a straight run of crossings (four-way corridor tiles) over ordinary tiles from the heroes' reachable
 * rooms to the keystone's entry doorway. Returns {turned:k} | {laid:[k...]} | null.
 */
export function guideToKeystone(st, from, { occupied = new Set(), crossings = REG.CROSSINGS } = {}) {
  if (!st.keystone.placed) return null;
  const goal = st.keystone.entryKey;
  if (path(st, from, goal)) return null;
  const reachSet = () => reachable(st, from);
  // 1. one tile turned
  const reach0 = reachSet();
  const cands = Object.keys(st.slots).filter(k => !isFixed(st, k) && !isAnchored(st, k));
  for (const k of cands) {
    const was = st.slots[k].rot;
    for (let t = 1; t < 4; t++) { st.slots[k].rot = (was + t) % 4; if (path(st, from, goal)) { st.log.push({ t: "guide", key: k }); return { turned: k, rot: st.slots[k].rot }; } }
    st.slots[k].rot = was;
  }
  // 2. a run of crossings: BFS over grid slots. Start at any reachable slot; step to a neighbour if the current slot is
  //    open that way (or is itself being converted). Intermediate slots must be unfixed and unoccupied (or empty).
  //    The goal is entered only through one of its open sides.
  const convertible = k => inGrid(k, st.n) && (!st.slots[k] || (!isFixed(st, k) && !occupied.has(k) && !isAnchored(st, k)));
  const prev = new Map(), q = [];
  for (const k of reach0) { prev.set(k, null); q.push(k); }
  let found = null;
  while (q.length && !found) {
    const k = q.shift();
    const converted = !reach0.has(k);   // a slot we will turn into a crossing (open on all sides)
    for (const s of SIDES) {
      const nb = neighbour(k, s);
      if (prev.has(nb)) continue;
      if (!converted && !openSides(st, k).has(s) && !(st.slots[k] && !isFixed(st, k) && !occupied.has(k))) continue;
      if (nb === goal) { if (openSides(st, nb).has(OPP[s])) { prev.set(nb, k); found = nb; break; } continue; }
      if (!convertible(nb)) continue;
      prev.set(nb, k); q.push(nb);
    }
  }
  if (!found) return null;
  const laid = [];
  for (let k = prev.get(found); k != null; k = prev.get(k)) {
    if (reach0.has(k) && openSides(st, k).has(SIDES.find(s => neighbour(k, s) === (laid[laid.length - 1] ?? found)))) break;
    const old = st.slots[k]; if (old) st.used = st.used.filter(x => x !== old.code);
    place(st, k, crossings[laid.length % crossings.length], 0); laid.push(k);
    if (reach0.has(k)) break;
  }
  st.log.push({ t: "guide", laid });
  return { laid };
}
/**
 * Last resort: the keystone is walled in (by fixed tiles or the edge of the board) and no run of crossings can reach
 * it. Lift the whole cluster and lay it again through a doorway the heroes can walk out of. Returns the new slots or null.
 */
export function relocateKeystone(st, from, { occupied = new Set() } = {}) {
  if (!st.keystone.placed || st.keystone.reached) return null;
  const old = Object.keys(st.slots).filter(k => st.slots[k].keystone === st.session);
  const saved = old.map(k => [k, st.slots[k]]);
  for (const k of old) delete st.slots[k];
  const prevFixed = st.fixedPlaced;
  st.fixedPlaced -= old.filter(k => true).length;          // they will be counted again when re-laid
  st.keystone = { ...st.keystone, placed: false };
  const laid = overdueKeystone(st, from, { occupied });
  if (!laid) { for (const [k, v] of saved) st.slots[k] = v; st.fixedPlaced = prevFixed; st.keystone.placed = true; return null; }
  st.fixedPlaced = Math.max(st.fixedPlaced, prevFixed);   // never shrink the growth count
  st.log.push({ t: "relocate", from: old, to: laid });
  return laid;
}
