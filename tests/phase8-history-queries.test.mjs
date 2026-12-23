import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";
import {
  buildHistory,
  makeFakePostgrest,
  memoryEntry,
  memorySnapshot,
  postgrestEntryRow,
  shiftDate,
} from "./phase8-helpers.mjs";

// Phase 8 / P8-T1.
// Covers:
// - P8-AC-1: date-range entries/snapshot queries in memory + PostgREST
//   (local_date gte/lte filters, old out-of-range rows excluded), and
//   trends/chart reads limited to the anchor 30-day range without ever
//   calling listAllEntries/full-history listSnapshots.
// - P8-AC-2: lightweight daily log totals for streak/gamification and bounded
//   recent-entries query (cap 100) for recent meals, preserving outputs.
// Contracts assumed: see TASKS.md "Phase 8 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const SERVICE_KEY = "sbp_service_role_secret_value_phase8_0001";
const SUPABASE_URL = "https://phase8-demo.supabase.co";
const PG_ENV = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

function extractFunctionBody(source, name) {
  const needle = `export async function ${name}`;
  const start = source.indexOf(needle);
  assert.notEqual(start, -1, `src/app/actions.ts must export async function ${name}`);
  const rest = source.slice(start);
  const end = rest.search(/\n\}/);
  return end === -1 ? rest : rest.slice(0, end + 2);
}

test("P8-AC-1/P8-T1: memory backend exposes inclusive date-range entries and snapshot queries excluding out-of-range and deleted history", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
  ]);
  const backend = persistence.createPersistenceBackend({ env: {} });

  assert.equal(
    typeof backend.listEntriesInRange,
    "function",
    "PersistenceBackend must expose listEntriesInRange(startDate, endDate) (P8-AC-1)",
  );
  assert.equal(
    typeof backend.listSnapshotsInRange,
    "function",
    "PersistenceBackend must expose listSnapshotsInRange(startDate, endDate) (P8-AC-1)",
  );

  // Use unique dates far outside other suites to avoid cross-test store noise.
  await backend.createEntry({ localDate: "2033-01-01", name: "before range", kcal: 111, proteinG: 1, carbsG: 1, fatG: 1 });
  await backend.createEntry({ localDate: "2033-01-05", name: "start boundary", kcal: 222, proteinG: 2, carbsG: 2, fatG: 2 });
  const doomed = await backend.createEntry({ localDate: "2033-01-10", name: "deleted in range", kcal: 333, proteinG: 3, carbsG: 3, fatG: 3 });
  await backend.softDeleteEntry(doomed.id);
  await backend.createEntry({ localDate: "2033-01-20", name: "end boundary", kcal: 444, proteinG: 4, carbsG: 4, fatG: 4 });
  await backend.createEntry({ localDate: "2033-02-05", name: "after range", kcal: 555, proteinG: 5, carbsG: 5, fatG: 5 });
  await backend.resolveStoredTarget("2033-01-15");

  const entries = await backend.listEntriesInRange("2033-01-05", "2033-01-20");
  assert.deepEqual(
    entries.map((e) => e.localDate),
    ["2033-01-05", "2033-01-20"],
    "memory listEntriesInRange must return only active entries inside the inclusive [start,end] range (P8-AC-1)",
  );
  assert.ok(
    entries.every((e) => e.localDate >= "2033-01-05" && e.localDate <= "2033-01-20"),
    "memory listEntriesInRange must exclude older/newer out-of-range entries (P8-AC-1)",
  );

  const snapshots = await backend.listSnapshotsInRange("2033-01-05", "2033-01-20");
  assert.deepEqual(
    snapshots.map((s) => s.date),
    ["2033-01-05", "2033-01-10", "2033-01-15", "2033-01-20"],
    "memory listSnapshotsInRange must return inclusive-range target snapshots sorted by date (P8-AC-1)",
  );
  assert.ok(
    snapshots.every((s) => s.date >= "2033-01-05" && s.date <= "2033-01-20"),
    "memory listSnapshotsInRange must exclude out-of-range snapshots (P8-AC-1)",
  );
});

test("P8-AC-1/P8-T1: PostgREST range queries filter entries/snapshots by local_date gte/lte and return only range-bounded rows", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
  ]);
  const endDate = "2027-06-30";
  const history = buildHistory({ days: 420, endDate });
  const fake = makeFakePostgrest({
    tables: {
      entries: history.entriesRows,
      target_snapshots: history.snapshotRows,
    },
  });
  const backend = persistence.createPersistenceBackend({
    env: PG_ENV,
    fetchImpl: fake.fetchImpl,
  });

  assert.equal(
    typeof backend.listEntriesInRange,
    "function",
    "PostgREST backend must expose listEntriesInRange(startDate, endDate) (P8-AC-1)",
  );
  assert.equal(
    typeof backend.listSnapshotsInRange,
    "function",
    "PostgREST backend must expose listSnapshotsInRange(startDate, endDate) (P8-AC-1)",
  );

  const start = shiftDate(endDate, -29);
  const entries = await backend.listEntriesInRange(start, endDate);
  assert.equal(
    entries.length,
    30,
    `PostgREST listEntriesInRange must return only the 30 in-range days, got ${entries.length} of 420 (P8-AC-1)`,
  );
  assert.ok(
    entries.every((e) => e.localDate >= start && e.localDate <= endDate),
    "PostgREST range query must exclude older out-of-range entries from the returned payload (P8-AC-1)",
  );
  assert.equal(entries[0].localDate, start, "entries sorted ascending, start boundary included (P8-AC-1)");
  assert.equal(entries[29].localDate, endDate, "entries sorted ascending, end boundary included (P8-AC-1)");

  const entriesCalls = fake.getCalls("entries");
  assert.equal(
    entriesCalls.length,
    1,
    `PostgREST listEntriesInRange must issue one range-filtered GET entries request, saw ${entriesCalls.length} (P8-AC-1)`,
  );
  assert.deepEqual(
    entriesCalls[0].localDates.slice().sort(),
    [`gte.${start}`, `lte.${endDate}`].sort(),
    `PostgREST entries range query must filter local_date with gte/lte in the URL, got ${JSON.stringify(entriesCalls[0].localDates)} (P8-AC-1)`,
  );
  assert.equal(
    entriesCalls[0].params.deleted_at,
    "is.null",
    "PostgREST entries range query must exclude soft-deleted rows via deleted_at=is.null (P8-AC-1)",
  );
  assert.equal(
    entriesCalls[0].responseRows,
    30,
    `PostgREST range payload must contain only 30 rows, not the 420-day history (got ${entriesCalls[0].responseRows}) (P8-AC-1)`,
  );

  const snapshots = await backend.listSnapshotsInRange(start, endDate);
  assert.equal(snapshots.length, 30, "PostgREST listSnapshotsInRange must return only the 30 in-range snapshots (P8-AC-1)");
  assert.equal(snapshots[0].date, start);
  assert.equal(snapshots[29].date, endDate);
  const snapshotCalls = fake.getCalls("target_snapshots");
  assert.equal(snapshotCalls.length, 1, "PostgREST snapshot range must issue one range-filtered GET (P8-AC-1)");
  assert.deepEqual(
    snapshotCalls[0].localDates.slice().sort(),
    [`gte.${start}`, `lte.${endDate}`].sort(),
    `PostgREST target_snapshots range query must filter local_date with gte/lte, got ${JSON.stringify(snapshotCalls[0].localDates)} (P8-AC-1)`,
  );
  assert.equal(snapshotCalls[0].responseRows, 30, "snapshot range payload must be bounded to 30 rows (P8-AC-1)");
});

test("P8-AC-1/P8-T1: store exports range/daily-total/bounded-recent queries", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "listEntriesInRange",
    "listSnapshotsInRange",
    "listDailyLogTotals",
    "listRecentEntries",
  ]);
  for (const name of [
    "listEntriesInRange",
    "listSnapshotsInRange",
    "listDailyLogTotals",
    "listRecentEntries",
  ]) {
    assert.equal(typeof store[name], "function", `store.ts must re-export ${name}() (P8-AC-1/P8-AC-2)`);
  }
});

// Counted fake backend for the shared dashboard/trends loaders (all methods
// async and recorded with their arguments).
function createCountedBackend(history, { anchor, today = anchor } = {}) {
  const activeEntries = history.entryObjects.filter((e) => !e.deletedAt);
  const calls = [];
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const goal = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
  const settings = {
    foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
    aiSettings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
    theme: "light",
    goal,
    manualGoal: null,
    tdeeProfile: null,
    tdeeGoalSelection: null,
    autoRecalcTdee: false,
    passcodeHash: null,
  };
  function record(name, args, makeResult) {
    calls.push({ name, args });
    return Promise.resolve().then(() => clone(makeResult()));
  }
  const backend = {
    listEntries: (localDate) =>
      record("listEntries", [localDate], () => activeEntries.filter((e) => e.localDate === localDate)),
    listAllEntries: () =>
      record("listAllEntries", [], () => activeEntries.slice().sort((a, b) => a.localDate.localeCompare(b.localDate))),
    listEntriesInRange: (start, end) =>
      record("listEntriesInRange", [start, end], () =>
        activeEntries
          .filter((e) => e.localDate >= start && e.localDate <= end)
          .sort((a, b) => a.localDate.localeCompare(b.localDate) || a.createdAt.localeCompare(b.createdAt)),
      ),
    listSnapshots: () =>
      record("listSnapshots", [], () => history.snapshotObjects.slice().sort((a, b) => a.date.localeCompare(b.date))),
    listSnapshotsInRange: (start, end) =>
      record("listSnapshotsInRange", [start, end], () =>
        history.snapshotObjects
          .filter((s) => s.date >= start && s.date <= end)
          .sort((a, b) => a.date.localeCompare(b.date)),
      ),
    listDailyLogTotals: () =>
      record("listDailyLogTotals", [], () => {
        const totals = new Map();
        for (const entry of activeEntries) {
          totals.set(entry.localDate, (totals.get(entry.localDate) ?? 0) + entry.kcal);
        }
        return [...totals.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([localDate, kcal]) => ({ localDate, kcal }));
      }),
    listRecentEntries: (limit = 100) =>
      record("listRecentEntries", [limit], () =>
        activeEntries
          .slice()
          .sort(
            (a, b) =>
              b.localDate.localeCompare(a.localDate) || b.createdAt.localeCompare(a.createdAt),
          )
          .slice(0, Math.min(limit, 100)),
      ),
    listWeightCheckIns: () => record("listWeightCheckIns", [], () => []),
    resolveStoredTarget: (localDate) =>
      record("resolveStoredTarget", [localDate], () => {
        const found = history.snapshotObjects.find((s) => s.date === localDate);
        return found ?? { date: localDate, ...goal };
      }),
    currentTarget: () => record("currentTarget", [], () => goal),
    getSettings: () => record("getSettings", [], () => settings),
  };
  return { backend, calls, activeEntries, goal, settings, anchor, today };
}

test("P8-AC-1/P8-T1: loadTrendsData/loadDashboardData read only the anchor 30-day range, never listAllEntries, and preserve series7/series30 outputs", async () => {
  const dataLayer = await loadModule("../src/lib/dashboard-data.ts", [
    "loadDashboardData",
    "loadTrendsData",
  ]);
  const trendsLib = await loadModule("../src/lib/trends.ts", ["buildCalorieSeries"]);
  const anchor = "2027-06-30";
  const history = buildHistory({ days: 90, endDate: anchor });
  const start = shiftDate(anchor, -29);

  const counted = createCountedBackend(history, { anchor });
  const snapshot = await dataLayer.loadDashboardData({
    localDate: anchor,
    deviceToday: anchor,
    backend: counted.backend,
    env: {},
  });

  const byName = (name) => counted.calls.filter((c) => c.name === name);
  assert.equal(
    byName("listAllEntries").length,
    0,
    `loadDashboardData must never call listAllEntries (full history) for charts/gamification (P8-AC-1); calls=${JSON.stringify(counted.calls.map((c) => c.name))}`,
  );
  assert.equal(
    byName("listSnapshots").length,
    0,
    "loadDashboardData must not call unbounded listSnapshots for trends (P8-AC-1)",
  );

  const entryRanges = byName("listEntriesInRange");
  assert.equal(
    entryRanges.length,
    1,
    `loadDashboardData must issue exactly one range-limited entries read, saw ${entryRanges.length} (P8-AC-1)`,
  );
  assert.deepEqual(
    entryRanges[0].args,
    [start, anchor],
    `trends/metric reads must cover exactly the anchor 30-day range [${start}, ${anchor}] (P8-AC-1)`,
  );

  const snapshotRanges = byName("listSnapshotsInRange");
  assert.ok(
    snapshotRanges.length >= 1 && snapshotRanges.length <= 2,
    `snapshot range reads must be bounded to 1-2 windows, saw ${snapshotRanges.length} (P8-AC-1/P8-AC-4)`,
  );
  assert.ok(
    snapshotRanges.some((c) => c.args[0] === start && c.args[1] === anchor),
    `must read snapshot range [${start}, ${anchor}] for series30/series7 (P8-AC-1)`,
  );
  for (const call of snapshotRanges) {
    const [lo, hi] = call.args;
    assert.ok(
      hi >= lo && (new Date(`${hi}T00:00:00Z`) - new Date(`${lo}T00:00:00Z`)) / 86400000 < 30,
      `every snapshot range window must be <=30 days, got ${JSON.stringify(call.args)} (P8-AC-1/P8-AC-4)`,
    );
  }
  assert.equal(
    snapshotRanges.length,
    1,
    "when anchor==today, one 30-day snapshot range must cover both trends and the 7-day weekly-dot window (P8-AC-4)",
  );

  assert.equal(
    byName("listDailyLogTotals").length,
    1,
    "loadDashboardData must read lightweight daily totals once for gamification (P8-AC-2)",
  );
  assert.ok(
    counted.calls.length <= 10,
    `dashboard load backend operations must stay bounded (<=10), got ${counted.calls.length} (P8-AC-4)`,
  );

  const currentGoal = {
    kcal: counted.settings.goal.kcal,
    proteinG: counted.settings.goal.proteinG,
    carbsG: counted.settings.goal.carbsG,
    fatG: counted.settings.goal.fatG,
    kind: counted.settings.goal.kind,
  };
  const expected7 = trendsLib.buildCalorieSeries({
    entries: history.entryObjects,
    snapshots: history.snapshotObjects,
    currentGoal,
    anchorDate: anchor,
    days: 7,
  });
  const expected30 = trendsLib.buildCalorieSeries({
    entries: history.entryObjects,
    snapshots: history.snapshotObjects,
    currentGoal,
    anchorDate: anchor,
    days: 30,
  });
  assert.deepEqual(
    snapshot.trends.series7,
    expected7,
    "range-limited series7 output must remain identical to the Phase 4 golden calculation (P8-AC-1/P8-AC-4)",
  );
  assert.deepEqual(
    snapshot.trends.series30,
    expected30,
    "range-limited series30 output must remain identical to the Phase 4 golden calculation (P8-AC-1/P8-AC-4)",
  );

  // The 90-day history has older entries outside the 30-day window; prove
  // they are not present in the range read and do not change chart output.
  assert.equal(
    byName("listEntriesInRange")[0].args[0],
    start,
    "older history before the anchor 30-day range must not be read for charts (P8-AC-1)",
  );
  const olderEntries = history.entryObjects.filter((e) => e.localDate < start);
  assert.ok(olderEntries.length > 0, "fixture must contain older out-of-range entries");

  // loadTrendsData (used by getTrendsView) obeys the same range-only contract.
  const countedTrends = createCountedBackend(history, { anchor });
  const trends = await dataLayer.loadTrendsData({
    localDate: anchor,
    deviceToday: anchor,
    backend: countedTrends.backend,
    env: {},
  });
  const trendCalls = (name) => countedTrends.calls.filter((c) => c.name === name);
  assert.equal(trendCalls("listAllEntries").length, 0, "loadTrendsData must never call listAllEntries (P8-AC-1)");
  assert.equal(trendCalls("listSnapshots").length, 0, "loadTrendsData must not call unbounded listSnapshots (P8-AC-1)");
  assert.equal(trendCalls("listEntriesInRange").length, 1, "loadTrendsData must issue one range entries read (P8-AC-1)");
  assert.deepEqual(trendCalls("listEntriesInRange")[0].args, [start, anchor], "loadTrendsData range must be anchor-29..anchor (P8-AC-1)");
  assert.equal(trendCalls("listSnapshotsInRange").length, 1, "loadTrendsData must issue one range snapshots read (P8-AC-1)");
  assert.deepEqual(trendCalls("listSnapshotsInRange")[0].args, [start, anchor], "snapshot range must be anchor-29..anchor (P8-AC-1)");
  assert.equal(trendCalls("listWeightCheckIns").length, 1, "loadTrendsData reads weight check-ins once (P8-AC-1)");
  assert.ok(countedTrends.calls.length <= 6, `loadTrendsData backend ops must be bounded (<=6), got ${countedTrends.calls.length} (P8-AC-1)`);
  assert.deepEqual(trends.series7, expected7, "loadTrendsData series7 must match golden Phase 4 output (P8-AC-1)");
  assert.deepEqual(trends.series30, expected30, "loadTrendsData series30 must match golden Phase 4 output (P8-AC-1)");
});

test("P8-AC-1/P8-T1: getTrendsView action delegates to the range-limited loader instead of listAllEntries", () => {
  const actions = readRel("src/app/actions.ts");
  const body = extractFunctionBody(actions, "getTrendsView");
  assert.doesNotMatch(
    body,
    /\blistAllEntries\s*\(/,
    "getTrendsView must not load full entry history with listAllEntries (P8-AC-1)",
  );
  assert.doesNotMatch(
    body,
    /\blistSnapshots\s*\(/,
    "getTrendsView must not load full snapshot history with listSnapshots (P8-AC-1)",
  );
  assert.match(
    body,
    /\b(loadTrendsData|listEntriesInRange|listSnapshotsInRange)\b/,
    "getTrendsView must use the range-limited trends loader / range queries (P8-AC-1)",
  );
});

test("P8-AC-2/P8-T1: daily log totals are lightweight (date + kcal only) in memory and PostgREST and preserve streak/target-hit semantics", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", ["createPersistenceBackend"]);
  const gam = await loadModule("../src/lib/gamification.ts", ["computeGamification"]);

  // Memory backend: aggregate per day, exclude deleted, return only keys.
  const mem = persistence.createPersistenceBackend({ env: {} });
  assert.equal(
    typeof mem.listDailyLogTotals,
    "function",
    "PersistenceBackend must expose listDailyLogTotals() (P8-AC-2)",
  );
  await mem.createEntry({ localDate: "2034-03-01", name: "a", kcal: 500, proteinG: 10, carbsG: 10, fatG: 10 });
  await mem.createEntry({ localDate: "2034-03-01", name: "b", kcal: 700, proteinG: 10, carbsG: 10, fatG: 10 });
  await mem.createEntry({ localDate: "2034-03-02", name: "c", kcal: 1800, proteinG: 10, carbsG: 10, fatG: 10 });
  const dead = await mem.createEntry({ localDate: "2034-03-03", name: "dead", kcal: 999, proteinG: 10, carbsG: 10, fatG: 10 });
  await mem.softDeleteEntry(dead.id);
  const memTotals = await mem.listDailyLogTotals();
  const relevant = memTotals.filter((t) => t.localDate.startsWith("2034-03-"));
  assert.deepEqual(
    relevant,
    [
      { localDate: "2034-03-01", kcal: 1200 },
      { localDate: "2034-03-02", kcal: 1800 },
    ],
    "memory listDailyLogTotals must sum active kcal per day, exclude deleted entries, sorted ascending (P8-AC-2)",
  );
  for (const total of relevant) {
    assert.deepEqual(
      Object.keys(total).sort(),
      ["kcal", "localDate"],
      "daily totals must be lightweight {localDate,kcal} keys only (P8-AC-2)",
    );
  }

  // PostgREST backend: select only local_date,kcal columns (not full entries).
  const endDate = "2027-06-30";
  const history = buildHistory({ days: 60, endDate });
  const deletedRow = postgrestEntryRow({
    id: "hist-deleted",
    localDate: endDate,
    kcal: 5000,
    createdAt: `${endDate}T23:00:00.000Z`,
    deletedAt: `${endDate}T23:05:00.000Z`,
  });
  const fake = makeFakePostgrest({
    tables: {
      entries: [...history.entriesRows, deletedRow],
      target_snapshots: history.snapshotRows,
    },
  });
  const pg = persistence.createPersistenceBackend({ env: PG_ENV, fetchImpl: fake.fetchImpl });
  assert.equal(typeof pg.listDailyLogTotals, "function", "PostgREST backend must expose listDailyLogTotals() (P8-AC-2)");
  const pgTotals = await pg.listDailyLogTotals();
  assert.equal(pgTotals.length, 60, "PostgREST daily totals must return one aggregate per active logged day (P8-AC-2)");
  assert.ok(pgTotals.every((t) => t.localDate >= history.firstDate && t.localDate <= endDate));
  const calls = fake.getCalls("entries");
  assert.equal(calls.length, 1, "listDailyLogTotals must issue one GET entries query (P8-AC-2)");
  const select = (calls[0].select ?? "").split(",").map((s) => s.trim()).filter(Boolean).sort();
  assert.deepEqual(
    select,
    ["kcal", "local_date"],
    `daily totals PostgREST query must select only local_date,kcal lightweight columns, got select=${JSON.stringify(calls[0].select)} (P8-AC-2)`,
  );
  assert.equal(
    calls[0].params.deleted_at,
    "is.null",
    "daily totals query must exclude deleted rows via deleted_at=is.null (P8-AC-2)",
  );
  const last = pgTotals[pgTotals.length - 1];
  const dayRows = history.entriesRows.filter((r) => r.local_date === endDate && !r.deleted_at);
  assert.equal(
    last.kcal,
    dayRows.reduce((s, r) => s + r.kcal, 0),
    "PostgREST daily totals must sum active kcal per day (excluding the 5000kcal deleted entry) (P8-AC-2)",
  );

  // computeGamification must accept dailyTotals (no full entries) and match
  // the entries-based result exactly.
  const goal = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
  const entries = [
    memoryEntry("2026-12-16", 1800),
    memoryEntry("2026-12-17", 1900),
    memoryEntry("2026-12-18", 2100),
    memoryEntry("2026-12-18", 400, { id: "e-extra", name: "snack" }),
    memoryEntry("2026-12-14", 2500, { id: "e-deleted", deletedAt: "2026-12-14T13:00:00.000Z" }),
  ];
  const snapshots = [
    memorySnapshot("2026-12-17", { kcal: 2000, kind: "limit" }),
    memorySnapshot("2026-12-18", { kcal: 2500, kind: "surplus" }),
  ];
  const dailyTotals = [
    { localDate: "2026-12-16", kcal: 1800 },
    { localDate: "2026-12-17", kcal: 1900 },
    { localDate: "2026-12-18", kcal: 2500 },
  ];
  const fromEntries = gam.computeGamification({ entries, snapshots, currentGoal: goal, todayLocalDate: "2026-12-18" });
  let fromTotals;
  try {
    fromTotals = gam.computeGamification({
      dailyTotals,
      snapshots,
      currentGoal: goal,
      todayLocalDate: "2026-12-18",
    });
  } catch (err) {
    assert.fail(
      `computeGamification must accept lightweight {dailyTotals} input without full entry objects (P8-AC-2): ${err.message}`,
    );
  }
  assert.deepEqual(
    fromTotals,
    fromEntries,
    "dailyTotals-driven gamification must preserve streak, weekly target-hit dots and badges exactly (P8-AC-2)",
  );
  assert.equal(fromTotals.currentStreak, 3, "today-present streak preserved (P8-AC-2)");
  assert.equal(fromTotals.longestStreak, 3, "longest streak preserved (P8-AC-2)");
  assert.equal(fromTotals.weeklyDots[6].status, "hit", "surplus weekend target-hit semantics preserved (P8-AC-2)");
});

test("P8-AC-2/P8-T1: recent meals use a bounded recent-entries query capped at 100, excluding deleted history and preserving recent outputs", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", ["createPersistenceBackend"]);
  const favorites = await loadModule("../src/lib/favorites.ts", ["deriveRecentMeals"]);

  assert.equal(
    typeof persistence.RECENT_ENTRIES_CAP,
    "number",
    "src/lib/persistence.ts must export the documented RECENT_ENTRIES_CAP constant (P8-AC-2)",
  );
  assert.equal(
    persistence.RECENT_ENTRIES_CAP,
    100,
    "documented recent-entries cap must be 100 (P8-AC-2)",
  );

  const endDate = "2036-06-30";
  const history = buildHistory({ days: 365, endDate });

  // Memory backend bound + ordering + deleted exclusion.
  const mem = persistence.createPersistenceBackend({ env: {} });
  assert.equal(
    typeof mem.listRecentEntries,
    "function",
    "PersistenceBackend must expose listRecentEntries(limit?) (P8-AC-2)",
  );
  for (const entry of history.entryObjects) {
    await mem.createEntry({
      localDate: entry.localDate,
      name: entry.name,
      kcal: entry.kcal,
      proteinG: entry.proteinG,
      carbsG: entry.carbsG,
      fatG: entry.fatG,
      grams: entry.grams,
      quantity: entry.quantity,
      unit: entry.unit,
      assumptionNote: entry.assumptionNote,
    });
  }
  const deletedNewest = await mem.createEntry({
    localDate: "2036-07-01",
    name: "deleted newest",
    kcal: 999,
    proteinG: 1,
    carbsG: 1,
    fatG: 1,
  });
  await mem.softDeleteEntry(deletedNewest.id);

  const recentMem = await mem.listRecentEntries();
  assert.equal(
    recentMem.length,
    persistence.RECENT_ENTRIES_CAP,
    `memory listRecentEntries() must return at most the documented ${persistence.RECENT_ENTRIES_CAP}-entry cap for 365+ days of history (P8-AC-2)`,
  );
  assert.equal(recentMem[0].localDate, endDate, "most recent active entry must come first (deleted newest excluded) (P8-AC-2)");
  assert.equal(recentMem[0].name, `History meal ${endDate} 0`, "newest active entry content preserved (P8-AC-2)");
  assert.ok(
    recentMem.every((e, i) => i === 0 || e.localDate <= recentMem[i - 1].localDate),
    "listRecentEntries must be ordered newest-first (P8-AC-2)",
  );
  assert.ok(
    recentMem.every((e) => e.localDate <= endDate),
    "deleted newest entry must be excluded from recent results (P8-AC-2)",
  );
  const recentFive = await mem.listRecentEntries(5);
  assert.equal(recentFive.length, 5, "listRecentEntries(5) must honor smaller explicit limits (P8-AC-2)");
  assert.deepEqual(
    recentFive.map((e) => e.localDate),
    [0, 1, 2, 3, 4].map((n) => shiftDate(endDate, -n)),
    "listRecentEntries(5) returns the 5 newest active days first (P8-AC-2)",
  );
  const capped = await mem.listRecentEntries(1000);
  assert.equal(
    capped.length,
    persistence.RECENT_ENTRIES_CAP,
    "listRecentEntries must cap oversized limits at RECENT_ENTRIES_CAP (P8-AC-2)",
  );

  // PostgREST query uses deleted_at=is.null, newest-first order and limit <= cap.
  const fake = makeFakePostgrest({
    tables: {
      entries: history.entriesRows,
      target_snapshots: history.snapshotRows,
    },
  });
  const pg = persistence.createPersistenceBackend({ env: PG_ENV, fetchImpl: fake.fetchImpl });
  assert.equal(typeof pg.listRecentEntries, "function", "PostgREST backend must expose listRecentEntries(limit?) (P8-AC-2)");
  const recentPg = await pg.listRecentEntries();
  assert.equal(recentPg.length, 100, "PostgREST listRecentEntries must return at most 100 entries from a 365-day history (P8-AC-2)");
  assert.equal(recentPg[0].localDate, endDate, "PostgREST recent query must order newest local_date first (P8-AC-2)");
  assert.ok(
    recentPg.every((e, i) => i === 0 || e.localDate <= recentPg[i - 1].localDate),
    "PostgREST recent entries sorted newest-first (P8-AC-2)",
  );
  const pgCalls = fake.getCalls("entries");
  assert.equal(pgCalls.length, 1, "listRecentEntries must issue one GET entries request (P8-AC-2)");
  assert.equal(pgCalls[0].params.deleted_at, "is.null", "recent query must exclude deleted rows (P8-AC-2)");
  assert.equal(
    Number(pgCalls[0].limit),
    100,
    `recent query must send limit=100 (documented cap), got limit=${JSON.stringify(pgCalls[0].limit)} (P8-AC-2)`,
  );
  const order = (pgCalls[0].order ?? "").toLowerCase();
  assert.ok(
    order.includes("local_date.desc") && order.includes("created_at.desc"),
    `recent query must order by local_date.desc,created_at.desc, got ${JSON.stringify(pgCalls[0].order)} (P8-AC-2)`,
  );
  assert.equal(pgCalls[0].responseRows, 100, "recent payload must be bounded to 100 rows, not the 365-day history (P8-AC-2)");

  await pg.listRecentEntries(5);
  const pgCalls2 = fake.getCalls("entries");
  assert.equal(Number(pgCalls2[1].limit), 5, "listRecentEntries(5) must send limit=5 (P8-AC-2)");
  assert.equal(pgCalls2[1].responseRows, 5, "explicit smaller limit payload bounded to 5 rows (P8-AC-2)");

  // Recent-meal outputs preserved: deriving from the bounded 100 newest
  // entries matches the top recents from full history.
  const fullRecents = favorites.deriveRecentMeals(history.entryObjects);
  const boundedRecents = favorites.deriveRecentMeals(recentMem);
  assert.equal(boundedRecents.length, 100, "bounded recent entries produce recents for recent data (P8-AC-2)");
  assert.deepEqual(
    boundedRecents.slice(0, 10).map((r) => [r.key, r.name, r.totalKcal, r.lastLocalDate]),
    fullRecents.slice(0, 10).map((r) => [r.key, r.name, r.totalKcal, r.lastLocalDate]),
    "bounded recent-meal derivation must preserve the top recent meals from full history (P8-AC-2)",
  );
});

test("P8-AC-2/P8-T1: getFavoritesAndRecents and relogRecentMeal actions use the bounded recent-entries query instead of listAllEntries", () => {
  const actions = readRel("src/app/actions.ts");
  const favoritesBody = extractFunctionBody(actions, "getFavoritesAndRecents");
  assert.doesNotMatch(
    favoritesBody,
    /\blistAllEntries\s*\(/,
    "getFavoritesAndRecents must not load full entry history with listAllEntries (P8-AC-2)",
  );
  assert.match(
    favoritesBody,
    /\blistRecentEntries\s*\(/,
    "getFavoritesAndRecents must derive recentMeals from listRecentEntries (bounded recent entries) (P8-AC-2)",
  );
  assert.match(
    favoritesBody,
    /\bderiveRecentMeals\s*\(/,
    "getFavoritesAndRecents must keep using deriveRecentMeals on the bounded entries (P8-AC-2)",
  );

  const relogBody = extractFunctionBody(actions, "relogRecentMeal");
  assert.doesNotMatch(
    relogBody,
    /\blistAllEntries\s*\(/,
    "relogRecentMeal must not resolve the recent meal from full entry history (P8-AC-2)",
  );
  assert.match(
    relogBody,
    /\blistRecentEntries\s*\(/,
    "relogRecentMeal must resolve the recent meal from the bounded listRecentEntries query (P8-AC-2)",
  );
});
