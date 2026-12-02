export function restoreRestockStart(settings) {
  const saved = settings.recordedAt ?? (settings.mode === "time" ? settings.selectedStart : settings.nowStart);
  const date = typeof saved === "string" ? new Date(saved) : null;
  return date && Number.isFinite(date.getTime()) ? date : null;
}

/** A shop's countdown measures elapsed time: one day is exactly 24 hours. */
export function calculateRestock(start, fields) {
  const startMs = start instanceof Date ? start.getTime() : NaN;
  if (!Number.isFinite(startMs)) return { error: "Choose a valid starting date and time." };
  const units = [["days", Infinity], ["hours", 23], ["minutes", 59]];
  const values = {};
  for (const [unit, max] of units) {
    const raw = fields[unit] ?? "";
    const value = String(raw).trim() === "" ? 0 : Number(raw);
    if (!Number.isSafeInteger(value) || value < 0 || value > max) {
      return { error: unit === "days" ? "Enter a whole number of days, zero or above."
        : `Enter ${unit} as a whole number from 0 to ${max}.` };
    }
    values[unit] = value;
  }
  const durationMs = (values.days * 1440 + values.hours * 60 + values.minutes) * 60000;
  const resetMs = startMs + durationMs;
  if (!Number.isSafeInteger(durationMs) || !Number.isFinite(new Date(resetMs).getTime())) {
    return { error: "This restock time is out of range. Enter a shorter duration." };
  }
  return { resetAt: new Date(resetMs), durationMs };
}

export function calculateRestockSchedule(first, cycleFields, now = new Date()) {
  const firstMs = first.resetAt.getTime();
  const cycle = calculateRestock(new Date(0), cycleFields);
  if (cycle.error) return cycle;
  if (cycle.durationMs === 0) return { error: "The restock interval must be above zero." };

  const elapsed = now.getTime() - firstMs;
  const cycles = elapsed < 0 ? 0 : Math.floor(elapsed / cycle.durationMs) + 1;
  const nextMs = firstMs + cycles * cycle.durationMs;
  const upcoming = [];
  for (let index = 0; index < 5; index += 1) {
    const date = new Date(nextMs + index * cycle.durationMs);
    if (!Number.isFinite(date.getTime())) break;
    upcoming.push(date);
  }
  if (!upcoming.length) return { error: "The next restock is out of range." };
  return {
    upcoming,
    startMs: cycles ? nextMs - cycle.durationMs : firstMs - first.durationMs,
  };
}
