// Opt-in live golden-set evaluator (P2-T8, U1/U3).
// Runs ONLY when user-supplied live keys are present in the environment
// (local .env.local via your shell/host env; never committed):
//   OPENCODE_GO_API_KEY and/or OPENROUTER_API_KEY (at least one AI key)
//   TAVILY_API_KEY, FIRECRAWL_API_KEY (search keys used when applicable)
// Usage: npm run eval:golden
// Grades each fixture case against its U3 tolerance profile, prints
// per-case deltas and p50/p95 latency, and exits non-zero on any failure
// or when required keys are missing. Contains no secret values.

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { callAiStructured } from "../src/lib/ai/client.ts";
import { parseExplicitValues, applyExplicitValues } from "../src/lib/ai/explicit-values.ts";
import { buildCorrectionPrompt, buildEstimatePrompt } from "../src/lib/ai/prompts.ts";
import {
  appendNoWebResultClause,
  validateCorrectedItem,
  validateEstimatedItems,
} from "../src/lib/ai/schema.ts";
import { searchWeb } from "../src/lib/search/web-search.ts";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const fixture = JSON.parse(
  readFileSync(path.join(root, "tests/fixtures/phase2-golden-text.json"), "utf8"),
);
const cases = Array.isArray(fixture) ? fixture : fixture.cases;

const TOLERANCES = {
  exact: { kcalPct: 0, macroPct: 0, macroFloorG: 0 },
  branded: { kcalPct: 0.1, macroPct: 0.15, macroFloorG: 2 },
  generic: { kcalPct: 0.15, macroPct: 0.2, macroFloorG: 3 },
};

const defaultFoodDefaults = { meatVegDefault: "raw", riceDefault: "cooked", extraRules: "" };

function allowedFor(profile, field, referenceValue) {
  const t = TOLERANCES[profile] ?? TOLERANCES.generic;
  if (field === "kcal") return Math.abs(referenceValue) * t.kcalPct;
  const pctAllowed = Math.abs(referenceValue) * t.macroPct;
  return referenceValue < 15 ? Math.max(pctAllowed, t.macroFloorG) : pctAllowed;
}

function totalsOf(items) {
  return items.reduce(
    (acc, item) => ({
      kcal: acc.kcal + item.kcal,
      proteinG: acc.proteinG + item.proteinG,
      carbsG: acc.carbsG + item.carbsG,
      fatG: acc.fatG + item.fatG,
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
}

function grade(caseDef, items) {
  const reference = caseDef.reference ?? {};
  const totals = totalsOf(items);
  const fields = ["kcal", "proteinG", "carbsG", "fatG"].filter((f) => typeof reference[f] === "number");
  const deltas = {};
  let pass = true;
  for (const field of fields) {
    const delta = totals[field] - reference[field];
    deltas[field] = Math.round(delta * 10) / 10;
    if (Math.abs(delta) > allowedFor(caseDef.toleranceProfile, field, reference[field]) + 1e-9) {
      pass = false;
    }
  }
  return { pass, deltas };
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

async function estimateCase(caseDef) {
  const isCorrection = caseDef.category === "correction";
  const searchText = isCorrection ? `${caseDef.text} ${caseDef.correctionText}` : caseDef.text;
  const search = await searchWeb(searchText, { env: process.env, forceWebSearch: false });
  const prompt = isCorrection
    ? buildCorrectionPrompt({
        entry: caseDef.entry,
        correctionText: caseDef.correctionText,
        foodDefaults: defaultFoodDefaults,
        webContext: search.context,
      })
    : buildEstimatePrompt({
        text: caseDef.text,
        foodDefaults: defaultFoodDefaults,
        webContext: search.context,
      });
  const result = await callAiStructured(
    {
      messages: [{ role: "user", content: prompt }],
      validate: (data) => (isCorrection ? validateCorrectedItem(data) : validateEstimatedItems(data)),
    },
    { env: process.env },
  );
  let items = isCorrection
    ? [result.data]
    : applyExplicitValues(result.data, parseExplicitValues(caseDef.text), caseDef.text);
  if (search.noWebResult) items = appendNoWebResultClause(items);
  return items;
}

async function main() {
  const missing = [];
  if (!process.env.OPENCODE_GO_API_KEY && !process.env.OPENROUTER_API_KEY) {
    missing.push("OPENCODE_GO_API_KEY or OPENROUTER_API_KEY");
  }
  if (!process.env.TAVILY_API_KEY) missing.push("TAVILY_API_KEY");
  if (!process.env.FIRECRAWL_API_KEY) missing.push("FIRECRAWL_API_KEY (only needed when snippets are sparse)");
  if (missing.length > 0) {
    console.error(
      `eval:golden is opt-in and needs live keys in your local environment (U1). Missing: ${missing.join(", ")}. ` +
        "See README.md / TASKS.md. Nothing was called.",
    );
    process.exit(1);
  }

  const latencies = [];
  let failures = 0;
  for (const caseDef of cases) {
    const started = Date.now();
    try {
      const items = await estimateCase(caseDef);
      const latencyMs = Date.now() - started;
      latencies.push(latencyMs);
      const { pass, deltas } = grade(caseDef, items);
      if (!pass) failures += 1;
      console.log(
        `${pass ? "PASS" : "FAIL"} ${caseDef.id} [${caseDef.category}/${caseDef.toleranceProfile}] ` +
          `${latencyMs}ms deltas=${JSON.stringify(deltas)} items=${items.length}`,
      );
    } catch (err) {
      failures += 1;
      console.log(`FAIL ${caseDef.id} [${caseDef.category}/${caseDef.toleranceProfile}] error: ${err?.message ?? err}`);
    }
  }

  const sorted = [...latencies].sort((a, b) => a - b);
  console.log(
    `eval:golden ${failures === 0 ? "PASS" : "FAIL"} — ${cases.length - failures}/${cases.length} cases within U3 tolerances; ` +
      `p50=${percentile(sorted, 50)}ms p95=${percentile(sorted, 95)}ms`,
  );
  process.exit(failures === 0 ? 0 : 1);
}

await main();
