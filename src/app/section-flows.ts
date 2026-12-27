// Phase 10: TDEE action flows are dynamically loaded from their Dashboard
// callbacks so the server-action calls and messages stay out of the initial
// dashboard JS while callback prop identity stays stable.
import type { DailyGoal, GoalSelection, TdeeProfile } from "@/lib/tdee";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import { todayKey } from "./dashboard-shared";

export async function setGoalFlow(
  date: string,
  goal: DailyGoal,
  meta: { profile: TdeeProfile; selection: GoalSelection },
): Promise<DashboardSnapshot> {
  const { applyGoal } = await import("./actions");
  return applyGoal(date, goal, meta, todayKey());
}

export async function overrideGoalFlow(
  date: string,
  goal: { kcal: number; proteinG: number; carbsG: number; fatG: number },
): Promise<DashboardSnapshot> {
  const { overrideGoal } = await import("./actions");
  return overrideGoal(goal, date, todayKey());
}
