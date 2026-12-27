"use client";

import { useState } from "react";
import {
  ACTIVITY_LEVELS,
  calculateTdee,
  goalFromSelection,
  type DailyGoal,
  type GoalSelection,
  type TdeeProfile,
  type TdeeResult,
} from "@/lib/tdee";
import { r0, r1 } from "./dashboard-shared";

export default function TdeeCalculatorBody({
  onSetGoal,
  onOverride,
}: {
  onSetGoal: (
    g: DailyGoal,
    meta: { profile: TdeeProfile; selection: GoalSelection },
  ) => Promise<void>;
  onOverride: (g: { kcal: number; proteinG: number; carbsG: number; fatG: number }) => Promise<void>;
}) {
  const [gender, setGender] = useState<"male" | "female">("male");
  const [ageYears, setAgeYears] = useState("30");
  const [weightKg, setWeightKg] = useState("80");
  const [heightCm, setHeightCm] = useState("180");
  const [multiplier, setMultiplier] = useState("1.55");
  const [bodyFat, setBodyFat] = useState("");
  const [customOffset, setCustomOffset] = useState("");
  const [result, setResult] = useState<TdeeResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ovKcal, setOvKcal] = useState("");
  const [ovP, setOvP] = useState("");
  const [ovC, setOvC] = useState("");
  const [ovF, setOvF] = useState("");

  function buildProfile(): TdeeProfile {
    return {
      gender,
      ageYears: Number(ageYears),
      weightKg: Number(weightKg),
      heightCm: Number(heightCm),
      activityMultiplier: Number(multiplier),
      bodyFatPercent: bodyFat ? Number(bodyFat) : undefined,
    };
  }

  function compute() {
    setCalcError(null);
    try {
      setResult(calculateTdee(buildProfile()));
    } catch (err) {
      setResult(null);
      setCalcError(err instanceof Error ? err.message : "Check the inputs.");
    }
  }

  async function setGoal(sel: GoalSelection) {
    if (!result) return;
    await onSetGoal(goalFromSelection(result, sel), { profile: buildProfile(), selection: sel });
    setNotice("Daily goal updated for the viewed date.");
  }

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };
  const inp = sel;

  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Gender
          <select style={sel} value={gender} onChange={(e) => setGender(e.target.value as "male" | "female")}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <label>Age (years)<input style={inp} type="number" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} /></label>
        <label>Weight (kg)<input style={inp} type="number" step="any" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></label>
        <label>Height (cm)<input style={inp} type="number" step="any" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} /></label>
        <label>Activity
          <select style={sel} value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a.key} value={a.multiplier}>{a.label} ({a.multiplier})</option>
            ))}
          </select>
        </label>
        <label>Body fat % (optional)<input style={inp} type="number" step="any" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} /></label>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        onClick={compute}
        style={{ marginTop: 12 }}
      >
        Calculate
      </button>
      {calcError ? <p role="alert" style={{ color: "var(--danger)" }}>{calcError}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {result ? (
        <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
          <div>BMR {r0(result.bmr)} kcal · Maintenance {r0(result.tabs.maintenance.kcal)} kcal/day ({r0(result.weeklyMaintenanceKcal)}/week)</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Sedentary {r0(result.tdeeByActivity.sedentary)} · Light {r0(result.tdeeByActivity.light)} · Moderate {r0(result.tdeeByActivity.moderate)} · Heavy {r0(result.tdeeByActivity.heavy)} · Athlete {r0(result.tdeeByActivity.athlete)}
          </div>
          <div>BMI {r1(result.bmi.value)} ({result.bmi.classification})</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Ideal weight — Hamwi {r1(result.idealWeightKg.hamwi)}kg · Devine {r1(result.idealWeightKg.devine)}kg · Robinson {r1(result.idealWeightKg.robinson)}kg · Miller {r1(result.idealWeightKg.miller)}kg · Max muscular potential (Berkhan, weight at 5% body fat) {r1(result.maxMuscularPotentialKg)}kg
          </div>
          {(["maintenance", "cutting", "bulking"] as const).map((tab) => (
            <div key={tab} className="card" style={{ padding: 12 }}>
              <strong style={{ textTransform: "capitalize" }}>{tab}</strong> — {r0(result.tabs[tab].kcal)} kcal
              {(["moderateCarb", "lowerCarb", "higherCarb"] as const).map((split) => {
                const s = result.tabs[tab].splits[split];
                const label = split === "moderateCarb" ? "Moderate Carb 30/35/35" : split === "lowerCarb" ? "Lower Carb 40/40/20" : "Higher Carb 30/20/50";
                return (
                  <div key={split} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                    <span style={{ fontSize: 14 }}>{label}: P {r1(s.proteinG)}g · C {r1(s.carbsG)}g · F {r1(s.fatG)}g</span>
                    <button type="button" className="btn btn-secondary" onClick={() => void setGoal({ tab, split })}>Set as my daily goal</button>
                  </div>
                );
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
            <label>Custom offset (kcal)
              <input style={inp} type="number" value={customOffset} onChange={(e) => setCustomOffset(e.target.value)} />
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => void setGoal({ customOffsetKcal: Number(customOffset || 0) })}>Set custom goal</button>
          </div>
        </div>
      ) : null}

      <h3 style={{ fontSize: 15 }}>Manual target override</h3>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Calories (kcal)<input style={inp} type="number" value={ovKcal} onChange={(e) => setOvKcal(e.target.value)} /></label>
        <label>Protein (g)<input style={inp} type="number" value={ovP} onChange={(e) => setOvP(e.target.value)} /></label>
        <label>Carbs (g)<input style={inp} type="number" value={ovC} onChange={(e) => setOvC(e.target.value)} /></label>
        <label>Fat (g)<input style={inp} type="number" value={ovF} onChange={(e) => setOvF(e.target.value)} /></label>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        style={{ marginTop: 10 }}
        onClick={async () => {
          await onOverride({ kcal: Number(ovKcal), proteinG: Number(ovP), carbsG: Number(ovC), fatG: Number(ovF) });
          setNotice("Manual override saved (applies as the viewed date's limit goal).");
        }}
      >
        Save override
      </button>
    </>
  );
}
