// Calorie-progress colour state (AC-7, Q-018).

export type GoalKind = "limit" | "surplus";
export type CalorieColour = "neutral" | "amber" | "red";

export function calorieColour(
  percentOfGoal: number,
  kind: GoalKind
): CalorieColour {
  if (percentOfGoal < 90) return "neutral";
  if (percentOfGoal <= 100) return "amber";
  // Above 100%: red only for limit goals (Maintenance/Cutting/manual).
  // Surplus (bulking) goals stay neutral; the overage amount is shown as text.
  return kind === "surplus" ? "neutral" : "red";
}
