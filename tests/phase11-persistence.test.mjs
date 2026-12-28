import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";
import { makeFakePostgrest } from "./phase8-helpers.mjs";

// Phase 11 / P11-T2 (P11-AC-2).
// Covers:
// - reversible 0005_phase11_up/down.sql schema/constraints/index and
//   drop-only-cardio_sessions rollback;
// - memory + PostgREST PersistenceBackend cardio CRUD, server-computed kcal,
//   machine-mismatch/invalid rejection, ordering, id/localDate/createdAt
//   preservation, missing-id null/false;
// - store.ts cardio wrappers/types;
// - the six prior-phase migration allowlist guards extended only for the
//   0005 pair (no runtime dependency changes).
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireText(rel, label) {
  const abs = path.join(root, rel);
  assert.ok(existsSync(abs), `${rel} must exist (${label})`);
  const text = readFileSync(abs, "utf8");
  assert.ok(text.trim().length > 0, `${rel} must not be empty (${label})`);
  return text;
}

function stripSqlComments(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/--[^\n]*/g, " ");
}

function bikeInput(overrides = {}) {
  return {
    localDate: "2035-07-10",
    machine: "bike",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    resistanceLevel: 12,
    cadenceRpm: null,
    inclineDeg: null,
    speedKmh: null,
    distanceKm: null,
    ...overrides,
  };
}

function treadmillInput(overrides = {}) {
  return {
    localDate: "2035-07-10",
    machine: "treadmill",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    resistanceLevel: null,
    cadenceRpm: null,
    inclineDeg: 5,
    speedKmh: 4.8,
    distanceKm: null,
    ...overrides,
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("P11-AC-2/P11-T2: 0005_phase11_up/down.sql create and drop only public.cardio_sessions with the exact columns, checks and local_date index", () => {
  const upRaw = requireText("supabase/migrations/0005_phase11_up.sql", "P11-T2 migration");
  const downRaw = requireText("supabase/migrations/0005_phase11_down.sql", "P11-T2 rollback migration");
  const up = stripSqlComments(upRaw);
  const down = stripSqlComments(downRaw);

  assert.match(
    up,
    /create\s+table\s+(if\s+not\s+exists\s+)?public\.cardio_sessions/i,
    "up migration must create public.cardio_sessions (P11-AC-2)",
  );

  // Column definitions, types and NOT NULL/NULL contracts.
  const columnChecks = [
    [/id\s+uuid\s+primary\s+key/i, "id uuid primary key"],
    [/local_date\s+date\s+not\s+null/i, "local_date date not null"],
    [/created_at\s+timestamptz\s+not\s+null\s+default\s+now\s*\(\s*\)/i, "created_at timestamptz not null default now()"],
    [/machine\s+text\s+not\s+null/i, "machine text not null"],
    [/duration_min\s+numeric\s+not\s+null/i, "duration_min numeric not null"],
    [/age_years\s+numeric\s+not\s+null/i, "age_years numeric not null"],
    [/weight_kg\s+numeric\s+not\s+null/i, "weight_kg numeric not null"],
    [/kcal\s+numeric\s+not\s+null/i, "kcal numeric not null"],
    [/resistance_level\s+numeric/i, "resistance_level numeric"],
    [/cadence_rpm\s+numeric/i, "cadence_rpm numeric"],
    [/incline_deg\s+numeric/i, "incline_deg numeric"],
    [/speed_kmh\s+numeric/i, "speed_kmh numeric"],
    [/distance_km\s+numeric/i, "distance_km numeric"],
  ];
  for (const [re, label] of columnChecks) {
    assert.match(up, re, `cardio_sessions migration must define ${label} (P11-AC-2)`);
  }

  // CHECK constraints (allow inline or table-level constraint syntax).
  assert.match(
    up,
    /machine\s+in\s*\(\s*'bike'\s*,\s*'treadmill'\s*\)/i,
    "cardio_sessions.machine must restrict values to 'bike' and 'treadmill' (P11-AC-2)",
  );
  assert.match(up, /check\s*\(\s*duration_min\s*>\s*0\s*\)/i, "duration_min must check > 0 (P11-AC-2)");
  assert.match(up, /check\s*\(\s*age_years\s*>\s*0\s*\)/i, "age_years must check > 0 (P11-AC-2)");
  assert.match(up, /check\s*\(\s*weight_kg\s*>\s*0\s*\)/i, "weight_kg must check > 0 (P11-AC-2)");
  assert.match(up, /check\s*\(\s*kcal\s*>=\s*0\s*\)/i, "kcal must check >= 0 (P11-AC-2)");
  assert.ok(
    /check\s*\(\s*resistance_level\s+between\s+1\s+and\s+25\s*\)/i.test(up) ||
      /check\s*\(\s*resistance_level\s*>=\s*1\s+and\s+resistance_level\s*<=\s*25\s*\)/i.test(up),
    "resistance_level must check between 1 and 25 (P11-AC-2)",
  );
  assert.match(up, /check\s*\(\s*cadence_rpm\s*>\s*0\s*\)/i, "cadence_rpm must check > 0 (P11-AC-2)");
  assert.ok(
    /check\s*\(\s*incline_deg\s*>=\s*0\s+and\s+incline_deg\s*<=\s*15\s*\)/i.test(up) ||
      /check\s*\(\s*incline_deg\s+between\s+0\s+and\s+15\s*\)/i.test(up),
    "incline_deg must check 0..15 inclusive (P11-AC-2)",
  );
  assert.match(up, /check\s*\(\s*speed_kmh\s*>\s*0\s*\)/i, "speed_kmh must check > 0 (P11-AC-2)");
  assert.match(up, /check\s*\(\s*distance_km\s*>\s*0\s*\)/i, "distance_km must check > 0 (P11-AC-2)");

  assert.match(
    up,
    /create\s+(unique\s+)?index[\s\S]*?\bon\s+public\.cardio_sessions\s*\(\s*local_date\s*\)/i,
    "up migration must create an index on public.cardio_sessions(local_date) (P11-AC-2)",
  );

  // Only public.cardio_sessions is created/dropped by this migration pair.
  assert.match(
    down,
    /drop\s+table\s+(if\s+exists\s+)?public\.cardio_sessions/i,
    "down migration must drop public.cardio_sessions (P11-AC-2)",
  );
  const otherTables = [
    "entries",
    "entry_groups",
    "target_snapshots",
    "sessions",
    "settings",
    "pantry_items",
    "favorite_meals",
    "weight_checkins",
  ];
  for (const table of otherTables) {
    assert.ok(
      !new RegExp(`\\b${table}\\b`, "i").test(up),
      `0005_phase11_up.sql must touch only public.cardio_sessions (found ${table}) (P11-AC-2)`,
    );
    assert.ok(
      !new RegExp(`\\b${table}\\b`, "i").test(down),
      `0005_phase11_down.sql must drop only public.cardio_sessions (found ${table}) (P11-AC-2)`,
    );
  }
  assert.ok(
    !/alter\s+table/i.test(up) && !/alter\s+table/i.test(down),
    "0005_phase11 migrations must not alter any other table (P11-AC-2)",
  );
  assert.equal(
    (down.match(/drop\s+table/gi) ?? []).length,
    1,
    "0005_phase11_down.sql must contain exactly one drop table statement (cardio_sessions) (P11-AC-2)",
  );
});

test("P11-AC-2/P11-T2: six prior-phase migration allowlist guards are extended for the 0005 pair only and keep their existing guards", () => {
  const guardFiles = [
    "tests/phase5-store-postgrest.test.mjs",
    "tests/phase6-controls.test.mjs",
    "tests/phase7-server-render.test.mjs",
    "tests/phase8-scaling.test.mjs",
    "tests/phase9-layout-controls.test.mjs",
    "tests/phase10-evidence.test.mjs",
  ];
  const priorMigrations = [
    "0001_phase1_down.sql",
    "0001_phase1_up.sql",
    "0002_phase2_down.sql",
    "0002_phase2_up.sql",
    "0003_phase3_down.sql",
    "0003_phase3_up.sql",
    "0004_phase4_down.sql",
    "0004_phase4_up.sql",
  ];
  for (const rel of guardFiles) {
    const src = requireText(rel, "prior-phase migration allowlist guard");
    for (const name of priorMigrations) {
      assert.ok(src.includes(name), `${rel} must keep prior migration ${name} in its allowlist (P11-AC-2)`);
    }
    assert.ok(
      src.includes("0005_phase11_up.sql"),
      `${rel} must extend its migration allowlist with 0005_phase11_up.sql (P11-AC-2)`,
    );
    assert.ok(
      src.includes("0005_phase11_down.sql"),
      `${rel} must extend its migration allowlist with 0005_phase11_down.sql (P11-AC-2)`,
    );
    assert.match(
      src,
      /readdirSync\s*\(/,
      `${rel} must keep reading the migrations directory for the allowlist check (P11-AC-2)`,
    );
    assert.match(
      src,
      /barcode-detector/,
      `${rel} must keep its runtime dependency guard unchanged (P11-AC-2)`,
    );
  }
  const phase5 = readFileSync(path.join(root, "tests/phase5-store-postgrest.test.mjs"), "utf8");
  assert.match(
    phase5,
    /@supabase\/supabase-js/,
    "phase5 guard must keep the zero-dependency @supabase/supabase-js assertion (P11-AC-2)",
  );
  const phase9 = readFileSync(path.join(root, "tests/phase9-layout-controls.test.mjs"), "utf8");
  assert.match(
    phase9,
    /Phase 9 acceptance contract/,
    "phase9 guard must keep its Phase 9 acceptance-contract assertion (P11-AC-2)",
  );
  const pkg = JSON.parse(requireText("package.json", "runtime dependency guard"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "runtime dependencies must remain exactly barcode-detector, next, react, react-dom (P11-AC-2)",
  );
});

test("P11-AC-2/P11-T2: memory backend implements cardio CRUD with server-computed kcal, ordering, update preservation, missing-id null/false and validation rejection", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", ["createPersistenceBackend"]);
  const backend = persistence.createPersistenceBackend({ env: {} });

  for (const method of [
    "listCardioSessions",
    "listAllCardioSessions",
    "createCardioSession",
    "updateCardioSession",
    "deleteCardioSession",
  ]) {
    assert.equal(
      typeof backend[method],
      "function",
      `memory PersistenceBackend must expose ${method} (P11-AC-2)`,
    );
  }

  const dateA = "2035-07-10";
  const dateB = "2035-07-11";
  const createdIds = [];
  try {
    // Caller-supplied kcal is ignored; server computes 318 for level 12 / 30 min / 85 kg.
    const savedBike = await backend.createCardioSession({
      ...bikeInput({ localDate: dateA }),
      kcal: 9999,
    });
    createdIds.push(savedBike.id);
    assert.equal(typeof savedBike.id, "string", "created cardio session must have a string id (P11-AC-2)");
    assert.ok(savedBike.id.length > 0, "created cardio session id must be non-empty (P11-AC-2)");
    assert.equal(typeof savedBike.createdAt, "string", "created cardio session must have createdAt (P11-AC-2)");
    assert.ok(
      !Number.isNaN(Date.parse(savedBike.createdAt)),
      `created cardio session createdAt must be an ISO timestamp, got ${savedBike.createdAt} (P11-AC-2)`,
    );
    assert.equal(savedBike.localDate, dateA, "created session must keep its localDate (P11-AC-2)");
    assert.equal(savedBike.machine, "bike", "created session must keep its machine (P11-AC-2)");
    assert.equal(savedBike.durationMin, 30);
    assert.equal(savedBike.ageYears, 22);
    assert.equal(savedBike.weightKg, 85);
    assert.equal(savedBike.kcal, 318, "memory backend must compute bike kcal server-side (318) and ignore caller kcal (P11-AC-2)");
    assert.equal(savedBike.resistanceLevel, 12);
    assert.equal(savedBike.cadenceRpm, null);
    assert.equal(savedBike.inclineDeg, null, "bike sessions must store null treadmill fields (P11-AC-2)");
    assert.equal(savedBike.speedKmh, null, "bike sessions must store null treadmill fields (P11-AC-2)");
    assert.equal(savedBike.distanceKm, null, "bike sessions must store null treadmill fields (P11-AC-2)");

    await sleep(5);
    const savedBike2 = await backend.createCardioSession(
      bikeInput({ localDate: dateA, cadenceRpm: 80 }),
    );
    createdIds.push(savedBike2.id);
    assert.equal(savedBike2.kcal, 363, "memory backend must compute cadence-adjusted bike kcal (363) (P11-AC-2)");

    await sleep(5);
    const savedTreadmill = await backend.createCardioSession(
      treadmillInput({ localDate: dateB }),
    );
    createdIds.push(savedTreadmill.id);
    assert.equal(savedTreadmill.kcal, 307, "memory backend must compute treadmill kcal (307) (P11-AC-2)");
    assert.equal(savedTreadmill.resistanceLevel, null, "treadmill sessions must store null bike fields (P11-AC-2)");
    assert.equal(savedTreadmill.cadenceRpm, null, "treadmill sessions must store null bike fields (P11-AC-2)");

    // listCardioSessions is date-scoped and ordered by createdAt then id.
    const dayA = await backend.listCardioSessions(dateA);
    assert.equal(dayA.length, 2, "listCardioSessions must return only the viewed date's sessions (P11-AC-2)");
    assert.ok(dayA.every((s) => s.localDate === dateA));
    assert.deepEqual(
      dayA.map((s) => s.id),
      [...dayA]
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
        .map((s) => s.id),
      "listCardioSessions must order by createdAt then id (P11-AC-2)",
    );
    assert.deepEqual(
      dayA.map((s) => s.id),
      [savedBike.id, savedBike2.id],
      "listCardioSessions must preserve chronological creation order for the day (P11-AC-2)",
    );

    const all = (await backend.listAllCardioSessions()).filter(
      (s) => s.localDate === dateA || s.localDate === dateB,
    );
    assert.deepEqual(
      all.map((s) => s.id),
      [savedBike.id, savedBike2.id, savedTreadmill.id],
      "listAllCardioSessions must return sessions in chronological localDate/createdAt order (P11-AC-2)",
    );

    // updateCardioSession recomputes kcal and preserves id, localDate, createdAt.
    const updated = await backend.updateCardioSession(savedBike.id, {
      ...bikeInput({ localDate: dateA, durationMin: 45, cadenceRpm: 80 }),
      kcal: 1,
    });
    assert.ok(updated, "updateCardioSession must return the updated session for an existing id (P11-AC-2)");
    assert.equal(updated.id, savedBike.id, "updateCardioSession must preserve id (P11-AC-2)");
    assert.equal(updated.localDate, dateA, "updateCardioSession must preserve localDate (P11-AC-2)");
    assert.equal(updated.createdAt, savedBike.createdAt, "updateCardioSession must preserve createdAt (P11-AC-2)");
    assert.equal(updated.durationMin, 45);
    assert.equal(updated.cadenceRpm, 80);
    assert.equal(updated.kcal, 545, "updateCardioSession must recompute kcal server-side (545) and ignore caller kcal (P11-AC-2)");
    assert.equal(updated.inclineDeg, null);
    assert.equal(updated.speedKmh, null);
    assert.equal(updated.distanceKm, null);

    const afterUpdate = await backend.listCardioSessions(dateA);
    assert.equal(
      afterUpdate.find((s) => s.id === savedBike.id)?.kcal,
      545,
      "updated session kcal must persist in the memory store (P11-AC-2)",
    );

    // updateCardioSession rejects invalid/machine-mismatched input without mutating.
    await assert.rejects(
      () =>
        backend.updateCardioSession(savedBike.id, {
          ...bikeInput({ localDate: dateA, durationMin: 60 }),
          inclineDeg: 5,
        }),
      Error,
      "updateCardioSession must reject machine-mismatched bike input (P11-AC-2)",
    );
    await assert.rejects(
      () =>
        backend.updateCardioSession(savedBike.id, bikeInput({ localDate: dateA, resistanceLevel: 26 })),
      Error,
      "updateCardioSession must reject out-of-range resistance level (P11-AC-2)",
    );
    const unchanged = (await backend.listCardioSessions(dateA)).find((s) => s.id === savedBike.id);
    assert.equal(unchanged?.durationMin, 45, "rejected update must not mutate the stored session (P11-AC-2)");
    assert.equal(unchanged?.kcal, 545, "rejected update must not mutate stored kcal (P11-AC-2)");

    // Missing id -> null / false.
    assert.equal(
      await backend.updateCardioSession("00000000-0000-4000-8000-000000000000", bikeInput({ localDate: dateA })),
      null,
      "updateCardioSession must return null for a missing id (P11-AC-2)",
    );

    assert.equal(
      await backend.deleteCardioSession(savedBike2.id),
      true,
      "deleteCardioSession must return true for an existing id (P11-AC-2)",
    );
    assert.equal(
      (await backend.listCardioSessions(dateA)).some((s) => s.id === savedBike2.id),
      false,
      "deleted session must be removed from listCardioSessions (P11-AC-2)",
    );
    assert.equal(
      await backend.deleteCardioSession(savedBike2.id),
      false,
      "deleteCardioSession must return false for a missing id (P11-AC-2)",
    );

    // Invalid and machine-mismatched inputs reject without saving.
    const dateC = "2035-07-12";
    const invalidInputs = [
      ["unknown machine", { ...bikeInput({ localDate: dateC }), machine: "rower" }],
      ["missing machine", { ...bikeInput({ localDate: dateC }), machine: undefined }],
      ["invalid localDate", bikeInput({ localDate: "2026-02-30" })],
      ["blank localDate", bikeInput({ localDate: "" })],
      ["missing localDate", { ...bikeInput(), localDate: undefined }],
      ["bike missing resistanceLevel", bikeInput({ localDate: dateC, resistanceLevel: null })],
      ["bike level 0", bikeInput({ localDate: dateC, resistanceLevel: 0 })],
      ["bike level 26", bikeInput({ localDate: dateC, resistanceLevel: 26 })],
      ["bike fractional level", bikeInput({ localDate: dateC, resistanceLevel: 12.5 })],
      ["bike negative cadence", bikeInput({ localDate: dateC, cadenceRpm: -1 })],
      ["bike zero cadence", bikeInput({ localDate: dateC, cadenceRpm: 0 })],
      ["bike with treadmill incline", bikeInput({ localDate: dateC, inclineDeg: 5 })],
      ["bike with treadmill speed", bikeInput({ localDate: dateC, speedKmh: 4.8 })],
      ["bike with treadmill distance", bikeInput({ localDate: dateC, distanceKm: 2.2 })],
      ["treadmill missing incline", treadmillInput({ localDate: dateC, inclineDeg: null })],
      ["treadmill missing speed", treadmillInput({ localDate: dateC, speedKmh: null })],
      ["treadmill incline -1", treadmillInput({ localDate: dateC, inclineDeg: -1 })],
      ["treadmill incline 16", treadmillInput({ localDate: dateC, inclineDeg: 16 })],
      ["treadmill speed 0", treadmillInput({ localDate: dateC, speedKmh: 0 })],
      ["treadmill distance 0", treadmillInput({ localDate: dateC, distanceKm: 0 })],
      ["treadmill with bike level", treadmillInput({ localDate: dateC, resistanceLevel: 12 })],
      ["treadmill with bike cadence", treadmillInput({ localDate: dateC, cadenceRpm: 80 })],
      ["zero duration", bikeInput({ localDate: dateC, durationMin: 0 })],
      ["negative duration", bikeInput({ localDate: dateC, durationMin: -5 })],
      ["zero age", bikeInput({ localDate: dateC, ageYears: 0 })],
      ["zero weight", bikeInput({ localDate: dateC, weightKg: 0 })],
      ["NaN weight", bikeInput({ localDate: dateC, weightKg: NaN })],
      ["Infinity duration", bikeInput({ localDate: dateC, durationMin: Infinity })],
    ];
    for (const [label, input] of invalidInputs) {
      await assert.rejects(
        () => backend.createCardioSession(input),
        Error,
        `memory createCardioSession must reject ${label} (P11-AC-2)`,
      );
    }
    assert.deepEqual(
      await backend.listCardioSessions(dateC),
      [],
      "rejected invalid inputs must not save any session (P11-AC-2)",
    );
  } finally {
    for (const id of createdIds) {
      try {
        await backend.deleteCardioSession?.(id);
      } catch {
        // ignore cleanup failures during red phase
      }
    }
  }
});

test("P11-AC-2/P11-T2: PostgREST adapter maps cardio_sessions snake_case/camelCase, sends computed kcal, validates before network and handles missing ids", async () => {
  const persistence = await loadModule("../src/lib/persistence.ts", ["createPersistenceBackend"]);
  const SERVICE_KEY = "sbp_service_role_secret_value_phase11_0001";
  const SUPABASE_URL = "https://phase11-demo.supabase.co";
  const env = { SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY };

  const rowBike = {
    id: "pg-bike-1",
    local_date: "2036-01-02",
    created_at: "2036-01-02T08:00:00.000Z",
    machine: "bike",
    duration_min: 30,
    age_years: 22,
    weight_kg: 85,
    kcal: 318,
    resistance_level: 12,
    cadence_rpm: null,
    incline_deg: null,
    speed_kmh: null,
    distance_km: null,
  };
  const rowTreadmill = {
    id: "pg-tread-1",
    local_date: "2036-01-02",
    created_at: "2036-01-02T09:00:00.000Z",
    machine: "treadmill",
    duration_min: 30,
    age_years: 22,
    weight_kg: 85,
    kcal: 307,
    resistance_level: null,
    cadence_rpm: null,
    incline_deg: 5,
    speed_kmh: 4.8,
    distance_km: null,
  };
  const rowOtherDay = {
    ...rowBike,
    id: "pg-bike-0",
    local_date: "2036-01-01",
    created_at: "2036-01-01T08:00:00.000Z",
  };
  const fake = makeFakePostgrest({
    tables: { cardio_sessions: [rowTreadmill, rowOtherDay, rowBike] },
  });
  const backend = persistence.createPersistenceBackend({ env, fetchImpl: fake.fetchImpl });

  for (const method of [
    "listCardioSessions",
    "listAllCardioSessions",
    "createCardioSession",
    "updateCardioSession",
    "deleteCardioSession",
  ]) {
    assert.equal(
      typeof backend[method],
      "function",
      `PostgREST PersistenceBackend must expose ${method} (P11-AC-2)`,
    );
  }

  // listCardioSessions: date-filtered GET + snake_case -> camelCase mapping.
  const daySessions = await backend.listCardioSessions("2036-01-02");
  assert.equal(daySessions.length, 2, "PostgREST listCardioSessions must filter by local_date (P11-AC-2)");
  assert.deepEqual(
    daySessions.map((s) => s.id),
    ["pg-bike-1", "pg-tread-1"],
    "PostgREST listCardioSessions must return createdAt-ordered sessions for the date (P11-AC-2)",
  );
  assert.deepEqual(
    daySessions[0],
    {
      id: "pg-bike-1",
      localDate: "2036-01-02",
      createdAt: "2036-01-02T08:00:00.000Z",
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
    },
    "PostgREST must map cardio_sessions snake_case columns to camelCase CardioSession fields (P11-AC-2)",
  );
  assert.deepEqual(
    daySessions[1],
    {
      id: "pg-tread-1",
      localDate: "2036-01-02",
      createdAt: "2036-01-02T09:00:00.000Z",
      machine: "treadmill",
      durationMin: 30,
      ageYears: 22,
      weightKg: 85,
      kcal: 307,
      resistanceLevel: null,
      cadenceRpm: null,
      inclineDeg: 5,
      speedKmh: 4.8,
      distanceKm: null,
    },
    "PostgREST must map treadmill cardio_sessions rows with null bike fields to camelCase (P11-AC-2)",
  );
  const listCalls = fake.getCalls("cardio_sessions");
  assert.equal(listCalls.length, 1, "listCardioSessions must issue one GET to cardio_sessions (P11-AC-2)");
  assert.equal(
    listCalls[0].params.local_date,
    "eq.2036-01-02",
    "PostgREST listCardioSessions must filter local_date=eq.<date> (P11-AC-2)",
  );

  // listAllCardioSessions: chronological across dates.
  const all = await backend.listAllCardioSessions();
  assert.deepEqual(
    all.map((s) => s.id),
    ["pg-bike-0", "pg-bike-1", "pg-tread-1"],
    "PostgREST listAllCardioSessions must return sessions in chronological order (P11-AC-2)",
  );
  assert.equal(
    fake.getCalls("cardio_sessions").length,
    2,
    "listAllCardioSessions must issue one GET to cardio_sessions (P11-AC-2)",
  );

  // createCardioSession: POST snake_case row with server-computed kcal.
  fake.resetCalls();
  const createdBike = await backend.createCardioSession({
    ...bikeInput({ localDate: "2036-01-03" }),
    kcal: 9999,
  });
  const postCalls = fake.calls.filter((c) => c.method === "POST" && c.table === "cardio_sessions");
  assert.equal(postCalls.length, 1, "createCardioSession must issue one POST to cardio_sessions (P11-AC-2)");
  const bikeBody = postCalls[0].body;
  assert.equal(typeof bikeBody.id, "string", "POST body must include generated id (P11-AC-2)");
  assert.ok(bikeBody.id.length > 0);
  assert.equal(typeof bikeBody.created_at, "string", "POST body must include created_at (P11-AC-2)");
  assert.equal(bikeBody.local_date, "2036-01-03", "POST body must use local_date snake_case (P11-AC-2)");
  assert.equal(bikeBody.machine, "bike");
  assert.equal(bikeBody.duration_min, 30, "POST body must use duration_min snake_case (P11-AC-2)");
  assert.equal(bikeBody.age_years, 22, "POST body must use age_years snake_case (P11-AC-2)");
  assert.equal(bikeBody.weight_kg, 85, "POST body must use weight_kg snake_case (P11-AC-2)");
  assert.equal(bikeBody.kcal, 318, "PostgREST create must compute kcal server-side and ignore caller kcal (P11-AC-2)");
  assert.equal(bikeBody.resistance_level, 12, "POST body must use resistance_level snake_case (P11-AC-2)");
  assert.equal(bikeBody.cadence_rpm, null);
  assert.equal(bikeBody.incline_deg, null);
  assert.equal(bikeBody.speed_kmh, null);
  assert.equal(bikeBody.distance_km, null);
  assert.equal(createdBike.id, bikeBody.id);
  assert.equal(createdBike.kcal, 318, "created PostgREST session must return computed kcal (P11-AC-2)");
  assert.equal(createdBike.localDate, "2036-01-03");
  assert.equal(createdBike.createdAt, bikeBody.created_at);

  const createdTread = await backend.createCardioSession({
    ...treadmillInput({ localDate: "2036-01-03", distanceKm: 2.2 }),
    kcal: 12345,
  });
  const treadPost = fake.calls.filter((c) => c.method === "POST" && c.table === "cardio_sessions")[1];
  assert.equal(treadPost.body.incline_deg, 5, "treadmill POST body must use incline_deg snake_case (P11-AC-2)");
  assert.equal(treadPost.body.speed_kmh, 4.8, "treadmill POST body must use speed_kmh snake_case (P11-AC-2)");
  assert.equal(treadPost.body.distance_km, 2.2, "treadmill POST body must use distance_km snake_case (P11-AC-2)");
  assert.equal(treadPost.body.resistance_level, null);
  assert.equal(treadPost.body.cadence_rpm, null);
  assert.equal(treadPost.body.kcal, 285, "PostgREST treadmill create must compute 285 kcal with distance override (P11-AC-2)");
  assert.equal(createdTread.kcal, 285);

  // updateCardioSession: PATCH id filter, recomputed kcal, preserve id/localDate/createdAt; missing -> null.
  fake.resetCalls();
  const updated = await backend.updateCardioSession(bikeBody.id, {
    ...bikeInput({ localDate: "2036-01-03", durationMin: 45, cadenceRpm: 80 }),
    kcal: 1,
  });
  const patchCalls = fake.calls.filter((c) => c.method === "PATCH" && c.table === "cardio_sessions");
  assert.equal(patchCalls.length, 1, "updateCardioSession must issue one PATCH to cardio_sessions (P11-AC-2)");
  assert.equal(
    patchCalls[0].params.id,
    `eq.${bikeBody.id}`,
    "updateCardioSession PATCH must target id=eq.<id> (P11-AC-2)",
  );
  const patchBody = patchCalls[0].body;
  assert.equal(patchBody.kcal, 545, "updateCardioSession must recompute kcal server-side (P11-AC-2)");
  assert.equal(patchBody.duration_min, 45, "updateCardioSession PATCH body must map duration_min (P11-AC-2)");
  assert.equal(patchBody.cadence_rpm, 80, "updateCardioSession PATCH body must map cadence_rpm (P11-AC-2)");
  assert.equal(patchBody.age_years, 22);
  assert.equal(patchBody.weight_kg, 85);
  assert.equal(patchBody.resistance_level, 12);
  assert.ok(
    patchBody.local_date === undefined || patchBody.local_date === "2036-01-03",
    "updateCardioSession must not change localDate (P11-AC-2)",
  );
  assert.ok(
    patchBody.created_at === undefined || patchBody.created_at === bikeBody.created_at,
    "updateCardioSession must not change createdAt (P11-AC-2)",
  );
  assert.ok(updated, "updateCardioSession must return the updated PostgREST session (P11-AC-2)");
  assert.equal(updated.id, bikeBody.id, "PostgREST update must preserve id (P11-AC-2)");
  assert.equal(updated.localDate, "2036-01-03", "PostgREST update must preserve localDate (P11-AC-2)");
  assert.equal(updated.createdAt, bikeBody.created_at, "PostgREST update must preserve createdAt (P11-AC-2)");
  assert.equal(updated.durationMin, 45);
  assert.equal(updated.kcal, 545);

  assert.equal(
    await backend.updateCardioSession("00000000-0000-4000-8000-000000000000", bikeInput({ localDate: "2036-01-03" })),
    null,
    "PostgREST updateCardioSession must return null when no row matched the id (P11-AC-2)",
  );

  // deleteCardioSession: DELETE id filter, true/false semantics.
  assert.equal(
    await backend.deleteCardioSession(createdTread.id),
    true,
    "PostgREST deleteCardioSession must return true when a row was deleted (P11-AC-2)",
  );
  assert.equal(
    await backend.deleteCardioSession(createdTread.id),
    false,
    "PostgREST deleteCardioSession must return false when no row matched (P11-AC-2)",
  );

  // Invalid/machine-mismatched input rejects before any network write.
  const fakeReject = makeFakePostgrest();
  const rejectBackend = persistence.createPersistenceBackend({
    env,
    fetchImpl: fakeReject.fetchImpl,
  });
  await assert.rejects(
    () =>
      rejectBackend.createCardioSession(
        bikeInput({ localDate: "2036-01-04", inclineDeg: 5 }),
      ),
    Error,
    "PostgREST createCardioSession must reject machine-mismatched bike input (P11-AC-2)",
  );
  await assert.rejects(
    () =>
      rejectBackend.createCardioSession(
        treadmillInput({ localDate: "2036-01-04", resistanceLevel: 12 }),
      ),
    Error,
    "PostgREST createCardioSession must reject machine-mismatched treadmill input (P11-AC-2)",
  );
  await assert.rejects(
    () => rejectBackend.createCardioSession(bikeInput({ localDate: "not-a-date" })),
    Error,
    "PostgREST createCardioSession must reject invalid localDate (P11-AC-2)",
  );
  assert.equal(
    fakeReject.calls.filter((c) => c.method === "POST" && c.table === "cardio_sessions").length,
    0,
    "invalid cardio inputs must reject before issuing a PostgREST POST (P11-AC-2)",
  );
});

test("P11-AC-2/P11-T2: store.ts exports the cardio wrappers and types and delegates CRUD to the backend", async () => {
  const storeSrc = requireText("src/lib/store.ts", "store wrappers");
  assert.match(storeSrc, /\bCardioSession\b/, "src/lib/store.ts must export/reference CardioSession type (P11-AC-2)");
  assert.match(
    storeSrc,
    /\bCardioSessionInput\b/,
    "src/lib/store.ts must export/reference CardioSessionInput type (P11-AC-2)",
  );
  const persistenceSrc = requireText("src/lib/persistence.ts", "cardio types");
  assert.match(
    persistenceSrc,
    /\bCardioSession\b/,
    "src/lib/persistence.ts must define/export the CardioSession shape (P11-AC-2)",
  );

  const store = await loadModule("../src/lib/store.ts", [
    "listCardioSessions",
    "listAllCardioSessions",
    "createCardioSession",
    "updateCardioSession",
    "deleteCardioSession",
  ]);

  const date = "2037-04-04";
  const created = await store.createCardioSession(bikeInput({ localDate: date }));
  try {
    assert.equal(created.kcal, 318, "store.createCardioSession must persist with computed kcal (P11-AC-2)");
    const listed = await store.listCardioSessions(date);
    assert.ok(
      listed.some((s) => s.id === created.id),
      "store.listCardioSessions must return the persisted session (P11-AC-2)",
    );
    const all = await store.listAllCardioSessions();
    assert.ok(
      all.some((s) => s.id === created.id),
      "store.listAllCardioSessions must include persisted sessions (P11-AC-2)",
    );
    const updated = await store.updateCardioSession(created.id, {
      ...bikeInput({ localDate: date, durationMin: 45 }),
    });
    assert.equal(updated?.id, created.id, "store.updateCardioSession must preserve id (P11-AC-2)");
    assert.equal(updated?.durationMin, 45);
    assert.equal(await store.deleteCardioSession(created.id), true, "store.deleteCardioSession must delete (P11-AC-2)");
    assert.equal(
      (await store.listCardioSessions(date)).some((s) => s.id === created.id),
      false,
      "deleted session must disappear from store.listCardioSessions (P11-AC-2)",
    );
  } finally {
    try {
      await store.deleteCardioSession?.(created.id);
    } catch {
      // ignore cleanup failures during red phase
    }
  }
});
