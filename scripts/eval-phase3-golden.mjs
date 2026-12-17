// Opt-in live Phase 3 golden-set evaluator (P3-T9, U3).
// Requires user-supplied Australian label/meal photos and live provider keys
// in the local environment (never committed):
//   OPENCODE_GO_API_KEY or OPENROUTER_API_KEY
//   plus a photo at each manifest `photoPath` / `photoPaths` entry.
// Usage: npm run eval:golden:phase3
// Exits with instructions and calls nothing when photos or keys are absent.
// Contains no secret values.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callAiStructured } from "../src/lib/ai/client.ts";
import { resolveAiConfig } from "../src/lib/ai/config.ts";
import { buildLabelPrompt, buildMealPhotoPrompt } from "../src/lib/ai/vision-prompts.ts";
import {
  scaleLabelToItem,
  validateLabelExtraction,
  validateMealPhotoItems,
} from "../src/lib/ai/vision-schema.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const manifest = JSON.parse(
  readFileSync(path.join(root, "tests/fixtures/phase3-golden-manifest.json"), "utf8"),
);
const cases = Array.isArray(manifest) ? manifest : manifest.cases;

const tolerances = {
  label: { kcalAbs: 1, macroAbsG: 0.1 },
  meal: { kcalPct: 0.2, macroPct: 0.25, macroFloorG: 4 },
  ...(manifest.tolerances ?? {}),
};

function photoPathsFor(caseDef) {
  if (Array.isArray(caseDef.photoPaths)) return caseDef.photoPaths;
  return caseDef.photoPath ? [caseDef.photoPath] : [];
}

function mimeFor(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".webp") return "image/webp";
  return "image/jpeg";
}

function encodedPhoto(filePath) {
  const bytes = readFileSync(path.join(root, filePath));
  return {
    mimeType: mimeFor(filePath),
    sizeBytes: bytes.length,
    dataBase64: bytes.toString("base64"),
  };
}

function gradeLabel(caseDef, result) {
  const expected = caseDef.expectedPer100g ?? {};
  const t = tolerances.label;
  const failures = [];
  const checks = [
    ["kcalPer100g", t.kcalAbs],
    ["proteinPer100g", t.macroAbsG],
    ["carbsPer100g", t.macroAbsG],
    ["fatPer100g", t.macroAbsG],
  ];
  for (const [field, allowed] of checks) {
    if (typeof expected[field] !== "number") continue;
    const actual = result[field];
    if (typeof actual !== "number" || Math.abs(actual - expected[field]) > allowed) {
      failures.push(`${field}: expected ${expected[field]} ±${allowed}, got ${actual}`);
    }
  }
  return failures;
}

function gradeMeal(caseDef, items) {
  const ref = caseDef.reference ?? {};
  const t = tolerances.meal;
  const totals = items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + item.kcal,
      proteinG: acc.proteinG + item.proteinG,
      carbsG: acc.carbsG + item.carbsG,
      fatG: acc.fatG + item.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  const failures = [];
  for (const field of ["kcal", "proteinG", "carbsG", "fatG"]) {
    if (typeof ref[field] !== "number") continue;
    const allowed =
      field === "kcal"
        ? Math.abs(ref[field]) * t.kcalPct
        : ref[field] < 15
          ? Math.max(Math.abs(ref[field]) * t.macroPct, t.macroFloorG)
          : Math.abs(ref[field]) * t.macroPct;
    const delta = totals[field] - ref[field];
    if (Math.abs(delta) > allowed) {
      failures.push(`${field}: expected ${ref[field]} ±${Math.round(allowed * 10) / 10}, got ${totals[field]}`);
    }
  }
  return failures;
}

async function main() {
  if (!process.env.OPENCODE_GO_API_KEY && !process.env.OPENROUTER_API_KEY) {
    console.error(
      "eval:golden:phase3 is opt-in and needs live AI keys (U1) in your local environment. " +
        "Set OPENCODE_GO_API_KEY and/or OPENROUTER_API_KEY in .env.local (never committed), " +
        "add the Australian label/meal photos listed in tests/fixtures/phase3-golden-manifest.json, " +
        "then run npm run eval:golden:phase3 again. Nothing was called.",
    );
    process.exit(1);
  }

  const missingPhotos = [];
  for (const caseDef of cases) {
    for (const rel of photoPathsFor(caseDef)) {
      if (!existsSync(path.join(root, rel))) missingPhotos.push(rel);
    }
  }
  if (missingPhotos.length > 0) {
    console.error(
      `eval:golden:phase3 needs user-supplied photos (never committed): ${missingPhotos.join(", ")}. ` +
        "Add them locally and retry. Nothing was called.",
    );
    process.exit(1);
  }

  const config = resolveAiConfig(process.env);
  const timeoutMs = config.visionTimeoutMs ?? 20000;
  let failures = 0;
  for (const caseDef of cases) {
    const started = Date.now();
    try {
      const photos = photoPathsFor(caseDef).map(encodedPhoto);
      const foods = { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" };
      const prompt =
        caseDef.category === "label"
          ? buildLabelPrompt({ gramsEaten: 100, note: caseDef.note ?? "" })
          : buildMealPhotoPrompt({
              note: caseDef.note ?? "",
              photoCount: photos.length,
              foodDefaults: foods,
            });
      const result = await callAiStructured(
        {
          messages: [
            {
              role: "user",
              content: [
                { type: "text", text: prompt },
                ...photos.map((p) => ({
                  type: "image_url",
                  image_url: { url: `data:${p.mimeType};base64,${p.dataBase64}` },
                })),
              ],
            },
          ],
          validate: (data) =>
            caseDef.category === "label"
              ? validateLabelExtraction(data)
              : validateMealPhotoItems(data),
        },
        { env: process.env, timeoutMs },
      );
      let problems = [];
      if (caseDef.category === "label") {
        const scaled = scaleLabelToItem(result.data, 100);
        problems = gradeLabel(caseDef, {
          kcalPer100g: result.data.kcalPer100g,
          proteinPer100g: result.data.proteinPer100g,
          carbsPer100g: result.data.carbsPer100g,
          fatPer100g: result.data.fatPer100g,
        });
        void scaled;
      } else {
        problems = gradeMeal(caseDef, result.data);
      }
      if (problems.length > 0) failures += 1;
      console.log(
        `${problems.length === 0 ? "PASS" : "FAIL"} ${caseDef.id} [${caseDef.category}/${caseDef.toleranceProfile}] ${Date.now() - started}ms` +
          (problems.length > 0 ? ` — ${problems.join("; ")}` : ""),
      );
    } catch (err) {
      failures += 1;
      console.log(`FAIL ${caseDef.id} [${caseDef.category}/${caseDef.toleranceProfile}] error: ${err?.message ?? err}`);
    }
  }
  console.log(
    `eval:golden:phase3 ${failures === 0 ? "PASS" : "FAIL"} — ${cases.length - failures}/${cases.length} cases within U3 tolerances.`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

await main();
