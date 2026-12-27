#!/usr/bin/env node
// Phase 5 performance pass (P5-T4, U5; AC-8/AC-10/AC-22).
// Runs fully offline against a production build with mocked AI/search
// transports and measures:
// - repeat logging (Favorites/Pantry/Recent one-tap re-log, zero AI) and
//   manual entry local round-trip p95 <= 300 ms;
// - client-side resize/compression of 4 photos (<=1600 px long edge,
//   <=1 MB each, <=3.5 MB total) <= 1500 ms total;
// - input-to-preview app-side overhead p95 <= 500 ms excluding mocked
//   upstream AI/search inference (timeouts remain 100s text, 20s vision/voice,
//   6s OFF/Tavily, 8s Firecrawl).
// Prints measured p50/p95 values and exits non-zero on any budget breach.

import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const NEXT_BIN = path.join(ROOT, "node_modules/next/dist/bin/next");

const REPEAT_P95_BUDGET_MS = 300;
const MANUAL_P95_BUDGET_MS = 300;
const PHOTO_TOTAL_BUDGET_MS = 1500;
const PHOTO_MAX_LONG_EDGE = 1600;
const PHOTO_MAX_BYTES = 1_048_576;
const PHOTO_MAX_TOTAL_BYTES = 3_670_016;
const PREVIEW_OVERHEAD_BUDGET_MS = 500;
const UPSTREAM_MOCK_DELAY_MS = 250;
const UPSTREAM_TIMEOUT_CAPS_MS = {
  text: 100000,
  vision: 20000,
  offTavily: 6000,
  firecrawl: 8000,
};
const PASSCODE = "phase5-perf-passcode";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function percentile(values, p) {
  const sorted = [...values].sort((a, b) => a - b);
  const index = Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1);
  return sorted[Math.max(0, index)];
}

function summarize(values) {
  return {
    samples: values.length,
    p50: Number(percentile(values, 50).toFixed(1)),
    p95: Number(percentile(values, 95).toFixed(1)),
  };
}

function makePasscodeHash(passcode) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(passcode, salt, 64).toString("hex");
  return ["scrypt", salt, derived].join(":");
}

function findFreePort() {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.unref();
    probe.on("error", reject);
    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address();
      const port = typeof address === "object" && address ? address.port : 0;
      probe.close(() => resolve(port));
    });
  });
}

function cleanEnv(extra = {}) {
  const env = { ...process.env };
  for (const key of [
    "OPENCODE_GO_API_KEY",
    "OPENROUTER_API_KEY",
    "TAVILY_API_KEY",
    "FIRECRAWL_API_KEY",
    "SUPABASE_URL",
    "SUPABASE_SERVICE_ROLE_KEY",
    "APP_PASSCODE_HASH",
    "OPENCODE_GO_BASE_URL",
    "OPENROUTER_BASE_URL",
  ]) {
    delete env[key];
  }
  delete env.NEXT_DIST_DIR;
  env.NODE_ENV = "production";
  env.NEXT_TELEMETRY_DISABLED = "1";
  return { ...env, ...extra };
}

async function waitForUrl(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { redirect: "manual" });
      if (res.status < 500) return;
    } catch {
      // not ready yet
    }
    await sleep(150);
  }
  throw new Error(`Production server did not become ready at ${url}`);
}

function jpegDimensions(buffer) {
  let offset = 2;
  while (offset < buffer.length - 1) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    if (marker === 0xff) {
      offset += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      offset += 2;
      continue;
    }
    if (marker === 0xd9 || marker === 0xda) break;
    const length = buffer.readUInt16BE(offset + 2);
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      marker !== 0xc4 &&
      marker !== 0xc8 &&
      marker !== 0xcc
    ) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  throw new Error("Could not read JPEG dimensions from prepared photo.");
}

function createMockUpstream() {
  return http.createServer(async (req, res) => {
    for await (const chunk of req) {
      // drain request body
      void chunk;
    }
    if (req.url && req.url.endsWith("/chat/completions")) {
      await sleep(UPSTREAM_MOCK_DELAY_MS);
      const content = JSON.stringify({
        items: [
          {
            name: "perf preview meal",
            kcal: 320,
            proteinG: 25,
            carbsG: 30,
            fatG: 10,
            grams: 150,
            quantity: null,
            unit: null,
            assumptionNote: "perf mocked upstream estimate",
          },
        ],
      });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ choices: [{ message: { content } }] }));
      return;
    }
    res.writeHead(404, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: "mock transport: unknown endpoint" }));
  });
}

function dayList(page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

function previewSection(page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
}

async function entryCardCount(page) {
  return dayList(page).locator(".card").count();
}

async function main() {
  assert.deepEqual(UPSTREAM_TIMEOUT_CAPS_MS, {
    text: 100000,
    vision: 20000,
    offTavily: 6000,
    firecrawl: 8000,
  });

  // 1. Production build (offline, zero live keys).
  const build = spawnSync(process.execPath, [NEXT_BIN, "build"], {
    cwd: ROOT,
    env: cleanEnv(),
    stdio: "inherit",
  });
  if (build.status !== 0) {
    throw new Error(`next build failed with exit code ${build.status}`);
  }

  // 2. Local mocked upstream AI transport + production next start server.
  const mockServer = createMockUpstream();
  const mockPort = await findFreePort();
  await new Promise((resolve, reject) => {
    mockServer.once("error", reject);
    mockServer.listen(mockPort, "127.0.0.1", resolve);
  });

  const port = await findFreePort();
  const baseURL = `http://localhost:${port}`;
  const passcodeHash = makePasscodeHash(PASSCODE);
  const runtimeEnv = cleanEnv({
    APP_PASSCODE_HASH: passcodeHash,
    AI_PRIMARY_PROVIDER: "opencode_go",
    OPENCODE_GO_API_KEY: "perf-local-mock-key",
    OPENCODE_GO_BASE_URL: `http://127.0.0.1:${mockPort}/v1`,
  });
  const server = spawn(process.execPath, [NEXT_BIN, "start", "-p", String(port)], {
    cwd: ROOT,
    env: runtimeEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let serverLog = "";
  server.stdout.on("data", (chunk) => {
    serverLog += chunk.toString();
  });
  server.stderr.on("data", (chunk) => {
    serverLog += chunk.toString();
  });

  let browser = null;
  try {
    await waitForUrl(`${baseURL}/login`, 30_000);

    browser = await chromium.launch({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 },
      baseURL,
      serviceWorkers: "block",
    });
    const page = await context.newPage();

    // Seed a Pantry item through a mocked barcode lookup transport.
    await page.route("**/api/barcode/lookup", async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          found: true,
          source: "open_food_facts",
          barcode: "9300605777777",
          product: {
            name: "Perf Pantry Bar",
            brand: "Perf Brand",
            barcode: "9300605777777",
            kcalPer100g: 400,
            proteinPer100g: 30,
            carbsPer100g: 40,
            fatPer100g: 10,
            defaultServingGrams: 50,
            assumptionNote: "perf mock per 100g",
          },
          suggestLabelPhoto: false,
        }),
      });
    });

    await page.goto("/login");
    await page.getByLabel("Passcode").fill(PASSCODE);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL(`${baseURL}/`);
    await page.getByRole("heading", { name: "Calorie Tracker" }).waitFor();

    // Seed Pantry via barcode panel.
    await page.getByRole("button", { name: "Barcode", exact: true }).click();
    const barcodePanel = page.locator("section", {
      has: page.getByRole("heading", { name: "Barcode scanner" }),
    });
    await barcodePanel.getByLabel("Barcode number").fill("9300605777777");
    await barcodePanel.getByRole("button", { name: "Look up barcode" }).click();
    await barcodePanel.getByText("Perf Pantry Bar").waitFor();
    await barcodePanel.getByRole("button", { name: "Save to Favorites/Pantry" }).click();
    await barcodePanel.getByText(/saved to (favorites|pantry)/i).waitFor();
    await barcodePanel.getByRole("button", { name: "Close barcode panel" }).click();

    // Seed one manual entry, save it to Favorites (also becomes a Recent meal).
    const manual = page.locator("#manual-entry");
    await manual.getByLabel("Name", { exact: true }).fill("Perf Favorite Probe");
    await manual.getByLabel("Calories (kcal)", { exact: true }).fill("180");
    await manual.getByLabel("Protein (g)", { exact: true }).fill("15");
    await manual.getByRole("button", { name: "Add entry" }).click();
    await dayList(page).getByText("Perf Favorite Probe").waitFor();

    const favoriteRow = dayList(page)
      .locator(".card")
      .filter({ hasText: "Perf Favorite Probe" })
      .first();
    await Promise.all([
      page.waitForResponse(
        (res) => res.request().method() === "POST" && res.url().startsWith(baseURL) && res.ok(),
      ),
      favoriteRow.getByRole("button", { name: "Save to Favorites" }).click(),
    ]);

    // Open Favorites & Recent panel and warm up the data load.
    await page.getByRole("button", { name: "Favorites & Recent" }).click();
    const panel = page.locator("section", {
      has: page.getByRole("heading", { name: "Favorites & Recent" }),
    });
    await panel.waitFor();
    await page.waitForFunction(
      () => document.querySelectorAll('section h2').length > 0,
    );
    await page.waitForFunction(() => {
      const buttons = [...document.querySelectorAll("button")].filter(
        (button) => button.textContent?.trim() === "Re-log",
      );
      return buttons.length >= 3;
    });
    const relogButtons = panel.getByRole("button", { name: "Re-log", exact: true });
    assert.ok((await relogButtons.count()) >= 3, "expected Pantry, Favorite, and Recent Re-log buttons");

    // Clear request tracking before repeat-log measurement.
    const aiBarcodeRequests = [];
    page.on("request", (request) => {
      const url = request.url();
      if (url.includes("/api/ai/") || url.includes("/api/barcode/")) {
        aiBarcodeRequests.push(url);
      }
    });

    const repeatSamples = { pantry: [], favorite: [], recent: [] };
    const categories = ["pantry", "favorite", "recent"];
    for (let round = 0; round < 8; round += 1) {
      for (let catIndex = 0; catIndex < categories.length; catIndex += 1) {
        const before = await entryCardCount(page);
        const started = performance.now();
        await relogButtons.nth(catIndex).click();
        await page.waitForFunction(
          ({ expected }) =>
            document.querySelectorAll('[aria-label="Entries for the day"] .card').length >=
            expected,
          { expected: before + 1 },
          { timeout: 5000 },
        );
        const elapsed = performance.now() - started;
        repeatSamples[categories[catIndex]].push(elapsed);
        await page.waitForTimeout(60);
      }
    }
    assert.equal(
      aiBarcodeRequests.length,
      0,
      `repeat logging must make zero /api/ai/* or /api/barcode/* requests, got ${aiBarcodeRequests.join(", ")}`,
    );

    // Manual entry local round-trip samples.
    const manualSamples = [];
    for (let i = 0; i < 8; i += 1) {
      await manual.getByLabel("Name", { exact: true }).fill(`Perf Manual ${i}`);
      await manual.getByLabel("Calories (kcal)", { exact: true }).fill("210");
      await manual.getByLabel("Protein (g)", { exact: true }).fill("12");
      const before = await entryCardCount(page);
      const started = performance.now();
      await manual.getByRole("button", { name: "Add entry" }).click();
      await page.waitForFunction(
        ({ expected }) =>
          document.querySelectorAll('[aria-label="Entries for the day"] .card').length >= expected,
        { expected: before + 1 },
        { timeout: 5000 },
      );
      manualSamples.push(performance.now() - started);
      await page.waitForTimeout(60);
    }

    // Input-to-preview app-side overhead (real route + mocked upstream delay).
    const previewSamples = [];
    const previewOverheadSamples = [];
    await page.getByLabel("Meal description").fill("perf preview meal");
    // Warm up the production route/module once before measuring steady-state.
    {
      const preview = previewSection(page);
      await page.getByRole("button", { name: "Estimate", exact: true }).click();
      await preview.waitFor({ state: "visible", timeout: 15_000 });
      await preview.getByRole("button", { name: "Cancel", exact: true }).click();
      await preview.waitFor({ state: "hidden" });
      await page.waitForTimeout(50);
    }
    for (let i = 0; i < 8; i += 1) {
      const preview = previewSection(page);
      const started = performance.now();
      await page.getByRole("button", { name: "Estimate", exact: true }).click();
      await preview.waitFor({ state: "visible", timeout: 15_000 });
      const total = performance.now() - started;
      previewSamples.push(total);
      previewOverheadSamples.push(Math.max(0, total - UPSTREAM_MOCK_DELAY_MS));
      await preview.getByRole("button", { name: "Cancel", exact: true }).click();
      await preview.waitFor({ state: "hidden" });
      await page.waitForTimeout(40);
    }

    // 4-photo client resize/compression (<=1600px long edge, <=1MB each, <=3.5MB total).
    await page.getByRole("button", { name: "Photo", exact: true }).click();
    await page.getByRole("button", { name: "Meal photo(s)", exact: true }).click();
    let photoRouteAt = 0;
    let photoPayload = null;
    await page.route("**/api/ai/photo", async (route) => {
      photoRouteAt = performance.now();
      photoPayload = route.request().postDataJSON();
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          mode: "meal",
          items: [
            {
              name: "Perf photo meal",
              kcal: 300,
              proteinG: 20,
              carbsG: 30,
              fatG: 10,
              grams: 150,
              quantity: null,
              unit: null,
              assumptionNote: "perf mocked photo estimate",
            },
          ],
          flaggedFields: [],
          hasMissingRequiredValues: false,
          providerUsed: "mock",
          fallbackUsed: false,
        }),
      });
    });

    const encodedPhotos = await page.evaluate(async () => {
      const out = [];
      for (let i = 0; i < 4; i += 1) {
        const width = 2200;
        const height = 1650;
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        const image = ctx.createImageData(width, height);
        let seed = 0x12345678 + i * 7919;
        for (let p = 0; p < image.data.length; p += 4) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          image.data[p] = seed & 0xff;
          image.data[p + 1] = (seed >>> 8) & 0xff;
          image.data[p + 2] = (seed >>> 16) & 0xff;
          image.data[p + 3] = 0xff;
        }
        ctx.putImageData(image, 0, 0);
        const blob = await new Promise((resolve) =>
          canvas.toBlob(resolve, "image/jpeg", 0.92),
        );
        const bytes = new Uint8Array(await blob.arrayBuffer());
        let binary = "";
        const chunk = 0x8000;
        for (let j = 0; j < bytes.length; j += chunk) {
          binary += String.fromCharCode(...bytes.subarray(j, j + chunk));
        }
        out.push(btoa(binary));
      }
      return out;
    });
    const photoFiles = encodedPhotos.map((base64, index) => ({
      name: `perf-photo-${index + 1}.jpg`,
      mimeType: "image/jpeg",
      buffer: Buffer.from(base64, "base64"),
    }));
    await page.locator('input[type="file"]').setInputFiles(photoFiles);
    const photoStarted = performance.now();
    await page.getByRole("button", { name: "Analyze photo" }).click();
    await previewSection(page).waitFor({ state: "visible", timeout: 15_000 });
    const photoElapsed = photoRouteAt - photoStarted;
    assert.ok(photoPayload && Array.isArray(photoPayload.photos), "photo request payload missing");
    assert.equal(photoPayload.photos.length, 4, "4 photos must be submitted");
    const photoStats = photoPayload.photos.map((photo) => {
      const buffer = Buffer.from(photo.dataBase64, "base64");
      const dims = jpegDimensions(buffer);
      return {
        sizeBytes: buffer.length,
        width: dims.width,
        height: dims.height,
        longEdge: Math.max(dims.width, dims.height),
      };
    });
    const photoTotalBytes = photoStats.reduce((sum, item) => sum + item.sizeBytes, 0);

    // Budget assertions.
    const repeatSummary = Object.fromEntries(
      Object.entries(repeatSamples).map(([key, values]) => [key, summarize(values)]),
    );
    const manualSummary = summarize(manualSamples);
    const previewSummary = summarize(previewSamples);
    const previewOverheadSummary = summarize(previewOverheadSamples);

    for (const [category, stats] of Object.entries(repeatSummary)) {
      assert.ok(
        stats.p95 <= REPEAT_P95_BUDGET_MS,
        `${category} re-log p95 ${stats.p95}ms exceeds <= ${REPEAT_P95_BUDGET_MS}ms`,
      );
    }
    assert.ok(
      manualSummary.p95 <= MANUAL_P95_BUDGET_MS,
      `manual entry p95 ${manualSummary.p95}ms exceeds <= ${MANUAL_P95_BUDGET_MS}ms`,
    );
    assert.ok(
      photoElapsed <= PHOTO_TOTAL_BUDGET_MS,
      `4-photo resize/compression ${photoElapsed.toFixed(1)}ms exceeds <= ${PHOTO_TOTAL_BUDGET_MS}ms`,
    );
    for (const [index, stat] of photoStats.entries()) {
      assert.ok(
        stat.longEdge <= PHOTO_MAX_LONG_EDGE,
        `photo ${index + 1} long edge ${stat.longEdge}px exceeds <= ${PHOTO_MAX_LONG_EDGE}px`,
      );
      assert.ok(
        stat.sizeBytes <= PHOTO_MAX_BYTES,
        `photo ${index + 1} size ${stat.sizeBytes} exceeds <= ${PHOTO_MAX_BYTES} bytes`,
      );
    }
    assert.ok(
      photoTotalBytes <= PHOTO_MAX_TOTAL_BYTES,
      `photo batch total ${photoTotalBytes} exceeds <= ${PHOTO_MAX_TOTAL_BYTES} bytes (3.5 MB)`,
    );
    assert.ok(
      previewOverheadSummary.p95 <= PREVIEW_OVERHEAD_BUDGET_MS,
      `input-to-preview app-side overhead p95 ${previewOverheadSummary.p95}ms exceeds <= ${PREVIEW_OVERHEAD_BUDGET_MS}ms`,
    );

    console.log(
      `[perf] repeat-log pantry p50=${repeatSummary.pantry.p50}ms p95=${repeatSummary.pantry.p95}ms (budget <= ${REPEAT_P95_BUDGET_MS}ms)`,
    );
    console.log(
      `[perf] repeat-log favorite p50=${repeatSummary.favorite.p50}ms p95=${repeatSummary.favorite.p95}ms (budget <= ${REPEAT_P95_BUDGET_MS}ms)`,
    );
    console.log(
      `[perf] repeat-log recent p50=${repeatSummary.recent.p50}ms p95=${repeatSummary.recent.p95}ms (budget <= ${REPEAT_P95_BUDGET_MS}ms)`,
    );
    console.log(
      `[perf] manual entry p50=${manualSummary.p50}ms p95=${manualSummary.p95}ms (budget <= ${MANUAL_P95_BUDGET_MS}ms)`,
    );
    console.log(
      `[perf] photo compression 4 photos total=${photoElapsed.toFixed(1)}ms (budget <= ${PHOTO_TOTAL_BUDGET_MS}ms); totalBytes=${photoTotalBytes}; maxLongEdge=${Math.max(...photoStats.map((p) => p.longEdge))}px; maxBytes=${Math.max(...photoStats.map((p) => p.sizeBytes))}`,
    );
    console.log(
      `[perf] input-to-preview total p50=${previewSummary.p50}ms p95=${previewSummary.p95}ms; app-side overhead p50=${previewOverheadSummary.p50}ms p95=${previewOverheadSummary.p95}ms (budget <= ${PREVIEW_OVERHEAD_BUDGET_MS}ms excluding ${UPSTREAM_MOCK_DELAY_MS}ms mocked upstream inference)`,
    );
    console.log("[perf] repeat logging /api/ai/* and /api/barcode/* requests: 0");
    console.log("[perf] PASS: all approved U5 budgets met offline on production build");
  } finally {
    if (browser) await browser.close().catch(() => undefined);
    server.kill("SIGTERM");
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        server.kill("SIGKILL");
        resolve();
      }, 3000);
      server.once("exit", () => {
        clearTimeout(timer);
        resolve();
      });
    });
    await new Promise((resolve) => mockServer.close(() => resolve()));
    if (serverLog && process.exitCode) {
      console.error(serverLog.slice(-2000));
    }
  }
}

main().catch((err) => {
  console.error(`[perf] FAIL: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
