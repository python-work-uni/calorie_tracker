import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 10 / P10-T4.
// Covers P10-AC-5 (final measurements, docs and validation evidence) plus the
// baseline dependency/migration/script guard:
// - TASKS.md records the Phase 10 implementation validation section with the
//   before/after initial JS measurement (576 KB -> <= 476 KB), lazy barcode
//   chunk evidence, render-isolation evidence for composer/voice timer/split
//   memoized sections, and Phase 6-10 validation/perf/server-render/query
//   evidence, commands and README/RELEASE_CHECKLIST updates.
// - README.md gains Phase 10 notes and RELEASE_CHECKLIST.md references the
//   Phase 10 checks.
// - Deferred manual/live/device checks P10-MV-1..P10-MV-4 remain deferred and
//   are never marked passed.
// Contracts assumed: see TASKS.md "Phase 10 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function extractSection(markdown, headingRe) {
  const match = headingRe.exec(markdown);
  if (!match) return null;
  const rest = markdown.slice(match.index + match[0].length);
  const next = /\n(?:##|###) [^\n]+\n/.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

test("P10-AC-5/P10-T4: runtime dependencies, SQL migrations, validation scripts and prior phase suites remain intact", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 10 must not add or change runtime dependencies (P10-AC-5 / program decision 5)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf", "test"]) {
    assert.ok(
      pkg.scripts?.[script],
      `package.json must keep the ${script} validation script (P10-AC-5)`,
    );
  }
  assert.match(
    pkg.scripts.test,
    /tests\/\*\.test\.mjs/,
    "npm test must keep running tests/*.test.mjs (P10-AC-5)",
  );

  const migrations = readdirSync(path.join(root, "supabase/migrations")).sort();
  assert.deepEqual(
    migrations,
    [
      "0001_phase1_down.sql",
      "0001_phase1_up.sql",
      "0002_phase2_down.sql",
      "0002_phase2_up.sql",
      "0003_phase3_down.sql",
      "0003_phase3_up.sql",
      "0004_phase4_down.sql",
      "0004_phase4_up.sql",
      "0005_phase11_down.sql",
      "0005_phase11_up.sql",
    ],
    "Phase 10 must not add SQL migrations (P10-AC-5 / program decision 5)",
  );

  for (const rel of [
    "tests/phase6-controls.test.mjs",
    "tests/phase7-server-data.test.mjs",
    "tests/phase7-server-render.test.mjs",
    "tests/phase8-scaling.test.mjs",
    "tests/phase9-layout-controls.test.mjs",
    "e2e/phase6.spec.ts",
    "e2e/phase7.spec.ts",
    "e2e/phase8.spec.ts",
    "e2e/phase9.spec.ts",
    "e2e/phase10.spec.ts",
  ]) {
    assert.ok(existsSync(path.join(root, rel)), `prior/current phase suite must exist: ${rel} (P10-AC-5)`);
  }
});

test("P10-AC-5/P10-T4: TASKS.md records Phase 10 implementation measurements, Phase 6-10 evidence, deferred manual checks and docs updates", () => {
  const tasks = readRel("TASKS.md");
  const impl = extractSection(tasks, /^### Phase 10 implementation validation\b.*$/m);
  assert.ok(
    impl,
    'TASKS.md must add a "### Phase 10 implementation validation" section with the measured evidence (P10-AC-5)',
  );

  for (const ac of ["P10-AC-1", "P10-AC-2", "P10-AC-3", "P10-AC-4", "P10-AC-5"]) {
    assert.ok(
      impl.includes(ac),
      `TASKS.md Phase 10 implementation validation must record evidence for ${ac} (P10-AC-5)`,
    );
  }

  assert.match(
    impl,
    /Initial decoded client JS \(before\)[^0-9\n]*576(?:\.0+)?\s*KB/i,
    "TASKS.md Phase 10 evidence must record `Initial decoded client JS (before): 576 KB` baseline (P10-AC-1/P10-AC-5)",
  );
  const afterMatch =
    /Initial decoded client JS \(after\)[^0-9\n]*(\d+(?:\.\d+)?)\s*KB/i.exec(impl);
  assert.ok(
    afterMatch,
    "TASKS.md Phase 10 evidence must record `Initial decoded client JS (after): <measured> KB` (P10-AC-1/P10-AC-5)",
  );
  const afterKb = Number(afterMatch[1]);
  assert.ok(
    Number.isFinite(afterKb) && afterKb > 0 && afterKb <= 476,
    `recorded after initial decoded JS is ${afterMatch[1]} KB; expected <= 476 KB (>= 100 KB below 576 KB baseline) (P10-AC-1)`,
  );
  assert.ok(
    576 - afterKb >= 100,
    `recorded reduction from 576 KB baseline is ${(576 - afterKb).toFixed(1)} KB; expected >= 100 KB (P10-AC-1)`,
  );

  assert.match(impl, /barcode/i, "Phase 10 evidence must mention the lazy barcode decoder (P10-AC-1)");
  assert.match(
    impl,
    /zxing|BarcodeDetector/i,
    "Phase 10 evidence must state the barcode decoder/zxing signature absence from initial chunks and presence in the lazy chunk (P10-AC-1)",
  );
  assert.match(
    impl,
    /absent|not (?:in|present)|excluded|zero/i,
    "Phase 10 evidence must state that barcode decoder signatures are absent from initial/first-load chunks (P10-AC-1)",
  );
  assert.match(impl, /lazy|dynamic/i, "Phase 10 evidence must record lazy chunk loading behavior (P10-AC-1)");

  assert.match(impl, /render isolation/i, "Phase 10 evidence must record render-isolation proof (P10-AC-2..4)");
  assert.match(impl, /composer/i, "Phase 10 evidence must cover composer isolation (P10-AC-2)");
  assert.match(impl, /voice/i, "Phase 10 evidence must cover voice timer isolation (P10-AC-3)");
  assert.match(impl, /timer/i, "Phase 10 evidence must cover timer tick isolation/cleanup (P10-AC-3)");
  assert.match(impl, /History & Trends/i, "Phase 10 evidence must cover History & Trends splitting (P10-AC-4)");
  assert.match(impl, /TDEE/i, "Phase 10 evidence must cover TDEE calculator splitting/memoization (P10-AC-4)");
  assert.match(impl, /Settings/i, "Phase 10 evidence must cover Settings splitting/memoization (P10-AC-4)");

  for (const phase of [6, 7, 8, 9, 10]) {
    assert.match(
      impl,
      new RegExp(`Phase ${phase}\\b`),
      `Phase 10 evidence must include Phase ${phase} validation/measurements in the Phase 6-10 matrix (P10-AC-5)`,
    );
  }
  assert.match(
    impl,
    /server[- ]render|SSR/i,
    "Phase 10 evidence must include server-render evidence from Phase 7 (P10-AC-5)",
  );
  assert.match(
    impl,
    /bounded|query[- ]operation|query operation|PostgREST/i,
    "Phase 10 evidence must include bounded query-operation evidence from Phase 8 (P10-AC-5)",
  );
  for (const command of [
    "npm run gate",
    "npm run test:e2e",
    "npm run audit:secrets",
    "npm run test:perf",
  ]) {
    assert.ok(
      impl.includes(command),
      `Phase 10 evidence must record ${command} results (P10-AC-5)`,
    );
  }
  assert.match(
    impl,
    /production build|smoke/i,
    "Phase 10 evidence must record production build/smoke validation (P10-AC-5)",
  );
  assert.match(impl, /README/i, "Phase 10 evidence must record README updates/review outcome (P10-AC-5)");
  assert.match(
    impl,
    /RELEASE_CHECKLIST/i,
    "Phase 10 evidence must record RELEASE_CHECKLIST updates/review outcome (P10-AC-5)",
  );
  assert.match(
    impl,
    /deferred/i,
    "Phase 10 evidence must state deferred manual/live/device items remain deferred (P10-AC-5)",
  );
  assert.match(
    impl,
    /not (?:recorded as )?passed|never.{0,40}passed|user-executed/i,
    "Phase 10 evidence must not claim deferred live/device checks as passed (P10-AC-5)",
  );

  const manual = extractSection(tasks, /^### Phase 10 manual validation\b.*$/m);
  assert.ok(
    manual,
    'TASKS.md must contain a "### Phase 10 manual validation" section for deferred user-executed checks (P10-AC-5)',
  );
  assert.match(manual, /deferred/i, "Phase 10 manual validation section must mark checks deferred (P10-AC-5)");
  for (const id of ["P10-MV-1", "P10-MV-2", "P10-MV-3", "P10-MV-4"]) {
    assert.ok(manual.includes(id), `TASKS.md must list deferred ${id} (P10-AC-5)`);
  }
  assert.ok(
    !/-\s*\[x\]\s*\**P10-MV-/i.test(tasks),
    "deferred P10-MV-1..P10-MV-4 checks must never be marked passed/checked in TASKS.md (P10-AC-5)",
  );
});

test("P10-AC-5/P10-T4: README documents Phase 10 behavior and RELEASE_CHECKLIST references the Phase 10 evidence", () => {
  const readme = readRel("README.md");
  assert.match(
    readme,
    /^## .*Phase 10\b.*$/m,
    "README.md must add a Phase 10 section documenting lazy barcode decoding and render isolation (P10-AC-5/P10-T4)",
  );
  assert.match(
    readme,
    /barcode/i,
    "README Phase 10 notes must mention lazy barcode decoder loading (P10-AC-1/P10-AC-5)",
  );
  assert.match(
    readme,
    /lazy|on[- ]demand|dynamically import/i,
    "README Phase 10 notes must describe on-demand/lazy barcode decoder loading (P10-AC-1/P10-AC-5)",
  );
  assert.match(
    readme,
    /render isolation|isolat|memo/i,
    "README Phase 10 notes must describe render isolation/memoized sections (P10-AC-2..4/P10-AC-5)",
  );

  const checklist = readRel("RELEASE_CHECKLIST.md");
  for (const rel of [
    "tests/phase10-bundle.test.mjs",
    "tests/phase10-render-isolation.test.mjs",
    "tests/phase10-evidence.test.mjs",
    "e2e/phase10.spec.ts",
  ]) {
    assert.ok(
      checklist.includes(rel),
      `RELEASE_CHECKLIST.md must reference ${rel} in the Phase 10 automated evidence (P10-AC-5/P10-T4)`,
    );
  }
  assert.match(
    checklist,
    /Phase 10/i,
    "RELEASE_CHECKLIST.md must note the Phase 10 validation evidence/commands (P10-AC-5)",
  );
});
