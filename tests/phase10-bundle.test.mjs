import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

// Phase 10 / P10-T1.
// Covers P10-AC-1 (lazy barcode decoder bundle):
// - decoder.ts / barcode-detector must not be statically reachable from the
//   dashboard entry modules; it must be reached only through a dynamic
//   import() from the barcode UI path.
// - a production build's initial `/` route decoded client JS must be
//   <= 476 KB (487,424 bytes) and >= 100 KB below the 576 KB baseline, with
//   no barcode-detector/zxing/BarcodeDetector signature in first-load route
//   chunks and a separate lazy chunk that contains the decoder.
// Contracts assumed: see TASKS.md "Phase 10 acceptance contract (2026-12-24)".

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const readRel = (rel) => readFileSync(path.join(root, rel), "utf8");

const DECODER_PATH = path.join(root, "src/lib/barcode/decoder.ts");
const INITIAL_ROUTE_BASELINE_BYTES = 576 * 1024;
const INITIAL_ROUTE_TARGET_BYTES = 476 * 1024;
const BARCODE_SIGNATURE_RE = /barcode-detector|zxing|BarcodeDetector/i;
const NEXT_BIN = path.join(root, "node_modules/next/dist/bin/next");

function walkFiles(dir, exts, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) walkFiles(full, exts, out);
    else if (exts.some((ext) => full.endsWith(ext))) out.push(full);
  }
  return out;
}

function resolveImport(fromFile, spec) {
  let base;
  if (spec.startsWith("@/")) base = path.join(root, "src", spec.slice(2));
  else if (spec.startsWith(".")) base = path.resolve(path.dirname(fromFile), spec);
  else return null;
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
  ];
  return candidates.find((candidate) => existsSync(candidate)) ?? null;
}

function parseModuleEdges(files) {
  const edges = new Map();
  for (const file of files) {
    const src = readFileSync(file, "utf8");
    const staticSpecs = new Set();
    const fromRe = /\bfrom\s+["']([^"']+)["']/g;
    const sideEffectRe = /\bimport\s+["']([^"']+)["']/g;
    for (const re of [fromRe, sideEffectRe]) {
      let match;
      while ((match = re.exec(src)) !== null) staticSpecs.add(match[1]);
    }
    const dynamicSpecs = new Set();
    const dynamicRe = /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g;
    let dynMatch;
    while ((dynMatch = dynamicRe.exec(src)) !== null) dynamicSpecs.add(dynMatch[1]);
    edges.set(file, { src, staticSpecs: [...staticSpecs], dynamicSpecs: [...dynamicSpecs] });
  }
  return edges;
}

function closure(startFile, edges, includeDynamic) {
  const files = new Set();
  const packages = new Set();
  const dynamicEdges = [];
  const queue = [startFile];
  while (queue.length > 0) {
    const file = queue.pop();
    if (!file || files.has(file)) continue;
    files.add(file);
    const info = edges.get(file);
    if (!info) continue;
    for (const spec of info.staticSpecs) {
      const target = resolveImport(file, spec);
      if (target) queue.push(target);
      else if (!spec.startsWith(".") && !spec.startsWith("@/")) packages.add(spec);
    }
    if (includeDynamic) {
      for (const spec of info.dynamicSpecs) {
        const target = resolveImport(file, spec);
        if (target) {
          dynamicEdges.push({ from: file, spec, target });
          queue.push(target);
        }
      }
    }
  }
  return { files, packages, dynamicEdges };
}

test("P10-AC-1/P10-T1: dashboard static import graph excludes decoder/barcode-detector and reaches it only through a dynamic import", () => {
  assert.ok(
    existsSync(DECODER_PATH),
    "src/lib/barcode/decoder.ts must still exist for barcode image decoding (P10-AC-1)",
  );
  const decoderSource = readRel("src/lib/barcode/decoder.ts");
  assert.match(
    decoderSource,
    /barcode-detector/,
    "decoder.ts must keep using the barcode-detector ponyfill (P10-AC-1/U4)",
  );

  const srcFiles = walkFiles(path.join(root, "src"), [".ts", ".tsx"]);
  const edges = parseModuleEdges(srcFiles);
  const entries = ["src/app/page.tsx", "src/app/layout.tsx"]
    .map((rel) => path.join(root, rel))
    .filter((file) => existsSync(file));
  assert.ok(entries.length > 0, "src/app/page.tsx / layout.tsx entries must exist (P10-AC-1)");

  const staticReach = new Set();
  const staticPackages = new Set();
  for (const entry of entries) {
    const result = closure(entry, edges, false);
    for (const file of result.files) staticReach.add(file);
    for (const pkg of result.packages) staticPackages.add(pkg);
  }

  assert.ok(
    !staticReach.has(DECODER_PATH),
    "src/lib/barcode/decoder.ts must NOT be statically imported from the dashboard entry graph; load it with dynamic import() only when the Barcode panel opens or scanning/decoding starts (P10-AC-1)",
  );
  assert.ok(
    !staticPackages.has("barcode-detector") &&
      ![...staticPackages].some((pkg) => pkg.startsWith("barcode-detector/")),
    `barcode-detector must not be statically imported by first-load dashboard code; static packages reached: ${[...staticPackages].join(", ")} (P10-AC-1)`,
  );

  const allReach = closure(entries[0], edges, true);
  if (entries[1]) {
    const other = closure(entries[1], edges, true);
    for (const file of other.files) allReach.files.add(file);
    for (const edge of other.dynamicEdges) allReach.dynamicEdges.push(edge);
  }
  let dynamicDecoderEdge = null;
  for (const edge of allReach.dynamicEdges) {
    const targetClosure = closure(edge.target, edges, false);
    const reachesDecoder =
      targetClosure.files.has(DECODER_PATH) || targetClosure.packages.has("barcode-detector");
    if (reachesDecoder) {
      dynamicDecoderEdge = edge;
      break;
    }
  }
  assert.ok(
    dynamicDecoderEdge,
    "a reachable UI module must dynamically import() the barcode decoder (directly or via a lazily imported barcode module) so barcode-detector/zxing is code-split into a lazy chunk (P10-AC-1)",
  );
});

let builtThisRun = false;

function latestSourceMtime() {
  const files = walkFiles(path.join(root, "src"), [".ts", ".tsx", ".css"]);
  for (const rel of ["package.json", "next.config.ts", "postcss.config.mjs"]) {
    const full = path.join(root, rel);
    if (existsSync(full)) files.push(full);
  }
  return Math.max(...files.map((file) => statSync(file).mtimeMs));
}

function cleanBuildEnv() {
  const env = { ...process.env };
  for (const key of [
    "OPENCODE_GO_API_KEY",
    "OPENROUTER_API_KEY",
    "TAVILY_API_KEY",
    "FIRECRAWL_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "APP_PASSCODE_HASH",
  ]) {
    delete env[key];
  }
  delete env.NEXT_DIST_DIR;
  env.NODE_ENV = "production";
  env.NEXT_TELEMETRY_DISABLED = "1";
  return env;
}

function ensureFreshProductionBuild() {
  const buildId = path.join(root, ".next/BUILD_ID");
  const statsPath = path.join(root, ".next/diagnostics/route-bundle-stats.json");
  if (!builtThisRun && existsSync(buildId) && existsSync(statsPath)) {
    const builtAt = Math.min(statSync(buildId).mtimeMs, statSync(statsPath).mtimeMs);
    if (builtAt >= latestSourceMtime()) return;
  }
  const result = spawnSync(process.execPath, [NEXT_BIN, "build"], {
    cwd: root,
    env: cleanBuildEnv(),
    encoding: "utf8",
    timeout: 180_000,
  });
  assert.equal(
    result.status,
    0,
    `production next build must succeed to measure initial client JS (P10-AC-1); stderr tail:\n${(result.stderr ?? "").slice(-2000)}`,
  );
  builtThisRun = true;
}

test(
  "P10-AC-1/P10-T1: production initial route JS is <= 476 KB (>= 100 KB below 576 KB baseline), has no zxing/BarcodeDetector signatures and has a separate lazy barcode chunk",
  { timeout: 240_000 },
  () => {
    ensureFreshProductionBuild();

    const statsPath = path.join(root, ".next/diagnostics/route-bundle-stats.json");
    assert.ok(
      existsSync(statsPath),
      ".next/diagnostics/route-bundle-stats.json must exist after a production build (P10-AC-1)",
    );
    const stats = JSON.parse(readFileSync(statsPath, "utf8"));
    const route = Array.isArray(stats) ? stats.find((item) => item.route === "/") : null;
    assert.ok(route, "route-bundle-stats.json must contain the / dashboard route (P10-AC-1)");

    const initialBytes = route.firstLoadUncompressedJsBytes;
    assert.equal(
      typeof initialBytes,
      "number",
      "route / must report firstLoadUncompressedJsBytes (P10-AC-1)",
    );
    const initialKb = initialBytes / 1024;
    assert.ok(
      initialBytes <= INITIAL_ROUTE_TARGET_BYTES,
      `initial decoded client JS for / is ${initialKb.toFixed(1)} KB (${initialBytes} bytes); expected <= 476 KB (${INITIAL_ROUTE_TARGET_BYTES} bytes, target 100 KB below 576 KB baseline) (P10-AC-1)`,
    );
    assert.ok(
      INITIAL_ROUTE_BASELINE_BYTES - initialBytes >= 100 * 1024,
      `initial decoded client JS reduction is ${((INITIAL_ROUTE_BASELINE_BYTES - initialBytes) / 1024).toFixed(1)} KB; expected >= 100 KB below the 576 KB baseline (P10-AC-1)`,
    );

    const initialPaths = (route.firstLoadChunkPaths ?? []).map((rel) =>
      path.isAbsolute(rel) ? rel : path.join(root, rel),
    );
    assert.ok(
      initialPaths.length > 0,
      "route / must report firstLoadChunkPaths for chunk integrity inspection (P10-AC-1)",
    );
    for (const chunkPath of initialPaths) {
      assert.ok(existsSync(chunkPath), `initial route chunk must exist: ${chunkPath} (P10-AC-1)`);
      const content = readFileSync(chunkPath, "utf8");
      assert.ok(
        !BARCODE_SIGNATURE_RE.test(content),
        `initial route chunk ${path.relative(root, chunkPath)} contains barcode-detector/zxing/BarcodeDetector signatures; the decoder must be lazy-loaded outside first-load chunks (P10-AC-1)`,
      );
    }

    const initialSet = new Set(initialPaths);
    const allChunks = walkFiles(path.join(root, ".next/static/chunks"), [".js"]);
    const lazyBarcodeChunk = allChunks.find(
      (chunk) => !initialSet.has(chunk) && BARCODE_SIGNATURE_RE.test(readFileSync(chunk, "utf8")),
    );
    assert.ok(
      lazyBarcodeChunk,
      "a separate non-initial lazy chunk under .next/static/chunks must contain the barcode decoder (zxing/BarcodeDetector) after dynamic import splitting (P10-AC-1)",
    );
  },
);
