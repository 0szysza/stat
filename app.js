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
    button.className = "dashboard-button profile-button";
    button.dataset.profileId = profile.id;
    button.textContent = profile.name;
    button.setAttribute("aria-pressed", String(profile === activeProfile));
    button.setAttribute("aria-controls", "profile-dashboard");
    button.addEventListener("click", () => {
      if (profile === activeProfile) return;
      selectProfile(profile.id);
      byId("profile-list").querySelector('[aria-pressed="true"]').focus();
    });
    return button;
  }));
}

function selectProfile(id) {
  closeDatePicker();
  activeProfile = state.profiles.find(profile => profile.id === id) || state.profiles[0];
  state.activeId = activeProfile?.id ?? null;
  byId("profile-dashboard").hidden = !activeProfile;
  byId("profile-empty").hidden = Boolean(activeProfile);
  byId("profile-actions").hidden = !activeProfile;
  renderAccounts();
  if (activeProfile) {
    for (const panel of panels) panel.restore(activeProfile.stats);
    restock.restore(activeProfile.restock);
  }
  persist();
  render();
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
byId("profile-rename").addEventListener("click", () => openEditor("rename"));
byId("profile-delete").addEventListener("click", () => openEditor("delete"));
byId("profile-cancel").addEventListener("click", () => editor.close());
byId("profile-form").addEventListener("submit", event => {
  event.preventDefault();
  const normalized = name.value.trim().replace(/\s+/g, " ");
  if (editorMode !== "delete" && !normalized) return name.focus();
  let selected = activeProfile?.id;
  if (editorMode === "add") selected = addProfile(state, normalized).id;
  if (editorMode === "rename") activeProfile.name = normalized;
  if (editorMode === "delete") {
    const index = state.profiles.indexOf(activeProfile);
    state.profiles.splice(index, 1);
    selected = state.profiles[Math.min(index, state.profiles.length - 1)]?.id;
  }
  editor.close();
  selectProfile(selected);
  (byId("profile-list").querySelector('[aria-pressed="true"]') || byId("profile-add")).focus();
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

selectProfile(state.activeId);
if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
setInterval(render, 1000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) render(); });
window.addEventListener("pageshow", render);
