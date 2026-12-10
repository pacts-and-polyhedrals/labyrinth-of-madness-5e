export const MID = "labyrinth-of-madness-5e";
export const SOCKET = `module.${MID}`;
export const PAD = 6;                 // one tile of padding round the largest grid, in squares
export const G = 100;                 // pixels per square
export const ASSET = p => `modules/${MID}/assets/${p}`;
export const OE = "labyrinth-of-oblivions-end-5e";   // shared markers live in this module's own assets too
export const SKY_TINT = ["#2a2a3a", "#7a2020", "#5a1414", "#2f6a2a"];
export const TIER_DC = { 1: 12, 2: 14, 3: 17, 4: 20 };

export function registerSettings() {
  const reg = (k, o) => game.settings.register(MID, k, o);
  reg("campaign", { scope: "world", config: false, type: Object, default: null });
  reg("installedVersion", { scope: "world", config: false, type: String, default: "" });
  reg("scenes", { scope: "world", config: false, type: Object, default: {} });
  reg("seen", { scope: "world", config: false, type: Object, default: {} });
  reg("tier", { scope: "world", config: true, type: Number, default: 1, choices: { 1: "Tier I (levels 4–6)", 2: "Tier II (levels 7–10)", 3: "Tier III (levels 11–16)", 4: "Tier IV (levels 17–20)" },
    name: "Tier", hint: "Choose one tier before play and keep it (companion, Introduction). Sets room configurations, DCs and profiles." });
  reg("monsterRules", { scope: "world", config: true, type: String, default: "2014", choices: { "2014": "2014 stat blocks (the companion's default)", "2024": "2024 stat blocks" },
    name: "Standard monsters", hint: "Which of the system's monster compendiums to draw named standard monsters from." });
  reg("autoSpawn", { scope: "world", config: true, type: Boolean, default: true, name: "Place a room's creatures when it appears", hint: "Uses the room's configuration for the chosen tier. Off: the card lists them and offers a button." });
  reg("spawnHidden", { scope: "world", config: true, type: Boolean, default: true, name: "Place creatures hidden", hint: "Creatures appear hidden so you can reveal them when the heroes see them." });
  reg("autoNavigate", { scope: "world", config: true, type: Boolean, default: true, name: "Post navigation checks automatically", hint: "At the start of each meaningful turn, post the navigation check (Investigation or Survival at the tier DC)." });
  reg("roamerPace", { scope: "world", config: true, type: String, default: "turn", name: "Hunters: how they move", choices: { turn: "Once per meaningful turn", live: "Continuously, in real time" } });
  reg("liveSeconds", { scope: "world", config: true, type: Number, default: 5, range: { min: 2, max: 12, step: 1 }, name: "Hunters: seconds between live steps" });
}
export const setting = k => game.settings.get(MID, k);
export const setSetting = (k, v) => game.settings.set(MID, k, v);
export const tier = () => Number(setting("tier")) || 1;
export const tierDC = () => TIER_DC[tier()];
