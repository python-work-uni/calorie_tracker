import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// Phase 4 / P4-T5 (AC-3, AC-23, AC-27).
// Tests versioned metric JSON export (with strict secret exclusion) and
// RFC-4180 metric CSV export.

test("AC-3/AC-23/AC-27/P4-T5: buildJsonExport returns versioned metric data excluding soft-deleted entries, passcodeHash, session tokens, and API keys", async () => {
  const exp = await loadModule("../src/lib/export.ts", ["buildJsonExport"]);

  const payload = exp.buildJsonExport({
    entries: [
      {
        id: "e2",
        groupId: null,
        localDate: "2026-12-18",
        createdAt: "2026-12-18T10:00:00.000Z",
        name: "Later meal",
        kcal: 500,
        proteinG: 40,
        carbsG: 50,
        fatG: 15,
        grams: 300,
        quantity: null,
        unit: null,
        assumptionNote: "cooked",
        deletedAt: null,
      },
      {
        id: "e1",
        groupId: null,
        localDate: "2026-12-17",
        createdAt: "2026-12-17T08:00:00.000Z",
        name: "Earlier meal",
        kcal: 300,
        proteinG: 20,
        carbsG: 30,
        fatG: 10,
        grams: 150,
        quantity: null,
        unit: null,
        assumptionNote: null,
        deletedAt: null,
      },
      {
        id: "e-del",
        groupId: null,
        localDate: "2026-12-17",
        createdAt: "2026-12-17T09:00:00.000Z",
        name: "Deleted item",
        kcal: 999,
        proteinG: 0,
        carbsG: 0,
        fatG: 0,
        grams: null,
        quantity: null,
        unit: null,
        assumptionNote: null,
        deletedAt: "2026-12-17T09:10:00.000Z",
      },
    ],
    snapshots: [{ date: "2026-12-17", kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" }],
    pantryItems: [
      {
        id: "p1",
        name: "Oats",
        brand: "Uncle Tobys",
        barcode: "9300605000001",
        kcalPer100g: 370,
        proteinPer100g: 12,
        carbsPer100g: 60,
        fatPer100g: 8,
        defaultServingGrams: 50,
        assumptionNote: "dry rolled oats",
        createdAt: "2026-12-10T00:00:00.000Z",
        updatedAt: "2026-12-10T00:00:00.000Z",
      },
    ],
    favoriteMeals: [
      {
        id: "f1",
        name: "Morning coffee",
        kind: "single",
        items: [{ name: "Flat white", kcal: 120, proteinG: 7, carbsG: 10, fatG: 5, grams: null, quantity: 1, unit: "cup", assumptionNote: null }],
        createdAt: "2026-12-11T00:00:00.000Z",
        updatedAt: "2026-12-11T00:00:00.000Z",
      },
    ],
    weightCheckIns: [
      { id: "w1", localDate: "2026-12-17", weightKg: 80.5, note: "morning", createdAt: "2026-12-17T06:00:00.000Z", updatedAt: "2026-12-17T06:00:00.000Z" },
    ],
    settings: {
      foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" },
      aiSettings: { primaryProvider: null, opencodeGoModel: "", openrouterModel: "" },
      theme: "dark",
      goal: { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" },
      manualGoal: null,
      tdeeProfile: null,
      tdeeGoalSelection: null,
      autoRecalcTdee: false,
      passcodeHash: "scrypt$super-secret-salt$super-secret-hash",
    },
    exportedAt: "2026-12-18T12:00:00.000Z",
  });

  assert.equal(payload.schemaVersion, 1);
  assert.equal(payload.exportedAt, "2026-12-18T12:00:00.000Z");
  assert.deepEqual(payload.units, { energy: "kcal", macros: "g", bodyWeight: "kg", height: "cm" });
  assert.deepEqual(
    payload.entries.map((e) => e.id),
    ["e1", "e2"],
    "JSON export must include active entries chronologically and omit soft-deleted entries",
  );
  assert.equal(payload.targetSnapshots.length, 1);
  assert.equal(payload.pantryItems.length, 1);
  assert.equal(payload.favoriteMeals.length, 1);
  assert.equal(payload.weightCheckIns.length, 1);

  const serialized = JSON.stringify(payload);
  assert.ok(!serialized.includes("passcodeHash"), "JSON export must never include passcodeHash field (AC-2/AC-3)");
  assert.ok(!serialized.includes("super-secret-hash"), "JSON export must never leak passcode hash values");
  assert.ok(!serialized.includes("tokenHash"), "JSON export must never include session token hashes");
});

test("AC-23/AC-27/P4-T5: buildCsvExport emits exact metric columns chronologically with RFC-4180 escaping and excludes soft-deleted entries", async () => {
  const exp = await loadModule("../src/lib/export.ts", ["buildCsvExport"]);

  const csv = exp.buildCsvExport([
    {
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
      quantity: null,
      unit: null,
      assumptionNote: 'weighed raw, "skinless"',
      deletedAt: null,
    },
    {
      id: "c1",
      groupId: null,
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
      deletedAt: null,
    },
    {
      id: "c-del",
      groupId: null,
      localDate: "2026-12-17",
      createdAt: "2026-12-17T08:00:00.000Z",
      name: "Deleted biscuit",
      kcal: 200,
      proteinG: 2,
      carbsG: 30,
      fatG: 8,
      grams: 40,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: "2026-12-17T08:05:00.000Z",
    },
  ]);

  const firstNewline = csv.indexOf("\n");
  const header = csv.slice(0, firstNewline).replace(/\r$/, "");
  assert.equal(
    header,
    "local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note",
    "CSV header must match the exact metric column contract (P4-T5/AC-23/AC-27)",
  );

  // Soft-deleted row excluded.
  assert.ok(!csv.includes("Deleted biscuit"), "soft-deleted entries must not appear in CSV export");

  // Chronological order: 2026-12-17 row precedes 2026-12-18 row.
  assert.ok(csv.indexOf("2026-12-17") < csv.indexOf("2026-12-18"), "CSV rows must be ordered chronologically");

  // Flat white row with null group_id, grams, assumption_note serialized as empty fields.
  assert.ok(
    csv.includes("2026-12-17,2026-12-17T07:00:00.000Z,,Flat white,120,7,10,5,,1,cup,"),
    "null CSV fields must serialize as empty strings",
  );

  // RFC-4180 quoting for comma, doubled quotes, and embedded newline.
  assert.ok(
    csv.includes('"Chicken, ""grilled""\nsalad"'),
    "CSV must RFC-4180 escape commas, quotes, and newlines",
  );
  assert.ok(
    csv.includes('"weighed raw, ""skinless"""'),
    "CSV must RFC-4180 escape commas and quotes in assumption_note",
  );
});
