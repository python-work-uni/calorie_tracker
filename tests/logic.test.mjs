import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// AC-7 (T6), AC-19 (T7), AC-24/AC-25 (T3/T6/T8), AC-2 pure session helpers (T4).
// Contracts assumed (see TASKS.md): src/lib/colour.ts exports
// calorieColour(percentOfGoal, kind); src/lib/scaling.ts exports
// scaleByGrams(entry, grams) and scaleByQuantity(entry, multiplier);
// src/lib/dates.ts exports localDateKey(instant, timeZone) and
// targetForDate(snapshots, currentGoal, localDate);
// src/lib/session.ts exports sessionExpiryMs(nowMs), isSessionExpired(expMs, nowMs),
// hashToken(token).

test("AC-7: limit-goal colour thresholds at 89/90/100/101 percent", async () => {
  const { calorieColour } = await loadModule("../src/lib/colour.ts", [
    "calorieColour",
  ]);
  assert.equal(calorieColour(0, "limit"), "neutral");
  assert.equal(calorieColour(89, "limit"), "neutral");
  assert.equal(calorieColour(89.9, "limit"), "neutral");
  assert.equal(calorieColour(90, "limit"), "amber");
  assert.equal(calorieColour(100, "limit"), "amber");
  assert.equal(calorieColour(100.1, "limit"), "red");
  assert.equal(calorieColour(150, "limit"), "red");
});

test("AC-7/Q-018: surplus (bulking) goal is never red above 100 percent", async () => {
  const { calorieColour } = await loadModule("../src/lib/colour.ts", [
    "calorieColour",
  ]);
  assert.equal(calorieColour(89, "surplus"), "neutral");
  assert.equal(calorieColour(95, "surplus"), "amber");
  assert.equal(calorieColour(100, "surplus"), "amber");
  assert.equal(calorieColour(100.1, "surplus"), "neutral");
  assert.equal(calorieColour(200, "surplus"), "neutral");
});

test("AC-19: grams-first scaling recalculates proportionally", async () => {
  const { scaleByGrams } = await loadModule("../src/lib/scaling.ts", [
    "scaleByGrams",
  ]);
  const entry = {
    name: "chicken breast",
    kcal: 250,
    proteinG: 46,
    carbsG: 0,
    fatG: 5,
    grams: 200,
  };
  const scaled = scaleByGrams(entry, 100);
  approx(scaled.kcal, 125, 0.001, "200g->100g kcal");
  approx(scaled.proteinG, 23, 0.001, "200g->100g protein");
  approx(scaled.fatG, 2.5, 0.001, "200g->100g fat");
  assert.equal(scaled.grams, 100, "scaled entry carries the new grams");

  const up = scaleByGrams(entry, 300);
  approx(up.kcal, 375, 0.001, "200g->300g kcal");
  approx(up.proteinG, 69, 0.001, "200g->300g protein");
});

test("AC-19: gram-less items scale by quantity multiplier", async () => {
  const { scaleByQuantity } = await loadModule("../src/lib/scaling.ts", [
    "scaleByQuantity",
  ]);
  // Entry values are totals for the logged quantity (2 eggs), per the
  // T3 schema; scaling multiplies totals by the relative multiplier.
  // (Fixture corrected during /implement: originally stored per-egg
  // values, which contradicted total semantics; expected totals unchanged.)
  const eggs = {
    name: "egg",
    kcal: 140,
    proteinG: 12,
    carbsG: 0.8,
    fatG: 10,
    quantity: 2,
    unit: "egg",
  };
  const oneAndHalf = scaleByQuantity(eggs, 1.5);
  approx(oneAndHalf.kcal, 210, 0.001, "2 eggs x1.5 kcal");
  approx(oneAndHalf.proteinG, 18, 0.001, "2 eggs x1.5 protein");
  assert.equal(oneAndHalf.quantity, 3, "quantity scales with multiplier");

  const half = scaleByQuantity(eggs, 0.5);
  approx(half.kcal, 70, 0.001, "2 eggs x0.5 kcal");
  assert.equal(half.quantity, 1, "quantity x0.5 = 1");
});

test("AC-24: local date key flips at local midnight (Australia/Sydney)", async () => {
  const { localDateKey } = await loadModule("../src/lib/dates.ts", [
    "localDateKey",
  ]);
  // Sydney is UTC+11 (AEDT) in December: 12:30Z = 23:30 same day,
  // 13:30Z = 00:30 next day.
  assert.equal(
    localDateKey(new Date("2026-12-15T12:30:00Z"), "Australia/Sydney"),
    "2026-12-15"
  );
  assert.equal(
    localDateKey(new Date("2026-12-15T13:30:00Z"), "Australia/Sydney"),
    "2026-12-16"
  );
  assert.equal(
    localDateKey(new Date("2026-12-15T13:30:00Z"), "UTC"),
    "2026-12-15"
  );
});

test("AC-25: past-date target is the frozen snapshot, never the current goal", async () => {
  const { targetForDate } = await loadModule("../src/lib/dates.ts", [
    "targetForDate",
  ]);
  const snapshot = {
    date: "2026-12-10",
    kcal: 2000,
    proteinG: 150,
    carbsG: 200,
    fatG: 65,
    kind: "limit",
  };
  const currentGoal = {
    kcal: 2600,
    proteinG: 180,
    carbsG: 260,
    fatG: 80,
    kind: "surplus",
  };
  assert.deepEqual(
    targetForDate([snapshot], currentGoal, "2026-12-10"),
    snapshot,
    "date with a snapshot must return the snapshot even after goals change"
  );
  assert.deepEqual(
    targetForDate([snapshot], currentGoal, "2026-12-15"),
    currentGoal,
    "date without a snapshot returns the current goal"
  );
  assert.deepEqual(
    targetForDate([], currentGoal, "2026-12-10"),
    currentGoal,
    "no snapshots at all returns the current goal"
  );
});

test("AC-2: session expiry is 180 days, expiry boundary is expired, tokens stored hashed", async () => {
  const { sessionExpiryMs, isSessionExpired, hashToken } = await loadModule(
    "../src/lib/session.ts",
    ["sessionExpiryMs", "isSessionExpired", "hashToken"]
  );
  const now = Date.parse("2026-12-15T00:00:00Z");
  const exp = sessionExpiryMs(now);
  assert.equal(exp - now, 180 * 24 * 60 * 60 * 1000, "expiry = now + 180 days");
  assert.equal(isSessionExpired(exp, exp - 1), false, "1ms before expiry is valid");
  assert.equal(isSessionExpired(exp, exp), true, "at expiry the session is expired");
  assert.equal(isSessionExpired(exp, exp + 1), true, "after expiry is expired");

  const h1 = hashToken("raw-token-value");
  const h2 = hashToken("raw-token-value");
  const h3 = hashToken("different-token");
  assert.notEqual(h1, "raw-token-value", "stored token hash must not be the raw token");
  assert.equal(h1, h2, "hashing is deterministic for the same token");
  assert.notEqual(h1, h3, "different tokens hash differently");
});
