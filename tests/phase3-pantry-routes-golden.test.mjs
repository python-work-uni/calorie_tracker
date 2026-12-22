import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 3 / P3-T2, P3-T3, P3-T4, P3-T5, P3-T9 (AC-2, AC-3, AC-11, AC-12, AC-13,
// AC-14, AC-22, AC-23, AC-34; U3, U5).
// Covers Pantry migrations & store/action, Phase 3 route handler static contracts,
// and Phase 3 golden-set manifest + opt-in evaluator wiring.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

test("AC-22/AC-23/P3-T3: Phase 3 migrations create and drop public.pantry_items with approved columns, checks, and barcode index", () => {
  const upPath = path.join(root, "supabase/migrations/0003_phase3_up.sql");
  const downPath = path.join(root, "supabase/migrations/0003_phase3_down.sql");
  assert.ok(existsSync(upPath), "supabase/migrations/0003_phase3_up.sql must exist (P3-T3)");
  assert.ok(existsSync(downPath), "supabase/migrations/0003_phase3_down.sql must exist (P3-T3)");

  const up = readFileSync(upPath, "utf8");
  assert.match(up, /create\s+table\s+(if\s+not\s+exists\s+)?public\.pantry_items/i, "up migration must create public.pantry_items");
  for (const col of [
    "id",
    "name",
    "brand",
    "barcode",
    "kcal_per_100g",
    "protein_per_100g",
    "carbs_per_100g",
    "fat_per_100g",
    "default_serving_grams",
    "assumption_note",
    "created_at",
    "updated_at",
  ]) {
    assert.match(up, new RegExp(`\\b${col}\\b`, "i"), `pantry_items migration must include column ${col}`);
  }
  assert.match(up, /check\s*\([^)]*kcal_per_100g\s*>=\s*0/i, "up migration must enforce non-negative kcal_per_100g");
  assert.match(up, /check\s*\([^)]*default_serving_grams\s*>\s*0/i, "up migration must enforce positive default_serving_grams");
  assert.match(up, /create\s+(unique\s+)?index[\s\S]*pantry_items[\s\S]*barcode/i, "up migration must index barcode");

  const down = readFileSync(downPath, "utf8");
  assert.match(down, /drop\s+table\s+(if\s+exists\s+)?public\.pantry_items/i, "down migration must drop public.pantry_items");
});

test("AC-11/AC-12/AC-22/AC-23/P3-T3: store exports savePantryItem, listPantryItems, findPantryItemByBarcode with validation and barcode upsert", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "savePantryItem",
    "listPantryItems",
    "findPantryItemByBarcode",
  ]);

  const saved = await store.savePantryItem({
    name: "YoPRO Yoghurt",
    brand: "Danone",
    barcode: "9300605123456",
    kcalPer100g: 62,
    proteinPer100g: 9.4,
    carbsPer100g: 3.6,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
    assumptionNote: "Australian nutrition label per 100g",
  });
  assert.ok(typeof saved.id === "string" && saved.id.length > 0);
  assert.equal(saved.barcode, "9300605123456");
  assert.equal(saved.defaultServingGrams, 160);

  const found = await store.findPantryItemByBarcode("9300605123456");
  assert.ok(found, "saved pantry item must be retrievable by barcode");
  assert.equal(found.name, "YoPRO Yoghurt");

  // Upserting the same barcode updates in place instead of duplicating.
  const updated = await store.savePantryItem({
    name: "YoPRO Vanilla Yoghurt",
    brand: "Danone",
    barcode: "9300605123456",
    kcalPer100g: 65,
    proteinPer100g: 9.5,
    carbsPer100g: 4.0,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
    assumptionNote: "updated label",
  });
  const matching = (await store.listPantryItems()).filter((p) => p.barcode === "9300605123456");
  assert.equal(matching.length, 1, "re-saving the same barcode must upsert without creating duplicate rows");
  assert.equal(matching[0].name, "YoPRO Vanilla Yoghurt");
  assert.equal(updated.id, saved.id);

  await assert.rejects(
    () =>
      store.savePantryItem({
        name: "Bad item",
        kcalPer100g: -10,
        proteinPer100g: 5,
        carbsPer100g: 5,
        fatPer100g: 1,
        defaultServingGrams: 100,
      }),
    undefined,
    "negative kcalPer100g must reject",
  );
  await assert.rejects(
    () =>
      store.savePantryItem({
        name: "Zero serving",
        kcalPer100g: 100,
        proteinPer100g: 5,
        carbsPer100g: 5,
        fatPer100g: 1,
        defaultServingGrams: 0,
      }),
    undefined,
    "non-positive defaultServingGrams must reject",
  );
});

test("AC-2/AC-22/P3-T3: actions.ts exports session-guarded savePantryItemAction", () => {
  const actions = readRel("src/app/actions.ts");
  assert.match(
    actions,
    /export\s+async\s+function\s+savePantryItemAction\b/,
    "src/app/actions.ts must export savePantryItemAction (P3-T3)",
  );
  const fnSlice = actions.slice(actions.indexOf("savePantryItemAction"));
  assert.match(fnSlice.slice(0, 400), /await\s+requireSession\(\)/, "savePantryItemAction must guard with requireSession() (AC-2)");
});

test("AC-2/AC-14/U5/P3-T2/P3-T4/P3-T5: Phase 3 API routes export POST + maxDuration = 60, validate session first, and never persist entries", () => {
  const routes = [
    ["photo", "src/app/api/ai/photo/route.ts"],
    ["barcode", "src/app/api/barcode/lookup/route.ts"],
    ["transcribe", "src/app/api/ai/transcribe/route.ts"],
  ];
  for (const [label, rel] of routes) {
    const abs = path.join(root, rel);
    assert.ok(existsSync(abs), `${rel} must exist (Phase 3)`);
    const src = readFileSync(abs, "utf8");
    assert.match(src, /export\s+const\s+maxDuration\s*=\s*60/, `${label} route must export maxDuration = 60 (U5)`);
    assert.match(src, /export\s+async\s+function\s+POST/, `${label} route must export async POST handler`);
    assert.match(src, /validateSession/, `${label} route must validate the server-side session (AC-2)`);
    assert.ok(
      !/\b(createEntry|createEntriesSubmission)\b/.test(src),
      `${label} route must never persist food entries (AC-14)`,
    );
  }
});

test("AC-11/AC-23/U3/P3-T9: Phase 3 golden manifest defines AU label-photo (±1 kcal, ±0.1g) and meal-photo (±20%/±25%) cases", () => {
  const fixturePath = path.join(root, "tests/fixtures/phase3-golden-manifest.json");
  assert.ok(existsSync(fixturePath), "tests/fixtures/phase3-golden-manifest.json must exist (P3-T9)");
  const parsed = JSON.parse(readFileSync(fixturePath, "utf8"));
  const cases = Array.isArray(parsed) ? parsed : parsed.cases;
  assert.ok(Array.isArray(cases) && cases.length >= 4, "golden manifest must define at least 4 cases");

  const ids = new Set();
  for (const c of cases) {
    assert.ok(typeof c.id === "string" && c.id.length > 0, "every case needs a non-empty id");
    assert.ok(!ids.has(c.id), `duplicate golden case id: ${c.id}`);
    ids.add(c.id);
    assert.ok(["label", "meal"].includes(c.category), `category must be label|meal, got ${c.category}`);
    assert.equal(c.toleranceProfile, c.category, `toleranceProfile must match category (${c.category}) per U3`);
  }

  const labelCases = cases.filter((c) => c.category === "label");
  const mealCases = cases.filter((c) => c.category === "meal");
  assert.ok(labelCases.length >= 2, "manifest needs at least 2 Australian nutrition-label photo cases");
  assert.ok(mealCases.length >= 2, "manifest needs at least 2 general meal photo cases");
  assert.ok(
    labelCases.some((c) => typeof c.energyKjPer100g === "number" || typeof c.expectedPer100g?.energyKjPer100g === "number"),
    "manifest needs an Australian kJ label case (AC-11/AC-23)",
  );

  const tolerances = parsed.tolerances ?? {};
  assert.ok(
    JSON.stringify(parsed).includes("4.184") ||
      (tolerances.label?.kcalAbs === 1 && tolerances.label?.macroAbsG === 0.1),
    "manifest must encode U3 label rounding tolerances (±1 kcal after kJ/4.184, ±0.1g macros)",
  );
});

test("AC-3/P3-T9: opt-in Phase 3 evaluator script exists, is wired to npm run eval:golden:phase3, and contains no secrets", () => {
  const scriptPath = path.join(root, "scripts/eval-phase3-golden.mjs");
  assert.ok(existsSync(scriptPath), "scripts/eval-phase3-golden.mjs must exist (P3-T9)");
  const script = readFileSync(scriptPath, "utf8");
  assert.ok(!/sk-[A-Za-z0-9_-]{16,}/.test(script), "evaluator script must not contain API-key-shaped secrets (AC-3)");
  const pkg = JSON.parse(readRel("package.json"));
  assert.ok(
    typeof pkg.scripts?.["eval:golden:phase3"] === "string" &&
      pkg.scripts["eval:golden:phase3"].includes("eval-phase3-golden"),
    'package.json must wire "eval:golden:phase3" to scripts/eval-phase3-golden.mjs (P3-T9)',
  );
});
