import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 10 / P10-T2, P10-T3.
// Covers the structural ownership/isolation contracts for:
// - P10-AC-2: MealComposer owns mealText/forceWebSearch state and the fixed
//   composer controls; Dashboard root no longer owns that state/markup.
// - P10-AC-3: VoiceRecordingPanel owns the elapsed timer state/interval and
//   clears it on stop/unmount; Dashboard root no longer owns it.
// - P10-AC-4: History & Trends, TDEE calculator and Settings live in their
//   own memoized component modules and are rendered by Dashboard.
// Browser render-count isolation (CDP coverage) lives in e2e/phase10.spec.ts.
// Contracts assumed: see TASKS.md "Phase 10 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

function requireSource(rel, label) {
  const abs = path.join(root, rel);
  assert.ok(
    existsSync(abs),
    `${rel} must exist as the dedicated ${label} component module for Phase 10 render isolation (see TASKS.md Phase 10 acceptance contract)`,
  );
  const src = readFileSync(abs, "utf8");
  assert.ok(src.trim().length > 0, `${rel} must not be empty (${label})`);
  return src;
}

function assertImportedAndRendered(dashboard, name) {
  const importRe = new RegExp(
    `from\\s+["'](?:\\.\\/|@\\/app\\/)${name}["']|from\\s+["'](?:\\.\\/components\\/|@\\/components\\/)${name}["']`,
  );
  assert.match(
    dashboard,
    importRe,
    `Dashboard.tsx must import ${name} from its dedicated module (P10-AC-2/P10-AC-3/P10-AC-4)`,
  );
  assert.match(
    dashboard,
    new RegExp(`<${name}\\b`),
    `Dashboard.tsx must render <${name} ... /> (P10-AC-2/P10-AC-3/P10-AC-4)`,
  );
}

test("P10-AC-2/P10-T2: MealComposer module owns mealText/forceWebSearch state and the fixed composer controls, not Dashboard root", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");
  const composer = requireSource("src/app/MealComposer.tsx", "meal composer");

  assert.match(
    composer,
    /function\s+MealComposer\s*\(/,
    "src/app/MealComposer.tsx must declare a function component named MealComposer so dev coverage/stack names stay identifiable (P10-AC-2)",
  );
  assert.match(composer, /\bexport\b/, "MealComposer must be exported (P10-AC-2)");
  assert.match(
    composer,
    /useState\s*(?:<[^>]+>\s*)?\(\s*["'`]\s*["'`]\s*\)|\buseState\b/,
    "MealComposer must use React state hooks for its local input state (P10-AC-2)",
  );
  assert.match(
    composer,
    /const\s*\[\s*mealText\s*,\s*setMealText\s*\]\s*=\s*useState/,
    "MealComposer must own the mealText useState inside the composer component (P10-AC-2)",
  );
  assert.match(
    composer,
    /const\s*\[\s*forceWebSearch\s*,\s*setForceWebSearch\s*\]\s*=\s*useState/,
    "MealComposer must own the forceWebSearch useState inside the composer component (P10-AC-2)",
  );

  for (const token of [
    "composer-actions",
    "Meal description",
    "Force web search",
    "Manual",
    "Estimate",
    "Photo",
    "Barcode",
    "Voice",
  ]) {
    assert.ok(
      composer.includes(token),
      `MealComposer must render the composer control/markup token "${token}" (P10-AC-2)`,
    );
  }
  assert.match(
    composer,
    /className\s*=\s*(?:"[^"]*\bcomposer\b[^"]*"|'[^']*\bcomposer\b[^']*'|\{`[^`]*\bcomposer\b[^`]*`\})/,
    "MealComposer must own the fixed .composer bar markup (P10-AC-2)",
  );

  assert.ok(
    !/\bmealText\b/.test(dashboard),
    "Dashboard.tsx must not own or reference mealText state; it must live inside MealComposer (P10-AC-2)",
  );
  assert.ok(
    !/\bforceWebSearch\b/.test(dashboard),
    "Dashboard.tsx must not own or reference forceWebSearch state; it must live inside MealComposer (P10-AC-2)",
  );
  assert.ok(
    !/className\s*=\s*(?:"composer"|'composer'|`composer`)/.test(dashboard),
    "Dashboard.tsx must not render the .composer bar markup inline; MealComposer owns it (P10-AC-2)",
  );
  assertImportedAndRendered(dashboard, "MealComposer");
});

test("P10-AC-3/P10-T2: VoiceRecordingPanel owns timer state/interval with stop/unmount cleanup, not Dashboard root", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");
  const voice = requireSource("src/app/VoiceRecordingPanel.tsx", "voice recording panel");

  assert.match(
    voice,
    /function\s+VoiceRecordingPanel\s*\(/,
    "src/app/VoiceRecordingPanel.tsx must declare a function component named VoiceRecordingPanel (P10-AC-3)",
  );
  assert.match(voice, /\bexport\b/, "VoiceRecordingPanel must be exported (P10-AC-3)");
  assert.match(
    voice,
    /const\s*\[\s*\w*(?:elapsed|seconds|timer)\w*\s*,\s*set\w+\s*\]\s*=\s*useState/i,
    "VoiceRecordingPanel must own the elapsed timer useState inside the panel component (P10-AC-3)",
  );
  assert.match(
    voice,
    /\bsetInterval\s*\(/,
    "VoiceRecordingPanel must own the 4Hz timer interval (P10-AC-3)",
  );
  assert.match(
    voice,
    /\bclearInterval\s*\(/,
    "VoiceRecordingPanel must clear the timer interval on stop/unmount (P10-AC-3)",
  );
  assert.match(
    voice,
    /\(\s*\)\s*=>\s*(?:\{\s*)?(?:(?:window|globalThis)\.)?clearInterval\s*\(/,
    "VoiceRecordingPanel must clear the timer interval from a cleanup callback, e.g. return () => clearInterval(...), so stop/unmount clears the timer (P10-AC-3)",
  );
  for (const token of ["Voice recording", "Recording", "Stop recording"]) {
    assert.ok(
      voice.includes(token),
      `VoiceRecordingPanel must render the voice panel UI token "${token}" (P10-AC-3)`,
    );
  }

  assert.ok(
    !/\bsetInterval\s*\(/.test(dashboard),
    "Dashboard.tsx must not own the voice timer setInterval; it must live inside VoiceRecordingPanel (P10-AC-3)",
  );
  assert.ok(
    !/\bvoiceElapsed\b/.test(dashboard),
    "Dashboard.tsx must not own voiceElapsed state; it must live inside VoiceRecordingPanel (P10-AC-3)",
  );
  assert.ok(
    !/\bvoiceTimerRef\b/.test(dashboard),
    "Dashboard.tsx must not own voiceTimerRef; the interval lives inside VoiceRecordingPanel (P10-AC-3)",
  );
  assertImportedAndRendered(dashboard, "VoiceRecordingPanel");
});

test("P10-AC-4/P10-T3: History & Trends, TDEE calculator and Settings are split into dedicated memoized component modules", () => {
  const dashboard = readRel("src/app/Dashboard.tsx");
  const sections = [
    { name: "HistoryTrendsSection", marker: "history-trends-panel" },
    { name: "TdeeCalculator", marker: "tdee-panel" },
    { name: "SettingsPanel", marker: "settings-panel" },
  ];

  for (const { name, marker } of sections) {
    const rel = `src/app/${name}.tsx`;
    const src = requireSource(rel, `${name} section`);

    assert.match(
      src,
      new RegExp(`function\\s+${name}\\s*\\(`),
      `${rel} must declare a component function named ${name} (P10-AC-4)`,
    );
    assert.match(src, /\bexport\b/, `${rel} must export ${name} (P10-AC-4)`);
    assert.match(
      src,
      /\bmemo\s*\(/,
      `${rel} must memoize ${name} with React.memo/memo so unrelated Dashboard/form changes do not rerender it (P10-AC-4)`,
    );
    assert.ok(
      src.includes(marker),
      `${rel} must render the existing panel id "${marker}" (disclosure/accessibility contract preserved) (P10-AC-4)`,
    );

    assert.ok(
      !new RegExp(`function\\s+${name}\\s*\\(`).test(dashboard),
      `Dashboard.tsx must not keep the old inline ${name} component definition; it lives in ${rel} (P10-AC-4)`,
    );
    assert.ok(
      !dashboard.includes(marker),
      `Dashboard.tsx must not keep ${name}'s inline markup/id "${marker}"; it lives in ${rel} (P10-AC-4)`,
    );
    assertImportedAndRendered(dashboard, name);
  }
});
