import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Phase 2 / P2-T3 (AC-9, AC-15, AC-16, AC-20, AC-23, AC-34).
// Contracts assumed (see TASKS.md "Phase 2 acceptance tests"):
// - src/lib/ai/explicit-values.ts exports parseExplicitValues(text),
//   applyExplicitValues(items, explicit), extractPartialManualValues(text).
// - src/lib/ai/schema.ts exports kjToKcal(kj), validateEstimatedItems(payload),
//   validateCorrectedItem(payload), appendNoWebResultClause(items).
// - src/lib/ai/prompts.ts exports buildEstimatePrompt({...}) and
//   buildCorrectionPrompt({...}), each returning the prompt as a string.
const KJ_PER_KCAL = 4.184;

function flattenPrompt(result) {
  if (typeof result === "string") return result;
  if (Array.isArray(result)) return result.map(flattenPrompt).join("\n");
  if (result && typeof result === "object") {
    return Object.values(result).map(flattenPrompt).join("\n");
  }
  return String(result ?? "");
}

const validItem = {
  name: "chicken breast",
  kcal: 250,
  proteinG: 46,
  carbsG: 0,
  fatG: 5,
  grams: 200,
  assumptionNote: "assumed raw skinless chicken breast",
};

test("AC-9/P2-T3: parseExplicitValues extracts user-supplied kcal and macro values verbatim (exact match)", async () => {
  const { parseExplicitValues } = await loadModule(
    "../src/lib/ai/explicit-values.ts",
    ["parseExplicitValues"]
  );
  const bar = parseExplicitValues("protein bar 210 kcal 20g P");
  assert.equal(bar.kcal, 210, "explicit kcal must be preserved exactly (U3: 0%)");
  assert.equal(bar.proteinG, 20, "explicit protein must be preserved exactly (U3: 0%)");

  const shake = parseExplicitValues("shake 300kcal 25g protein 40g carbs 5g fat");
  assert.equal(shake.kcal, 300);
  assert.equal(shake.proteinG, 25);
  assert.equal(shake.carbsG, 40);
  assert.equal(shake.fatG, 5);

  const none = parseExplicitValues("200g chicken breast and a bowl of white rice");
  assert.equal(none.kcal, undefined, "no explicit kcal without a kcal figure in the text");
  assert.equal(none.proteinG, undefined);
});

test("AC-9/P2-T3: applyExplicitValues locks estimated items to the exact user-supplied values", async () => {
  const { parseExplicitValues, applyExplicitValues } = await loadModule(
    "../src/lib/ai/explicit-values.ts",
    ["parseExplicitValues", "applyExplicitValues"]
  );
  const explicit = parseExplicitValues("protein bar 210 kcal 20g P");
  const estimated = [
    { name: "protein bar", kcal: 999, proteinG: 1, carbsG: 20, fatG: 8, assumptionNote: "label estimate" },
  ];
  const locked = applyExplicitValues(estimated, explicit);
  assert.equal(locked[0].kcal, 210, "AI estimate must be overridden by the explicit 210 kcal");
  assert.equal(locked[0].proteinG, 20, "AI estimate must be overridden by the explicit 20g protein");
  assert.equal(locked[0].carbsG, 20, "fields with no explicit value stay as estimated");
});

test("AC-34/P2-T3: extractPartialManualValues prefills Manual Entry from partial explicit text", async () => {
  const { extractPartialManualValues } = await loadModule(
    "../src/lib/ai/explicit-values.ts",
    ["extractPartialManualValues"]
  );
  const bar = extractPartialManualValues("protein bar 210 kcal 20g P");
  assert.equal(bar.kcal, 210);
  assert.equal(bar.proteinG, 20);

  const chicken = extractPartialManualValues("200g chicken breast");
  assert.equal(chicken.grams, 200, "gram amount in the text must prefill the manual grams field");
});

test("AC-23/P2-T3: kjToKcal converts Australian label kJ to kcal via kJ / 4.184", async () => {
  const { kjToKcal } = await loadModule("../src/lib/ai/schema.ts", ["kjToKcal"]);
  approx(kjToKcal(418.4), 100, 0.001, "418.4 kJ in kcal");
  approx(kjToKcal(900), 900 / KJ_PER_KCAL, 0.001, "900 kJ in kcal");
  assert.equal(kjToKcal(0), 0);
});

test("AC-16/P2-T3: estimate prompt injects Australia, metric four-nutrient schema, My Food Defaults, kJ rule, and web context", async () => {
  const { buildEstimatePrompt } = await loadModule("../src/lib/ai/prompts.ts", [
    "buildEstimatePrompt",
  ]);
  const prompt = flattenPrompt(
    buildEstimatePrompt({
      text: "200g chicken breast and a bowl of white rice",
      foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "go easy on the cooking oil" },
      webContext: "Woolworths product page: 120 kcal per 100g",
    })
  );
  assert.match(prompt, /Australia/i, "prompt must carry the Australia region context");
  assert.match(prompt, /meat[\s\S]{0,80}raw/i, "prompt must state the meat/veg raw default near its category");
  assert.match(prompt, /rice[\s\S]{0,80}cooked/i, "prompt must state the rice cooked default near its category");
  assert.ok(prompt.includes("go easy on the cooking oil"), "prompt must inject the user's extraRules verbatim");
  assert.ok(prompt.includes("Woolworths product page: 120 kcal per 100g"), "prompt must inject grounded web context verbatim");
  assert.ok(prompt.includes("4.184"), "prompt must carry the kJ / 4.184 -> kcal conversion rule");
  assert.match(prompt, /kcal/i);
  assert.match(prompt, /protein/i);
  assert.match(prompt, /carbs/i);
  assert.match(prompt, /fat/i);
  assert.ok(prompt.includes("200g chicken breast and a bowl of white rice"), "prompt must include the user's text");

  const flipped = flattenPrompt(
    buildEstimatePrompt({
      text: "rice and chicken",
      foodDefaults: { meatVegDefault: "cooked", riceDefault: "raw", extraRules: "" },
      webContext: null,
    })
  );
  assert.match(flipped, /meat[\s\S]{0,80}cooked/i, "flipped meat/veg default (cooked) must reach the prompt");
  assert.match(flipped, /rice[\s\S]{0,80}raw/i, "flipped rice default (raw) must reach the prompt");
});

test("AC-15/P2-T3: validateEstimatedItems accepts 1..20 metric items and rejects malformed or over-limit payloads", async () => {
  const { validateEstimatedItems } = await loadModule("../src/lib/ai/schema.ts", [
    "validateEstimatedItems",
  ]);
  const fromObject = validateEstimatedItems({ items: [validItem] });
  assert.equal(fromObject.length, 1);
  assert.equal(fromObject[0].name, "chicken breast");
  assert.equal(fromObject[0].grams, 200);

  const fromArray = validateEstimatedItems([validItem]);
  assert.equal(fromArray.length, 1, "a bare array payload must also validate");

  const twenty = validateEstimatedItems({
    items: Array.from({ length: 20 }, (_, i) => ({ ...validItem, name: `item ${i}` })),
  });
  assert.equal(twenty.length, 20, "exactly 20 items is within the U5 cap");

  const rejections = [
    [{ items: [] }, "zero items"],
    [{ items: Array.from({ length: 21 }, (_, i) => ({ ...validItem, name: `item ${i}` })) }, "21 items exceeds the U5 cap of 20"],
    [{ items: [{ ...validItem, kcal: -5 }] }, "negative kcal"],
    [{ items: [{ ...validItem, proteinG: Number.NaN }] }, "NaN protein"],
    [{ items: [{ ...validItem, fatG: Number.POSITIVE_INFINITY }] }, "infinite fat"],
    [{ items: [{ ...validItem, name: "  " }] }, "blank name"],
    [{ items: [{ ...validItem, assumptionNote: "" }] }, "empty assumptionNote (AC-15)"],
    [{ items: [{ ...validItem, quantity: 2, unit: "egg" }] }, "grams and quantity+unit both present (XOR)"],
    [{ items: [{ name: "egg", kcal: 70, proteinG: 6, carbsG: 0, fatG: 5, quantity: 1, assumptionNote: "a boiled egg" }] }, "quantity without unit"],
    [{ items: [{ ...validItem, grams: 0 }] }, "zero grams is not positive"],
    ["not an object payload", "non-object payload"],
  ];
  for (const [payload, label] of rejections) {
    assert.throws(() => validateEstimatedItems(payload), undefined, `must reject: ${label}`);
  }
});

test("AC-34/P2-T3: no-web-result assumption clause is appended deterministically and idempotently", async () => {
  const { appendNoWebResultClause } = await loadModule("../src/lib/ai/schema.ts", [
    "appendNoWebResultClause",
  ]);
  const items = [{ ...validItem }];
  const noted = appendNoWebResultClause(items);
  assert.match(
    noted[0].assumptionNote,
    /no web result/i,
    "assumption note must say no web result was found when search ran empty (AC-34)"
  );
  assert.ok(
    noted[0].assumptionNote.startsWith(validItem.assumptionNote),
    "the original assumption must be preserved before the appended clause"
  );
  const twice = appendNoWebResultClause(noted);
  assert.equal(
    (twice[0].assumptionNote.match(/no web result/gi) ?? []).length,
    1,
    "appending twice must not duplicate the clause"
  );
});

test("AC-20/P2-T3: correction prompt carries the existing entry, the correction instruction, and My Food Defaults", async () => {
  const { buildCorrectionPrompt } = await loadModule("../src/lib/ai/prompts.ts", [
    "buildCorrectionPrompt",
  ]);
  const entry = {
    name: "chicken and white rice",
    kcal: 650,
    proteinG: 50,
    carbsG: 70,
    fatG: 12,
    grams: 350,
    quantity: null,
    unit: null,
    assumptionNote: "assumed raw chicken, cooked jasmine rice",
  };
  const prompt = flattenPrompt(
    buildCorrectionPrompt({
      entry,
      correctionText: "actually it was 100g brown rice and half the oil",
      foodDefaults: { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "go easy on the cooking oil" },
      webContext: null,
    })
  );
  assert.ok(prompt.includes("chicken and white rice"), "correction prompt must include the existing entry name");
  assert.ok(prompt.includes("650"), "correction prompt must include the existing entry kcal snapshot");
  assert.ok(
    prompt.includes("actually it was 100g brown rice and half the oil"),
    "correction prompt must include the user's correction verbatim"
  );
  assert.match(prompt, /meat[\s\S]{0,80}raw/i, "correction prompt must inject My Food Defaults");
  assert.ok(prompt.includes("go easy on the cooking oil"), "correction prompt must inject extraRules");
});

test("AC-20/P2-T3: validateCorrectedItem accepts exactly one updated item and rejects zero or many", async () => {
  const { validateCorrectedItem } = await loadModule("../src/lib/ai/schema.ts", [
    "validateCorrectedItem",
  ]);
  const updated = { ...validItem, name: "chicken breast, skinless", assumptionNote: "corrected per user instruction" };
  const single = validateCorrectedItem({ items: [updated] });
  assert.equal(single.name, "chicken breast, skinless");
  assert.equal(single.assumptionNote, "corrected per user instruction");

  assert.throws(() => validateCorrectedItem({ items: [] }), undefined, "zero corrected items must reject");
  assert.throws(
    () => validateCorrectedItem({ items: [updated, validItem] }),
    undefined,
    "a correction must produce exactly 1 item, not 2"
  );
  assert.throws(
    () => validateCorrectedItem({ items: [{ ...updated, kcal: -1 }] }),
    undefined,
    "a corrected item with negative kcal must reject"
  );
});
