import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// Phase 4 / P4-T4 (AC-24, AC-25, AC-32; approved U2 definitions).
// Tests logging streak (today, yesterday-preserved, broken, month/year boundaries),
// dynamic recomputation on backdating/deletion/undo, weekly target-hit dots
// (limit vs surplus/Bulking + historical snapshots), and 7/14/30-day milestone badges.

function entryOn(localDate, kcal, opts = {}) {
  return {
    id: opts.id ?? `e-${localDate}-${kcal}`,
    groupId: opts.groupId ?? null,
    localDate,
    createdAt: `${localDate}T12:00:00.000Z`,
    name: opts.name ?? "Meal",
    kcal,
    proteinG: 20,
    carbsG: 30,
    fatG: 10,
    grams: 100,
    quantity: null,
    unit: null,
    assumptionNote: null,
    deletedAt: opts.deletedAt ?? null,
  };
}

test("AC-32/U2/P4-T4: empty history produces streak 0, 7 empty weekly dots, and unearned 7/14/30-day badges", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);

  const out = gam.computeGamification({
    entries: [],
    snapshots: [],
    currentGoal: { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
    todayLocalDate: "2026-12-18",
  });

  assert.equal(out.currentStreak, 0);
  assert.equal(out.longestStreak, 0);
  assert.equal(out.weeklyDots.length, 7);
  assert.equal(out.weeklyDots[0].date, "2026-12-12");
  assert.equal(out.weeklyDots[6].date, "2026-12-18");
  assert.ok(out.weeklyDots.every((d) => d.status === "empty" && d.hasEntries === false));
  assert.deepEqual(
    out.badges.map((b) => b.threshold),
    [7, 14, 30],
    "milestone badges must cover 7-day, 14-day, and 30-day streaks (AC-32)",
  );
  assert.ok(out.badges.every((b) => b.earned === false && b.progress === 0));
});

test("AC-32/U2/P4-T4: current streak counts today or yesterday-preserved, breaks after a gap, and spans month/year boundaries", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);
  const goal = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };

  // Active streak across Dec 30, Dec 31, Jan 1 (year boundary, ending today).
  const active = gam.computeGamification({
    entries: [entryOn("2026-12-30", 1800), entryOn("2026-12-31", 1900), entryOn("2027-01-01", 1700)],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2027-01-01",
  });
  assert.equal(active.currentStreak, 3);
  assert.equal(active.longestStreak, 3);

  // Today has no entry yet -> streak still runs through yesterday (U2).
  const yesterdayPreserved = gam.computeGamification({
    entries: [entryOn("2026-01-30", 1800), entryOn("2026-01-31", 1800)],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-02-01",
  });
  assert.equal(yesterdayPreserved.currentStreak, 2, "streak must stay alive through yesterday across month boundary (U2)");
  assert.equal(yesterdayPreserved.longestStreak, 2);

  // Neither today nor yesterday has an entry -> currentStreak resets to 0, longestStreak retained.
  const broken = gam.computeGamification({
    entries: [entryOn("2026-12-10", 1800), entryOn("2026-12-11", 1800), entryOn("2026-12-12", 1800)],
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-18",
  });
  assert.equal(broken.currentStreak, 0, "currentStreak is 0 when neither today nor yesterday has an entry (U2)");
  assert.equal(broken.longestStreak, 3);
});

test("AC-24/AC-32/U2/P4-T4: backdating fills a gap to unlock 7/14/30-day badges, deletion revokes them, and undo restores them", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);
  const { shiftLocalDate } = await loadModule("../src/lib/dates.ts", ["shiftLocalDate"]);
  const goal = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };

  // Build 30 consecutive days ending 2026-12-18, initially missing day index 5 (gap breaks 30-day run).
  const all30 = Array.from({ length: 30 }, (_, i) => entryOn(shiftLocalDate("2026-12-18", -i), 1850));
  const gapEntry = all30[5];
  const withGap = all30.filter((e) => e.id !== gapEntry.id);

  const beforeBackdate = gam.computeGamification({
    entries: withGap,
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-18",
  });
  assert.equal(beforeBackdate.currentStreak, 5);
  assert.equal(beforeBackdate.longestStreak, 24);
  assert.equal(beforeBackdate.badges.find((b) => b.threshold === 7).earned, true);
  assert.equal(beforeBackdate.badges.find((b) => b.threshold === 14).earned, true);
  assert.equal(beforeBackdate.badges.find((b) => b.threshold === 30).earned, false);

  // Backdating the missing day unlocks 30-day badge.
  const afterBackdate = gam.computeGamification({
    entries: all30,
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-18",
  });
  assert.equal(afterBackdate.currentStreak, 30);
  assert.equal(afterBackdate.longestStreak, 30);
  assert.ok(afterBackdate.badges.every((b) => b.earned === true), "all 7/14/30-day badges earned");

  // Soft-deleting an entry breaks the 30-day streak and revokes the 30-day badge dynamically (U2).
  const withDeleted = all30.map((e) =>
    e.id === gapEntry.id ? { ...e, deletedAt: "2026-12-18T15:00:00.000Z" } : e,
  );
  const afterDelete = gam.computeGamification({
    entries: withDeleted,
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-18",
  });
  assert.equal(afterDelete.currentStreak, 5);
  assert.equal(afterDelete.badges.find((b) => b.threshold === 30).earned, false, "deleting an entry must dynamically recompute badges");

  // Undo (deletedAt = null) restores streak and 30-day badge.
  const afterUndo = gam.computeGamification({
    entries: withDeleted.map((e) => ({ ...e, deletedAt: null })),
    snapshots: [],
    currentGoal: goal,
    todayLocalDate: "2026-12-18",
  });
  assert.equal(afterUndo.currentStreak, 30);
  assert.equal(afterUndo.badges.find((b) => b.threshold === 30).earned, true);
});

test("AC-25/AC-32/U2/P4-T4: weekly target-hit dots enforce limit (<=) vs surplus/Bulking (>=) against frozen historical snapshots", async () => {
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);

  const snapshots = [
    // Limit days
    { date: "2026-12-14", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
    { date: "2026-12-15", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
    // Surplus (Bulking) days
    { date: "2026-12-16", kcal: 2800, proteinG: 180, carbsG: 320, fatG: 80, kind: "surplus" },
    { date: "2026-12-17", kcal: 2800, proteinG: 180, carbsG: 320, fatG: 80, kind: "surplus" },
    // Today switched back to limit (must NOT rewrite 2026-12-16 or 2026-12-17!)
    { date: "2026-12-18", kcal: 1900, proteinG: 150, carbsG: 180, fatG: 60, kind: "limit" },
  ];

  const entries = [
    entryOn("2026-12-14", 2000), // limit exact boundary -> hit
    entryOn("2026-12-15", 2001), // limit over -> miss
    entryOn("2026-12-16", 2800), // surplus exact boundary -> hit
    entryOn("2026-12-17", 2799), // surplus under -> miss
    entryOn("2026-12-18", 1850), // today limit under -> hit
  ];

  const out = gam.computeGamification({
    entries,
    snapshots,
    currentGoal: { kcal: 1900, proteinG: 150, carbsG: 180, fatG: 60, kind: "limit" },
    todayLocalDate: "2026-12-18",
  });

  const dot = (date) => out.weeklyDots.find((d) => d.date === date);
  assert.equal(dot("2026-12-12").status, "empty");
  assert.equal(dot("2026-12-13").status, "empty");
  assert.equal(dot("2026-12-14").status, "hit", "limit goal: totalKcal <= target.kcal is hit");
  assert.equal(dot("2026-12-15").status, "miss", "limit goal: totalKcal > target.kcal is miss");
  assert.equal(dot("2026-12-16").status, "hit", "surplus (Bulking) goal: totalKcal >= target.kcal is hit (frozen past snapshot)");
  assert.equal(dot("2026-12-17").status, "miss", "surplus (Bulking) goal: totalKcal < target.kcal is miss (frozen past snapshot)");
  assert.equal(dot("2026-12-18").status, "hit");
});
