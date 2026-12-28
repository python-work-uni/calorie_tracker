import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 7 / P7-T1, P7-T4.
// Covers the structural/server-render parts of P7-AC-1 (page.tsx loads the
// authenticated initial dashboard snapshot on the server via the shared data
// layer and passes initial props to Dashboard; Dashboard hydrates from those
// props) and the P7-AC-8 dependency/migration/script guard.
// Behavioral SSR / no-mount-fetch assertions live in e2e/phase7.spec.ts.
// Contracts assumed: see TASKS.md "Phase 7 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function extractJsxTag(src, tagName) {
  const needle = `<${tagName}`;
  const idx = src.indexOf(needle);
  if (idx === -1) return null;
  const nextChar = src[idx + needle.length] ?? "";
  if (/[A-Za-z0-9_-]/.test(nextChar)) return null;
  let i = idx + needle.length;
  let quote = null;
  let brace = 0;
  for (; i < src.length; i += 1) {
    const ch = src[i];
    if (quote) {
      if (ch === "\\") {
        i += 1;
        continue;
      }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch;
      continue;
    }
    if (ch === "{") brace += 1;
    else if (ch === "}") brace = Math.max(0, brace - 1);
    else if (ch === ">" && brace === 0) break;
  }
  return src.slice(idx, i + 1);
}

test("P7-AC-1/P7-T1: page.tsx loads the authenticated initial dashboard via the shared server data layer and passes initialDate/initialDay/initialTrends to Dashboard", () => {
  const page = readRel("src/app/page.tsx");

  // Auth gate preserved.
  assert.match(
    page,
    /validateSession\s*\(/,
    "page.tsx must keep validating the session on the server (P7-AC-1)",
  );
  assert.match(
    page,
    /redirect\s*\(\s*["']\/login["']\s*\)/,
    "page.tsx must redirect unauthenticated requests to /login (P7-AC-1)",
  );

  // Uses the shared server data layer rather than client-only fetching.
  assert.match(
    page,
    /from\s+["']@\/lib\/dashboard-data["']/,
    "page.tsx must import the shared server data layer from @/lib/dashboard-data (P7-AC-1/P7-AC-2)",
  );
  assert.match(
    page,
    /\bloadDashboardData\s*\(/,
    "page.tsx must call loadDashboardData() on the server before rendering Dashboard (P7-AC-1)",
  );

  const dashboardTag = extractJsxTag(page, "Dashboard");
  assert.ok(dashboardTag, "page.tsx must render <Dashboard ... /> (P7-AC-1)");
  for (const prop of ["initialDate", "initialDay", "initialTrends"]) {
    assert.match(
      dashboardTag,
      new RegExp(`\\b${prop}\\s*=`),
      `page.tsx must pass ${prop} to <Dashboard> so the first HTML response is server-rendered (P7-AC-1); got: ${dashboardTag}`,
    );
  }
});

test("P7-AC-1/P7-T1: Dashboard accepts and hydrates from initialDate/initialDay/initialTrends props instead of a client-only mount fetch", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");

  const sigMatch = /export\s+default\s+function\s+Dashboard\s*\(([\s\S]*?)\)\s*\{/.exec(dashboard);
  assert.ok(sigMatch, "Dashboard.tsx must export default function Dashboard(...) (P7-AC-1)");
  for (const prop of ["initialDate", "initialDay", "initialTrends"]) {
    assert.ok(
      sigMatch[1].includes(prop),
      `Dashboard() must accept the ${prop} prop from the server render (P7-AC-1)`,
    );
    assert.match(
      dashboard,
      new RegExp(`useState[\\s\\S]{0,160}\\b${prop}\\b`),
      `Dashboard must initialise client state from ${prop} so hydration matches the server HTML (P7-AC-1)`,
    );
  }
});

test("P7-AC-8/P7-T4: no runtime dependency or SQL migration is added and validation scripts remain wired", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 7 must not add or change runtime dependencies (P7-AC-8)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf"]) {
    assert.ok(pkg.scripts?.[script], `package.json must keep the ${script} validation script (P7-AC-8)`);
  }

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
    "Phase 7 must not add SQL migrations (P7-AC-8 / program decision 5)",
  );
});
