import { calculateRestock, calculateRestockSchedule } from "./restock.mjs";
import { byId, dateField, dateFormat, dateTimeFormat, readDate, setDateValue, timeFormat, validDate } from "./dashboard-ui.mjs";

const units = { days: "", hours: 'max="23"', minutes: 'max="59"' };
const durationFields = (prefix, title) => `<fieldset class="restock-duration">
  <legend>${title}</legend>
  <div class="restock-fields">
    ${Object.entries(units).map(([unit, max]) => `<div class="field"><label for="${prefix}-${unit}">${unit}</label><input id="${prefix}-${unit}" type="number" min="0" ${max} step="1" inputmode="numeric" placeholder="0"></div>`).join("")}
  </div>
</fieldset>`;

export function createRestockPanel({ id, title, inputCard, resultCard }, { onChange, closeDatePicker }) {
  const field = name => byId(`${id}-${name}`);
  inputCard.innerHTML = `
    <h3 id="${id}-heading">${title}</h3>
    <div class="restock-inputs">
      ${durationFields(`${id}-next`, "Time until next restock")}
      ${durationFields(`${id}-cycle`, "Default restock interval")}
      <div class="restock-reference">
        <fieldset class="calculation-options" id="${id}-mode">
          <legend>Countdown starts</legend>
          <div class="calculation-options__choices calculation-options__choices--two">
            <label class="calculation-option"><input type="radio" name="${id}-mode" value="now" checked><span>From now</span></label>
            <label class="calculation-option"><input type="radio" name="${id}-mode" value="time"><span>From a time</span></label>
          </div>
        </fieldset>
        <div id="${id}-reference-now" class="restock-reference-now">
          <small id="${id}-reference-text"></small>
          <button type="button" class="dashboard-button" id="${id}-use-now">Use current time</button>
        </div>
        <div id="${id}-reference-time" hidden>${dateField(`${id}-start`, "Start date and time")}</div>
      </div>
    </div>`;
  resultCard.innerHTML = `
    <h3 id="${id}-result-heading">${title}</h3>
    <p class="dashboard-placeholder" id="${id}-placeholder">—</p>
    <p class="account-message" id="${id}-message" role="status"></p>
    <div class="restock-results" id="${id}-results" hidden>
      <div>
        <div class="eta-block"><span id="${id}-caption"></span><strong id="${id}-time"></strong><small id="${id}-date"></small></div>
        <div class="progress-track" role="progressbar" aria-label="Time elapsed until restock" aria-valuemin="0" aria-valuemax="100"><span id="${id}-bar"></span></div>
        <div class="stat"><span id="${id}-countdown-label">Time left</span><strong id="${id}-countdown"></strong></div>
      </div>
      <div id="${id}-timeline" hidden>
        <h4>Upcoming restocks</h4>
        <ol class="restock-timeline" id="${id}-upcoming"></ol>
      </div>
    </div>`;

  let state;
  let nowStart;
  let timelineKey;
  const mode = () => field("mode").querySelector("input:checked").value;
  const getFields = prefix => Object.fromEntries(Object.keys(units).map(unit => [unit, field(`${prefix}-${unit}`).value]));
  const empty = values => Object.values(values).every(value => value === "");
  const badInput = prefix => Object.keys(units).some(unit => field(`${prefix}-${unit}`).validity.badInput);
  const write = (name, value) => {
    if (field(name).textContent !== value) field(name).textContent = value;
  };

  function capture() {
    Object.assign(state, {
      mode: mode(), nowStart: nowStart.toISOString(), selectedStart: field("start").dataset.value,
      ...getFields("next"), cycle: getFields("cycle"),
    });
  }

  function syncMode() {
    const fromNow = mode() === "now";
    field("reference-now").hidden = !fromNow;
    field("reference-time").hidden = fromNow;
    write("reference-text", dateTimeFormat.format(nowStart));
  }

  function restore(saved) {
    state = saved;
    nowStart = validDate(saved.nowStart) || new Date();
    field("mode").querySelector(`input[value="${saved.mode === "time" ? "time" : "now"}"]`).checked = true;
    setDateValue(`${id}-start`, validDate(saved.selectedStart) || nowStart);
    for (const [prefix, values] of [["next", saved], ["cycle", saved.cycle]]) {
      for (const unit of Object.keys(units)) {
        const value = values?.[unit];
        field(`${prefix}-${unit}`).value = typeof value === "string" ? value : "";
      }
    }
    syncMode();
    capture();
  }

  function render(now) {
    const fromNow = mode() === "now";
    const start = fromNow ? nowStart : readDate(field("start"));
    const next = getFields("next");
    const cycle = getFields("cycle");
    const first = badInput("next") ? { error: "Enter the next restock delay in whole days, hours and minutes." }
      : empty(next) ? null : calculateRestock(start, next);
    const valid = first && !first.error;
    const schedule = badInput("cycle") ? { error: "Enter the restock interval in whole days, hours and minutes." }
      : valid && !empty(cycle) ? calculateRestockSchedule(first, cycle, now) : null;
    const recurring = schedule && !schedule.error;
    const invalidInput = result => result?.error || "";
    write("message", invalidInput(first) || invalidInput(schedule));
    field("placeholder").hidden = Boolean(first);
    field("results").hidden = !valid;
    if (!valid) return;

    const nextTime = recurring ? schedule.upcoming[0] : first.resetAt;
    const remaining = nextTime.getTime() - now.getTime();
    const duration = recurring ? nextTime.getTime() - schedule.startMs : first.durationMs;
    const progress = duration === 0 ? (remaining <= 0 ? 100 : 0) : Math.max(0, Math.min(100, (1 - remaining / duration) * 100));
    const total = Math.max(0, Math.ceil(remaining / 1000));
    const days = Math.floor(total / 86400);
    const hours = Math.floor(total % 86400 / 3600);
    const minutes = Math.floor(total % 3600 / 60);
    write("caption", remaining > 0 ? "Next restock at" : "Restocked at");
    write("time", timeFormat.format(nextTime));
    write("date", dateFormat.format(nextTime));
    write("countdown-label", remaining > 0 ? "Time left" : "Status");
    write("countdown", remaining > 0 ? `${days ? days + "d " : ""}${hours}h ${minutes}m ${total % 60}s` : "Restocked");
    field("bar").style.width = `${progress}%`;
    field("bar").parentElement.setAttribute("aria-valuenow", progress.toFixed(1));

    field("timeline").hidden = !recurring;
    if (!recurring) return;
    const dates = schedule.upcoming;
    const key = dates.map(date => date.getTime()).join(",");
    if (key === timelineKey) return;
    timelineKey = key;
    field("upcoming").replaceChildren(...dates.map((date, index) => {
      const row = document.createElement("li");
      const label = document.createElement("span");
      label.textContent = index === 0 ? "Next restock" : `Restock ${index + 1}`;
      const when = document.createElement("time");
      when.dateTime = date.toISOString();
      when.textContent = `~ ${dateTimeFormat.format(date)}`;
      row.append(label, when);
      return row;
    }));
  }

  function connect() {
    inputCard.addEventListener("input", event => {
      if (!event.target.matches('input[type="number"]') || event.target.closest(".date-picker")) return;
      if (event.target.id.startsWith(`${id}-next-`) && mode() === "now") {
        nowStart = new Date();
        syncMode();
      }
      onChange();
    });
    field("mode").addEventListener("change", () => {
      closeDatePicker();
      if (mode() === "now") nowStart = new Date();
      syncMode();
      onChange();
    });
    field("use-now").addEventListener("click", () => {
      nowStart = new Date();
      syncMode();
      onChange();
    });
  }

  return { connect, restore, capture, render, dateId: `${id}-start` };
}
