import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 9 / P9-T1, P9-T2.
// Covers the static/structural parts of:
// - P9-AC-1 (entries first + collapsed accessible disclosures in the dashboard),
// - P9-AC-2 (.composer-actions non-wrapping action row CSS contract),
// - P9-AC-3 (.segmented-group + filled selected segmented pill contract),
// - P9-AC-4 (new-entry highlight static cue + reduced-motion fallback),
// - P9-AC-5 (shared :focus-visible rings for form controls, no positive tabindex),
// - P9-AC-6 (Phase 9 baseline guard: deps, migrations, scripts, manual validation).
// Behavioral/geometry/theme checks live in e2e/phase9.spec.ts.
// Contracts assumed: see TASKS.md "Phase 9 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

function parseRules(css) {
  const rules = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = re.exec(css)) !== null) {
    const selector = match[1].trim();
    if (selector.startsWith("@")) continue;
    rules.push({ selector, body: match[2] });
  }
  return rules;
}

function extractMediaBlock(css, query) {
  const start = css.indexOf(query);
  if (start === -1) return null;
  const open = css.indexOf("{", start);
  if (open === -1) return null;
  let depth = 0;
  for (let i = open; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") {
      depth -= 1;
      if (depth === 0) return css.slice(open + 1, i);
    }
  }
  return null;
}

function walkFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

function selectorParts(selector) {
  return selector.split(",").map((part) => part.trim());
}

test("P9-AC-2/P9-AC-3/P9-AC-4/P9-AC-5: globals.css defines non-wrapping composer row, segmented pills, new-entry highlight with reduced-motion fallback and form-control focus-visible rings", () => {
  const css = stripComments(readRel("src/app/globals.css"));
  const rules = parseRules(css);

  // P9-AC-2: composer action row must be a non-wrapping flex row with nowrap labels.
  const composerRules = rules.filter((rule) => /\.composer-actions\b/.test(rule.selector));
  assert.ok(
    composerRules.length > 0,
    "src/app/globals.css must define a .composer-actions row for Manual/Estimate/Photo/Barcode/Voice (P9-AC-2)",
  );
  const composerBodies = composerRules.map((rule) => rule.body).join("\n");
  assert.match(
    composerBodies,
    /display\s*:\s*(inline-)?flex/i,
    ".composer-actions must be a flex row (P9-AC-2)",
  );
  assert.match(
    composerBodies,
    /flex-wrap\s*:\s*nowrap/i,
    ".composer-actions must set flex-wrap: nowrap so controls stay on one row at 360/412px (P9-AC-2)",
  );
  const nowrapLabels = rules.some(
    (rule) =>
      /\.composer-actions\b/.test(rule.selector) &&
      /\.btn\b/.test(rule.selector) &&
      /white-space\s*:\s*nowrap/i.test(rule.body),
  );
  assert.ok(
    nowrapLabels,
    ".composer-actions .btn must set white-space: nowrap so Manual/Estimate/Photo/Barcode/Voice labels do not wrap (P9-AC-2)",
  );

  // P9-AC-3: segmented group wrapper + filled selected pill styling.
  const groupRules = rules.filter((rule) => /\.segmented-group\b/.test(rule.selector));
  assert.ok(
    groupRules.length > 0,
    "src/app/globals.css must define a .segmented-group wrapper for segmented controls (P9-AC-3)",
  );
  const groupBodies = groupRules.map((rule) => rule.body).join("\n");
  assert.match(
    groupBodies,
    /display\s*:\s*(inline-)?flex/i,
    ".segmented-group must be a flex segment group (P9-AC-3)",
  );
  assert.match(
    groupBodies,
    /flex-wrap\s*:\s*nowrap/i,
    ".segmented-group must keep its pills on one row (P9-AC-3)",
  );

  const selectedRules = rules.filter((rule) => {
    const parts = selectorParts(rule.selector);
    return parts.some((part) => {
      const hasSegmented = /\.btn-segmented\b|\.segmented-group\b/.test(part);
      const hasSelected =
        /\[aria-pressed\s*=\s*["']?true["']?\]/.test(part) ||
        /\[aria-selected\s*=\s*["']?true["']?\]/.test(part) ||
        /\[aria-checked\s*=\s*["']?true["']?\]/.test(part) ||
        /\.is-selected\b/.test(part);
      return hasSegmented && hasSelected;
    });
  });
  assert.ok(
    selectedRules.length > 0,
    'globals.css must style selected segmented pills via .btn-segmented[aria-pressed="true"] (or aria-selected/aria-checked) (P9-AC-3)',
  );
  const selectedBodies = selectedRules.map((rule) => rule.body).join("\n");
  const selectedFill = /background(?:-color)?\s*:\s*([^;]+)/i.exec(selectedBodies)?.[1]?.trim() ?? "";
  assert.ok(
    selectedFill.length > 0 && !/^(transparent|none|inherit|unset|initial)$/i.test(selectedFill),
    `selected segmented pills must use a filled (non-transparent) background, found: ${selectedFill || "(none)"} (P9-AC-3)`,
  );

  // P9-AC-4: new-entry highlight with a static visual cue plus brief motion.
  const highlightRules = rules.filter((rule) =>
    /\.entry-new\b|\[data-entry-new\s*=\s*["']?true["']?\]/.test(rule.selector),
  );
  assert.ok(
    highlightRules.length > 0,
    'globals.css must define a .entry-new or [data-entry-new="true"] highlight rule for newly added/re-logged/confirmed entries (P9-AC-4)',
  );
  const highlightBodies = highlightRules.map((rule) => rule.body).join("\n");
  assert.match(
    highlightBodies,
    /(background(?:-color)?|border(?:-color)?|box-shadow|outline)\s*:/i,
    "new-entry highlight must define a static visual cue (background/border/box-shadow/outline) so it remains visible under reduced motion (P9-AC-4)",
  );
  assert.match(
    highlightBodies,
    /(animation|transition)\s*:/i,
    "new-entry highlight must define a brief animation/transition (P9-AC-4)",
  );
  const reduced = extractMediaBlock(css, "@media (prefers-reduced-motion: reduce)");
  assert.ok(
    reduced,
    "globals.css must keep @media (prefers-reduced-motion: reduce) (P9-AC-4)",
  );
  assert.ok(
    /\.entry-new\b|\[data-entry-new/.test(reduced),
    "prefers-reduced-motion: reduce must explicitly cover the new-entry highlight selector (P9-AC-4)",
  );
  const reducesAnimations =
    /animation\s*:\s*(none|0s|0ms|0\.01ms)/i.test(reduced) ||
    /animation-duration\s*:\s*(0s|0ms|0\.01ms)/i.test(reduced);
  const reducesTransitions =
    /transition\s*:\s*(none|0s|0ms|0\.01ms)/i.test(reduced) ||
    /transition-duration\s*:\s*(0s|0ms|0\.01ms)/i.test(reduced);
  assert.ok(
    reducesAnimations && reducesTransitions,
    "prefers-reduced-motion: reduce must disable animation and transition timing for the highlight (P9-AC-4)",
  );

  // P9-AC-5: shared :focus-visible ring for form controls (not only .btn).
  const focusVisibleRules = rules.filter((rule) => rule.selector.includes(":focus-visible"));
  const coversToken = (token) =>
    focusVisibleRules.some((rule) =>
      selectorParts(rule.selector).some((part) => {
        const tokenRe = new RegExp(
          `(^|[\\s>+~(])${token}(?=$|[\\s.:#\\[>+~)])`,
        );
        const wildcardRe = /(^|[\s>+~,(])\*(?=$|[\s.:#\[>+~,)])/;
        return tokenRe.test(part) || wildcardRe.test(part);
      }),
    );
  for (const token of ["input", "select", "textarea"]) {
    assert.ok(
      coversToken(token),
      `globals.css must define a :focus-visible ring covering ${token} controls (P9-AC-5)`,
    );
  }
  const formRingRule = focusVisibleRules.some((rule) => {
    const touchesForm = /input|select|textarea|\*/.test(rule.selector);
    if (!touchesForm) return false;
    const outline = /outline\s*:\s*([^;]+)/i.exec(rule.body)?.[1] ?? "";
    const outlineOk =
      outline.trim().length > 0 &&
      !/^(none|0)(\s|$)/i.test(outline.trim()) &&
      /(\d*\.?\d+)(px|rem)/.test(outline);
    const shadow = /box-shadow\s*:\s*([^;]+)/i.exec(rule.body)?.[1] ?? "";
    const shadowOk = shadow.trim().length > 0 && shadow.trim().toLowerCase() !== "none";
    return outlineOk || shadowOk;
  });
  assert.ok(
    formRingRule,
    "form-control :focus-visible rules must draw a visible outline (>=1px explicitly sized, expected >=2px) or box-shadow ring (P9-AC-5)",
  );
});

test("P9-AC-1/P9-AC-2/P9-AC-4/P9-AC-5/P9-AC-6: disclosure/composer/segmented/highlight structure and Phase 9 baseline guard", () => {
  const srcFiles = walkFiles(path.join(root, "src"), [".tsx", ".ts"]);
  const allSrc = srcFiles.map((file) => readFileSync(file, "utf8")).join("\n");

  // P9-AC-1: accessible disclosure controls for the three advanced panels
  // (History & Trends, TDEE calculator, Settings) alongside Favorites & Recent.
  const expandedCount = (allSrc.match(/aria-expanded\s*=/g) || []).length;
  assert.ok(
    expandedCount >= 4,
    `dashboard must render aria-expanded disclosure controls for Favorites & Recent plus History & Trends, TDEE calculator and Settings (found ${expandedCount}) (P9-AC-1)`,
  );
  const controlsCount = (allSrc.match(/aria-controls\s*=/g) || []).length;
  assert.ok(
    controlsCount >= 3,
    `History & Trends, TDEE calculator and Settings disclosure controls must expose aria-controls (found ${controlsCount}) (P9-AC-1)`,
  );

  // P9-AC-2: bottom composer action row class.
  assert.match(
    allSrc,
    /\bcomposer-actions\b/,
    "the bottom composer must render the Manual/Estimate/Photo/Barcode/Voice controls inside a .composer-actions row (P9-AC-2)",
  );

  // P9-AC-3: segmented groups.
  assert.match(
    allSrc,
    /\bsegmented-group\b/,
    "the 7/30-day window and Label/Meal-photo controls must be wrapped in .segmented-group role=group containers (P9-AC-3)",
  );

  // P9-AC-4: new-entry marker in source.
  assert.match(
    allSrc,
    /data-entry-new|entry-new/,
    'newly added/re-logged/confirmed entries must carry a data-entry-new="true" marker or .entry-new highlight class (P9-AC-4)',
  );

  // P9-AC-5: no positive tabindex anywhere in the dashboard source.
  assert.ok(
    !/tabIndex\s*=\s*\{\s*[1-9]\d*\s*\}/.test(allSrc),
    "dashboard source must not use positive tabIndex values (natural DOM keyboard order required) (P9-AC-5)",
  );

  // P9-AC-6: baseline dependency/migration/script guard.
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 9 must not add or change runtime dependencies (P9-AC-6 / program decision 5)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf", "test"]) {
    assert.ok(
      pkg.scripts?.[script],
      `package.json must keep the ${script} validation script (P9-AC-6)`,
    );
  }
  assert.match(
    pkg.scripts.test,
    /tests\/\*\.test\.mjs/,
    "npm test must keep running tests/*.test.mjs (P9-AC-6)",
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
    "Phase 9 must not add SQL migrations (P9-AC-6 / program decision 5)",
  );

  // Phase 9 acceptance contract + manual validation are recorded in TASKS.md.
  const tasks = readRel("TASKS.md");
  assert.match(
    tasks,
    /Phase 9 acceptance contract \(2026-12-24\)/,
    "TASKS.md must record the Phase 9 acceptance contract (P9-AC-6)",
  );
  assert.match(
    tasks,
    /Phase 9 manual validation/i,
    "TASKS.md must record deferred Phase 9 manual validation procedures (P9-AC-6)",
  );
});
