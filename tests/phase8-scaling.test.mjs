import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";
import { buildHistory, makeFakePostgrest, shiftDate } from "./phase8-helpers.mjs";

// Phase 8 / P8-T3.
// Covers:
// - P8-AC-4: with a 420-logged-day PostgREST history, dashboard load and a
//   date change stay at a bounded operation count (same as a 10-day history)
//   and transfer range-bounded entry/snapshot payloads; Phase 4 golden
//   series7/series30/gamification outputs are unchanged.
// - P8-AC-5: no runtime dependency or SQL migration is added and validation
//   scripts remain wired (regression guard; full command evidence is recorded
//   in TASKS.md by /implement and /verify).
// Contracts assumed: see TASKS.md "Phase 8 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const SERVICE_KEY = "sbp_service_role_secret_value_phase8_scaling_0001";
const SUPABASE_URL = "https://phase8-scaling-demo.supabase.co";
const PG_ENV = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

function seedFake(history) {
  return makeFakePostgrest({
    tables: {
      entries: history.entriesRows,
      target_snapshots: history.snapshotRows,
      weight_checkins: history.weightRows,
    },
  });
}

function assertNoUnboundedEntriesQuery(fake, label) {
  for (const call of fake.getCalls("entries")) {
    const select = (call.select ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const lightweight = select.length > 0 && select.every((col) => col === "local_date" || col === "kcal");
    if (lightweight) continue;
    const hasDateBound = call.localDates.length > 0 || call.params.local_date !== undefined;
    const hasLimit = call.limit !== null && Number(call.limit) <= 100;
    assert.ok(
      hasDateBound || hasLimit,
      `${label}: full-entry GET must be date-range-limited or capped (no listAllEntries); got ${call.url} (P8-AC-4)`,
    );
    assert.ok(
      !hasDateBound || call.responseRows <= 30,
      `${label}: range-bounded entries payload must be <=30 rows, got ${call.responseRows} for ${call.url} (P8-AC-4)`,
    );
    assert.ok(
      call.responseRows <= 100,
      `${label}: no full-history entry payload (420 rows) may be transferred; got ${call.responseRows} for ${call.url} (P8-AC-4)`,
    );
  }
}

test("P8-AC-4/P8-T3: a 420-logged-day history keeps dashboard load and date-change operations/payloads bounded and Phase 4 golden trends/gamification identical", async () => {
  const dataLayer = await loadModule("../src/lib/dashboard-data.ts", [
    "loadDashboardData",
    "loadTrendsData",
  ]);
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
  ]);
  const trendsLib = await loadModule("../src/lib/trends.ts", ["buildCalorieSeries"]);
  const gamificationLib = await loadModule("../src/lib/gamification.ts", [
    "computeGamification",
  ]);

  const endDate = "2027-06-30";
  const large = buildHistory({ days: 420, endDate });
  const largeFake = seedFake(large);
  const largeBackend = persistence.createPersistenceBackend({
    env: PG_ENV,
    fetchImpl: largeFake.fetchImpl,
  });

  assert.equal(
    typeof largeBackend.listEntriesInRange,
    "function",
    "PostgREST backend must expose listEntriesInRange for range-bounded scaling (P8-AC-4)",
  );

  const snapshot = await dataLayer.loadDashboardData({
    localDate: endDate,
    deviceToday: endDate,
    backend: largeBackend,
    env: PG_ENV,
  });

  // 1) Operation count is bounded and independent of history size.
  const largeOpCount = largeFake.calls.length;
  assert.ok(
    largeOpCount <= 10,
    `dashboard load with 420 logged days must use <=10 backend operations, got ${largeOpCount} (P8-AC-4)`,
  );

  const small = buildHistory({ days: 10, endDate });
  const smallFake = seedFake(small);
  const smallBackend = persistence.createPersistenceBackend({
    env: PG_ENV,
    fetchImpl: smallFake.fetchImpl,
  });
  await dataLayer.loadDashboardData({
    localDate: endDate,
    deviceToday: endDate,
    backend: smallBackend,
    env: PG_ENV,
  });
  const smallOpCount = smallFake.calls.length;
  assert.equal(
    largeOpCount,
    smallOpCount,
    `dashboard backend operation count must not grow with total history (10 days=${smallOpCount}, 420 days=${largeOpCount}) (P8-AC-4)`,
  );

  // 2) Payload bounds: no full-history entries/snapshots; daily totals are
  // lightweight (date+kcal only); range entries/snapshots <=30 rows.
  assertNoUnboundedEntriesQuery(largeFake, "dashboard load");
  const entriesCalls = largeFake.getCalls("entries");
  let fullEntriesRowsTransferred = 0;
  let dailyTotalsRows = 0;
  for (const call of entriesCalls) {
    const select = (call.select ?? "").split(",").map((s) => s.trim()).filter(Boolean);
    const lightweight = select.length > 0 && select.every((col) => col === "local_date" || col === "kcal");
    if (lightweight) {
      dailyTotalsRows = call.responseRows;
      assert.deepEqual(
        select.slice().sort(),
        ["kcal", "local_date"],
        `daily totals must select only local_date,kcal columns, got ${JSON.stringify(call.select)} (P8-AC-4)`,
      );
      assert.equal(
        call.responseRows,
        420,
        "daily totals may read one lightweight row per logged day (420) (P8-AC-4)",
      );
    } else {
      fullEntriesRowsTransferred += call.responseRows;
    }
  }
  assert.equal(dailyTotalsRows, 420, "dashboard load must read the lightweight daily totals query once (P8-AC-2/P8-AC-4)");
  assert.ok(
    fullEntriesRowsTransferred > 0 && fullEntriesRowsTransferred <= 40,
    `full-entry payload must stay range-bounded (<=40 rows for day+30-day window), got ${fullEntriesRowsTransferred} of 420 (P8-AC-4)`,
  );

  const snapshotCalls = largeFake.getCalls("target_snapshots");
  assert.ok(snapshotCalls.length >= 1 && snapshotCalls.length <= 2, `snapshot reads must be 1-2 bounded windows, got ${snapshotCalls.length} (P8-AC-4)`);
  let snapshotRowsTransferred = 0;
  for (const call of snapshotCalls) {
    assert.ok(
      call.localDates.length >= 1 && call.localDates.every((v) => v.startsWith("gte.") || v.startsWith("lte.")),
      `snapshot read must filter local_date with gte/lte range, got ${JSON.stringify(call.localDates)} (${call.url}) (P8-AC-4)`,
    );
    assert.ok(
      call.responseRows <= 30,
      `snapshot range payload must be <=30 rows, got ${call.responseRows} (${call.url}) (P8-AC-4)`,
    );
    snapshotRowsTransferred += call.responseRows;
  }
  assert.ok(
    snapshotRowsTransferred <= 37,
    `snapshot payload must stay range-bounded (<=30 trends window + <=7 weekly dots), got ${snapshotRowsTransferred} (P8-AC-4)`,
  );

  // 3) Recent-entries query remains bounded at the documented cap (100)
  // even with 420 logged days.
  largeFake.resetCalls();
  assert.equal(
    typeof largeBackend.listRecentEntries,
    "function",
    "PostgREST backend must expose listRecentEntries for bounded recents (P8-AC-2/P8-AC-4)",
  );
  const recent = await largeBackend.listRecentEntries();
  assert.equal(recent.length, 100, "recent entries payload must be capped at 100 rows out of 420 logged days (P8-AC-4)");
  const recentEntryCall = largeFake.getCalls("entries")[0];
  assert.ok(
    Number(recentEntryCall.limit) <= 100 && recentEntryCall.responseRows <= 100,
    `recent query must send limit<=100 and transfer <=100 rows, got limit=${recentEntryCall.limit}, rows=${recentEntryCall.responseRows} (P8-AC-4)`,
  );

  // 4) Date change (navigate to next day) is also bounded, no full history.
  largeFake.resetCalls();
  const nextDate = shiftDate(endDate, 1);
  await dataLayer.loadDashboardData({
    localDate: nextDate,
    deviceToday: endDate,
    backend: largeBackend,
    env: PG_ENV,
  });
  const dateChangeOpCount = largeFake.calls.length;
  assert.ok(
    dateChangeOpCount <= 10,
    `date change with 420 logged days must use <=10 backend operations, got ${dateChangeOpCount} (P8-AC-4)`,
  );
  assertNoUnboundedEntriesQuery(largeFake, "date change");
  for (const call of largeFake.getCalls("target_snapshots")) {
    assert.ok(
      call.localDates.length >= 1,
      `date-change snapshot reads must be range-filtered, got ${call.url} (P8-AC-4)`,
    );
    assert.ok(
      call.responseRows <= 30,
      `date-change snapshot payload must be <=30 rows, got ${call.responseRows} (P8-AC-4)`,
    );
  }

  // 5) Phase 4 golden chart/gamification outputs are identical to the full
  // history calculation (semantics unchanged by range/lightweight queries).
  const goalFromSettings = {
    kcal: 2000,
    proteinG: 150,
    carbsG: 200,
    fatG: 65,
    kind: "limit",
  };
  const expectedSeries7 = trendsLib.buildCalorieSeries({
    entries: large.entryObjects,
    snapshots: large.snapshotObjects,
    currentGoal: goalFromSettings,
    anchorDate: endDate,
    days: 7,
  });
  const expectedSeries30 = trendsLib.buildCalorieSeries({
    entries: large.entryObjects,
    snapshots: large.snapshotObjects,
    currentGoal: goalFromSettings,
    anchorDate: endDate,
    days: 30,
  });
  const expectedGamification = gamificationLib.computeGamification({
    entries: large.entryObjects,
    snapshots: large.snapshotObjects,
    currentGoal: goalFromSettings,
    todayLocalDate: endDate,
  });

  assert.deepEqual(
    snapshot.trends.series7,
    expectedSeries7,
    "420-day history series7 must exactly match the Phase 4 golden calculation (P8-AC-4)",
  );
  assert.deepEqual(
    snapshot.trends.series30,
    expectedSeries30,
    "420-day history series30 must exactly match the Phase 4 golden calculation (P8-AC-4)",
  );
  assert.deepEqual(
    snapshot.day.gamification,
    expectedGamification,
    "420-day history gamification must exactly match the Phase 4 golden calculation (P8-AC-4)",
  );
  assert.equal(snapshot.trends.series30.points.length, 30, "series30 has 30 points for the anchor range (P8-AC-4)");
  assert.equal(snapshot.trends.series30.loggedDaysCount, 30, "series30 covers only the 30-day anchor range (P8-AC-4)");
  assert.equal(snapshot.trends.series7.loggedDaysCount, 7, "series7 covers only the 7-day subset (P8-AC-4)");
  assert.equal(snapshot.day.gamification.currentStreak, 420, "420-day consecutive streak semantics preserved (P8-AC-2/P8-AC-4)");
  assert.equal(snapshot.day.gamification.longestStreak, 420, "420-day longest streak preserved (P8-AC-2/P8-AC-4)");
  assert.ok(
    snapshot.day.gamification.badges.every((b) => b.earned === true),
    "7/14/30-day badges earned for 420-day history (P8-AC-2/P8-AC-4)",
  );

  // The anchor day's own entries remain exact in the day view.
  const anchorEntries = large.entriesRows.filter((r) => r.local_date === endDate);
  assert.equal(snapshot.day.date, endDate);
  assert.deepEqual(
    snapshot.day.entries.map((e) => e.kcal),
    anchorEntries.map((r) => r.kcal),
    "day view still returns the anchor date's entries exactly (P8-AC-4)",
  );
});

test("P8-AC-5/P8-T3: no runtime dependency or SQL migration is added and validation scripts remain wired", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 8 must not add or change runtime dependencies (P8-AC-5 / program decision 5)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf", "test"]) {
    assert.ok(
      pkg.scripts?.[script],
      `package.json must keep the ${script} validation script wired (P8-AC-5)`,
    );
  }

  const migrations = readdirSync(path.join(root, "supabase/migrations")).sort();
  assert.deepEqual(
    migrations,
    [
      "0001_phase1_down.sql",
      "0001_phase1_up.sql",
      "0002_phase2_down.sql",
      "0002_phase2_up.sql",
      "0003_phase3_down.sql",
      "0003_phase3_up.sql",
      "0004_phase4_down.sql",
      "0004_phase4_up.sql",
      "0005_phase11_down.sql",
      "0005_phase11_up.sql",
    ],
    "Phase 8 must not add SQL migrations; range filters use existing local_date columns (P8-AC-5 / program decision 5)",
  );
});
