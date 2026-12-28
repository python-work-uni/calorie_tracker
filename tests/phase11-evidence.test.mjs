import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 11 / P11-T5 (P11-AC-7).
// Covers the automatable parts of Phase 11 validation evidence and rollback:
// - Phase 11 test files and Playwright `phase11` project (port 3111,
//   NEXT_DIST_DIR=.next-e2e/phase11) exist while prior projects remain;
// - runtime dependencies stay exactly unchanged and validation scripts stay
//   wired;
// - TASKS.md records the Phase 11 acceptance contract, implementation
//   validation evidence (P11-AC-1..P11-AC-7, commands, results, build/smoke,
//   docs, rollback, deferred manual checks) and deferred P11-MV-1..P11-MV-3
//   are never marked passed.
// Full command execution is the Implementer's gate; contracts in TASKS.md
// "Phase 11 acceptance contract (2026-12-28)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function extractSection(markdown, headingRe) {
  const match = headingRe.exec(markdown);
  if (!match) return null;
  const rest = markdown.slice(match.index + match[0].length);
  const next = /\n(?:##|###) [^\n]+\n/.exec(rest);
  return next ? rest.slice(0, next.index) : rest;
}

test("P11-AC-7/P11-T5: Phase 11 test files and Phase 11 Playwright project (port 3111, NEXT_DIST_DIR=.next-e2e/phase11) exist without disturbing prior projects", () => {
  for (const rel of [
    "tests/phase11-cardio.test.mjs",
    "tests/phase11-persistence.test.mjs",
    "tests/phase11-actions.test.mjs",
    "tests/phase11-ui.test.mjs",
    "tests/phase11-export.test.mjs",
    "tests/phase11-evidence.test.mjs",
    "e2e/phase11.spec.ts",
  ]) {
    assert.ok(existsSync(path.join(root, rel)), `${rel} must exist (P11-AC-7)`);
    assert.ok(readRel(rel).trim().length > 0, `${rel} must not be empty (P11-AC-7)`);
  }

  const configPath = path.join(root, "playwright.config.ts");
  assert.ok(existsSync(configPath), "playwright.config.ts must exist (P11-AC-7)");
  const config = readFileSync(configPath, "utf8");

  assert.match(
    config,
    /NEXT_DIST_DIR=\.next-e2e\/phase11\s+npm\s+run\s+dev\s+--\s+-p\s+3111/,
    "playwright.config.ts must add a phase11 webServer on port 3111 with NEXT_DIST_DIR=.next-e2e/phase11 (P11-AC-7)",
  );
  assert.match(
    config,
    /http:\/\/localhost:3111\/login/,
    "phase11 webServer must wait on http://localhost:3111/login (P11-AC-7)",
  );
  assert.match(
    config,
    /name:\s*["']phase11["'][\s\S]{0,220}testMatch:\s*\/phase11\\\.spec\\\.ts\//,
    "playwright.config.ts must define a phase11 project matching phase11.spec.ts (P11-AC-7)",
  );
  assert.match(
    config,
    /testMatch:\s*\/phase11\\\.spec\\\.ts\/[\s\S]{0,220}baseURL:\s*["']http:\/\/localhost:3111["']/,
    "phase11 project must use baseURL http://localhost:3111 (P11-AC-7)",
  );

  // Existing Phase 1-10 projects and webServers remain intact.
  for (let n = 1; n <= 10; n += 1) {
    assert.match(
      config,
      new RegExp(`name:\\s*["']phase${n}["']`),
      `playwright.config.ts must keep the phase${n} project (P11-AC-7)`,
    );
    assert.match(
      config,
      new RegExp(`-p\\s+31${String(n).padStart(2, "0")}`),
      `playwright.config.ts must keep the phase${n} webServer on port 31${String(n).padStart(2, "0")} (P11-AC-7)`,
    );
  }
});

test("P11-AC-7/P11-T5: runtime dependencies stay exactly unchanged and validation scripts remain wired", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 11 must keep runtime dependencies exactly barcode-detector, next, react, react-dom (P11-AC-7)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf", "test"]) {
    assert.ok(
      pkg.scripts?.[script],
      `package.json must keep the ${script} validation script (P11-AC-7)`,
    );
  }
  assert.match(
    pkg.scripts.test,
    /tests\/\*\.test\.mjs/,
    "npm test must keep running tests/*.test.mjs so tests/phase11-*.test.mjs are included (P11-AC-7)",
  );
  assert.match(pkg.scripts.gate, /lint[\s\S]*typecheck[\s\S]*test[\s\S]*build/, "npm run gate must keep lint, typecheck, test and build stages (P11-AC-7)");
});

test("P11-AC-7/P11-T5: TASKS.md records the Phase 11 acceptance contract, implementation validation evidence for P11-AC-1..P11-AC-7, deferred manual checks and rollback", () => {
  const tasks = readRel("TASKS.md");
  assert.match(
    tasks,
    /Phase 11 acceptance contract \(2026-12-28\)/,
    "TASKS.md must record the Phase 11 acceptance contract (P11-AC-7)",
  );

  const impl = extractSection(tasks, /^### Phase 11 implementation validation\b.*$/m);
  assert.ok(
    impl,
    'TASKS.md must add a "### Phase 11 implementation validation" section recording evidence, commands and results (P11-AC-7)',
  );

  for (const ac of ["P11-AC-1", "P11-AC-2", "P11-AC-3", "P11-AC-4", "P11-AC-5", "P11-AC-6", "P11-AC-7"]) {
    assert.ok(
      impl.includes(ac),
      `TASKS.md Phase 11 implementation validation must record evidence for ${ac} (P11-AC-7)`,
    );
  }
  for (const command of [
    "npm run gate",
    "npm run test:e2e",
    "npm run audit:secrets",
    "npm run test:perf",
  ]) {
    assert.ok(
      impl.includes(command),
      `TASKS.md Phase 11 implementation validation must record ${command} results (P11-AC-7)`,
    );
  }
  assert.match(
    impl,
    /production build|next build/i,
    "TASKS.md Phase 11 evidence must record production build/smoke validation (P11-AC-7)",
  );
  assert.match(
    impl,
    /smoke/i,
    "TASKS.md Phase 11 evidence must record production build smoke validation (P11-AC-7)",
  );
  assert.match(
    impl,
    /dependenc(y|ies)[\s\S]{0,120}(unchanged|same|barcode-detector)|barcode-detector[\s\S]{0,160}(unchanged|same)/i,
    "TASKS.md Phase 11 evidence must state runtime dependencies stayed unchanged (P11-AC-7)",
  );
  assert.match(impl, /README/i, "TASKS.md Phase 11 evidence must record README updates (P11-AC-6/P11-AC-7)");
  assert.match(
    impl,
    /RELEASE_CHECKLIST/i,
    "TASKS.md Phase 11 evidence must record RELEASE_CHECKLIST updates (P11-AC-6/P11-AC-7)",
  );
  assert.match(
    impl,
    /0005_phase11_down\.sql|rollback/i,
    "TASKS.md Phase 11 evidence must record rollback notes (P11-AC-7)",
  );
  assert.match(
    impl,
    /deferred/i,
    "TASKS.md Phase 11 evidence must state deferred manual/live/device checks remain deferred (P11-AC-7)",
  );
  assert.match(
    impl,
    /not (?:recorded as )?passed|never.{0,40}passed|user-executed/i,
    "TASKS.md Phase 11 evidence must not claim deferred checks as passed (P11-AC-7)",
  );

  const manual = extractSection(tasks, /^### Phase 11 (?:deferred )?manual validation\b.*$/m);
  assert.ok(
    manual,
    'TASKS.md must contain a "### Phase 11 manual validation" section for deferred user-executed checks (P11-AC-7)',
  );
  assert.match(manual, /deferred/i, "Phase 11 manual validation section must mark checks deferred (P11-AC-7)");
  for (const id of ["P11-MV-1", "P11-MV-2", "P11-MV-3"]) {
    assert.ok(manual.includes(id), `TASKS.md must list deferred ${id} (P11-AC-7)`);
  }
  assert.ok(
    !/-\s*\[x\]\s*\**P11-MV-/i.test(tasks),
    "deferred P11-MV-1..P11-MV-3 checks must never be marked passed/checked in TASKS.md (P11-AC-7)",
  );

  const rollback = extractSection(tasks, /^### Phase 11 rollback\b.*$/m);
  assert.ok(rollback, "TASKS.md must document Phase 11 rollback (P11-AC-7)");
  assert.match(
    rollback,
    /0005_phase11_down\.sql/,
    "Phase 11 rollback must name 0005_phase11_down.sql (P11-AC-7)",
  );
  assert.match(
    rollback,
    /cardio_sessions/,
    "Phase 11 rollback must state the down migration drops only cardio_sessions (P11-AC-7)",
  );
  assert.match(
    rollback,
    /revert[\s\S]{0,160}Phase 11|promote[\s\S]{0,160}previous[\s\S]{0,80}deployment/i,
    "Phase 11 rollback must document app rollback via reverting Phase 11 commits or promoting the previous deployment (P11-AC-7)",
  );
});
