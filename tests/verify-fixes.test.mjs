import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Regression coverage for /verify findings on d6020da, addressed in /fix:
// AC-17 (group creation), AC-25 (snapshot freeze/backfill),
// AC-30 (manual override precedence), AC-29 (Berkhan parity values
// measured live from tdeecalculator.net on 2026-12-15).

const goalA = { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" };
const goalB = { kcal: 3000, proteinG: 200, carbsG: 300, fatG: 90, kind: "surplus" };

test("AC-25: entry dates freeze their snapshot; goal change backfills gaps with the old goal, never rewrites past days", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "createEntry",
    "setGoalForDate",
    "resolveStoredTarget",
    "listSnapshots",
    "getStore",
  ]);
  const { targetForDate } = await loadModule("../src/lib/dates.ts", [
    "targetForDate",
  ]);

  await store.setGoalForDate("2030-01-01", goalA);
  // Logging on 2030-01-02 materialises that date's snapshot under goalA.
  await store.createEntry({
    localDate: "2030-01-02",
    name: "freeze probe",
    kcal: 100,
    proteinG: 10,
    carbsG: 10,
    fatG: 2,
  });
  // Changing the goal on 2030-01-05 must not rewrite 01-02, and the
  // snapshot-less 01-03/01-04 are backfilled with goalA (the then-active
  // target), not with goalB.
  await store.setGoalForDate("2030-01-05", goalB);

  assert.equal(
    (await store.resolveStoredTarget("2030-01-02")).kcal,
    2000,
    "past entry date keeps its frozen snapshot after goal change"
  );
  assert.equal(
    targetForDate((await store.listSnapshots()), goalB, "2030-01-03").kcal,
    2000,
    "gap day backfilled with previously active goal"
  );
  assert.equal(
    targetForDate((await store.listSnapshots()), goalB, "2030-01-04").kcal,
    2000,
    "gap day backfilled with previously active goal"
  );
  assert.equal(
    (await store.resolveStoredTarget("2030-01-05")).kcal,
    3000,
    "goal-change date uses the new goal"
  );
});

test("AC-30: manual override wins for its date even when a snapshot already exists", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "setGoalForDate",
    "applyManualOverride",
    "resolveStoredTarget",
  ]);
  await store.setGoalForDate("2030-02-01", goalA);
  await store.applyManualOverride("2030-02-01", {
    kcal: 999,
    proteinG: 99,
    carbsG: 99,
    fatG: 33,
  });
  const resolved = await store.resolveStoredTarget("2030-02-01");
  assert.equal(resolved.kcal, 999, "override replaces the day snapshot (AC-30)");
  assert.equal(resolved.kind, "limit");
});

test("AC-17: multi-item submission shares one groupId; single item stays ungrouped", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "createEntriesSubmission",
  ]);
  const base = { localDate: "2030-03-01", proteinG: 1, carbsG: 1, fatG: 1 };
  const grouped = await store.createEntriesSubmission([
    { ...base, name: "group item one", kcal: 100 },
    { ...base, name: "group item two", kcal: 200 },
  ]);
  assert.equal(grouped.length, 2);
  assert.ok(grouped[0].groupId, "multi-item submission must set a groupId");
  assert.equal(grouped[0].groupId, grouped[1].groupId, "items share one group");

  const single = await store.createEntriesSubmission([
    { ...base, name: "solo item", kcal: 50 },
  ]);
  assert.equal(single[0].groupId, null, "single-item submission stays ungrouped");
});

test("AC-29: Berkhan maximum muscular potential matches tdeecalculator.net measured values", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const at = (heightCm) =>
    calculateTdee({
      gender: "male",
      ageYears: 30,
      weightKg: 80,
      heightCm,
      activityMultiplier: 1.55,
    }).maxMuscularPotentialKg;
  // Live-measured 2026-12-15 (POST system=metric): 160->60, 170->70,
  // 180->80, 190->90, 200->100 kg at 5% body fat.
  assert.equal(at(160), 60);
  assert.equal(at(170), 70);
  assert.equal(at(180), 80);
  assert.equal(at(190), 90);
  assert.equal(at(200), 100);
});

test("AC-29: female Hamwi matches tdeecalculator.net (165cm -> 56kg)", async () => {
  const { calculateTdee } = await loadModule("../src/lib/tdee.ts", [
    "calculateTdee",
  ]);
  const r = calculateTdee({
    gender: "female",
    ageYears: 30,
    weightKg: 65,
    heightCm: 165,
    activityMultiplier: 1.2,
  });
  approx(r.idealWeightKg.hamwi, 56.6, 1, "female Hamwi 165cm (site shows 56kg)");
});

// Regression coverage for /verify findings on b5cd43b (Phase 2):
// AC-5 (env-only primary provider switch), AC-9 / P2-AC-4 (multi-item grams
// non-corruption), AC-33 / P2-AC-3 (no-space Australian kJ nutrition match).

test("AC-5: AI_PRIMARY_PROVIDER switches primary/fallback via env alone; explicit Settings override wins", async () => {
  const { resolveAiConfig } = await loadModule("../src/lib/ai/config.ts", [
    "resolveAiConfig",
  ]);
  const env = {
    OPENCODE_GO_API_KEY: "test-key-1",
    OPENROUTER_API_KEY: "test-key-2",
    AI_PRIMARY_PROVIDER: "openrouter",
  };
  const fromEnv = resolveAiConfig(env, undefined);
  assert.equal(fromEnv.primaryProvider, "openrouter");
  assert.equal(fromEnv.fallbackProvider, "opencode_go");

  const withNullSettings = resolveAiConfig(env, { primaryProvider: null });
  assert.equal(withNullSettings.primaryProvider, "openrouter");
  assert.equal(withNullSettings.fallbackProvider, "opencode_go");

  const overriddenBySettings = resolveAiConfig(env, { primaryProvider: "opencode_go" });
  assert.equal(overriddenBySettings.primaryProvider, "opencode_go");
  assert.equal(overriddenBySettings.fallbackProvider, "openrouter");
});

test("AC-9/P2-AC-4: multi-item explicit grams never overwrite item 0; clause-matched values lock the matching item", async () => {
  const { parseExplicitValues, applyExplicitValues } = await loadModule(
    "../src/lib/ai/explicit-values.ts",
    ["parseExplicitValues", "applyExplicitValues"],
  );
  const text = "a bowl of white rice and 200g chicken breast";
  const items = [
    { name: "white rice", kcal: 260, proteinG: 5, carbsG: 56, fatG: 1, grams: null, quantity: 1, unit: "bowl" },
    { name: "chicken breast", kcal: 250, proteinG: 46, carbsG: 0, fatG: 5, grams: 180, quantity: null, unit: null },
  ];

  // Without rawText, multi-item input must not blindly overwrite item 0.
  const withoutText = applyExplicitValues(items, parseExplicitValues(text));
  assert.equal(withoutText[0].grams, null);
  assert.equal(withoutText[0].quantity, 1);
  assert.equal(withoutText[0].unit, "bowl");

  // With rawText, 200g locks onto chicken breast (item 1) while item 0 stays intact.
  const withText = applyExplicitValues(items, parseExplicitValues(text), text);
  assert.equal(withText[0].grams, null);
  assert.equal(withText[0].quantity, 1);
  assert.equal(withText[0].unit, "bowl");
  assert.equal(withText[1].grams, 200);

  // Explicit kcal + protein on a second item locks that item, not item 0.
  const barText = "a bowl of white rice and protein bar 210 kcal 20g P";
  const barItems = [
    { name: "white rice", kcal: 260, proteinG: 5, carbsG: 56, fatG: 1, grams: null, quantity: 1, unit: "bowl" },
    { name: "protein bar", kcal: 300, proteinG: 15, carbsG: 22, fatG: 8, grams: null, quantity: 1, unit: "bar" },
  ];
  const lockedBar = applyExplicitValues(barItems, parseExplicitValues(barText), barText);
  assert.equal(lockedBar[0].kcal, 260);
  assert.equal(lockedBar[0].proteinG, 5);
  assert.equal(lockedBar[1].kcal, 210);
  assert.equal(lockedBar[1].proteinG, 20);
});

test("AC-33/P2-AC-3: no-space Australian kJ snippets (e.g. 900kJ) are complete without invoking Firecrawl", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  const snippet = "Per 100g: Energy 900kJ, Protein 20g, Carbohydrate 10g, Fat 5g";

  for (const env of [
    { TAVILY_API_KEY: "test-tavily", FIRECRAWL_API_KEY: "test-firecrawl" },
    { TAVILY_API_KEY: "test-tavily" },
  ]) {
    let firecrawlCalls = 0;
    const fetchImpl = async (url) => {
      if (String(url).includes("firecrawl")) firecrawlCalls += 1;
      return new Response(
        JSON.stringify({
          results: [{ url: "https://woolworths.com.au/p/1", title: "Macro bar", content: snippet }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const res = await searchWeb("Woolworths macro bar", { fetchImpl, env });
    assert.equal(res.status, "ok");
    assert.equal(res.noWebResult, false);
    assert.equal(firecrawlCalls, 0);
    assert.ok(res.context?.includes("900kJ"));
  }
});

// Regression coverage for /verify finding on 9b824fc (P2-AC-3):
// Snippets with nutrient table headings or energy-only figures (no numeric
// macros) must not bypass Firecrawl.
test("AC-33/P2-AC-3: table-heading-only and energy-only Tavily snippets trigger Firecrawl (max 1 URL)", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  const env = { TAVILY_API_KEY: "test-tavily", FIRECRAWL_API_KEY: "test-firecrawl" };
  const incompleteSnippets = [
    {
      label: "table-headings-no-figures",
      content: "Nutrition Information (per 100g): Energy (kJ/kcal), Protein (g), Carbohydrate (g), Fat (g)",
    },
    {
      label: "energy-figure-only",
      content: "Energy 900kJ per 100g. See pack for Protein, Carbohydrate, and Fat.",
    },
    {
      label: "partial-macros-missing-fat",
      content: "Per 100g: 215 kcal, Protein 20g, Carbs 10g, Fat listed on pack.",
    },
  ];

  for (const { label, content } of incompleteSnippets) {
    let firecrawlCalls = 0;
    const fetchImpl = async (url) => {
      if (String(url).includes("api.tavily.com")) {
        return new Response(
          JSON.stringify({
            results: [
              { url: "https://woolworths.com.au/p/1", title: "Macro bar", content },
              { url: "https://woolworths.com.au/p/2", title: "Macro bar 2", content },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      firecrawlCalls += 1;
      return new Response(
        JSON.stringify({
          success: true,
          data: { markdown: "Scraped: Energy 900kJ, Protein 20g, Carbs 10g, Fat 5g" },
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const res = await searchWeb("Woolworths macro bar", { fetchImpl, env });
    assert.equal(firecrawlCalls, 1, `${label}: expected exactly 1 Firecrawl call`);
    assert.equal(res.status, "ok", `${label}: expected status ok after Firecrawl`);
    assert.equal(res.noWebResult, false, `${label}: expected noWebResult false`);
    assert.ok(res.context?.includes("Scraped: Energy 900kJ"), `${label}: expected scraped context`);
  }

  // Complete numeric figures in table or value-first formats still skip Firecrawl.
  const completeSnippets = [
    "215 kcal, 20g protein, 10g carbs, 5g fat",
    "| Energy (kJ) | 900 | Protein (g) | 20 | Carbohydrate (g) | 10 | Fat, total (g) | 5 |",
  ];
  for (const content of completeSnippets) {
    let firecrawlCalls = 0;
    const fetchImpl = async (url) => {
      if (String(url).includes("firecrawl")) firecrawlCalls += 1;
      return new Response(
        JSON.stringify({
          results: [{ url: "https://woolworths.com.au/p/1", title: "Macro bar", content }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    };
    const res = await searchWeb("Woolworths macro bar", { fetchImpl, env });
    assert.equal(firecrawlCalls, 0, `complete snippet should skip Firecrawl: ${content}`);
    assert.equal(res.status, "ok");
    assert.equal(res.noWebResult, false);
  }
});
