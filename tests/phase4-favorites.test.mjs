import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Phase 4 / P4-T2 (AC-11, AC-17, AC-19, AC-22, AC-23, AC-24, AC-25).
// Tests Recent Meals derivation, Pantry grams-first re-log scaling,
// Favorite/Recent one-tap re-log payload building, fresh timestamps & groupIds,
// backdated snapshot preservation, and zero AI/network calls.

test("AC-17/AC-22/P4-T2: deriveRecentMeals groups by groupId with combined subtotals, keeps singles, excludes deleted, orders newest first, and deduplicates", async () => {
  const fav = await loadModule("../src/lib/favorites.ts", ["deriveRecentMeals"]);

  const entries = [
    // Older standalone item (duplicate of newer one below)
    {
      id: "e1",
      groupId: null,
      localDate: "2026-12-14",
      createdAt: "2026-12-14T08:00:00.000Z",
      name: "Flat white",
      kcal: 120,
      proteinG: 7,
      carbsG: 10,
      fatG: 5,
      grams: null,
      quantity: 1,
      unit: "cup",
      assumptionNote: "full cream milk",
      deletedAt: null,
    },
    // Multi-item grouped meal on 2026-12-15
    {
      id: "e2",
      groupId: "grp-1",
      localDate: "2026-12-15",
      createdAt: "2026-12-15T12:00:00.000Z",
      name: "Chicken breast",
      kcal: 240,
      proteinG: 46,
      carbsG: 0,
      fatG: 5,
      grams: 200,
      quantity: null,
      unit: null,
      assumptionNote: "raw skinless",
      deletedAt: null,
    },
    {
      id: "e3",
      groupId: "grp-1",
      localDate: "2026-12-15",
      createdAt: "2026-12-15T12:00:01.000Z",
      name: "Jasmine white rice",
      kcal: 260,
      proteinG: 5,
      carbsG: 57,
      fatG: 0.5,
      grams: 200,
      quantity: null,
      unit: null,
      assumptionNote: "cooked",
      deletedAt: null,
    },
    // Soft-deleted entry must be ignored
    {
      id: "e4",
      groupId: null,
      localDate: "2026-12-16",
      createdAt: "2026-12-16T09:00:00.000Z",
      name: "Deleted snack",
      kcal: 300,
      proteinG: 4,
      carbsG: 40,
      fatG: 12,
      grams: 60,
      quantity: null,
      unit: null,
      assumptionNote: null,
      deletedAt: "2026-12-16T09:05:00.000Z",
    },
    // Newer identical standalone Flat white on 2026-12-17
    {
      id: "e5",
      groupId: null,
      localDate: "2026-12-17",
      createdAt: "2026-12-17T07:30:00.000Z",
      name: "Flat white",
      kcal: 120,
      proteinG: 7,
      carbsG: 10,
      fatG: 5,
      grams: null,
      quantity: 1,
      unit: "cup",
      assumptionNote: "full cream milk",
      deletedAt: null,
    },
  ];

  const recent = fav.deriveRecentMeals(entries);
  assert.equal(recent.length, 2, "must deduplicate identical meals and exclude soft-deleted entries");

  // Most recent first: Flat white (2026-12-17), then Chicken + Rice group (2026-12-15).
  assert.equal(recent[0].kind, "single");
  assert.equal(recent[0].lastLoggedAt, "2026-12-17T07:30:00.000Z");
  assert.equal(recent[0].totalKcal, 120);
  assert.equal(recent[0].items.length, 1);

  assert.equal(recent[1].kind, "group");
  assert.equal(recent[1].items.length, 2);
  approx(recent[1].totalKcal, 500, 0.01, "grouped meal subtotal kcal");
  approx(recent[1].totalProteinG, 51, 0.01, "grouped meal subtotal protein");
  approx(recent[1].totalCarbsG, 57, 0.01, "grouped meal subtotal carbs");
  approx(recent[1].totalFatG, 5.5, 0.01, "grouped meal subtotal fat");
  assert.ok(
    !recent.some((r) => r.items.some((it) => it.name === "Deleted snack")),
    "soft-deleted entries must never appear in Recent Meals",
  );
});

test("AC-11/AC-19/AC-22/AC-23/P4-T2: buildRelogEntriesFromPantry uses defaultServingGrams or scales grams-first proportionally and rejects non-positive grams", async () => {
  const fav = await loadModule("../src/lib/favorites.ts", ["buildRelogEntriesFromPantry"]);

  const pantryItem = {
    id: "p-1",
    name: "YoPRO Vanilla Yoghurt",
    brand: "Danone",
    barcode: "9300605123456",
    kcalPer100g: 62,
    proteinPer100g: 9.4,
    carbsPer100g: 3.6,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
    assumptionNote: "Australian nutrition label per 100g",
    createdAt: "2026-12-10T00:00:00.000Z",
    updatedAt: "2026-12-10T00:00:00.000Z",
  };

  // Default serving (160g = 1.6x per-100g).
  const defaultOut = fav.buildRelogEntriesFromPantry(pantryItem, "2026-12-18");
  assert.equal(defaultOut.length, 1);
  assert.equal(defaultOut[0].localDate, "2026-12-18");
  assert.equal(defaultOut[0].name, "YoPRO Vanilla Yoghurt");
  assert.equal(defaultOut[0].grams, 160);
  approx(defaultOut[0].kcal, 99.2, 0.1, "default serving kcal");
  approx(defaultOut[0].proteinG, 15.04, 0.1, "default serving protein");
  approx(defaultOut[0].carbsG, 5.76, 0.1, "default serving carbs");
  approx(defaultOut[0].fatG, 0.32, 0.1, "default serving fat");
  assert.equal(defaultOut[0].assumptionNote, "Australian nutrition label per 100g");

  // Grams-first custom scaling (250g = 2.5x per-100g, AC-19).
  const scaledOut = fav.buildRelogEntriesFromPantry(pantryItem, "2026-12-17", { grams: 250 });
  assert.equal(scaledOut.length, 1);
  assert.equal(scaledOut[0].localDate, "2026-12-17");
  assert.equal(scaledOut[0].grams, 250);
  approx(scaledOut[0].kcal, 155, 0.1, "custom grams kcal");
  approx(scaledOut[0].proteinG, 23.5, 0.1, "custom grams protein");
  approx(scaledOut[0].carbsG, 9.0, 0.1, "custom grams carbs");
  approx(scaledOut[0].fatG, 0.5, 0.1, "custom grams fat");

  assert.throws(
    () => fav.buildRelogEntriesFromPantry(pantryItem, "2026-12-18", { grams: 0 }),
    undefined,
    "zero grams must reject",
  );
  assert.throws(
    () => fav.buildRelogEntriesFromPantry(pantryItem, "2026-12-18", { grams: -50 }),
    undefined,
    "negative grams must reject",
  );
});

test("AC-17/AC-22/AC-24/AC-25/P4-T2: re-logging Favorites and Recent meals preserves frozen values, stamps fresh createdAt & groupId, supports backdating, and makes zero fetch/AI calls", async () => {
  const fav = await loadModule("../src/lib/favorites.ts", [
    "deriveRecentMeals",
    "buildRelogEntriesFromFavorite",
    "buildRelogEntriesFromRecent",
  ]);
  const store = await loadModule("../src/lib/store.ts", [
    "createEntriesSubmission",
    "resolveStoredTarget",
    "softDeleteEntry",
  ]);

  // Guard: any network/AI call during re-log MUST fail immediately (AC-22).
  const origFetch = globalThis.fetch;
  globalThis.fetch = () => {
    throw new Error("Re-logging Favorites/Recents must bypass AI and perform zero fetch calls (AC-22)");
  };

  try {
    const oldCreatedAt = "2026-11-15T06:00:00.000Z";
    const originalGroupId = "original-group-id-123";
    const recent = fav.deriveRecentMeals([
      {
        id: "old-1",
        groupId: originalGroupId,
        localDate: "2026-11-15",
        createdAt: oldCreatedAt,
        name: "Salmon fillet",
        kcal: 360,
        proteinG: 40,
        carbsG: 0,
        fatG: 22,
        grams: 180,
        quantity: null,
        unit: null,
        assumptionNote: "raw Atlantic salmon",
        deletedAt: null,
      },
      {
        id: "old-2",
        groupId: originalGroupId,
        localDate: "2026-11-15",
        createdAt: oldCreatedAt,
        name: "Steamed broccoli",
        kcal: 55,
        proteinG: 4.5,
        carbsG: 10,
        fatG: 0.6,
        grams: 150,
        quantity: null,
        unit: null,
        assumptionNote: "raw weighed",
        deletedAt: null,
      },
    ]);

    const recentInputs = fav.buildRelogEntriesFromRecent(recent[0], "2026-12-16");
    assert.equal(recentInputs.length, 2);
    const savedRecent = await store.createEntriesSubmission(recentInputs);

    assert.equal(savedRecent.length, 2);
    assert.ok(savedRecent[0].groupId, "re-logged grouped meal must receive a groupId (AC-17)");
    assert.equal(savedRecent[0].groupId, savedRecent[1].groupId, "both items in re-logged group share one groupId");
    assert.notEqual(savedRecent[0].groupId, originalGroupId, "re-logged grouped meal must get a fresh groupId");
    assert.notEqual(savedRecent[0].createdAt, oldCreatedAt, "re-logged entry must be stamped at re-log time, not original time (AC-22)");
    assert.equal(savedRecent[0].localDate, "2026-12-16", "re-logged entry saves onto the target backdated date (AC-24)");
    assert.equal(savedRecent[0].kcal, 360, "re-log keeps frozen kcal consistent");
    assert.equal(savedRecent[0].assumptionNote, "raw Atlantic salmon", "re-log preserves assumption note");

    // Backdated date has a materialised target snapshot (AC-25).
    const snap = await store.resolveStoredTarget("2026-12-16");
    assert.equal(snap.date, "2026-12-16");

    // Re-logging a saved single Favorite keeps frozen values and stays ungrouped.
    const favInputs = fav.buildRelogEntriesFromFavorite(
      {
        id: "fav-1",
        name: "Protein shake",
        kind: "single",
        items: [
          {
            name: "Whey isolate shake",
            kcal: 130,
            proteinG: 28,
            carbsG: 2,
            fatG: 1,
            grams: 35,
            quantity: null,
            unit: null,
            assumptionNote: "1 scoop in water",
          },
        ],
        createdAt: oldCreatedAt,
        updatedAt: oldCreatedAt,
      },
      "2026-12-18",
    );
    const savedFav = await store.createEntriesSubmission(favInputs);
    assert.equal(savedFav.length, 1);
    assert.equal(savedFav[0].groupId, null, "single favorite stays ungrouped");
    assert.equal(savedFav[0].kcal, 130);
    assert.equal(savedFav[0].proteinG, 28);
    assert.notEqual(savedFav[0].createdAt, oldCreatedAt, "re-logged favorite stamps fresh createdAt (AC-22)");

    for (const e of [...savedRecent, ...savedFav]) await store.softDeleteEntry(e.id);
  } finally {
    globalThis.fetch = origFetch;
  }
});
