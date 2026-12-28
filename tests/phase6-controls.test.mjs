import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 6 / P6-T1, P6-T3, P6-T4.
// Covers the static/structural parts of P6-AC-1 (global control system in
// src/app/globals.css + shared class usage in Dashboard.tsx), P6-AC-6
// (composer-height driven toast placement contract) and P6-AC-7 (no new
// runtime dependencies, no new SQL migrations, validation scripts intact).
// Behavioral/touch-target checks live in e2e/phase6.spec.ts.
// Contracts assumed: see TASKS.md "Phase 6 acceptance contract (2026-12-23)".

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

function selectorList(selector) {
  return selector.split(",").map((part) => part.trim());
}

function hasSelectorToken(selector, token) {
  return selectorList(selector).some((part) => {
    const re = new RegExp(`(^|[\\s>+~])${token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?=$|[\\s.:#\\[>+~])`);
    return re.test(part);
  });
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

// Extract opening JSX tags for a given element name, respecting quotes and
// brace depth so arrow functions inside attributes (onClick={() => ...}) do
// not terminate the tag early.
function extractJsxTags(src, tagName) {
  const tags = [];
  const needle = `<${tagName}`;
  let idx = src.indexOf(needle);
  while (idx !== -1) {
    const nextChar = src[idx + needle.length] ?? "";
    if (/[A-Za-z0-9_-]/.test(nextChar)) {
      idx = src.indexOf(needle, idx + needle.length);
      continue;
    }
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
    tags.push(src.slice(idx, i + 1));
    idx = src.indexOf(needle, i + 1);
  }
  return tags;
}

function classNameExpr(tag) {
  const m = /className\s*=\s*(?:"([^"]*)"|'([^']*)'|\{([\s\S]*?)\})/.exec(tag);
  if (!m) return null;
  return m[1] ?? m[2] ?? m[3] ?? "";
}

function walkFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

test("P6-AC-1/P6-T1: globals.css defines one reusable control system with pressed, focus-visible, disabled/busy, segmented, transition and reduced-motion rules", () => {
  const css = stripComments(readRel("src/app/globals.css"));
  const rules = parseRules(css);

  const requiredClasses = [
    ".btn",
    ".btn-primary",
    ".btn-secondary",
    ".btn-ghost",
    ".btn-destructive",
    ".btn-segmented",
  ];
  for (const cls of requiredClasses) {
    const escaped = cls.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const defined = rules.some((rule) => new RegExp(`${escaped}(?=$|[\\s.:#\\[,{])`).test(rule.selector));
    assert.ok(
      defined,
      `src/app/globals.css must define a reusable ${cls} control class (P6-AC-1)`,
    );
  }

  const btnBaseRules = rules.filter((rule) => hasSelectorToken(rule.selector, ".btn"));
  assert.ok(btnBaseRules.length > 0, "globals.css must contain .btn base rules");

  // Shared sizing: >=44px touch target on the base control.
  const baseMinHeight = btnBaseRules.some((rule) => {
    const m = /min-height\s*:\s*([\d.]+)px/i.exec(rule.body);
    return m && Number(m[1]) >= 44;
  });
  assert.ok(
    baseMinHeight,
    "the .btn base class must set min-height >= 44px so controls share a >=44px touch target (P6-AC-1/P6-AC-2)",
  );

  // Short transition on the base control (<= 300ms, > 0).
  const transitionBodies = btnBaseRules.map((rule) => rule.body).join("\n");
  const durations = [...transitionBodies.matchAll(/(?:transition(?:-duration)?\s*:[^;]*?)(\d*\.?\d+)(ms|s)\b/gi)]
    .map((m) => (m[2] === "s" ? Number(m[1]) * 1000 : Number(m[1])));
  assert.ok(
    durations.length > 0,
    ".btn must declare a short transition (e.g. transition: transform 120ms ease) (P6-AC-1)",
  );
  assert.ok(
    durations.some((ms) => ms > 0 && ms <= 300),
    `.btn transition duration must be short (1-300ms), found: ${durations.join(", ")}ms (P6-AC-1)`,
  );

  // Pressed state: translateY >= 1px AND scale < 1, or equivalent inset shadow.
  const activeRules = rules.filter(
    (rule) => hasSelectorToken(rule.selector, ".btn") && rule.selector.includes(":active"),
  );
  assert.ok(
    activeRules.length > 0,
    "globals.css must define a .btn:active pressed state (P6-AC-1)",
  );
  const pressedInward = activeRules.some((rule) => {
    const transform = /transform\s*:\s*([^;]+)/i.exec(rule.body)?.[1] ?? "";
    const ty = /translateY\(\s*(-?[\d.]+)px\s*\)/i.exec(transform)?.[1];
    const scale = /scale\(\s*([\d.]+)\s*\)/i.exec(transform)?.[1];
    const movesInward =
      ty !== undefined && Number(ty) >= 1 && scale !== undefined && Number(scale) < 1;
    const insetShadow = /box-shadow\s*:[^;]*inset/i.test(rule.body);
    return movesInward || insetShadow;
  });
  assert.ok(
    pressedInward,
    ".btn:active must visibly move inward (translateY >= 1px and scale < 1, or an inset box-shadow) (P6-AC-1)",
  );

  // Focus-visible ring.
  const focusRules = rules.filter(
    (rule) => rule.selector.includes(":focus-visible") && hasSelectorToken(rule.selector, ".btn"),
  );
  assert.ok(
    focusRules.length > 0,
    "globals.css must define a .btn:focus-visible focus ring (P6-AC-1)",
  );
  const hasFocusRing = focusRules.some((rule) => {
    const outline = /outline\s*:\s*([^;]+)/i.exec(rule.body)?.[1]?.trim().toLowerCase() ?? "";
    const outlineOk =
      outline.length > 0 &&
      !/^(none|0)(\s|$)/.test(outline) &&
      /(\d*\.?\d+)(px|rem)/.test(outline);
    const shadow = /box-shadow\s*:\s*([^;]+)/i.exec(rule.body)?.[1]?.trim().toLowerCase() ?? "";
    const shadowOk = shadow.length > 0 && shadow !== "none";
    return outlineOk || shadowOk;
  });
  assert.ok(
    hasFocusRing,
    ".btn:focus-visible must draw a visible outline or box-shadow ring (P6-AC-1)",
  );

  // Disabled and aria-busy: dimmed and blocks interaction.
  const disabledRules = rules.filter(
    (rule) =>
      hasSelectorToken(rule.selector, ".btn") &&
      (rule.selector.includes(":disabled") || rule.selector.includes("[aria-busy")),
  );
  assert.ok(
    disabledRules.some((rule) => rule.selector.includes(":disabled")),
    "globals.css must style .btn:disabled (P6-AC-1)",
  );
  assert.ok(
    disabledRules.some((rule) => /\[aria-busy\s*=\s*["']?true["']?\]/.test(rule.selector)),
    'globals.css must style .btn[aria-busy="true"] (P6-AC-1)',
  );
  const disabledBodies = disabledRules.map((rule) => rule.body).join("\n");
  const disabledOpacity = /opacity\s*:\s*([\d.]+)/i.exec(disabledBodies)?.[1];
  assert.ok(
    disabledOpacity !== undefined && Number(disabledOpacity) < 1,
    "disabled/[aria-busy] controls must be clearly dimmed with opacity < 1 (P6-AC-1)",
  );
  assert.ok(
    /pointer-events\s*:\s*none/i.test(disabledBodies) || /cursor\s*:\s*not-allowed/i.test(disabledBodies),
    "disabled/[aria-busy] controls must block interaction (pointer-events: none or cursor: not-allowed) (P6-AC-1)",
  );

  // Selected segmented control: distinct selected styling via aria-pressed or aria-selected.
  const selectedRules = rules.filter(
    (rule) =>
      hasSelectorToken(rule.selector, ".btn-segmented") &&
      (/\[aria-pressed\s*=\s*["']?true["']?\]/.test(rule.selector) ||
        /\[aria-selected\s*=\s*["']?true["']?\]/.test(rule.selector) ||
        /\.is-selected\b/.test(rule.selector)),
  );
  assert.ok(
    selectedRules.length > 0,
    'globals.css must style selected segmented controls (.btn-segmented[aria-pressed="true"] / [aria-selected="true"]) (P6-AC-1)',
  );
  assert.ok(
    selectedRules.some((rule) => /(background(?:-color)?|box-shadow|border-color)\s*:/i.test(rule.body)),
    "selected segmented controls must have a distinct selected fill/border (P6-AC-1)",
  );

  // Reduced motion override removes transition/animation timing.
  const reduced = extractMediaBlock(css, "@media (prefers-reduced-motion: reduce)");
  assert.ok(
    reduced,
    "globals.css must include @media (prefers-reduced-motion: reduce) (P6-AC-1)",
  );
  const reducesTransitions =
    /transition\s*:\s*(none|0s|0ms|0\.01ms)/i.test(reduced) ||
    /transition-duration\s*:\s*(0s|0ms|0\.01ms)/i.test(reduced);
  const reducesAnimations =
    /animation\s*:\s*(none|0s|0ms|0\.01ms)/i.test(reduced) ||
    /animation-duration\s*:\s*(0s|0ms|0\.01ms)/i.test(reduced);
  assert.ok(
    reducesTransitions && reducesAnimations,
    "prefers-reduced-motion: reduce must remove transform/animation transitions (transition/animation none or <=0.01ms) (P6-AC-1)",
  );

  // Form controls share the >=44px sizing base.
  const formControlRule = rules.find((rule) => {
    const sels = selectorList(rule.selector);
    const targets = (token) => sels.some((s) => new RegExp(`(^|\\s)${token}($|[\\s.:#\\[])`).test(s));
    return targets("input") && targets("select") && targets("textarea");
  });
  assert.ok(
    formControlRule,
    "globals.css must define a shared input, select, textarea base rule (P6-AC-1/P6-AC-2)",
  );
  const formMinHeight = /min-height\s*:\s*([\d.]+)px/i.exec(formControlRule.body)?.[1];
  assert.ok(
    formMinHeight !== undefined && Number(formMinHeight) >= 44,
    "shared input/select/textarea rule must set min-height >= 44px (P6-AC-2)",
  );
});

test("P6-AC-1/P6-T1: Dashboard.tsx uses shared control classes everywhere instead of inline green buttons or unstyled browser-default controls", () => {
  const src = readRel("src/app/Dashboard.tsx");

  assert.ok(
    !/#2da44e/i.test(src),
    "Dashboard.tsx must not contain mixed inline green (#2da44e) button/link styles; use the shared control classes (P6-AC-1)",
  );

  for (const tagName of ["button", "a"]) {
    const tags = extractJsxTags(src, tagName);
    assert.ok(tags.length > 0, `Dashboard.tsx should contain <${tagName}> controls`);
    const unstyled = tags.filter((tag) => {
      const cls = classNameExpr(tag);
      return !cls || !/\bbtn\b/.test(cls);
    });
    assert.deepEqual(
      unstyled,
      [],
      `every <${tagName}> in Dashboard.tsx must use the shared .btn control classes; unstyled/inline controls found:\n${unstyled.join("\n")}`,
    );
  }

  // Every aria-pressed segmented toggle (photo mode, 7/30-day window) uses .btn-segmented.
  const pressedTags = extractJsxTags(src, "button").filter((tag) => /aria-pressed\s*=/.test(tag));
  assert.ok(pressedTags.length > 0, "Dashboard.tsx should have aria-pressed segmented controls");
  const badSegmented = pressedTags.filter((tag) => {
    const cls = classNameExpr(tag) ?? "";
    return !/\bbtn-segmented\b/.test(cls);
  });
  assert.deepEqual(
    badSegmented,
    [],
    `aria-pressed segmented controls must use .btn-segmented; found:\n${badSegmented.join("\n")}`,
  );
});

test("P6-AC-6/P6-T3: polite aria-live status region exists and the toast/composer height contract is present", () => {
  const srcFiles = walkFiles(path.join(root, "src"), [".tsx", ".ts"]);
  const allSrc = srcFiles.map((file) => readFileSync(file, "utf8")).join("\n");
  assert.ok(
    /aria-live\s*=\s*(?:"polite"|'polite'|\{\s*["']polite["']\s*\})/.test(allSrc),
    'the dashboard must render a polite aria-live status region (aria-live="polite") (P6-AC-6)',
  );

  const dashboard = readRel("src/app/Dashboard.tsx");
  const css = stripComments(readRel("src/app/globals.css"));
  assert.match(
    dashboard,
    /--composer-height|composerHeight|composer-height/,
    "the fixed bottom composer must expose/measure its dynamic height (--composer-height / ResizeObserver) so the Undo toast can sit above it (P6-AC-6)",
  );
  assert.match(
    dashboard,
    /className\s*=\s*[^\n>]*\bcomposer\b/,
    "the fixed bottom composer must carry the shared composer class (P6-AC-6)",
  );
  assert.match(
    dashboard,
    /className\s*=\s*[^\n>]*\btoast\b/,
    "the Undo toast must carry the shared toast class (P6-AC-6)",
  );
  assert.match(
    css,
    /\.toast\b[\s\S]*?bottom\s*:\s*calc\([^;]*--composer-height/,
    "globals.css .toast must position the Undo toast above the composer using var(--composer-height) (P6-AC-6)",
  );
});

test("P6-AC-7/P6-T4: no runtime dependency or SQL migration is added and validation scripts remain wired", () => {
  const pkg = JSON.parse(readRel("package.json"));
  assert.deepEqual(
    pkg.dependencies,
    {
      "barcode-detector": "^3.2.6",
      next: "^16.5.1",
      react: "^19.3.1",
      "react-dom": "^19.3.1",
    },
    "Phase 6 must not add or change runtime dependencies (P6-AC-7)",
  );
  for (const script of ["gate", "test:e2e", "audit:secrets", "test:perf"]) {
    assert.ok(pkg.scripts?.[script], `package.json must keep the ${script} validation script (P6-AC-7)`);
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
    "Phase 6 must not add SQL migrations (P6-AC-7 / program decision 5)",
  );
});
