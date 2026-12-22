#!/usr/bin/env node
// Repeatable secrets audit (Phase 5, P5-T3, AC-3/AC-35).
// Scans tracked repo files, .env* handling, public/client files, and the
// .next/static production build output for server-only key names/values,
// NEXT_PUBLIC_ secret exposure, secret-shaped values, and committed env files.
// Supports: node scripts/audit-secrets.mjs [--root <dir>]

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(SCRIPT_DIR, "..");

const SECRET_NAMES = [
  "OPENCODE_GO_API_KEY",
  "OPENROUTER_API_KEY",
  "TAVILY_API_KEY",
  "FIRECRAWL_API_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "APP_PASSCODE_HASH",
];

const SECRET_NAME_RE = new RegExp(`\\b(?:${SECRET_NAMES.join("|")})\\b`);
const NEXT_PUBLIC_SECRET_RE = new RegExp(`NEXT_PUBLIC_(?:${SECRET_NAMES.join("|")})`);
const NEXT_PUBLIC_ANY_RE = /\bNEXT_PUBLIC_/;

const SECRET_VALUE_PATTERNS = [
  { label: "sk- API key", re: /sk-[A-Za-z0-9_-]{16,}/ },
  { label: "JWT token", re: /eyJ[A-Za-z0-9_-]{20,}\./ },
  { label: "scrypt passcode hash", re: /scrypt:[0-9a-fA-F]{16,}:[0-9a-fA-F]{16,}/ },
];

const SKIP_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  ".next-e2e",
  "test-results",
  "playwright-report",
  ".pipeline",
]);

const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
  ".gif",
  ".ico",
  ".woff",
  ".woff2",
  ".ttf",
  ".eot",
  ".pdf",
  ".zip",
  ".gz",
]);

function parseArgs(argv) {
  let root = DEFAULT_ROOT;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root") {
      const value = argv[i + 1];
      if (!value) throw new Error("--root requires a directory path");
      root = path.resolve(value);
      i += 1;
    }
  }
  return { root };
}

function walkFiles(dir, base = dir, out = []) {
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, base, out);
    } else if (entry.isFile()) {
      out.push(path.relative(base, full).split(path.sep).join("/"));
    }
  }
  return out;
}

function readText(root, rel) {
  const full = path.join(root, rel);
  try {
    const stat = statSync(full);
    if (stat.size > 8 * 1024 * 1024) return null;
    if (BINARY_EXTENSIONS.has(path.extname(rel).toLowerCase())) return null;
    const buffer = readFileSync(full);
    if (buffer.includes(0)) return null;
    return buffer.toString("utf8");
  } catch {
    return null;
  }
}

function trackedFiles(root) {
  const git = spawnSync("git", ["-C", root, "ls-files", "-z"], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  if (git.status === 0 && typeof git.stdout === "string" && git.stdout.length > 0) {
    return git.stdout.split("\0").filter(Boolean);
  }
  return walkFiles(root);
}

function matchAllNames(text) {
  const matches = text.match(new RegExp(SECRET_NAME_RE.source, "g"));
  return matches ? [...new Set(matches)] : [];
}

function findValueLeak(text) {
  for (const pattern of SECRET_VALUE_PATTERNS) {
    if (pattern.re.test(text)) return pattern.label;
  }
  return null;
}

function runAudit(root) {
  const issues = [];
  const addIssue = (message) => issues.push(message);
  const files = trackedFiles(root);
  let scanned = 0;

  const isTestFixturePath = (rel) =>
    rel.startsWith("tests/") || rel.startsWith("e2e/");

  for (const rel of files) {
    const base = path.basename(rel);
    const isEnvFile = base === ".env" || base.startsWith(".env.");
    if (isEnvFile && base !== ".env.example") {
      addIssue(`${rel}: real/committed env file is not allowed (only .env.example may be tracked)`);
    }
    if (base === ".env.example") {
      const text = readText(root, rel);
      if (text !== null) {
        scanned += 1;
        for (const name of SECRET_NAMES) {
          const lineRe = new RegExp(
            `^[ \\t]*(?:export[ \\t]+)?${name}[ \\t]*=[ \\t]*([^\\r\\n]*)$`,
            "m",
          );
          const match = text.match(lineRe);
          if (match && match[1].trim().length > 0) {
            addIssue(`${rel}: ${name} must have an empty value in .env.example`);
          }
        }
      }
      continue;
    }

    const text = readText(root, rel);
    if (text === null) continue;
    scanned += 1;

    if (!isTestFixturePath(rel)) {
      const publicSecret = text.match(NEXT_PUBLIC_SECRET_RE);
      if (publicSecret) {
        addIssue(
          `${rel}: NEXT_PUBLIC_ exposes server-only secret name (${publicSecret[0]})`,
        );
      }
    }

    if (rel.startsWith("src/")) {
      if (NEXT_PUBLIC_ANY_RE.test(text)) {
        addIssue(`${rel}: NEXT_PUBLIC_ identifiers are forbidden in src/ (AC-3)`);
      }
      if (/^\s*["']use client["']/m.test(text)) {
        const names = matchAllNames(text);
        if (names.length > 0) {
          addIssue(`${rel}: client component references server-only key name (${names.join(", ")})`);
        }
      }
    }

    if (!isTestFixturePath(rel) && !isEnvFile) {
      const valueLeak = findValueLeak(text);
      if (valueLeak) {
        addIssue(`${rel}: secret-shaped value detected (${valueLeak})`);
      }
    }
  }

  // Public static files must never carry server-only names or secret values.
  const publicDir = path.join(root, "public");
  if (existsSync(publicDir)) {
    for (const rel of walkFiles(publicDir, root)) {
      const text = readText(root, rel);
      if (text === null) continue;
      scanned += 1;
      const names = matchAllNames(text);
      if (names.length > 0) {
        addIssue(`${rel}: public file references server-only key name (${names.join(", ")})`);
      }
      const valueLeak = findValueLeak(text);
      if (valueLeak) {
        addIssue(`${rel}: public file contains secret-shaped value (${valueLeak})`);
      }
      if (NEXT_PUBLIC_SECRET_RE.test(text)) {
        addIssue(`${rel}: public file contains NEXT_PUBLIC_ secret name`);
      }
    }
  }

  // Production build output: server-only key names/values must never ship
  // in .next/static client bundles.
  const staticDir = path.join(root, ".next/static");
  if (existsSync(staticDir)) {
    for (const rel of walkFiles(staticDir, root)) {
      const text = readText(root, rel);
      if (text === null) continue;
      scanned += 1;
      const names = matchAllNames(text);
      if (names.length > 0) {
        addIssue(`${rel}: server-only key name found in .next/static build output (${names.join(", ")})`);
      }
      const valueLeak = findValueLeak(text);
      if (valueLeak) {
        addIssue(`${rel}: secret-shaped value found in .next/static build output (${valueLeak})`);
      }
    }
  }

  return { issues, scanned };
}

const { root } = parseArgs(process.argv.slice(2));
const { issues, scanned } = runAudit(root);
if (issues.length > 0) {
  for (const issue of issues) {
    console.error(`[audit:secrets] FAIL ${issue}`);
  }
  console.error(`[audit:secrets] ${issues.length} issue(s) found under ${root}`);
  process.exit(1);
}
const hasStatic = existsSync(path.join(root, ".next/static"));
console.log(
  `audit:secrets: OK (${scanned} files scanned; .next/static ${hasStatic ? "scanned" : "not present"} under ${root})`,
);
