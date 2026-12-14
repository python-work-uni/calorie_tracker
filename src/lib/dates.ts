// Local-date handling and historical target resolution (AC-24, AC-25).

export interface TargetSnapshot {
  date: string; // YYYY-MM-DD local date
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  kind: "limit" | "surplus";
}

export type DailyGoalLike = Omit<TargetSnapshot, "date">;

// YYYY-MM-DD calendar date of `instant` in `timeZone` (IANA name).
export function localDateKey(instant: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(instant);
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// The target active on `localDate`: its frozen snapshot if one exists,
// otherwise the current goal. Past snapshots are never rewritten by a
// later goal change (AC-25) because callers store them per date.
export function targetForDate(
  snapshots: TargetSnapshot[],
  currentGoal: DailyGoalLike,
  localDate: string
): TargetSnapshot | DailyGoalLike {
  const found = snapshots.find((s) => s.date === localDate);
  return found ?? currentGoal;
}

// Previous/next calendar day for a YYYY-MM-DD key (pure date arithmetic
// in UTC on the key itself, so no timezone drift).
export function shiftLocalDate(localDate: string, deltaDays: number): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}-${pad(dt.getUTCDate())}`;
}
