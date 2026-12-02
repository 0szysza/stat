export const profileStorageKey = "stat-calculator:profiles:v1";
export const metrics = {
  hatches: { label: "Hatches", unit: "hatches", shortcuts: true, option: "duration" },
  bubble: { label: "Bubbles", unit: "bubbles", shortcuts: true, option: "duration" },
  rebirth: { label: "Rebirths", unit: "rebirths", shortcuts: false, option: "goal" },
};

const slots = ["main", "alt", "alt2"];
const exampleRebirths = [
  { current: "8108", target: "9999", rebirths: "158" },
  { current: "1882", target: "7777", rebirths: "117" },
];

export function readSaved(storage, key) {
  try {
    return JSON.parse(storage.getItem(key));
  } catch {
    return null;
  }
}

export function addProfile(state, name) {
  const nameKey = value => value.trim().replace(/\s+/g, " ").toLowerCase();
  const index = name ? state.archivedProfiles?.findLastIndex(profile => nameKey(profile.name) === nameKey(name)) ?? -1 : -1;
  let profile;
  if (index >= 0) {
    [profile] = state.archivedProfiles.splice(index, 1);
    profile.name = name;
  } else {
    const id = state.nextId++;
    profile = { id, name: name || `Account ${id}`, stats: {}, restock: {} };
  }
  state.profiles.push(profile);
  state.activeId = profile.id;
  return profile;
}

export function archiveProfile(state, profile) {
  const index = state.profiles.indexOf(profile);
  if (index < 0) return false;
  state.profiles.splice(index, 1);
  (state.archivedProfiles ??= []).push(profile);
  if (state.activeId === profile.id) state.activeId = state.profiles[0]?.id ?? null;
  return true;
}

export function orderAccounts(accounts, sort) {
  if (sort === "default") return accounts;
  const [metric, direction] = sort.split(":");
  const sign = direction === "desc" ? -1 : 1;
  return accounts.toSorted((first, second) => {
    const left = first.sortValues[metric];
    const right = second.sortValues[metric];
    if (!left || !right) return Number(!left) - Number(!right);
    if (left.group !== right.group) return left.group - right.group;
    return sign * (Number(left.value > right.value) - Number(left.value < right.value));
  });
}

function legacyMode(mode, key) {
  const values = mode?.accounts?.[key];
  if (!values) return undefined;
  return {
    current: values.current, target: values.target, amount: values.rebirths, minutes: values.minutes,
    snapshot: mode.snapshot, hours: mode.hours, intervalMinutes: mode.minutes, end: mode.end,
  };
}

function migrateProfiles(storage) {
  const state = { activeId: null, nextId: 1, profiles: [] };
  const positions = new Map();
  for (const [metric, config] of Object.entries(metrics)) {
    const saved = readSaved(storage, `${metric}-calculator:v1`);
    if (!saved?.accounts) continue;
    const goal = saved.modes?.goal || saved;
    const interval = saved.modes?.interval;
    const option = saved.calculatorMode === "interval" && interval
      ? (interval.durationMode === "until" ? "until" : "duration") : "goal";
    const count = saved.accountCount || (config.shortcuts ? 1 : 2);
    const records = slots.flatMap((key, index) => {
      const defaultName = `Account ${index + 1}`;
      const name = typeof saved.accounts[key]?.name === "string" ? saved.accounts[key].name.trim() : "";
      const customName = name && name !== defaultName ? name : "";
      const modes = { goal: legacyMode(goal, key), interval: legacyMode(interval, key) };
      const defaults = metric === "rebirth" ? exampleRebirths[index] || {} : { current: "0" };
      const hasValues = Object.values(modes).some(values => values && (
        (values.current || "") !== (defaults.current || "") ||
        (values.target || "") !== (defaults.target || "") ||
        (values.amount || "") !== (defaults.rebirths || "") ||
        (values.minutes && values.minutes !== "10")
      ));
      return index < count || customName || hasValues ? [{ index, customName, defaultName, modes }] : [];
    });

    // Reserve unique name matches before falling back to the old account positions.
    const matched = new Map();
    const used = new Set();
    for (const record of records) {
      if (!record.customName) continue;
      const name = record.customName.toLowerCase();
      const candidates = state.profiles.filter(profile => profile.name.toLowerCase() === name);
      if (candidates.length === 1 && records.filter(item => item.customName.toLowerCase() === name).length === 1) {
        matched.set(record, candidates[0]);
        used.add(candidates[0]);
      }
    }
    for (const record of records) {
      const { index, customName, defaultName, modes } = record;
      const available = state.profiles.filter(profile => positions.get(profile) === index && !used.has(profile));
      const compatible = available.filter(profile => !customName || profile.name === defaultName);
      const profile = matched.get(record) || (compatible.length === 1 ? compatible[0] : null)
        || addProfile(state, customName || defaultName);
      if (customName) profile.name = customName;
      if (!positions.has(profile)) positions.set(profile, index);
      used.add(profile);
      profile.stats[metric] = { option, ...modes };
    }
  }
  if (!state.profiles.length) addProfile(state);
  state.activeId = state.profiles[0].id;
  state.profiles[0].restock = readSaved(storage, "restock-calculator:v1") || {};
  return state;
}

export function loadProfiles(storage) {
  const saved = readSaved(storage, profileStorageKey);
  if (!Array.isArray(saved?.profiles) || !Number.isSafeInteger(saved.nextId)) return migrateProfiles(storage);
  if (Array.isArray(saved.hiddenMetrics)) {
    for (const profile of [...saved.profiles, ...(saved.archivedProfiles ?? [])]) {
      profile.hiddenMetrics ??= [...saved.hiddenMetrics];
    }
    delete saved.hiddenMetrics;
  }
  return saved;
}
