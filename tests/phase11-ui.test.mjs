import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 11 / P11-T4 (P11-AC-4, P11-AC-5) static/structural contracts.
// Behavioral UI/hero checks live in e2e/phase11.spec.ts.
// Covers:
// - dedicated collapsible Gym cardio card module directly below
//   EntriesSection and before Favorites/History/Manual/TDEE/Settings;
// - disclosure attributes, unique labels, machine chooser, live estimate,
//   inline role="alert" validation, busy/success controls, edit/delete rows;
// - Dashboard passes cardioKcalTotal through DashboardTopLazy to DashboardTop,
//   which renders Burned/Net only when cardioKcalTotal > 0 while keeping the
//   existing hero/macro markup;
// - food trend/gamification/TDEE modules remain cardio-free.
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function requireSource(rel, label) {
  const abs = path.join(root, rel);
  assert.ok(
    existsSync(abs),
    `${rel} must exist (${label}; see TASKS.md "Phase 11 acceptance contract (2026-12-28)")`,
  );
  const src = readFileSync(abs, "utf8");
  assert.ok(src.trim().length > 0, `${rel} must not be empty (${label})`);
  return src;
}

function walkFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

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

test("P11-AC-4/P11-T4: Dashboard renders the dedicated Gym cardio card directly below EntriesSection and before Favorites/History/Manual/TDEE/Settings", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");
  const cardio = requireSource("src/app/GymCardioSection.tsx", "Gym cardio card module");

  assert.match(
    cardio,
    /export\s+(?:function|const)\s+GymCardioSection\b|export\s+default\s+function\s+GymCardioSection\b/,
    "src/app/GymCardioSection.tsx must export a GymCardioSection component (P11-AC-4)",
  );
  assert.match(
    dashboard,
    /from\s+["'](?:\.\/|@\/app\/)GymCardioSection["']/,
    "Dashboard.tsx must import GymCardioSection from ./GymCardioSection (P11-AC-4)",
  );
  assert.match(
    dashboard,
    /<GymCardioSection\b/,
    "Dashboard.tsx must render <GymCardioSection ... /> (P11-AC-4)",
  );

  const order = [
    ["<EntriesSectionLazy", /<EntriesSection(?:Lazy)?\b/],
    ["<GymCardioSection", /<GymCardioSection\b/],
    ["<FavoritesSection", /<FavoritesSection\b/],
    ["<HistoryTrendsSection", /<HistoryTrendsSection\b/],
    ["<ManualEntryForm", /<ManualEntryForm\b/],
    ["<TdeeCalculator", /<TdeeCalculator\b/],
    ["<SettingsPanel", /<SettingsPanel\b/],
  ];
  const indices = order.map(([label, re]) => {
    const m = re.exec(dashboard);
    assert.ok(m, `Dashboard.tsx must render ${label} (P11-AC-4)`);
    return { label, index: m.index };
  });
  for (let i = 1; i < indices.length; i += 1) {
    assert.ok(
      indices[i - 1].index < indices[i].index,
      `${indices[i - 1].label} must render before ${indices[i].label}; expected Gym cardio card directly below the day's food entries and before Favorites & Recent / History & Trends / Manual entry / TDEE / Settings (P11-AC-4)`,
    );
  }

  const tag = extractJsxTag(dashboard, "GymCardioSection");
  assert.ok(tag, "Dashboard.tsx must render a <GymCardioSection ... /> tag (P11-AC-4)");
  assert.match(tag, /\bdate\s*=/, "Dashboard must pass the viewed date to GymCardioSection (P11-AC-4)");
  assert.match(tag, /\bonSnapshot\s*=/, "Dashboard must pass onSnapshot to GymCardioSection so mutations refresh the snapshot (P11-AC-4)");
  assert.match(tag, /\bonAnnounce\s*=/, "Dashboard must pass onAnnounce to GymCardioSection for aria-live success announcements (P11-AC-4)");
});

test("P11-AC-4/P11-T4: Gym cardio card implements disclosure, exact labels, machine chooser, live estimate, validation, edit/delete and aria-live contracts", () => {
  const srcFiles = walkFiles(path.join(root, "src"), [".ts", ".tsx"]);
  const allSrc = srcFiles.map((file) => readFileSync(file, "utf8")).join("\n");
  const cardFiles = srcFiles.filter((file) => readFileSync(file, "utf8").includes("gym-cardio-panel"));
  assert.ok(
    cardFiles.length > 0,
    'the Gym cardio card source must render the disclosure panel id/controls token "gym-cardio-panel" (P11-AC-4)',
  );
  const cardioAppFiles = srcFiles.filter((file) =>
    /\/src\/app\//.test(file.replaceAll("\\", "/")) && /cardio/i.test(file),
  );
  const cardRelatedFiles = [...new Set([...cardFiles, ...cardioAppFiles])];
  const cardSrc = cardRelatedFiles.map((file) => readFileSync(file, "utf8")).join("\n");
  const appCardioSrc = cardioAppFiles.map((file) => readFileSync(file, "utf8")).join("\n");

  const requiredCardTokens = [
    "Gym cardio",
    "aria-expanded",
    "aria-controls",
    "gym-cardio-panel",
    "Technogym bike",
    "Treadmill",
    "Cardio age (years)",
    "Cardio weight (kg)",
    "Duration (minutes)",
    "Resistance level (1\u201325)",
    "Cadence (RPM, optional)",
    "Incline (degrees)",
    "Speed (km/h)",
    "Distance (km, optional)",
    "Estimated burn:",
    "Log session",
    "Save changes",
    "Cancel",
    "Edit",
    "Delete",
  ];
  for (const token of requiredCardTokens) {
    assert.ok(
      cardSrc.includes(token) || allSrc.includes(token),
      `Gym cardio card must implement token/label/control "${token}" (P11-AC-4)`,
    );
  }
  assert.match(
    cardSrc,
    /role\s*=\s*(?:"alert"|'alert'|\{\s*["']alert["']\s*\})/,
    'Gym cardio card must render inline validation errors with role="alert" (P11-AC-4)',
  );
  assert.match(
    cardSrc,
    /\b(aria-busy|busy|disabled)\b/,
    "Gym cardio card must implement a busy/disabled guard for submit (P11-AC-4)",
  );
  assert.match(
    appCardioSrc,
    /\bonAnnounce\b|\bannounce\s*\(/,
    "Gym cardio card/actions must announce success through the existing aria-live status callback (P11-AC-4)",
  );
  assert.match(
    allSrc,
    /\bcalculateCardioKcal\b/,
    "Gym cardio UI must compute the live estimate via calculateCardioKcal (P11-AC-4)",
  );
  assert.match(
    allSrc,
    /\bresolveCardioPresets\b/,
    "Gym cardio UI must seed age/weight presets via resolveCardioPresets (P11-AC-4)",
  );
  for (const fn of ["logCardioSession", "editCardioSession", "deleteCardioSessionAction"]) {
    assert.ok(
      allSrc.includes(fn),
      `Gym cardio UI flow must call the ${fn} server action (P11-AC-4)`,
    );
  }
  for (const cardFile of cardRelatedFiles) {
    const text = readFileSync(cardFile, "utf8");
    assert.ok(
      !/tabIndex\s*=\s*\{\s*[1-9]\d*\s*\}/.test(text),
      `${path.relative(root, cardFile)} must not use positive tabIndex values (keyboard operable in DOM order) (P11-AC-4)`,
    );
  }
});

test("P11-AC-5/P11-T4: Dashboard passes cardioKcalTotal through DashboardTopLazy to DashboardTop, which renders Burned/Net only when cardio > 0 using r0 rounding", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");
  const topLazy = requireSource("src/app/DashboardTopLazy.tsx", "hero lazy wrapper");
  const top = requireSource("src/app/DashboardTop.tsx", "hero component");

  assert.match(
    dashboard,
    /\bcardioKcalTotal\b/,
    "Dashboard.tsx must pass the viewed day's cardioKcalTotal to the hero (P11-AC-5)",
  );
  const lazyTag = extractJsxTag(dashboard, "DashboardTopLazy");
  assert.ok(lazyTag, "Dashboard.tsx must render <DashboardTopLazy ... /> (P11-AC-5)");
  assert.match(
    lazyTag,
    /\bcardioKcalTotal\s*=/,
    "Dashboard must pass cardioKcalTotal to <DashboardTopLazy> (P11-AC-5)",
  );

  assert.match(
    topLazy,
    /\bcardioKcalTotal\b/,
    "DashboardTopLazy must accept and forward cardioKcalTotal (P11-AC-5)",
  );
  const topTag = extractJsxTag(topLazy, "DashboardTop");
  assert.ok(topTag, "DashboardTopLazy must render <DashboardTop ... /> (P11-AC-5)");
  assert.match(
    topTag,
    /\bcardioKcalTotal\s*=/,
    "DashboardTopLazy must forward cardioKcalTotal to <DashboardTop> (P11-AC-5)",
  );
  assert.ok(
    topLazy.includes("Burned:") && topLazy.includes("Net:"),
    "DashboardTopLazy server-rendered fallback hero must show Burned/Net when the server-rendered day has cardio > 0 (P11-AC-5)",
  );

  assert.match(
    top,
    /\bcardioKcalTotal\b/,
    "DashboardTop must accept cardioKcalTotal (P11-AC-5)",
  );
  assert.match(
    top,
    /cardioKcalTotal\s*>\s*0/,
    "DashboardTop must render Burned/Net only when cardioKcalTotal > 0 (P11-AC-5)",
  );
  assert.match(
    top,
    /Burned:/,
    "DashboardTop hero must show Burned: N kcal when cardio > 0 (P11-AC-5)",
  );
  assert.match(
    top,
    /Net:/,
    "DashboardTop hero must show Net: M kcal when cardio > 0 (P11-AC-5)",
  );
  assert.match(
    top,
    /totals\.kcal\s*-\s*cardioKcalTotal|cardioKcalTotal\s*-\s*totals\.kcal/,
    "Net must be computed from the food kcal total minus cardio kcal (may be negative) (P11-AC-5)",
  );
  assert.match(
    top,
    /r0\s*\(/,
    "Burned and Net values must be formatted with r0 rounding (P11-AC-5)",
  );

  // Existing hero ring/status/macros markup stays intact.
  for (const token of ["hero-panel", "calorie-ring", "status-chip", "MacroBar", "hero-kcal", "hero-target"]) {
    assert.ok(
      top.includes(token),
      `DashboardTop must preserve existing hero markup token "${token}" (P11-AC-5)`,
    );
  }
});

test("P11-AC-5/P11-T4: food trends, gamification, streak/dots/badges/XP and TDEE modules stay cardio-free", () => {
  for (const rel of ["src/lib/trends.ts", "src/lib/gamification.ts", "src/lib/tdee.ts"]) {
    const src = readRel(rel);
    assert.ok(
      !/cardio/i.test(src),
      `${rel} must remain food-only and never reference cardio kcal/sessions (P11-AC-5)`,
    );
  }
  for (const rel of [
    "src/app/TdeeCalculator.tsx",
    "src/app/TdeeCalculatorBody.tsx",
    "src/app/HistoryTrendsSection.tsx",
    "src/app/HistoryTrendsBody.tsx",
  ]) {
    const src = readRel(rel);
    assert.ok(
      !/cardio/i.test(src),
      `${rel} must not add cardio kcal to TDEE or 7/30-day history charts (P11-AC-5)`,
    );
  }
});
