import { test, expect } from "@playwright/test";
import type { Locator, Page, Route, Request as PWRequest, Response as PWResponse } from "@playwright/test";

// Phase 7 e2e (P7-T1, P7-T2, P7-T3, P7-T4).
// Covers:
// - P7-AC-1: server-rendered first dashboard HTML (summary, targets, entries
//   visible with JavaScript disabled) and no duplicate client getDay /
//   getTrendsView fetch on initial mount.
// - P7-AC-3 / P7-AC-4: Add, multi-item add, Confirm AI, Re-log
//   (pantry/favorite/recent), Edit, Scale, Delete, Undo, weight/goal/settings
//   mutations each complete with one client mutation request whose response
//   carries the updated day + trends snapshot; no follow-up reload requests.
// - P7-AC-6: optimistic add/re-log pending rows with immediate totals, busy
//   indicator, double-tap single request, reconciliation on success, rollback
//   preserving input/error on failure.
// - P7-AC-7: per-date client cache (server-rendered initial date warm, zero
//   reload requests for cached dates, write responses update the cache).
// Contracts assumed: see TASKS.md "Phase 7 acceptance contract (2026-12-24)".
// Dev fallback passcode "changeme"; provider routes mocked at the browser
// boundary; server actions run against the real in-memory store.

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

async function expandDisclosure(page: Page, key: "history" | "tdee" | "settings") {
  const re =
    key === "history" ? /History & Trends/i : key === "tdee" ? /TDEE calculator/i : /^Settings$/i;
  const btn = page.locator("button[aria-expanded]").filter({ hasText: re }).first();
  if ((await btn.count()) === 0) return;
  if ((await btn.getAttribute("aria-expanded")) === "false") {
    await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  }
}

function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

function dayListSection(page: Page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

function manualSection(page: Page) {
  return page.locator("#manual-entry");
}

function favoritesSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Favorites & Recent" }),
  });
}

function entryCard(page: Page, name: string) {
  return dayListSection(page)
    .locator(".card")
    .filter({ has: page.getByText(name, { exact: true }) })
    .first();
}

function isActionRequest(req: PWRequest): boolean {
  if (req.method() !== "POST") return false;
  const headers = req.headers();
  if (headers["next-action"] !== undefined) return true;
  try {
    return new URL(req.url()).pathname === "/";
  } catch {
    return false;
  }
}

type ActionTrace = {
  requests: PWRequest[];
  reset: () => void;
  texts: () => Promise<string>;
};

function createActionTrace(page: Page): ActionTrace {
  const requests: PWRequest[] = [];
  const bodyPromises: Array<Promise<string>> = [];
  page.on("request", (req) => {
    if (isActionRequest(req)) requests.push(req);
  });
  page.on("response", (res: PWResponse) => {
    if (isActionRequest(res.request())) {
      bodyPromises.push(res.text().catch(() => ""));
    }
  });
  return {
    requests,
    reset() {
      requests.length = 0;
      bodyPromises.length = 0;
    },
    async texts() {
      return (await Promise.all(bodyPromises.slice())).join("\n");
    },
  };
}

async function addManualEntry(page: Page, name: string, kcal: string) {
  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill(kcal);
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText(name, { exact: true }).first()).toBeVisible();
}

async function heroKcal(page: Page): Promise<number> {
  const hero = page.locator("main > section").first();
  const text = (await hero.innerText()).replace(/\s+/g, " ");
  const match = /^([\d,]+)\s*\/\s*([\d,]+)/.exec(text);
  expect(match, `hero should show "kcal / target kcal", got: ${text}`).toBeTruthy();
  return Number(match![1].replace(/,/g, ""));
}

async function assertActionCount(page: Page, trace: ActionTrace, expected: number, label: string) {
  await page.waitForTimeout(300);
  expect(
    trace.requests.length,
    `${label} must complete with ${expected} client mutation request(s) and no follow-up reload requests (P7-AC-3/P7-AC-4); saw ${trace.requests.length}`,
  ).toBe(expected);
}

function assertSnapshotResponse(body: string, label: string, expectedNames: string[] = []) {
  expect(
    body,
    `${label}: server-action response must include the updated day+trends snapshot (series7) in the same response (P7-AC-3)`,
  ).toContain("series7");
  expect(
    body,
    `${label}: server-action response must include the updated trends snapshot (weightTrend) (P7-AC-3)`,
  ).toContain("weightTrend");
  expect(
    body,
    `${label}: server-action response must include the updated day snapshot (gamification) (P7-AC-3)`,
  ).toContain("gamification");
  for (const name of expectedNames) {
    expect(
      body,
      `${label}: server-action response must include the updated entry data (${name}) (P7-AC-3)`,
    ).toContain(name);
  }
}

async function installActionGate(page: Page) {
  let releaseFn: (() => void) | null = null;
  let failMode = false;
  const releasePromise = new Promise<void>((resolve) => {
    releaseFn = resolve;
  });
  const requests: PWRequest[] = [];
  const handler = async (route: Route) => {
    const req = route.request();
    if (!isActionRequest(req)) {
      await route.fallback();
      return;
    }
    requests.push(req);
    await releasePromise;
    if (failMode) {
      await route.fulfill({
        status: 500,
        contentType: "application/json",
        body: JSON.stringify({ error: "forced server failure" }),
      });
    } else {
      await route.continue();
    }
  };
  await page.route("**/*", handler);
  return {
    requests,
    release(mode: "continue" | "fail" = "continue") {
      failMode = mode === "fail";
      releaseFn?.();
    },
    async unroute() {
      await page.unroute("**/*", handler);
    },
  };
}

async function doubleClickElement(locator: Locator) {
  await locator.evaluate((el) => {
    const node = el as HTMLElement;
    node.click();
    node.click();
  });
}

test("P7-AC-1/P7-T1: the first HTML response server-renders the calorie summary, targets and today's entries without an initial Loading screen", async ({
  page,
  browser,
}) => {
  await signIn(page);
  await addManualEntry(page, "p7 ssr probe", "212");

  const heroText = (await page.locator("main > section").first().innerText()).replace(/\s+/g, " ");
  const targetMatch = /\/\s*(\d+)\s*kcal/.exec(heroText);
  expect(targetMatch, `hero should show the target kcal, got: ${heroText}`).toBeTruthy();
  const targetKcal = targetMatch![1];

  const cookies = await page.context().cookies();
  const origin = new URL(page.url()).origin;
  const noJsContext = await browser.newContext({ javaScriptEnabled: false });
  await noJsContext.addCookies(cookies);
  const noJsPage = await noJsContext.newPage();
  await noJsPage.goto(`${origin}/`, { waitUntil: "domcontentloaded" });
  const text = ((await noJsPage.locator("main").innerText()) ?? "").replace(/\s+/g, " ");

  expect(text, "server-rendered HTML must contain the dashboard heading (P7-AC-1)").toContain("Calorie Tracker");
  expect(text, "first HTML response must contain today's entry without client JS (P7-AC-1)").toContain("p7 ssr probe");
  expect(text, "first HTML response must contain the calorie target without client JS (P7-AC-1)").toMatch(
    new RegExp(`/\\s*${targetKcal}\\s*kcal`),
  );
  expect(text, "first HTML response must contain the macro summary (P7-AC-1)").toContain("Protein");
  expect(text, "first HTML response must not show the initial Loading… empty screen (P7-AC-1)").not.toContain("Loading…");
  await noJsContext.close();
});

test("P7-AC-1/P7-T1: initial dashboard mount performs no duplicate client getDay/getTrendsView server-action fetch", async ({
  page,
}) => {
  await signIn(page);
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(300);

  const trace = createActionTrace(page);
  trace.reset();
  await page.goto(page.url());
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await page.waitForTimeout(800);
  expect(
    trace.requests.length,
    `initial mount must not call getDay/getTrendsView server actions when the first day was server-rendered (P7-AC-1); saw ${trace.requests.length}`,
  ).toBe(0);
});

test("P7-AC-3/P7-AC-4: Add, Edit, Scale, Delete and Undo each complete in one mutation request whose response returns day+trends", async ({
  page,
}) => {
  await signIn(page);
  const trace = createActionTrace(page);

  // Add manual entry.
  trace.reset();
  await addManualEntry(page, "p7 one request probe", "260");
  await assertActionCount(page, trace, 1, "Add entry");
  let body = await trace.texts();
  assertSnapshotResponse(body, "Add entry", ["p7 one request probe"]);

  // Edit entry.
  trace.reset();
  let card = entryCard(page, "p7 one request probe");
  await card.getByRole("button", { name: "Edit" }).click();
  await card.getByLabel("Name").fill("p7 one request edited");
  await card.getByLabel("Calories kcal").fill("300");
  await card.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dayListSection(page).getByText("p7 one request edited", { exact: true }).first()).toBeVisible();
  await assertActionCount(page, trace, 1, "Edit entry");
  body = await trace.texts();
  assertSnapshotResponse(body, "Edit entry", ["p7 one request edited"]);

  // Scale entry (2x -> 600 kcal).
  trace.reset();
  card = entryCard(page, "p7 one request edited");
  await card.getByRole("button", { name: "2×", exact: true }).click();
  await expect(card.getByText(/600 kcal/)).toBeVisible();
  await assertActionCount(page, trace, 1, "Scale entry");
  body = await trace.texts();
  assertSnapshotResponse(body, "Scale entry", ["p7 one request edited"]);

  // Delete entry.
  trace.reset();
  card = entryCard(page, "p7 one request edited");
  await card.getByRole("button", { name: "Delete" }).click();
  await expect(dayListSection(page).getByText("p7 one request edited", { exact: true })).toHaveCount(0);
  await assertActionCount(page, trace, 1, "Delete entry");
  body = await trace.texts();
  assertSnapshotResponse(body, "Delete entry");

  // Undo delete.
  trace.reset();
  await page.getByRole("button", { name: /^Undo/ }).click();
  await expect(dayListSection(page).getByText("p7 one request edited", { exact: true }).first()).toBeVisible();
  await assertActionCount(page, trace, 1, "Undo delete");
  body = await trace.texts();
  assertSnapshotResponse(body, "Undo delete", ["p7 one request edited"]);
});

test("P7-AC-4/P7-T3: multi-item add and Confirm AI each complete in one mutation request returning day+trends", async ({
  page,
}) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "p7 ai confirm probe",
          kcal: 310,
          proteinG: 24,
          carbsG: 30,
          fatG: 9,
          grams: 180,
          quantity: null,
          unit: null,
          assumptionNote: "phase7 estimate mock",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const trace = createActionTrace(page);

  // Multi-item manual submission.
  trace.reset();
  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill("p7 multi alpha");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("120");
  await manual.getByRole("button", { name: "Add another item" }).click();
  await manual.getByLabel("Item 2 name").fill("p7 multi beta");
  await manual.getByLabel("Item 2 calories (kcal)").fill("80");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p7 multi alpha", { exact: true }).first()).toBeVisible();
  await expect(dayListSection(page).getByText("p7 multi beta", { exact: true }).first()).toBeVisible();
  await assertActionCount(page, trace, 1, "Multi-item add");
  let body = await trace.texts();
  assertSnapshotResponse(body, "Multi-item add", ["p7 multi alpha", "p7 multi beta"]);

  // Confirm AI entries.
  await page.getByLabel("Meal description").fill("p7 ai confirm meal");
  await page.getByRole("button", { name: /^Estimate/ }).click();
  const preview = page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
  await expect(preview).toBeVisible();
  trace.reset();
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(dayListSection(page).getByText("p7 ai confirm probe", { exact: true }).first()).toBeVisible();
  await assertActionCount(page, trace, 1, "Confirm AI entries");
  body = await trace.texts();
  assertSnapshotResponse(body, "Confirm AI entries", ["p7 ai confirm probe"]);
});

test("P7-AC-4/P7-T3: Re-logging a Pantry item, Favorite and Recent meal each completes in one mutation request returning day+trends", async ({
  page,
}) => {
  await page.route("**/api/barcode/lookup", async (route) => {
    await fulfillJson(route, {
      found: true,
      source: "open_food_facts",
      barcode: "9300605499999",
      product: {
        name: "p7 relog pantry probe",
        brand: "P7 Brand",
        barcode: "9300605499999",
        kcalPer100g: 400,
        proteinPer100g: 30,
        carbsPer100g: 40,
        fatPer100g: 10,
        defaultServingGrams: 50,
        assumptionNote: "Open Food Facts per 100g",
      },
      suggestLabelPhoto: false,
    });
  });

  await signIn(page);
  const trace = createActionTrace(page);

  // Seed Pantry via barcode panel -> Save to Favorites/Pantry.
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const barcodePanel = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcode scanner" }),
  });
  await barcodePanel.getByLabel("Barcode number").fill("9300605499999");
  await barcodePanel.getByRole("button", { name: "Look up barcode" }).click();
  await expect(barcodePanel.getByText("p7 relog pantry probe")).toBeVisible();
  await barcodePanel.getByRole("button", { name: "Save to Favorites/Pantry" }).click();
  await expect(barcodePanel.getByText(/saved to (favorites|pantry)/i)).toBeVisible();
  await barcodePanel.getByRole("button", { name: "Close barcode panel" }).click();

  // Seed an entry and save it as a Favorite.
  await addManualEntry(page, "p7 relog source probe", "180");
  const sourceCard = entryCard(page, "p7 relog source probe");
  await sourceCard.getByRole("button", { name: "Save to Favorites" }).click();
  await expect(sourceCard.getByRole("button", { name: "Save to Favorites" })).toBeEnabled();
  await page.waitForTimeout(250);

  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const panel = favoritesSection(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByText("p7 relog pantry probe").first()).toBeVisible();
  await expect(panel.getByText("p7 relog source probe").first()).toBeVisible();
  await page.waitForTimeout(300);

  // 1) Pantry re-log.
  const pantryList = panel
    .getByRole("heading", { name: "Pantry", exact: true })
    .locator("xpath=following-sibling::ul[1]");
  const pantryRow = pantryList.locator("li").filter({ hasText: "p7 relog pantry probe" }).first();
  trace.reset();
  await pantryRow.getByRole("button", { name: /^Re-log/ }).click();
  await expect(dayListSection(page).getByText("p7 relog pantry probe", { exact: true }).first()).toBeVisible();
  await assertActionCount(page, trace, 1, "Re-log Pantry item");
  let body = await trace.texts();
  assertSnapshotResponse(body, "Re-log Pantry item", ["p7 relog pantry probe"]);

  // 2) Favorite re-log.
  const favoritesList = panel
    .getByRole("heading", { name: "Favorites", exact: true })
    .locator("xpath=following-sibling::ul[1]");
  const favoriteRow = favoritesList.locator("li").filter({ hasText: "p7 relog source probe" }).first();
  trace.reset();
  await favoriteRow.getByRole("button", { name: /^Re-log/ }).click();
  await expect(dayListSection(page).getByText("p7 relog source probe", { exact: true })).toHaveCount(2);
  await assertActionCount(page, trace, 1, "Re-log Favorite meal");
  body = await trace.texts();
  assertSnapshotResponse(body, "Re-log Favorite meal", ["p7 relog source probe"]);

  // 3) Recent meal re-log.
  const recentList = panel
    .getByRole("heading", { name: "Recent meals", exact: true })
    .locator("xpath=following-sibling::ul[1]");
  const recentRow = recentList.locator("li").filter({ hasText: "p7 relog source probe" }).first();
  trace.reset();
  await recentRow.getByRole("button", { name: /^Re-log/ }).click();
  await expect(dayListSection(page).getByText("p7 relog source probe", { exact: true })).toHaveCount(3);
  await assertActionCount(page, trace, 1, "Re-log Recent meal");
  body = await trace.texts();
  assertSnapshotResponse(body, "Re-log Recent meal", ["p7 relog source probe"]);
});

test("P7-AC-3/P7-T2: weight log/delete, goal override, theme, food defaults, AI settings and auto-recalc mutations return day+trends in one request", async ({
  page,
}) => {
  await signIn(page);
  const trace = createActionTrace(page);
  await expandDisclosure(page, "history");
  await expandDisclosure(page, "tdee");
  await expandDisclosure(page, "settings");

  const trendsSection = page.locator("section", {
    has: page.getByRole("heading", { name: "History & Trends" }),
  });

  // Log weight.
  await trendsSection.getByLabel("Check-in weight (kg)").fill("80.5");
  trace.reset();
  await trendsSection.getByRole("button", { name: "Log weight" }).click();
  await expect(trendsSection.getByText(/80\.5 kg/)).toBeVisible();
  await assertActionCount(page, trace, 1, "Log weight");
  let body = await trace.texts();
  assertSnapshotResponse(body, "Log weight");
  expect(body, "weight log response must include the new check-in").toContain("80.5");

  // Delete weight.
  const weightRow = trendsSection.locator("li").filter({ hasText: "80.5 kg" }).first();
  trace.reset();
  await weightRow.getByRole("button", { name: "Remove check-in" }).click();
  await expect(trendsSection.getByText(/80\.5 kg/)).toHaveCount(0);
  await assertActionCount(page, trace, 1, "Delete weight check-in");
  body = await trace.texts();
  assertSnapshotResponse(body, "Delete weight check-in");

  // Goal override.
  const tdeeSection = page.locator("section", {
    has: page.getByRole("heading", { name: /TDEE calculator/ }),
  });
  await tdeeSection.getByLabel("Calories (kcal)").fill("2100");
  await tdeeSection.getByLabel("Protein (g)").fill("150");
  await tdeeSection.getByLabel("Carbs (g)").fill("210");
  await tdeeSection.getByLabel("Fat (g)").fill("70");
  trace.reset();
  await tdeeSection.getByRole("button", { name: "Save override" }).click();
  await expect(page.locator("main > section").first()).toContainText(/\/\s*2100\s*kcal/);
  await assertActionCount(page, trace, 1, "Save goal override");
  body = await trace.texts();
  assertSnapshotResponse(body, "Save goal override");
  expect(body, "goal override response must include the updated target").toContain("2100");

  const settingsSection = page.locator("section", {
    has: page.getByRole("heading", { name: "Settings", exact: true }),
  });

  // Theme change.
  trace.reset();
  await settingsSection.getByLabel("Theme").selectOption("dark");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await assertActionCount(page, trace, 1, "Save theme");
  body = await trace.texts();
  assertSnapshotResponse(body, "Save theme");

  // Food defaults settings save.
  await settingsSection.getByLabel("Meat & vegetables measured").selectOption("cooked");
  trace.reset();
  await settingsSection.getByRole("button", { name: "Save settings" }).click();
  await expect(settingsSection.getByText("Settings saved.")).toBeVisible();
  await assertActionCount(page, trace, 1, "Save food defaults");
  body = await trace.texts();
  assertSnapshotResponse(body, "Save food defaults");

  // Save AI settings.
  trace.reset();
  await settingsSection.getByRole("button", { name: "Save AI settings" }).click();
  await expect(settingsSection.getByText("AI settings saved.")).toBeVisible();
  await assertActionCount(page, trace, 1, "Save AI settings");
  body = await trace.texts();
  assertSnapshotResponse(body, "Save AI settings");

  // Auto-recalculate TDEE toggle.
  const autoRecalc = trendsSection.getByLabel("Auto-recalculate TDEE on weight check-in");
  trace.reset();
  await autoRecalc.check();
  await page.waitForTimeout(300);
  await assertActionCount(page, trace, 1, "Save auto-recalc setting");
  body = await trace.texts();
  assertSnapshotResponse(body, "Save auto-recalc setting");
});

test("P7-AC-6/P7-T3: Add shows an optimistic pending row with updated totals, sends one request on double-tap, reconciles on success, and rolls back preserving input on failure", async ({
  page,
}) => {
  await signIn(page);
  const baseline = await heroKcal(page);
  const manual = manualSection(page);

  // Success with optimistic pending row + double-tap protection.
  const gate = await installActionGate(page);
  await manual.getByLabel("Name", { exact: true }).fill("p7 optimistic add probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("350");
  await doubleClickElement(manual.getByRole("button", { name: "Add entry" }));

  const pending = dayListSection(page)
    .locator('[data-pending="true"]')
    .filter({ hasText: "p7 optimistic add probe" });
  await expect(
    pending,
    'Add must immediately render an optimistic pending row marked data-pending="true" before the server answers (P7-AC-6)',
  ).toBeVisible();
  const pendingBusy =
    (await pending.getAttribute("aria-busy")) === "true" ||
    (await pending.locator('[data-spinner], .spinner, [role="progressbar"]').count()) > 0 ||
    /(pending|adding|saving|…|\.\.\.)/i.test(await pending.innerText());
  expect(pendingBusy, "optimistic pending row must show a pending/busy indicator (P7-AC-6)").toBe(true);
  expect(
    await heroKcal(page),
    "calorie totals must include the optimistic entry immediately before the server answers (P7-AC-6)",
  ).toBe(baseline + 350);
  expect(
    gate.requests.length,
    "double-tapping Add while pending must still send only one mutation request (P7-AC-6)",
  ).toBe(1);

  gate.release("continue");
  await expect(pending, "pending row must be replaced by the canonical server row on success (P7-AC-6)").toHaveCount(0);
  await expect(dayListSection(page).getByText("p7 optimistic add probe", { exact: true })).toHaveCount(1);
  expect(await heroKcal(page), "totals must reconcile to the canonical response without double counting").toBe(
    baseline + 350,
  );
  await gate.unroute();

  // Failure rollback preserving input and showing error.
  const baselineBeforeFailure = await heroKcal(page);
  const failGate = await installActionGate(page);
  await manual.getByLabel("Name", { exact: true }).fill("p7 optimistic fail probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("275");
  await manual.getByRole("button", { name: "Add entry" }).click();
  const failingPending = dayListSection(page)
    .locator('[data-pending="true"]')
    .filter({ hasText: "p7 optimistic fail probe" });
  await expect(failingPending).toBeVisible();
  expect(await heroKcal(page), "optimistic failure probe must show in totals while pending").toBe(
    baselineBeforeFailure + 275,
  );
  failGate.release("fail");
  await expect(failingPending, "failed add must roll back the optimistic pending row (P7-AC-6)").toHaveCount(0);
  await expect(dayListSection(page).getByText("p7 optimistic fail probe", { exact: true })).toHaveCount(0);
  await expect(manual.getByRole("alert"), "failed add must show an inline error alert (P7-AC-6)").toBeVisible();
  await expect(manual.getByLabel("Name", { exact: true }), "failed add must preserve the name input (P7-AC-6)").toHaveValue(
    "p7 optimistic fail probe",
  );
  await expect(
    manual.getByLabel("Calories (kcal)", { exact: true }),
    "failed add must preserve the calories input (P7-AC-6)",
  ).toHaveValue("275");
  expect(await heroKcal(page), "failed add must restore the previous totals (P7-AC-6)").toBe(baselineBeforeFailure);
  await failGate.unroute();
});

test("P7-AC-6/P7-T3: Re-log shows an optimistic pending row with updated totals, reconciles on success, and rolls back showing an error on failure", async ({
  page,
}) => {
  await signIn(page);
  await addManualEntry(page, "p7 optimistic relog probe", "220");

  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const panel = favoritesSection(page);
  await expect(panel).toBeVisible();
  const recentList = panel
    .getByRole("heading", { name: "Recent meals", exact: true })
    .locator("xpath=following-sibling::ul[1]");
  const recentRow = recentList.locator("li").filter({ hasText: "p7 optimistic relog probe" }).first();
  await expect(recentRow).toBeVisible();
  await page.waitForTimeout(300);

  const baseline = await heroKcal(page);

  // Successful re-log with optimistic row + double-tap protection.
  const gate = await installActionGate(page);
  await doubleClickElement(recentRow.getByRole("button", { name: /^Re-log/ }));
  const pending = dayListSection(page)
    .locator('[data-pending="true"]')
    .filter({ hasText: "p7 optimistic relog probe" });
  await expect(
    pending,
    'Re-log must immediately render an optimistic pending row marked data-pending="true" before the server answers (P7-AC-6)',
  ).toBeVisible();
  const pendingBusy =
    (await pending.getAttribute("aria-busy")) === "true" ||
    (await pending.locator('[data-spinner], .spinner, [role="progressbar"]').count()) > 0 ||
    /(pending|re-log|saving|…|\.\.\.)/i.test(await pending.innerText());
  expect(pendingBusy, "optimistic re-log row must show a pending/busy indicator (P7-AC-6)").toBe(true);
  expect(
    await heroKcal(page),
    "calorie totals must include the optimistic re-log immediately before the server answers (P7-AC-6)",
  ).toBe(baseline + 220);
  expect(
    gate.requests.length,
    "double-tapping Re-log while pending must still send only one mutation request (P7-AC-6)",
  ).toBe(1);

  gate.release("continue");
  await expect(pending).toHaveCount(0);
  await expect(dayListSection(page).getByText("p7 optimistic relog probe", { exact: true })).toHaveCount(2);
  expect(await heroKcal(page), "re-log totals must reconcile to the canonical response without double counting").toBe(
    baseline + 220,
  );
  await gate.unroute();

  // Failed re-log rolls back pending row and keeps totals unchanged.
  const baselineAfterSuccess = await heroKcal(page);
  const failGate = await installActionGate(page);
  await recentRow.getByRole("button", { name: /^Re-log/ }).click();
  const failingPending = dayListSection(page)
    .locator('[data-pending="true"]')
    .filter({ hasText: "p7 optimistic relog probe" });
  await expect(failingPending).toBeVisible();
  expect(await heroKcal(page)).toBe(baselineAfterSuccess + 220);
  failGate.release("fail");
  await expect(failingPending, "failed re-log must roll back the optimistic pending row (P7-AC-6)").toHaveCount(0);
  await expect(panel.getByRole("alert"), "failed re-log must show an error alert (P7-AC-6)").toBeVisible();
  await expect(dayListSection(page).getByText("p7 optimistic relog probe", { exact: true })).toHaveCount(2);
  expect(await heroKcal(page), "failed re-log must restore the previous totals (P7-AC-6)").toBe(baselineAfterSuccess);
  await failGate.unroute();
});

test("P7-AC-7/P7-T3: day views are cached per date (cached dates show immediately with zero reloads) and updated by write responses", async ({
  page,
}) => {
  await signIn(page);
  await addManualEntry(page, "p7 cache probe", "321");

  const trace = createActionTrace(page);
  const nav = page.locator('nav[aria-label="Day navigation"]');
  const dateLabel = nav.locator("strong");
  const todayLabel = (await dateLabel.innerText()).trim();

  // First visit to yesterday is uncached -> loads once.
  trace.reset();
  await page.getByRole("button", { name: /Prev/ }).click();
  await expect(dateLabel).not.toHaveText(todayLabel);
  const yesterdayLabel = (await dateLabel.innerText()).trim();
  await expect(dayListSection(page).getByText("p7 cache probe", { exact: true })).toHaveCount(0);
  await expect(dayListSection(page).getByText(/No entries for this day yet/)).toBeVisible();
  await expect
    .poll(() => trace.requests.length, { message: "first visit to an uncached date should load its data" })
    .toBeGreaterThan(0);
  await page.waitForTimeout(200);

  // Back to today: cached (server-rendered initial date) -> zero requests.
  trace.reset();
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(dateLabel).toHaveText(todayLabel);
  await expect(dayListSection(page).getByText("p7 cache probe", { exact: true })).toBeVisible();
  await page.waitForTimeout(350);
  expect(
    trace.requests.length,
    "navigating back to an already-cached date must not trigger a full dashboard re-fetch (P7-AC-7)",
  ).toBe(0);

  // Yesterday is cached too -> zero requests on revisit.
  await page.getByRole("button", { name: /Prev/ }).click();
  await expect(dateLabel).toHaveText(yesterdayLabel);
  await expect(dayListSection(page).getByText(/No entries for this day yet/)).toBeVisible();
  await page.waitForTimeout(350);
  expect(
    trace.requests.length,
    "revisiting a cached date must trigger zero server-action requests (P7-AC-7)",
  ).toBe(0);

  // Return to today and add another entry; the write response must update today's cache.
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(dateLabel).toHaveText(todayLabel);
  await expect(dayListSection(page).getByText("p7 cache probe", { exact: true })).toBeVisible();
  trace.reset();
  await addManualEntry(page, "p7 cache second probe", "111");
  await assertActionCount(page, trace, 1, "Add entry while caching");

  // Switch away and back: both entries appear from the write-updated cache with zero reloads.
  trace.reset();
  await page.getByRole("button", { name: /Prev/ }).click();
  await expect(dateLabel).toHaveText(yesterdayLabel);
  await expect(dayListSection(page).getByText(/No entries for this day yet/)).toBeVisible();
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(dateLabel).toHaveText(todayLabel);
  await expect(dayListSection(page).getByText("p7 cache probe", { exact: true })).toBeVisible();
  await expect(dayListSection(page).getByText("p7 cache second probe", { exact: true })).toBeVisible();
  await page.waitForTimeout(350);
  expect(
    trace.requests.length,
    "date switching after a write must use the write-updated per-date cache with zero reloads (P7-AC-7)",
  ).toBe(0);
});
