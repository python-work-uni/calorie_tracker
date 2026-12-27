import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// RYA-77: light game layer on the gamification summary (level, XP, today's
// goals). Pure functions only, so these lock the maths separately from the UI.

function entryOn(localDate, kcal, proteinG = 20, opts = {}) {
  return {
    id: opts.id ?? `e-${localDate}-${kcal}-${proteinG}`,
    groupId: null,
    localDate,
    createdAt: `${localDate}T12:00:00.000Z`,
    name: "Meal",
    kcal,
    proteinG,
    carbsG: 30,
    fatG: 10,
    grams: 100,
    quantity: null,
    unit: null,
    assumptionNote: null,
    deletedAt: opts.deletedAt ?? null,
  };
}

const goal = { kcal: 2000, proteinG: 100, carbsG: 200, fatG: 65, kind: "limit" };

test("RYA-77: XP is 10 per distinct day logged plus 25 per earned badge and levels every 100 XP", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);

  const empty = gam.computeGamification({
    entries: [],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.equal(empty.daysLogged, 0);
  assert.equal(empty.xp, 0);
  assert.equal(empty.level, 1);
  assert.equal(empty.xpIntoLevel, 0);
  assert.equal(empty.xpForNextLevel, 100);

  // Seven consecutive days ending today: 7 days * 10 + 1 badge * 25 = 95 XP.
  const week = Array.from({ length: 7 }, (_, i) => {
    const day = String(21 + i).padStart(2, "0");
    return entryOn(`2026-12-${day}`, 1800);
  });
  const seven = gam.computeGamification({
    entries: week,
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.equal(seven.daysLogged, 7);
  assert.equal(seven.xp, 95);
  assert.equal(seven.level, 1);
  assert.equal(seven.xpIntoLevel, 95);

  // One more logged day (also today's replacement) crosses 100 XP and reaches level 2.
  const eight = [
    ...week,
    entryOn("2026-12-28", 1800),
  ];
  const levelled = gam.computeGamification({
    entries: eight,
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-28",
  });
  assert.equal(levelled.daysLogged, 8);
  assert.equal(levelled.xp, 105);
  assert.equal(levelled.level, 2);
  assert.equal(levelled.xpIntoLevel, 5);

  // Soft-deleting the only entry on a day lowers XP and can drop the level again.
  const afterDelete = gam.computeGamification({
    entries: eight.map((e) => (e.localDate === "2026-12-28" ? { ...e, deletedAt: "2026-12-28T14:00:00.000Z" } : e)),
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-28",
  });
  assert.equal(afterDelete.daysLogged, 7);
  assert.equal(afterDelete.xp, 95);
  assert.equal(afterDelete.level, 1);
});

test("RYA-77: today's goals track logging, protein target and the limit/surplus calorie rule", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);

  const none = gam.computeGamification({
    entries: [],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.deepEqual(
    none.todayQuests.map((q) => [q.id, q.done]),
    [
      ["log", false],
      ["protein", false],
      ["calories", false],
    ],
  );

  // Logged, under a limit target with protein met: log + calories hit, protein hit.
  const full = gam.computeGamification({
    entries: [entryOn("2026-12-27", 1900, 120)],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.ok(full.todayQuests.every((q) => q.done === true));

  // Over a limit target: calories goal fails, protein still passes independently.
  const overLimit = gam.computeGamification({
    entries: [entryOn("2026-12-27", 2300, 130)],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.equal(overLimit.todayQuests.find((q) => q.id === "log").done, true);
  assert.equal(overLimit.todayQuests.find((q) => q.id === "protein").done, true);
  assert.equal(overLimit.todayQuests.find((q) => q.id === "calories").done, false);

  // Surplus target: reaching/exceeding the target counts as a hit.
  const surplusGoal = { ...goal, kcal: 2800, kind: "surplus" };
  const surplusHit = gam.computeGamification({
    entries: [entryOn("2026-12-27", 2800, 60)],
    snapshots: [],
    currentGoal: surplusGoal,
    todayLocalDate: "2026-12-27",
  });
  assert.equal(surplusHit.todayQuests.find((q) => q.id === "calories").done, true);
  assert.equal(surplusHit.todayQuests.find((q) => q.id === "protein").done, false);

  // A frozen snapshot for today takes precedence over the current goal, like the dots.
  const frozen = gam.computeGamification({
    entries: [entryOn("2026-12-27", 1800, 90)],
    snapshots: [{ date: "2026-12-27", kcal: 2000, proteinG: 90, carbsG: 200, fatG: 65, kind: "limit" }],
    currentGoal: goal,
    todayLocalDate: "2026-12-27",
  });
  assert.equal(frozen.todayQuests.find((q) => q.id === "protein").done, true);
  assert.equal(frozen.todayQuests.find((q) => q.id === "calories").done, true);
});
