export const byId = id => document.getElementById(id);
export const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
export const dateFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
export const dateTimeFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});

export function validDate(value) {
  const date = typeof value === "string" ? new Date(value) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

export function setDateValue(id, date) {
  const field = byId(id);
  field.dataset.value = date?.toISOString() || "";
  field.value = date ? dateTimeFormat.format(date) : "";
}

export const readDate = field => validDate(field.dataset.value);

export function dateField(id, label) {
  return `<div class="field">
    <label for="${id}">${label}</label>
    <div class="date-control">
      <input id="${id}" type="text" readonly aria-haspopup="dialog" aria-controls="${id}-picker" aria-expanded="false">
      <button class="date-control__open" type="button" data-date-for="${id}" aria-label="Choose ${label.toLowerCase()}" aria-haspopup="dialog" aria-controls="${id}-picker" aria-expanded="false"><svg class="icon" aria-hidden="true"><use href="#icon-calendar"></use></svg></button>
      <div class="date-picker" id="${id}-picker" role="dialog" aria-label="${label}" hidden></div>
    </div>
  </div>`;
}
