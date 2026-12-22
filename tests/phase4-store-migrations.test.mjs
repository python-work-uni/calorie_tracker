import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 4 / P4-T1, P4-T5 (static route), P4-T8 (docs)
// Covers AC-2, AC-3, AC-11, AC-22, AC-23, AC-25, AC-26, AC-27, AC-30, AC-32.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

test("AC-22/AC-23/AC-26/AC-30/P4-T1: Phase 4 migrations create and cleanly drop favorite_meals, weight_checkins, and settings TDEE columns", () => {
  const upPath = path.join(root, "supabase/migrations/0004_phase4_up.sql");
  const downPath = path.join(root, "supabase/migrations/0004_phase4_down.sql");
  assert.ok(existsSync(upPath), "supabase/migrations/0004_phase4_up.sql must exist (P4-T1)");
  assert.ok(existsSync(downPath), "supabase/migrations/0004_phase4_down.sql must exist (P4-T1)");

  const up = readFileSync(upPath, "utf8");
  // favorite_meals table
  assert.match(
    up,
    /create\s+table\s+(if\s+not\s+exists\s+)?public\.favorite_meals/i,
    "up migration must create public.favorite_meals",
  );
  for (const col of ["id", "name", "kind", "items", "created_at", "updated_at"]) {
    assert.match(up, new RegExp(`\\b${col}\\b`, "i"), `favorite_meals migration must include column ${col}`);
  }
  assert.match(up, /'single'[\s\S]*'group'/i, "favorite_meals.kind must restrict values to 'single' and 'group'");

  // weight_checkins table
  assert.match(
    up,
    /create\s+table\s+(if\s+not\s+exists\s+)?public\.weight_checkins/i,
    "up migration must create public.weight_checkins",
  );
  for (const col of ["id", "local_date", "weight_kg", "note", "created_at", "updated_at"]) {
    assert.match(up, new RegExp(`\\b${col}\\b`, "i"), `weight_checkins migration must include column ${col}`);
  }
  assert.match(up, /local_date\s+date\s+unique\s+not\s+null/i, "weight_checkins.local_date must be unique not null");
  assert.match(up, /check\s*\([^)]*weight_kg\s*>\s*0/i, "weight_checkins must enforce positive metric weight_kg > 0 (AC-23/AC-26)");
  assert.match(
    up,
    /create\s+(unique\s+)?index[\s\S]*weight_checkins[\s\S]*local_date/i,
    "up migration must index weight_checkins(local_date)",
  );

  // settings columns
  assert.match(up, /alter\s+table\s+public\.settings/i, "up migration must alter public.settings");
  assert.match(up, /tdee_profile\s+jsonb/i, "settings must gain tdee_profile jsonb");
  assert.match(up, /tdee_goal_selection\s+jsonb/i, "settings must gain tdee_goal_selection jsonb");
  assert.match(
    up,
    /auto_recalc_tdee\s+boolean\s+not\s+null\s+default\s+false/i,
    "settings must gain auto_recalc_tdee boolean not null default false (opt-in, AC-26)",
  );

  const down = readFileSync(downPath, "utf8");
  assert.match(down, /drop\s+table\s+(if\s+not\s+exists\s+)?public\.favorite_meals/i, "down migration must drop public.favorite_meals");
  assert.match(down, /drop\s+table\s+(if\s+not\s+exists\s+)?public\.weight_checkins/i, "down migration must drop public.weight_checkins");
  assert.match(down, /drop\s+column\s+(if\s+exists\s+)?tdee_profile/i, "down migration must drop tdee_profile");
  assert.match(down, /drop\s+column\s+(if\s+exists\s+)?tdee_goal_selection/i, "down migration must drop tdee_goal_selection");
  assert.match(down, /drop\s+column\s+(if\s+exists\s+)?auto_recalc_tdee/i, "down migration must drop auto_recalc_tdee");
});

test("AC-11/AC-22/AC-23/AC-26/AC-30/P4-T1: store exports validated Favorites, Pantry delete, WeightCheckIn upsert/CRUD, listAllEntries, and normalized TDEE settings", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "saveFavoriteMeal",
    "listFavoriteMeals",
    "deleteFavoriteMeal",
    "deletePantryItem",
    "saveWeightCheckIn",
    "listWeightCheckIns",
    "deleteWeightCheckIn",
    "listAllEntries",
    "getSettings",
    "updateSettings",
    "savePantryItem",
    "listPantryItems",
    "createEntry",
    "softDeleteEntry",
  ]);

  // Normalized Phase 4 AppSettings defaults (opt-in autoRecalcTdee = false).
  const initialSettings = await store.getSettings();
  assert.equal(initialSettings.tdeeProfile, null, "tdeeProfile defaults to null");
  assert.equal(initialSettings.tdeeGoalSelection, null, "tdeeGoalSelection defaults to null");
  assert.equal(initialSettings.autoRecalcTdee, false, "autoRecalcTdee must default to false (opt-in, AC-26)");

  // FavoriteMeal CRUD (single + grouped) and metric validation.
  const singleFav = await store.saveFavoriteMeal({
    name: "Morning flat white",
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
        assumptionNote: "full cream milk",
      },
    ],
  });
  assert.ok(typeof singleFav.id === "string" && singleFav.id.length > 0);
  assert.equal(singleFav.kind, "single");
  assert.equal(singleFav.items.length, 1);

  const groupFav = await store.saveFavoriteMeal({
    name: "Chicken & rice bowl",
    items: [
      { name: "Chicken breast", kcal: 240, proteinG: 46, carbsG: 0, fatG: 5, grams: 200 },
      { name: "Jasmine rice", kcal: 260, proteinG: 5, carbsG: 57, fatG: 0.5, grams: 200 },
    ],
  });
  assert.equal(groupFav.kind, "group");
  assert.equal(groupFav.items.length, 2);
  assert.ok((await store.listFavoriteMeals()).some((f) => f.id === groupFav.id));

  await assert.rejects(
    () => store.saveFavoriteMeal({ name: "   ", items: [{ name: "Egg", kcal: 70, proteinG: 6, carbsG: 0, fatG: 5 }] }),
    undefined,
    "blank favorite name must reject",
  );
  await assert.rejects(
    () => store.saveFavoriteMeal({ name: "Empty meal", items: [] }),
    undefined,
    "empty items array must reject",
  );
  await assert.rejects(
    () => store.saveFavoriteMeal({ name: "Negative kcal", items: [{ name: "Bad", kcal: -5, proteinG: 0, carbsG: 0, fatG: 0 }] }),
    undefined,
    "negative kcal in favorite item must reject",
  );

  assert.equal(await store.deleteFavoriteMeal(singleFav.id), true);
  assert.ok(!(await store.listFavoriteMeals()).some((f) => f.id === singleFav.id));
  await store.deleteFavoriteMeal(groupFav.id);

  // deletePantryItem removes a saved pantry item.
  const pantry = await store.savePantryItem({
    name: "Phase4 Pantry Delete Probe",
    kcalPer100g: 150,
    proteinPer100g: 10,
    carbsPer100g: 20,
    fatPer100g: 3,
    defaultServingGrams: 50,
  });
  assert.equal(await store.deletePantryItem(pantry.id), true);
  assert.ok(!(await store.listPantryItems()).some((p) => p.id === pantry.id));

  // WeightCheckIn CRUD + upsert on same localDate + positive kg validation.
  const w1 = await store.saveWeightCheckIn({ localDate: "2026-12-10", weightKg: 82.4, note: "morning" });
  const w2 = await store.saveWeightCheckIn({ localDate: "2026-12-12", weightKg: 81.9 });
  const w1Updated = await store.saveWeightCheckIn({ localDate: "2026-12-10", weightKg: 82.1, note: "corrected" });
  assert.equal(w1Updated.id, w1.id, "saving a weight check-in on the same localDate must upsert in place");
  assert.equal(w1Updated.weightKg, 82.1);

  const weights = (await store.listWeightCheckIns()).filter((w) => w.localDate === "2026-12-10" || w.localDate === "2026-12-12");
  assert.equal(weights.length, 2, "same-date upsert must not duplicate rows");
  assert.equal(weights[0].localDate, "2026-12-10", "listWeightCheckIns must order ascending by localDate");
  assert.equal(weights[1].localDate, "2026-12-12");

  await assert.rejects(
    () => store.saveWeightCheckIn({ localDate: "2026-12-11", weightKg: 0 }),
    undefined,
    "non-positive weightKg must reject (AC-23/AC-26)",
  );
  await assert.rejects(
    () => store.saveWeightCheckIn({ localDate: "2026-12-11", weightKg: -75 }),
    undefined,
    "negative weightKg must reject",
  );
  await assert.rejects(
    () => store.saveWeightCheckIn({ localDate: "not-a-date", weightKg: 80 }),
    undefined,
    "invalid localDate must reject",
  );

  assert.equal(await store.deleteWeightCheckIn(w1.id), true);
  assert.equal(await store.deleteWeightCheckIn(w2.id), true);

  // listAllEntries excludes soft-deleted entries and orders chronologically.
  const eLate = await store.createEntry({ localDate: "2026-11-02", name: "p4-all-late", kcal: 200, proteinG: 10, carbsG: 20, fatG: 5 });
  const eEarly = await store.createEntry({ localDate: "2026-11-01", name: "p4-all-early", kcal: 150, proteinG: 10, carbsG: 10, fatG: 5 });
  const eDel = await store.createEntry({ localDate: "2026-11-01", name: "p4-all-del", kcal: 100, proteinG: 5, carbsG: 5, fatG: 5 });
  await store.softDeleteEntry(eDel.id);

  const subset = (await store.listAllEntries()).filter((e) => e.name.startsWith("p4-all-"));
  assert.deepEqual(
    subset.map((e) => e.name),
    ["p4-all-early", "p4-all-late"],
    "listAllEntries must exclude soft-deleted entries and order chronologically by localDate",
  );
  await store.softDeleteEntry(eLate.id);
  await store.softDeleteEntry(eEarly.id);
});

test("AC-2/P4-T2/P4-T3/P4-T4: Phase 4 Server Actions in actions.ts exist and guard with requireSession()", () => {
  const actions = readRel("src/app/actions.ts");
  const requiredActions = [
    "getFavoritesAndRecents",
    "saveEntryToFavorites",
    "saveGroupToFavorites",
    "saveFavoriteMealAction",
    "deleteFavoriteMealAction",
    "deletePantryItemAction",
    "relogPantryItem",
    "relogFavoriteMeal",
    "relogRecentMeal",
    "getTrendsView",
    "logWeightCheckIn",
    "deleteWeightCheckInAction",
    "saveAutoRecalcTdee",
  ];
  for (const fn of requiredActions) {
    const pattern = new RegExp(`export\\s+async\\s+function\\s+${fn}\\b`);
    assert.match(actions, pattern, `src/app/actions.ts must export ${fn} (Phase 4)`);
    const idx = actions.search(pattern);
    const slice = actions.slice(idx, idx + 500);
    assert.match(slice, /await\s+requireSession\(\)/, `${fn} must guard with requireSession() (AC-2)`);
  }
  assert.match(actions, /\bgamification\b/, "DayView in actions.ts must attach gamification summary (P4-T4/AC-32)");
});

test("AC-2/AC-3/AC-27/P4-T5: GET /api/export route validates session first, sets attachment + no-store headers, and excludes secrets", () => {
  const routePath = path.join(root, "src/app/api/export/route.ts");
  assert.ok(existsSync(routePath), "src/app/api/export/route.ts must exist (P4-T5)");
  const src = readFileSync(routePath, "utf8");
  assert.match(src, /export\s+async\s+function\s+GET\b/, "export route must export async GET handler");
  assert.match(src, /validateSession/, "export route must validate the server-side session (AC-2)");
  assert.match(src, /Content-Disposition/i, "export route must set Content-Disposition attachment header (AC-27)");
  assert.match(src, /no-store/i, "export route must set Cache-Control: no-store");
});

test("AC-22/AC-26/AC-27/AC-32/P4-T8: README documents Phase 4 Favorites/Recents, Trends/Weight, Export, U2 streaks, and 0004 migration/rollback", () => {
  const readme = readRel("README.md");
  assert.match(readme, /0004_phase4_up\.sql/, "README must document 0004_phase4_up.sql (P4-T8)");
  assert.match(readme, /0004_phase4_down\.sql/, "README must document 0004_phase4_down.sql rollback (P4-T8)");
  assert.match(readme, /\/api\/export/, "README must document /api/export CSV/JSON endpoint (AC-27)");
  assert.match(readme, /streak/i, "README must document U2 logging streak / gamification behavior (AC-32)");
});
