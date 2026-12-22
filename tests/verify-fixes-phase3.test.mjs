import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule, approx } from "./helpers.mjs";

// Regression coverage for the Phase 3 `/fix` batch (verify-f90382a):
// server-side decoded byte budgets, unreadable label fields (including kJ
// energy flags), non-invention in Pantry persistence, Tavily "Carbs" parsing,
// and live camera barcode scanning wiring.

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

test("AC-11/AC-34/U5: validatePhotoRequest rejects over-cap decoded base64 even when sizeBytes is spoofed small", async () => {
  const { validatePhotoRequest } = await loadModule("../src/lib/ai/vision-schema.ts", [
    "validatePhotoRequest",
  ]);
  const oversizedBase64 = Buffer.alloc(1_100_000, 7).toString("base64");
  assert.throws(
    () =>
      validatePhotoRequest({
        mode: "meal",
        photos: [{ mimeType: "image/jpeg", dataBase64: oversizedBase64, sizeBytes: 100 }],
      }),
    undefined,
    "decoded photo bytes over 1 MB must reject (U5)",
  );

  const smallBase64 = Buffer.from("tiny-photo").toString("base64");
  const ok = validatePhotoRequest({
    mode: "meal",
    photos: [{ mimeType: "image/jpeg", dataBase64: smallBase64, sizeBytes: 100 }],
  });
  assert.ok(ok.photos[0].sizeBytes >= Buffer.from("tiny-photo").length);
});

test("AC-13/AC-34/U5: transcribeAudio rejects over-cap decoded audio before any provider call even with spoofed sizeBytes", async () => {
  const { transcribeAudio, AUDIO_MAX_BYTES } = await loadModule("../src/lib/ai/transcribe.ts", [
    "transcribeAudio",
    "validateAudioUpload",
  ]);
  assert.equal(AUDIO_MAX_BYTES, 3_670_016);
  const oversizedBase64 = Buffer.alloc(AUDIO_MAX_BYTES + 100, 9).toString("base64");
  let calls = 0;
  let caught = null;
  try {
    await transcribeAudio(
      {
        audioBase64: oversizedBase64,
        mimeType: "audio/webm",
        sizeBytes: 100,
        durationSeconds: 5,
      },
      {
        fetchImpl: async () => {
          calls += 1;
          return jsonResponse({ choices: [{ message: { content: "should not run" } }] });
        },
        env: { OPENROUTER_API_KEY: "test-voice-fix-key" },
        sessionKey: "voice-overcap-spoof",
      },
    );
  } catch (err) {
    caught = err;
  }
  assert.ok(caught, "over-cap decoded audio must reject");
  assert.equal(calls, 0, "over-cap audio must not reach the transcription provider");
});

test("AC-11/AC-34/P3-AC-2: scaleLabelToItem flags energyKjPer100g as kcal and nulls unreadable numeric guesses", async () => {
  const { validateLabelExtraction, scaleLabelToItem } = await loadModule(
    "../src/lib/ai/vision-schema.ts",
    ["validateLabelExtraction", "scaleLabelToItem"],
  );

  const energyFlagged = validateLabelExtraction({
    name: "kJ-only label",
    brand: null,
    energyKjPer100g: 1500,
    kcalPer100g: null,
    proteinPer100g: 10,
    carbsPer100g: 20,
    fatPer100g: 5,
    defaultServingGrams: 100,
    assumptionNote: "energy row low confidence",
    unreadableFields: ["energyKjPer100g"],
    lowConfidenceFields: [],
  });
  const energyScaled = scaleLabelToItem(energyFlagged, 50);
  assert.equal(energyScaled.item.kcal, null, "unreadable energy must not scale a kJ-derived guess");
  assert.equal(energyScaled.pantryCandidate.kcalPer100g, null);
  assert.equal(energyScaled.hasMissingRequiredValues, true);
  assert.ok(
    energyScaled.flaggedFields.includes("kcal"),
    `energyKjPer100g flag must surface as kcal, got ${JSON.stringify(energyScaled.flaggedFields)}`,
  );

  const guessFlagged = validateLabelExtraction({
    name: "guessed protein label",
    brand: null,
    energyKjPer100g: 800,
    kcalPer100g: null,
    proteinPer100g: 10,
    carbsPer100g: 20,
    fatPer100g: 5,
    defaultServingGrams: 100,
    assumptionNote: "protein unreadable but numeric guess supplied",
    unreadableFields: ["proteinPer100g"],
    lowConfidenceFields: [],
  });
  const guessScaled = scaleLabelToItem(guessFlagged, 50);
  assert.equal(guessScaled.item.proteinG, null, "unreadable field must null even a numeric guess");
  assert.equal(guessScaled.pantryCandidate.proteinPer100g, null);
  assert.equal(guessScaled.hasMissingRequiredValues, true);
  assert.ok(guessScaled.flaggedFields.includes("proteinG"));
});

test("AC-11/AC-22/AC-23/P3-AC-3: savePantryItem rejects null macros instead of inventing 0g", async () => {
  const store = await loadModule("../src/lib/store.ts", ["savePantryItem"]);
  await assert.rejects(
    () =>
      store.savePantryItem({
        name: "Null macro probe",
        kcalPer100g: 100,
        proteinPer100g: null,
        carbsPer100g: 5,
        fatPer100g: 1,
        defaultServingGrams: 100,
      }),
    undefined,
    "null proteinPer100g must reject rather than coerce to 0",
  );
  await assert.rejects(
    () =>
      store.savePantryItem({
        name: "Null kcal probe",
        kcalPer100g: null,
        proteinPer100g: 5,
        carbsPer100g: 5,
        fatPer100g: 1,
        defaultServingGrams: 100,
      }),
    undefined,
    "null kcalPer100g must reject",
  );
});

test("AC-12/AC-33/P3-AC-4: Tavily barcode fallback parses abbreviated 'Carbs' snippets", async () => {
  const { lookupBarcode } = await loadModule("../src/lib/barcode/lookup.ts", ["lookupBarcode"]);
  const fetchImpl = async (url) => {
    if (String(url).includes("openfoodfacts.org")) return jsonResponse({ status: 0 }, 404);
    return jsonResponse({
      results: [
        {
          title: "AU Carbs Probe",
          content: "Per 100g: Energy 1500 kJ, Protein 20g, Carbs 45g, Fat 8g",
        },
      ],
    });
  };
  const res = await lookupBarcode("9310012345678", {
    fetchImpl,
    env: { TAVILY_API_KEY: "test-tavily-carbs-key" },
    sessionKey: "barcode-carbs-abbrev-1",
  });
  assert.equal(res.found, true);
  assert.equal(res.source, "tavily");
  approx(res.product.kcalPer100g, 1500 / 4.184, 0.5, "kJ converted to kcal");
  assert.equal(res.product.proteinPer100g, 20);
  assert.equal(res.product.carbsPer100g, 45);
  assert.equal(res.product.fatPer100g, 8);
});

test("AC-12/P3-T7/P3-AC-8: Barcode scanner wires live camera scanning with a video stream and keeps manual/upload fallbacks", () => {
  const dashboard = readFileSync(path.join(root, "src/app/Dashboard.tsx"), "utf8");
  assert.match(
    dashboard,
    /getUserMedia\(\s*\{[\s\S]{0,160}video:/,
    "Barcode scanner must request a live camera video stream (AC-12)",
  );
  assert.match(dashboard, /facingMode/, "camera stream should prefer the rear camera");
  assert.match(dashboard, /<video[\s\S]{0,200}ref=\{barcodeVideoRef\}/, "scanner panel must render a <video> preview");
  assert.match(
    dashboard,
    /detectFirstBarcodeFromImage\(video\)/,
    "live scan loop must decode frames through the WASM decoder",
  );
  assert.match(dashboard, /Start camera scan/, "scanner panel must offer a camera scan control");
  assert.match(dashboard, /Barcode number/, "manual barcode entry fallback must remain");
  assert.match(dashboard, /Upload barcode image/, "still-image upload fallback must remain");
});
