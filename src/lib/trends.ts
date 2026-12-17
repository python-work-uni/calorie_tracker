// 7-day/30-day calorie analytics, weight trend line, and opt-in TDEE
// recalculation (P4-T3, AC-23/AC-24/AC-25/AC-26/AC-30).
// Pure functions; relative .ts imports only.

import { shiftLocalDate, type DailyGoalLike, type TargetSnapshot } from "./dates.ts";
import { calculateTdee, goalFromSelection, type DailyGoal, type GoalSelection, type TdeeProfile } from "./tdee.ts";
import type { FoodEntry, WeightCheckIn } from "./store.ts";

export interface CalorieSeriesPoint {
  date: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  hasEntries: boolean;
  target: TargetSnapshot;
}

export interface CalorieSeries {
  days: number;
  anchorDate: string;
  points: CalorieSeriesPoint[];
  loggedDaysCount: number;
  averageLoggedKcal: number;
  averageWindowKcal: number;
  averageLoggedMacros: { proteinG: number; carbsG: number; fatG: number };
}

export function buildCalorieSeries(input: {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  currentGoal: DailyGoalLike;
  anchorDate: string;
  days: number;
}): CalorieSeries {
  const { entries, snapshots, currentGoal, anchorDate, days } = input;
  const active = entries.filter((e) => !e.deletedAt);
  const points: CalorieSeriesPoint[] = [];

  for (let offset = -(days - 1); offset <= 0; offset++) {
    const date = shiftLocalDate(anchorDate, offset);
    const dayEntries = active.filter((e) => e.localDate === date);
    const snapshot = snapshots.find((s) => s.date === date);
    const target: TargetSnapshot = snapshot ?? { date, ...currentGoal };
    points.push({
      date,
      kcal: dayEntries.reduce((s, e) => s + e.kcal, 0),
      proteinG: dayEntries.reduce((s, e) => s + e.proteinG, 0),
      carbsG: dayEntries.reduce((s, e) => s + e.carbsG, 0),
      fatG: dayEntries.reduce((s, e) => s + e.fatG, 0),
      hasEntries: dayEntries.length > 0,
      target,
    });
  }

  const logged = points.filter((p) => p.hasEntries);
  const loggedDaysCount = logged.length;
  const totalKcal = points.reduce((s, p) => s + p.kcal, 0);
  const sum = (field: "proteinG" | "carbsG" | "fatG") =>
    logged.reduce((s, p) => s + p[field], 0);
  return {
    days,
    anchorDate,
    points,
    loggedDaysCount,
    averageLoggedKcal: loggedDaysCount > 0 ? logged.reduce((s, p) => s + p.kcal, 0) / loggedDaysCount : 0,
    averageWindowKcal: days > 0 ? totalKcal / days : 0,
    averageLoggedMacros: {
      proteinG: loggedDaysCount > 0 ? sum("proteinG") / loggedDaysCount : 0,
      carbsG: loggedDaysCount > 0 ? sum("carbsG") / loggedDaysCount : 0,
      fatG: loggedDaysCount > 0 ? sum("fatG") / loggedDaysCount : 0,
    },
  };
}

export interface WeightTrendPoint {
  id: string;
  localDate: string;
  weightKg: number;
  trendKg: number;
  note: string | null;
}

export interface WeightTrend {
  points: WeightTrendPoint[];
  startWeightKg: number | null;
  latestWeightKg: number | null;
  deltaKg: number | null;
}

export function buildWeightTrend(checkIns: WeightCheckIn[], windowSize?: number): WeightTrend {
  const sorted = [...checkIns].sort((a, b) => a.localDate.localeCompare(b.localDate));
  if (sorted.length === 0) {
    return { points: [], startWeightKg: null, latestWeightKg: null, deltaKg: null };
  }
  const points: WeightTrendPoint[] = sorted.map((w, index) => {
    const start = typeof windowSize === "number" && windowSize > 0
      ? Math.max(0, index - windowSize + 1)
      : 0;
    const window = sorted.slice(start, index + 1);
    const avg = window.reduce((s, item) => s + item.weightKg, 0) / window.length;
    return {
      id: w.id,
      localDate: w.localDate,
      weightKg: w.weightKg,
      trendKg: avg,
      note: w.note,
    };
  });
  const startWeightKg = sorted[0].weightKg;
  const latestWeightKg = sorted[sorted.length - 1].weightKg;
  return {
    points,
    startWeightKg,
    latestWeightKg,
    deltaKg: latestWeightKg - startWeightKg,
  };
}

export function recalculateTdeeForWeight(
  profile: TdeeProfile,
  selection: GoalSelection,
  newWeightKg: number,
): DailyGoal {
  if (typeof newWeightKg !== "number" || !Number.isFinite(newWeightKg) || newWeightKg <= 0) {
    throw new Error("newWeightKg must be a positive number.");
  }
  const result = calculateTdee({ ...profile, weightKg: newWeightKg });
  return goalFromSelection(result, selection);
}
