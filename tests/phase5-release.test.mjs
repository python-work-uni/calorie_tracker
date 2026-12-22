import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 5 / P5-T4, P5-T5, P5-T6 (AC-1, AC-3, AC-4, AC-8, AC-10, AC-22,
// AC-35; U5; supporting all AC-1..AC-35).
// Covers P5-AC-7 (offline performance harness + approved U5 thresholds),
// P5-AC-8 (README Phase 5 runbook), P5-AC-9 (RELEASE_CHECKLIST.md AC-1..35
// evidence matrix + deferred procedures), P5-AC-10 (TASKS.md P5-T6
// validation results + deferred manual validation).
// Contracts assumed: see TASKS.md "Contracts and assumptions adopted at
// /acceptance (Phase 5)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");
const readmeNoSecretShapes = (text) =>
  !/sk-[A-Za-z0-9_-]{16,}/.test(text) &&
  !/eyJ[A-Za-z0-9_-]{20,}\./.test(text) &&
  !/scrypt:[0-9a-f]{16,}:[0-9a-f]{16,}/i.test(text);

const DEFERRED_TOKENS = [
  "MV-4",
  "MV-6",
  "P3-MV-2",
  "MV-5",
  "P3-MV-3",
  "P4-MV-3",
  "P3-MV-4",
  "P4-MV-1",
  "P4-MV-2",
];

function globToRegExp(glob) {
  const escaped = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*\//g, "(?:.*/)?")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`);
}

function walkRepoFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if ([".git", "node_modules", ".next", ".next-e2e", "test-results", "playwright-report"].includes(entry.name)) {
      continue;
    }
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRepoFiles(full, out);
    else out.push(path.relative(root, full).split(path.sep).join("/"));
  }
  return out;
}

function pathReferenceExists(ref, repoFiles) {
  const withoutAnchor = ref.replace(/[#?].*$/, "");
  if (withoutAnchor.includes("...") || withoutAnchor.includes("<")) return true;
  if (withoutAnchor.endsWith("/")) {
    return existsSync(path.join(root, withoutAnchor));
  }
  if (!withoutAnchor.includes("*")) {
    return existsSync(path.join(root, withoutAnchor));
  }
  const pattern = globToRegExp(withoutAnchor);
  return repoFiles.some((file) => pattern.test(file));
}

test("P5-AC-7/AC-8/AC-10/AC-22/U5/P5-T4: npm run test:perf is wired to an offline production-build harness asserting the approved U5 thresholds and zero AI/barcode calls during repeat logging", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.equal(
    pkg.scripts?.["test:perf"],
    "node scripts/perf-phase5.mjs",
    'package.json must wire "test:perf" to scripts/perf-phase5.mjs (P5-T4)',
  );
  const scriptRel = "scripts/perf-phase5.mjs";
  const scriptPath = path.join(root, scriptRel);
  assert.ok(existsSync(scriptPath), "scripts/perf-phase5.mjs must exist (P5-T4)");
  const src = readFileSync(scriptPath, "utf8");

  const syntax = spawnSync(process.execPath, ["--check", scriptPath], { encoding: "utf8" });
  assert.equal(
    syntax.status,
    0,
    `scripts/perf-phase5.mjs must be valid ESM syntax: ${syntax.stderr || syntax.stdout}`,
  );
  assert.ok(readmeNoSecretShapes(src), "perf harness must contain no live secret-shaped values (AC-3)");

  // Approved U5 thresholds (board decision 2026-12-22).
  assert.match(src, /\b300\b/, "perf harness must assert the <=300 ms p95 local round-trip budget");
  assert.match(src, /1[,_]?500\b/, "perf harness must assert the <=1,500 ms 4-photo resize/compression budget");
  assert.match(src, /\b500\b/, "perf harness must assert the <=500 ms app-side input-to-preview overhead budget");
  assert.match(src, /p95/i, "perf harness must compute/assert p95");
  assert.match(src, /p50/i, "perf harness must record measured p50 numbers");
  assert.match(
    src,
    /\b1[,_]?600\b|PHOTO_MAX_LONG_EDGE|computeResizeDimensions|preparePhotoBatch/i,
    "perf harness must assert the <=1600px photo long-edge cap",
  );
  assert.match(
    src,
    /\b1[,_]?048[,_]?576\b|\b1\s*MB\b|1_?MB|PHOTO_MAX_BYTES/i,
    "perf harness must assert the <=1 MB per-photo cap",
  );
  assert.match(
    src,
    /\b3[,_]?670[,_]?016\b|3\.5\s*MB|PHOTO_MAX_TOTAL_BYTES/i,
    "perf harness must assert the <=3.5 MB total photo cap",
  );

  // Scenarios: repeat logging (Favorites/Pantry/Recent, zero AI) + manual entry + input-to-preview + 4 photos.
  assert.match(src, /repeat|re-?log/i, "perf harness must exercise repeat logging");
  assert.match(src, /pantry/i, "perf harness must cover Pantry re-log");
  assert.match(src, /favorite/i, "perf harness must cover Favorites re-log");
  assert.match(src, /recent/i, "perf harness must cover Recent meals re-log");
  assert.match(src, /manual/i, "perf harness must cover manual entry round-trip");
  assert.match(src, /photo/i, "perf harness must cover 4-photo client resize/compression");
  assert.match(src, /\/api\/ai\//, "perf harness must assert zero /api/ai/* requests during repeat logging");
  assert.match(src, /\/api\/barcode\//, "perf harness must assert zero /api/barcode/* requests during repeat logging");
  assert.match(src, /preview/i, "perf harness must measure input-to-preview app-side overhead");

  // Production build + mocked transports, offline.
  assert.match(src, /production/i, "perf harness must run against a production build (P5-T4)");
  assert.match(src, /next\s+(build|start)|npm\s+run\s+(build|start)|NODE_ENV\s*=\s*["']production["']/i, "perf harness must build/start production output");
  assert.match(src, /playwright|chromium/i, "perf harness must use a headless browser for real client photo/manual measurement");
  assert.match(src, /page\.route|route\.fulfill|fetchImpl|mock/i, "perf harness must mock AI/search transports offline");
  assert.match(src, /assert|throw new Error|process\.exit\s*\(\s*1/, "perf harness must fail non-zero when any budget is exceeded");
});

test("P5-AC-8/AC-1/AC-3/AC-4/AC-35/P5-T5: README documents Phase 5 status, PostgREST persistence, online-only service worker, deployment, passcode reset, rollback, manual failover, and validation commands with no secret values", () => {
  const readme = readRel("README.md");
  assert.match(readme, /Phase 5/i, "README must document Phase 5 release readiness/status");
  assert.match(
    readme,
    /SUPABASE_URL[\s\S]{0,500}SUPABASE_SERVICE_ROLE_KEY[\s\S]{0,500}(postgrest|postgres)/i,
    "README must document PostgREST persistence selected by SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY",
  );
  assert.match(readme, /\/rest\/v1\//, "README must document PostgREST /rest/v1/ table requests");
  assert.match(
    readme,
    /(in-memory|memory)[\s\S]{0,300}(fallback|when .*unset|unset|blank)/i,
    "README must document the in-memory fallback when Supabase env vars are unset",
  );
  assert.match(readme, /\/sw\.js/, "README must document /sw.js");
  assert.match(readme, /online-only/i, "README must document online-only behavior (AC-4)");
  assert.match(
    readme,
    /(network pass-through|pass(es)? (requests? )?(straight )?through|zero cach|no cach|caches? nothing)/i,
    "README must document that the service worker does zero caching / network pass-through",
  );
  assert.match(readme, /offline notice|offline (page|message|screen)/i, "README must document the clean offline notice");
  assert.match(readme, /Vercel[\s\S]{0,600}Supabase/i, "README must document Vercel + Supabase deployment steps");
  assert.match(readme, /APP_PASSCODE_HASH[\s\S]{0,400}(redeploy|re-deploy)/i, "README must document passcode hash reset + redeploy");
  assert.match(readme, /(clear|revoke|delete)[\s\S]{0,120}sessions/i, "README must document clearing sessions to revoke on passcode reset");
  assert.match(
    readme,
    /(previous deployment|promote[\s\S]{0,120}(previous|prior) deployment)/i,
    "README must document Vercel rollback by promoting the previous deployment",
  );
  for (const down of [
    "0004_phase4_down.sql",
    "0003_phase3_down.sql",
    "0002_phase2_down.sql",
    "0001_phase1_down.sql",
  ]) {
    assert.ok(readme.includes(down), `README rollback section must reference ${down}`);
  }
  assert.match(readme, /\/api\/export/, "README rollback must mention exporting via /api/export before destructive rollback");
  assert.match(
    readme,
    /(manual entry|enter manually)[\s\S]{0,400}(fail|unavailable|failover|fallback|fall back)/i,
    "README must document daily-use failover to manual entry when AI/search providers fail",
  );
  for (const cmd of [
    "npm run gate",
    "npm run test:e2e",
    "npm run audit:secrets",
    "npm run test:perf",
  ]) {
    assert.ok(readme.includes(cmd), `README validation commands must include ${cmd}`);
  }
  assert.match(readme, /\.next\/static/, "README must include the .next/static/ secrets grep");
  assert.match(readme, /071|No new (SQL )?migrations|no new migrations|no schema migrations/i, "README must state Phase 5 adds no new SQL migrations");
  assert.ok(readmeNoSecretShapes(readme), "README must never contain secret-shaped values (AC-3)");
  for (const secretName of [
    "OPENCODE_GO_API_KEY",
    "OPENROUTER_API_KEY",
    "TAVILY_API_KEY",
    "FIRECRAWL_API_KEY",
    "SUPABASE_SERVICE_ROLE_KEY",
    "APP_PASSCODE_HASH",
  ]) {
    assert.ok(!new RegExp(`^${secretName}=.+$`, "m").test(readme), `README must not assign a value to ${secretName}`);
  }
});

test("P5-AC-9/AC-1..AC-35/P5-T5/P5-T6: RELEASE_CHECKLIST.md maps every AC to in-tree evidence or a named deferred procedure, with exact deferred steps unchecked and never passed", () => {
  const checklistPath = path.join(root, "RELEASE_CHECKLIST.md");
  assert.ok(existsSync(checklistPath), "RELEASE_CHECKLIST.md must exist (P5-T5)");
  const checklist = readFileSync(checklistPath, "utf8");
  const lines = checklist.split(/\r?\n/);

  // Every global AC-1..AC-35 must have a mapping row citing automated evidence or a deferred procedure.
  for (let n = 1; n <= 35; n += 1) {
    const acRe = new RegExp(`\\bAC-${n}\\b`);
    const matching = lines.filter((line) => line.startsWith("|") && acRe.test(line));
    assert.ok(
      matching.length > 0,
      `RELEASE_CHECKLIST.md must contain a table row mapping AC-${n} to evidence or a deferred procedure`,
    );
    assert.ok(
      matching.some(
        (line) =>
          /(tests\/|e2e\/|scripts\/|npm run|supabase\/migrations\/|src\/)/.test(line) ||
          /deferred|P5-MV|MV-\d/i.test(line),
      ),
      `AC-${n} checklist row must cite in-tree automated evidence or a named deferred procedure`,
    );
  }

  // All deferred named procedures must be present, unchecked/deferred, never passed.
  for (const token of DEFERRED_TOKENS) {
    const matching = lines.filter((line) => line.includes(token));
    assert.ok(matching.length > 0, `RELEASE_CHECKLIST.md must name deferred procedure ${token}`);
    assert.ok(
      matching.some((line) => /deferred|\[ \]|P5-MV/i.test(line)),
      `deferred item ${token} must be marked deferred/unchecked in RELEASE_CHECKLIST.md`,
    );
    for (const line of matching) {
      assert.ok(
        !/\[x\]|✅|status\s*[:|]\s*(pass|passed|complete)/i.test(line),
        `deferred item ${token} must never be recorded as passed/checked: ${line.trim()}`,
      );
    }
  }

  // Exact deferred user-executed procedures and deployment/rollback content.
  const requiredContent = [
    ["GitHub remote", /GitHub[\s\S]{0,80}remote/i],
    ["Vercel Hobby", /Vercel[\s\S]{0,80}Hobby/i],
    ["Supabase production", /Supabase[\s\S]{0,160}production/i],
    ["Supabase scratch", /Supabase[\s\S]{0,160}scratch/i],
    ["APP_PASSCODE_HASH env", /APP_PASSCODE_HASH/],
    ["SUPABASE_URL env", /SUPABASE_URL/],
    ["SUPABASE_SERVICE_ROLE_KEY env", /SUPABASE_SERVICE_ROLE_KEY/],
    ["OPENCODE_GO_API_KEY env", /OPENCODE_GO_API_KEY/],
    ["OPENROUTER_API_KEY env", /OPENROUTER_API_KEY/],
    ["TAVILY_API_KEY env", /TAVILY_API_KEY/],
    ["FIRECRAWL_API_KEY env", /FIRECRAWL_API_KEY/],
    ["free-tier verification", /free[- ]tier/i],
    ["npm run eval:golden", /npm run eval:golden\b/],
    ["npm run eval:golden:phase3", /npm run eval:golden:phase3\b/],
    ["supabase db lint", /supabase db lint/],
    ["supabase db reset", /supabase db reset/],
    ["live route/latency checks", /latency/i],
    ["S26 Plus", /S26 Plus/i],
    ["Firefox Android primary", /Firefox Android/i],
    ["Chrome", /\bChrome\b/],
    ["Brave", /\bBrave\b/],
    ["rollback rehearsal", /rollback/i],
    ["previous deployment promotion", /previous deployment|promote[\s\S]{0,80}(previous|prior) deployment/i],
  ];
  for (const [label, re] of requiredContent) {
    assert.match(checklist, re, `RELEASE_CHECKLIST.md must document ${label}`);
  }
  for (const down of [
    "0004_phase4_down.sql",
    "0003_phase3_down.sql",
    "0002_phase2_down.sql",
    "0001_phase1_down.sql",
  ]) {
    assert.ok(checklist.includes(down), `RELEASE_CHECKLIST.md rollback procedure must name ${down}`);
  }

  // Every backticked in-tree evidence path referenced by the checklist must exist.
  const refs = new Set();
  for (const match of checklist.matchAll(/`((?:tests|e2e|scripts|supabase\/migrations|src|public)\/[^`\s]+)`/g)) {
    refs.add(match[1]);
  }
  const repoFiles = walkRepoFiles(root);
  for (const ref of refs) {
    assert.ok(
      pathReferenceExists(ref, repoFiles),
      `RELEASE_CHECKLIST.md cites evidence path ${ref}, which must exist in the tree (P5-T5)`,
    );
  }
  assert.match(checklist, /phase5/i, "RELEASE_CHECKLIST.md must reference the Phase 5 evidence/tests");
});

test("P5-AC-10/P5-T6: TASKS.md records deferred Phase 5 manual validation procedures and (at P5-T6) final validation results with commands, p50/p95 numbers, and deferred items never passed", () => {
  const tasks = readRel("TASKS.md");

  // Deferred manual validation section is present and unchecked/never passed.
  const manualMatch = tasks.match(
    /^####\s+Phase 5 manual validation[\s\S]*?(?=\n####?\s|\n##\s|(?![\s\S]))/m,
  );
  assert.ok(
    manualMatch,
    "TASKS.md must contain '#### Phase 5 manual validation' with exact deferred user procedures",
  );
  const manual = manualMatch[0];
  for (const token of ["MV-4", "MV-6", "P3-MV-2", "MV-5", "P3-MV-3", "P4-MV-3", "P3-MV-4", "P4-MV-1", "P4-MV-2"]) {
    assert.ok(manual.includes(token), `Phase 5 manual validation must cover deferred ${token}`);
  }
  assert.match(manual, /S26 Plus/, "manual validation must cover physical S26 Plus checks");
  assert.match(manual, /Firefox Android/i, "manual validation must cover Firefox Android primary");
  assert.match(manual, /rollback/i, "manual validation must cover the Vercel/Supabase rollback rehearsal");
  assert.match(manual, /eval:golden/, "manual validation must cover live golden sets");
  assert.match(manual, /supabase db (lint|reset)/, "manual validation must cover live SQL commands");
  assert.ok(!/\[x\]/i.test(manual), "deferred Phase 5 manual validation must never be checked off as passed");

  // P5-T6 validation results block is added by the implementer during P5-T6.
  const resultsMatch = tasks.match(
    /^####\s+Phase 5 validation results\s*\(P5-T6\)[\s\S]*?(?=\n####?\s|\n##\s|(?![\s\S]))/m,
  );
  assert.ok(
    resultsMatch,
    "TASKS.md must record final Phase 5 validation results under '#### Phase 5 validation results (P5-T6)' (P5-T6)",
  );
  const results = resultsMatch[0];
  for (const cmd of [
    "npm run gate",
    "npm run test:e2e",
    "npm run audit:secrets",
    "npm run test:perf",
  ]) {
    assert.ok(results.includes(cmd), `Phase 5 validation results must record ${cmd}`);
  }
  assert.match(results, /production[- ]build smoke|production smoke/i, "validation results must record the production-build smoke");
  assert.match(results, /p50|median/i, "validation results must record measured perf p50 numbers");
  assert.match(results, /p95/i, "validation results must record measured perf p95 numbers");
  assert.match(results, /deferred/i, "validation results must list deferred live/device items as deferred");
  for (const token of DEFERRED_TOKENS) {
    assert.ok(results.includes(token), `Phase 5 validation results must list deferred item ${token} (never as passed)`);
  }
  for (const line of results.split(/\r?\n/)) {
    if (!DEFERRED_TOKENS.some((token) => line.includes(token))) continue;
    assert.ok(
      !/\[x\]|✅|status\s*[:|]\s*(pass|passed|complete)/i.test(line),
      `deferred item line must not be recorded as passed: ${line.trim()}`,
    );
  }
});
