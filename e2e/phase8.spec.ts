import { test, expect } from "@playwright/test";
import type { APIResponse, Page, Route, Request as PWRequest } from "@playwright/test";

// Phase 8 e2e (P8-T2, P8-AC-3).
// Covers:
// - Immediate loading/skeleton state on uncached date navigation, keeping the
//   displayed date label and day entries in sync (no new label over old rows)
//   and announcing loading accessibly.
// - Request-sequence/AbortController stale-response guard: rapid Prev/Next/
//   Today navigation and delayed out-of-order responses (captured before a
//   concurrent write elsewhere) never overwrite the newer selected date/data.
// Contracts assumed: see TASKS.md "Phase 8 acceptance contract (2026-12-24)".
// Dev fallback passcode "changeme"; server actions run against the real
// in-memory store, so a second page shares the same server-side history.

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

function dayListSection(page: Page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

function manualSection(page: Page) {
  return page.locator("#manual-entry");
}

function dateNav(page: Page) {
  return page.locator('nav[aria-label="Day navigation"]');
}

function dateLabel(page: Page) {
  return dateNav(page).locator("strong");
}

function shiftDateKey(localDate: string, delta: number): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

async function addManualEntry(page: Page, name: string, kcal: string) {
  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill(kcal);
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText(name, { exact: true }).first()).toBeVisible();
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

test("P8-AC-3/P8-T2: navigating to an uncached date immediately shows loading/skeleton, keeps date label and entries in sync, hides old entries, and announces loading accessibly", async ({
  page,
}) => {
  await signIn(page);
  await addManualEntry(page, "p8 loading today probe", "310");

  // Seed an entry on yesterday, then reload to reset the client per-date cache
  // so yesterday is uncached for the loading-state test.
  await page.getByRole("button", { name: /Prev/ }).click();
  await expect(dateLabel(page)).not.toHaveText("");
  await expect(dayListSection(page).getByText("p8 loading today probe", { exact: true })).toHaveCount(0);
  await addManualEntry(page, "p8 loading yesterday probe", "420");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  const todayLabel = (await dateLabel(page).innerText()).trim();
  await expect(dayListSection(page).getByText("p8 loading today probe", { exact: true })).toBeVisible();
  const yesterdayLabel = shiftDateKey(todayLabel, -1);

  // Hold any server-action request for the uncached yesterday date.
  let releaseGate: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    releaseGate = resolve;
  });
  let firstHeldResolve: () => void = () => {};
  const firstHeld = new Promise<void>((resolve) => {
    firstHeldResolve = resolve;
  });
  const handler = async (route: Route) => {
    const req = route.request();
    if (!isActionRequest(req)) {
      await route.continue();
      return;
    }
    const body = req.postData() ?? "";
    if (body.includes(yesterdayLabel)) {
      firstHeldResolve();
      await gate;
      try {
        await route.continue();
      } catch {
        // Route/page may already be torn down after a red assertion failure.
      }
      return;
    }
    await route.continue();
  };
  await page.route("**/*", handler);

  try {
    await page.getByRole("button", { name: /Prev/ }).click();
    await Promise.race([firstHeld, page.waitForTimeout(800)]);

    // Immediate synchronized loading state while the request is still held.
    await expect(dateLabel(page)).toHaveText(yesterdayLabel);
    const dayList = dayListSection(page);
    await expect(
      dayList,
      "the day entries region must expose aria-busy=\"true\" while the newly selected uncached date loads (P8-AC-3)",
    ).toHaveAttribute("aria-busy", "true");

    const skeleton = page.locator('[data-day-loading="true"], [data-day-skeleton="true"]').first();
    await expect(
      skeleton,
      "an immediate loading state/skeleton marker ([data-day-loading=\"true\"] or [data-day-skeleton=\"true\"]) must be visible while loading (P8-AC-3)",
    ).toBeVisible();

    await expect(
      dayList.getByText("p8 loading today probe", { exact: true }),
      "old date entries must not remain rendered under the new date label while loading (P8-AC-3)",
    ).toHaveCount(0);

    const liveTexts = await page.locator('[aria-live], [role="status"]').allInnerTexts();
    expect(
      liveTexts.join(" "),
      `loading the new date must be announced accessibly in a live/status region (P8-AC-3); live regions contained: ${JSON.stringify(liveTexts)}`,
    ).toMatch(/loading/i);
  } finally {
    releaseGate();
    await page.waitForTimeout(100);
    await page.unroute("**/*", handler);
  }

  await expect(dateLabel(page)).toHaveText(yesterdayLabel);
  await expect(
    dayListSection(page).getByText("p8 loading yesterday probe", { exact: true }),
  ).toBeVisible();
  await expect(
    dayListSection(page).getByText("p8 loading today probe", { exact: true }),
  ).toHaveCount(0);
  await expect(dayListSection(page)).not.toHaveAttribute("aria-busy", "true");
  await expect(
    page.locator('[data-day-loading="true"], [data-day-skeleton="true"]'),
  ).toHaveCount(0);
});

test("P8-AC-3/P8-T2: rapid Prev/Next/Today navigation ignores delayed out-of-order responses so a stale day never overwrites the newer selection", async ({
  page,
  context,
}) => {
  await signIn(page);
  await addManualEntry(page, "p8 stale today probe", "280");

  // Seed yesterday (d1) with its own entry, then reload to reset client cache.
  await page.getByRole("button", { name: /Prev/ }).click();
  await expect(dateLabel(page)).not.toHaveText("");
  await addManualEntry(page, "p8 stale d1 probe", "360");
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(dayListSection(page).getByText("p8 stale today probe", { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  const todayLabel = (await dateLabel(page).innerText()).trim();
  const d1Label = shiftDateKey(todayLabel, -1);
  await expect(dayListSection(page).getByText("p8 stale today probe", { exact: true })).toBeVisible();

  // Date loads use the existing getDay + getTrendsView server-action pair
  // (2 requests per uncached date, serialized by Next's action queue):
  //   count 1 = wave 1 getDay         -> captured before a concurrent write
  //   count 2 = wave 1 getTrendsView  -> allowed after wave 1 gate release
  //   count 3 = wave 2 getDay         -> held until stale wave 1 must be ignored
  //   count 4 = wave 2 getTrendsView  -> released with wave 2
  let d1Requests = 0;
  const heldWave1: Array<{ route: Route; response: APIResponse }> = [];
  let releaseWave1Gate: () => void = () => {};
  const wave1Gate = new Promise<void>((resolve) => {
    releaseWave1Gate = resolve;
  });
  let releaseWave2Gate: () => void = () => {};
  const wave2Gate = new Promise<void>((resolve) => {
    releaseWave2Gate = resolve;
  });
  let capturedResolve: () => void = () => {};
  const firstCaptured = new Promise<void>((resolve) => {
    capturedResolve = resolve;
  });
  let wave2HeldResolve: () => void = () => {};
  const wave2Held = new Promise<void>((resolve) => {
    wave2HeldResolve = resolve;
  });

  const handler = async (route: Route) => {
    const req = route.request();
    if (!isActionRequest(req)) {
      await route.continue();
      return;
    }
    const body = req.postData() ?? "";
    if (!body.includes(d1Label)) {
      await route.continue();
      return;
    }
    d1Requests += 1;
    const index = d1Requests;
    if (index === 1) {
      // Capture wave 1's response immediately (server reads pre-write data),
      // but delay delivering it until after the concurrent write and rapid taps.
      const response = await route.fetch();
      heldWave1.push({ route, response });
      capturedResolve();
      return;
    }
    if (index === 2) {
      await wave1Gate;
      try {
        await route.continue();
      } catch {
        // page may be torn down after a red assertion
      }
      return;
    }
    if (index === 3) {
      wave2HeldResolve();
      await wave2Gate;
      try {
        await route.continue();
      } catch {
        // page may be torn down after a red assertion
      }
      return;
    }
    try {
      await route.continue();
    } catch {
      // page may be torn down after a red assertion
    }
  };
  await page.route("**/*", handler);

  try {
    // Wave 1: click Prev to the uncached d1; response is captured and held.
    await page.getByRole("button", { name: /Prev/ }).click();
    await Promise.race([firstCaptured, page.waitForTimeout(800)]);
    expect(
      heldWave1.length,
      "navigating to uncached d1 must issue a server-action request to hold (P8-AC-3)",
    ).toBe(1);

    // A concurrent page writes a new entry to d1 while wave 1 is stale/held.
    const page2 = await context.newPage();
    await page2.setViewportSize(VIEWPORT);
    await page2.goto("/");
    await expect(page2.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
    await page2.getByRole("button", { name: /Prev/ }).click();
    await expect(dayListSection(page2).getByText("p8 stale d1 probe", { exact: true })).toBeVisible();
    await addManualEntry(page2, "p8 stale concurrent probe", "150");
    await page2.close();

    // Rapid Prev/Next/Today on page 1 while wave 1 is still pending: Next and
    // Today reuse the cached today view, then Prev re-selects uncached d1,
    // enqueueing wave 2 behind wave 1.
    await page.getByRole("button", { name: /Next/ }).click();
    await expect(dateLabel(page)).toHaveText(todayLabel);
    await expect(dayListSection(page).getByText("p8 stale today probe", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Today" }).click();
    await expect(dateLabel(page)).toHaveText(todayLabel);
    await page.getByRole("button", { name: /Prev/ }).click();
    await expect(dateLabel(page)).toHaveText(d1Label);

    // Release stale wave 1 (old data, missing the concurrent probe) and wait
    // for wave 2's getDay request to be queued/held without responding yet.
    releaseWave1Gate();
    const staleRoute = heldWave1[0];
    await staleRoute.route.fulfill({ response: staleRoute.response });
    await Promise.race([wave2Held, page.waitForTimeout(1500)]);
    await page.waitForTimeout(250);

    // Newer selection (d1, wave 2) is still loading: the delayed stale wave 1
    // response must NOT be rendered (no old d1 data under the new selection;
    // the day region must stay in its loading state until wave 2 arrives).
    await expect(
      dayListSection(page).getByText("p8 stale d1 probe", { exact: true }),
      "delayed stale wave 1 response must be ignored while the newer selection (wave 2) is still loading (P8-AC-3 request sequence/AbortController guard)",
    ).toHaveCount(0);
    await expect(
      dayListSection(page).getByText("p8 stale concurrent probe", { exact: true }),
      "stale wave 1 data must not render the newer concurrent probe either (P8-AC-3)",
    ).toHaveCount(0);
    await expect(
      page.locator('[data-day-loading="true"], [data-day-skeleton="true"]').first(),
      "the day region must stay in the loading/skeleton state while wave 2 is pending (stale wave 1 ignored) (P8-AC-3)",
    ).toBeVisible();

    // Release wave 2: the fresh response renders d1 with both entries and the
    // stale wave 1 response can never overwrite it.
    releaseWave2Gate();
    await expect(
      dateLabel(page),
      "the newer selected date label must remain d1 (P8-AC-3)",
    ).toHaveText(d1Label);
    await expect(
      dayListSection(page).getByText("p8 stale d1 probe", { exact: true }),
      "fresh wave 2 must render d1's entries (P8-AC-3)",
    ).toBeVisible();
    await expect(
      dayListSection(page).getByText("p8 stale concurrent probe", { exact: true }),
      "fresh wave 2 must include the concurrent write made after stale wave 1 was captured (P8-AC-3)",
    ).toBeVisible();
    await expect(
      dayListSection(page).getByText("p8 stale today probe", { exact: true }),
    ).toHaveCount(0);
    await page.waitForTimeout(250);
    await expect(
      dayListSection(page).getByText("p8 stale concurrent probe", { exact: true }),
      "the delayed out-of-order stale response must not overwrite the newer day data (P8-AC-3)",
    ).toBeVisible();
  } finally {
    releaseWave1Gate();
    releaseWave2Gate();
    for (const held of heldWave1) {
      try {
        await held.route.fulfill({ response: held.response });
      } catch {
        // already handled or page closed
      }
    }
    await page.waitForTimeout(100);
    await page.unroute("**/*", handler);
  }
});
