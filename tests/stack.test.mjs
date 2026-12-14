import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

// AC-35 (T1/T2): the implemented stack is verifiable from the manifest.
// AC-3 support (T1/T10): no secret-looking values in committed config.
test("AC-35: package.json declares Next.js, React, TypeScript, Tailwind and tsconfig exists", () => {
  const pkgPath = path.join(root, "package.json");
  assert.ok(existsSync(pkgPath), "package.json must exist");
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const deps = {
    ...(pkg.dependencies ?? {}),
    ...(pkg.devDependencies ?? {}),
  };
  for (const name of ["next", "react", "typescript", "tailwindcss"]) {
    assert.ok(
      name in deps,
      `package.json must declare dependency "${name}" (found: ${
        Object.keys(deps).join(", ") || "none"
      })`
    );
  }
  assert.ok(
    existsSync(path.join(root, "tsconfig.json")),
    "tsconfig.json must exist"
  );
});

test("AC-3/AC-35: .env.example lists variable names with no secret values", () => {
  const examplePath = path.join(root, ".env.example");
  assert.ok(existsSync(examplePath), ".env.example must exist (names only)");
  const text = readFileSync(examplePath, "utf8");
  for (const name of [
    "OPENCODE_GO_API_KEY",
    "OPENCODE_GO_MODEL",
    "OPENROUTER_API_KEY",
    "OPENROUTER_MODEL",
    "TRANSCRIPTION_MODEL",
    "TAVILY_API_KEY",
    "FIRECRAWL_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "APP_PASSCODE_HASH",
  ]) {
    assert.ok(text.includes(name), `.env.example must list ${name}`);
  }
  assert.ok(
    !/sk-[A-Za-z0-9_-]{16,}/.test(text),
    ".env.example must not contain an API-key-shaped secret value"
  );
  assert.ok(
    !/eyJ[A-Za-z0-9_-]{20,}\./.test(text),
    ".env.example must not contain a JWT-shaped secret value"
  );
});
