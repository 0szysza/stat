import { calculate, calculateInterval, restoreSnapshot } from "./calc.mjs";
import { parseAmount, formatAmount } from "./amounts.mjs";
import { byId, dateField, dateFormat, dateTimeFormat, readDate, setDateValue, timeFormat, validDate } from "./dashboard-ui.mjs";

const options = { goal: "Reach a goal", duration: "For a duration", until: "Until a time" };
const inputs = ["current", "target", "amount", "minutes", "hours", "intervalMinutes"];
const numbers = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });
const formatDuration = ms => {
  if (ms === null) return "No pace";
  const minutes = Math.ceil(ms / 60000);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}h ${String(minutes % 60).padStart(2, "0")}m` : `${minutes}m`;
};

export function createStatPanel(key, { label, unit, shortcuts, option: defaultOption }, { onChange, closeDatePicker }) {
  const field = name => byId(`${key}-${name}`);
  const amountInput = (name, caption, step = "1") => `
    <div class="field"><label for="${key}-${name}">${caption}</label>
      <input id="${key}-${name}" ${shortcuts ? 'type="text" data-stat-amount placeholder="e.g. 1.5M"' : `type="number" min="0" step="${step}"`} autocomplete="off">
    </div>`;
  const inputCard = document.createElement("section");
  inputCard.id = key;
  inputCard.className = "account-card dashboard-card";
  inputCard.setAttribute("aria-labelledby", `${key}-heading`);
  inputCard.innerHTML = `
    <h3 id="${key}-heading">${label}</h3>
    <fieldset class="calculation-options" id="${key}-option">
      <legend>Calculation</legend>
      <div class="calculation-options__choices">
        ${Object.entries(options).map(([name, text]) => `<label class="calculation-option">
          <input type="radio" name="${key}-option" value="${name}"><span>${text}</span>
        </label>`).join("")}
      </div>
    </fieldset>
    <div class="dashboard-fields">
      ${amountInput("current", `Starting ${unit}`)}
      <div id="${key}-target-field">${amountInput("target", "Target")}</div>
    </div>
    <div class="pace-fields">
      ${amountInput("amount", `${label} gained`, "any")}
      <span class="pace-fields__per" aria-hidden="true">per</span>
      <div class="field"><label for="${key}-minutes">Minutes</label><input id="${key}-minutes" type="number" min="0.01" step="any" inputmode="decimal"></div>
    </div>
    <div id="${key}-snapshot-field">${dateField(`${key}-snapshot`, "Counts recorded at")}</div>
    <div class="dashboard-fields" id="${key}-duration-fields">
      <div class="field"><label for="${key}-hours">Hours</label><input id="${key}-hours" type="number" min="0" step="any" inputmode="decimal"></div>
      <div class="field"><label for="${key}-intervalMinutes">Minutes</label><input id="${key}-intervalMinutes" type="number" min="0" max="59" step="1" inputmode="numeric"></div>
    </div>
    <div id="${key}-end-field">${dateField(`${key}-end`, "End date and time")}</div>`;

  const resultCard = document.createElement("section");
  resultCard.className = "account-card dashboard-card";
  resultCard.setAttribute("aria-labelledby", `${key}-result-heading`);
  resultCard.innerHTML = `
    <h3 id="${key}-result-heading">${label}</h3>
    <p class="dashboard-placeholder" id="${key}-placeholder">—</p>
    <div id="${key}-result" hidden>
      <div id="${key}-progress">
        <div class="progress-line"><span id="${key}-progress-label"></span><strong id="${key}-percent"></strong></div>
        <div class="progress-inspector">
        <div class="progress-track" id="${key}-track" role="progressbar" tabindex="0" aria-label="${label} progress" aria-description="Hover, tap or use the arrow keys to inspect progress" aria-describedby="${key}-tooltip" aria-valuemin="0" aria-valuemax="100"><span id="${key}-bar"></span></div>
        <span class="progress-hover-marker" id="${key}-marker" hidden aria-hidden="true"></span>
        <div class="progress-tooltip" id="${key}-tooltip" role="tooltip" hidden>
          <div class="progress-tooltip__head"><strong id="${key}-point-position"></strong><span id="${key}-point-count"></span></div>
          <div class="progress-tooltip__row"><span>At this point</span><strong id="${key}-point-time"></strong></div>
          <div class="progress-tooltip__row" id="${key}-point-gain-row"><span>Gained</span><strong id="${key}-point-gain"></strong></div>
        </div>
        </div>
      </div>
      <div class="eta-block"><span id="${key}-eta-label"></span><strong id="${key}-eta"></strong><small id="${key}-eta-date"></small></div>
      <div class="stat-grid">
        <div class="stat"><span id="${key}-remaining-label"></span><strong id="${key}-remaining"></strong></div>
        <div class="stat"><span id="${key}-time-left-label">Time left</span><strong id="${key}-time-left"></strong></div>
        <div class="stat stat--wide"><span>Estimated now</span><strong id="${key}-projected"></strong></div>
      </div>
    </div>
    <p id="${key}-message" class="account-message" role="status"></p>`;

  let state;
  let inspection;
  let position;
  const modeKey = option => option === "goal" ? "goal" : "interval";
  const count = value => shortcuts ? formatAmount(value) : numbers.format(value);
  const readAmount = name => shortcuts ? parseAmount(field(name).value) : field(name).value === "" ? NaN : Number(field(name).value);
  const write = (name, value) => {
    if (field(name).textContent !== value) field(name).textContent = value;
  };

  function capture() {
    const values = Object.fromEntries(inputs.map(name => [name, field(name).value]));
    values.snapshot = field("snapshot").dataset.value;
    values.end = field("end").dataset.value;
    state[modeKey(state.option)] = values;
  }

  function apply() {
    const values = state[modeKey(state.option)] || {};
    for (const [name, fallback] of Object.entries({ current: "0", target: "", amount: "", minutes: "10", hours: "2", intervalMinutes: "0" })) {
      field(name).value = typeof values[name] === "string" ? values[name] : fallback;
    }
    const snapshot = validDate(values.snapshot) || restoreSnapshot();
    const duration = Number(field("hours").value) * 60 + Number(field("intervalMinutes").value);
    const fallbackEnd = new Date(snapshot.getTime() + (Number.isFinite(duration) && duration > 0 ? duration : 120) * 60000);
    setDateValue(`${key}-snapshot`, snapshot);
    setDateValue(`${key}-end`, validDate(values.end) || (state.option === "until" && Number.isFinite(fallbackEnd.getTime()) ? fallbackEnd : null));
    field("option").querySelector(`input[value="${state.option}"]`).checked = true;
    field("target-field").hidden = state.option !== "goal";
    field("snapshot-field").hidden = state.option === "duration";
    field("duration-fields").hidden = state.option !== "duration";
    field("end-field").hidden = state.option !== "until";
    hidePoint();
    capture();
  }

  function hidePoint() {
    position = undefined;
    field("tooltip").hidden = true;
    field("marker").hidden = true;
  }

  function showPoint(rawPercent) {
    if (!inspection) return;
    const { result, snapshot, current, target, amount, minutes, isInterval } = inspection;
    position = Math.max(0, Math.min(100, Math.round(rawPercent * 10) / 10));
    const fraction = position / 100;
    const gain = Math.floor(result.totalGain * fraction);
    const pointCount = isInterval ? Math.floor(current + result.totalGain * fraction) : Math.round(target * fraction);
    const pointDate = new Date(snapshot.getTime() + (isInterval
      ? (result.eta - snapshot) * fraction
      : pointCount === current ? 0 : (pointCount - current) * minutes / amount * 60000));
    write("point-position", `${position.toFixed(1)}%`);
    write("point-count", count(pointCount));
    write("point-time", Number.isFinite(pointDate.getTime()) ? dateTimeFormat.format(pointDate) : "Unavailable");
    field("point-gain-row").hidden = !isInterval;
    if (isInterval) write("point-gain", `≈ ${count(gain)}`);
    const tooltip = field("tooltip");
    const width = field("track").clientWidth;
    const x = width * fraction;
    tooltip.hidden = false;
    field("marker").hidden = false;
    const halfWidth = tooltip.offsetWidth / 2;
    tooltip.style.left = `${Math.max(halfWidth, Math.min(width - halfWidth, x))}px`;
    field("marker").style.left = `${x}px`;
  }

  function render(now) {
    const isInterval = state.option !== "goal";
    const fromNow = state.option === "duration";
    const snapshot = fromNow ? now : readDate(field("snapshot"));
    const current = readAmount("current");
    const target = readAmount("target");
    const amount = readAmount("amount");
    const minutes = Number(field("minutes").value);
    const common = { current, target, rebirths: amount, minutes, snapshot, now };
    const missing = ["current", "amount", "minutes", ...(!isInterval ? ["target"] : [])].some(name => !field(name).value.trim());
    const durationMinutes = Number(field("hours").value) * 60 + Number(field("intervalMinutes").value);
    const durationInvalid = fromNow && (durationMinutes <= 0 || ["hours", "intervalMinutes"].some(name => !field(name).validity.valid));
    const result = missing ? null : durationInvalid ? { error: "Enter a duration above zero. Minutes must be from 0 to 59." }
      : isInterval ? calculateInterval(state.option === "until" ? { ...common, end: readDate(field("end")) } : { ...common, durationMinutes })
        : calculate(common);
    const valid = Boolean(result && !result.error);
    inspection = valid && !fromNow ? { result, snapshot, current, target, amount, minutes, isInterval } : null;
    field("result").hidden = !valid;
    field("placeholder").hidden = valid || Boolean(result?.error);
    write("message", result?.error || "");
    if (!valid) return hidePoint();
    field("progress").hidden = fromNow;
    const percent = result.progress.toFixed(1);
    write("progress-label", isInterval ? "Interval progress" : "Estimated progress");
    write("percent", `${percent}%`);
    field("bar").style.width = `${result.progress}%`;
    field("track").setAttribute("aria-valuenow", percent);
    write("eta-label", isInterval ? `${label} at interval end` : result.reached ? "Estimated target reached" : "Estimated finish");
    const eta = result.eta && (isInterval ? result.eta : new Date(Math.round(result.eta.getTime() / 60000) * 60000));
    const displayEta = eta && Number.isFinite(eta.getTime()) ? eta : result.eta;
    write("eta", isInterval ? `≈ ${count(Math.floor(result.finalCount))}` : displayEta ? timeFormat.format(displayEta) : amount === 0 ? "No pace" : "Out of range");
    write("eta-date", isInterval ? `${result.reached ? "Ended" : "Ends"} ${dateTimeFormat.format(result.eta)}` : displayEta ? dateFormat.format(displayEta) : "");
    write("remaining-label", isInterval ? `${label} gained` : "Remaining");
    write("remaining", isInterval ? `≈ ${count(Math.floor(result.totalGain))}` : count(Math.ceil(result.remaining)));
    write("projected", `≈ ${count(Math.floor(result.projected))}`);
    write("time-left-label", fromNow ? "Duration" : "Time left");
    write("time-left", formatDuration(result.activeDuration));
    field("projected").title = `${numbers.format(Math.floor(result.projected))} ${unit}`;
    field("remaining").title = `${numbers.format(isInterval ? Math.floor(result.totalGain) : Math.ceil(result.remaining))} ${unit}`;
    field("eta").title = isInterval ? `${numbers.format(Math.floor(result.finalCount))} ${unit}` : "";
    if (position !== undefined) showPoint(position);
  }

  function connect() {
    field("option").addEventListener("change", event => {
      closeDatePicker();
      capture();
      const previous = modeKey(state.option);
      state.option = event.target.value;
      const next = modeKey(state.option);
      state[next] ||= { ...state[previous], snapshot: new Date().toISOString(), end: "" };
      apply();
      onChange();
    });
    for (const name of inputs) field(name).addEventListener("input", onChange);
    const track = field("track");
    const inspectPointer = event => {
      const rect = track.getBoundingClientRect();
      if (rect.width) showPoint((event.clientX - rect.left) / rect.width * 100);
    };
    track.addEventListener("pointermove", inspectPointer);
    track.addEventListener("pointerdown", inspectPointer);
    track.addEventListener("pointerleave", event => { if (event.pointerType !== "touch") hidePoint(); });
    track.addEventListener("focus", () => showPoint(position ?? inspection?.result.progress ?? 0));
    track.addEventListener("blur", hidePoint);
    track.addEventListener("keydown", event => {
      if (!["ArrowLeft", "ArrowRight", "Home", "End", "Escape"].includes(event.key)) return;
      event.preventDefault();
      if (event.key === "Escape") return hidePoint();
      const current = position ?? inspection?.result.progress ?? 0;
      showPoint(event.key === "Home" ? 0 : event.key === "End" ? 100 : current + (event.key === "ArrowRight" ? 0.1 : -0.1));
    });
  }

  function restore(stats) {
    state = stats[key] ||= {};
    if (!Object.hasOwn(options, state.option)) state.option = defaultOption;
    apply();
  }

  return { inputCard, resultCard, dateIds: [`${key}-snapshot`, `${key}-end`], connect, restore, capture, render, hidePoint };
}
