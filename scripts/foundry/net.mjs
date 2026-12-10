// One request channel: every world write happens on one active GM (the leader), as in The Smoke.
import { SOCKET } from "../config.mjs";
export const leaderGM = () => game.users.activeGM ?? game.users.filter(u => u.active && u.isGM).sort((a, b) => a.id.localeCompare(b.id))[0] ?? null;
export const isLeader = () => leaderGM()?.id === game.user.id;
const HANDLERS = new Map(), pending = new Map();
let queue = Promise.resolve();
export function registerHandler(type, fn) { HANDLERS.set(type, fn); }
function dispatch(type, data) {
  const fn = HANDLERS.get(type); if (!fn) return Promise.reject(new Error(`Unknown labyrinth action ${type}.`));
  const next = queue.catch(() => {}).then(() => fn(data));
  queue = next.catch(() => {});
  return next;
}
/** Run `type` on the leader GM. */
export async function request(type, data = {}) {
  const payload = { ...data, userId: game.user.id };
  if (isLeader()) return dispatch(type, payload);
  if (!leaderGM()) throw new Error("A Storyteller must be connected for that.");
  const requestId = foundry.utils.randomID();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { pending.delete(requestId); reject(new Error("The Storyteller's client did not answer.")); }, 30000);
    pending.set(requestId, { resolve, reject, timer });
    game.socket.emit(SOCKET, { type, requestId, data: payload });
  });
}
export function installSocket() {
  game.socket.on(SOCKET, async msg => {
    if (msg?.reply) {
      const p = pending.get(msg.requestId); if (!p || msg.to !== game.user.id) return;
      clearTimeout(p.timer); pending.delete(msg.requestId);
      return msg.error ? p.reject(new Error(msg.error)) : p.resolve(msg.result);
    }
    if (!isLeader() || !msg?.type) return;
    let result = null, error = null;
    try { result = await dispatch(msg.type, msg.data); } catch (e) { error = e.message; console.error(e); }
    game.socket.emit(SOCKET, { reply: true, requestId: msg.requestId, to: msg.data?.userId, result: typeof result === "object" ? null : result, error });
  });
}
export const requireGM = userId => { if (!game.users.get(userId)?.isGM) throw new Error("Storyteller only."); };
