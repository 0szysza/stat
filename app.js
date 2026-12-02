import { createNumberControls } from "./number-controls.mjs";
import { createDatePicker } from "./date-picker.mjs";
import { stepAmount } from "./amounts.mjs";
import { byId, readDate, setDateValue } from "./dashboard-ui.mjs";
import { addProfile, loadProfiles, metrics, profileStorageKey } from "./profile-state.mjs";
import { createStatPanel } from "./stat-panel.mjs";
import { createRestockPanel } from "./restock.js";

let storage;
try {
  storage = window.localStorage;
} catch {
  // The dashboard also works when storage is disabled.
}

const state = loadProfiles(storage);
let activeProfile;
let editorMode;
const { init: initNumberControls } = createNumberControls({
  isAmountInput: input => input.hasAttribute("data-stat-amount"),
  stepAmount,
});
const actions = { onChange: update, closeDatePicker: () => closeDatePicker() };
const panels = Object.entries(metrics).map(([key, config]) => createStatPanel(key, config, actions));
byId("metric-inputs").append(...panels.map(panel => panel.inputCard));
byId("metric-results").append(...panels.map(panel => panel.resultCard));

const restock = createRestockPanel(byId("shop-restock"), byId("shop-results"), actions);
const { close: closeDatePicker } = createDatePicker({
  ids: [...panels.flatMap(panel => panel.dateIds), "restock-start"],
  readDate, setDateValue, initNumberControls, onChange: update,
});
initNumberControls(byId("profile-dashboard"));
panels.forEach(panel => panel.connect());
restock.connect();

function persist() {
  try {
    storage?.setItem(profileStorageKey, JSON.stringify(state));
  } catch {
    // Keep unavailable storage from interrupting calculations.
  }
}

function render() {
  if (!activeProfile) return;
  const now = new Date();
  for (const panel of panels) panel.render(now);
  restock.render(now);
}

function update() {
  for (const panel of panels) panel.capture();
  restock.capture();
  persist();
  render();
}

function renderAccounts() {
  const selector = byId("profile-list");
  selector.replaceChildren(...state.profiles.map(profile => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "profile-tile";
    button.dataset.profileId = profile.id;
    button.innerHTML = '<span class="profile-tile__icon"><svg class="icon" aria-hidden="true"><use href="#icon-user"></use></svg></span>';
    const label = document.createElement("span");
    label.textContent = profile.name;
    button.append(label);
    button.setAttribute("aria-controls", "profile-dashboard");
    button.addEventListener("click", () => openProfile(profile.id));
    return button;
  }));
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

  byId("profile-title").textContent = activeProfile.name;
  state.activeId = activeProfile.id;
  for (const panel of panels) panel.restore(activeProfile.stats);
  restock.restore(activeProfile.restock);
  persist();
  render();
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

function openEditor(mode) {
  editorMode = mode;
  const deleting = mode === "delete";
  byId("profile-editor-title").textContent = {add: "Add account", rename: "Rename account", delete: "Delete account"}[mode];
  byId("profile-confirm").textContent = {add: "Add account", rename: "Save name", delete: "Delete account"}[mode];
  byId("profile-name-field").hidden = deleting;
  byId("profile-delete-message").hidden = !deleting;
  if (deleting) byId("profile-delete-message").textContent = `Delete “${activeProfile.name}” and its saved stats?`;
  name.required = !deleting;
  name.value = mode === "rename" ? activeProfile.name : "";
  editor.showModal();
  (deleting ? byId("profile-cancel") : name).focus();
  if (!deleting) name.select();
}

byId("profile-add").addEventListener("click", () => openEditor("add"));
byId("profile-back").addEventListener("click", returnToAccounts);
byId("profile-rename").addEventListener("click", () => openEditor("rename"));
byId("profile-delete").addEventListener("click", () => openEditor("delete"));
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
    byId("profile-title").textContent = normalized;
    persist();
  } else {
    state.profiles.splice(state.profiles.indexOf(activeProfile), 1);
    state.activeId = state.profiles[0]?.id ?? null;
    persist();
    returnToAccounts();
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

window.addEventListener("popstate", event => showView(event.state?.statsAccountId, { focus: true }));
const legacyTarget = ["#hatches", "#bubble", "#rebirth", "#shop-restock"].includes(location.hash)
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
