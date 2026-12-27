import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadModule } from "./helpers.mjs";

// Phase 2 / P2-T4, P2-T5, P2-T8 support (AC-2, AC-3, AC-5, AC-16, AC-20).
// Behavioural route/UI coverage lives in e2e/phase2.spec.ts; this file covers
// the store shape, migration files, route files, and golden-set fixture,
// which are checkable from disk (same pattern as tests/stack.test.mjs).

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

test("AC-5/P2-T5: AppSettings carries non-secret aiSettings with unset defaults, and updates persist in the store", async () => {
  const store = await loadModule("../src/lib/store.ts", [
    "getSettings",
    "updateSettings",
  ]);
  const initial = (await store.getSettings()).aiSettings;
  assert.ok(initial && typeof initial === "object", "settings must include an aiSettings object (P2-T5)");
  assert.equal(initial.primaryProvider, null, "unset primaryProvider default is null (resolver falls back to opencode_go)");

  await store.updateSettings({
    aiSettings: {
      primaryProvider: "openrouter",
      opencodeGoModel: "settings-primary-model",
      openrouterModel: "settings-fallback-model",
    },
  });
  const saved = (await store.getSettings()).aiSettings;
  assert.equal(saved.primaryProvider, "openrouter");
  assert.equal(saved.opencodeGoModel, "settings-primary-model");
  assert.equal(saved.openrouterModel, "settings-fallback-model");
  assert.ok(
    !JSON.stringify(saved).includes("test-key"),
    "aiSettings must hold provider/model names only, never API keys (AC-3)"
  );
});

test("P2-T5: Phase 2 migration adds ai_settings jsonb to public.settings and the down migration drops it", () => {
  const upPath = path.join(root, "supabase/migrations/0002_phase2_up.sql");
  const downPath = path.join(root, "supabase/migrations/0002_phase2_down.sql");
  assert.ok(existsSync(upPath), "supabase/migrations/0002_phase2_up.sql must exist (P2-T5)");
  assert.ok(existsSync(downPath), "supabase/migrations/0002_phase2_down.sql must exist (P2-T5)");
  const up = readFileSync(upPath, "utf8");
  assert.match(up, /ai_settings\s+jsonb/i, "up migration must add ai_settings jsonb");
  assert.match(up, /settings/i, "up migration must alter the settings table");
  const down = readFileSync(downPath, "utf8");
  assert.match(down, /drop column[^;]*ai_settings/i, "down migration must drop the ai_settings column");
});

test("AC-34/P2-T4: AI route handlers exist as POST handlers with maxDuration = 220 and session validation", () => {
  const estimatePath = path.join(root, "src/app/api/ai/estimate/route.ts");
  const correctPath = path.join(root, "src/app/api/ai/correct/route.ts");
  assert.ok(existsSync(estimatePath), "src/app/api/ai/estimate/route.ts must exist (P2-T4)");
  assert.ok(existsSync(correctPath), "src/app/api/ai/correct/route.ts must exist (P2-T4)");
  for (const [label, file] of [
    ["estimate", readFileSync(estimatePath, "utf8")],
    ["correct", readFileSync(correctPath, "utf8")],
  ]) {
    assert.match(file, /export\s+const\s+maxDuration\s*=\s*220/, `${label} route must export maxDuration = 220 (U5)`);
    assert.match(file, /export\s+async\s+function\s+POST/, `${label} route must export an async POST handler`);
    assert.match(file, /validateSession/, `${label} route must validate the server-side session (AC-2)`);
  }
});

test("AC-9/AC-33/P2-T8: golden-set fixture holds 8-10 structural cases covering explicit, branded, generic, and correction categories", () => {
  const fixturePath = path.join(root, "tests/fixtures/phase2-golden-text.json");
  assert.ok(existsSync(fixturePath), "tests/fixtures/phase2-golden-text.json must exist (P2-T8)");
  const parsed = JSON.parse(readFileSync(fixturePath, "utf8"));
  const cases = Array.isArray(parsed) ? parsed : parsed.cases;
  assert.ok(Array.isArray(cases), "fixture must be an array or an object with a cases array");
  assert.ok(
    cases.length >= 8 && cases.length <= 10,
    `golden set must hold 8-10 cases, found ${cases.length}`
  );

  const ids = new Set();
  for (const c of cases) {
    assert.ok(typeof c.id === "string" && c.id.length > 0, "every case needs a non-empty id");
    assert.ok(!ids.has(c.id), `duplicate golden case id: ${c.id}`);
    ids.add(c.id);
    assert.ok(typeof c.text === "string" && c.text.trim().length > 0, `case ${c.id} needs non-empty text`);
    assert.ok(
      ["explicit", "branded", "generic", "correction"].includes(c.category),
      `case ${c.id} category must be explicit|branded|generic|correction, got ${c.category}`
    );
    assert.ok(
      ["exact", "branded", "generic"].includes(c.toleranceProfile),
      `case ${c.id} toleranceProfile must be exact|branded|generic (U3), got ${c.toleranceProfile}`
    );
    if (c.category === "explicit") assert.equal(c.toleranceProfile, "exact", `explicit case ${c.id} must use exact tolerance (U3)`);
    if (c.category === "branded") assert.equal(c.toleranceProfile, "branded", `branded case ${c.id} must use branded tolerance (U3)`);
    if (c.category === "generic") assert.equal(c.toleranceProfile, "generic", `generic case ${c.id} must use generic tolerance (U3)`);
  }

  assert.ok(cases.some((c) => c.category === "explicit"), "fixture needs at least one explicit-values case");
  assert.ok(cases.some((c) => c.category === "branded"), "fixture needs at least one branded AU case");
  assert.ok(cases.some((c) => c.category === "generic"), "fixture needs at least one generic whole-food case");
  const correction = cases.find((c) => c.category === "correction");
  assert.ok(correction, "fixture needs at least one natural-language correction case");
  assert.ok(
    typeof correction.correctionText === "string" && correction.correctionText.trim().length > 0,
    "correction case needs a non-empty correctionText"
  );

  const allText = cases.map((c) => c.text).join("\n");
  assert.match(allText, /woolworths|coles|aldi/i, "fixture needs a Woolworths/Coles/Aldi packaged case");
  assert.match(
    allText,
    /guzman|grill'd|nando|mcdonald|kfc|subway|hungry jack|zambrero|domino|roll'd|oporto|boost/i,
    "fixture needs an Australian takeaway/restaurant chain case"
  );
  assert.match(allText, /\d+\s*kcal/i, "fixture needs an explicit kcal case");
  assert.ok(
    cases.some((c) => !/\d+\s*g\b/i.test(c.text)),
    "fixture needs at least one gram-less case (e.g. 2 eggs)"
  );
});

test("AC-3/P2-T8: opt-in live evaluator script exists, is wired to npm run eval:golden, and contains no secret values", () => {
  const scriptPath = path.join(root, "scripts/eval-phase2-golden.mjs");
  assert.ok(existsSync(scriptPath), "scripts/eval-phase2-golden.mjs must exist (P2-T8)");
  const script = readFileSync(scriptPath, "utf8");
  assert.ok(!/sk-[A-Za-z0-9_-]{16,}/.test(script), "evaluator script must not contain an API-key-shaped secret");
  const pkg = JSON.parse(readRel("package.json"));
  assert.ok(
    typeof pkg.scripts?.["eval:golden"] === "string" && pkg.scripts["eval:golden"].includes("eval-phase2-golden"),
    'package.json must wire "eval:golden" to scripts/eval-phase2-golden.mjs (P2-T8)'
  );
});
