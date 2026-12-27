import { test, expect } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";

// Phase 6 e2e (P6-T1, P6-T2, P6-T3, P6-T4).
// Covers P6-AC-1 (shared control classes, pressed/focus/disabled/selected/busy
// styling), P6-AC-2 (>=44px touch targets at 412x915, no horizontal overflow),
// P6-AC-3 (busy/disabled/aria-busy/busy-label states and double-tap
// single-submit for Estimate, Confirm, Add, Re-log, Correct, photo, barcode,
// voice, delete/undo/save), P6-AC-4 (empty Estimate disabled, inline
// role=alert validation preserving inputs), P6-AC-5 (scroll/focus Preview &
// Confirm and Correct with AI, keyboard Cancel/Retry), P6-AC-6 (polite
// aria-live status announcer + Undo toast above the fixed composer).
// Contracts assumed: see TASKS.md "Phase 6 acceptance contract (2026-12-23)".
// Dev fallback passcode "changeme"; provider routes mocked at the browser
// boundary; server actions run against the real in-memory store.

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK4cAAAAASUVORK5CYII=",
  "base64",
);

const VIEWPORT = { width: 412, height: 915 };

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

function previewSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
}

function dayListSection(page: Page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

function photoSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Photo capture" }),
  });
}

function barcodeSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Barcode scanner" }),
  });
}

function correctionSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Correct with AI" }),
  });
}

function voiceSection(page: Page) {
  return page.getByRole("region", { name: "Voice recording" });
}

function manualSection(page: Page) {
  return page.locator("#manual-entry");
}

function entryCard(page: Page, name: string) {
  return dayListSection(page)
    .locator(".card")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

function announceRegion(page: Page) {
  return page.locator('[aria-live="polite"]').first();
}

function isServerActionPost(route: Route): boolean {
  const req = route.request();
  if (req.method() !== "POST") return false;
  const headers = req.headers();
  if (headers["next-action"] !== undefined) return true;
  try {
    return new URL(req.url()).pathname === "/";
  } catch {
    return false;
  }
}

// Delays Next.js Server Action POSTs so busy states and double taps are
// observable. Specific /api/* routes registered after this one take priority.
async function installActionDelay(page: Page, delayMs: number, counter: { count: number }) {
  await page.route("**/*", async (route) => {
    if (isServerActionPost(route)) {
      counter.count += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      await route.continue();
      return;
    }
    // Fall through to more specific routes (e.g. /api/ai/estimate mocks)
    // registered before this catch-all handler.
    await route.fallback();
  });
}

async function doubleClickElement(locator: Locator) {
  await locator.evaluate((el) => {
    const node = el as HTMLElement;
    node.click();
    node.click();
  });
}

async function expectBusy(button: Locator, idleText: string, label: string) {
  await expect(button, `${label} must be disabled while in flight (P6-AC-3)`).toBeDisabled();
  await expect(
    button,
    `${label} must set aria-busy="true" while in flight (P6-AC-3)`,
  ).toHaveAttribute("aria-busy", "true");
  const busyText = (await button.innerText()).trim();
  const spinner = button.locator('[data-spinner], .spinner, [role="progressbar"]').first();
  const spinnerVisible = (await spinner.count()) > 0 && (await spinner.isVisible());
  const changedLabel =
    busyText !== idleText &&
    /(…|\.\.\.|loading|working|saving|adding|estimating|looking|analyzing|correct|delet|undo|transcrib|re-log|relog|logging|busy|please wait)/i.test(
      busyText,
    );
  expect(
    spinnerVisible || changedLabel,
    `${label} must show a visible busy label or spinner while in flight (P6-AC-3); idle="${idleText}" busy="${busyText}"`,
  ).toBe(true);
}

async function touchTargetViolations(page: Page) {
  return await page.evaluate(() => {
    const selector =
      'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="checkbox"], [role="tab"], summary';
    const elements = Array.from(document.querySelectorAll(selector));
    const violations: Array<Record<string, unknown>> = [];
    for (const el of elements) {
      const htmlEl = el as HTMLElement;
      if (htmlEl.closest('[aria-hidden="true"], [hidden]')) continue;
      const style = getComputedStyle(htmlEl);
      if (style.display === "none" || style.visibility === "hidden") continue;
      const rect = htmlEl.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) continue;
      if (rect.width >= 44 && rect.height >= 44) continue;

      // Effective target may be the wrapping/associated label (>=44px height
      // and full-width label target) for inputs/checkboxes.
      const label =
        htmlEl.closest("label") ||
        (htmlEl.id ? document.querySelector(`label[for="${htmlEl.id}"]`) : null);
      if (label) {
        const lr = label.getBoundingClientRect();
        if (lr.width >= 44 && lr.height >= 44) continue;
      }
      violations.push({
        tag: htmlEl.tagName.toLowerCase(),
        type: htmlEl.getAttribute("type"),
        text: (htmlEl.textContent || htmlEl.getAttribute("aria-label") || "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, 60),
        width: Math.round(rect.width * 10) / 10,
        height: Math.round(rect.height * 10) / 10,
      });
    }
    return violations;
  });
}

async function expectTouchTargets(page: Page, stateLabel: string) {
  const violations = await touchTargetViolations(page);
  expect(
    violations,
    `${stateLabel}: every interactive control must have an effective >=44x44px touch target (P6-AC-2); violations: ${JSON.stringify(violations)}`,
  ).toEqual([]);
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    overflow.scrollWidth,
    `${stateLabel}: page must not overflow horizontally at 412px (P6-AC-2)`,
  ).toBeLessThanOrEqual(overflow.innerWidth + 1);
}

async function stubMediaRecorder(page: Page) {
  await page.addInitScript(() => {
    const fakeStream = {
      getTracks: () => [{ stop: () => {} }],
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
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      onerror: ((e: unknown) => void) | null = null;
      start() {
        this.state = "recording";
      }
      stop() {
        this.state = "inactive";
        const blob = new Blob(["fake-webm-audio-data"], { type: "audio/webm" });
        if (this.ondataavailable) this.ondataavailable({ data: blob });
        if (this.onstop) this.onstop();
      }
    }
    Object.defineProperty(window, "MediaRecorder", {
      configurable: true,
      value: FakeMediaRecorder,
    });
  });
}

async function seedManualEntry(page: Page, name: string, kcal: string) {
  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill(kcal);
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText(name, { exact: true })).toBeVisible();
}

test("P6-AC-1/P6-AC-2/P6-AC-4: shared control classes, selected/disabled/focus/busy styling and >=44px touch targets with no horizontal overflow", async ({
  page,
}) => {
  await signIn(page);

  const estimateBtn = page.getByRole("button", { name: /^Estimat/ });
  const idleClasses = (await estimateBtn.getAttribute("class")) ?? "";
  expect(idleClasses, "Estimate must use shared .btn .btn-primary classes (P6-AC-1)").toMatch(/\bbtn\b/);
  expect(idleClasses, "Estimate must use .btn-primary (P6-AC-1)").toMatch(/\bbtn-primary\b/);

  const computed = await estimateBtn.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      minHeight: parseFloat(s.minHeight),
      height: el.getBoundingClientRect().height,
      transitionDuration: s.transitionDuration,
      opacity: s.opacity,
      pointerEvents: s.pointerEvents,
      cursor: s.cursor,
    };
  });
  expect(computed.minHeight, "shared .btn must set min-height >= 44px (P6-AC-1)").toBeGreaterThanOrEqual(44);
  const durations = computed.transitionDuration.split(",").map((part) => {
    const value = part.trim();
    if (value.endsWith("ms")) return parseFloat(value);
    if (value.endsWith("s")) return parseFloat(value) * 1000;
    return 0;
  });
  expect(
    durations.some((ms) => ms > 0 && ms <= 300),
    `controls need a short transition (P6-AC-1), got ${computed.transitionDuration}`,
  ).toBe(true);

  // Empty/whitespace meal description disables Estimate and dims/blocks it.
  await expect(estimateBtn, "Estimate must be disabled when meal description is empty (P6-AC-4)").toBeDisabled();
  const disabledStyle = await estimateBtn.evaluate((el) => {
    const s = getComputedStyle(el);
    return { opacity: parseFloat(s.opacity), pointerEvents: s.pointerEvents, cursor: s.cursor };
  });
  expect(
    disabledStyle.opacity,
    "disabled Estimate must be clearly dimmed with opacity < 1 (P6-AC-1)",
  ).toBeLessThan(1);
  expect(
    disabledStyle.pointerEvents === "none" || disabledStyle.cursor === "not-allowed",
    "disabled Estimate must block interaction (P6-AC-1)",
  ).toBe(true);

  await page.getByLabel("Meal description").fill("   ");
  await expect(estimateBtn, "whitespace-only meal description keeps Estimate disabled (P6-AC-4)").toBeDisabled();
  await page.getByLabel("Meal description").fill("2 eggs");
  await expect(estimateBtn, "non-empty meal description enables Estimate (P6-AC-4)").toBeEnabled();

  // Focus-visible ring on keyboard focus.
  let focusInfo: { outlineStyle: string; outlineWidth: string; boxShadow: string; cls: string } | null = null;
  for (let i = 0; i < 20 && !focusInfo; i += 1) {
    await page.keyboard.press("Tab");
    focusInfo = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || !el.matches("button, a")) return null;
      const s = getComputedStyle(el);
      return {
        outlineStyle: s.outlineStyle,
        outlineWidth: s.outlineWidth,
        boxShadow: s.boxShadow,
        cls: el.className,
      };
    });
  }
  expect(focusInfo, "keyboard Tab must focus a control (P6-AC-1)").toBeTruthy();
  const outlineOk =
    focusInfo!.outlineStyle !== "none" && parseFloat(focusInfo!.outlineWidth || "0") >= 2;
  const shadowOk = !!focusInfo!.boxShadow && focusInfo!.boxShadow !== "none";
  expect(
    outlineOk || shadowOk,
    `keyboard-focused control must draw a visible focus ring (>=2px outline or box-shadow) (P6-AC-1); got ${JSON.stringify(focusInfo)}`,
  ).toBe(true);

  // Default dashboard state.
  await expectTouchTargets(page, "default dashboard");

  // Seed an entry so entry actions (Edit, Correct, Save, Scale, Delete) render.
  await page.getByLabel("Meal description").fill("");
  await seedManualEntry(page, "p6 touch probe", "180");
  await expectTouchTargets(page, "day entry actions");

  // Edit form controls.
  const card = entryCard(page, "p6 touch probe");
  await card.getByRole("button", { name: "Edit" }).click();
  await expectTouchTargets(page, "entry edit form");
  await card.getByRole("button", { name: "Cancel" }).click();

  // Favorites & Recent panel (Recent meal Re-log / Save to Favorites).
  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const favPanel = page.locator("section", {
    has: page.getByRole("heading", { name: "Favorites & Recent" }),
  });
  await expect(favPanel).toBeVisible();
  await expect(favPanel.getByText("p6 touch probe", { exact: true })).toBeVisible();
  await expectTouchTargets(page, "Favorites & Recent panel");
  await page.getByRole("button", { name: "Favorites & Recent" }).click();

  // Photo panel + segmented selected styling.
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  const photo = photoSection(page);
  await expect(photo).toBeVisible();
  const labelMode = photo.getByRole("button", { name: "Nutrition label" });
  const mealMode = photo.getByRole("button", { name: "Meal photo(s)" });
  expect(
    (await labelMode.getAttribute("class")) ?? "",
    "photo mode segmented controls must use .btn-segmented (P6-AC-1)",
  ).toMatch(/\bbtn-segmented\b/);
  await expect(labelMode).toHaveAttribute("aria-pressed", "true");
  const selectedStyle = await labelMode.evaluate((el) => getComputedStyle(el).backgroundColor);
  const unselectedStyle = await mealMode.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(
    selectedStyle,
    "selected segmented control must be visually distinct from unselected (P6-AC-1)",
  ).not.toBe(unselectedStyle);
  await expectTouchTargets(page, "Photo capture panel");
  await photo.getByRole("button", { name: "Close photo panel" }).click();

  // Barcode panel.
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const barcode = barcodeSection(page);
  await expect(barcode).toBeVisible();
  await expectTouchTargets(page, "Barcode scanner panel");
  await barcode.getByRole("button", { name: "Close barcode panel" }).click();

  // Preview & Confirm panel controls.
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "p6 touch preview probe",
          kcal: 120,
          proteinG: 10,
          carbsG: 8,
          fatG: 4,
          grams: 100,
          quantity: null,
          unit: null,
          assumptionNote: "p6 touch preview",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });
  await page.getByLabel("Meal description").fill("p6 touch preview meal");
  await estimateBtn.click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expectTouchTargets(page, "Preview & Confirm panel");
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();

  // Correct with AI panel controls.
  await card.getByRole("button", { name: "Correct with AI" }).click();
  const correction = correctionSection(page);
  await expect(correction).toBeVisible();
  await expectTouchTargets(page, "Correct with AI panel");
});

test("P6-AC-3/P6-AC-5/P6-AC-6: Estimate shows busy state, double tap makes one request, aria-live announces, and Preview & Confirm scrolls/focuses into view", async ({
  page,
}) => {
  const estimateBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/estimate", async (route) => {
    estimateBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await new Promise((resolve) => setTimeout(resolve, 600));
    await fulfillJson(route, {
      items: [
        {
          name: "p6 estimate probe",
          kcal: 320,
          proteinG: 24,
          carbsG: 30,
          fatG: 10,
          grams: 200,
          quantity: null,
          unit: null,
          assumptionNote: "p6 estimate probe note",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const announcer = announceRegion(page);

  // Scroll to the bottom first so bringing Preview & Confirm into view is
  // observable (the composer is fixed).
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await page.getByLabel("Meal description").fill("p6 estimate meal");

  const estimateBtn = page.getByRole("button", { name: /^Estimat/ });
  const idleText = (await estimateBtn.innerText()).trim();
  await doubleClickElement(estimateBtn);

  await expectBusy(estimateBtn, idleText, "Estimate");
  await expect(
    announcer,
    'dashboard must render a polite aria-live status region (P6-AC-6)',
  ).toBeAttached();
  await expect(
    announcer,
    "aria-live status must announce the in-flight estimate (P6-AC-6)",
  ).toContainText(/estimat/i);

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await page.waitForTimeout(700);
  expect(
    estimateBodies.length,
    "double-tapping Estimate while in flight must send exactly one request (P6-AC-3)",
  ).toBe(1);

  await expect(
    announcer,
    "aria-live status must announce the estimate success (P6-AC-6)",
  ).toContainText(/preview|ready|complete|done|success/i);

  const placement = await preview.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const active = document.activeElement;
    return {
      top: r.top,
      bottom: r.bottom,
      focusedInside: !!(active && el.contains(active)),
      activeTag: active?.tagName ?? null,
    };
  });
  expect(placement.top, "Preview & Confirm must be scrolled into view (P6-AC-5)").toBeGreaterThanOrEqual(0);
  expect(
    placement.top,
    "Preview & Confirm must start within the phone viewport (P6-AC-5)",
  ).toBeLessThan(VIEWPORT.height - 80);
  expect(placement.bottom, "Preview & Confirm must be visible (P6-AC-5)").toBeGreaterThan(0);
  expect(
    placement.focusedInside,
    `Preview & Confirm must receive focus after Estimate succeeds (P6-AC-5); activeElement=${placement.activeTag}`,
  ).toBe(true);
  await expect(preview.getByRole("heading", { name: "Preview & Confirm" })).toBeVisible();

  // Cancel remains keyboard usable.
  const cancel = preview.getByRole("button", { name: "Cancel", exact: true });
  await cancel.focus();
  await page.keyboard.press("Enter");
  await expect(preview).toBeHidden();
});

test("P6-AC-3: Confirm & Save shows busy/disabled state and double tap saves exactly one entry", async ({
  page,
}) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "p6 confirm probe",
          kcal: 280,
          proteinG: 20,
          carbsG: 28,
          fatG: 9,
          grams: 180,
          quantity: null,
          unit: null,
          assumptionNote: "p6 confirm probe note",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const actions = { count: 0 };
  await installActionDelay(page, 700, actions);

  await page.getByLabel("Meal description").fill("p6 confirm meal");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible();

  const confirmBtn = preview.getByRole("button", { name: /^(Confirm|Saving)/ });
  const idleText = (await confirmBtn.innerText()).trim();
  await doubleClickElement(confirmBtn);
  await expectBusy(confirmBtn, idleText, "Confirm & Save");

  await expect(preview).toBeHidden();
  const dayList = dayListSection(page);
  await expect(dayList.getByText("p6 confirm probe", { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  expect(
    actions.count,
    "double-tapping Confirm & Save must make exactly one server-action request (P6-AC-3)",
  ).toBe(1);
  await expect(
    dayList.getByText("p6 confirm probe", { exact: true }),
    "double-tapping Confirm & Save must save at most one entry (P6-AC-3)",
  ).toHaveCount(1);
});

test("P6-AC-3: Add entry shows busy/disabled state and double tap creates exactly one entry", async ({
  page,
}) => {
  await signIn(page);
  const actions = { count: 0 };
  await installActionDelay(page, 700, actions);

  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill("p6 add probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("123");

  const addBtn = manual.getByRole("button", { name: /^(Add entry|Adding)/ });
  const idleText = (await addBtn.innerText()).trim();
  await doubleClickElement(addBtn);
  await expectBusy(addBtn, idleText, "Add entry");

  const dayList = dayListSection(page);
  await expect(dayList.getByText("p6 add probe", { exact: true })).toBeVisible();
  await page.waitForTimeout(700);
  expect(
    actions.count,
    "double-tapping Add entry must make exactly one server-action request (P6-AC-3)",
  ).toBe(1);
  await expect(
    dayList.getByText("p6 add probe", { exact: true }),
    "double-tapping Add entry must create exactly one entry (P6-AC-3)",
  ).toHaveCount(1);
});

test("P6-AC-4: invalid manual Add/Edit and server failures show inline role=alert errors and preserve inputs", async ({
  page,
}) => {
  await signIn(page);
  const manual = manualSection(page);
  const dayList = dayListSection(page);

  // Missing calories: inline role=alert, inputs preserved, nothing saved.
  await manual.getByLabel("Name", { exact: true }).fill("p6 invalid probe");
  await manual.getByRole("button", { name: "Add entry" }).click();
  const validationAlert = manual.getByRole("alert");
  await expect(
    validationAlert,
    "invalid manual Add must show an inline role=alert error (P6-AC-4)",
  ).toBeVisible();
  await expect(validationAlert).not.toBeEmpty();
  await expect(
    manual.getByLabel("Name", { exact: true }),
    "invalid manual Add must preserve the entered name (P6-AC-4)",
  ).toHaveValue("p6 invalid probe");
  await expect(dayList.getByText("p6 invalid probe", { exact: true })).toHaveCount(0);

  // Server failure: inline role=alert, inputs preserved, nothing saved.
  let failActions = false;
  await page.route("**/*", async (route) => {
    if (failActions && isServerActionPost(route)) {
      await route.abort("failed");
      return;
    }
    await route.fallback();
  });

  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("150");
  failActions = true;
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(
    manual.getByRole("alert"),
    "server failure on manual Add must show an inline role=alert error (P6-AC-4)",
  ).toBeVisible();
  await expect(
    manual.getByLabel("Name", { exact: true }),
    "server failure on manual Add must preserve the entered name (P6-AC-4)",
  ).toHaveValue("p6 invalid probe");
  await expect(
    manual.getByLabel("Calories (kcal)", { exact: true }),
    "server failure on manual Add must preserve the entered calories (P6-AC-4)",
  ).toHaveValue("150");
  await expect(dayList.getByText("p6 invalid probe", { exact: true })).toHaveCount(0);
  failActions = false;

  // Seed an entry, then submit an invalid Edit (empty name).
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("");
  await manual.getByLabel("Name", { exact: true }).fill("");
  await seedManualEntry(page, "p6 edit probe", "200");
  const card = entryCard(page, "p6 edit probe");
  await card.getByRole("button", { name: "Edit" }).click();
  const nameInput = card.getByLabel("Name", { exact: true });
  await nameInput.fill("");
  await card.getByRole("button", { name: /^(Save|Saving)/ }).click();
  await expect(
    card.getByRole("alert"),
    "invalid Edit must show an inline role=alert error (P6-AC-4)",
  ).toBeVisible();
  await expect(
    card.getByLabel("Name", { exact: true }),
    "invalid Edit must keep the edit inputs visible and preserved (P6-AC-4)",
  ).toBeVisible();
  await expect(
    dayList.getByText("p6 edit probe", { exact: true }),
    "invalid Edit must not lose the saved entry (P6-AC-4)",
  ).toBeVisible();
});

test("P6-AC-3: Re-log shows busy/disabled state and double tap logs exactly one copy", async ({
  page,
}) => {
  await signIn(page);
  await seedManualEntry(page, "p6 relog probe", "210");

  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const panel = page.locator("section", {
    has: page.getByRole("heading", { name: "Favorites & Recent" }),
  });
  await expect(panel).toBeVisible();
  const row = panel
    .locator("li")
    .filter({ has: page.getByText("p6 relog probe", { exact: true }) })
    .first();
  await expect(row).toBeVisible();

  const actions = { count: 0 };
  await installActionDelay(page, 700, actions);

  const relogBtn = row.getByRole("button", { name: /^(Re-log|Re-logging|Logging)/ }).first();
  const idleText = (await relogBtn.innerText()).trim();
  await doubleClickElement(relogBtn);
  await expectBusy(relogBtn, idleText, "Re-log");

  const dayList = dayListSection(page);
  await expect(dayList.getByText("p6 relog probe", { exact: true })).toHaveCount(2);
  await page.waitForTimeout(700);
  expect(
    actions.count,
    "double-tapping Re-log must make exactly one server-action request (P6-AC-3)",
  ).toBe(1);
  await expect(
    dayList.getByText("p6 relog probe", { exact: true }),
    "double-tapping Re-log must log exactly one copy (P6-AC-3)",
  ).toHaveCount(2);
});

test("P6-AC-3: barcode lookup, Analyze photo and Correct show busy states and ignore double taps", async ({
  page,
}) => {
  const barcodeBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/barcode/lookup", async (route) => {
    barcodeBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await new Promise((resolve) => setTimeout(resolve, 550));
    await fulfillJson(route, {
      found: true,
      source: "open_food_facts",
      barcode: "9300652011005",
      product: {
        name: "p6 barcode probe",
        brand: "P6",
        barcode: "9300652011005",
        kcalPer100g: 350,
        proteinPer100g: 10,
        carbsPer100g: 60,
        fatPer100g: 8,
        defaultServingGrams: 50,
        assumptionNote: "p6 barcode probe",
      },
    });
  });

  const photoBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/photo", async (route) => {
    photoBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await new Promise((resolve) => setTimeout(resolve, 550));
    await fulfillJson(route, {
      items: [
        {
          name: "p6 photo probe",
          kcal: 190,
          proteinG: 14,
          carbsG: 12,
          fatG: 8,
          grams: 150,
          quantity: null,
          unit: null,
          assumptionNote: "p6 photo probe",
        },
      ],
      mode: "label",
      flaggedFields: [],
      hasMissingRequiredValues: false,
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  const correctBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/correct", async (route) => {
    correctBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await new Promise((resolve) => setTimeout(resolve, 550));
    await fulfillJson(route, {
      item: {
        name: "p6 correct probe",
        kcal: 120,
        proteinG: 10,
        carbsG: 10,
        fatG: 4,
        grams: 100,
        quantity: null,
        unit: null,
        assumptionNote: "p6 corrected half portion",
      },
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);

  // Barcode lookup.
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const barcode = barcodeSection(page);
  await expect(barcode).toBeVisible();
  await barcode.getByLabel("Barcode number").fill("9300652011005");
  const lookupBtn = barcode.getByRole("button", { name: /^(Look up|Looking)/ });
  const lookupIdle = (await lookupBtn.innerText()).trim();
  await doubleClickElement(lookupBtn);
  await expectBusy(lookupBtn, lookupIdle, "Look up barcode");
  await expect(barcode.getByText("p6 barcode probe")).toBeVisible();
  await page.waitForTimeout(600);
  expect(
    barcodeBodies.length,
    "double-tapping Look up barcode must send exactly one request (P6-AC-3)",
  ).toBe(1);
  await barcode.getByRole("button", { name: "Close barcode panel" }).click();

  // Analyze photo.
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  const photo = photoSection(page);
  await expect(photo).toBeVisible();
  await photo.getByLabel("Add photos").setInputFiles({
    name: "label.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await photo.getByLabel("Grams eaten").fill("100");
  const analyzeBtn = photo.getByRole("button", { name: /^(Analyze|Analyzing)/ });
  const analyzeIdle = (await analyzeBtn.innerText()).trim();
  await doubleClickElement(analyzeBtn);
  await expectBusy(analyzeBtn, analyzeIdle, "Analyze photo");
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await page.waitForTimeout(600);
  expect(
    photoBodies.length,
    "double-tapping Analyze photo must send exactly one request (P6-AC-3)",
  ).toBe(1);
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await photo.getByRole("button", { name: "Close photo panel" }).click();

  // Correct with AI.
  await seedManualEntry(page, "p6 correct probe", "240");
  const card = entryCard(page, "p6 correct probe");
  await card.getByRole("button", { name: "Correct with AI" }).click();
  const correction = correctionSection(page);
  await expect(correction).toBeVisible();
  await correction.getByLabel("Correction instruction").fill("half portion");
  const correctBtn = correction.getByRole("button", { name: /^(Correct$|Correcting)/ });
  const correctIdle = (await correctBtn.innerText()).trim();
  await doubleClickElement(correctBtn);
  await expectBusy(correctBtn, correctIdle, "Correct");
  await expect(preview).toBeVisible();
  await page.waitForTimeout(600);
  expect(
    correctBodies.length,
    "double-tapping Correct must send exactly one request (P6-AC-3)",
  ).toBe(1);
});

test("P6-AC-3: voice transcription, Delete, Undo and Save to Favorites expose busy/disabled states and ignore double taps", async ({
  page,
}) => {
  await stubMediaRecorder(page);

  let transcribeRequests = 0;
  await page.route("**/api/ai/transcribe", async (route) => {
    transcribeRequests += 1;
    if (transcribeRequests === 1) {
      await new Promise((resolve) => setTimeout(resolve, 450));
      await fulfillJson(
        route,
        {
          error: "Transcription unavailable right now. Your recording was kept — retry or type manually.",
          code: "TRANSCRIPTION_FAILED",
        },
        502,
      );
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 550));
    await fulfillJson(route, {
      transcript: "p6 voice transcript",
      model: "test",
      retried: true,
    });
  });

  await signIn(page);

  // Voice: busy while transcribing, Retry transcription busy + single retry.
  await page.getByRole("button", { name: "Voice", exact: true }).click();
  await page.getByRole("button", { name: "Stop recording" }).click();
  const voice = voiceSection(page);
  await expect(voice).toBeVisible();
  await expect(
    voice,
    'voice section must set aria-busy="true" while transcribing (P6-AC-3)',
  ).toHaveAttribute("aria-busy", "true");
  await expect(voice).toContainText(/transcrib/i);

  await expect(voice.getByText(/Transcription unavailable/i)).toBeVisible();
  const retryBtn = voice.getByRole("button", { name: /^(Retry transcription|Retrying)/ });
  await doubleClickElement(retryBtn);
  await expect(voice).toHaveAttribute("aria-busy", "true");
  const retrySpinner = voice.locator('[data-spinner], .spinner, [role="progressbar"]');
  const retryBusyText = (await voice.innerText()).toLowerCase();
  expect(
    (await retrySpinner.count()) > 0 ||
      /transcrib|loading|working|busy|retry/i.test(retryBusyText),
    "voice panel must show a busy label/spinner while retrying transcription (P6-AC-3)",
  ).toBe(true);
  await expect(page.getByLabel("Meal description")).toHaveValue("p6 voice transcript");
  expect(
    transcribeRequests,
    "double-tapping Retry transcription must send exactly one retry request (P6-AC-3)",
  ).toBe(2);

  // Delete / Undo / Save to Favorites busy states (server actions delayed).
  await seedManualEntry(page, "p6 delete probe", "100");
  const actions = { count: 0 };
  await installActionDelay(page, 700, actions);

  const deleteCard = entryCard(page, "p6 delete probe");
  const deleteBtn = deleteCard.getByRole("button", { name: /^(Delete|Deleting)/ });
  const deleteIdle = (await deleteBtn.innerText()).trim();
  await deleteBtn.click();
  await expectBusy(deleteBtn, deleteIdle, "Delete");

  const toast = page.locator('[role="status"]').filter({ hasText: "Entry deleted." }).first();
  await expect(toast).toBeVisible();
  const undoBtn = page.getByRole("button", { name: /^(Undo|Undoing)/ });
  const undoIdle = (await undoBtn.innerText()).trim();
  await undoBtn.click();
  await expectBusy(undoBtn, undoIdle, "Undo");
  await expect(dayListSection(page).getByText("p6 delete probe", { exact: true })).toBeVisible();

  // Save to Favorites from a day entry.
  const saveCard = entryCard(page, "p6 delete probe");
  const saveBtn = saveCard.getByRole("button", { name: /^(Save to Favorites|Saving)/ });
  const saveIdle = (await saveBtn.innerText()).trim();
  await saveBtn.click();
  await expectBusy(saveBtn, saveIdle, "Save to Favorites");
  await expect(saveBtn).toBeEnabled({ timeout: 10_000 });
});

test("P6-AC-5: Correct with AI scrolls/focuses its panel and Cancel/Retry remain keyboard usable", async ({
  page,
}) => {
  await signIn(page);
  await seedManualEntry(page, "p6 focus probe", "200");

  // Scroll to the bottom, then activate Correct with AI without letting the
  // browser scroll the entry into view.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const card = entryCard(page, "p6 focus probe");
  await card.getByRole("button", { name: "Correct with AI" }).evaluate((el) => {
    (el as HTMLElement).click();
  });
  const correction = correctionSection(page);
  await expect(correction).toBeVisible();

  const placement = await correction.evaluate((el) => {
    const r = el.getBoundingClientRect();
    const active = document.activeElement;
    return {
      top: r.top,
      bottom: r.bottom,
      focusedInside: !!(active && el.contains(active)),
      activeTag: active?.tagName ?? null,
    };
  });
  expect(
    placement.top,
    "Correct with AI panel must be scrolled into view when opened (P6-AC-5)",
  ).toBeGreaterThanOrEqual(0);
  expect(
    placement.top,
    "Correct with AI panel must start within the phone viewport (P6-AC-5)",
  ).toBeLessThan(VIEWPORT.height - 80);
  expect(placement.bottom, "Correct with AI panel must be visible (P6-AC-5)").toBeGreaterThan(0);
  expect(
    placement.focusedInside,
    `Correct with AI panel must receive focus when opened (P6-AC-5); activeElement=${placement.activeTag}`,
  ).toBe(true);

  // Cancel keyboard usable.
  const cancel = correction.getByRole("button", { name: "Cancel" });
  await cancel.focus();
  await page.keyboard.press("Enter");
  await expect(correction).toBeHidden();

  // Retry after failure remains keyboard usable.
  let attempts = 0;
  await page.route("**/api/ai/correct", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await fulfillJson(route, { error: "p6 correction failure probe", code: "AI_PROVIDER_FAILED" }, 502);
      return;
    }
    await fulfillJson(route, {
      item: {
        name: "p6 focus probe",
        kcal: 100,
        proteinG: 10,
        carbsG: 5,
        fatG: 2,
        grams: 100,
        quantity: null,
        unit: null,
        assumptionNote: "p6 correction retry",
      },
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await card.getByRole("button", { name: "Correct with AI" }).click();
  await expect(correction).toBeVisible();
  await correction.getByLabel("Correction instruction").fill("actually half");
  await correction.getByRole("button", { name: /^(Correct$|Correcting)/ }).click();
  await expect(correction.getByRole("alert")).toContainText("p6 correction failure probe");
  const retry = correction.getByRole("button", { name: "Retry" });
  await retry.focus();
  await page.keyboard.press("Enter");
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  expect(attempts, "Retry via keyboard must re-run the correction exactly once").toBe(2);
  const previewCancel = preview.getByRole("button", { name: "Cancel", exact: true });
  await previewCancel.focus();
  await page.keyboard.press("Enter");
  await expect(preview).toBeHidden();
});

test("P6-AC-6: aria-live announces errors and the Undo toast sits above the fixed composer and stays clickable", async ({
  page,
}) => {
  await signIn(page);

  // Error announcement.
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, { error: "p6 estimate failure probe", code: "AI_PROVIDER_FAILED" }, 502);
  });
  await page.getByLabel("Meal description").fill("p6 error meal");
  await page.getByRole("button", { name: /^Estimat/ }).click();
  await expect(page.getByRole("alert").filter({ hasText: "p6 estimate failure probe" })).toBeVisible();
  const announcer = announceRegion(page);
  await expect(
    announcer,
    'dashboard must render a polite aria-live status region (P6-AC-6)',
  ).toBeAttached();
  await expect(
    announcer,
    "aria-live status must announce the estimate error outcome (P6-AC-6)",
  ).toContainText(/fail|error|could not|unable|try again/i);
  await expect(
    page.getByLabel("Meal description"),
    "estimate error must preserve the meal description (P6-AC-4)",
  ).toHaveValue("p6 error meal");

  // Undo toast placement above the fixed bottom composer.
  await page.getByLabel("Meal description").fill("");
  await seedManualEntry(page, "p6 toast probe", "180");
  const card = entryCard(page, "p6 toast probe");
  await card.getByRole("button", { name: "Delete" }).click();
  const toast = page
    .locator('[role="status"]')
    .filter({ hasText: "Entry deleted." })
    .first();
  await expect(toast).toBeVisible();

  const geometry = await page.evaluate(() => {
    const textareas = Array.from(document.querySelectorAll("textarea"));
    const meal = textareas.find((t) => {
      const label = t.getAttribute("aria-label") || t.closest("label")?.textContent || "";
      return label.includes("Meal description");
    });
    let composer: Element | null = meal ?? null;
    while (composer && getComputedStyle(composer).position !== "fixed") {
      composer = composer.parentElement;
    }
    const toastEl = Array.from(document.querySelectorAll('[role="status"]')).find((el) =>
      (el.textContent || "").includes("Entry deleted."),
    );
    const rect = (el: Element | null) => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    };
    return {
      composer: rect(composer),
      toast: rect(toastEl ?? null),
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });
  expect(geometry.composer, "fixed bottom composer must exist").toBeTruthy();
  expect(geometry.toast, "Undo toast must be visible").toBeTruthy();
  const c = geometry.composer!;
  const t = geometry.toast!;
  expect(
    t.bottom,
    `Undo toast must sit above the fixed composer without overlapping (P6-AC-6); toast=${JSON.stringify(t)} composer=${JSON.stringify(c)}`,
  ).toBeLessThanOrEqual(c.top + 0.5);
  expect(t.top, "Undo toast must remain inside the viewport (P6-AC-6)").toBeGreaterThanOrEqual(0);
  expect(t.left, "Undo toast must remain inside the viewport (P6-AC-6)").toBeGreaterThanOrEqual(0);
  expect(t.right, "Undo toast must remain inside the viewport (P6-AC-6)").toBeLessThanOrEqual(
    geometry.innerWidth,
  );
  expect(t.bottom, "Undo toast must remain inside the viewport (P6-AC-6)").toBeLessThanOrEqual(
    geometry.innerHeight,
  );

  // Toast remains clickable during its timeout.
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(toast).toBeHidden();
  await expect(dayListSection(page).getByText("p6 toast probe", { exact: true })).toBeVisible();
});
