import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule, approx } from "./helpers.mjs";

// Phase 3 / P3-T4 & P3-T7 helpers (AC-3, AC-12, AC-15, AC-23, AC-33, AC-34; U4, U5).
// Contracts assumed (see TASKS.md "Phase 3 acceptance tests"):
// - package.json declares `barcode-detector` (WASM ponyfill backed by zxing-wasm, U4).
// - src/lib/barcode/decoder.ts imports from `barcode-detector` and NEVER relies on
//   native window.BarcodeDetector / globalThis.BarcodeDetector.
// - src/lib/barcode/lookup.ts exports normalizeBarcode, lookupBarcode, scalePer100gToItem.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const TAVILY_KEY = "test-barcode-tavily-key-003";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("AC-12/U4/P3-T7: package.json declares barcode-detector WASM ponyfill and decoder.ts never relies on native BarcodeDetector", () => {
  const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  assert.ok(
    typeof deps["barcode-detector"] === "string",
    "package.json must declare barcode-detector (WASM ponyfill backed by zxing-wasm, U4)",
  );

  const decoderPath = path.join(root, "src/lib/barcode/decoder.ts");
  assert.ok(existsSync(decoderPath), "src/lib/barcode/decoder.ts must exist (P3-T7)");
  const src = readFileSync(decoderPath, "utf8");
  assert.match(src, /barcode-detector/, "decoder.ts must import the barcode-detector WASM ponyfill");
  assert.ok(
    !/\b(window|globalThis|self)\.BarcodeDetector\b/.test(src) &&
      !/"BarcodeDetector"\s+in\s+(window|globalThis|self)/.test(src),
    "decoder.ts must never rely on Firefox-missing native BarcodeDetector (AC-12/U4)",
  );
});

test("AC-12/P3-T4: normalizeBarcode strips whitespace/hyphens and validates 8-14 digit EAN/UPC barcodes", async () => {
  const { normalizeBarcode } = await loadModule("../src/lib/barcode/lookup.ts", [
    "normalizeBarcode",
  ]);
  assert.equal(normalizeBarcode(" 93006750-24235 "), "9300675024235");
  assert.equal(normalizeBarcode("12345678"), "12345678");
  assert.throws(() => normalizeBarcode("abc12345"), undefined, "non-numeric barcode must reject");
  assert.throws(() => normalizeBarcode("12345"), undefined, "too-short barcode must reject");
  assert.throws(() => normalizeBarcode("1".repeat(20)), undefined, "too-long barcode must reject");
});

test("AC-12/AC-23/U5/P3-T4: lookupBarcode hits Open Food Facts first (kcal and kJ->kcal), uses AbortSignal, and skips Tavily on hit", async () => {
  const { lookupBarcode } = await loadModule("../src/lib/barcode/lookup.ts", [
    "lookupBarcode",
  ]);

  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    return jsonResponse({
      status: 1,
      product: {
        product_name: "Weet-Bix Original",
        brands: "Sanitarium",
        serving_quantity: 30,
        nutriments: {
          "energy-kj_100g": 1490,
          proteins_100g: 12.4,
          carbohydrates_100g: 67.0,
          fat_100g: 1.4,
        },
      },
    });
  };

  const res = await lookupBarcode("9300652011005", {
    fetchImpl,
    env: { TAVILY_API_KEY: TAVILY_KEY },
    sessionKey: "barcode-off-hit-1",
  });

  assert.equal(calls.length, 1, "OFF hit must make 1 call and skip Tavily");
  assert.ok(
    calls[0].url.startsWith("https://world.openfoodfacts.org/api/v2/product/9300652011005.json"),
    `expected Open Food Facts v2 URL, got ${calls[0].url}`,
  );
  assert.ok(calls[0].init.signal instanceof AbortSignal, "OFF request must carry an AbortSignal (U5 6s)");
  assert.equal(res.found, true);
  assert.equal(res.source, "open_food_facts");
  assert.equal(res.suggestLabelPhoto, false);
  assert.equal(res.product.name, "Weet-Bix Original");
  assert.equal(res.product.brand, "Sanitarium");
  approx(res.product.kcalPer100g, 1490 / 4.184, 0.5, "OFF energy-kj_100g must convert via kJ / 4.184 (AC-23)");
  approx(res.product.proteinPer100g, 12.4, 0.01, "OFF protein per 100g");
  approx(res.product.carbsPer100g, 67.0, 0.01, "OFF carbs per 100g");
  approx(res.product.fatPer100g, 1.4, 0.01, "OFF fat per 100g");
  assert.equal(res.product.defaultServingGrams, 30);
  assert.ok(
    typeof res.product.assumptionNote === "string" && res.product.assumptionNote.trim().length > 0,
    "barcode result must include a non-blank assumptionNote (AC-15)",
  );
});

test("AC-12/AC-33/AC-23/P3-T4: Open Food Facts miss or timeout falls back to Tavily and extracts per-100g nutrition", async () => {
  const { lookupBarcode } = await loadModule("../src/lib/barcode/lookup.ts", [
    "lookupBarcode",
  ]);

  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (String(url).includes("openfoodfacts.org")) {
      return jsonResponse({ status: 0 }, 404);
    }
    return jsonResponse({
      results: [
        {
          url: "https://www.woolworths.com.au/shop/productdetails/9310012345678",
          title: "Woolworths Macro High Protein Bar",
          content: "Nutrition per 100g: Energy 1506 kJ, Protein 33.3g, Carbohydrate 18.0g, Fat 9.5g.",
        },
      ],
    });
  };

  const res = await lookupBarcode("9310012345678", {
    fetchImpl,
    env: { TAVILY_API_KEY: TAVILY_KEY },
    sessionKey: "barcode-tavily-hit-1",
  });

  assert.equal(calls.length, 2, "OFF miss must fall back to Tavily");
  assert.ok(calls[1].url.startsWith("https://api.tavily.com/search"), "fallback must call Tavily search");
  assert.ok(calls[1].init.signal instanceof AbortSignal, "Tavily fallback must carry an AbortSignal (U5 6s)");
  assert.equal(res.found, true);
  assert.equal(res.source, "tavily");
  assert.equal(res.suggestLabelPhoto, false);
  approx(res.product.kcalPer100g, 1506 / 4.184, 1, "Tavily kJ per 100g converted via kJ / 4.184");
  approx(res.product.proteinPer100g, 33.3, 0.1, "Tavily protein per 100g");
  approx(res.product.carbsPer100g, 18.0, 0.1, "Tavily carbs per 100g");
  approx(res.product.fatPer100g, 9.5, 0.1, "Tavily fat per 100g");
  assert.match(res.product.assumptionNote, /tavily|web/i, "Tavily result must attribute source in assumptionNote");
});

test("AC-12/AC-3/AC-34/P3-T4: double miss (OFF + Tavily) returns suggestLabelPhoto: true with no invented numbers and no leaked key", async () => {
  const { lookupBarcode } = await loadModule("../src/lib/barcode/lookup.ts", [
    "lookupBarcode",
  ]);

  const fetchImpl = async (url) => {
    if (String(url).includes("openfoodfacts.org")) return jsonResponse({ status: 0 }, 404);
    return jsonResponse({ results: [] });
  };

  const res = await lookupBarcode("9300999888777", {
    fetchImpl,
    env: { TAVILY_API_KEY: TAVILY_KEY },
    sessionKey: "barcode-double-miss-1",
  });

  assert.equal(res.found, false);
  assert.equal(res.source, "none");
  assert.equal(res.product, null);
  assert.equal(res.suggestLabelPhoto, true, "double miss must prompt to photograph the nutrition label (AC-12)");
  assert.ok(typeof res.message === "string" && /label|photo/i.test(res.message));
  assert.ok(!JSON.stringify(res).includes(TAVILY_KEY), "result must never leak TAVILY_API_KEY (AC-3)");
});

test("U5/P3-T4: Tavily barcode fallback shares the 20 req/min/session soft rate limit with AI calls", async () => {
  const { consumeSessionRateLimit } = await loadModule("../src/lib/ai/client.ts", [
    "consumeSessionRateLimit",
  ]);
  const { lookupBarcode } = await loadModule("../src/lib/barcode/lookup.ts", [
    "lookupBarcode",
  ]);

  const sessionKey = "shared-rl-barcode-session";
  for (let i = 0; i < 20; i += 1) {
    consumeSessionRateLimit(sessionKey);
  }

  let tavilyCalls = 0;
  const fetchImpl = async (url) => {
    if (String(url).includes("openfoodfacts.org")) return jsonResponse({ status: 0 }, 404);
    tavilyCalls += 1;
    return jsonResponse({ results: [] });
  };

  let caught = null;
  try {
    await lookupBarcode("9300999888777", {
      fetchImpl,
      env: { TAVILY_API_KEY: TAVILY_KEY },
      sessionKey,
    });
  } catch (err) {
    caught = err;
  }

  assert.ok(caught, "21st request on shared session must be rate limited before Tavily");
  assert.equal(caught.code, "RATE_LIMITED");
  assert.equal(tavilyCalls, 0, "rate-limited barcode fallback must make zero Tavily calls");
});

test("AC-12/AC-23/P3-T7: scalePer100gToItem scales per-100g nutrition accurately by grams eaten", async () => {
  const { scalePer100gToItem } = await loadModule("../src/lib/barcode/lookup.ts", [
    "scalePer100gToItem",
  ]);
  const item = scalePer100gToItem(
    {
      name: "Weet-Bix Original",
      brand: "Sanitarium",
      barcode: "9300652011005",
      kcalPer100g: 356,
      proteinPer100g: 12.4,
      carbsPer100g: 67.0,
      fatPer100g: 1.4,
      defaultServingGrams: 30,
      assumptionNote: "Open Food Facts barcode 9300652011005",
    },
    60,
  );
  approx(item.kcal, 213.6, 0.2, "60g scaled kcal");
  approx(item.proteinG, 7.44, 0.1, "60g scaled protein");
  approx(item.carbsG, 40.2, 0.1, "60g scaled carbs");
  approx(item.fatG, 0.84, 0.1, "60g scaled fat");
  assert.equal(item.grams, 60);
  assert.equal(item.quantity, null);
  assert.equal(item.unit, null);
  assert.ok(item.assumptionNote.length > 0);
  assert.throws(() => scalePer100gToItem({ ...item, kcalPer100g: 100, proteinPer100g: 1, carbsPer100g: 1, fatPer100g: 1 }, 0));
});
