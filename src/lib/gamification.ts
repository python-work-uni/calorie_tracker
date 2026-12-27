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

export interface DailyQuest {
  id: "log" | "protein" | "calories";
  label: string;
  done: boolean;
}

export interface GamificationSummary {
  currentStreak: number;
  longestStreak: number;
  weeklyDots: WeeklyDot[];
  badges: MilestoneBadge[];
  // Light game layer added for the Hallmark UI pass (RYA-77). Every value is
  // derived from logged entries, so the level and goals stay honest.
  daysLogged: number;
  xp: number;
  level: number;
  xpIntoLevel: number;
  xpForNextLevel: number;
  todayQuests: DailyQuest[];
}

export const XP_PER_LOGGED_DAY = 10;
export const XP_PER_BADGE = 25;
export const XP_PER_LEVEL = 100;

export function computeGamification(input: {
  entries?: FoodEntry[];
  dailyTotals?: Array<{ localDate: string; kcal: number }>;
  snapshots: TargetSnapshot[];
  currentGoal: DailyGoalLike;
  todayLocalDate: string;
}): GamificationSummary {
  const { snapshots, currentGoal, todayLocalDate } = input;
  // Protein is only known when full entries are supplied (or when the caller
  // forwards today's entries). The lightweight dailyTotals path (P8-AC-2)
  // carries date + kcal only, so it cannot mark the protein goal done.
  const hasEntries = Array.isArray(input.entries);
  const dayTotals = new Map<string, { kcal: number; proteinG?: number }>();
  if (Array.isArray(input.dailyTotals)) {
    for (const total of input.dailyTotals) {
      dayTotals.set(total.localDate, { kcal: total.kcal });
    }
    // When full entries are also supplied (e.g. today's day view), record
    // today's protein total from them without changing kcal totals.
    if (hasEntries) {
      let todayProtein = 0;
      let todayHasEntry = false;
      for (const entry of input.entries!) {
        if (entry.deletedAt) continue;
        if (entry.localDate !== todayLocalDate) continue;
        todayHasEntry = true;
        todayProtein += entry.proteinG;
      }
      if (todayHasEntry) {
        const existing = dayTotals.get(todayLocalDate);
        if (existing) existing.proteinG = todayProtein;
      }
    }
  } else {
    const active = (input.entries ?? []).filter((e) => !e.deletedAt);
    for (const entry of active) {
      const existing = dayTotals.get(entry.localDate);
      if (existing) {
        existing.kcal += entry.kcal;
        existing.proteinG = (existing.proteinG ?? 0) + entry.proteinG;
      } else {
        dayTotals.set(entry.localDate, { kcal: entry.kcal, proteinG: entry.proteinG });
      }
    }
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

  // Today's goals use the same entries, snapshot and limit/surplus rule as
  // the weekly dots; a protein target is met when the day's total reaches it.
  const todayTotal = dayTotals.get(todayLocalDate);
  const todaySnapshot = snapshots.find((s) => s.date === todayLocalDate);
  const todayProteinTarget = todaySnapshot ? todaySnapshot.proteinG : currentGoal.proteinG;
  const todayDot = weeklyDots.find((d) => d.date === todayLocalDate);
  const todayQuests: DailyQuest[] = [
    { id: "log", label: "Log a meal", done: todayTotal !== undefined },
    {
      id: "protein",
      label: "Reach your protein target",
      done:
        todayTotal !== undefined &&
        todayTotal.proteinG !== undefined &&
        todayProteinTarget > 0 &&
        todayTotal.proteinG >= todayProteinTarget,
    },
    {
      id: "calories",
      label: "Land on your calorie target",
      done: todayDot?.status === "hit",
    },
  ];

  // XP is 10 per distinct day logged plus 25 per earned milestone badge.
  // Each level costs 100 XP; level 1 starts at 0 XP.
  const daysLogged = dayTotals.size;
  const earnedBadges = badges.filter((b) => b.earned).length;
  const xp = daysLogged * XP_PER_LOGGED_DAY + earnedBadges * XP_PER_BADGE;
  const level = Math.floor(xp / XP_PER_LEVEL) + 1;
  const xpIntoLevel = xp % XP_PER_LEVEL;

  return {
    currentStreak,
    longestStreak,
    weeklyDots,
    badges,
    daysLogged,
    xp,
    level,
    xpIntoLevel,
    xpForNextLevel: XP_PER_LEVEL,
    todayQuests,
  };
}
