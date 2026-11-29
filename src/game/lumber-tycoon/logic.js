/**
 * Clockwork Grove — game logic.
 *
 * Pure: no DOM, no timers, no globals. The same file runs in the browser and under `node --test`.
 * Every tunable number comes from config.json; nothing is hard-coded here.
 *
 *   createState(config)                     new run
 *   applyAction(state, action, config, rng) player input; returns events
 *   advance(state, dt, config, rng)          move time forward by dt seconds; returns events
 *   offlineGain(state, awaySeconds, config)  what the choppers earned while away
 *   serialize / deserialize                   save and load
 */

// v2 added achievements, the daily box and district rewards; v3 added branch choices,
// district modifiers and per-run statistics. Older saves still load: migrate() fills the
// new fields with defaults, so nobody loses progress to an update.
export const SAVE_VERSION = 3;

const IDX = new WeakMap();

export function configIndex(config) {
  let idx = IDX.get(config);
  if (!idx) {
    idx = {
      tree: new Map(config.trees.map((t) => [t.id, t])),
      zone: new Map(config.zones.map((z) => [z.id, z])),
      up: new Map(config.upgrades.map((u) => [u.id, u])),
    };
    IDX.set(config, idx);
  }
  return idx;
}

const lvl = (state, id) => state.up[id] || 0;

/* ---- derived values: everything the rules depend on, in one place ---- */

export function derived(state, config) {
  const acc = { click: 0, crit: 0, comboWindow: 0, comboMax: 0, chopper: 0, interval: 0, autoPower: 0,
    value: 0, overdrive: 0, offline: 0, offlineCap: 0, comboBonus: 0 };
  for (const [id, n] of Object.entries(state.up)) {
    const up = configIndex(config).up.get(id);
    if (!up || !n) continue;
    for (const [stat, per] of Object.entries(up.effect)) acc[stat] += per * n;
  }
  // Branch specialisations use the same stat names as upgrades, so they fold into the same
  // accumulator instead of a second multiplier chain nobody can reason about.
  for (const id of state.branches || []) {
    const branch = (config.branches || []).find((b) => b.id === id);
    if (!branch) continue;
    for (const [stat, per] of Object.entries(branch.effect || {})) acc[stat] = (acc[stat] || 0) + per;
  }
  // The district modifier is the risk/reward knob: tougher wood only pays more because the
  // same modifier raises the yield as well.
  const mod = (config.modifiers || []).find((m) => m.id === state.modifier);
  const modEffect = (mod && mod.effect) || {};
  let upgradeLevels = 0;
  for (const n of Object.values(state.up)) upgradeLevels += n;
  return {
    click: (config.baseClick + acc.click) * (modEffect.click || 1),
    crit: Math.min(0.8, acc.crit),
    comboWindow: config.combo.baseWindow + acc.comboWindow + (modEffect.comboWindow || 0),
    comboMaxSteps: config.combo.maxSteps + acc.comboMax,
    comboBonus: config.combo.bonusPerStep + acc.comboBonus,
    choppers: acc.chopper,
    interval: Math.max(config.auto.minInterval, config.auto.baseInterval - acc.interval - (modEffect.interval || 0)),
    autoPower: config.auto.basePower + acc.autoPower,
    yieldMult: (1 + acc.value) * (1 + acc.overdrive) * (1 + config.prestige.bonusPerPoint * state.mainsprings) * (modEffect.yield || 1),
    offlineEff: Math.min(1, config.offline.baseEfficiency + acc.offline),
    offlineCap: config.offline.baseCapSeconds + acc.offlineCap,
    gearBonus: modEffect.gear || 0,
    treeHpMult: modEffect.treeHp || 1,
    upgradeLevels,
  };
}

/* ---- achievements ----
   Targets live in data/games/<id>/achievements.json and are merged into the config by the
   build. Checking them costs one pass over twenty numbers, so it runs after every action
   and every tick instead of on a timer. */

const METRIC = {
  felled: (s) => s.felled,
  clicks: (s) => s.clicks,
  total: (s) => s.total,
  lifetime: (s) => s.lifetime,
  zones: (s) => s.zones.length,
  prestiges: (s) => s.prestiges,
  playTime: (s) => s.playTime,
  upgradeLevels: (s, _c, st) => st.upgradeLevels,
  bestCombo: (s) => s.bestCombo,
  branches: (s) => (s.branches || []).length,
  gears: (s) => s.gears,
  unlocks: (s) => (s.unlocked || []).length,
};

function checkAchievements(state, config, st, events) {
  const defs = config.achievements;
  if (!defs || !defs.length) return;
  const have = new Set(state.achievements);
  for (const a of defs) {
    if (have.has(a.id)) continue;
    // Two kinds: counters any run produces, and "did you play this way" flags set by the
    // rules at the moment it happens. The second kind is what makes achievements teach.
    const value = a.feat ? (state.feats && state.feats[a.feat] ? 1 : 0) : (METRIC[a.metric] ? METRIC[a.metric](state, config, st) : 0);
    if (value >= (a.target || 1)) {
      state.achievements.push(a.id);
      have.add(a.id);
      events.push({ k: 'achieved', id: a.id, group: a.group });
    }
  }
}

/* ---- what to do next ----
   Shown in the HUD. Without it the only visible goal for fifteen minutes is "buy the next
   thing in the list", which is the main reason a first session ends early. */
export function nextGoal(state, config) {
  const next = config.zones.find((z) => !state.zones.includes(z.id));
  if (next) return { kind: 'zone', id: next.id, target: next.unlockCost, progress: Math.min(state.timber, next.unlockCost) };
  const gain = prestigeGain(state, config);
  return { kind: 'rewind', id: config.prestige.requiresZone, target: 1, progress: gain >= 1 ? 1 : 0, gain };
}

/* ---- daily box ----
   One box per UTC day, deliberately simple: no streak bookkeeping that can drift across
   timezones. The value is half an hour of chopper income with a floor, so an early player
   who has no choppers yet still gets something worth opening the tab for. */
export const dayIndex = (ms) => Math.floor(ms / 86400000);

export function dailyStatus(state, nowMs, config) {
  const cfg = config.daily || {};
  const today = dayIndex(nowMs);
  const income = incomePerSecond(state, config);
  const amount = Math.max(cfg.minAmount || 0, income * (cfg.amountSeconds || 1800));
  return { available: state.lastDailyDay !== today, amount, today, claimedDays: state.dailyCount || 0 };
}

export function claimDaily(state, nowMs, config) {
  const status = dailyStatus(state, nowMs, config);
  if (!status.available) return { ok: false, amount: 0, count: state.dailyCount || 0 };
  state.lastDailyDay = status.today;
  state.dailyCount = (state.dailyCount || 0) + 1;
  state.timber += status.amount;
  state.total += status.amount;
  state.lifetime += status.amount;
  return { ok: true, amount: status.amount, count: state.dailyCount };
}

/** Multiplier from the current combo: +comboBonus for every full `step` clicks, up to maxSteps. */
export function comboMult(state, config, st = derived(state, config)) {
  const steps = Math.min(st.comboMaxSteps, Math.floor(state.combo / config.combo.step));
  return 1 + steps * st.comboBonus;
}

/** Levels bought in one branch: the gate for picking that specialisation. */
export function branchLevels(state, config, id) {
  let n = 0;
  for (const [upId, lvl] of Object.entries(state.up)) {
    if ((config.branchOf || {})[upId] === id) n += lvl;
  }
  return n;
}

/** Which specialisations are takeable right now, and which are already taken. */
export function branchOptions(state, config) {
  const max = config.maxBranches || 2;
  return (config.branches || []).map((b) => ({
    id: b.id,
    picked: (state.branches || []).includes(b.id),
    levels: branchLevels(state, config, b.id),
    gate: b.gate || 0,
    available: !(state.branches || []).includes(b.id)
      && state.branches.length < max
      && branchLevels(state, config, b.id) >= (b.gate || 0),
  }));
}

/** Pick a district modifier that is not the current one. */
function rollModifier(state, config, rng) {
  const all = config.modifiers || [];
  if (!all.length) return;
  const pool = all.filter((m) => m.id !== state.modifier);
  const list = pool.length ? pool : all;
  state.modifier = list[Math.min(list.length - 1, Math.floor(rng() * list.length))].id;
  state.rerollUsed = false;
}

export function upgradeCost(up, level) {
  return Math.ceil(up.baseCost * Math.pow(up.growth, level));
}

export function upgradeState(state, id, config) {
  const up = configIndex(config).up.get(id);
  if (!up) return null;
  const level = lvl(state, id);
  const cost = upgradeCost(up, level);
  const maxed = level >= up.max;
  return { up, level, cost, currency: up.currency, maxed, affordable: !maxed && state[up.currency] >= cost };
}

/** Expected Sparkwood per point of damage in a district, given its mix of trees. */
export function zoneYieldRate(zoneId, config) {
  const idx = configIndex(config);
  const zone = idx.zone.get(zoneId) || config.zones[0];
  let rate = 0;
  let weight = 0;
  for (const [tid, w] of Object.entries(zone.pool)) {
    const t = idx.tree.get(tid);
    rate += (t.yield / t.hp) * w;
    weight += w;
  }
  return rate / weight;
}

/** Damage per second dealt by the choppers alone. */
export function autoRate(state, config, st = derived(state, config)) {
  return st.choppers > 0 ? (st.choppers * st.autoPower) / st.interval : 0;
}

/** Sparkwood per second the choppers are worth right now. */
export function incomePerSecond(state, config) {
  return autoRate(state, config) * zoneYieldRate(state.zone, config) * derived(state, config).yieldMult;
}

export function prestigeGain(state, config) {
  if (!state.zones.includes(config.prestige.requiresZone)) return 0;
  return Math.floor(Math.pow(state.total / config.prestige.divisor, config.prestige.exponent));
}

/* ---- state ---- */

export function createState(config, rng = Math.random) {
  const s = {
    v: SAVE_VERSION,
    timber: 0,
    total: 0,
    lifetime: 0,
    gears: 0,
    mainsprings: 0,
    prestiges: 0,
    up: {},
    zones: [config.zones[0].id],
    zone: config.zones[0].id,
    tree: null,
    gap: 0,
    combo: 0,
    comboTimer: 0,
    bestCombo: 0,
    autoAcc: 0,
    clicks: 0,
    felled: 0,
    playTime: 0,
    lastSeen: 0,
    achievements: [],
    zoneRewards: [],
    lastDailyDay: -1,
    dailyCount: 0,
    branches: [],
    // The first district is always plain: a new player should meet the game before they
    // meet a rule that makes it harder. Modifiers start with the second district.
    modifier: 'plain',
    rerollUsed: false,
    unlocked: [],
    zoneSince: 0,
    stats: { fastestZone: 0, zoneYield: {} },
    feats: {},
  };
  spawnTree(s, config, rng);
  return s;
}

function pickTree(zone, rng) {
  const entries = Object.entries(zone.pool);
  let sum = 0;
  for (const [, w] of entries) sum += w;
  let r = rng() * sum;
  for (const [id, w] of entries) {
    r -= w;
    if (r < 0) return id;
  }
  return entries[entries.length - 1][0];
}

function spawnTree(state, config, rng) {
  const idx = configIndex(config);
  const zone = idx.zone.get(state.zone) || config.zones[0];
  const def = idx.tree.get(pickTree(zone, rng));
  // A district modifier can make wood tougher; health and max health move together, because
  // payment is measured against max health (see hit()).
  const hp = def.hp * derived(state, config).treeHpMult;
  state.tree = { type: def.id, hp, maxHp: hp, age: 0 };
  state.gap = 0;
}

/* ---- one swing: player or chopper ---- */

function hit(state, dmg, crit, config, events) {
  const idx = configIndex(config);
  const def = idx.tree.get(state.tree.type);
  const st = derived(state, config);
  // Overkill counts. Sparkwood is paid per point of damage, not per tree, so a stronger
  // axe always earns more even after it can fell a pine in one swing.
  const dealt = dmg * (crit ? config.critMult : 1);
  // The denominator is the tree's real health, not the species baseline: a modifier that
  // makes wood tougher must pay more through its yield, not by inflating the fraction.
  const gain = (dealt / state.tree.maxHp) * def.yield * st.yieldMult;
  state.timber += gain;
  state.total += gain;
  state.lifetime += gain;
  state.tree.hp -= dealt;
  state.stats.zoneYield[state.zone] = (state.stats.zoneYield[state.zone] || 0) + gain;
  events.push({ k: 'hit', amount: gain, crit, dealt });

  if (state.tree.hp <= 1e-9) {
    const bonus = def.yield * st.yieldMult * config.fellBonus;
    state.timber += bonus;
    state.total += bonus;
    state.lifetime += bonus;
    // Gears are deterministic: a district modifier adds flat extras rather than a dice roll,
    // which keeps hit() free of randomness and the rules easy to test.
    state.gears += def.gears ? def.gears + st.gearBonus : 0;
    state.stats.zoneYield[state.zone] = (state.stats.zoneYield[state.zone] || 0) + bonus;
    state.felled += 1;
    state.tree = null;
    state.gap = config.treeGapSeconds;
    state.autoAcc = 0;
    events.push({ k: 'fell', amount: bonus, gears: def.gears, tree: def.id });
  }
}

/* ---- input ---- */

/**
 * action: 'chop' | { t: 'buy', id } | { t: 'zone', id } | { t: 'select', id } | 'prestige'
 * Invalid actions are ignored silently (no state change, no events).
 */
export function applyAction(state, action, config, rng = Math.random) {
  const idx = configIndex(config);
  const events = [];
  const t = typeof action === 'string' ? action : action && action.t;
  // Every successful action ends here: achievements are evaluated once, against the state
  // the action produced, so a purchase can never be reported in the wrong order.
  const done = () => {
    checkAchievements(state, config, derived(state, config), events);
    return events;
  };

  if (t === 'chop') {
    if (!state.tree) return events;             // stump: the swing lands on nothing, combo is not broken
    const st = derived(state, config);
    // A charged swing arrives as a bigger `power`; the rules treat it as one swing so the
    // combo and the overkill rule behave exactly as they do for a tap.
    const maxPower = (config.skills && config.skills.charge.maxMult) || 1;
    const power = Math.min(maxPower, Math.max(1, Number(action.power) || 1));
    state.combo += 1;
    state.comboTimer = st.comboWindow;
    if (state.combo > state.bestCombo) state.bestCombo = state.combo;
    state.clicks += 1;
    hit(state, st.click * comboMult(state, config, st) * power, rng() < st.crit, config, events);
    if (power > 1 && events.some((e) => e.k === 'fell')) state.feats.chargedFell = true;
    return done();
  }

  if (t === 'burst') {
    const burst = config.skills && config.skills.burst;
    if (!burst || !state.tree || state.combo < burst.minCombo) return events;
    const st = derived(state, config);
    const dmg = st.click * comboMult(state, config, st) * burst.mult;
    events.push({ k: 'burst', combo: state.combo });
    state.combo = 0;
    state.comboTimer = 0;
    hit(state, dmg, true, config, events);
    if (events.some((e) => e.k === 'fell')) state.feats.burstFell = true;
    return done();
  }

  if (t === 'branch') {
    const branch = (config.branches || []).find((b) => b.id === action.id);
    if (!branch) return events;
    if ((state.branches || []).includes(branch.id)) return events;
    if (state.branches.length >= (config.maxBranches || 2)) return events;
    if (branchLevels(state, config, branch.id) < (branch.gate || 0)) return events;
    state.branches.push(branch.id);
    events.push({ k: 'branch', id: branch.id });
    return done();
  }

  if (t === 'reroll') {
    if (!state.unlocked.includes('reroll') || state.rerollUsed) return events;
    const before = state.modifier;
    rollModifier(state, config, rng);
    if (state.modifier === before) rollModifier(state, config, rng);
    state.rerollUsed = true;
    events.push({ k: 'reroll', id: state.modifier });
    return done();
  }

  if (t === 'buy') {
    const u = upgradeState(state, action.id, config);
    if (!u || !u.affordable) return events;
    state[u.currency] -= u.cost;
    state.up[action.id] = u.level + 1;
    events.push({ k: 'buy', id: action.id, level: u.level + 1 });
    return done();
  }

  if (t === 'zone') {
    const zone = idx.zone.get(action.id);
    if (!zone || state.zones.includes(zone.id) || state.timber < zone.unlockCost) return events;
    state.timber -= zone.unlockCost;
    state.zones.push(zone.id);
    state.zone = zone.id;
    // Unlocking a district pays a one-off gear reward: gears are otherwise gated behind
    // rare trees, which left the first gear upgrade sixteen minutes away.
    const gears = (zone.reward && zone.reward.gears) || 0;
    if (gears) {
      state.gears += gears;
      state.zoneRewards.push(zone.id);
    }
    state.tree = null;
    state.gap = 0;
    // Arriving in a district rolls its modifier: the same district is not the same place twice.
    noteZoneTime(state);
    rollModifier(state, config, rng);
    state.zoneSince = state.playTime;
    // Playing without automation is a style, not an accident: record it for the achievement.
    if (branchLevels(state, config, 'rig') === 0 && !state.up.choppers) state.feats.noRigZone = true;
    spawnTree(state, config, rng);
    events.push({ k: 'zone', id: zone.id, gears, modifier: state.modifier });
    return done();
  }

  if (t === 'select') {
    const zone = idx.zone.get(action.id);
    if (!zone || !state.zones.includes(zone.id) || state.zone === zone.id) return events;
    state.zone = zone.id;
    state.tree = null;
    state.gap = 0;
    noteZoneTime(state);
    rollModifier(state, config, rng);
    state.zoneSince = state.playTime;
    spawnTree(state, config, rng);
    events.push({ k: 'select', id: zone.id, modifier: state.modifier });
    return done();
  }

  if (t === 'prestige') {
    const gain = prestigeGain(state, config);
    if (gain < 1) return events;
    const kept = { ...state.up };
    const keptBranches = [...state.branches];
    state.mainsprings += gain;
    state.prestiges += 1;
    state.timber = 0;
    state.total = 0;
    state.gears = 0;
    state.up = {};
    state.zones = [config.zones[0].id];
    state.zone = config.zones[0].id;
    state.combo = 0;
    state.comboTimer = 0;
    state.autoAcc = 0;
    // District rewards and achievements already earned stay earned; the per-run list of
    // paid districts resets with the run.
    state.zoneRewards = [];
    state.branches = [];
    state.unlocked = [...state.unlocked];

    // Prestige has to hand back a mechanic, not only a multiplier. Each unlock is checked
    // against the new prestige count and announced once.
    const announced = [];
    for (const unlock of config.prestigeUnlocks || []) {
      if (state.prestiges >= unlock.at && !state.unlocked.includes(unlock.id)) {
        state.unlocked.push(unlock.id);
        announced.push(unlock.id);
      }
    }
    if (announced.includes('blueprint') || state.unlocked.includes('blueprint')) {
      // Blueprints carry the strongest upgrade at a quarter of its level into the new run.
      let bestId = null;
      let bestLevel = 0;
      for (const [id, level] of Object.entries(kept)) {
        if (level > bestLevel) { bestId = id; bestLevel = level; }
      }
      const def = bestId && idx.up.get(bestId);
      if (def) state.up[bestId] = Math.max(1, Math.min(def.max, Math.floor(bestLevel / 4)));
    }
    if (state.unlocked.includes('headstart')) {
      state.up.choppers = Math.max(1, state.up.choppers || 0);
    }
    // Keeping the branch pick would remove the choice that makes the next run different.
    void keptBranches;

    state.zoneSince = state.playTime;
    rollModifier(state, config, rng);
    spawnTree(state, config, rng);
    events.push({ k: 'prestige', gain, unlocked: announced });
    return done();
  }

  return events;
}

/* ---- time ---- */

export function advance(state, dt, config, rng = Math.random) {
  const events = [];
  if (!(dt > 0)) return events;
  const st = derived(state, config);

  if (state.combo > 0) {
    state.comboTimer -= dt;
    if (state.comboTimer <= 0) {
      state.combo = 0;
      state.comboTimer = 0;
      events.push({ k: 'comboend' });
    }
  }

  if (!state.tree) {
    state.gap -= dt;
    if (state.gap <= 0) {
      spawnTree(state, config, rng);
      events.push({ k: 'spawn', tree: state.tree.type });
    }
  } else if (st.choppers > 0) {
    // Choppers are treated as one pooled clock; one unit on that clock is one swing.
    state.autoAcc += (dt * st.choppers) / st.interval;
    for (let n = 0; state.autoAcc >= 1 && n < 60; n++) {
      state.autoAcc -= 1;
      hit(state, st.autoPower, rng() < st.crit, config, events);
      if (!state.tree) break;
    }
  }

  state.tree && (state.tree.age += dt);
  state.playTime += dt;
  checkAchievements(state, config, derived(state, config), events);
  return events;
}

/* ---- offline ---- */

export function offlineGain(state, awaySeconds, config) {
  const st = derived(state, config);
  const seconds = Math.min(Math.max(0, awaySeconds || 0), st.offlineCap);
  return { seconds, amount: incomePerSecond(state, config) * st.offlineEff * seconds };
}

export function collectOffline(state, gain) {
  if (!(gain.amount > 0)) return;
  state.timber += gain.amount;
  state.total += gain.amount;
  state.lifetime += gain.amount;
}

/* ---- save / load ---- */

const num = (v) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0);

function migrate(data) {
  if (!data || !data.v || data.v > SAVE_VERSION) return null;
  if (data.v === 1) {
    // v1 had no achievements, no daily box and no district rewards. The fields are added
    // empty rather than guessed, so an old save keeps exactly the progress it had.
    data.achievements = [];
    data.zoneRewards = [];
    data.lastDailyDay = -1;
    data.dailyCount = 0;
    data.v = 2;
  }
  if (data.v === 2) {
    // v3 added branch picks, district modifiers and per-run statistics. A save from before
    // that simply has none of them, which is exactly the state a fresh run starts in.
    data.branches = [];
    data.modifier = null;
    data.rerollUsed = false;
    data.unlocked = [];
    data.zoneSince = 0;
    data.stats = { fastestZone: 0, zoneYield: {} };
    data.feats = {};
    data.v = 3;
  }
  return data;
}

/** Remember how long the previous district took, for the statistics panel. */
function noteZoneTime(state) {
  if (!state.zoneSince) return;
  const spent = state.playTime - state.zoneSince;
  if (spent > 1 && (!state.stats.fastestZone || spent < state.stats.fastestZone)) {
    state.stats.fastestZone = spent;
  }
}

export function serialize(state) {
  const { tree, gap, autoAcc, comboTimer, ...rest } = state;
  return JSON.stringify({ ...rest, combo: 0 });
}

export function deserialize(json, config, rng = Math.random) {
  let data;
  try {
    data = migrate(JSON.parse(json));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || typeof data.up !== 'object' || data.up === null) return null;

  const idx = configIndex(config);
  const up = {};
  for (const [id, n] of Object.entries(data.up)) {
    const def = idx.up.get(id);
    if (!def) continue;
    const level = Math.min(def.max, Math.floor(num(n)));
    if (level > 0) up[id] = level;
  }
  // Districts are always a prefix of the configured order: a save that claims to own
  // the last district but not the ones before it is treated as owning none of the extras.
  const owned = Array.isArray(data.zones) ? data.zones : [];
  const zones = [];
  for (const z of config.zones) {
    if (!owned.includes(z.id)) break;
    zones.push(z.id);
  }
  // A save whose district list matches nothing would leave the player owning zero districts
  // and every district in the UI locked. Owning the first one is an invariant, not a bonus.
  if (!zones.length) zones.push(config.zones[0].id);

  const s = createState(config, rng);
  Object.assign(s, {
    timber: num(data.timber),
    total: num(data.total),
    lifetime: num(data.lifetime),
    gears: num(data.gears),
    mainsprings: Math.floor(num(data.mainsprings)),
    prestiges: Math.floor(num(data.prestiges)),
    up,
    zones,
    zone: zones.includes(data.zone) ? data.zone : zones[zones.length - 1],
    bestCombo: Math.floor(num(data.bestCombo)),
    clicks: Math.floor(num(data.clicks)),
    felled: Math.floor(num(data.felled)),
    playTime: num(data.playTime),
    lastSeen: num(data.lastSeen),
    // Branch picks are validated against the config and the per-run cap: a hand-edited save
    // must not grant all three specialisations.
    branches: Array.isArray(data.branches)
      ? data.branches
        .filter((id) => (config.branches || []).some((b) => b.id === id))
        .slice(0, config.maxBranches || 2)
      : [],
    modifier: (config.modifiers || []).some((m) => m.id === data.modifier) ? data.modifier : null,
    rerollUsed: !!data.rerollUsed,
    unlocked: Array.isArray(data.unlocked)
      ? data.unlocked.filter((id) => (config.prestigeUnlocks || []).some((u) => u.id === id))
      : [],
    zoneSince: num(data.zoneSince),
    stats: {
      fastestZone: num(data.stats && data.stats.fastestZone),
      zoneYield: (data.stats && typeof data.stats.zoneYield === 'object' && data.stats.zoneYield) || {},
    },
    feats: (data.feats && typeof data.feats === 'object' && data.feats) || {},
    // Unknown ids are dropped rather than carried: a stale save must not unlock achievements
    // that no longer exist, and it must not create districts the config has never heard of.
    achievements: Array.isArray(data.achievements)
      ? data.achievements.filter((id) => (config.achievements || []).some((a) => a.id === id))
      : [],
    zoneRewards: Array.isArray(data.zoneRewards) ? data.zoneRewards.filter((id) => idx.zone.has(id)) : [],
    lastDailyDay: Number.isFinite(data.lastDailyDay) ? Math.floor(data.lastDailyDay) : -1,
    dailyCount: Math.floor(num(data.dailyCount)),
  });
  return s;
}

/* ---- display ---- */

const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc'];

export function formatNumber(value) {
  if (!Number.isFinite(value)) return '0';
  if (value < 0) return '-' + formatNumber(-value);
  if (value < 100) return Number.isInteger(value) ? String(value) : value.toFixed(1);
  let tier = Math.floor(Math.log10(value) / 3);
  tier = Math.min(tier, SUFFIX.length - 1);
  const scaled = value / Math.pow(1000, tier);
  const digits = scaled >= 100 ? 0 : scaled >= 10 ? 1 : 2;
  return scaled.toFixed(digits) + SUFFIX[tier];
}

export function formatSeconds(seconds) {
  const s = Math.round(seconds);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}
