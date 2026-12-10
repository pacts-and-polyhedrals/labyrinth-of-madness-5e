/**
 * Fifth-edition roll requests. The module posts a card with roll buttons; a player clicks to roll with their own
 * character (the DM can roll for anyone), the dnd5e system rolls it (with its own advantage dialog), and the result is
 * sent to the leading DM, who resolves what the roll was for: navigation, bracing, a trap, a room check.
 * Works with dnd5e 3.x (rollSkill(id, options)) and 4.x+ (rollSkill(config, dialog, message)).
 */
import { MID } from "../config.mjs";
import { esc } from "./util.mjs";
import { request } from "./net.mjs";

export const SKILLS = { acr: "Acrobatics", ani: "Animal Handling", arc: "Arcana", ath: "Athletics", dec: "Deception", his: "History", ins: "Insight",
  itm: "Intimidation", inv: "Investigation", med: "Medicine", nat: "Nature", prc: "Perception", prf: "Performance", per: "Persuasion", rel: "Religion",
  slt: "Sleight of Hand", ste: "Stealth", sur: "Survival" };
export const ABILITIES = { str: "Strength", dex: "Dexterity", con: "Constitution", int: "Intelligence", wis: "Wisdom", cha: "Charisma" };
const sysMajor = () => Number(String(game.system?.version ?? "0").split(".")[0]) || 0;

/** Roll a skill, ability check or saving throw for an actor through the system. Returns the total or null. */
export async function rollFor(actor, kind, key, dc) {
  let r = null;
  try {
    if (sysMajor() >= 4) {
      const cfg = kind === "skill" ? { skill: key, target: dc } : { ability: key, target: dc };
      if (kind === "skill") r = await actor.rollSkill(cfg, { configure: true }, { create: true });
      else if (kind === "save") r = await (actor.rollSavingThrow ? actor.rollSavingThrow(cfg, { configure: true }, { create: true }) : actor.rollAbilitySave(key, { targetValue: dc }));
      else r = await (actor.rollAbilityCheck ? actor.rollAbilityCheck(cfg, { configure: true }, { create: true }) : actor.rollAbilityTest(key, { targetValue: dc }));
    } else {
      if (kind === "skill") r = await actor.rollSkill(key, { targetValue: dc });
      else if (kind === "save") r = await actor.rollAbilitySave(key, { targetValue: dc });
      else r = await actor.rollAbilityTest(key, { targetValue: dc });
    }
  } catch (e) { console.error(`${MID} | roll failed`, e); ui.notifications.error("The roll could not be made; see the console."); }
  const roll = Array.isArray(r) ? r[0] : r;
  return roll?.total ?? null;
}
const label = o => o.kind === "skill" ? SKILLS[o.key] : o.kind === "save" ? `${ABILITIES[o.key]} save` : `${ABILITIES[o.key]} check`;
/**
 * Post a roll request. options: [{kind:'skill'|'check'|'save', key, ability?}], dc, title, text, actors (ids allowed to
 * roll; empty = anyone with a character), purpose {type, ...data} handed to the leader with the result, first (resolve on
 * the first roll only).
 */
export async function requestRoll({ title, text = "", options, dc, actors = [], purpose, first = true, whisperGM = false }) {
  const buttons = options.map((o, i) => `<button type="button" class="loe-btn loe-roll" data-loe-roll="${i}">${esc(label(o))} · DC ${dc}</button>`).join("");
  const who = actors.length ? `<p class="small">${esc(actors.map(id => game.actors.get(id)?.name).filter(Boolean).join(", "))} may roll.</p>` : "";
  return ChatMessage.create({
    speaker: { alias: "The Labyrinth" },
    content: `<div class="loe-card loe-request"><header>${esc(title)}</header>${text ? `<p>${text}</p>` : ""}${who}<div class="loe-row">${buttons}</div><div class="loe-result"></div></div>`,
    whisper: whisperGM ? game.users.filter(u => u.isGM).map(u => u.id) : [],
    flags: { [MID]: { request: { options, dc, actors, purpose, first, results: [] } } },
  });
}
/** Which actor rolls when this user clicks: their assigned character, else a controlled token's, else (DM) the first allowed. */
function rollerFor(req) {
  const allowed = req.actors?.length ? req.actors.map(id => game.actors.get(id)).filter(Boolean) : null;
  const ok = a => a && (!allowed || allowed.includes(a)) && a.isOwner;
  const mine = game.user.character; if (ok(mine)) return mine;
  const ctrl = canvas.tokens?.controlled?.map(t => t.actor).find(ok); if (ctrl) return ctrl;
  if (game.user.isGM) return (allowed ?? game.actors.filter(a => a.type === "character" && a.hasPlayerOwner))[0] ?? null;
  return game.actors.find(a => ok(a) && a.type === "character") ?? null;
}
/** Wire the roll buttons of a rendered chat card. */
export function wireRollButtons(message, root) {
  const req = message.getFlag(MID, "request"); if (!req) return;
  const done = req.first && req.results?.length;
  root.querySelectorAll("[data-loe-roll]").forEach(el => {
    if (done) { el.disabled = true; return; }
    el.addEventListener("click", async ev => {
      ev.preventDefault(); el.disabled = true;
      const o = req.options[Number(el.dataset.loeRoll)], actor = rollerFor(req);
      if (!actor) { ui.notifications.warn("Assign yourself a character (or select its token) to roll."); el.disabled = false; return; }
      const total = await rollFor(actor, o.kind, o.key, req.dc);
      if (total == null) { el.disabled = false; return; }
      await request("lom.rollResult", { messageId: message.id, actorId: actor.id, total, option: Number(el.dataset.loeRoll) });
    });
  });
  const res = root.querySelector(".loe-result");
  if (res && req.results?.length) res.innerHTML = req.results.map(r => `<p><strong>${esc(r.name)}</strong>: ${r.total} — ${r.total >= req.dc ? "success" : "failure"}</p>`).join("");
}
