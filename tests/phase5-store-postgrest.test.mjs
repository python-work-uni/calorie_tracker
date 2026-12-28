import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 5 / P5-T1 (AC-2, AC-4, AC-35; U1).
// Covers P5-AC-1 (async store API + awaited call sites, memory fallback)
// and P5-AC-2 (zero-dependency PostgREST adapter, snake_case<->camelCase
// mapping for every table, cleanup on partial createEntriesSubmission
// failure, clear key-free errors, no @supabase/supabase-js, no new SQL).
// Contracts assumed: see TASKS.md "Contracts and assumptions adopted at
// /acceptance (Phase 5)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const SERVICE_KEY = "sbp_service_role_secret_value_phase5_0001";
const SUPABASE_URL = "https://phase5-demo.supabase.co";

const STORE_ASYNC_FUNCTIONS = [
  "listEntries",
  "createEntry",
  "createEntriesSubmission",
  "currentTarget",
  "materialiseSnapshot",
  "resolveStoredTarget",
  "getEntryById",
  "updateEntry",
  "softDeleteEntry",
  "restoreEntry",
  "getSettings",
  "updateSettings",
  "setGoalForDate",
  "applyManualOverride",
  "listSnapshots",
  "savePantryItem",
  "listPantryItems",
  "findPantryItemByBarcode",
  "saveFavoriteMeal",
  "listFavoriteMeals",
  "deleteFavoriteMeal",
  "deletePantryItem",
  "saveWeightCheckIn",
  "listWeightCheckIns",
  "deleteWeightCheckIn",
  "listAllEntries",
  "saveSessionRecord",
  "getSessionRecord",
  "updateSessionRecord",
  "deleteSessionRecord",
  "deleteAllSessionRecords",
  "cleanupExpiredSessionRecords",
];

const AWAITED_OPERATIONS = [
  ...STORE_ASYNC_FUNCTIONS,
  "validateSession",
  "checkPasscode",
  "revokeSession",
  "revokeAllSessions",
];

function jsonResponse(body, status = 200, extraHeaders = {}) {
  return new Response(body === null ? null : JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...extraHeaders },
  });
}

// Minimal in-memory PostgREST simulator for the Phase 1-4 schema tables.
// Supports plain CRUD + simple PostgREST filters used by the adapter.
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
    if (expr.startsWith("neq.")) return String(value) !== expr.slice(4);
    if (expr.startsWith("lte.")) return compareValues(value, expr.slice(4)) <= 0;
    if (expr.startsWith("lt.")) return compareValues(value, expr.slice(4)) < 0;
    if (expr.startsWith("gte.")) return compareValues(value, expr.slice(4)) >= 0;
    if (expr.startsWith("gt.")) return compareValues(value, expr.slice(4)) > 0;
    return true;
  };
  const sortRows = (rows, order) => {
    if (!order) return rows;
    const [col, dir] = order.split(".");
    const sorted = [...rows].sort((a, b) => compareValues(a[col] ?? "", b[col] ?? ""));
    if (dir === "desc") sorted.reverse();
    return sorted;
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
      matched = sortRows(matched, parsed.searchParams.get("order"));
      const limit = parsed.searchParams.get("limit");
      if (limit) matched = matched.slice(0, Number(limit));
      return jsonResponse(matched, 200);
    }
    if (method === "POST") {
      const incoming = Array.isArray(body) ? body : [body];
      const onConflict = parsed.searchParams.get("on_conflict");
      const prefer = headers["prefer"] ?? "";
      if (onConflict && prefer.includes("resolution=merge-duplicates")) {
        const keys = onConflict.split(",");
        const saved = [];
        for (const row of incoming) {
          const existing = rows.find((candidate) =>
            keys.every((key) => String(candidate[key]) === String(row[key])),
          );
          if (existing) {
            Object.assign(existing, row);
            saved.push(existing);
          } else {
            const inserted = { ...row };
            rows.push(inserted);
            saved.push(inserted);
          }
        }
        return prefer.includes("return=representation")
          ? jsonResponse(saved, 201)
          : new Response(null, { status: 201 });
      }
      const inserted = incoming.map((row) => ({ ...row }));
      rows.push(...inserted);
      return prefer.includes("return=representation")
        ? jsonResponse(inserted, 201)
        : new Response(null, { status: 201 });
    }
    if (method === "PATCH") {
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      for (const row of matched) Object.assign(row, body ?? {});
      const prefer = headers["prefer"] ?? "";
      return prefer.includes("return=representation")
        ? jsonResponse(matched, 200)
        : new Response(null, { status: 204 });
    }
    if (method === "DELETE") {
      const matched = rows.filter((row) => filters.every((filter) => matches(row, filter)));
      tables.set(table, rows.filter((row) => !matched.includes(row)));
      const prefer = headers["prefer"] ?? "";
      return prefer.includes("return=representation")
        ? jsonResponse(matched, 200)
        : new Response(null, { status: 204 });
    }
    return jsonResponse({ message: "unsupported method" }, 405);
  };

  return { fetchImpl, calls, tables };
}

function stripCommentsAndImports(src) {
  let out = src.replace(/\/\*[\s\S]*?\*\//g, "");
  out = out.replace(/^\s*\/\/.*$/gm, "");
  out = out.replace(/^import[\s\S]*?from\s+["'][^"']+["'];?\s*$/gm, "");
  return out;
}

test("P5-AC-1/AC-2/AC-4/AC-35/P5-T1: store exposes async operations while the in-memory fallback preserves Phase 1-4 semantics", async () => {
  const storeSrc = readRel("src/lib/store.ts");
  for (const fn of STORE_ASYNC_FUNCTIONS) {
    assert.match(
      storeSrc,
      new RegExp(`export\\s+async\\s+function\\s+${fn}\\b`),
      `src/lib/store.ts must export async function ${fn} (P5-T1 async store API)`,
    );
  }

  const store = await loadModule("../src/lib/store.ts", STORE_ASYNC_FUNCTIONS);

  // Every representative operation must return an actual Promise.
  const settingsPromise = store.getSettings();
  assert.ok(
    settingsPromise instanceof Promise,
    "store.getSettings() must return a Promise after the P5-T1 async conversion",
  );
  const entriesPromise = store.listEntries("2030-06-01");
  assert.ok(entriesPromise instanceof Promise, "store.listEntries() must return a Promise");

  const initial = await settingsPromise;
  assert.equal(initial.autoRecalcTdee, false, "in-memory settings fallback keeps Phase 4 defaults");

  const created = await store.createEntry({
    localDate: "2030-06-01",
    name: "phase5 async memory probe",
    kcal: 210,
    proteinG: 18,
    carbsG: 20,
    fatG: 8,
    grams: 150,
  });
  assert.ok(typeof created.id === "string" && created.id.length > 0);
  assert.equal(created.name, "phase5 async memory probe");

  const listed = await store.listEntries("2030-06-01");
  assert.ok(
    listed.some((entry) => entry.id === created.id),
    "in-memory async store must still read back created entries",
  );
  assert.equal(await store.softDeleteEntry(created.id), true);
  assert.ok(!(await store.listEntries("2030-06-01")).some((entry) => entry.id === created.id));
  assert.equal(await store.restoreEntry(created.id), true);
  assert.ok((await store.listEntries("2030-06-01")).some((entry) => entry.id === created.id));
});

test("P5-AC-1/P5-T1: every server call site awaits the async store/auth operations", () => {
  const apiDir = path.join(root, "src/app/api");
  const routeFiles = readdirSync(apiDir, { recursive: true })
    .map((rel) => path.join("src/app/api", String(rel)))
    .filter((rel) => rel.endsWith("route.ts"))
    .map((rel) => rel.split(path.sep).join("/"));
  const callSiteFiles = [
    "src/app/actions.ts",
    "src/lib/auth.ts",
    "src/app/page.tsx",
    "src/app/login/page.tsx",
    ...routeFiles,
  ];
  assert.ok(routeFiles.length >= 7, "expected API route files to be present");

  const violations = [];
  for (const rel of callSiteFiles) {
    const raw = readRel(rel);
    const source = stripCommentsAndImports(raw);
    const lines = source.split(/\r?\n/);
    for (const name of AWAITED_OPERATIONS) {
      const callRe = new RegExp(`(?<![\\w.$])${name}\\s*\\(`, "g");
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        for (const match of line.matchAll(callRe)) {
          const prefix = line.slice(0, match.index);
          if (/function\s+$/.test(prefix) || /async\s+function\s+$/.test(prefix)) continue;
          if (/await\s+$/.test(prefix)) continue;
          violations.push(`${rel}:${i + 1}: ${name}() called without await -> ${line.trim()}`);
        }
      }
    }
  }
  assert.deepEqual(
    violations,
    [],
    `all store/auth calls in server call sites must be awaited (P5-T1):\n${violations.join("\n")}`,
  );
});

test("P5-AC-2/P5-T1/U1: resolvePersistenceConfig selects PostgREST only with both env vars and never exposes the key; memory fallback makes zero fetches", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "resolvePersistenceConfig",
    "createPersistenceBackend",
  ]);

  const complete = persistence.resolvePersistenceConfig({
    SUPABASE_URL,
    SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  });
  assert.equal(complete.backend, "postgrest", "both env vars non-empty must select PostgREST");
  assert.ok(
    String(complete.supabaseUrl).startsWith(SUPABASE_URL),
    "resolved config should expose the non-secret Supabase URL",
  );
  assert.ok(
    !JSON.stringify(complete).includes(SERVICE_KEY),
    "resolvePersistenceConfig must never expose SUPABASE_SERVICE_ROLE_KEY (AC-3)",
  );

  for (const env of [
    {},
    { SUPABASE_URL },
    { SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY },
    { SUPABASE_URL: "   ", SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY },
    { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: "  \t " },
  ]) {
    const resolved = persistence.resolvePersistenceConfig(env);
    assert.equal(
      resolved.backend,
      "memory",
      `missing/blank Supabase env must fall back to memory (${JSON.stringify(env)})`,
    );
    assert.ok(!JSON.stringify(resolved).includes(SERVICE_KEY));
  }

  let fetchCalls = 0;
  const memoryBackend = persistence.createPersistenceBackend({
    env: {},
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error("memory fallback must not fetch");
    },
  });
  assert.equal(typeof memoryBackend.createEntry, "function");
  const entry = await memoryBackend.createEntry({
    localDate: "2030-06-02",
    name: "memory backend probe",
    kcal: 100,
    proteinG: 10,
    carbsG: 10,
    fatG: 2,
  });
  assert.equal(entry.name, "memory backend probe");
  assert.equal(fetchCalls, 0, "memory fallback must make zero PostgREST/network calls");

  const headers = await memoryBackend.createEntriesSubmission([
    {
      localDate: "2030-06-02",
      name: "memory group one",
      kcal: 100,
      proteinG: 10,
      carbsG: 10,
      fatG: 2,
    },
    {
      localDate: "2030-06-02",
      name: "memory group two",
      kcal: 150,
      proteinG: 12,
      carbsG: 15,
      fatG: 3,
    },
  ]);
  assert.equal(headers.length, 2);
  assert.ok(headers[0].groupId && headers[0].groupId === headers[1].groupId);

  // Phase 5 adds no SQL migrations and no @supabase/supabase-js dependency.
  const migrationFiles = readdirSync(path.join(root, "supabase/migrations")).sort();
  assert.deepEqual(
    migrationFiles,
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
    "Phase 5 must add no new SQL migrations (existing Phase 1-4 schema only)",
  );
  const pkg = JSON.parse(readRel("package.json"));
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  assert.ok(
    !("@supabase/supabase-js" in deps),
    "Phase 5 persistence adapter must stay zero-dependency (no @supabase/supabase-js)",
  );
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Runtime dependencies must remain exactly barcode-detector, next, react, react-dom (Phase 11 / P11-AC-2)",
  );
});

test("P5-AC-2/P5-T1: PostgREST backend sends apikey/Bearer headers and maps every table between snake_case rows and camelCase app shapes", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
  ]);
  const env = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
  const fake = makeFakePostgrest();
  const backend = persistence.createPersistenceBackend({ env, fetchImpl: fake.fetchImpl });

  // Entries: create -> list -> update -> soft delete -> restore -> listAll.
  const entry = await backend.createEntry({
    localDate: "2030-04-01",
    name: "postgrest chicken",
    kcal: 250,
    proteinG: 46,
    carbsG: 0,
    fatG: 5,
    grams: 200,
    assumptionNote: "raw skinless",
  });
  assert.equal(entry.localDate, "2030-04-01");
  assert.equal(entry.proteinG, 46, "row protein_g must map to camelCase proteinG");
  assert.equal(entry.assumptionNote, "raw skinless", "assumption_note must map to assumptionNote");
  assert.equal(entry.groupId, null);
  assert.equal(entry.deletedAt, null);

  const entryPost = fake.calls.find((call) => call.table === "entries" && call.method === "POST");
  assert.ok(entryPost, "createEntry must POST to /rest/v1/entries");
  assert.equal(entryPost.headers["apikey"], SERVICE_KEY, "PostgREST request must send apikey header");
  assert.equal(
    entryPost.headers["authorization"],
    `Bearer ${SERVICE_KEY}`,
    "PostgREST request must send Authorization: Bearer <service role key>",
  );
  assert.ok(
    entryPost.url.startsWith(`${SUPABASE_URL}/rest/v1/entries`),
    `entry POST must target ${SUPABASE_URL}/rest/v1/entries, got ${entryPost.url}`,
  );
  assert.equal(entryPost.body.local_date, "2030-04-01", "entry body must use snake_case local_date");
  assert.equal(entryPost.body.protein_g, 46);
  assert.ok("carbs_g" in entryPost.body && "fat_g" in entryPost.body && "assumption_note" in entryPost.body);
  assert.ok(!("proteinG" in entryPost.body), "entry body must not leak camelCase keys to PostgREST");

  const listed = await backend.listEntries("2030-04-01");
  assert.ok(listed.some((row) => row.id === entry.id));
  const entryGets = fake.calls.filter((call) => call.table === "entries" && call.method === "GET");
  assert.ok(
    entryGets.some((call) => call.url.includes("local_date=eq.2030-04-01") && call.url.includes("deleted_at=is.null")),
    "listEntries must filter local_date=eq.<date> and deleted_at=is.null",
  );

  const updated = await backend.updateEntry(entry.id, { kcal: 260, proteinG: 48 });
  assert.equal(updated.kcal, 260);
  assert.equal(updated.proteinG, 48);
  const entryPatch = fake.calls.find((call) => call.table === "entries" && call.method === "PATCH");
  assert.ok(entryPatch && entryPatch.url.includes(`id=eq.${entry.id}`));
  assert.equal(entryPatch.body.kcal, 260);
  assert.equal(entryPatch.body.protein_g, 48);

  assert.equal(await backend.softDeleteEntry(entry.id), true);
  assert.ok(!(await backend.listEntries("2030-04-01")).some((row) => row.id === entry.id));
  assert.equal(await backend.getEntryById(entry.id), null);
  assert.equal(await backend.restoreEntry(entry.id), true);
  assert.ok((await backend.listAllEntries()).some((row) => row.id === entry.id));

  // Settings: default row mapping and PATCH snake_case column mapping.
  const initialSettings = await backend.getSettings();
  assert.equal(initialSettings.goal.kcal, 2000, "null goal_kcal maps to app default goal (AC-25)");
  assert.equal(initialSettings.autoRecalcTdee, false);
  assert.equal(initialSettings.aiSettings.primaryProvider, null);

  const settingsUpdated = await backend.updateSettings({
    foodDefaults: { meatVegDefault: "cooked", riceDefault: "raw", extraRules: "test rule" },
    goal: { kcal: 2500, proteinG: 180, carbsG: 250, fatG: 80, kind: "limit" },
    manualGoal: null,
    autoRecalcTdee: true,
    theme: "dark",
    tdeeProfile: { gender: "male", ageYears: 30, weightKg: 80, heightCm: 180, activityMultiplier: 1.55 },
    tdeeGoalSelection: { tab: "maintenance", split: "moderate" },
    aiSettings: { primaryProvider: "openrouter", opencodeGoModel: "m1", openrouterModel: "m2" },
    passcodeHash: "scrypt:salt:hash",
  });
  assert.equal(settingsUpdated.goal.kcal, 2500);
  assert.equal(settingsUpdated.foodDefaults.meatVegDefault, "cooked");
  assert.equal(settingsUpdated.autoRecalcTdee, true);
  assert.equal(settingsUpdated.theme, "dark");
  assert.equal(settingsUpdated.passcodeHash, "scrypt:salt:hash");

  const settingsPatch = fake.calls.find((call) => call.table === "settings" && call.method === "PATCH");
  assert.ok(settingsPatch, "updateSettings must PATCH /rest/v1/settings?id=eq.true");
  assert.ok(settingsPatch.url.includes("id=eq.true"));
  assert.equal(settingsPatch.body.goal_kcal, 2500);
  assert.equal(settingsPatch.body.goal_protein_g, 180);
  assert.equal(settingsPatch.body.goal_carbs_g, 250);
  assert.equal(settingsPatch.body.goal_fat_g, 80);
  assert.equal(settingsPatch.body.goal_kind, "limit");
  assert.equal(settingsPatch.body.food_defaults.meatVegDefault, "cooked");
  assert.equal(settingsPatch.body.auto_recalc_tdee, true);
  assert.equal(settingsPatch.body.passcode_hash, "scrypt:salt:hash");
  assert.ok("tdee_profile" in settingsPatch.body && "tdee_goal_selection" in settingsPatch.body);
  assert.ok("ai_settings" in settingsPatch.body);
  assert.ok(!("goalKcal" in settingsPatch.body), "settings body must use snake_case columns");
  assert.ok(!("passcodeHash" in settingsPatch.body), "settings body must use snake_case columns");

  // Pantry: same-barcode upsert + snake_case mapping.
  const pantry1 = await backend.savePantryItem({
    name: "Phase5 Pantry Bar",
    brand: "AU Brand",
    barcode: "9300605777777",
    kcalPer100g: 62,
    proteinPer100g: 9.4,
    carbsPer100g: 3.6,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
    assumptionNote: "label",
  });
  const pantry2 = await backend.savePantryItem({
    name: "Phase5 Pantry Bar Updated",
    brand: "AU Brand",
    barcode: "9300605777777",
    kcalPer100g: 70,
    proteinPer100g: 10,
    carbsPer100g: 4,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
  });
  assert.equal(pantry2.id, pantry1.id, "same-barcode pantry upsert must update in place");
  const pantryRows = (await backend.listPantryItems()).filter((item) => item.barcode === "9300605777777");
  assert.equal(pantryRows.length, 1);
  assert.equal(pantryRows[0].name, "Phase5 Pantry Bar Updated");
  assert.equal(pantryRows[0].kcalPer100g, 70);
  const pantryWrite = fake.calls.find(
    (call) => call.table === "pantry_items" && (call.method === "POST" || call.method === "PATCH"),
  );
  assert.ok(pantryWrite, "savePantryItem must write to pantry_items");
  assert.ok("kcal_per_100g" in pantryWrite.body, "pantry writes must use snake_case kcal_per_100g");
  assert.ok("default_serving_grams" in pantryWrite.body);
  assert.equal((await backend.findPantryItemByBarcode("9300605777777")).id, pantry1.id);
  assert.equal(await backend.deletePantryItem(pantry1.id), true);

  // Favorite meals: items jsonb array round-trip + delete.
  const fav = await backend.saveFavoriteMeal({
    name: "Phase5 Favorite",
    items: [
      {
        name: "Flat white",
        kcal: 120,
        proteinG: 7,
        carbsG: 10,
        fatG: 5,
        grams: null,
        quantity: 1,
        unit: "cup",
        assumptionNote: "full cream",
      },
    ],
  });
  assert.equal(fav.kind, "single");
  assert.equal(fav.items[0].proteinG, 7);
  assert.ok((await backend.listFavoriteMeals()).some((row) => row.id === fav.id));
  assert.equal(await backend.deleteFavoriteMeal(fav.id), true);
  const favPost = fake.calls.find((call) => call.table === "favorite_meals" && call.method === "POST");
  assert.ok(favPost && "created_at" in favPost.body && "updated_at" in favPost.body);

  // Weight check-ins: same-date upsert + snake_case.
  const weight1 = await backend.saveWeightCheckIn({ localDate: "2030-04-02", weightKg: 80.2, note: "morning" });
  const weight2 = await backend.saveWeightCheckIn({ localDate: "2030-04-02", weightKg: 79.8 });
  assert.equal(weight2.id, weight1.id, "same-date weight check-in must upsert in place");
  const weightRows = (await backend.listWeightCheckIns()).filter((row) => row.localDate === "2030-04-02");
  assert.equal(weightRows.length, 1);
  assert.equal(weightRows[0].weightKg, 79.8);
  const weightWrite = fake.calls.find(
    (call) => call.table === "weight_checkins" && (call.method === "POST" || call.method === "PATCH"),
  );
  assert.ok(weightWrite && "weight_kg" in weightWrite.body && "local_date" in weightWrite.body);
  assert.equal(await backend.deleteWeightCheckIn(weight1.id), true);

  // Sessions: ms epoch <-> ISO timestamps, token_hash key, delete all.
  const sessionRecord = {
    tokenHash: "phase5-token-hash-1",
    createdAt: 1_800_000_000_000,
    lastUsedAt: 1_800_000_000_000,
    expiresAt: 1_800_000_000_000 + 15_552_000_000,
  };
  await backend.saveSessionRecord(sessionRecord);
  const sessionPost = fake.calls.find((call) => call.table === "sessions" && call.method === "POST");
  assert.ok(sessionPost, "saveSessionRecord must POST /rest/v1/sessions");
  assert.equal(sessionPost.body.token_hash, "phase5-token-hash-1");
  assert.equal(typeof sessionPost.body.created_at, "string");
  assert.equal(new Date(sessionPost.body.created_at).getTime(), sessionRecord.createdAt);
  assert.equal(new Date(sessionPost.body.expires_at).getTime(), sessionRecord.expiresAt);
  assert.ok(!("tokenHash" in sessionPost.body), "sessions body must use snake_case token_hash");

  const loadedSession = await backend.getSessionRecord("phase5-token-hash-1");
  assert.ok(loadedSession, "getSessionRecord must read the sessions row by token_hash");
  assert.equal(loadedSession.createdAt, sessionRecord.createdAt);
  assert.equal(loadedSession.lastUsedAt, sessionRecord.lastUsedAt);
  assert.equal(loadedSession.expiresAt, sessionRecord.expiresAt);

  const renewedSession = await backend.updateSessionRecord("phase5-token-hash-1", {
    lastUsedAt: sessionRecord.lastUsedAt + 5000,
    expiresAt: sessionRecord.expiresAt + 5000,
  });
  assert.equal(renewedSession.lastUsedAt, sessionRecord.lastUsedAt + 5000);
  assert.equal(renewedSession.expiresAt, sessionRecord.expiresAt + 5000);
  const sessionPatch = fake.calls.find((call) => call.table === "sessions" && call.method === "PATCH");
  assert.ok(sessionPatch && "last_used_at" in sessionPatch.body && "expires_at" in sessionPatch.body);

  assert.equal(await backend.deleteSessionRecord("phase5-token-hash-1"), true);
  assert.equal(await backend.getSessionRecord("phase5-token-hash-1"), null);

  await backend.saveSessionRecord({ ...sessionRecord, tokenHash: "phase5-token-hash-2" });
  await backend.deleteAllSessionRecords();
  assert.equal(await backend.getSessionRecord("phase5-token-hash-2"), null);
});

test("P5-AC-2/P5-T1: PostgREST backend preserves frozen target snapshots, cleans up partial multi-item submissions, and never leaks the key on errors", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", [
    "createPersistenceBackend",
  ]);
  const env = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };
  const goalA = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
  const goalB = { kcal: 3000, proteinG: 200, carbsG: 300, fatG: 90, kind: "surplus" };

  // Frozen snapshots + backfill semantics (AC-25/AC-30).
  const fake = makeFakePostgrest();
  const backend = persistence.createPersistenceBackend({ env, fetchImpl: fake.fetchImpl });
  await backend.setGoalForDate("2030-05-01", goalA);
  await backend.createEntry({
    localDate: "2030-05-02",
    name: "snapshot probe",
    kcal: 100,
    proteinG: 10,
    carbsG: 10,
    fatG: 2,
  });
  await backend.setGoalForDate("2030-05-05", goalB);
  assert.equal((await backend.resolveStoredTarget("2030-05-02")).kcal, 2000, "past entry date keeps frozen goalA snapshot");
  assert.equal((await backend.resolveStoredTarget("2030-05-03")).kcal, 2000, "gap days backfill with goalA");
  assert.equal((await backend.resolveStoredTarget("2030-05-04")).kcal, 2000, "gap days backfill with goalA");
  assert.equal((await backend.resolveStoredTarget("2030-05-05")).kcal, 3000, "new goal applies on its date");
  assert.equal((await backend.currentTarget()).kcal, 3000, "settings goal must persist goalB");

  await backend.applyManualOverride("2030-05-02", { kcal: 999, proteinG: 99, carbsG: 99, fatG: 33 });
  assert.equal((await backend.resolveStoredTarget("2030-05-02")).kcal, 999, "manual override wins for its date (AC-30)");
  assert.equal((await backend.currentTarget()).kcal, 999, "manual override becomes current target");
  const snapshotPost = fake.calls.find((call) => call.table === "target_snapshots" && call.method === "POST");
  assert.ok(snapshotPost && "local_date" in snapshotPost.body && "protein_g" in snapshotPost.body);

  // Multi-item success: one entry_groups row + shared group_id; single item ungrouped.
  const successFake = makeFakePostgrest();
  const successBackend = persistence.createPersistenceBackend({ env, fetchImpl: successFake.fetchImpl });
  const single = await successBackend.createEntriesSubmission([
    {
      localDate: "2030-05-10",
      name: "single item",
      kcal: 50,
      proteinG: 5,
      carbsG: 5,
      fatG: 1,
    },
  ]);
  assert.equal(single.length, 1);
  assert.equal(single[0].groupId, null);
  assert.ok(
    !successFake.calls.some((call) => call.table === "entry_groups" && call.method === "POST"),
    "single-item submission must not insert an entry_groups row",
  );

  const grouped = await successBackend.createEntriesSubmission([
    {
      localDate: "2030-05-11",
      name: "group one",
      kcal: 100,
      proteinG: 10,
      carbsG: 10,
      fatG: 2,
    },
    {
      localDate: "2030-05-11",
      name: "group two",
      kcal: 200,
      proteinG: 20,
      carbsG: 20,
      fatG: 4,
    },
  ]);
  assert.equal(grouped.length, 2);
  assert.ok(grouped[0].groupId, "multi-item submission must assign a groupId");
  assert.equal(grouped[0].groupId, grouped[1].groupId);
  const groupPosts = successFake.calls.filter((call) => call.table === "entry_groups" && call.method === "POST");
  assert.equal(groupPosts.length, 1, "multi-item submission must insert exactly one entry_groups row");
  assert.equal(groupPosts[0].body.id, grouped[0].groupId);
  assert.equal(groupPosts[0].body.local_date, "2030-05-11");
  const entryPosts = successFake.calls.filter(
    (call) =>
      call.table === "entries" &&
      call.method === "POST" &&
      (Array.isArray(call.body) ? call.body : [call.body]).some((row) => row.group_id === grouped[0].groupId),
  );
  // Phase 7 (P7-AC-5) batches all entries of a multi-item submission into one POST.
  assert.equal(entryPosts.length, 1, "multi-item submission must insert entries in one batched POST (P7-AC-5)");
  assert.ok(Array.isArray(entryPosts[0].body), "batched entries POST body must be a JSON array (P7-AC-5)");
  assert.equal(entryPosts[0].body.length, 2);
  assert.ok(
    entryPosts[0].body.every((row) => row.group_id === grouped[0].groupId),
    "every batched entry row must share the submission group_id",
  );

  // Partial failure during entries insert: cleanup deletes inserted entries + group, key not leaked.
  let entryInsertAttempts = 0;
  const failFake = makeFakePostgrest({
    failOn: (call) => {
      if (call.table === "entries" && call.method === "POST") {
        entryInsertAttempts += 1;
        if (entryInsertAttempts === 1) {
          return jsonResponse({ message: "insert failed for simulated outage" }, 500);
        }
      }
      return null;
    },
  });
  const failBackend = persistence.createPersistenceBackend({ env, fetchImpl: failFake.fetchImpl });
  await assert.rejects(
    () =>
      failBackend.createEntriesSubmission([
        {
          localDate: "2030-05-12",
          name: "partial one",
          kcal: 100,
          proteinG: 10,
          carbsG: 10,
          fatG: 2,
        },
        {
          localDate: "2030-05-12",
          name: "partial two",
          kcal: 200,
          proteinG: 20,
          carbsG: 20,
          fatG: 4,
        },
      ]),
    (err) => {
      assert.ok(err instanceof Error, "partial failure must reject with an Error");
      assert.ok(
        !String(err.message).includes(SERVICE_KEY),
        "PostgREST error message must never leak SUPABASE_SERVICE_ROLE_KEY (AC-3)",
      );
      return true;
    },
  );
  const deletes = failFake.calls.filter((call) => call.method === "DELETE");
  assert.ok(
    deletes.some((call) => call.table === "entries"),
    "partial failure must delete already-inserted entries (cleanup)",
  );
  assert.ok(
    deletes.some((call) => call.table === "entry_groups"),
    "partial failure must delete the created entry_groups row (cleanup)",
  );
  assert.equal((failFake.tables.get("entries") ?? []).length, 0, "no partial entries may remain after cleanup");
  assert.equal(
    (failFake.tables.get("entry_groups") ?? []).length,
    0,
    "no orphan group may remain after cleanup",
  );

  // Non-2xx and network failures surface clearly without the key.
  const downFake = makeFakePostgrest({
    failOn: (call) =>
      call.table === "entries" && call.method === "GET"
        ? jsonResponse({ message: "database unavailable" }, 503)
        : null,
  });
  const downBackend = persistence.createPersistenceBackend({ env, fetchImpl: downFake.fetchImpl });
  await assert.rejects(
    () => downBackend.listEntries("2030-05-13"),
    (err) => {
      assert.ok(err instanceof Error);
      assert.ok(!String(err.message).includes(SERVICE_KEY), "non-2xx error must not leak the service key");
      return true;
    },
  );

  const networkBackend = persistence.createPersistenceBackend({
    env,
    fetchImpl: async () => {
      throw new TypeError("socket hang up");
    },
  });
  await assert.rejects(
    () => networkBackend.getSettings(),
    (err) => {
      assert.ok(err instanceof Error);
      assert.ok(!String(err.message).includes(SERVICE_KEY), "network error must not leak the service key");
      return true;
    },
  );

  // Sanity: no stray migration files were added during Phase 5.
  assert.equal(
    existsSync(path.join(root, "supabase/migrations/0005_phase5_up.sql")),
    false,
    "Phase 5 must not add 0005_phase5_up.sql (no schema migrations)",
  );
});
