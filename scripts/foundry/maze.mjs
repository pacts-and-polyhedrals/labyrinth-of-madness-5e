/**
 * Labyrinth of Madness on the table, run by the module (companion, Chapter 2): doors and passages, rooms appearing with
 * their creatures and a private card for the DM, gates, sigils, keys, travel between boards, the meaningful turn, the sky
 * and the hunters.
 */
import { MID, PAD, G, setting, tier, tierDC } from "../config.mjs";
import * as M from "../core/maze-core.mjs";
import * as L from "../core/lom-core.mjs";
import * as H from "../core/lom-roamers.mjs";
import { registerHandler, requireGM, isLeader, request } from "./net.mjs";
import { loadC, saveC, sceneOf, boardOfScene, draw, ensureScene, placeParty, partySlots, occupiedSlots, slotOfToken, slotCentre, spots, roomOf, sq } from "./board.mjs";
import { tokensFor } from "./monsters.mjs";
import { requestRoll } from "./checks.mjs";
import { whisper, announce, btn, esc, link, links, partyTokens, isHero, partyActors, sleep } from "./util.mjs";

const TIER = ["I", "II", "III", "IV"];
let SPAWNS = null;
const spawns = async () => SPAWNS ??= await (await fetch(`modules/${MID}/data/spawns.json`)).json();
const curBoard = C => C.board;
const heroIds = scene => partyTokens(scene).map(t => t.actor?.id).filter(Boolean);
async function withC(fn) { const C = loadC(); if (!C) throw new Error("Begin the labyrinth first (Labyrinth Panel)."); const out = await fn(C); await saveC(C); return out; }
const gateWord = p => { const q = p.req || {}; return q.sigil ? `sigil ${q.sigil}` : q.key ? `the ${q.key} key` : p.kind === "secret" || q.found ? "a search" : p.kind === "locked" ? "a lock" : ""; };

/* ------------------------------------------------------------------ cards */
async function roomCard(C, st, rid, scene, { appeared = true } = {}) {
  const r = L.ROOMS[rid], t = tier(), Lk = await links();
  let body = `<p class="loe-cat">${esc(r.type)} · ${r.w} × ${r.h} squares · source pp. ${esc(r.pages)} · Tier ${TIER[t - 1]}</p>`;
  body += `<p class="loe-link">${link(Lk.rooms?.[rid], `Room entry: ${rid} ${r.title}`)}</p>`;
  body += `<p><strong>Tier ${TIER[t - 1]}:</strong> ${esc(r.tiers[t - 1])}</p>`;
  body += `<p class="small">${esc(r.rules.slice(0, 420))}${r.rules.length > 420 ? "…" : ""}</p>`;
  if (r.sigils.length) body += `<p><strong>Sigil${r.sigils.length > 1 ? "s" : ""} here:</strong> ${r.sigils.join(", ")} (next to claim: ${C.sigils + 1}).</p>`;
  const cons = r.ports.map(pid => { const p = L.PORTS[pid], o = L.otherEnd(pid, rid), open = L.portOpen(C, pid);
    return `<li><strong>${pid}</strong> → ${o}: ${esc(p.text)}${open ? "" : ` <em>(shut: ${esc(gateWord(p))})</em>`}</li>`; }).join("");
  body += `<h4>Connectors</h4><ul class="loe-notes">${cons}</ul>`;
  let ids = [];
  if (appeared) {
    const list = (await spawns())[rid]?.[t - 1] ?? [];
    if (list.length) {
      if (setting("autoSpawn")) ids = await spawnRoom(C, st, scene, rid, list);
      body += `<p><strong>Creatures:</strong> ${esc(list.map(s => `${s.count} × ${s.name}${s.profile ? ` (P${s.profile})` : ""}`).join(", "))}${ids.length ? " — placed" + (setting("spawnHidden") ? ", hidden" : "") + "." : "."}</p>`;
      body += `<div class="loe-row">${ids.length ? btn("Reveal them", "lom.reveal", { ids, board: st.board }) + btn("Remove them", "lom.remove", { ids, board: st.board }) : btn("Place them", "lom.spawn", { rid })}</div>`;
      if (C.alert >= 2 && ["A2", "A3"].includes(rid)) body += `<p class="small">Alert ${C.alert}: the guard contingent may have moved on (Chapter 1); never duplicate it.</p>`;
    }
  }
  const secrets = r.ports.filter(pid => ["secret", "locked"].includes(L.PORTS[pid].kind) && !C.found.includes(pid));
  const row = [];
  if (r.sigils.includes(C.sigils + 1)) row.push(btn(`Claim sigil ${C.sigils + 1}`, "lom.sigil", { rid }));
  if (rid === "B3" && C.sigils >= 5) row.push(btn("Take the keys from the rack", "lom.keys"));
  if (secrets.length) row.push(...secrets.map(pid => btn(`Found ${pid} (${L.PORTS[pid].kind})`, "lom.found", { pid })));
  if (r.keystone && !C.keystones[rid]) row.push(btn("Certify the keystone", "lom.keystone", { rid, ok: true }), btn("Keystone failed", "lom.keystone", { rid, ok: false }));
  row.push(btn("Alert +1", "lom.alert", { delta: 1 }), btn("Alert −1", "lom.alert", { delta: -1 }));
  body += `<div class="loe-row">${row.join("")}</div>`;
  await whisper(`${appeared ? "A room appears" : "The heroes enter"}: ${rid} ${r.title}`, body, { kind: "room" });
}
async function spawnRoom(C, st, scene, rid, list) {
  const made = [], k = st.rooms[rid]?.slots?.[0]; if (!k) return [];
  let n = 0;
  for (const s of list) {
    const pts = spots(st, st.rooms[rid].slots[n % st.rooms[rid].slots.length], s.count, 2 + n);
    made.push(...await tokensFor(s.name, s.profile, pts, { hidden: !!setting("spawnHidden"), flags: { generated: true, room: rid } })); n++;
  }
  if (!made.length) return [];
  return (await scene.createEmbeddedDocuments("Token", made)).map(d => d.id);
}

/* ------------------------------------------------------------------ doors */
export async function onDoorOpened(wall) {
  const scene = wall.parent, board = boardOfScene(scene); if (!board) return;
  const C = loadC(); if (!C) return; const st = C.boards[board]; if (!st) return;
  const slot = wall.getFlag(MID, "slot"), side = wall.getFlag(MID, "side"), kind = wall.getFlag(MID, "kind");
  if (kind === "gated") return;
  const rep = L.reveal(C, st, slot, side, { occupied: occupiedSlots(st, scene) });
  if (rep.kind === "gated") { await whisper("Shut", `<p>${esc(rep.port)} is shut until ${esc(gateWord(L.PORTS[rep.port]))}.</p>`); await saveC(C); return draw(C, board); }
  if (rep.kind === "transition") {
    await wall.update({ ds: CONST.WALL_DOOR_STATES.CLOSED });
    await saveC(C);
    return whisper(`A way to ${L.BOARDS[rep.board].title.split(":")[0]}`, `<p>${esc(L.PORTS[rep.port].text)}: ${esc(rep.port)} leads to ${esc(rep.room)} (${esc(L.ROOMS[rep.room].title)}).</p>${btn(`Take the party to ${rep.room}`, "lom.travel", { board: rep.board, room: rep.room, port: rep.port })}`);
  }
  if (rep.kind === "portal") {
    await saveC(C); await draw(C, board);
    const r = rep.room;
    await whisper(`Portal: ${rep.port}`, `<p>${esc(L.PORTS[rep.port].text)}. The far room, ${esc(r)} (${esc(L.ROOMS[r].title)}), ${L.boardOf(r) === board ? "is now on this board" : "is on another board"}.</p>${btn(`Move the party to ${r}`, "lom.travel", { board: L.boardOf(r), room: r, port: rep.port })}`);
    if (rep.placed) await roomCard(C, st, r, scene);
    return;
  }
  if (["occupied", "boundary"].includes(rep.kind)) { await saveC(C); return draw(C, board); }
  await saveC(C); await draw(C, board);
  if (rep.kind === "room") { await roomCard(C, st, rep.room, scene); await saveC(C); }
  if (rep.kind === "corridor" && rep.content) await whisper(`A passage${rep.port ? ` (${rep.port})` : ""}: ${rep.content.name}`, `<p>${esc(rep.content.text)}</p>${rep.content.name === "Patrol" ? `<p class="small">Use the area’s unused roster; if it is spent, only tracks.</p>` : ""}`);
  if (rep.kind === "link") await announce("The passage joins up", `<p>Ahead, the passage meets a room the heroes have seen before.</p>`);
  if (rep.grew?.length) await announce("The labyrinth grows", `<p>Somewhere in the dark the walls step back. This part of the maze is now ${st.n} by ${st.n}.</p>`);
}
/** A hero walks into a room for the first time: the room's card again, with its actions. */
export async function onHeroMove(tokenDoc) {
  const scene = tokenDoc.parent, board = boardOfScene(scene); if (!board || !isHero(tokenDoc)) return;
  const C = loadC(); const st = C?.boards[board]; if (!st) return;
  const rid = roomOf(st, slotOfToken(st, tokenDoc)); if (!rid || C.visited.includes(rid)) return;
  C.visited.push(rid); await saveC(C);
  await roomCard(C, st, rid, scene, { appeared: false });
}

/* ------------------------------------------------------------------ travel between boards */
async function travel({ board, room, port }) {
  const C = loadC();
  const fresh = !C.boards[board];
  const st = L.openBoard(C, board, { startRoom: room });
  if (!st.rooms[room]) L.placeAnywhere(st, room, port);
  L.syncGates(C, st);
  st.roamer ??= H.createRoamer(st, board, C.alert, M.makeRng(Date.now()));
  C.board = board; await saveC(C);
  await ensureScene(board); await draw(C, board);
  await placeParty(C, board, room);
  await sceneOf(board).activate();
  if (fresh) await roomCard(C, st, room, sceneOf(board));
}

/* ------------------------------------------------------------------ the meaningful turn */
async function keepFair(C, st, scene) {
  const party = partySlots(st, scene), from = party[0] ?? st.entryKey, occ = occupiedSlots(st, scene), said = [];
  const reachRooms = new Set([...M.reachable(st, from)].map(k => roomOf(st, k)).filter(Boolean));
  if (!reachRooms.size) { st.lost = (st.lost ?? 0) + 1; if (st.lost >= 2) { const g = L.guideToRoom(C, st, from, null, { occupied: occ }); st.lost = 0; if (g) said.push("A way back to a room opens."); } } else st.lost = 0;
  const dark = L.walls(C, st, PAD).some(w => w.kind === "door" && (w.reveal || w.transition || w.portal) && M.reachable(st, from).has(w.slot));
  st.stuck = dark ? 0 : (st.stuck ?? 0) + 1;
  if (st.stuck >= 2) {
    const b = L.bridgeUnreachable(C, st, from, { occupied: occ });
    for (const x of b) said.push(x.tunnel ? `${x.pid} becomes a short tunnel to ${x.room}.` : `A run of passages now leads to ${x.room} (${x.pid}).`);
    if (!b.length) { const r = M.relent(st, from); if (r) said.push("The maze relents: a way opens."); }
    st.stuck = 0;
  }
  if (said.length) { await saveC(C); await draw(C, st.board); await whisper("Keeping it fair", `<ul>${said.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`); }
}
async function startTurn() {
  const C = loadC(); const board = curBoard(C), st = C.boards[board], scene = sceneOf(board);
  const applied = M.resolvePending(st);
  await saveC(C); await draw(C, board, { moves: applied.flatMap(a => a.moves ?? []) });
  const said = applied.map(a => a.held ? `The ${a.type === "twist" ? "passage" : "ring"} holds.` : a.type === "twist" ? "A passage turns a quarter-turn with a grinding of stone." : `Ring ${a.ring} grinds round ${a.cw ? "clockwise" : "anticlockwise"}; the rooms hold, the passages move.`);
  if (said.length) await announce("The maze moves", `<ul>${said.map(x => `<li>${esc(x)}</li>`).join("")}</ul>`);
  if (setting("roamerPace") === "turn") await stepHunters();
  const C2 = loadC(); await keepFair(C2, C2.boards[board], scene); await saveC(C2);
  if (setting("autoNavigate")) await postNavigation(C2, scene);
}
async function postNavigation(C, scene) {
  await requestRoll({ title: "Navigation", dc: tierDC(), actors: heroIds(scene), text: "One hero leads; others can Help (choose advantage in the roll dialog).",
    options: [{ kind: "skill", key: "inv" }, { kind: "skill", key: "sur" }], purpose: { type: "nav" } });
}
async function navResult(ok) {
  const C = loadC(), st = C.boards[C.board], scene = sceneOf(C.board), party = partySlots(st, scene);
  if (!ok) return whisper("Navigation: failure", `<div class="loe-row">${btn("Exposed route", "lom.fail", { choice: "exposed" })}${btn("Leave something behind", "lom.fail", { choice: "leave" })}${btn("Spend time (Alert +1)", "lom.fail", { choice: "time" })}</div>`);
  const near = new Set(); for (const k of party) { near.add(k); for (const s of M.SIDES) near.add(M.neighbour(k, s)); }
  const hinge = [...near].filter(k => st.slots[k] && !M.isFixed(st, k));
  const rooms = [...new Set(party.map(k => roomOf(st, k)).filter(Boolean))];
  const secrets = rooms.flatMap(r => L.ROOMS[r].ports.filter(pid => ["secret", "locked"].includes(L.PORTS[pid].kind) && !C.found.includes(pid)));
  let body = `<h4>Find the Hinge</h4><div class="loe-row">${hinge.map(k => btn(`${k} ↻`, "lom.hinge", { key: k, cw: true }) + btn("↺", "lom.hinge", { key: k, cw: false })).join("") || "<em>No loose passage beside them.</em>"}</div>`;
  body += `<h4>Read the Shadows</h4><div class="loe-row">${st.pending.map((m, i) => btn(m.type === "twist" ? `Cancel the twist at ${m.key}` : `Cancel the fold of ring ${m.ring}`, "lom.cancel", { i })).join("") || "<em>No marker.</em>"}</div>`;
  body += `<h4>Search</h4><div class="loe-row">${secrets.map(pid => btn(`Find ${pid}`, "lom.found", { pid, end: true })).join("") || "<em>Nothing hidden in this room.</em>"}</div>`;
  body += `<h4>Progress</h4><div class="loe-row">${btn("Progress", "lom.endTurn")}</div>`;
  return whisper("Navigation: success", body);
}
async function endTurn() {
  await withC(async C => {
    const st = C.boards[C.board]; st.pressure = C.alert;      // the sky changes on 4+ at Alert 2 or more
    const sky = M.rollSky(st);
    await saveC(C); await draw(C, C.board);
    await announce("The sky", sky.changed ? `<p>Grinding stone, and the light turns <strong>${M.SKY[sky.colour]}</strong>.</p>` : `<p>The stone is still, for now.</p>`);
    let gm = `<p>Sky die ${sky.roll} (changes on ${C.alert >= 2 ? 4 : 5}+).</p>`;
    if (sky.marker?.type === "twist") gm += sky.marker.holds ? `<p>Twist at ${sky.marker.key}: it holds.</p>` : `<p>Twist marked at ${sky.marker.key}.</p>`;
    if (sky.marker?.type === "fold") gm += `<p>Fold marked: ring ${sky.marker.ring}, ${sky.marker.cw ? "clockwise" : "anticlockwise"}.</p>`;
    const party = partySlots(st, sceneOf(C.board));
    const threat = party.filter(k => st.pending.some(m => (m.type === "twist" && m.key === k) || (m.type === "fold" && M.ringOf(k) === m.ring)) && !M.isFixed(st, k));
    if (threat.length) gm += `<h4>Brace</h4><div class="loe-row">${threat.map(k => btn(`Brace ${k} (Athletics DC ${tierDC()})`, "lom.brace", { key: k })).join("")}</div>`;
    await whisper("End of the turn", gm);
  });
}

/* ------------------------------------------------------------------ hunters */
const hunterTokens = scene => (scene?.tokens ?? []).filter(t => t.getFlag(MID, "hunter"));
async function spawnHunter(C, st, scene, R, slot) {
  const sp = H.ROLES[R.role].spawn(tier()), pts = n => spots(st, slot, n, 4);
  let list = [];
  if (sp.room) list = ((await spawns())[sp.room]?.[tier() - 1] ?? []);
  else if (sp.roster) { const used = C.rosterUsed ?? []; const g = H.ROSTER[sp.roster].find((x, i) => !used.includes(i)); if (g) list = [g]; }
  else list = [sp];
  const made = [];
  for (const s of list) made.push(...await tokensFor(s.name, s.profile ?? null, pts(s.count), { hidden: !!setting("spawnHidden"), flags: { hunter: R.role } }));
  if (made.length) await scene.createEmbeddedDocuments("Token", made);
}
export async function stepHunters() {
  const C = loadC(); const st = C.boards[C.board], scene = sceneOf(C.board); if (!st || !scene) return;
  const rng = M.makeRng(st.rngState ^ (st.turn * 7919));
  let R = st.roamer ??= H.createRoamer(st, C.board, C.alert, rng);
  if (H.shouldSwitch(st, R)) {
    const ids = hunterTokens(scene).map(t => t.id); if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids);
    const before = R.role; R = st.roamer = H.createRoamer(st, C.board, C.alert, rng, before);
    await whisper("The hunters change", `<p><strong>${esc(H.ROLES[before].name)}</strong> withdraw; <strong>${esc(H.ROLES[R.role].name)}</strong> take their place.</p><p>${esc(H.ROLES[R.role].text)}</p>`, { kind: "roamer" });
  }
  if (!hunterTokens(scene).length) R.lastSlot = null;
  const party = partySlots(st, scene);
  const { to, events, teleport } = H.stepRole(st, R, party, rng);
  if (to) {
    if (!R.lastSlot || teleport) { const ids = hunterTokens(scene).map(t => t.id); if (ids.length) await scene.deleteEmbeddedDocuments("Token", ids); await spawnHunter(C, st, scene, R, to); }
    else if (to !== R.lastSlot) {
      const toks = hunterTokens(scene), offs = [[0, 0], [0.8, 0], [-0.8, 0], [0, 0.8], [0.8, 0.8]];
      for (const [x, y] of H.waypoints(st, R.lastSlot, to, PAD).slice(1)) {
        await scene.updateEmbeddedDocuments("Token", toks.map((t, i) => ({ _id: t.id, x: Math.round(sq(x + offs[i % 5][0]) - t.width * G / 2), y: Math.round(sq(y + offs[i % 5][1]) - t.height * G / 2) })), { animate: true, animation: { duration: 600 }, [MID]: { carry: true } });
        await sleep(600);
      }
    }
    R.prev = R.lastSlot; R.lastSlot = to;
  }
  for (const ev of events) if (ev.type === "alarm" || ev.type === "spotted") C.alert = Math.min(4, C.alert + 1);
  await saveC(C);
  const lines = events.filter(e => e.type !== "watch" || Math.random() < 0.3).map(e => `<li>${esc(e.text)}</li>`).join("");
  if (lines) await whisper(H.ROLES[R.role].name, `<ul>${lines}</ul><p class="small">Alert: ${C.alert} (${esc(L.alertWord(C.alert))})</p>`, { kind: "roamer" });
}

/* ------------------------------------------------------------------ rolls */
async function onRollResult({ messageId, actorId, total }) {
  const msg = game.messages.get(messageId); if (!msg) return;
  const req = foundry.utils.deepClone(msg.getFlag(MID, "request")); if (!req || (req.first && req.results.length)) return;
  const a = game.actors.get(actorId), ok = total >= req.dc;
  req.results.push({ actorId, name: a?.name ?? "?", total, ok }); await msg.setFlag(MID, "request", req);
  if (req.purpose?.type === "nav") return navResult(ok);
  if (req.purpose?.type === "brace") {
    if (!ok) return announce("The rope slips", "<p>The passage will move with the maze.</p>");
    return withC(async C => { const st = C.boards[C.board]; if (!st.anchors.includes(req.purpose.key)) st.anchors.push(req.purpose.key); await saveC(C); await draw(C, C.board); await announce("Braced", "<p>That passage will hold when the maze next moves.</p>"); });
  }
}

/* ------------------------------------------------------------------ begin */
async function begin() {
  const C = L.createCampaign({ seed: Date.now(), tier: tier(), partySize: Math.max(1, partyActors().length) });
  const st = C.boards.entry; st.roamer = H.createRoamer(st, "entry", C.alert, M.makeRng(C.seed));
  await saveC(C);
  const scene = await ensureScene("entry");
  for (const [coll, name] of [[scene.tiles, "Tile"], [scene.walls, "Wall"], [scene.lights, "AmbientLight"]]) { const ids = coll.filter(d => d.getFlag(MID, "managed")).map(d => d.id); if (ids.length) await scene.deleteEmbeddedDocuments(name, ids); }
  const old = scene.tokens.filter(t => t.getFlag(MID, "generated") || t.getFlag(MID, "hunter")).map(t => t.id); if (old.length) await scene.deleteEmbeddedDocuments("Token", old);
  await draw(C, "entry"); await placeParty(C, "entry", "V"); await scene.activate();
  const Lk = await links();
  await whisper("The labyrinth begins", `<p>The secret vale and outer cavern (V), on the Entry board. Tier ${TIER[tier() - 1]}; standard DC ${tierDC()}. Every other room appears when the door that leads to it is opened; the passages between rooms move with the maze, the rooms never do.</p><p>This board's hunters: <strong>${esc(H.ROLES[st.roamer.role].name)}</strong>. ${esc(H.ROLES[st.roamer.role].text)}</p><p class="loe-link">${link(Lk.ch2?._first, "The Labyrinth on Tiles")} · ${link(Lk.rooms?.V, "V: Secret vale")}</p>${btn("Start the first meaningful turn", "lom.startTurn")}`);
  await roomCard(C, st, "V", scene, { appeared: true });
}

export function registerHandlers() {
  const gm = fn => async args => { requireGM(args.userId); return fn(args); };
  registerHandler("lom.door", async ({ sceneId, wallId }) => { const w = game.scenes.get(sceneId)?.walls.get(wallId); if (w) await onDoorOpened(w); });
  registerHandler("lom.moved", async ({ sceneId, tokenId }) => { const t = game.scenes.get(sceneId)?.tokens.get(tokenId); if (t) await onHeroMove(t); });
  registerHandler("lom.rollResult", async d => onRollResult(d));
  registerHandler("lom.begin", gm(begin));
  registerHandler("lom.startTurn", gm(startTurn));
  registerHandler("lom.endTurn", gm(endTurn));
  registerHandler("lom.hunters", gm(stepHunters));
  registerHandler("lom.travel", gm(travel));
  registerHandler("lom.navigate", gm(async () => { const C = loadC(); await postNavigation(C, sceneOf(C.board)); }));
  registerHandler("lom.hinge", gm(async ({ key, cw }) => { await withC(async C => { const st = C.boards[C.board]; if (M.hinge(st, key, cw)) { await saveC(C); await draw(C, C.board, { moves: [{ from: key, to: key, turn: cw ? 1 : 3 }] }); } }); await endTurn(); }));
  registerHandler("lom.cancel", gm(async ({ i }) => { await withC(async C => { C.boards[C.board].pending.splice(i, 1); await saveC(C); await draw(C, C.board); }); await announce("Read the Shadows", "<p>The heroes see the movement coming and step round it.</p>"); await endTurn(); }));
  registerHandler("lom.fail", gm(async ({ choice }) => { if (choice === "time") await withC(async C => { L.alert(C, 1); }); await announce("The maze takes its toll", `<p>${{ exposed: "They get through, but out in the open.", leave: "They get through, and leave something behind.", time: "They get through, but it takes time." }[choice]}</p>`); await endTurn(); }));
  registerHandler("lom.brace", gm(async ({ key }) => { const C = loadC(), st = C.boards[C.board], scene = sceneOf(C.board); const heroes = partyTokens(scene).filter(t => slotOfToken(st, t) === key).map(t => t.actor?.id).filter(Boolean);
    await requestRoll({ title: "Brace", dc: tierDC(), actors: heroes, options: [{ kind: "skill", key: "ath" }], purpose: { type: "brace", key } }); }));
  registerHandler("lom.alert", gm(async ({ delta }) => { await withC(async C => { L.alert(C, delta); await whisper("Alert", `<p>Alert ${C.alert}: ${esc(L.alertWord(C.alert))}.</p>`); }); }));
  registerHandler("lom.sigil", gm(async ({ rid }) => { await withC(async C => { const n = L.claimSigil(C, rid); if (!n) return whisper("Not yet", `<p>Sigils are claimed strictly in order; the next is ${C.sigils + 1} (${L.SIGILS[C.sigils + 1]}).</p>`);
    L.syncAll(C); await saveC(C); for (const b of Object.keys(C.boards)) if (C.boards[b] && sceneOf(b)) await draw(C, b);
    await announce(`Sigil ${n}`, `<p>The sigil flares and is gone, written now on every hero who touched it.</p>`);
    const opened = Object.values(L.PORTS).filter(p => p.req?.sigil === n).map(p => p.id);
    await whisper(`Sigil ${n} claimed`, `<p>${opened.length ? `Opens: ${opened.join(", ")}.` : "No connector opens with this sigil."} Next: sigil ${n + 1 > 20 ? "— all twenty" : `${n + 1} in ${L.SIGILS[n + 1]}`}.</p>`); }); }));
  registerHandler("lom.keys", gm(async () => { await withC(async C => { const got = L.takeKeys(C); L.syncAll(C); await saveC(C); for (const b of Object.keys(C.boards)) if (C.boards[b] && sceneOf(b)) await draw(C, b); await whisper("The keys of the golems", `<p>${got.length ? `Taken: ${got.join(", ")}.` : "Nothing new on the rack."}</p>`); }); }));
  registerHandler("lom.found", gm(async ({ pid, end }) => { await withC(async C => { L.findPort(C, pid); L.syncAll(C); await saveC(C); await draw(C, C.board); await announce("Found", `<p>A hidden way: the heroes find how to open it.</p>`); }); if (end) await endTurn(); }));
  registerHandler("lom.keystone", gm(async ({ rid, ok }) => { await withC(async C => { C.keystones[rid] = ok ? "certified" : "failed"; if (ok) L.alert(C, -1); await whisper(`Keystone ${rid}`, `<p>${ok ? "Certified on the ledger (Alert −1)." : "Failed: its benefit is lost. Nothing else gets harder."}</p>`); }); }));
  registerHandler("lom.spawn", gm(async ({ rid }) => { const C = loadC(), st = C.boards[C.board]; const list = (await spawns())[rid]?.[tier() - 1] ?? []; await spawnRoom(C, st, sceneOf(C.board), rid, list); }));
  registerHandler("lom.reveal", gm(async ({ ids, board }) => { const s = sceneOf(board); const ok = ids.filter(id => s.tokens.get(id)).map(id => ({ _id: id, hidden: false })); if (ok.length) await s.updateEmbeddedDocuments("Token", ok); }));
  registerHandler("lom.remove", gm(async ({ ids, board }) => { const s = sceneOf(board); const ok = ids.filter(id => s.tokens.get(id)); if (ok.length) await s.deleteEmbeddedDocuments("Token", ok); }));
  registerHandler("lom.forceSky", gm(async () => { await withC(async C => { M.rollSky(C.boards[C.board], { forced: true }); await saveC(C); await draw(C, C.board); }); }));
  registerHandler("lom.relent", gm(async () => { await withC(async C => { const st = C.boards[C.board]; M.relent(st, partySlots(st, sceneOf(C.board))[0] ?? st.entryKey); await saveC(C); await draw(C, C.board); }); }));
  registerHandler("lom.goBoard", gm(async ({ board }) => { const s = sceneOf(board); if (s) { await withC(async C => { C.board = board; }); await s.activate(); } }));
}
