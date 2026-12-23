import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { loadModule } from "./helpers.mjs";

// Phase 7 / P7-T2, P7-T3, P7-T4.
// Covers:
// - P7-AC-2: shared server data layer (src/lib/dashboard-data.ts) loads
//   settings/target snapshots/entries/gamification/trends inputs once per
//   request in parallel and reuses them across day/trends/gamification.
// - P7-AC-3: every dashboard mutation returns DashboardMutationResult
//   (day + trends snapshot) from the shared data layer.
// - P7-AC-5: PostgREST multi-item submissions insert entries in one batch POST,
//   resolve/materialise the target snapshot once per date independent of item
//   count, and still clean up group/entries on partial failure.
// Contracts assumed: see TASKS.md "Phase 7 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const MUTATION_ACTIONS = [
  "addManualEntry",
  "addManualEntries",
  "confirmAiEntries",
  "confirmEntryCorrection",
  "savePantryItemAction",
  "saveAiSettings",
  "editEntry",
  "scaleEntryByGrams",
  "scaleEntryByMultiplier",
  "deleteEntry",
  "undoDeleteEntry",
  "saveFoodDefaults",
  "saveTheme",
  "applyGoal",
  "overrideGoal",
  "saveEntryToFavorites",
  "saveGroupToFavorites",
  "saveFavoriteMealAction",
  "deleteFavoriteMealAction",
  "deletePantryItemAction",
  "relogPantryItem",
  "relogFavoriteMeal",
  "relogRecentMeal",
  "logWeightCheckIn",
  "deleteWeightCheckInAction",
  "saveAutoRecalcTdee",
];

function exportedFunctionReturnTypes(source, fileName) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const map = new Map();
  const isExported = (node) =>
    Boolean(node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword));
  for (const stmt of sf.statements) {
    if (!isExported(stmt)) continue;
    if (ts.isFunctionDeclaration(stmt) && stmt.name) {
      const ret = stmt.type ? source.slice(stmt.type.getStart(sf), stmt.type.getEnd()) : "<missing>";
      map.set(stmt.name.text, ret);
    } else if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name)) continue;
        const ret = decl.type ? source.slice(decl.type.getStart(sf), decl.type.getEnd()) : "<missing>";
        map.set(decl.name.text, ret);
      }
    }
  }
  return map;
}

function findExportedTypeText(source, fileName, name) {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  for (const stmt of sf.statements) {
    const exported = stmt.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!exported) continue;
    if (stmt.name && ts.isIdentifier(stmt.name) && stmt.name.text === name) {
      return source.slice(stmt.getStart(sf), stmt.getEnd());
    }
  }
  return null;
}

// Counted fake-in-memory PersistenceBackend for the shared data loader.
function createCountedBackend() {
  const today = "2031-03-15";
  const yesterday = "2031-03-14";
  const clone = (value) => JSON.parse(JSON.stringify(value));
  const goal = { kcal: 2200, proteinG: 160, carbsG: 210, fatG: 70, kind: "limit" };
  const settings = {
    foodDefaults: { meatVegDefault: "cooked", riceDefault: "raw", extraRules: "phase7 rules" },
    aiSettings: {
      primaryProvider: "openrouter",
      opencodeGoModel: "",
      openrouterModel: "phase7-override-model",
    },
    theme: "dark",
    goal,
    manualGoal: null,
    tdeeProfile: null,
    tdeeGoalSelection: null,
    autoRecalcTdee: true,
    passcodeHash: "scrypt:do-not-expose:secret",
  };
  const baseEntry = {
    groupId: null,
    grams: 150,
    quantity: null,
    unit: null,
    assumptionNote: null,
    deletedAt: null,
  };
  const entries = [
    {
      ...baseEntry,
      id: "entry-today",
      localDate: today,
      createdAt: "2031-03-15T08:00:00.000Z",
      name: "phase7 counted probe",
      kcal: 420,
      proteinG: 32,
      carbsG: 44,
      fatG: 12,
    },
    {
      ...baseEntry,
      id: "entry-yesterday",
      localDate: yesterday,
      createdAt: "2031-03-14T08:00:00.000Z",
      name: "phase7 yesterday probe",
      kcal: 1500,
      proteinG: 100,
      carbsG: 140,
      fatG: 50,
    },
  ];
  const snapshots = [
    { date: yesterday, ...goal },
    { date: today, ...goal },
  ];
  const weightCheckIns = [
    {
      id: "w-1",
      localDate: "2031-03-10",
      weightKg: 78.5,
      note: null,
      createdAt: "2031-03-10T07:00:00.000Z",
      updatedAt: "2031-03-10T07:00:00.000Z",
    },
  ];

  const calls = [];
  let active = 0;
  let maxActive = 0;
  const wait = () => new Promise((resolve) => setTimeout(resolve, 20));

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
      track("listEntries", [localDate], () => entries.filter((e) => e.localDate === localDate && !e.deletedAt)),
    currentTarget: () => track("currentTarget", [], () => goal),
    resolveStoredTarget: (localDate) =>
      track("resolveStoredTarget", [localDate], () => snapshots.find((s) => s.date === localDate) ?? { date: localDate, ...goal }),
    getSettings: () => track("getSettings", [], () => settings),
    listSnapshots: () => track("listSnapshots", [], () => snapshots),
    listAllEntries: () => track("listAllEntries", [], () => entries.filter((e) => !e.deletedAt)),
    listEntriesInRange: (start, end) =>
      track("listEntriesInRange", [start, end], () =>
        entries
          .filter((e) => !e.deletedAt && e.localDate >= start && e.localDate <= end)
          .sort((a, b) => a.localDate.localeCompare(b.localDate) || a.createdAt.localeCompare(b.createdAt)),
      ),
    listSnapshotsInRange: (start, end) =>
      track("listSnapshotsInRange", [start, end], () =>
        snapshots.filter((s) => s.date >= start && s.date <= end).sort((a, b) => a.date.localeCompare(b.date)),
      ),
    listDailyLogTotals: () =>
      track("listDailyLogTotals", [], () => {
        const totals = new Map();
        for (const entry of entries) {
          if (entry.deletedAt) continue;
          totals.set(entry.localDate, (totals.get(entry.localDate) ?? 0) + entry.kcal);
        }
        return [...totals.entries()]
          .sort((a, b) => a[0].localeCompare(b[0]))
          .map(([localDate, kcal]) => ({ localDate, kcal }));
      }),
    listRecentEntries: (limit = 100) =>
      track("listRecentEntries", [limit], () =>
        entries
          .filter((e) => !e.deletedAt)
          .sort((a, b) => b.localDate.localeCompare(a.localDate) || b.createdAt.localeCompare(a.createdAt))
          .slice(0, Math.min(limit, 100)),
      ),
    listWeightCheckIns: () => track("listWeightCheckIns", [], () => weightCheckIns),
  };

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

test("P7-AC-2/P7-T2: loadDashboardData reads settings, targets, entries, snapshots, gamification and trends inputs once per request, concurrently, and reuses them", async () => {
  const dataLayer = await loadModule("../src/lib/dashboard-data.ts", ["loadDashboardData"]);
  const counted = createCountedBackend();

  const result = await dataLayer.loadDashboardData({
    localDate: counted.today,
    deviceToday: counted.today,
    backend: counted.backend,
    env: {},
  });

  // Response shape: combined day view + trends view.
  assert.equal(result?.day?.date, counted.today, "loadDashboardData must return the day snapshot for localDate (P7-AC-2)");
  assert.deepEqual(
    result.day.entries.map((e) => e.id),
    ["entry-today"],
    "day.entries must contain the viewed date's entries (P7-AC-2)",
  );
  assert.equal(result.day.target.kcal, 2200, "day.target must come from the resolved snapshot (P7-AC-2)");
  assert.equal(result.day.settings.theme, "dark", "day.settings must include the public settings (P7-AC-2)");
  assert.ok(
    !Object.prototype.hasOwnProperty.call(result.day.settings, "passcodeHash"),
    "day.settings must never expose passcodeHash (P7-AC-2)",
  );
  assert.equal(result.day.aiConfigSummary?.primary?.provider, "openrouter", "aiConfigSummary must be computed once for the day");
  assert.equal(result.day.gamification?.currentStreak, 2, "gamification must be computed from all entries/snapshots/current goal");
  assert.equal(result.day.gamification?.weeklyDots?.length, 7, "gamification weekly dots must be present");
  assert.equal(result.trends?.series7?.points?.length, 7, "trends.series7 must be present");
  assert.equal(result.trends?.series30?.points?.length, 30, "trends.series30 must be present");
  assert.equal(result.trends?.weightCheckIns?.length, 1, "trends.weightCheckIns must be present");
  assert.ok(result.trends?.weightTrend?.points?.length >= 1, "trends.weightTrend must be present");
  assert.equal(result.trends?.autoRecalcTdee, true, "trends.autoRecalcTdee must reuse the single settings read");

  // Counted operations: each source operation at most once per request.
  const counts = new Map();
  for (const call of counted.calls) counts.set(call.name, (counts.get(call.name) ?? 0) + 1);
  const repeated = [...counts.entries()].filter(([, count]) => count > 1);
  assert.deepEqual(
    repeated,
    [],
    `each backend read must happen at most once per dashboard request (P7-AC-2); calls=${JSON.stringify(counted.calls.map((c) => c.name))}`,
  );
  assert.equal(counts.get("getSettings") ?? 0, 1, "settings must be read exactly once and reused across day/ai/trends/gamification (P7-AC-2)");
  assert.equal(counts.get("listEntries") ?? 0, 1, "viewed-date entries must be read exactly once (P7-AC-2)");
  assert.equal(counts.get("listWeightCheckIns") ?? 0, 1, "weight check-ins must be read exactly once for trends (P7-AC-2)");
  assert.ok(
    (counts.get("resolveStoredTarget") ?? 0) + (counts.get("currentTarget") ?? 0) >= 1,
    "the target snapshot/current goal must be resolved once (P7-AC-2)",
  );
  assert.ok(
    (counts.get("listAllEntries") ?? 0) <= 1 && (counts.get("listSnapshots") ?? 0) <= 1,
    "gamification/trends inputs must be shared rather than re-read (P7-AC-2)",
  );
  assert.ok(
    counted.calls.length <= 8,
    `dashboard load must use a bounded set of shared reads (<=8), got ${counted.calls.length} (P7-AC-2)`,
  );

  // Independent reads run concurrently (overlap while the fake backend delays).
  assert.ok(
    counted.maxActive >= 2,
    `independent reads must run in parallel (Promise.all), max concurrent backend ops observed was ${counted.maxActive} (P7-AC-2)`,
  );

  // Dedupe is per-request only: a second request re-reads fresh data.
  counted.reset();
  await dataLayer.loadDashboardData({
    localDate: counted.today,
    deviceToday: counted.today,
    backend: counted.backend,
    env: {},
  });
  const secondCounts = new Map();
  for (const call of counted.calls) secondCounts.set(call.name, (secondCounts.get(call.name) ?? 0) + 1);
  assert.equal(
    secondCounts.get("getSettings") ?? 0,
    1,
    "each request must perform its own once-per-request settings read (no stale cross-request memo) (P7-AC-2)",
  );
});

test("P7-AC-3/P7-T2: shared data layer exports DashboardSnapshot/DashboardMutationResult and every dashboard mutation returns Promise<DashboardMutationResult>", async () => {
  const actionsSrc = readRel("src/app/actions.ts");
  const returnTypes = exportedFunctionReturnTypes(actionsSrc, "actions.ts");
  const violations = [];
  for (const name of MUTATION_ACTIONS) {
    const ret = returnTypes.get(name);
    if (!ret) {
      violations.push(`${name}: missing exported mutation action`);
      continue;
    }
    if (!/^Promise<\s*DashboardMutationResult\b/.test(ret.replace(/\s+/g, " ").trim())) {
      violations.push(`${name}: returns ${ret}, expected Promise<DashboardMutationResult<...>>`);
    }
  }
  assert.deepEqual(
    violations,
    [],
    `every dashboard mutation action must return the updated day+trends snapshot in the same response via Promise<DashboardMutationResult> (P7-AC-3):\n${violations.join("\n")}`,
  );

  await loadModule("../src/lib/dashboard-data.ts", ["loadDashboardData"]);
  const dataSrc = readRel("src/lib/dashboard-data.ts");
  const snapshotType = findExportedTypeText(dataSrc, "dashboard-data.ts", "DashboardSnapshot");
  assert.ok(snapshotType, "src/lib/dashboard-data.ts must export DashboardSnapshot (P7-AC-3)");
  assert.match(snapshotType, /\bday\b/, "DashboardSnapshot must contain the day view (P7-AC-3)");
  assert.match(snapshotType, /\btrends\b/, "DashboardSnapshot must contain the trends view (P7-AC-3)");
  const mutationType = findExportedTypeText(dataSrc, "dashboard-data.ts", "DashboardMutationResult");
  assert.ok(mutationType, "src/lib/dashboard-data.ts must export DashboardMutationResult (P7-AC-3)");
  assert.ok(
    /\bDashboardSnapshot\b/.test(mutationType) || (/\bday\b/.test(mutationType) && /\btrends\b/.test(mutationType)),
    "DashboardMutationResult must include the DashboardSnapshot (day + trends) payload (P7-AC-3)",
  );
});

// Minimal in-memory PostgREST simulator (same wire semantics as the Phase 5
// harness) with call capture and optional failure injection.
function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

function makeFakePostgrest({ failOn = null } = {}) {
  const tables = new Map();
  tables.set("settings", [
    {
      id: true,
      food_defaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
      ai_settings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
      theme: "system",
      goal_kcal: null,
      goal_protein_g: null,
      goal_carbs_g: null,
      goal_fat_g: null,
      goal_kind: null,
      manual_goal: null,
      passcode_hash: null,
      tdee_profile: null,
      tdee_goal_selection: null,
      auto_recalc_tdee: false,
    },
  ]);
  const calls = [];
  const tableRows = (table) => {
    if (!tables.has(table)) tables.set(table, []);
    return tables.get(table);
  };
  const parseFilters = (searchParams) => {
    const filters = [];
    for (const [key, value] of searchParams.entries()) {
      if (["select", "order", "limit", "offset", "on_conflict", "columns"].includes(key)) continue;
      filters.push([key, value]);
    }
    return filters;
  };
  const compareValues = (a, b) => {
    if (typeof a === "number") return a - Number(b);
    return String(a).localeCompare(String(b));
  };
  const matches = (row, [col, expr]) => {
    const value = row[col];
    if (expr === "is.null") return value === null || value === undefined;
    if (expr === "not.is.null") return value !== null && value !== undefined;
    if (expr.startsWith("eq.")) {
      const needle = expr.slice(3);
      if (needle === "null") return value === null || value === undefined;
      return value !== null && value !== undefined && String(value) === needle;
    }
    if (expr.startsWith("gte.")) return compareValues(value, expr.slice(5)) >= 0;
    if (expr.startsWith("lte.")) return compareValues(value, expr.slice(5)) <= 0;
    return true;
  };

  const fetchImpl = async (url, init = {}) => {
    const method = (init.method || "GET").toUpperCase();
    const headers = {};
    if (init.headers) {
      if (typeof init.headers.forEach === "function") {
        init.headers.forEach((value, key) => {
          headers[key.toLowerCase()] = value;
        });
      } else {
        for (const [key, value] of Object.entries(init.headers)) {
          headers[key.toLowerCase()] = String(value);
        }
      }
    }
    const body = typeof init.body === "string" && init.body ? JSON.parse(init.body) : null;
    const parsed = new URL(String(url));
    const prefix = "/rest/v1/";
    assert.ok(
      parsed.pathname.startsWith(prefix),
      `PostgREST calls must target ${prefix}<table>, got ${url}`,
    );
    const table = parsed.pathname.slice(prefix.length);
    const call = {
      url: String(url),
      method,
      headers,
      body,
      table,
      params: Object.fromEntries(parsed.searchParams.entries()),
    };
    calls.push(call);
    if (failOn) {
      const override = await failOn(call, calls);
      if (override) return override;
    }

    const rows = tableRows(table);
    const filters = parseFilters(parsed.searchParams);

    if (method === "GET") {
      let matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      const limit = parsed.searchParams.get("limit");
      if (limit) matched = matched.slice(0, Number(limit));
      return jsonResponse(matched, 200);
    }
    if (method === "POST") {
      const incoming = Array.isArray(body) ? body : [body];
      const inserted = incoming.map((row) => ({ ...row }));
      rows.push(...inserted);
      return headers["prefer"]?.includes("return=representation")
        ? jsonResponse(inserted, 201)
        : new Response(null, { status: 201 });
    }
    if (method === "PATCH") {
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      for (const row of matched) Object.assign(row, body ?? {});
      return headers["prefer"]?.includes("return=representation")
        ? jsonResponse(matched, 200)
        : new Response(null, { status: 204 });
    }
    if (method === "DELETE") {
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      tables.set(table, rows.filter((row) => !matched.includes(row)));
      return headers["prefer"]?.includes("return=representation")
        ? jsonResponse(matched, 200)
        : new Response(null, { status: 204 });
    }
    return jsonResponse({ message: "unsupported method" }, 405);
  };

  return { fetchImpl, calls, tables };
}

const SERVICE_KEY = "sbp_service_role_secret_value_phase7_0001";
const SUPABASE_URL = "https://phase7-demo.supabase.co";

function entryInputs(count, localDate) {
  return Array.from({ length: count }, (_, i) => ({
    localDate,
    name: `p7 batch item ${i + 1}`,
    kcal: 100 + i * 10,
    proteinG: 10 + i,
    carbsG: 12 + i,
    fatG: 3 + i,
    grams: 100,
    quantity: null,
    unit: null,
    groupId: null,
    assumptionNote: null,
  }));
}

const callsOf = (calls, method, table) =>
  calls.filter((call) => call.method === method && call.table === table);

test("P7-AC-5/P7-T2: PostgREST multi-item submission inserts entries in one batch POST, resolves the snapshot once per date independent of item count, and cleans up on failure", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
    "resolvePersistenceConfig",
  ]);
  const env = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

  // 4-item submission on one date.
  const fake4 = makeFakePostgrest();
  const backend4 = persistence.createPersistenceBackend({ env, fetchImpl: fake4.fetchImpl });
  const saved4 = await backend4.createEntriesSubmission(entryInputs(4, "2031-05-01"));
  assert.equal(saved4.length, 4, "all 4 entries must be saved");
  assert.ok(saved4[0].groupId, "multi-item submissions keep a shared groupId (AC-17)");
  assert.ok(saved4.every((e) => e.groupId === saved4[0].groupId), "all entries share the groupId (AC-17)");

  const entriesPosts4 = callsOf(fake4.calls, "POST", "entries");
  assert.equal(
    entriesPosts4.length,
    1,
    `multi-item submission must insert its entries in one batch POST, saw ${entriesPosts4.length} entries POSTs (P7-AC-5)`,
  );
  assert.ok(
    Array.isArray(entriesPosts4[0].body) && entriesPosts4[0].body.length === 4,
    `batch entries POST body must be a JSON array of all 4 entries, got ${JSON.stringify(entriesPosts4[0].body).slice(0, 160)} (P7-AC-5)`,
  );
  assert.equal(callsOf(fake4.calls, "POST", "entry_groups").length, 1, "group row must be created once");

  const snapshotOps4 =
    callsOf(fake4.calls, "GET", "target_snapshots").length +
    callsOf(fake4.calls, "POST", "target_snapshots").length;
  assert.ok(
    snapshotOps4 <= 2,
    `target snapshot must be resolved/materialised at most once (GET+POST) per submission/date, saw ${snapshotOps4} operations (P7-AC-5)`,
  );
  assert.equal(
    (fake4.tables.get("target_snapshots") ?? []).filter((s) => s.local_date === "2031-05-01").length,
    1,
    "exactly one snapshot row exists for the day (P7-AC-5)",
  );

  // 1-item submission makes the same number of snapshot operations (item-count independent).
  const fake1 = makeFakePostgrest();
  const backend1 = persistence.createPersistenceBackend({ env, fetchImpl: fake1.fetchImpl });
  await backend1.createEntriesSubmission(entryInputs(1, "2031-05-02"));
  const snapshotOps1 =
    callsOf(fake1.calls, "GET", "target_snapshots").length +
    callsOf(fake1.calls, "POST", "target_snapshots").length;
  assert.equal(callsOf(fake1.calls, "POST", "entries").length, 1, "single item still uses one batch POST");
  assert.equal(
    snapshotOps4,
    snapshotOps1,
    `snapshot operations must be independent of item count (4 items=${snapshotOps4}, 1 item=${snapshotOps1}) (P7-AC-5)`,
  );

  // In-memory backend keeps grouped semantics and one snapshot per date.
  const memory = persistence.createPersistenceBackend({ env: {} });
  const memSaved = await memory.createEntriesSubmission(entryInputs(5, "2031-05-03"));
  assert.equal(memSaved.length, 5);
  assert.ok(memSaved.every((e) => e.groupId === memSaved[0].groupId && e.groupId));
  const memSnapshots = await memory.listSnapshots();
  assert.equal(
    memSnapshots.filter((s) => s.date === "2031-05-03").length,
    1,
    "memory backend must materialise the day's snapshot once (P7-AC-5)",
  );

  // Partial failure on the batched insert cleans up group + entries (no orphans).
  let failedOnce = false;
  const fakeFail = makeFakePostgrest({
    failOn: (call) => {
      if (!failedOnce && call.method === "POST" && call.table === "entries") {
        failedOnce = true;
        return jsonResponse({ message: "forced batch failure" }, 500);
      }
      return null;
    },
  });
  const backendFail = persistence.createPersistenceBackend({ env, fetchImpl: fakeFail.fetchImpl });
  await assert.rejects(
    () => backendFail.createEntriesSubmission(entryInputs(4, "2031-05-04")),
    /forced batch failure|PostgREST POST entries failed/,
    "batched submission failure must reject (P7-AC-5)",
  );
  const failedPosts = callsOf(fakeFail.calls, "POST", "entries");
  assert.equal(
    failedPosts.length,
    1,
    "the failing submission must attempt exactly one batched entries POST (P7-AC-5)",
  );
  assert.ok(
    Array.isArray(failedPosts[0].body) && failedPosts[0].body.length === 4,
    "the attempted batch POST must carry all 4 entries before failing (P7-AC-5)",
  );
  assert.ok(
    callsOf(fakeFail.calls, "DELETE", "entries").some((call) => (call.params.group_id ?? "").startsWith("eq.")),
    "partial-failure cleanup must delete entries by group_id (P7-AC-5)",
  );
  assert.ok(
    callsOf(fakeFail.calls, "DELETE", "entry_groups").some((call) => (call.params.id ?? "").startsWith("eq.")),
    "partial-failure cleanup must delete the empty entry group (P7-AC-5)",
  );
  assert.equal(
    (fakeFail.tables.get("entries") ?? []).length,
    0,
    "no orphan entries may remain after partial failure (P7-AC-5)",
  );
  assert.equal(
    (fakeFail.tables.get("entry_groups") ?? []).length,
    0,
    "no orphan entry group may remain after partial failure (P7-AC-5)",
  );
});
