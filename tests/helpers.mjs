import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));

// Acceptance contract loader (see TASKS.md "Acceptance tests" assumptions).
// A missing module/export is an assertion failure with a precise message,
// so the red suite reports the unmet criterion rather than a load error.
export async function loadModule(relFromTestsDir, expectedExports) {
  const absPath = path.join(here, relFromTestsDir);
  let mod;
  try {
    mod = await import(pathToFileURL(absPath).href);
  } catch (err) {
    assert.fail(
      `expected module ${relFromTestsDir} to exist and load ` +
        `(${err && err.code ? err.code : err && err.message}); ` +
        `implementation does not exist yet (red by design)`
    );
  }
  for (const name of expectedExports) {
    assert.equal(
      typeof mod[name],
      "function",
      `${relFromTestsDir} must export a function named ${name}`
    );
  }
  return mod;
}

export function approx(actual, expected, tolerance, label) {
  assert.ok(
    typeof actual === "number" && Number.isFinite(actual),
    `${label}: expected a finite number, got ${actual}`
  );
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `${label}: expected ${expected} +/- ${tolerance}, got ${actual}`
  );
}
