import { test, expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

// Phase 10 e2e (P10-T1, P10-T2, P10-T3, P10-T4).
// Covers:
// - P10-AC-1: initial dashboard/first-load JS scripts contain no
//   zxing/BarcodeDetector/barcode-detector code; opening the Barcode panel or
//   decoding an image loads a separate lazy decoder chunk; manual lookup and
//   camera fallbacks still work.
// - P10-AC-2: typing in Meal description / toggling Force web search executes
//   MealComposer only (CDP function coverage proves Dashboard root, entries,
//   ManualEntryForm, History & Trends, TDEE and Settings do not rerun).
// - P10-AC-3: voice timer ticks execute VoiceRecordingPanel only, interval is
//   cleared on stop, and the elapsed display advances under a stubbed
//   MediaRecorder.
// - P10-AC-4: editing a Preview & Confirm item (unrelated form state) does not
//   execute HistoryTrendsSection, TdeeCalculator or SettingsPanel while all
//   three are expanded.
// Contracts assumed: see TASKS.md "Phase 10 acceptance contract (2026-12-24)".
// Dev fallback passcode "changeme"; provider routes mocked at the browser
// boundary; server actions run against the real in-memory store.

const VIEWPORT = { width: 412, height: 915 };
const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK4cAAAAASUVORK5CYII=",
  "base64",
);

type CdpClient = Awaited<
  ReturnType<Awaited<ReturnType<Page["context"]>>["newCDPSession"]>
>;

type ScriptBody = { url: string; body: string };

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("changeme");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
}

function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

function barcodeSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Barcode scanner" }),
  });
}

function previewSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
}

async function expandAdvancedSections(page: Page) {
  const keys: Array<[RegExp, string]> = [
    [/History & Trends/i, "History & Trends"],
    [/TDEE calculator/i, "TDEE calculator"],
    [/^Settings$/i, "Settings"],
  ];
  for (const [re, label] of keys) {
    const btn = page.locator("button[aria-expanded]").filter({ hasText: re }).first();
    if ((await btn.count()) === 0) {
      throw new Error(`${label} disclosure toggle is missing (Phase 9 contract)`);
    }
    if ((await btn.getAttribute("aria-expanded")) === "false") {
      await btn.click();
      await expect(btn).toHaveAttribute("aria-expanded", "true");
    }
  }
}

async function seedManualEntry(page: Page, name: string) {
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("210");
  await manual.getByLabel("Protein (g)", { exact: true }).fill("15");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(
    page.locator('section[aria-label="Entries for the day"]').getByText(name, { exact: true }),
  ).toBeVisible();
}

async function resetCoverage(cdp: CdpClient) {
  await cdp.send("Profiler.enable");
  await cdp
    .send("Profiler.stopPreciseCoverage")
    .catch(() => undefined);
  await cdp.send("Profiler.startPreciseCoverage", { callCount: true, detailed: true });
}

async function takeCoverage(cdp: CdpClient, origin: string) {
  const { result } = await cdp.send("Profiler.takePreciseCoverage");
  await cdp
    .send("Profiler.stopPreciseCoverage")
    .catch(() => undefined);
  const counts: Record<string, number> = {};
  for (const script of result) {
    if (!script.url.startsWith(origin) || !script.url.includes("/_next/static/")) continue;
    for (const fn of script.functions) {
      if (!fn.functionName) continue;
      let count = 0;
      for (const range of fn.ranges) count = Math.max(count, range.count);
      if (count > 0) {
        counts[fn.functionName] = (counts[fn.functionName] ?? 0) + count;
      }
    }
  }
  return counts;
}

function expectNoRerender(counts: Record<string, number>, name: string, criterion: string) {
  expect(
    counts[name] ?? 0,
    `${name} must not rerender from unrelated state during this interaction (${criterion})`,
  ).toBe(0);
}

async function loadedBarcodeSources(
  page: Page,
  seenScripts: ScriptBody[],
): Promise<string[]> {
  const browserHits = await page.evaluate(async () => {
    const urls = new Set<string>();
    for (const script of Array.from(document.scripts)) {
      if (script.src) urls.add(script.src);
    }
    for (const entry of performance.getEntriesByType("resource") as PerformanceResourceTiming[]) {
      if (entry.initiatorType === "script" && /\.js(?:\?|$)/.test(entry.name)) {
        urls.add(entry.name);
      }
    }
    const hits: string[] = [];
    for (const url of urls) {
      try {
        const response = await fetch(url);
        if (!response.ok) continue;
        const text = await response.text();
        if (/barcode-detector|zxing|BarcodeDetector/i.test(text)) hits.push(url);
      } catch {
        // ignore fetch failures of removed dev chunks
      }
    }
    return hits;
  });
  const responseHits = seenScripts
    .filter((item) => /barcode-detector|zxing|BarcodeDetector/i.test(item.body))
    .map((item) => item.url);
  return [...new Set([...browserHits, ...responseHits])];
}

test("P10-AC-1/P10-T1: first-load dashboard JS excludes barcode decoder/zxing; opening Barcode or decoding loads a lazy chunk and lookup still works", async ({
  page,
}) => {
  const seenScripts: ScriptBody[] = [];
  page.on("response", (response) => {
    const url = response.url();
    if (!url.includes("/_next/static/") || !/\.js(?:\?|$)/.test(url)) return;
    void response
      .text()
      .then((body) => {
        seenScripts.push({ url, body });
      })
      .catch(() => undefined);
  });

  await page.route("**/api/barcode/lookup", async (route) => {
    await fulfillJson(route, {
      found: true,
      source: "open_food_facts",
      barcode: "9300652011005",
      product: {
        name: "Phase 10 barcode lookup probe",
        brand: "Phase 10",
        barcode: "9300652011005",
        kcalPer100g: 356,
        proteinPer100g: 12.4,
        carbsPer100g: 67,
        fatPer100g: 1.4,
        defaultServingGrams: 30,
        assumptionNote: "Phase 10 mocked OFF hit",
      },
      suggestLabelPhoto: false,
    });
  });

  await signIn(page);
  await page.waitForTimeout(400);

  const initialHits = await loadedBarcodeSources(page, seenScripts);
  expect(
    initialHits,
    "initial dashboard/first-load JS must not include barcode-detector/zxing/BarcodeDetector code or fetch a decoder chunk (P10-AC-1)",
  ).toEqual([]);

  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const scanner = barcodeSection(page);
  await expect(scanner).toBeVisible();

  // Accept either lazy import on panel open or on decode/scan trigger.
  if ((await loadedBarcodeSources(page, seenScripts)).length === 0) {
    await scanner.getByLabel("Upload barcode image").setInputFiles({
      name: "phase10-barcode.png",
      mimeType: "image/png",
      buffer: TINY_PNG,
    });
  }
  await expect
    .poll(async () => (await loadedBarcodeSources(page, seenScripts)).length, {
      timeout: 15_000,
      message:
        "opening the Barcode panel or starting a decode must load a separate lazy barcode decoder chunk (P10-AC-1)",
    })
    .toBeGreaterThan(0);

  // Barcode lookup behavior is preserved after lazy loading.
  await scanner.getByLabel("Barcode number").fill("9300652011005");
  await scanner.getByRole("button", { name: "Look up barcode" }).click();
  await expect(scanner).toContainText("Phase 10 barcode lookup probe");
  await expect(scanner).toContainText(/356/);
  await expect(scanner).toContainText(/100g/i);
});

test("P10-AC-1 regression: Barcode camera preview start/stop and upload fallback still work", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async (constraints: unknown) => {
          (window as unknown as Record<string, unknown>).__phase10BarcodeConstraints =
            constraints;
          return new MediaStream();
        },
      },
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const scanner = barcodeSection(page);
  await expect(scanner).toBeVisible();
  await scanner.getByRole("button", { name: "Start camera scan" }).click();
  const video = scanner.locator('video[aria-label="Barcode camera preview"]');
  await expect(video).toBeVisible();
  const constraints = (await page.evaluate(
    () =>
      (window as unknown as Record<string, unknown>).__phase10BarcodeConstraints,
  )) as { video?: unknown; audio?: unknown } | undefined;
  expect(constraints?.video).toBeTruthy();
  expect(constraints?.audio).toBe(false);
  await scanner.getByRole("button", { name: "Stop camera" }).click();
  await expect(video).toBeHidden();
  await expect(scanner.getByLabel("Barcode number")).toBeAttached();
  await expect(scanner.getByLabel("Upload barcode image")).toBeAttached();
});

test("P10-AC-2/P10-T2: typing in the composer and toggling Force web search executes MealComposer only, not dashboard sections or entries", async ({
  page,
}) => {
  await signIn(page);
  await expandAdvancedSections(page);
  await seedManualEntry(page, "Phase 10 Composer Probe");

  const origin = new URL(page.url()).origin;
  const cdp = await page.context().newCDPSession(page);
  await resetCoverage(cdp);

  await page.getByLabel("Meal description").pressSequentially("oatmeal banana", {
    delay: 10,
  });
  await page.getByLabel("Force web search").check();
  await expect(page.getByLabel("Meal description")).toHaveValue("oatmeal banana");
  await expect(page.getByLabel("Force web search")).toBeChecked();

  const counts = await takeCoverage(cdp, origin);
  expect(
    counts.MealComposer ?? 0,
    "MealComposer must own the typing/toggle state and rerender while typing in Meal description and toggling Force web search (P10-AC-2)",
  ).toBeGreaterThan(0);
  for (const name of [
    "Dashboard",
    "EntryRow",
    "ManualEntryForm",
    "HistoryTrendsSection",
    "TdeeCalculator",
    "SettingsPanel",
  ]) {
    expectNoRerender(counts, name, "P10-AC-2");
  }
});

test("P10-AC-3/P10-T2: voice timer ticks execute VoiceRecordingPanel only and the interval is cleared on Stop recording", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const activeIntervals = new Set<number>();
    (window as unknown as Record<string, unknown>).__phase10ActiveIntervals =
      activeIntervals;
    const originalSetInterval = window.setInterval.bind(window);
    const originalClearInterval = window.clearInterval.bind(window);
    window.setInterval = ((
      handler: TimerHandler,
      timeout?: number,
      ...args: unknown[]
    ) => {
      const id = originalSetInterval(handler, timeout, ...args);
      activeIntervals.add(id);
      return id;
    }) as typeof window.setInterval;
    window.clearInterval = ((id?: number) => {
      if (typeof id === "number") activeIntervals.delete(id);
      return originalClearInterval(id);
    }) as typeof window.clearInterval;

    const fakeStream = {
      getTracks: () => [{ stop: () => undefined }],
    };
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async () => fakeStream,
      },
    });
    class FakeMediaRecorder {
      static isTypeSupported = () => true;
      mimeType = "audio/webm";
      state: "inactive" | "recording" = "inactive";
      ondataavailable: ((event: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((event: unknown) => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        const blob = new Blob(["fake-phase10-webm-audio"], { type: "audio/webm" });
        if (this.ondataavailable) this.ondataavailable({ data: blob });
        if (this.onstop) this.onstop();
      }
    }
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: FakeMediaRecorder,
    });
  });

  await page.route("**/api/ai/transcribe", async (route) => {
    await fulfillJson(
      route,
      { error: "mocked phase10 transcription failure", code: "TRANSCRIPTION_FAILED" },
      502,
    );
  });

  await signIn(page);
  await expandAdvancedSections(page);
  await seedManualEntry(page, "Phase 10 Voice Probe");

  const origin = new URL(page.url()).origin;
  const intervalCount = () =>
    page.evaluate(
      () =>
        (
          (window as unknown as Record<string, unknown>)
            .__phase10ActiveIntervals as Set<number>
        ).size,
    );
  const baselineIntervals = await intervalCount();

  const cdp = await page.context().newCDPSession(page);
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  const voicePanel = page.locator('section[aria-label="Voice recording"]');
  await expect(voicePanel).toBeVisible();
  await expect(voicePanel).toContainText(/Recording…/);

  await resetCoverage(cdp);
  await expect(voicePanel).toContainText(/Recording…\s*[1-9]\d*s\s*\/\s*60s/, {
    timeout: 6_000,
  });
  await page.waitForTimeout(350);
  const counts = await takeCoverage(cdp, origin);

  expect(
    counts.VoiceRecordingPanel ?? 0,
    "VoiceRecordingPanel must own the elapsed/timer state and rerender on timer ticks (P10-AC-3)",
  ).toBeGreaterThan(0);
  for (const name of [
    "Dashboard",
    "EntryRow",
    "ManualEntryForm",
    "HistoryTrendsSection",
    "TdeeCalculator",
    "SettingsPanel",
  ]) {
    expectNoRerender(counts, name, "P10-AC-3");
  }
  expect(
    await intervalCount(),
    "recording must run the timer interval inside VoiceRecordingPanel (P10-AC-3)",
  ).toBeGreaterThanOrEqual(baselineIntervals + 1);

  await voicePanel.getByRole("button", { name: "Stop recording" }).click();
  await expect(voicePanel.getByRole("button", { name: "Retry transcription" })).toBeVisible({
    timeout: 10_000,
  });
  await expect(voicePanel).not.toContainText(/Recording…/);
  await expect
    .poll(intervalCount, {
      timeout: 5_000,
      message: "Stop recording/finalize must clear the voice timer interval (P10-AC-3)",
    })
    .toBeLessThanOrEqual(baselineIntervals);
});

test("P10-AC-4/P10-T3: editing Preview & Confirm form state does not rerender expanded History & Trends, TDEE calculator or Settings", async ({
  page,
}) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "phase10 chicken",
          kcal: 250,
          proteinG: 46,
          carbsG: 0,
          fatG: 5,
          grams: 200,
          quantity: null,
          unit: null,
          assumptionNote: "phase10 mocked estimate",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await expandAdvancedSections(page);

  await page.getByLabel("Meal description").fill("200g chicken breast");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview.getByLabel("Preview item 1 name")).toHaveValue("phase10 chicken");

  const origin = new URL(page.url()).origin;
  const cdp = await page.context().newCDPSession(page);
  await resetCoverage(cdp);

  await preview.getByLabel("Preview item 1 name").fill("phase10 chicken edited");
  await preview.getByLabel("Preview item 1 calories (kcal)").fill("240");
  await expect(preview.getByLabel("Preview item 1 name")).toHaveValue("phase10 chicken edited");
  await expect(preview.getByLabel("Preview item 1 calories (kcal)")).toHaveValue("240");

  const counts = await takeCoverage(cdp, origin);
  for (const name of ["HistoryTrendsSection", "TdeeCalculator", "SettingsPanel"]) {
    expectNoRerender(counts, name, "P10-AC-4");
  }
});
