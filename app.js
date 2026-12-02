import { createNumberControls } from "./number-controls.mjs";
import { createDatePicker } from "./date-picker.mjs";
import { formatAmount, parseAmount, stepAmount } from "./amounts.mjs";
import { byId, dateTimeFormat, readDate, setDateValue, timeFormat, validDate } from "./dashboard-ui.mjs";
import { addProfile, archiveProfile, loadProfiles, metrics, orderAccounts, profileStorageKey } from "./profile-state.mjs";
import { createStatPanel } from "./stat-panel.mjs";
import { createRestockPanel } from "./restock.js";
import { calculateRestock, calculateRestockSchedule } from "./restock.mjs";
import { getRobloxAvatar, proxiedAvatarImage } from "./roblox-avatar.mjs";
import { createSortMenu } from "./sort-menu.mjs";

const summaryNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 6 });
const displayAmount = value => value >= 1000 ? formatAmount(value)
  : value > 0 && value < 0.000001 ? String(value) : summaryNumber.format(value);
const shortRestockDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const missingValue = "—";
const hasRestockDuration = fields => ["days", "hours", "minutes"].some(unit => typeof fields?.[unit] === "string" && fields[unit].trim() !== "");

let storage;
try {
  storage = window.localStorage;
} catch {
  // The dashboard also works when storage is disabled.
}

const state = loadProfiles(storage);
const sortMenu = createSortMenu(byId("profile-sort"), state.accountSort, value => {
  state.accountSort = value;
  persist();
  applyAccountOrder();
});
let activeProfile;
let editorMode;
let profileToRemove;
let accountRows = [];
const { init: initNumberControls } = createNumberControls({
  isAmountInput: input => input.hasAttribute("data-stat-amount"),
  stepAmount,
});
const actions = { onChange: update, closeDatePicker: () => closeDatePicker() };
const panels = Object.entries(metrics).map(([key, config]) => ({ key, ...createStatPanel(key, config, actions) }));
byId("metric-inputs").append(...panels.map(panel => panel.inputCard));
byId("metric-results").append(...panels.map(panel => panel.resultCard));

const restocks = [
  { key: "restock", id: "restock", title: "Shop Restock", inputCard: byId("shop-restock"), resultCard: byId("shop-results") },
  { key: "darkMarketRestock", id: "market-restock", title: "Dark Market Restock", inputCard: byId("dark-market-restock"), resultCard: byId("dark-market-results") },
].map(config => ({ ...config, ...createRestockPanel(config, actions) }));
const calculators = [...panels, ...restocks];
for (const panel of calculators) addMetricSwitch(panel);

const { close: closeDatePicker } = createDatePicker({
  ids: [...panels.flatMap(panel => panel.dateIds), ...restocks.map(panel => panel.dateId)],
  readDate, setDateValue, initNumberControls, onChange: update,
});
initNumberControls(byId("profile-dashboard"));
panels.forEach(panel => panel.connect());
restocks.forEach(panel => panel.connect());

function persist() {
  try {
    storage?.setItem(profileStorageKey, JSON.stringify(state));
  } catch {
    // Keep unavailable storage from interrupting calculations.
  }
}

function render() {
  const now = new Date();
  if (!activeProfile) {
    refreshTileRestocks(now);
    if (restocks.some(({ key }) => sortMenu.value.startsWith(`${key}:`))) applyAccountOrder();
    return;
  }
  for (const panel of calculators) {
    if (!panel.fields.disabled) panel.render(now);
  }
}

function update() {
  for (const panel of calculators) {
    if (!panel.fields.disabled) panel.capture();
  }
  persist();
  render();
}

function statPreview(values, config) {
  if (!values) return null;
  const readAmount = value => config.shortcuts ? parseAmount(value) : Number(value || NaN);
  const amount = readAmount(values.amount);
  const minutes = Number(values.minutes);
  if (Number.isFinite(amount) && amount >= 0 && Number.isFinite(minutes) && minutes > 0) {
    const formatted = displayAmount(amount);
    return { text: `${formatted} / ${minutes}m`, detail: `${formatted} ${config.unit} per ${minutes} min`, sort: { value: amount / minutes, group: 0 } };
  }
  const current = readAmount(values.current);
  if (Number.isFinite(current) && current > 0) {
    return { text: displayAmount(current), detail: `${displayAmount(current)} starting ${config.unit}`, sort: { value: current, group: 1 } };
  }
  const target = readAmount(values.target);
  return Number.isFinite(target) && target >= 0
    ? { text: `Goal: ${displayAmount(target)}`, detail: `Target: ${displayAmount(target)} ${config.unit}`, sort: { value: target, group: 1 } }
    : null;
}

function restockPreview(settings, now) {
  if (!hasRestockDuration(settings)) return {};
  const start = validDate(settings.mode === "time" ? settings.selectedStart : settings.nowStart);
  const first = calculateRestock(start, settings);
  if (!first.resetAt) return {};
  const schedule = hasRestockDuration(settings.cycle) ? calculateRestockSchedule(first, settings.cycle, now) : null;
  return { date: schedule?.upcoming?.[0] ?? first.resetAt, following: schedule?.upcoming?.[1] };
}

function refreshTileRestocks(now) {
  const format = date => (date.toDateString() === now.toDateString() ? timeFormat : shortRestockDate).format(date);
  for (const account of accountRows) {
    for (const [key, { next, after }] of Object.entries(account.restockElements)) {
      const { date, following } = restockPreview(account.profile[key], now);
      account.sortValues[key] = date && date > now ? { value: date.getTime(), group: 0 } : null;
      const text = date ? (date > now ? `~${format(date)}` : "Restocked") : missingValue;
      if (next.textContent !== text) next.textContent = text;
      next.title = date ? dateTimeFormat.format(date) : "";
      after.hidden = !following;
      if (following) {
        const label = `Then ~${format(following)}`;
        if (after.textContent !== label) after.textContent = label;
        after.dateTime = following.toISOString();
        after.title = dateTimeFormat.format(following);
      }
    }
  }
}

function tileStat(label, text, detail) {
  const element = document.createElement("span");
  element.className = "profile-tile__stat";
  const name = document.createElement("span");
  name.className = "profile-tile__caption";
  name.textContent = label;
  const value = document.createElement("strong");
  value.textContent = text;
  if (detail) value.title = detail;
  element.append(name, value);
  return { element, value };
}

function createProfileBadge(profile) {
  const badge = document.createElement("span");
  badge.className = "profile-tile__initials";
  badge.dataset.tone = String(profile.id % 3);
  badge.setAttribute("aria-hidden", "true");
  const words = profile.name.trim().replace(/^@/, "").split(/\s+/);
  const initials = words.length > 1 ? words.slice(0, 2).map(word => Array.from(word)[0]).join("") : words[0];
  badge.textContent = Array.from(initials.toUpperCase()).slice(0, 2).join("");
  getRobloxAvatar(profile.name).then(url => {
    if (!url || !badge.isConnected) return;
    const image = document.createElement("img");
    image.alt = "";
    image.referrerPolicy = "no-referrer";
    image.addEventListener("load", () => badge.replaceChildren(image), { once: true });
    if (url.startsWith("https://")) {
      image.addEventListener("error", () => { image.src = proxiedAvatarImage(url); }, { once: true });
    }
    image.src = url;
  });
  return badge;
}

function renderProfileTitle(profile) {
  const title = byId("profile-title");
  title.textContent = profile.name;
  byId("profile-identity").replaceChildren(createProfileBadge(profile), title);
}

function addMetricSwitch(panel) {
  const { inputCard } = panel;
  const heading = inputCard.querySelector("h3");
  const header = document.createElement("div");
  header.className = "dashboard-card__header";
  const toggle = document.createElement("label");
  toggle.className = "account-metric-toggle";
  const input = document.createElement("input");
  input.type = "checkbox";
  input.setAttribute("role", "switch");
  input.setAttribute("aria-label", `Disable ${heading.textContent}`);
  const track = document.createElement("span");
  track.className = "account-metric-toggle__track";
  track.setAttribute("aria-hidden", "true");
  toggle.append(input, track);

  const fields = document.createElement("fieldset");
  fields.className = "dashboard-card__fields";
  fields.append(...Array.from(inputCard.children).slice(1));
  header.append(heading, toggle);
  inputCard.append(header, fields);
  panel.fields = fields;
  panel.switchInput = input;

  input.addEventListener("change", () => {
    closeDatePicker();
    const hiddenMetrics = new Set(activeProfile.hiddenMetrics);
    if (input.checked) hiddenMetrics.add(panel.key);
    else hiddenMetrics.delete(panel.key);
    activeProfile.hiddenMetrics = [...hiddenMetrics];
    applyMetricSwitches();
    persist();
    render();
  });
}

function applyMetricSwitches() {
  const hiddenMetrics = new Set(activeProfile.hiddenMetrics);
  for (const { key, fields, switchInput, inputCard, resultCard, hidePoint } of calculators) {
    const disabled = hiddenMetrics.has(key);
    fields.disabled = disabled;
    switchInput.checked = disabled;
    switchInput.parentElement.title = `${disabled ? "Enable" : "Disable"} ${inputCard.querySelector("h3").textContent}`;
    inputCard.classList.toggle("is-disabled", disabled);
    resultCard.classList.toggle("is-disabled", disabled);
    resultCard.inert = disabled;
    if (disabled) hidePoint?.();
  }
}

function applyAccountOrder() {
  const list = byId("profile-list");
  const focused = document.activeElement;
  orderAccounts(accountRows, sortMenu.value).forEach(({ row }, index) => {
    const current = list.children[index];
    if (row !== current) list.insertBefore(row, current);
  });
  if (list.contains(focused) && document.activeElement !== focused) focused.focus({ preventScroll: true });
}

function renderAccounts() {
  const selector = byId("profile-list");
  const now = new Date();
  accountRows = state.profiles.map(profile => {
    const hiddenMetrics = new Set(profile.hiddenMetrics);
    const row = document.createElement("div");
    row.className = "profile-row";
    const account = { row, profile, sortValues: {}, restockElements: {} };
    const button = document.createElement("button");
    button.type = "button";
    button.className = "profile-tile";
    button.dataset.profileId = profile.id;
    const identity = document.createElement("span");
    identity.className = "profile-tile__identity";
    const label = document.createElement("strong");
    label.id = `profile-tile-name-${profile.id}`;
    label.textContent = profile.name;
    identity.append(createProfileBadge(profile), label);
    button.append(identity);
    const stats = document.createElement("span");
    stats.className = "profile-tile__stats";
    stats.id = `profile-tile-stats-${profile.id}`;
    for (const [key, config] of Object.entries(metrics)) {
      if (hiddenMetrics.has(key)) continue;
      const stat = profile.stats[key];
      const goal = stat?.option === "goal";
      const preview = statPreview(stat?.[goal ? "goal" : "interval"], config)
        || statPreview(stat?.[goal ? "interval" : "goal"], config);
      if (preview) account.sortValues[key] = preview.sort;
      stats.append(tileStat(config.label, preview?.text ?? missingValue, preview?.detail).element);
    }
    for (const { key, title } of restocks) {
      if (hiddenMetrics.has(key)) continue;
      const restockStat = tileStat(title, missingValue);
      restockStat.element.classList.add("profile-tile__stat--restock");
      const after = document.createElement("time");
      after.className = "profile-tile__next-restock";
      after.hidden = true;
      restockStat.element.append(after);
      stats.append(restockStat.element);
      account.restockElements[key] = { next: restockStat.value, after };
    }
    if (stats.childElementCount) {
      stats.style.setProperty("--stat-count", String(stats.childElementCount));
      button.append(stats);
      button.setAttribute("aria-describedby", stats.id);
    }
    button.setAttribute("aria-labelledby", label.id);
    button.setAttribute("aria-controls", "profile-dashboard");
    button.addEventListener("click", () => openProfile(profile.id));

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "profile-trash";
    remove.setAttribute("aria-label", `Remove ${profile.name}`);
    remove.title = "Remove account";
    remove.innerHTML = '<svg class="icon" aria-hidden="true"><use href="#icon-trash"></use></svg>';
    remove.addEventListener("click", () => openEditor("delete", profile));
    row.append(button, remove);
    return account;
  });
  refreshTileRestocks(now);
  selector.replaceChildren(...orderAccounts(accountRows, sortMenu.value).map(account => account.row));
  selector.hidden = !state.profiles.length;
  byId("profile-empty").hidden = Boolean(state.profiles.length);
}

function showView(id, { focus = false } = {}) {
  closeDatePicker();
  const previousId = activeProfile?.id;
  activeProfile = state.profiles.find(profile => profile.id === id);
  byId("accounts-overview").hidden = Boolean(activeProfile);
  byId("profile-dashboard").hidden = !activeProfile;
  if (!activeProfile) {
    renderAccounts();
    if (focus) {
      const previousTile = byId("profile-list").querySelector(`[data-profile-id="${previousId}"]`);
      (previousTile || byId("accounts-title")).focus({ preventScroll: true });
    }
    return;
  }

  renderProfileTitle(activeProfile);
  state.activeId = activeProfile.id;
  for (const panel of panels) panel.restore(activeProfile.stats);
  for (const panel of restocks) panel.restore(activeProfile[panel.key] ??= {});
  applyMetricSwitches();
  const now = new Date();
  for (const panel of calculators) panel.render(now);
  persist();
  if (focus) byId("profile-title").focus({ preventScroll: true });
}

function openProfile(id) {
  history.pushState({ statsAccountId: id, statsFromOverview: true }, "");
  showView(id, { focus: true });
  window.scrollTo(0, 0);
}

function returnToAccounts() {
  if (history.state?.statsFromOverview) {
    history.back();
  } else {
    history.replaceState({ statsAccountId: null }, "");
    showView(null, { focus: true });
    window.scrollTo(0, 0);
  }
}

const editor = byId("profile-editor");
const name = byId("profile-name");

function openEditor(mode, profile) {
  editorMode = mode;
  profileToRemove = profile;
  const deleting = mode === "delete";
  byId("profile-editor-title").textContent = {add: "Add account", rename: "Rename account", delete: "Remove account"}[mode];
  byId("profile-confirm").textContent = {add: "Add account", rename: "Save name", delete: "Remove"}[mode];
  byId("profile-name-field").hidden = deleting;
  const message = byId("profile-delete-message");
  message.hidden = !deleting;
  if (deleting) message.textContent = `Remove “${profile.name}” from the list? Add the same name again to restore its saved stats.`;
  name.required = !deleting;
  name.value = mode === "rename" ? activeProfile.name : "";
  editor.showModal();
  (deleting ? byId("profile-cancel") : name).focus();
  if (!deleting) name.select();
}

byId("profile-add").addEventListener("click", () => openEditor("add"));
byId("profile-back").addEventListener("click", returnToAccounts);
byId("profile-rename").addEventListener("click", () => openEditor("rename"));
byId("profile-cancel").addEventListener("click", () => editor.close());
byId("profile-form").addEventListener("submit", event => {
  event.preventDefault();
  const normalized = name.value.trim().replace(/\s+/g, " ");
  if (editorMode !== "delete" && !normalized) return name.focus();
  editor.close();
  if (editorMode === "add") {
    openProfile(addProfile(state, normalized).id);
  } else if (editorMode === "rename") {
    activeProfile.name = normalized;
    renderProfileTitle(activeProfile);
    persist();
  } else if (archiveProfile(state, profileToRemove)) {
    persist();
    renderAccounts();
    byId("profile-add").focus();
  }
});

const toolMenu = document.querySelector(".tool-menu");
document.addEventListener("pointerdown", event => {
  if (!toolMenu.contains(event.target)) toolMenu.open = false;
  if (!event.target.closest(".progress-inspector")) panels.forEach(panel => panel.hidePoint());
});
toolMenu.addEventListener("keydown", event => {
  if (event.key === "Escape") {
    toolMenu.open = false;
    toolMenu.querySelector("summary").focus();
  }
});

window.addEventListener("popstate", event => {
  if (editor.open) editor.close();
  showView(event.state?.statsAccountId, { focus: true });
});
const legacyTarget = ["#hatches", "#bubble", "#rebirth", "#shop-restock", "#dark-market-restock"].includes(location.hash)
  ? byId(location.hash.slice(1)) : null;
if (!Object.hasOwn(history.state ?? {}, "statsAccountId")) {
  const id = legacyTarget ? state.activeId ?? state.profiles[0]?.id : null;
  history.replaceState({ statsAccountId: id }, "");
}
showView(history.state.statsAccountId);
if (activeProfile) legacyTarget?.scrollIntoView();
persist();
setInterval(render, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
window.addEventListener("pageshow", render);
