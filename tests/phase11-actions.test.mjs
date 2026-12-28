import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { loadModule } from "./helpers.mjs";

// Phase 11 / P11-T3 (P11-AC-3).
// Covers:
// - DayView.cardioSessions / DayView.cardioKcalTotal;
// - loadDashboardData reads the viewed date's sessions at most once and
//   treats a backend missing listCardioSessions as empty with zero extra calls;
// - loadTrendsData, 7/30-day series, daily totals, streak, weekly dots,
//   badges, XP and quests remain food-only;
// - session-guarded logCardioSession/editCardioSession/
//   deleteCardioSessionAction actions return refreshed day+trends snapshots
//   and never touch food/targets/settings/gamification.
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function entry(overrides = {}) {
  return {
    id: "entry",
    groupId: null,
    localDate: "2031-03-15",
    createdAt: "2031-03-15T08:00:00.000Z",
    name: "probe food",
    kcal: 500,
    proteinG: 30,
    carbsG: 50,
    fatG: 15,
    grams: 200,
    quantity: null,
    unit: null,
    assumptionNote: null,
    deletedAt: null,
    ...overrides,
  };
}

function cardio(overrides = {}) {
  return {
    id: "cardio-1",
    localDate: "2031-03-15",
    createdAt: "2031-03-15T09:00:00.000Z",
    machine: "bike",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    kcal: 318,
    resistanceLevel: 12,
    cadenceRpm: null,
    inclineDeg: null,
    speedKmh: null,
    distanceKm: null,
    ...overrides,
  };
}

function makeFakeBackend({ includeCardio = true } = {}) {
  const today = "2031-03-15";
  const yesterday = "2031-03-14";
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const goal = { kcal: 2200, proteinG: 160, carbsG: 210, fatG: 70, kind: "limit" };
  const settings = {
    foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
    aiSettings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
    theme: "system",
    goal,
    manualGoal: null,
    tdeeProfile: null,
    tdeeGoalSelection: null,
    autoRecalcTdee: false,
    passcodeHash: null,
  };
  const entries = [
    entry({ id: "entry-today", localDate: today, createdAt: "2031-03-15T08:00:00.000Z" }),
    entry({
      id: "entry-yesterday",
      localDate: yesterday,
      createdAt: "2031-03-14T08:00:00.000Z",
      name: "yesterday food",
      kcal: 1500,
      proteinG: 100,
      carbsG: 140,
      fatG: 50,
    }),
  ];
  const snapshots = [
    { date: yesterday, ...goal },
    { date: today, ...goal },
  ];
  const cardioSessions = [
    cardio({ id: "cardio-a", localDate: today, createdAt: "2031-03-15T09:00:00.000Z", kcal: 318 }),
    cardio({
      id: "cardio-b",
      localDate: today,
      createdAt: "2031-03-15T10:00:00.000Z",
      kcal: 307,
      machine: "treadmill",
      resistanceLevel: null,
      inclineDeg: 5,
      speedKmh: 4.8,
    }),
    cardio({
      id: "cardio-other",
      localDate: yesterday,
      createdAt: "2031-03-14T09:00:00.000Z",
      kcal: 999,
    }),
  ];

  const calls = [];
  let active = 0;
  let maxActive = 0;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 15));

  async function track(name, args, makeResult) {
    calls.push({ name, args });
    active += 1;
    maxActive = Math.max(maxActive, active);
    try {
      await wait();
      return clone(makeResult());
    } finally {
      active -= 1;
    }
  }

  const backend = {
    listEntries: (localDate) =>
      track("listEntries", [localDate], () =>
        entries.filter((e) => e.localDate === localDate && !e.deletedAt),
      ),
    currentTarget: () => track("currentTarget", [], () => goal),
    getSettings: () => track("getSettings", [], () => settings),
    listSnapshots: () => track("listSnapshots", [], () => snapshots),
    listAllEntries: () => track("listAllEntries", [], () => entries.filter((e) => !e.deletedAt)),
    listEntriesInRange: (start, end) =>
      track("listEntriesInRange", [start, end], () =>
        entries
          .filter((e) => !e.deletedAt && e.localDate >= start && e.localDate <= end)
          .sort(
            (a, b) =>
              a.localDate.localeCompare(b.localDate) ||
              a.createdAt.localeCompare(b.createdAt),
          ),
      ),
    listSnapshotsInRange: (start, end) =>
      track("listSnapshotsInRange", [start, end], () =>
        snapshots
          .filter((s) => s.date >= start && s.date <= end)
          .sort((a, b) => a.date.localeCompare(b.date)),
      ),
    listDailyLogTotals: () =>
      track("listDailyLogTotals", [], () => {
        const totals = new Map();
        for (const item of entries) {
          if (item.deletedAt) continue;
          totals.set(item.localDate, (totals.get(item.localDate) ?? 0) + item.kcal);
        }
        return [...totals.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([localDate, kcal]) => ({ localDate, kcal }));
      }),
    listRecentEntries: (limit = 100) =>
      track("listRecentEntries", [limit], () => entries.slice(0, limit)),
    listWeightCheckIns: () => track("listWeightCheckIns", [], () => []),
  };
  if (includeCardio) {
    backend.listCardioSessions = (localDate) =>
      track("listCardioSessions", [localDate], () =>
        cardioSessions
          .filter((s) => s.localDate === localDate)
          .sort(
            (a, b) =>
              a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id),
          ),
      );
  }
  return {
    backend,
    calls,
    today,
    yesterday,
    get maxActive() {
      return maxActive;
    },
    reset() {
      calls.length = 0;
      active = 0;
      maxActive = 0;
    },
  };
}

test("P11-AC-3/P11-T3: loadDashboardData reads viewed-date cardio sessions once and exposes cardioSessions/cardioKcalTotal without changing food trends or gamification", async () => {
  const dataLayer = await loadModule("../src/lib/dashboard-data.ts", [
    "loadDashboardData",
    "loadTrendsData",
  ]);

  const withCardio = makeFakeBackend({ includeCardio: true });
  const result = await dataLayer.loadDashboardData({
    localDate: withCardio.today,
    deviceToday: withCardio.today,
    backend: withCardio.backend,
    env: {},
  });

  assert.deepEqual(
    result.day.cardioSessions?.map((s) => s.id),
    ["cardio-a", "cardio-b"],
    "DayView.cardioSessions must contain the viewed date's sessions in order (P11-AC-3)",
  );
  assert.equal(
    result.day.cardioKcalTotal,
    625,
    "DayView.cardioKcalTotal must be the integer sum of the viewed date's session kcal (P11-AC-3)",
  );

  const cardioCalls = withCardio.calls.filter((c) => c.name === "listCardioSessions");
  assert.equal(cardioCalls.length, 1, "loadDashboardData must read cardio sessions once per request (P11-AC-3)");
  assert.deepEqual(cardioCalls[0].args, [withCardio.today], "cardio read must be for the viewed localDate (P11-AC-3)");
  const counts = new Map();
  for (const call of withCardio.calls) counts.set(call.name, (counts.get(call.name) ?? 0) + 1);
  assert.deepEqual(
    [...counts.entries()].filter(([, count]) => count > 1),
    [],
    `each backend read must happen at most once per dashboard request (P11-AC-3); calls=${JSON.stringify(withCardio.calls.map((c) => c.name))}`,
  );
  assert.ok(
    withCardio.calls.length <= 9,
    `dashboard load with cardio must stay a bounded set of reads (<=9), got ${withCardio.calls.length} (P11-AC-3)`,
  );
  assert.ok(
    withCardio.maxActive >= 2,
    `cardio and existing reads must run concurrently (Promise.all), maxActive=${withCardio.maxActive} (P11-AC-3)`,
  );

  // Food-only outputs are identical with and without cardio sessions.
  const withoutCardio = makeFakeBackend({ includeCardio: true });
  withoutCardio.backend.listCardioSessions = () => Promise.resolve([]);
  const baseline = await dataLayer.loadDashboardData({
    localDate: withoutCardio.today,
    deviceToday: withoutCardio.today,
    backend: withoutCardio.backend,
    env: {},
  });
  assert.deepEqual(
    result.day.entries,
    baseline.day.entries,
    "cardio sessions must not alter food entries (P11-AC-3)",
  );
  assert.deepEqual(
    result.day.target,
    baseline.day.target,
    "cardio sessions must not alter target snapshots (P11-AC-3)",
  );
  assert.deepEqual(
    result.day.gamification,
    baseline.day.gamification,
    "cardio sessions must not alter streak, weekly dots, badges, XP or quests (P11-AC-3)",
  );
  assert.deepEqual(
    result.trends.series7,
    baseline.trends.series7,
    "cardio sessions must not alter the 7-day calorie series (P11-AC-3)",
  );
  assert.deepEqual(
    result.trends.series30,
    baseline.trends.series30,
    "cardio sessions must not alter the 30-day calorie series (P11-AC-3)",
  );

  const todayPoint = result.trends.series7.points.find((p) => p.date === withCardio.today);
  assert.equal(
    todayPoint?.kcal,
    500,
    "7-day calorie series point must equal food kcal only (500), not food+cardio (P11-AC-3)",
  );
  const todayDot = result.day.gamification.weeklyDots.find((d) => d.date === withCardio.today);
  assert.equal(
    todayDot?.totalKcal,
    500,
    "weekly target-hit dot total must equal food kcal only (500), not food+cardio (P11-AC-3)",
  );
  assert.deepEqual(
    baseline.day.cardioSessions,
    [],
    "empty cardio result must expose an empty cardioSessions array (P11-AC-3)",
  );
  assert.equal(baseline.day.cardioKcalTotal, 0, "no sessions must give cardioKcalTotal 0 (P11-AC-3)");

  // loadTrendsData never reads cardio sessions.
  withCardio.reset();
  await dataLayer.loadTrendsData({
    localDate: withCardio.today,
    deviceToday: withCardio.today,
    backend: withCardio.backend,
    env: {},
  });
  assert.equal(
    withCardio.calls.filter((c) => c.name === "listCardioSessions").length,
    0,
    "loadTrendsData must remain food-only and never read cardio sessions (P11-AC-3)",
  );
});

test("P11-AC-3/P11-T3: legacy/Phase 7-8 backends without listCardioSessions are treated as empty with zero extra calls", async () => {
  const dataLayer = await loadModule("../src/lib/dashboard-data.ts", ["loadDashboardData"]);
  const legacy = makeFakeBackend({ includeCardio: false });
  assert.equal(
    "listCardioSessions" in legacy.backend,
    false,
    "test fixture check: legacy backend must not expose listCardioSessions",
  );

  const result = await dataLayer.loadDashboardData({
    localDate: legacy.today,
    deviceToday: legacy.today,
    backend: legacy.backend,
    env: {},
  });
  assert.deepEqual(
    result.day.cardioSessions,
    [],
    "missing backend.listCardioSessions must be treated as empty cardioSessions without error (P11-AC-3)",
  );
  assert.equal(
    result.day.cardioKcalTotal,
    0,
    "missing backend.listCardioSessions must yield cardioKcalTotal 0 (P11-AC-3)",
  );
  assert.ok(
    legacy.calls.length <= 8,
    `legacy backends must not incur extra backend calls for the missing cardio method (<=8), got ${legacy.calls.length} (P11-AC-3)`,
  );
  assert.equal(
    legacy.calls.filter((c) => c.name === "listCardioSessions").length,
    0,
    "no cardio call can be issued when the backend lacks the method (P11-AC-3)",
  );
});

test("P11-AC-3/P11-T3: DayView type gains cardioSessions: CardioSession[] and cardioKcalTotal: number", () => {
  const src = readRel("src/lib/dashboard-data.ts");
  const start = src.indexOf("export interface DayView");
  assert.notEqual(start, -1, "src/lib/dashboard-data.ts must export interface DayView (P11-AC-3)");
  const open = src.indexOf("{", start);
  let depth = 0;
  let end = -1;
  for (let i = open; i < src.length; i += 1) {
    if (src[i] === "{") depth += 1;
    else if (src[i] === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  assert.ok(end > open, "DayView interface body must be well-formed (P11-AC-3)");
  const body = src.slice(open, end + 1);
  assert.match(
    body,
    /\bcardioSessions\s*:\s*CardioSession\s*\[\s*\]/,
    "DayView must declare cardioSessions: CardioSession[] (P11-AC-3)",
  );
  assert.match(
    body,
    /\bcardioKcalTotal\s*:\s*number\b/,
    "DayView must declare cardioKcalTotal: number (P11-AC-3)",
  );
  assert.match(
    src,
    /\bCardioSession\b/,
    "dashboard-data.ts must reference/import the CardioSession type (P11-AC-3)",
  );
});

function exportedFunctionInfo(source, fileName, name) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const stmt of sf.statements) {
    if (!ts.isFunctionDeclaration(stmt) || !stmt.name || stmt.name.text !== name) continue;
    const exported = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) return null;
    const text = stmt.getText(sf);
    const ret = stmt.type ? stmt.type.getText(sf) : "";
    const params = stmt.parameters.map((p) => p.getText(sf));
    const bodyText = stmt.body ? stmt.body.getText(sf) : "";
    const isAsync = Boolean(stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.AsyncKeyword));
    return { text, ret, params, bodyText, isAsync };
  }
  return null;
}

test("P11-AC-3/P11-T3: actions.ts exports session-guarded cardio actions returning refreshed DashboardMutationResult snapshots without touching food/targets/settings", () => {
  const actions = readRel("src/app/actions.ts");
  const specs = [
    {
      name: "logCardioSession",
      expectedParams: ["input", "deviceToday?"],
      storeCall: "createCardioSession",
    },
    {
      name: "editCardioSession",
      expectedParams: ["id", "input", "deviceToday?"],
      storeCall: "updateCardioSession",
    },
    {
      name: "deleteCardioSessionAction",
      expectedParams: ["id", "localDate?", "deviceToday?"],
      storeCall: "deleteCardioSession",
    },
  ];
  const forbiddenBodyCalls = [
    "createEntry",
    "createEntriesSubmission",
    "updateEntry",
    "softDeleteEntry",
    "restoreEntry",
    "updateSettings",
    "setGoalForDate",
    "applyManualOverride",
    "saveFoodDefaults",
    "applyGoal",
    "overrideGoal",
    "saveWeightCheckIn",
    "deleteWeightCheckIn",
    "saveFavoriteMeal",
    "savePantryItem",
    "logWeightCheckIn",
  ];

  for (const spec of specs) {
    const info = exportedFunctionInfo(actions, "actions.ts", spec.name);
    assert.ok(info, `src/app/actions.ts must export async function ${spec.name} (P11-AC-3)`);
    assert.equal(info.isAsync, true, `${spec.name} must be async (P11-AC-3)`);
    assert.match(
      info.ret.replace(/\s+/g, " "),
      /^Promise<DashboardMutationResult\b/,
      `${spec.name} must return Promise<DashboardMutationResult<...>> with the refreshed day+trends snapshot (P11-AC-3); got ${info.ret}`,
    );

    // Parameter names/optionality follow the Phase 11 action contract.
    assert.equal(
      info.params.length,
      spec.expectedParams.length,
      `${spec.name} must accept ${spec.expectedParams.join(", ")}; got ${info.params.join(", ")} (P11-AC-3)`,
    );
    for (let i = 0; i < spec.expectedParams.length; i += 1) {
      const expected = spec.expectedParams[i].replace("?", "");
      const optional = spec.expectedParams[i].endsWith("?");
      assert.match(
        info.params[i],
        new RegExp(`\\b${expected}\\b`),
        `${spec.name} parameter ${i + 1} must be named ${expected} (P11-AC-3); got ${info.params[i]}`,
      );
      if (optional) {
        assert.match(
          info.params[i],
          new RegExp(`\\b${expected}\\s*\\?\\s*:`),
          `${spec.name} ${expected} must be optional (P11-AC-3); got ${info.params[i]}`,
        );
      }
    }

    // Session guard must run before any store/snapshot access.
    const guardIdx = info.bodyText.search(/await\s+requireSession\s*\(\s*\)/);
    assert.ok(guardIdx >= 0, `${spec.name} must await requireSession() (P11-AC-3)`);
    assert.match(
      info.bodyText,
      new RegExp(`\\b${spec.storeCall}\\s*\\(`),
      `${spec.name} must persist via ${spec.storeCall} (P11-AC-3)`,
    );
    const firstStoreIdx = info.bodyText.search(
      new RegExp(`\\b(${spec.storeCall}|snapshotFor|loadDashboardData|getSettings)\\s*\\(`),
    );
    assert.ok(
      firstStoreIdx > guardIdx,
      `${spec.name} must call requireSession() before any store/snapshot access (P11-AC-3)`,
    );
    assert.match(
      info.bodyText,
      /\b(snapshotFor|loadDashboardData)\s*\(/,
      `${spec.name} must return a refreshed day+trends snapshot (P11-AC-3)`,
    );

    for (const forbidden of forbiddenBodyCalls) {
      assert.ok(
        !new RegExp(`\\b${forbidden}\\s*\\(`).test(info.bodyText),
        `${spec.name} must never alter food/targets/settings/gamification via ${forbidden}() (P11-AC-3)`,
      );
    }
  }
});
