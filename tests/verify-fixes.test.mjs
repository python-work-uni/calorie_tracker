import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Regression coverage for /verify findings on d6020da, addressed in /fix:
// AC-17 (group creation), AC-25 (snapshot freeze/backfill),
// AC-30 (manual override precedence), AC-29 (Berkhan parity values
// measured live from tdeecalculator.net on 2026-12-15).

const goalA = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
const goalB = { kcal: 3000, proteinG: 200, carbsG: 300, fatG: 90, kind: "surplus" };

test("AC-25: entry dates freeze their snapshot; goal change backfills gaps with the old goal, never rewrites past days", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "createEntry",
    "setGoalForDate",
    "resolveStoredTarget",
    "listSnapshots",
    "getStore",
  ]);
  const { targetForDate } = await loadModule("../src/lib/dates.ts", [
    "targetForDate",
  ]);

  store.setGoalForDate("2030-01-01", goalA);
  // Logging on 2030-01-02 materialises that date's snapshot under goalA.
  store.createEntry({
    localDate: "2030-01-02",
    name: "freeze probe",
    kcal: 100,
    proteinG: 10,
    carbsG: 10,
    fatG: 2,
  });
  // Changing the goal on 2030-01-05 must not rewrite 01-02, and the
  // snapshot-less 01-03/01-04 are backfilled with goalA (the then-active
  // target), not with goalB.
  store.setGoalForDate("2030-01-05", goalB);

  assert.equal(
    store.resolveStoredTarget("2030-01-02").kcal,
    2000,
    "past entry date keeps its frozen snapshot after goal change"
  );
  assert.equal(
    targetForDate(store.listSnapshots(), goalB, "2030-01-03").kcal,
    2000,
    "gap day backfilled with previously active goal"
  );
  assert.equal(
    targetForDate(store.listSnapshots(), goalB, "2030-01-04").kcal,
    2000,
    "gap day backfilled with previously active goal"
  );
  assert.equal(
    store.resolveStoredTarget("2030-01-05").kcal,
    3000,
    "goal-change date uses the new goal"
  );
});

test("AC-30: manual override wins for its date even when a snapshot already exists", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "setGoalForDate",
    "applyManualOverride",
    "resolveStoredTarget",
  ]);
  store.setGoalForDate("2030-02-01", goalA);
  store.applyManualOverride("2030-02-01", {
    kcal: 999,
    proteinG: 99,
    carbsG: 99,
    fatG: 33,
  });
  const resolved = store.resolveStoredTarget("2030-02-01");
  assert.equal(resolved.kcal, 999, "override replaces the day snapshot (AC-30)");
  assert.equal(resolved.kind, "limit");
});

test("AC-17: multi-item submission shares one groupId; single item stays ungrouped", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "createEntriesSubmission",
  ]);
  const base = { localDate: "2030-03-01", proteinG: 1, carbsG: 1, fatG: 1 };
  const grouped = store.createEntriesSubmission([
    { ...base, name: "group item one", kcal: 100 },
    { ...base, name: "group item two", kcal: 200 },
  ]);
  assert.equal(grouped.length, 2);
  assert.ok(grouped[0].groupId, "multi-item submission must set a groupId");
  assert.equal(grouped[0].groupId, grouped[1].groupId, "items share one group");

  const single = store.createEntriesSubmission([
    { ...base, name: "solo item", kcal: 50 },
  ]);
  assert.equal(single[0].groupId, null, "single-item submission stays ungrouped");
});

test("AC-29: Berkhan maximum muscular potential matches tdeecalculator.net measured values", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const at = (heightCm) =>
    calculateTdee({
      gender: "male",
      ageYears: 30,
      weightKg: 80,
      heightCm,
      activityMultiplier: 1.55,
    }).maxMuscularPotentialKg;
  // Live-measured 2026-12-15 (POST system=metric): 160->60, 170->70,
  // 180->80, 190->90, 200->100 kg at 5% body fat.
  assert.equal(at(160), 60);
  assert.equal(at(170), 70);
  assert.equal(at(180), 80);
  assert.equal(at(190), 90);
  assert.equal(at(200), 100);
});

test("AC-29: female Hamwi matches tdeecalculator.net (165cm -> 56kg)", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee({
    gender: "female",
    ageYears: 30,
    weightKg: 65,
    heightCm: 165,
    activityMultiplier: 1.2,
  });
  approx(r.idealWeightKg.hamwi, 56.6, 1, "female Hamwi 165cm (site shows 56kg)");
});
