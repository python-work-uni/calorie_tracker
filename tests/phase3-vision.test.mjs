import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule, approx } from "./helpers.mjs";

// Phase 3 / P3-T1 & P3-T2 helpers (AC-3, AC-5, AC-11, AC-14, AC-15, AC-16, AC-23, AC-34; U3, U5).
// Contracts assumed (see TASKS.md "Phase 3 acceptance tests"):
// - src/lib/ai/config.ts resolveAiConfig adds visionTimeoutMs: 20000 (keeps timeoutMs: 100000).
// - src/lib/ai/client.ts callAiStructured honors deps.timeoutMs override and multimodal messages,
//   and exports consumeSessionRateLimit(sessionKey) shared across Phase 2 & Phase 3 routes.
// - src/lib/ai/vision-prompts.ts exports buildLabelPrompt and buildMealPhotoPrompt.
// - src/lib/ai/vision-schema.ts exports validatePhotoRequest, validateLabelExtraction,
//   scaleLabelToItem, validateMealPhotoItems.
// - src/lib/media/image-compress.ts exports PHOTO_MAX_COUNT, PHOTO_MAX_LONG_EDGE,
//   PHOTO_MAX_BYTES, PHOTO_MAX_TOTAL_BYTES, computeResizeDimensions, validatePhotoBatchBudget.

const PRIMARY_KEY = "test-vision-primary-key-001";
const FALLBACK_KEY = "test-vision-fallback-key-002";
const envWithKeys = {
  OPENCODE_GO_API_KEY: PRIMARY_KEY,
  OPENROUTER_API_KEY: FALLBACK_KEY,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function openAiBody(payload) {
  return {
    choices: [{ message: { content: JSON.stringify(payload) } }],
  };
}

const sampleBase64 = Buffer.from("fake-jpeg-bytes").toString("base64");

const validMealPayload = {
  items: [
    {
      name: "grilled salmon fillet",
      kcal: 360,
      proteinG: 34,
      carbsG: 0,
      fatG: 24,
      grams: 180,
      assumptionNote: "estimated cooked Atlantic salmon from meal photo",
    },
  ],
};

const multimodalMessages = [
  {
    role: "user",
    content: [
      { type: "text", text: "Estimate this meal" },
      { type: "image_url", image_url: { url: `data:image/jpeg;base64,${sampleBase64}` } },
    ],
  },
];

test("AC-5/U5/P3-T1: resolveAiConfig exposes visionTimeoutMs = 20000 alongside 100000 text timeout with no key leakage", async () => {
  const { resolveAiConfig } = await loadModule("../src/lib/ai/config.ts", [
    "resolveAiConfig",
  ]);
  const cfg = resolveAiConfig(envWithKeys, undefined);
  assert.equal(cfg.timeoutMs, 100000, "Phase 2 text timeout is 100000 ms");
  assert.equal(cfg.visionTimeoutMs, 20000, "U5 vision timeout per attempt must be 20000 ms");
  const serialized = JSON.stringify(cfg);
  assert.ok(!serialized.includes(PRIMARY_KEY), "config must not expose primary key (AC-3)");
  assert.ok(!serialized.includes(FALLBACK_KEY), "config must not expose fallback key (AC-3)");
});

test("AC-5/AC-34/U5/P3-T1: callAiStructured honors deps.timeoutMs override for multimodal vision calls and retries once on fallback", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
    "consumeSessionRateLimit",
  ]);

  const calls = [];
  let primaryAborted = false;
  const fetchImpl = (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url: String(url), body });
    if (calls.length === 1) {
      return new Promise((resolve, reject) => {
        init.signal.addEventListener("abort", () => {
          primaryAborted = true;
          const err = new Error("aborted by timeout");
          err.name = "AbortError";
          reject(err);
        });
        // Resolve after 150ms if abort did not fire so a missing override fails fast.
        setTimeout(() => resolve(jsonResponse(openAiBody(validMealPayload))), 150);
      });
    }
    return Promise.resolve(jsonResponse(openAiBody(validMealPayload)));
  };

  const result = await callAiStructured(
    { messages: multimodalMessages },
    { fetchImpl, env: envWithKeys, sessionKey: "vision-timeout-1", timeoutMs: 30 },
  );

  assert.equal(primaryAborted, true, "callAiStructured must honor deps.timeoutMs override for vision calls");
  assert.equal(calls.length, 2, "primary vision timeout must trigger exactly 1 OpenRouter fallback retry");
  assert.ok(calls[0].url.startsWith("https://opencode.ai/zen/go/v1"));
  assert.ok(calls[1].url.startsWith("https://openrouter.ai/api/v1"));
  assert.ok(Array.isArray(calls[0].body.messages[0].content), "multimodal image blocks must pass through unchanged");
  assert.equal(result.fallbackUsed, true);
  assert.deepEqual(result.data, validMealPayload);
});

test("AC-3/AC-34/P3-T1: vision terminal failure rejects with AI_PROVIDER_FAILED and leaks no API keys", async () => {
  const { callAiStructured } = await loadModule("../src/lib/ai/client.ts", [
    "callAiStructured",
    "consumeSessionRateLimit",
  ]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return jsonResponse({ error: "vision upstream down" }, 503);
  };
  let caught = null;
  try {
    await callAiStructured(
      { messages: multimodalMessages },
      { fetchImpl, env: envWithKeys, sessionKey: "vision-fail-1", timeoutMs: 20000 },
    );
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "both vision providers failing must reject");
  assert.equal(calls.length, 2);
  assert.equal(caught.code, "AI_PROVIDER_FAILED");
  const serialized = `${caught.message} ${JSON.stringify(caught)}`;
  assert.ok(!serialized.includes(PRIMARY_KEY), "vision error must not leak primary key (AC-3)");
  assert.ok(!serialized.includes(FALLBACK_KEY), "vision error must not leak fallback key (AC-3)");
});

test("AC-11/AC-23/AC-34/P3-T1: buildLabelPrompt states Australia, per-100g kJ/4.184 rule, grams eaten, and null/flagging without invention", async () => {
  const { buildLabelPrompt } = await loadModule("../src/lib/ai/vision-prompts.ts", [
    "buildLabelPrompt",
  ]);
  const prompt = buildLabelPrompt({ gramsEaten: 65, note: "Greek yoghurt tub" });
  assert.equal(typeof prompt, "string");
  assert.match(prompt, /Australia/i, "label prompt must state Australia");
  assert.match(prompt, /100\s*g/i, "label prompt must ask for per-100g nutrition");
  assert.ok(prompt.includes("4.184"), "label prompt must state kJ / 4.184 conversion rule (AC-11/AC-23)");
  assert.ok(prompt.includes("65"), "label prompt must carry grams eaten");
  assert.ok(prompt.includes("Greek yoghurt tub"), "label prompt must carry optional note verbatim");
  assert.match(prompt, /null|unreadable/i, "label prompt must instruct returning null and flagging unreadable fields");
  assert.match(prompt, /never\s+invent|do\s+not\s+invent|do\s+not\s+guess/i, "label prompt must forbid inventing missing values (AC-34)");
});

test("AC-11/AC-16/AC-23/P3-T1: buildMealPhotoPrompt injects Australia, metric nutrients, My Food Defaults (both directions), extraRules, and note", async () => {
  const { buildMealPhotoPrompt } = await loadModule("../src/lib/ai/vision-prompts.ts", [
    "buildMealPhotoPrompt",
  ]);
  const prompt = buildMealPhotoPrompt({
    note: "ate half the sauce",
    photoCount: 2,
    foodDefaults: {
      meatVegDefault: "raw",
      riceDefault: "cooked",
      extraRules: "no butter on vegetables",
    },
  });
  assert.match(prompt, /Australia/i);
  assert.ok(prompt.includes("4.184"));
  assert.match(prompt, /kcal/i);
  assert.match(prompt, /protein/i);
  assert.match(prompt, /carbs/i);
  assert.match(prompt, /fat/i);
  assert.match(prompt, /meat[\s\S]{0,80}raw/i, "meal photo prompt must inject meat/veg raw default (AC-16)");
  assert.match(prompt, /rice[\s\S]{0,80}cooked/i, "meal photo prompt must inject rice cooked default (AC-16)");
  assert.ok(prompt.includes("no butter on vegetables"), "meal photo prompt must inject extraRules verbatim");
  assert.ok(prompt.includes("ate half the sauce"), "meal photo prompt must inject user note verbatim");
  assert.ok(prompt.includes("2"), "meal photo prompt should reflect multi-photo count");

  const flipped = buildMealPhotoPrompt({
    note: "",
    photoCount: 1,
    foodDefaults: { meatVegDefault: "cooked", riceDefault: "raw", extraRules: "" },
  });
  assert.match(flipped, /meat[\s\S]{0,80}cooked/i, "flipped meat/veg default must reach meal photo prompt");
  assert.match(flipped, /rice[\s\S]{0,80}raw/i, "flipped rice default must reach meal photo prompt");
});

test("AC-11/U5/P3-T1: validatePhotoRequest enforces U5 limits (1-4 photos, MIME, <=1 MB each, <=3.5 MB total, note <=1000 chars, label grams)", async () => {
  const { validatePhotoRequest } = await loadModule("../src/lib/ai/vision-schema.ts", [
    "validatePhotoRequest",
  ]);

  const goodPhoto = { mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 500_000 };
  const validLabel = validatePhotoRequest({
    mode: "label",
    photos: [goodPhoto],
    gramsEaten: 75,
    note: "Woolworths yoghurt",
  });
  assert.equal(validLabel.mode, "label");
  assert.equal(validLabel.gramsEaten, 75);
  assert.equal(validLabel.photos.length, 1);

  const validMeal = validatePhotoRequest({
    mode: "meal",
    photos: [goodPhoto, { mimeType: "image/png", dataBase64: sampleBase64, sizeBytes: 600_000 }],
    note: "dinner plate + side bowl",
  });
  assert.equal(validMeal.mode, "meal");
  assert.equal(validMeal.photos.length, 2);

  const rejections = [
    [{ mode: "meal", photos: [] }, "zero photos"],
    [
      {
        mode: "meal",
        photos: Array.from({ length: 5 }, () => goodPhoto),
      },
      "5 photos exceeds U5 max of 4",
    ],
    [
      {
        mode: "meal",
        photos: [{ mimeType: "image/gif", dataBase64: sampleBase64, sizeBytes: 1000 }],
      },
      "unsupported MIME image/gif",
    ],
    [
      {
        mode: "meal",
        photos: [{ mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 1_048_577 }],
      },
      "single photo over 1 MB (U5)",
    ],
    [
      {
        mode: "meal",
        photos: [
          { mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 1_000_000 },
          { mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 1_000_000 },
          { mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 1_000_000 },
          { mimeType: "image/jpeg", dataBase64: sampleBase64, sizeBytes: 700_000 },
        ],
      },
      "total payload over 3.5 MB (U5)",
    ],
    [
      { mode: "meal", photos: [goodPhoto], note: "x".repeat(1001) },
      "note over 1000 chars (U5)",
    ],
    [
      { mode: "label", photos: [goodPhoto], gramsEaten: 0 },
      "non-positive gramsEaten in label mode",
    ],
    [
      { mode: "label", photos: [goodPhoto] },
      "missing gramsEaten in label mode",
    ],
  ];

  for (const [payload, label] of rejections) {
    assert.throws(() => validatePhotoRequest(payload), undefined, `must reject: ${label}`);
  }
});

test("AC-11/AC-23/AC-34/U3/P3-T1: label extraction converts kJ/4.184, scales by grams, preserves pantryCandidate, and flags null/unreadable fields without invention", async () => {
  const { validateLabelExtraction, scaleLabelToItem } = await loadModule(
    "../src/lib/ai/vision-schema.ts",
    ["validateLabelExtraction", "scaleLabelToItem"],
  );

  // Australian label giving kJ per 100g only (no kcal): 1673.6 kJ / 4.184 = 400 kcal/100g.
  const extracted = validateLabelExtraction({
    name: "YoPRO High Protein Yoghurt",
    brand: "Danone",
    energyKjPer100g: 1673.6,
    kcalPer100g: null,
    proteinPer100g: 9.4,
    carbsPer100g: 3.6,
    fatPer100g: 0.2,
    defaultServingGrams: 160,
    assumptionNote: "read from Australian Nutrition Information Panel; energy converted kJ / 4.184",
    unreadableFields: [],
    lowConfidenceFields: [],
  });
  approx(extracted.kcalPer100g, 400, 1, "U3 label kJ->kcal conversion within +/-1 kcal");

  const scaled = scaleLabelToItem(extracted, 50);
  approx(scaled.item.kcal, 200, 1, "50g of 400 kcal/100g -> 200 kcal");
  approx(scaled.item.proteinG, 4.7, 0.1, "50g of 9.4g/100g -> 4.7g protein");
  approx(scaled.item.carbsG, 1.8, 0.1, "50g of 3.6g/100g -> 1.8g carbs");
  approx(scaled.item.fatG, 0.1, 0.1, "50g of 0.2g/100g -> 0.1g fat");
  assert.equal(scaled.item.grams, 50);
  assert.equal(scaled.hasMissingRequiredValues, false);
  assert.deepEqual(scaled.flaggedFields, []);
  assert.ok(scaled.pantryCandidate, "scaled label must carry per-100g pantryCandidate for Save to Favorites/Pantry");
  approx(scaled.pantryCandidate.kcalPer100g, 400, 1, "pantryCandidate kcalPer100g");
  assert.equal(scaled.pantryCandidate.defaultServingGrams, 160);

  // Unreadable protein field must remain null (never invented as 0 or guessed) and be named in flaggedFields (AC-34).
  const unreadable = validateLabelExtraction({
    name: "Blurry Cereal Box",
    brand: null,
    energyKjPer100g: 1500,
    kcalPer100g: null,
    proteinPer100g: null,
    carbsPer100g: 68.0,
    fatPer100g: 4.0,
    defaultServingGrams: 45,
    assumptionNote: "protein row glared out on label photo",
    unreadableFields: ["proteinPer100g"],
    lowConfidenceFields: ["fatPer100g"],
  });
  const scaledUnreadable = scaleLabelToItem(unreadable, 45);
  assert.equal(scaledUnreadable.item.proteinG, null, "unreadable field must stay null, never invented (AC-34)");
  assert.equal(scaledUnreadable.hasMissingRequiredValues, true, "missing required nutrient must flag hasMissingRequiredValues");
  assert.ok(
    scaledUnreadable.flaggedFields.some((f) => /protein/i.test(f)),
    `flaggedFields must name unreadable protein field, got ${JSON.stringify(scaledUnreadable.flaggedFields)}`,
  );
  assert.ok(
    scaledUnreadable.flaggedFields.some((f) => /fat/i.test(f)),
    `flaggedFields must name low-confidence fat field, got ${JSON.stringify(scaledUnreadable.flaggedFields)}`,
  );
});

test("AC-11/AC-15/U5/P3-T1: validateMealPhotoItems accepts 1..20 metric items and rejects invalid payloads", async () => {
  const { validateMealPhotoItems } = await loadModule("../src/lib/ai/vision-schema.ts", [
    "validateMealPhotoItems",
  ]);
  const ok = validateMealPhotoItems(validMealPayload);
  assert.equal(ok.length, 1);
  assert.equal(ok[0].name, "grilled salmon fillet");
  assert.throws(() => validateMealPhotoItems({ items: [] }), undefined, "zero items must reject");
  assert.throws(
    () =>
      validateMealPhotoItems({
        items: [{ ...validMealPayload.items[0], assumptionNote: "" }],
      }),
    undefined,
    "blank assumptionNote must reject (AC-15)",
  );
});

test("AC-11/U5/P3-T2: image-compress helpers enforce <=1600px long edge without upscaling and enforce U5 batch byte budgets", async () => {
  const mod = await loadModule("../src/lib/media/image-compress.ts", [
    "computeResizeDimensions",
    "validatePhotoBatchBudget",
  ]);
  assert.equal(mod.PHOTO_MAX_COUNT, 4);
  assert.equal(mod.PHOTO_MAX_LONG_EDGE, 1600);
  assert.equal(mod.PHOTO_MAX_BYTES, 1_048_576);
  assert.equal(mod.PHOTO_MAX_TOTAL_BYTES, 3_670_016);

  assert.deepEqual(mod.computeResizeDimensions(4000, 3000), { width: 1600, height: 1200 });
  assert.deepEqual(mod.computeResizeDimensions(1200, 2400), { width: 800, height: 1600 });
  assert.deepEqual(mod.computeResizeDimensions(800, 600), { width: 800, height: 600 }, "must not upscale small images");

  assert.equal(mod.validatePhotoBatchBudget([500_000, 700_000]).ok, true);
  assert.equal(mod.validatePhotoBatchBudget([]).ok, false, "zero photos invalid");
  assert.equal(mod.validatePhotoBatchBudget([100, 100, 100, 100, 100]).ok, false, "5 photos exceeds max 4");
  assert.equal(mod.validatePhotoBatchBudget([1_048_577]).ok, false, "single photo >1 MB invalid");
  assert.equal(
    mod.validatePhotoBatchBudget([1_000_000, 1_000_000, 1_000_000, 700_000]).ok,
    false,
    "combined batch >3.5 MB invalid",
  );
});
