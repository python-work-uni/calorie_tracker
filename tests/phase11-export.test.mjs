import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 11 / P11-T5 (P11-AC-6).
// Covers:
// - buildJsonExport optional cardioSessions (default [], chronological,
//   schemaVersion 1, existing fields/units/secret exclusions preserved);
// - buildCsvExport(entries, cardioSessions = []) exact 12-column output when
//   no cardio exists and appended cardio columns/rows when cardio exists
//   (chronological combined order, RFC-4180, record_type/name/kcal mapping);
// - /api/export route loads all cardio sessions for both formats with
//   unchanged auth/attachment/no-store behavior;
// - README Phase 11 docs and RELEASE_CHECKLIST Phase 11 evidence references.
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function requireText(rel, label) {
  const abs = path.join(root, rel);
  assert.ok(existsSync(abs), `${rel} must exist (${label})`);
  const text = readFileSync(abs, "utf8");
  assert.ok(text.trim().length > 0, `${rel} must not be empty (${label})`);
  return text;
}

function extractSection(markdown, headingRe) {
  const match = headingRe.exec(markdown);
  if (!match) return null;
  const rest = markdown.slice(match.index + match[0].length);
  const next = /\n## [^\n]+\n/.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = "";
  let inQuotes = false;
  const src = text.endsWith("\n") ? text.slice(0, -1) : text;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') inQuotes = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch !== "\r") {
      field += ch;
    }
  }
  row.push(field);
  rows.push(row);
  return rows;
}

function food(overrides = {}) {
  return {
    id: "food-1",
    groupId: null,
    localDate: "2026-12-17",
    createdAt: "2026-12-17T07:00:00.000Z",
    name: "Oats",
    kcal: 300,
    proteinG: 12,
    carbsG: 50,
    fatG: 6,
    grams: 80,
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
    localDate: "2026-12-17",
    createdAt: "2026-12-17T08:00:00.000Z",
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

function baseJsonInput(extra = {}) {
  return {
    entries: [
      food({
        id: "e-later",
        localDate: "2026-12-18",
        createdAt: "2026-12-18T10:00:00.000Z",
        name: "Later meal",
        kcal: 500,
      }),
      food({
        id: "e-earlier",
        localDate: "2026-12-17",
        createdAt: "2026-12-17T07:00:00.000Z",
        name: "Earlier meal",
        kcal: 300,
      }),
    ],
    snapshots: [
      { date: "2026-12-17", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
    ],
    pantryItems: [],
    favoriteMeals: [],
    weightCheckIns: [],
    settings: {
      foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
      aiSettings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
      theme: "dark",
      goal: { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
      manualGoal: null,
      tdeeProfile: { gender: "male", ageYears: 33, weightKg: 80, heightCm: 180, activityMultiplier: 1.55 },
      tdeeGoalSelection: { tab: "maintenance", split: "moderateCarb" },
      autoRecalcTdee: false,
      passcodeHash: "scrypt$super-secret-salt$super-secret-hash",
    },
    exportedAt: "2026-12-18T12:00:00.000Z",
    ...extra,
  };
}

test("P11-AC-6/P11-T5: buildJsonExport includes cardioSessions (default []) chronologically while preserving schemaVersion 1, existing fields, units and secret exclusions", async () => {
  const exp = await loadModule("../src/lib/export.ts", ["buildJsonExport", "buildCsvExport"]);

  const withoutCardio = exp.buildJsonExport(baseJsonInput());
  assert.equal(
    Object.prototype.hasOwnProperty.call(withoutCardio, "cardioSessions"),
    true,
    "buildJsonExport must include a cardioSessions field defaulting to [] when omitted (P11-AC-6)",
  );
  assert.deepEqual(
    withoutCardio.cardioSessions,
    [],
    "buildJsonExport cardioSessions must default to an empty array (P11-AC-6)",
  );
  assert.equal(withoutCardio.schemaVersion, 1, "JSON export schemaVersion must remain 1 (P11-AC-6)");
  assert.deepEqual(withoutCardio.units, {
    energy: "kcal",
    macros: "g",
    bodyWeight: "kg",
    height: "cm",
  });
  assert.deepEqual(withoutCardio.entries.map((e) => e.id), ["e-earlier", "e-later"]);
  assert.equal(withoutCardio.targetSnapshots.length, 1);
  assert.equal(withoutCardio.pantryItems.length, 0);
  assert.equal(withoutCardio.favoriteMeals.length, 0);
  assert.equal(withoutCardio.weightCheckIns.length, 0);
  assert.equal(withoutCardio.settings.tdeeProfile?.ageYears, 33);
  assert.equal(withoutCardio.exportedAt, "2026-12-18T12:00:00.000Z");

  const sessions = [
    cardio({
      id: "c-late",
      localDate: "2026-12-18",
      createdAt: "2026-12-18T11:00:00.000Z",
      machine: "treadmill",
      kcal: 307,
      resistanceLevel: null,
      inclineDeg: 5,
      speedKmh: 4.8,
    }),
    cardio({
      id: "c-early",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T08:00:00.000Z",
      machine: "bike",
      kcal: 318,
    }),
    cardio({
      id: "c-mid",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T09:30:00.000Z",
      machine: "bike",
      durationMin: 45,
      kcal: 545,
      cadenceRpm: 80,
    }),
  ];
  const withCardio = exp.buildJsonExport(baseJsonInput({ cardioSessions: sessions }));
  assert.equal(withCardio.schemaVersion, 1, "JSON export schemaVersion must stay 1 with cardio sessions (P11-AC-6)");
  assert.deepEqual(
    withCardio.cardioSessions.map((s) => s.id),
    ["c-early", "c-mid", "c-late"],
    "JSON export cardioSessions must be ordered chronologically by localDate then createdAt (P11-AC-6)",
  );
  assert.deepEqual(
    withCardio.cardioSessions[0],
    cardio({
      id: "c-early",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T08:00:00.000Z",
      machine: "bike",
      kcal: 318,
    }),
    "JSON export must include the stored cardio session fields unchanged (P11-AC-6)",
  );
  assert.deepEqual(withoutCardio.units, withCardio.units, "unit metadata must be unchanged (P11-AC-6)");
  assert.deepEqual(withoutCardio.entries, withCardio.entries, "existing JSON entry fields must be unchanged (P11-AC-6)");
  assert.equal(withCardio.settings.autoRecalcTdee, false);
  const serialized = JSON.stringify(withCardio);
  assert.ok(!serialized.includes("passcodeHash"), "JSON export must not include passcodeHash (P11-AC-6)");
  assert.ok(!serialized.includes("super-secret-hash"), "JSON export must not leak passcode hash values (P11-AC-6)");
  assert.ok(!serialized.includes("tokenHash"), "JSON export must not include token hashes (P11-AC-6)");
});

test("P11-AC-6/P11-T5: buildCsvExport(entries) without cardio stays byte-identical to the existing 12-column format", async () => {
  const exp = await loadModule("../src/lib/export.ts", ["buildCsvExport"]);
  const entries = [
    food({
      id: "c2",
      groupId: "grp-abc",
      localDate: "2026-12-18",
      createdAt: "2026-12-18T12:30:00.000Z",
      name: 'Chicken, "grilled"\nsalad',
      kcal: 420,
      proteinG: 45,
      carbsG: 12,
      fatG: 18,
      grams: 250,
      assumptionNote: 'weighed raw, "skinless"',
    }),
    food({ id: "c1", localDate: "2026-12-17", createdAt: "2026-12-17T07:00:00.000Z", name: "Flat white", kcal: 120 }),
  ];
  const implicit = exp.buildCsvExport(entries);
  const explicitEmpty = exp.buildCsvExport(entries, []);
  assert.equal(
    explicitEmpty,
    implicit,
    "buildCsvExport(entries, []) must be identical to the legacy 12-column output (P11-AC-6)",
  );
  const header = implicit.slice(0, implicit.indexOf("\n"));
  assert.equal(
    header,
    "local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note",
    "CSV header must remain the exact 12-column contract when no cardio sessions exist (P11-AC-6)",
  );
  assert.ok(!implicit.includes("record_type"), "CSV without cardio must not add cardio columns (P11-AC-6)");
  assert.ok(
    implicit.includes("2026-12-17,2026-12-17T07:00:00.000Z,,Flat white,120,"),
    "existing CSV row encoding must be unchanged (P11-AC-6)",
  );
  assert.ok(
    implicit.includes('"Chicken, ""grilled""\nsalad"'),
    "RFC-4180 escaping for entry names must remain unchanged (P11-AC-6)",
  );
});

test("P11-AC-6/P11-T5: buildCsvExport appends the exact cardio columns, food/cardio row encoding and chronological combined order when cardio exists", async () => {
  const exp = await loadModule("../src/lib/export.ts", ["buildCsvExport"]);
  const entries = [
    food({
      id: "e-later",
      groupId: "grp-abc",
      localDate: "2026-12-18",
      createdAt: "2026-12-18T12:30:00.000Z",
      name: 'Chicken, "grilled"\nsalad',
      kcal: 420,
      proteinG: 45,
      carbsG: 12,
      fatG: 18,
      grams: 250,
      assumptionNote: 'weighed raw, "skinless"',
    }),
    food({
      id: "e-earlier",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T07:00:00.000Z",
      name: "Flat white",
      kcal: 120,
      proteinG: 7,
      carbsG: 10,
      fatG: 5,
      grams: null,
      quantity: 1,
      unit: "cup",
      assumptionNote: null,
    }),
  ];
  const sessions = [
    cardio({
      id: "c-late",
      localDate: "2026-12-18",
      createdAt: "2026-12-18T10:00:00.000Z",
      machine: "bike",
      durationMin: 45,
      kcal: 545,
      cadenceRpm: 80,
    }),
    cardio({
      id: "c-tread",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T09:00:00.000Z",
      machine: "treadmill",
      kcal: 307,
      resistanceLevel: null,
      inclineDeg: 5,
      speedKmh: 4.8,
    }),
    cardio({
      id: "c-bike",
      localDate: "2026-12-17",
      createdAt: "2026-12-17T08:00:00.000Z",
      machine: "bike",
      kcal: 318,
    }),
  ];
  const csv = exp.buildCsvExport(entries, sessions);
  const rows = parseCsv(csv);
  assert.equal(
    rows[0].join(","),
    "local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note,record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km",
    "CSV with cardio must append exactly record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km to the existing 12 columns (P11-AC-6)",
  );
  assert.equal(rows.length, 6, "CSV must contain one header + 2 food rows + 3 cardio rows (P11-AC-6)");
  for (const row of rows) {
    assert.equal(row.length, 22, "every CSV row must have 22 columns when cardio columns are appended (P11-AC-6)");
  }

  // Combined chronological order: local_date then created_at.
  assert.deepEqual(
    rows.slice(1).map((r) => [r[0], r[1], r[12], r[3]]),
    [
      ["2026-12-17", "2026-12-17T07:00:00.000Z", "food", "Flat white"],
      ["2026-12-17", "2026-12-17T08:00:00.000Z", "cardio", "Cardio: Technogym bike"],
      ["2026-12-17", "2026-12-17T09:00:00.000Z", "cardio", "Cardio: treadmill"],
      ["2026-12-18", "2026-12-18T10:00:00.000Z", "cardio", "Cardio: Technogym bike"],
      ["2026-12-18", "2026-12-18T12:30:00.000Z", "food", 'Chicken, "grilled"\nsalad'],
    ],
    "CSV rows must be ordered chronologically by local_date then created_at across food and cardio rows (P11-AC-6)",
  );

  // Food rows: original 12 fields unchanged, then record_type=food + empty cardio cells.
  const flatWhite = rows[1];
  assert.deepEqual(
    flatWhite.slice(0, 12),
    [
      "2026-12-17",
      "2026-12-17T07:00:00.000Z",
      "",
      "Flat white",
      "120",
      "7",
      "10",
      "5",
      "",
      "1",
      "cup",
      "",
    ],
    "food row original 12 columns must be unchanged when cardio columns are appended (P11-AC-6)",
  );
  assert.deepEqual(
    flatWhite.slice(12),
    ["food", "", "", "", "", "", "", "", "", ""],
    "food rows must append record_type=food and empty cardio cells (P11-AC-6)",
  );
  assert.deepEqual(
    rows[5].slice(0, 12),
    [
      "2026-12-18",
      "2026-12-18T12:30:00.000Z",
      "grp-abc",
      'Chicken, "grilled"\nsalad',
      "420",
      "45",
      "12",
      "18",
      "250",
      "",
      "",
      'weighed raw, "skinless"',
    ],
    "RFC-4180 escaping must apply to food cells with cardio columns present (P11-AC-6)",
  );
  assert.ok(
    csv.includes('"Chicken, ""grilled""\nsalad"'),
    "CSV with cardio must still RFC-4180 escape entry names (P11-AC-6)",
  );

  // Cardio row encoding.
  assert.deepEqual(
    rows[2],
    [
      "2026-12-17",
      "2026-12-17T08:00:00.000Z",
      "",
      "Cardio: Technogym bike",
      "318",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "cardio",
      "bike",
      "30",
      "22",
      "85",
      "12",
      "",
      "",
      "",
      "",
    ],
    "bike cardio row must map local_date/created_at/name/kcal, blank food-only fields, and cardio columns (P11-AC-6)",
  );
  assert.deepEqual(
    rows[3],
    [
      "2026-12-17",
      "2026-12-17T09:00:00.000Z",
      "",
      "Cardio: treadmill",
      "307",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "cardio",
      "treadmill",
      "30",
      "22",
      "85",
      "",
      "",
      "5",
      "4.8",
      "",
    ],
    "treadmill cardio row must use Cardio: treadmill name and incline/speed columns with null bike fields empty (P11-AC-6)",
  );
  assert.deepEqual(
    rows[4],
    [
      "2026-12-18",
      "2026-12-18T10:00:00.000Z",
      "",
      "Cardio: Technogym bike",
      "545",
      "",
      "",
      "",
      "",
      "",
      "",
      "",
      "cardio",
      "bike",
      "45",
      "22",
      "85",
      "12",
      "80",
      "",
      "",
      "",
    ],
    "bike cardio row with cadence must include duration/resistance/cadence values (P11-AC-6)",
  );
});

test("P11-AC-6/P11-T5: /api/export route loads all cardio sessions for JSON and CSV while keeping auth, attachment and no-store headers", () => {
  const route = requireText("src/app/api/export/route.ts", "export API route");
  assert.match(route, /\bvalidateSession\b/, "export route must keep session validation (P11-AC-6)");
  assert.match(
    route,
    /listAllCardioSessions\s*\(/,
    "export route must load all cardio sessions via listAllCardioSessions() for export/backdating (P11-AC-6)",
  );
  assert.ok(
    !/\blistCardioSessions\s*\(/.test(route),
    "export route must not restrict cardio to a single date via listCardioSessions (P11-AC-6)",
  );
  assert.match(
    route,
    /buildJsonExport\s*\([\s\S]{0,500}\bcardioSessions\b/,
    "export route must pass cardioSessions into buildJsonExport (P11-AC-6)",
  );
  assert.match(
    route,
    /buildCsvExport\s*\([\s\S]{0,300}\bcardio/i,
    "export route must pass the cardio sessions array as the second argument to buildCsvExport (P11-AC-6)",
  );
  assert.match(route, /Content-Disposition/i, "export route must keep Content-Disposition attachment headers (P11-AC-6)");
  assert.match(route, /no-store/i, "export route must keep Cache-Control: no-store (P11-AC-6)");
});

test("P11-AC-6/P11-T5: README gains a Phase 11 section with formulas/presets/migration/net/export/rollback and RELEASE_CHECKLIST references Phase 11 tests and the migration manual check", () => {
  const readme = requireText("README.md", "README docs");
  const phase11 = extractSection(readme, /^## .*Phase 11\b.*$/m);
  assert.ok(
    phase11,
    "README.md must add a `## Phase 11 ...` section documenting daily gym cardio tracking (P11-AC-6)",
  );
  assert.match(phase11, /cardio/i, "README Phase 11 section must describe Gym cardio tracking (P11-AC-6)");
  assert.match(phase11, /bike|Technogym/i, "README Phase 11 section must cover the Technogym bike model (P11-AC-6)");
  assert.match(phase11, /treadmill/i, "README Phase 11 section must cover the treadmill model (P11-AC-6)");
  assert.match(
    phase11,
    /ACSM|VO2|3\.5\s*\+\s*0\.1|tan/i,
    "README Phase 11 section must document the treadmill ACSM walking formula/grade conversion (P11-AC-6)",
  );
  assert.match(
    phase11,
    /\bMET\b|levelMet|0\.375|cadence/i,
    "README Phase 11 section must document the bike MET/level/cadence model (P11-AC-6)",
  );
  assert.match(
    phase11,
    /22[\s\S]{0,40}85|85[\s\S]{0,40}22|tdeeProfile|TDEE profile/i,
    "README Phase 11 section must document 22 years / 85 kg presets from the TDEE profile (P11-AC-6)",
  );
  assert.ok(
    phase11.includes("0005_phase11_up.sql") && phase11.includes("0005_phase11_down.sql"),
    "README Phase 11 section must document migration 0005 apply and rollback scripts (P11-AC-6/P11-AC-7)",
  );
  assert.match(
    phase11,
    /apply|run[\s\S]{0,80}0005_phase11_up\.sql/i,
    "README Phase 11 section must explain applying 0005_phase11_up.sql (P11-AC-6)",
  );
  assert.match(
    phase11,
    /rollback|down\.sql|drop/i,
    "README Phase 11 section must document rollback (0005_phase11_down.sql / previous deployment) (P11-AC-6/P11-AC-7)",
  );
  assert.match(phase11, /Burned/i, "README Phase 11 section must document hero Burned display (P11-AC-6)");
  assert.match(phase11, /Net/i, "README Phase 11 section must document hero Net display (P11-AC-6)");
  assert.match(phase11, /CSV/i, "README Phase 11 section must document CSV export behavior (P11-AC-6)");
  assert.match(phase11, /JSON/i, "README Phase 11 section must document JSON export behavior (P11-AC-6)");
  assert.match(
    phase11,
    /cardioSessions|record_type/i,
    "README Phase 11 section must document the JSON cardioSessions array or CSV appended cardio columns (P11-AC-6)",
  );
  assert.match(
    phase11,
    /previous deployment|promote[\s\S]{0,120}previous|revert[\s\S]{0,80}Phase 11/i,
    "README Phase 11 section must document app rollback via reverting Phase 11 commits or promoting the previous deployment (P11-AC-7)",
  );

  const checklist = requireText("RELEASE_CHECKLIST.md", "release checklist docs");
  assert.match(checklist, /Phase 11/i, "RELEASE_CHECKLIST.md must reference Phase 11 evidence (P11-AC-6/P11-AC-7)");
  for (const rel of [
    "tests/phase11-cardio.test.mjs",
    "tests/phase11-persistence.test.mjs",
    "tests/phase11-actions.test.mjs",
    "tests/phase11-ui.test.mjs",
    "tests/phase11-export.test.mjs",
    "tests/phase11-evidence.test.mjs",
    "e2e/phase11.spec.ts",
  ]) {
    assert.ok(
      checklist.includes(rel),
      `RELEASE_CHECKLIST.md must reference ${rel} in Phase 11 automated evidence (P11-AC-6/P11-AC-7)`,
    );
  }
  assert.ok(
    checklist.includes("0005_phase11_up.sql") &&
      checklist.includes("0005_phase11_down.sql") &&
      /P11-MV-1|Phase 11 manual/i.test(checklist),
    "RELEASE_CHECKLIST.md must reference the Phase 11 migration manual check (0005 up/down, P11-MV-1) (P11-AC-6/P11-AC-7)",
  );
});
