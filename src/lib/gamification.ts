// Lightweight gamification engine (P4-T4, AC-24/AC-25/AC-32; U2).
// Pure functions; relative .ts imports only.

import { shiftLocalDate } from "./dates.ts";
import type { DailyGoalLike, TargetSnapshot } from "./dates.ts";
import type { FoodEntry } from "./store.ts";

export interface WeeklyDot {
  date: string;
  hasEntries: boolean;
  totalKcal: number;
  targetKcal: number;
  targetKind: "limit" | "surplus";
  status: "hit" | "miss" | "empty";
}

export interface MilestoneBadge {
  id: string;
  label: string;
  threshold: number;
  earned: boolean;
  progress: number;
}

export interface GamificationSummary {
  currentStreak: number;
  longestStreak: number;
  weeklyDots: WeeklyDot[];
  badges: MilestoneBadge[];
}

export function computeGamification(input: {
  entries: FoodEntry[];
  snapshots: TargetSnapshot[];
  currentGoal: DailyGoalLike;
  todayLocalDate: string;
}): GamificationSummary {
  const { entries, snapshots, currentGoal, todayLocalDate } = input;
  const active = entries.filter((e) => !e.deletedAt);
  const dayTotals = new Map<string, { kcal: number }>();
  for (const entry of active) {
    const existing = dayTotals.get(entry.localDate);
    if (existing) existing.kcal += entry.kcal;
    else dayTotals.set(entry.localDate, { kcal: entry.kcal });
  }

  // U2: current streak ends today, or yesterday if today has no entry yet.
  let currentStreak = 0;
  let cursor: string | null = null;
  if (dayTotals.has(todayLocalDate)) cursor = todayLocalDate;
  else {
    const yesterday = shiftLocalDate(todayLocalDate, -1);
    if (dayTotals.has(yesterday)) cursor = yesterday;
  }
  while (cursor && dayTotals.has(cursor)) {
    currentStreak += 1;
    cursor = shiftLocalDate(cursor, -1);
  }

  // Longest streak across all history (calendar arithmetic handles month/year).
  const dates = [...dayTotals.keys()].sort();
  let longestStreak = 0;
  let run = 0;
  let prev: string | null = null;
  for (const date of dates) {
    if (prev !== null && shiftLocalDate(prev, 1) === date) run += 1;
    else run = 1;
    if (run > longestStreak) longestStreak = run;
    prev = date;
  }

  // Weekly target-hit dots: 7 ascending days ending on today.
  const weeklyDots: WeeklyDot[] = [];
  for (let offset = -6; offset <= 0; offset++) {
    const date = shiftLocalDate(todayLocalDate, offset);
    const day = dayTotals.get(date);
    const hasEntries = day !== undefined;
    const totalKcal = day?.kcal ?? 0;
    const snapshot = snapshots.find((s) => s.date === date);
    const targetKcal = snapshot ? snapshot.kcal : currentGoal.kcal;
    const targetKind = snapshot ? snapshot.kind : currentGoal.kind;
    let status: WeeklyDot["status"];
    if (!hasEntries) status = "empty";
    else if (targetKind === "surplus") status = totalKcal >= targetKcal ? "hit" : "miss";
    else status = totalKcal <= targetKcal ? "hit" : "miss";
    weeklyDots.push({ date, hasEntries, totalKcal, targetKcal, targetKind, status });
  }

  const badges: MilestoneBadge[] = [7, 14, 30].map((threshold) => ({
    id: `${threshold}-day`,
    label: `${threshold}-day streak`,
    threshold,
    earned: longestStreak >= threshold,
    progress: Math.min(longestStreak, threshold),
  }));

  return { currentStreak, longestStreak, weeklyDots, badges };
}
