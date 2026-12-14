import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// AC-28, AC-29, AC-30 (Phase 1, T8). Contract assumed by these tests:
//   module src/lib/tdee.ts exports calculateTdee(profile) and
//   goalFromSelection(result, selection); see TASKS.md assumptions.
// Expected values are computed from the published formulas named in
// SPEC.md (Mifflin-St Jeor, Katch-McArdle, activity multipliers,
// Hamwi/Devine/Robinson/Miller), independently of any implementation.
// Tolerances absorb rounding-to-nearest-unit at display time only.

const maleProfile = {
  gender: "male",
  ageYears: 30,
  weightKg: 80,
  heightCm: 180,
  activityMultiplier: 1.55,
  // no bodyFatPercent -> Mifflin-St Jeor
};

test("AC-28: BMR without body fat % uses Mifflin-St Jeor (male)", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  // 10*80 + 6.25*180 - 5*30 + 5 = 1780
  approx(r.bmr, 1780, 0.5, "male Mifflin-St Jeor BMR");
});

test("AC-28: BMR with body fat % uses Katch-McArdle (female)", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee({
    gender: "female",
    ageYears: 40,
    weightKg: 65,
    heightCm: 165,
    activityMultiplier: 1.2,
    bodyFatPercent: 25,
  });
  // lean mass 65*0.75=48.75; 370 + 21.6*48.75 = 1423
  approx(r.bmr, 1423, 0.5, "female Katch-McArdle BMR");
  approx(r.tdeeByActivity.sedentary, 1707.6, 0.6, "sedentary TDEE (x1.2)");
});

test("AC-29: all five activity multipliers and weekly maintenance", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  approx(r.tdeeByActivity.sedentary, 2136, 0.5, "sedentary x1.2");
  approx(r.tdeeByActivity.light, 2447.5, 0.5, "light x1.375");
  approx(r.tdeeByActivity.moderate, 2759, 0.5, "moderate x1.55");
  approx(r.tdeeByActivity.heavy, 3070.5, 0.5, "heavy x1.725");
  approx(r.tdeeByActivity.athlete, 3382, 0.5, "athlete x1.9");
  approx(r.weeklyMaintenanceKcal, 19313, 1, "weekly maintenance at x1.55");
});

test("AC-29: macro tabs/splits use -500/+500 and exact energy percentages", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  approx(r.tabs.maintenance.kcal, 2759, 0.5, "maintenance kcal");
  approx(r.tabs.cutting.kcal, 2259, 0.5, "cutting kcal = maintenance - 500");
  approx(r.tabs.bulking.kcal, 3259, 0.5, "bulking kcal = maintenance + 500");

  const moderate = r.tabs.maintenance.splits.moderateCarb;
  approx(moderate.proteinG, 206.925, 1, "moderate-carb protein g (30% of kcal / 4)");
  approx(moderate.fatG, 107.294, 1, "moderate-carb fat g (35% of kcal / 9)");
  approx(moderate.carbsG, 241.413, 1, "moderate-carb carbs g (35% of kcal / 4)");

  for (const tab of Object.values(r.tabs)) {
    for (const split of Object.values(tab.splits)) {
      const energyG =
        split.proteinG * 4 + split.carbsG * 4 + split.fatG * 9;
      approx(energyG, tab.kcal, 12, "split grams reconstruct tab kcal (4/4/9)");
    }
  }
  // Lower Carb 40/40/20 and Higher Carb 30/20/50 energy shares at maintenance.
  const lower = r.tabs.maintenance.splits.lowerCarb;
  approx(lower.proteinG * 4, 2759 * 0.4, 8, "lower-carb protein energy 40%");
  approx(lower.carbsG * 4, 2759 * 0.2, 8, "lower-carb carbs energy 20%");
  const higher = r.tabs.maintenance.splits.higherCarb;
  approx(higher.fatG * 9, 2759 * 0.2, 8, "higher-carb fat energy 20%");
  approx(higher.carbsG * 4, 2759 * 0.5, 8, "higher-carb carbs energy 50%");
});

test("AC-29: BMI value and classification boundaries", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  approx(r.bmi.value, 24.691, 0.01, "BMI 80kg/180cm");
  assert.equal(r.bmi.classification, "normal", "BMI 18.5-24.9 is normal");

  const at = (kg) =>
    calculateTdee({ ...maleProfile, weightKg: kg }).bmi.classification;
  assert.equal(at(50), "underweight", "BMI ~15.4 is underweight");
  assert.equal(at(95), "overweight", "BMI ~29.3 is overweight");
  assert.equal(at(110), "obese", "BMI ~34.0 is obese");
});

test("AC-29: ideal-weight formulas (Hamwi/Devine/Robinson/Miller)", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  // 180cm = 70.866in, i.e. 10.866in over 5ft. Tolerance +-1kg absorbs
  // published rounding variants; exact parity is also manually spot-checked.
  approx(r.idealWeightKg.devine, 74.99, 1, "Devine male 180cm");
  approx(r.idealWeightKg.hamwi, 77.44, 1, "Hamwi male 180cm");
  approx(r.idealWeightKg.robinson, 72.65, 1, "Robinson male 180cm");
  approx(r.idealWeightKg.miller, 71.52, 1, "Miller male 180cm");
});

test("AC-29: maximum muscular potential is present, finite, height-monotonic", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee(maleProfile);
  assert.ok(
    typeof r.maxMuscularPotentialKg === "number" &&
      Number.isFinite(r.maxMuscularPotentialKg) &&
      r.maxMuscularPotentialKg > 0,
    `maxMuscularPotentialKg must be a positive finite number, got ${r.maxMuscularPotentialKg}`
  );
  const taller = calculateTdee({ ...maleProfile, heightCm: 190 });
  assert.ok(
    taller.maxMuscularPotentialKg > r.maxMuscularPotentialKg,
    "maximum muscular potential must increase with height"
  );
});

test("AC-28: non-positive weight/height/age are rejected, body fat out of range rejected", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  assert.throws(() => calculateTdee({ ...maleProfile, weightKg: 0 }), /weight/i);
  assert.throws(() => calculateTdee({ ...maleProfile, heightCm: -1 }), /height/i);
  assert.throws(() => calculateTdee({ ...maleProfile, ageYears: 0 }), /age/i);
  assert.throws(
    () => calculateTdee({ ...maleProfile, bodyFatPercent: 100 }),
    /body.?fat/i
  );
});

test("AC-30: Set as my daily goal applies tab+split/custom offset with limit-vs-surplus kind", async () => {
  const { calculateTdee, goalFromSelection } = await loadModule(
    "../src/lib/tdee.ts",
    ["calculateTdee", "goalFromSelection"]
  );
  const r = calculateTdee(maleProfile);

  const cutting = goalFromSelection(r, { tab: "cutting", split: "moderateCarb" });
  approx(cutting.kcal, 2259, 0.5, "cutting goal kcal");
  assert.equal(cutting.kind, "limit", "cutting goal kind must be limit");
  approx(cutting.proteinG, 169.425, 1, "cutting moderate-carb protein g");

  const bulking = goalFromSelection(r, { tab: "bulking", split: "lowerCarb" });
  approx(bulking.kcal, 3259, 0.5, "bulking goal kcal");
  assert.equal(bulking.kind, "surplus", "bulking goal kind must be surplus");

  const customUp = goalFromSelection(r, { customOffsetKcal: 300 });
  approx(customUp.kcal, 3059, 0.5, "custom +300 goal kcal");
  assert.equal(customUp.kind, "surplus", "positive custom offset kind must be surplus");

  const customDown = goalFromSelection(r, { customOffsetKcal: -200 });
  approx(customDown.kcal, 2559, 0.5, "custom -200 goal kcal");
  assert.equal(customDown.kind, "limit", "negative custom offset kind must be limit");
});
