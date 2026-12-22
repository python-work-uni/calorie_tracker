import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Phase 4 / P4-T3 (AC-23, AC-24, AC-25, AC-26, AC-30).
// Covers 7-day & 30-day calorie series with frozen historical snapshots,
// metric weight trend line + delta, and opt-in automatic TDEE recalculation.

test("AC-25/AC-26/P4-T3: buildCalorieSeries produces 7-day and 30-day windows pairing each date with its frozen TargetSnapshot and computing averages", async () => {
  const trends = await loadModule("../src/lib/trends.ts", ["buildCalorieSeries"]);

  const currentGoal = { kcal: 2500, proteinG: 180, carbsG: 260, fatG: 70, kind: "surplus" };
  const snapshots = [
    { date: "2026-12-15", kcal: 1800, proteinG: 150, carbsG: 160, fatG: 60, kind: "limit" },
    { date: "2026-12-16", kcal: 1800, proteinG: 150, carbsG: 160, fatG: 60, kind: "limit" },
    { date: "2026-12-18", kcal: 2500, proteinG: 180, carbsG: 260, fatG: 70, kind: "surplus" },
  ];
  const entries = [
    {
      id: "t1",
      groupId: null,
      localDate: "2026-12-15",
      createdAt: "2026-12-15T10:00:00.000Z",
      name: "Lunch",
      kcal: 1700,
      proteinG: 140,
      carbsG: 150,
      fatG: 55,
      grams: null,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: null,
    },
    {
      id: "t2",
      groupId: null,
      localDate: "2026-12-18",
      createdAt: "2026-12-18T11:00:00.000Z",
      name: "Meal 1",
      kcal: 1200,
      proteinG: 100,
      carbsG: 120,
      fatG: 35,
      grams: null,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: null,
    },
    {
      id: "t3",
      groupId: null,
      localDate: "2026-12-18",
      createdAt: "2026-12-18T18:00:00.000Z",
      name: "Meal 2",
      kcal: 1400,
      proteinG: 90,
      carbsG: 150,
      fatG: 45,
      grams: null,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: null,
    },
    // Deleted entry must be excluded from totals.
    {
      id: "t4",
      groupId: null,
      localDate: "2026-12-18",
      createdAt: "2026-12-18T19:00:00.000Z",
      name: "Deleted cake",
      kcal: 900,
      proteinG: 10,
      carbsG: 100,
      fatG: 50,
      grams: null,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: "2026-12-18T19:05:00.000Z",
    },
  ];

  const s7 = trends.buildCalorieSeries({
    entries,
    snapshots,
    currentGoal,
    anchorDate: "2026-12-18",
    days: 7,
  });
  assert.equal(s7.days, 7);
  assert.equal(s7.points.length, 7);
  assert.equal(s7.points[0].date, "2026-12-12");
  assert.equal(s7.points[6].date, "2026-12-18");

  const d15 = s7.points.find((p) => p.date === "2026-12-15");
  assert.equal(d15.kcal, 1700);
  assert.equal(d15.hasEntries, true);
  assert.equal(d15.target.kcal, 1800, "past day must keep its frozen historical TargetSnapshot (AC-25)");
  assert.equal(d15.target.kind, "limit");

  const d18 = s7.points.find((p) => p.date === "2026-12-18");
  assert.equal(d18.kcal, 2600, "same-day entries sum and exclude deleted entries");
  assert.equal(d18.target.kcal, 2500);
  assert.equal(d18.target.kind, "surplus");

  const d17 = s7.points.find((p) => p.date === "2026-12-17");
  assert.equal(d17.kcal, 0);
  assert.equal(d17.hasEntries, false);

  assert.equal(s7.loggedDaysCount, 2);
  approx(s7.averageLoggedKcal, (1700 + 2600) / 2, 0.01, "7d logged-day average kcal");
  approx(s7.averageWindowKcal, (1700 + 2600) / 7, 0.01, "7d full-window average kcal");
  approx(s7.averageLoggedMacros.proteinG, (140 + 190) / 2, 0.01, "7d logged-day average protein");

  const s30 = trends.buildCalorieSeries({
    entries,
    snapshots,
    currentGoal,
    anchorDate: "2026-12-18",
    days: 30,
  });
  assert.equal(s30.days, 30);
  assert.equal(s30.points.length, 30);
  assert.equal(s30.points[0].date, "2026-11-19");
  assert.equal(s30.points[29].date, "2026-12-18");
  approx(s30.averageWindowKcal, (1700 + 2600) / 30, 0.01, "30d full-window average kcal");
});

test("AC-23/AC-26/P4-T3: buildWeightTrend orders metric kg check-ins ascending and computes moving-average trend line and deltaKg", async () => {
  const trends = await loadModule("../src/lib/trends.ts", ["buildWeightTrend"]);

  const empty = trends.buildWeightTrend([]);
  assert.deepEqual(empty.points, []);
  assert.equal(empty.latestWeightKg, null);
  assert.equal(empty.startWeightKg, null);
  assert.equal(empty.deltaKg, null);

  // Deliberately unsorted input.
  const out = trends.buildWeightTrend([
    { id: "w3", localDate: "2026-12-18", weightKg: 80.2, note: null, createdAt: "", updatedAt: "" },
    { id: "w1", localDate: "2026-12-10", weightKg: 82.0, note: "start", createdAt: "", updatedAt: "" },
    { id: "w2", localDate: "2026-12-14", weightKg: 81.0, note: null, createdAt: "", updatedAt: "" },
  ]);

  assert.deepEqual(
    out.points.map((p) => p.localDate),
    ["2026-12-10", "2026-12-14", "2026-12-18"],
    "weight trend points must be ordered ascending by localDate",
  );
  approx(out.points[0].trendKg, 82.0, 0.01, "first point trendKg equals initial weight");
  approx(out.points[1].trendKg, 81.5, 0.01, "second point moving average");
  approx(out.points[2].trendKg, (82.0 + 81.0 + 80.2) / 3, 0.01, "third point moving average");
  assert.equal(out.startWeightKg, 82.0);
  assert.equal(out.latestWeightKg, 80.2);
  approx(out.deltaKg, -1.8, 0.01, "net weight deltaKg");
});

test("AC-25/AC-26/AC-30/P4-T3: recalculateTdeeForWeight recomputes metric goal from new weightKg without altering past snapshots", async () => {
  const trends = await loadModule("../src/lib/trends.ts", ["recalculateTdeeForWeight"]);
  const tdee = await loadModule("../src/lib/tdee.ts", ["calculateTdee", "goalFromSelection"]);

  const profile = {
    gender: "male",
    ageYears: 30,
    weightKg: 80,
    heightCm: 180,
    activityMultiplier: 1.55,
  };
  const selection = { tab: "cutting", split: "moderateCarb" };

  const expected = tdee.goalFromSelection(
    tdee.calculateTdee({ ...profile, weightKg: 75 }),
    selection,
  );
  const actual = trends.recalculateTdeeForWeight(profile, selection, 75);

  approx(actual.kcal, expected.kcal, 0.01, "recalculated cutting kcal at 75kg");
  approx(actual.proteinG, expected.proteinG, 0.01, "recalculated proteinG");
  approx(actual.carbsG, expected.carbsG, 0.01, "recalculated carbsG");
  approx(actual.fatG, expected.fatG, 0.01, "recalculated fatG");
  assert.equal(actual.kind, "limit");

  // Bulking / positive custom offset keeps surplus kind.
  const bulk = trends.recalculateTdeeForWeight(profile, { customOffsetKcal: 300 }, 85);
  assert.equal(bulk.kind, "surplus");
  assert.ok(bulk.kcal > expected.kcal, "higher weight + positive offset yields higher kcal");

  assert.throws(
    () => trends.recalculateTdeeForWeight(profile, selection, 0),
    undefined,
    "non-positive weight must reject",
  );
});
