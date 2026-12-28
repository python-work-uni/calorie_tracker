// Shared server-side dashboard data loader (Phase 7, P7-T1/P7-T2).
//
// Loads every source needed by the day view, History & Trends and
// gamification once per request, with independent reads running in parallel.
// Intentionally request-scoped only: no module-level memoisation, so each
// request sees fresh data (especially the process-local dev fallback store).

import { resolveAiConfig } from "./ai/config.ts";
import { localDateKey, shiftLocalDate } from "./dates.ts";
import { computeGamification, type GamificationSummary } from "./gamification.ts";
import {
  createPersistenceBackend,
  type AppSettings,
  type CardioSession,
  type FoodEntry,
  type PersistenceBackend,
  type WeightCheckIn,
} from "./persistence.ts";
import {
  buildCalorieSeries,
  buildWeightTrend,
  type CalorieSeries,
  type WeightTrend,
} from "./trends.ts";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type PublicSettings = Omit<AppSettings, "passcodeHash">;

export interface DayView {
  date: string;
  entries: FoodEntry[];
  target: {
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    kind: "limit" | "surplus";
  };
  settings: PublicSettings;
  // Non-secret effective provider/model summary (AC-3, P2-T5).
  aiConfigSummary: ReturnType<typeof resolveAiConfig>;
  // Phase 4 streak, weekly target-hit dots, and milestone badges (AC-32).
  gamification: GamificationSummary;
  // Phase 11 daily gym cardio sessions for the viewed date (P11-AC-3).
  cardioSessions: CardioSession[];
  cardioKcalTotal: number;
}

export interface TrendsData {
  series7: CalorieSeries;
  series30: CalorieSeries;
  weightCheckIns: WeightCheckIn[];
  weightTrend: WeightTrend;
  autoRecalcTdee: boolean;
}

export interface DashboardSnapshot {
  day: DayView;
  trends: TrendsData;
}

// Every mutating dashboard action returns the existing caller payload plus
// the freshly loaded day + trends snapshot (P7-AC-3).
export type DashboardMutationResult<T = Record<string, never>> = T & DashboardSnapshot;

export interface LoadDashboardDataInput {
  localDate: string;
  deviceToday?: string;
  todayLocalDate?: string;
  backend?: PersistenceBackend;
  env?: Record<string, string | undefined>;
}

function serverTodayLocalDate(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function resolveToday(input: LoadDashboardDataInput): string {
  if (input.todayLocalDate && ISO_DATE_RE.test(input.todayLocalDate)) {
    return input.todayLocalDate;
  }
  if (input.deviceToday && ISO_DATE_RE.test(input.deviceToday)) {
    return input.deviceToday;
  }
  return serverTodayLocalDate();
}

function currentGoalFromSettings(settings: AppSettings): {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  kind: "limit" | "surplus";
} {
  if (settings.manualGoal) return { ...settings.manualGoal, kind: "limit" };
  if (settings.goal) return settings.goal;
  // Matches the persistence fallback when no goal has ever been saved.
  return { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
}

function publicSettingsOf(settings: AppSettings): PublicSettings {
  return {
    foodDefaults: settings.foodDefaults,
    aiSettings: settings.aiSettings,
    theme: settings.theme,
    goal: settings.goal,
    manualGoal: settings.manualGoal,
    tdeeProfile: settings.tdeeProfile,
    tdeeGoalSelection: settings.tdeeGoalSelection,
    autoRecalcTdee: settings.autoRecalcTdee,
  };
}

export async function loadDashboardData(
  input: LoadDashboardDataInput,
): Promise<DashboardSnapshot> {
  const env = input.env ?? process.env;
  const backend = input.backend ?? createPersistenceBackend({ env });
  const { localDate } = input;
  const todayLocalDate = resolveToday(input);
  // Range-limited reads (P8-AC-1/P8-AC-4): only the anchor 30-day window for
  // charts, plus the today weekly-dot window when the anchor differs from
  // today. Never read full entry/snapshot history.
  const rangeStart = shiftLocalDate(localDate, -29);
  const coversTodayWindow =
    shiftLocalDate(localDate, -29) <= shiftLocalDate(todayLocalDate, -6) &&
    todayLocalDate <= localDate;

  // Independent reads run concurrently. Each backend operation is issued at
  // most once and its result is reused by day, AI config, trends and
  // gamification below (P7-AC-2). Legacy fake backends without
  // listCardioSessions are treated as empty with zero extra calls (P11-AC-3).
  const cardioRead: Promise<CardioSession[]> =
    typeof backend.listCardioSessions === "function"
      ? backend.listCardioSessions(localDate)
      : Promise.resolve([]);
  const [
    settings,
    entries,
    rangeEntries,
    rangeSnapshots,
    weightCheckIns,
    currentTarget,
    dailyTotals,
    cardioSessions,
  ] = await Promise.all([
    backend.getSettings(),
    backend.listEntries(localDate),
    backend.listEntriesInRange(rangeStart, localDate),
    backend.listSnapshotsInRange(rangeStart, localDate),
    backend.listWeightCheckIns(),
    backend.currentTarget(),
    backend.listDailyLogTotals(),
    cardioRead,
  ]);
  const cardioKcalTotal = cardioSessions.reduce(
    (sum, session) => sum + session.kcal,
    0,
  );

  // Gamification weekly dots need snapshots for [today-6, today]. When the
  // anchor range already covers that window (e.g. anchor == today), reuse the
  // single range read; otherwise issue one <=7-day window read (P8-AC-1).
  let weeklySnapshots = rangeSnapshots;
  if (!coversTodayWindow) {
    weeklySnapshots = await backend.listSnapshotsInRange(
      shiftLocalDate(todayLocalDate, -6),
      todayLocalDate,
    );
  }
  const gamificationSnapshots = coversTodayWindow
    ? rangeSnapshots
    : [...rangeSnapshots, ...weeklySnapshots];

  const currentGoal = currentGoalFromSettings(settings);
  const publicSettings = publicSettingsOf(settings);
  // Frozen day snapshot comes from the bounded range read; fall back to the
  // current target for a date with no stored snapshot (matches
  // resolveStoredTarget without an extra unbounded/point snapshot query).
  const resolvedTarget =
    rangeSnapshots.find((snapshot) => snapshot.date === localDate) ??
    ({ date: localDate, ...currentTarget } as const);

  const day: DayView = {
    date: localDate,
    entries,
    target: {
      kcal: resolvedTarget.kcal,
      proteinG: resolvedTarget.proteinG,
      carbsG: resolvedTarget.carbsG,
      fatG: resolvedTarget.fatG,
      kind: resolvedTarget.kind,
    },
    settings: publicSettings,
    aiConfigSummary: resolveAiConfig(env, settings.aiSettings),
    gamification: computeGamification({
      dailyTotals,
      // Today's protein goal needs the day's entries; reuse the already-loaded
      // anchor-day entries when the anchor is today (no extra backend read).
      entries: localDate === todayLocalDate ? entries : undefined,
      snapshots: gamificationSnapshots,
      currentGoal,
      todayLocalDate,
    }),
    cardioSessions,
    cardioKcalTotal,
  };

  const trends: TrendsData = {
    series7: buildCalorieSeries({
      entries: rangeEntries,
      snapshots: rangeSnapshots,
      currentGoal,
      anchorDate: localDate,
      days: 7,
    }),
    series30: buildCalorieSeries({
      entries: rangeEntries,
      snapshots: rangeSnapshots,
      currentGoal,
      anchorDate: localDate,
      days: 30,
    }),
    weightCheckIns,
    weightTrend: buildWeightTrend(weightCheckIns),
    autoRecalcTdee: settings.autoRecalcTdee,
  };

  return { day, trends };
}

// Range-limited trends loader used by getTrendsView (P8-AC-1): reads only the
// anchor 30-day entries/snapshot window, never full history.
export async function loadTrendsData(
  input: LoadDashboardDataInput,
): Promise<TrendsData> {
  const env = input.env ?? process.env;
  const backend = input.backend ?? createPersistenceBackend({ env });
  const { localDate } = input;
  const rangeStart = shiftLocalDate(localDate, -29);
  const [settings, rangeEntries, rangeSnapshots, weightCheckIns] = await Promise.all([
    backend.getSettings(),
    backend.listEntriesInRange(rangeStart, localDate),
    backend.listSnapshotsInRange(rangeStart, localDate),
    backend.listWeightCheckIns(),
  ]);
  const currentGoal = currentGoalFromSettings(settings);
  return {
    series7: buildCalorieSeries({
      entries: rangeEntries,
      snapshots: rangeSnapshots,
      currentGoal,
      anchorDate: localDate,
      days: 7,
    }),
    series30: buildCalorieSeries({
      entries: rangeEntries,
      snapshots: rangeSnapshots,
      currentGoal,
      anchorDate: localDate,
      days: 30,
    }),
    weightCheckIns,
    weightTrend: buildWeightTrend(weightCheckIns),
    autoRecalcTdee: settings.autoRecalcTdee,
  };
}
