import { test, expect } from "@playwright/test";
import type { Locator, Page, Route, Request as PWRequest } from "@playwright/test";

// Phase 11 e2e (P11-T4, P11-T5).
// Covers:
// - P11-AC-4: Gym cardio card placement directly below entries and before
//   Favorites/History/Manual/TDEE/Settings; accessible disclosure
//   (aria-expanded/aria-controls="gym-cardio-panel") collapsed by default with
//   an always-visible total/session-count summary; machine chooser + exact
//   labels; preset seeding from settings.tdeeProfile (else 22/85),
//   session-only edits + re-seed; live estimate with no network call; inline
//   role="alert" validation + disabled submit; busy/double-submit guard;
//   aria-live success announcement; chronological session rows; edit-in-place
//   same-id recompute / Cancel; delete; multiple sessions, backdating and
//   date navigation; keyboard operation, >=44px targets, no horizontal
//   overflow at 412x915 and 360x800.
// - P11-AC-5: hero Burned/Net only when cardio > 0 (including negative Net),
//   unchanged hero markup when cardio == 0, food ring/status/macros,
//   entries, streak/dots/badges/XP isolated, immediate add/edit/delete
//   updates, server-rendered initial dashboard data.
// - P11-AC-6: /api/export JSON cardioSessions and CSV appended columns/rows
//   include backdated chronological sessions with attachment/no-store and no
//   secrets.
// Contracts: TASKS.md "Phase 11 acceptance contract (2026-12-28)".
// Dev fallback passcode "changeme"; server actions run against the real
// in-memory store; tests use distinct backdated dates so shared history does
// not leak between tests.

const VIEWPORT = { width: 412, height: 915 };
const SMALL_VIEWPORT = { width: 360, height: 800 };
const CSV_HEADER_CARDIO =
  "local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note,record_type,machine,duration_min,age_years,weight_kg,resistance_level,cadence_rpm,incline_deg,speed_kmh,distance_km";

test.beforeEach(async ({ page }) => {
  await page.setViewportSize(VIEWPORT);
});

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function shiftDateKey(localDate: string, delta: number): string {
  const [y, m, d] = localDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
}

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("changeme");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
}

function dateLabel(page: Page) {
  return page.locator('nav[aria-label="Day navigation"] strong');
}

async function currentDate(page: Page): Promise<string> {
  return (await dateLabel(page).innerText()).trim();
}

function entriesSection(page: Page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

async function waitDayReady(page: Page) {
  await expect(entriesSection(page)).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator('[data-day-loading="true"]')).toHaveCount(0);
}

async function stepDate(page: Page, direction: "prev" | "next") {
  const before = await currentDate(page);
  const target = shiftDateKey(before, direction === "prev" ? -1 : 1);
  await page
    .getByRole("button", { name: direction === "prev" ? /^Prev/ : /^Next/ })
    .click();
  await expect(dateLabel(page)).toHaveText(target);
  await waitDayReady(page);
  return target;
}

async function gotoDaysAgo(page: Page, days: number) {
  for (let i = 0; i < days; i += 1) {
    await stepDate(page, "prev");
  }
}

function cardioToggle(page: Page): Locator {
  return page.locator('button[aria-controls="gym-cardio-panel"]').first();
}

function cardioCard(page: Page): Locator {
  return page
    .locator("section")
    .filter({ has: page.locator('button[aria-controls="gym-cardio-panel"]') })
    .first();
}

function cardioPanel(page: Page): Locator {
  return page.locator("#gym-cardio-panel");
}

async function expectCardioPresent(page: Page) {
  await expect(
    cardioToggle(page),
    'the home dashboard must render an accessible "Gym cardio" disclosure button with aria-controls="gym-cardio-panel" (P11-AC-4)',
  ).toBeVisible();
  await expect(cardioCard(page)).toContainText(/Gym cardio/i);
}

async function expandCardio(page: Page) {
  await expectCardioPresent(page);
  const toggle = cardioToggle(page);
  if ((await toggle.getAttribute("aria-expanded")) !== "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(cardioPanel(page)).toBeVisible();
}

async function collapseCardio(page: Page) {
  await expectCardioPresent(page);
  const toggle = cardioToggle(page);
  if ((await toggle.getAttribute("aria-expanded")) === "true") {
    await toggle.click();
  }
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
}

function machineButton(page: Page, label: "Technogym bike" | "Treadmill"): Locator {
  return cardioPanel(page).getByRole("button", { name: label, exact: true });
}

async function selectMachine(page: Page, label: "Technogym bike" | "Treadmill") {
  const btn = machineButton(page, label);
  await expect(btn, `machine chooser must offer "${label}" as a button (P11-AC-4)`).toBeVisible();
  await btn.click();
  await expect(btn).toHaveAttribute("aria-pressed", "true");
}

function field(page: Page, label: string): Locator {
  return cardioPanel(page).getByLabel(label, { exact: true });
}

function submitCardioButton(page: Page): Locator {
  return cardioPanel(page)
    .locator("button")
    .filter({ hasText: /Log session|Logging|Saving/i })
    .first();
}

function sessionRows(page: Page): Locator {
  return cardioPanel(page).locator("li");
}

function announceRegion(page: Page): Locator {
  return page.locator('[aria-live="polite"]').first();
}

function hero(page: Page): Locator {
  return page.locator('section[aria-label="Calorie summary"]').first();
}

function gamificationPanel(page: Page): Locator {
  return page.getByRole("region", { name: "Logging streak and goals" });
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

async function installActionGate(page: Page) {
  let releaseFn: () => void = () => {};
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
    await route.continue();
  };
  await page.route("**/*", handler);
  return {
    requests,
    release() {
      releaseFn();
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

async function fillBike(
  page: Page,
  values: {
    duration: number | string;
    level: number | string;
    cadence?: number | string;
    age?: number | string;
    weight?: number | string;
  },
) {
  await selectMachine(page, "Technogym bike");
  await field(page, "Cardio age (years)").fill(String(values.age ?? 22));
  await field(page, "Cardio weight (kg)").fill(String(values.weight ?? 85));
  await field(page, "Duration (minutes)").fill(String(values.duration));
  await field(page, "Resistance level (1\u201325)").fill(String(values.level));
  await field(page, "Cadence (RPM, optional)").fill(
    values.cadence === undefined ? "" : String(values.cadence),
  );
}

async function fillTreadmill(
  page: Page,
  values: {
    duration: number | string;
    incline: number | string;
    speed: number | string;
    distance?: number | string;
    age?: number | string;
    weight?: number | string;
  },
) {
  await selectMachine(page, "Treadmill");
  await field(page, "Cardio age (years)").fill(String(values.age ?? 22));
  await field(page, "Cardio weight (kg)").fill(String(values.weight ?? 85));
  await field(page, "Duration (minutes)").fill(String(values.duration));
  await field(page, "Incline (degrees)").fill(String(values.incline));
  await field(page, "Speed (km/h)").fill(String(values.speed));
  await field(page, "Distance (km, optional)").fill(
    values.distance === undefined ? "" : String(values.distance),
  );
}

async function addManualFood(page: Page, name: string, kcal: string) {
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill(kcal);
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(entriesSection(page).getByText(name, { exact: true }).first()).toBeVisible();
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  const src = text.endsWith("\n") ? text.slice(0, -1) : text;
  for (let i = 0; i < src.length; i += 1) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          quoted = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else if (ch !== "\r") {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

test("P11-AC-4/P11-T4: Gym cardio card placement/order, collapsed disclosure, summary, exact labels, machine chooser, live estimate with no network call, inline alert validation and disabled submit", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 1);
  await expectCardioPresent(page);

  // DOM order: entries -> Gym cardio -> Favorites -> History -> Manual -> TDEE -> Settings.
  const order = await page.evaluate(() => {
    const entries = document.querySelector('section[aria-label="Entries for the day"]');
    const cardio = document.querySelector('button[aria-controls="gym-cardio-panel"]');
    const buttons = Array.from(document.querySelectorAll("button"));
    const byControls = (id: string) => document.querySelector(`button[aria-controls="${id}"]`);
    const favorites = buttons.find((b) => /Favorites\s*&\s*Recent/i.test(b.textContent ?? ""));
    const history = byControls("history-trends-panel");
    const manual = document.querySelector("#manual-entry");
    const tdee = byControls("tdee-panel");
    const settings = byControls("settings-panel");
    const nodes = [
      ["entries", entries],
      ["gym cardio", cardio],
      ["favorites", favorites],
      ["history", history],
      ["manual", manual],
      ["tdee", tdee],
      ["settings", settings],
    ] as const;
    const missing = nodes.filter(([, el]) => !el).map(([name]) => name);
    if (missing.length > 0) return { missing, orderOk: false };
    const follows = (a: Element, b: Element) =>
      Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    let orderOk = true;
    for (let i = 0; i < nodes.length - 1; i += 1) {
      if (!follows(nodes[i][1] as Element, nodes[i + 1][1] as Element)) orderOk = false;
    }
    return { missing, orderOk };
  });
  expect(order.missing, "all dashboard sections must exist for the Gym cardio placement check (P11-AC-4)").toEqual([]);
  expect(order.orderOk, "Gym cardio card must render directly below EntriesSection and before Favorites & Recent, History & Trends, Manual entry, TDEE calculator and Settings (P11-AC-4)").toBe(true);

  // Collapsed by default, accessible disclosure, always-visible zero summary.
  const toggle = cardioToggle(page);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toHaveAttribute("aria-controls", "gym-cardio-panel");
  await expect(toggle).toContainText(/Gym cardio/i);
  await expect(page.locator("#gym-cardio-panel")).toBeHidden();
  const collapsedSummary = normalize(await cardioCard(page).innerText());
  expect(collapsedSummary, "collapsed card must show session count summary (0 sessions) (P11-AC-4)").toMatch(/\b0\s+sessions?\b/i);
  expect(collapsedSummary, "collapsed card must show total kcal summary (0 kcal) (P11-AC-4)").toMatch(/\b0\s*kcal\b/i);

  // Open the panel via the disclosure button.
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(cardioPanel(page)).toBeVisible();

  // Machine chooser + unique labels; default bike fields and 22/85 presets.
  await expect(machineButton(page, "Technogym bike")).toBeVisible();
  await expect(machineButton(page, "Treadmill")).toBeVisible();
  await selectMachine(page, "Technogym bike");
  for (const label of [
    "Cardio age (years)",
    "Cardio weight (kg)",
    "Duration (minutes)",
    "Resistance level (1\u201325)",
    "Cadence (RPM, optional)",
  ]) {
    await expect(field(page, label), `field "${label}" must be uniquely labelled and visible (P11-AC-4)`).toBeVisible();
  }
  await expect(field(page, "Cardio age (years)")).toHaveValue("22");
  await expect(field(page, "Cardio weight (kg)")).toHaveValue("85");
  await expect(field(page, "Incline (degrees)")).toBeHidden();
  await expect(field(page, "Speed (km/h)")).toBeHidden();
  await expect(field(page, "Distance (km, optional)")).toBeHidden();

  // Treadmill chooser shows treadmill fields and hides bike-only fields.
  await selectMachine(page, "Treadmill");
  for (const label of [
    "Cardio age (years)",
    "Cardio weight (kg)",
    "Duration (minutes)",
    "Incline (degrees)",
    "Speed (km/h)",
    "Distance (km, optional)",
  ]) {
    await expect(field(page, label), `treadmill field "${label}" must be visible (P11-AC-4)`).toBeVisible();
  }
  await expect(field(page, "Resistance level (1\u201325)")).toBeHidden();
  await expect(field(page, "Cadence (RPM, optional)")).toBeHidden();

  // Live estimate for treadmill fixed vectors without network calls.
  await page.waitForTimeout(300);
  const networkCalls: string[] = [];
  const onRequest = (req: PWRequest) => {
    if (req.resourceType() === "fetch" || req.resourceType() === "xhr") networkCalls.push(req.url());
  };
  page.on("request", onRequest);
  try {
    await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8 });
    await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*307\s*kcal/i);
    await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8, distance: 2.2 });
    await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*285\s*kcal/i);
    await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8 });
    await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*307\s*kcal/i);
  } finally {
    page.off("request", onRequest);
  }
  expect(networkCalls, "live estimate must compute locally with no network call (P11-AC-4)").toEqual([]);

  // Invalid/incomplete treadmill inputs: inline role=alert + disabled submit.
  await field(page, "Incline (degrees)").fill("16");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeVisible();
  await expect(cardioPanel(page).getByRole("alert").first()).not.toHaveText(/^\s*$/);
  await expect(submitCardioButton(page)).toBeDisabled();
  await field(page, "Incline (degrees)").fill("5");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeHidden();
  await expect(submitCardioButton(page)).toBeEnabled();

  await field(page, "Speed (km/h)").fill("0");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeVisible();
  await expect(submitCardioButton(page)).toBeDisabled();
  await field(page, "Speed (km/h)").fill("4.8");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeHidden();

  await field(page, "Duration (minutes)").fill("");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeVisible();
  await expect(submitCardioButton(page)).toBeDisabled();

  // Bike fixed vectors and validation.
  await fillBike(page, { duration: 30, level: 12 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*318\s*kcal/i);
  await expect(submitCardioButton(page)).toBeEnabled();
  await field(page, "Resistance level (1\u201325)").fill("26");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeVisible();
  await expect(submitCardioButton(page)).toBeDisabled();
  await field(page, "Resistance level (1\u201325)").fill("12");
  await expect(cardioPanel(page).getByRole("alert").first()).toBeHidden();
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*318\s*kcal/i);
  await fillBike(page, { duration: 30, level: 1 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*134\s*kcal/i);
  await fillBike(page, { duration: 30, level: 12, cadence: 80 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*363\s*kcal/i);
});

test("P11-AC-4/P11-T4: busy/double-submit guard, aria-live success, chronological rows, edit-in-place recompute, Cancel and delete", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 2);
  await expandCardio(page);

  await fillBike(page, { duration: 30, level: 12 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*318\s*kcal/i);

  // Hold the action request and double-click Log session.
  const gate = await installActionGate(page);
  let released = false;
  try {
    await doubleClickElement(submitCardioButton(page));
    await page.waitForTimeout(250);
    expect(
      gate.requests.length,
      "Log session must send only one mutation request on double-click (busy guard) (P11-AC-4)",
    ).toBe(1);
    const busyBtn = submitCardioButton(page);
    await expect(busyBtn).toBeDisabled();
    const busyShown =
      (await busyBtn.getAttribute("aria-busy")) === "true" ||
      /logging|saving/i.test(await busyBtn.innerText());
    expect(busyShown, "Log session must show a busy state while in flight (P11-AC-4)").toBe(true);
    gate.release();
    released = true;
    await expect(sessionRows(page)).toHaveCount(1);
  } finally {
    if (!released) gate.release();
    await gate.unroute();
  }
  const firstRow = sessionRows(page).first();
  await expect(firstRow).toContainText(/Technogym bike/i);
  const firstRowText = normalize(await firstRow.innerText());
  expect(firstRowText, "session row must show duration (30 min) (P11-AC-4)").toMatch(/\b30\s*min/i);
  expect(firstRowText, "session row must show resistance level (12) (P11-AC-4)").toMatch(/\b12\b/);
  expect(firstRowText, "session row must show stored age (22) (P11-AC-4)").toMatch(/\b22\b/);
  expect(firstRowText, "session row must show stored weight (85) (P11-AC-4)").toMatch(/\b85\b/);
  expect(firstRowText, "session row must show kcal (318 kcal) (P11-AC-4)").toMatch(/\b318\s*kcal/i);
  expect(firstRowText, "session row must show a HH:MM time (P11-AC-4)").toMatch(/\d{1,2}:\d{2}/);
  await expect(announceRegion(page)).toContainText(/gym cardio session logged/i);

  await collapseCardio(page);
  const summaryOne = normalize(await cardioCard(page).innerText());
  expect(summaryOne).toMatch(/\b1\s+session\b/i);
  expect(summaryOne).toMatch(/\b318\s*kcal\b/i);
  await expandCardio(page);

  // Add a second bike session (45 min -> 477 kcal) and check chronological order.
  await fillBike(page, { duration: 45, level: 12 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*477\s*kcal/i);
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(2);
  await expect(sessionRows(page).nth(0)).toContainText(/30\s*min/i);
  await expect(sessionRows(page).nth(1)).toContainText(/45\s*min/i);
  await expect(sessionRows(page).nth(1)).toContainText(/477\s*kcal/i);

  // Edit the first session in place: same session count/id, recomputed kcal.
  const row30 = sessionRows(page).filter({ hasText: /30\s*min/i }).first();
  await row30.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(cardioPanel(page).getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
  await expect(field(page, "Duration (minutes)")).toHaveValue("30");
  await expect(field(page, "Resistance level (1\u201325)")).toHaveValue("12");
  await expect(field(page, "Cardio age (years)")).toHaveValue("22");
  await expect(field(page, "Cardio weight (kg)")).toHaveValue("85");
  await field(page, "Duration (minutes)").fill("60");
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*636\s*kcal/i);
  await cardioPanel(page).getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(sessionRows(page)).toHaveCount(2);
  await expect(sessionRows(page).filter({ hasText: /60\s*min/i }).first()).toContainText(/636\s*kcal/i);
  await expect(sessionRows(page).filter({ hasText: /30\s*min/i })).toHaveCount(0);
  await expect(announceRegion(page)).toContainText(/gym cardio session updated/i);

  await collapseCardio(page);
  const summaryTwo = normalize(await cardioCard(page).innerText());
  expect(summaryTwo).toMatch(/\b2\s+sessions\b/i);
  expect(summaryTwo, "total kcal must sum 636 + 477 = 1113 kcal (P11-AC-4)").toMatch(/\b1113\s*kcal\b/i);
  await expandCardio(page);

  // Cancel exits edit mode without changing the row.
  const row45 = sessionRows(page).filter({ hasText: /45\s*min/i }).first();
  await row45.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(field(page, "Duration (minutes)")).toHaveValue("45");
  await field(page, "Duration (minutes)").fill("10");
  await cardioPanel(page).getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(cardioPanel(page).getByRole("button", { name: "Save changes", exact: true })).toHaveCount(0);
  await expect(sessionRows(page).filter({ hasText: /45\s*min/i }).first()).toContainText(/477\s*kcal/i);
  await expect(sessionRows(page).filter({ hasText: /10\s*min/i })).toHaveCount(0);
  await expect(sessionRows(page)).toHaveCount(2);

  // Delete the 45-minute session.
  const row45Again = sessionRows(page).filter({ hasText: /45\s*min/i }).first();
  await row45Again.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(sessionRows(page).first()).toContainText(/60\s*min/i);
  await expect(announceRegion(page)).toContainText(/gym cardio session deleted/i);

  await collapseCardio(page);
  const summaryAfterDelete = normalize(await cardioCard(page).innerText());
  expect(summaryAfterDelete).toMatch(/\b1\s+session\b/i);
  expect(summaryAfterDelete).toMatch(/\b636\s*kcal\b/i);
});

test("P11-AC-4/P11-T4: presets seed from settings.tdeeProfile, session-only edits do not change the profile, add re-seeds the form, edit loads stored age/weight and date change re-seeds", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 3);

  // Set a TDEE profile (age 41, weight 73) via the existing calculator flow.
  const tdeeToggle = page.locator('button[aria-controls="tdee-panel"]').first();
  if ((await tdeeToggle.getAttribute("aria-expanded")) !== "true") await tdeeToggle.click();
  await expect(tdeeToggle).toHaveAttribute("aria-expanded", "true");
  const tdee = page
    .locator("section")
    .filter({ has: page.locator('button[aria-controls="tdee-panel"]') })
    .first();
  await expect(tdee.getByLabel("Age (years)")).toBeVisible();
  await tdee.getByLabel("Age (years)").fill("41");
  await tdee.getByLabel("Weight (kg)").fill("73");
  await tdee.getByRole("button", { name: "Calculate", exact: true }).click();
  await tdee.getByRole("button", { name: "Set as my daily goal" }).first().click();
  await expect(tdee.getByText(/Daily goal updated for the viewed date\./i)).toBeVisible();

  await expandCardio(page);
  await selectMachine(page, "Technogym bike");
  await expect(field(page, "Cardio age (years)"), "preset age must seed from settings.tdeeProfile (41) (P11-AC-4)").toHaveValue("41");
  await expect(field(page, "Cardio weight (kg)"), "preset weight must seed from settings.tdeeProfile (73) (P11-AC-4)").toHaveValue("73");

  // Edit presets for this session only (age 35, weight 90 -> 337 kcal).
  await fillBike(page, { duration: 30, level: 12, age: 35, weight: 90 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*337\s*kcal/i);
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  const row = sessionRows(page).first();
  await expect(row).toContainText(/337\s*kcal/i);
  await expect(row).toContainText(/\b35\b/);
  await expect(row).toContainText(/\b90\b/);

  // TDEE profile/settings were not changed by cardio session edits.
  const exportRes = await page.context().request.get("/api/export?format=json");
  expect(exportRes.status()).toBe(200);
  const exported = (await exportRes.json()) as {
    settings?: { tdeeProfile?: { ageYears?: number; weightKg?: number } };
  };
  expect(exported.settings?.tdeeProfile?.ageYears, "cardio session edits must never change settings.tdeeProfile age (P11-AC-4)").toBe(41);
  expect(exported.settings?.tdeeProfile?.weightKg, "cardio session edits must never change settings.tdeeProfile weight (P11-AC-4)").toBe(73);

  // Form re-seeds from presets after a successful add.
  await expect(field(page, "Cardio age (years)"), "form must re-seed age from presets after add (41) (P11-AC-4)").toHaveValue("41");
  await expect(field(page, "Cardio weight (kg)"), "form must re-seed weight from presets after add (73) (P11-AC-4)").toHaveValue("73");

  // Editing loads the session's stored age/weight and settings; save recomputes.
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(field(page, "Cardio age (years)"), "edit mode must load the session's stored age (35) (P11-AC-4)").toHaveValue("35");
  await expect(field(page, "Cardio weight (kg)"), "edit mode must load the session's stored weight (90) (P11-AC-4)").toHaveValue("90");
  await expect(field(page, "Duration (minutes)")).toHaveValue("30");
  await expect(field(page, "Resistance level (1\u201325)")).toHaveValue("12");
  await field(page, "Duration (minutes)").fill("45");
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*505\s*kcal/i);
  await cardioPanel(page).getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(sessionRows(page).first()).toContainText(/45\s*min/i);
  await expect(sessionRows(page).first()).toContainText(/505\s*kcal/i);

  // Date change re-seeds the form from presets.
  await stepDate(page, "prev");
  await expandCardio(page);
  await selectMachine(page, "Technogym bike");
  await expect(field(page, "Cardio age (years)"), "date change must re-seed age from presets (41) (P11-AC-4)").toHaveValue("41");
  await expect(field(page, "Cardio weight (kg)"), "date change must re-seed weight from presets (73) (P11-AC-4)").toHaveValue("73");
  await expect(sessionRows(page)).toHaveCount(0);
});

test("P11-AC-4/P11-T4: multiple sessions, backdating, treadmill rows and date navigation show each date's sessions and total", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 4);
  const dayFourAgo = await currentDate(page);
  await expandCardio(page);
  await fillBike(page, { duration: 30, level: 12 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(sessionRows(page).first()).toContainText(/318\s*kcal/i);

  // One day further back: no sessions yet.
  const dayFiveAgo = await stepDate(page, "prev");
  await expandCardio(page);
  await expect(sessionRows(page)).toHaveCount(0);
  const emptySummary = normalize(await cardioCard(page).innerText());
  expect(emptySummary).toMatch(/\b0\s+kcal\b/i);

  // Add a treadmill session (307 kcal) and a distance-based one (285 kcal).
  await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*307\s*kcal/i);
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  const treadRow = sessionRows(page).first();
  await expect(treadRow).toContainText(/Treadmill/i);
  const treadText = normalize(await treadRow.innerText());
  expect(treadText).toMatch(/\b30\s*min/i);
  expect(treadText, "treadmill row must show incline 5° (P11-AC-4)").toMatch(/5\s*(?:°|deg)/i);
  expect(treadText, "treadmill row must show speed 4.8 km/h (P11-AC-4)").toMatch(/4\.8\s*km\/h/i);
  expect(treadText).toMatch(/\b307\s*kcal/i);
  expect(treadText).toMatch(/\d{1,2}:\d{2}/);

  await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8, distance: 2.2 });
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*285\s*kcal/i);
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(2);
  const distanceRow = sessionRows(page).filter({ hasText: /285\s*kcal/i }).first();
  await expect(distanceRow).toContainText(/2\.2\s*km/i);

  await collapseCardio(page);
  const twoSummary = normalize(await cardioCard(page).innerText());
  expect(twoSummary).toMatch(/\b2\s+sessions\b/i);
  expect(twoSummary, "treadmill sessions total 307 + 285 = 592 kcal (P11-AC-4)").toMatch(/\b592\s*kcal\b/i);

  // Navigate forward to the day with the bike session; it still has only that session.
  await expandCardio(page);
  await stepDate(page, "next");
  await expect(dateLabel(page)).toHaveText(dayFourAgo);
  await expandCardio(page);
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(sessionRows(page).first()).toContainText(/Technogym bike/i);
  await expect(sessionRows(page).first()).toContainText(/318\s*kcal/i);
  await collapseCardio(page);
  const oneSummary = normalize(await cardioCard(page).innerText());
  expect(oneSummary).toMatch(/\b1\s+session\b/i);
  expect(oneSummary).toMatch(/\b318\s*kcal\b/i);

  // Back to the treadmill date: both sessions/total persist (backdating works).
  await stepDate(page, "prev");
  await expect(dateLabel(page)).toHaveText(dayFiveAgo);
  await expandCardio(page);
  await expect(sessionRows(page)).toHaveCount(2);
  await collapseCardio(page);
  const backSummary = normalize(await cardioCard(page).innerText());
  expect(backSummary).toMatch(/\b2\s+sessions\b/i);
  expect(backSummary).toMatch(/\b592\s*kcal\b/i);
});

test("P11-AC-5/P11-T4: hero Burned/Net appears only when cardio > 0 (negative Net allowed), updates immediately on add/edit/delete, and food ring/status/macros, entries and gamification stay unchanged", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 6);
  await addManualFood(page, "p11 hero food probe", "500");

  const heroBefore = normalize(await hero(page).innerText());
  expect(heroBefore, "hero must not show Burned when the viewed date has no cardio (P11-AC-5)").not.toMatch(/Burned:/i);
  expect(heroBefore, "hero must not show Net when the viewed date has no cardio (P11-AC-5)").not.toMatch(/\bNet:/i);
  const heroClassBefore = await hero(page).getAttribute("class");
  const ringBefore = normalize(await hero(page).locator(".calorie-ring").innerText());
  const statusBefore = normalize(await hero(page).locator(".status-chip").innerText());
  const macrosBefore = normalize(await hero(page).locator(".macros").innerText());
  const entriesBefore = normalize(await entriesSection(page).innerText());
  const gamifBefore = normalize(await gamificationPanel(page).innerText());

  // Add bike 30 min level 12 => 318 kcal; 500 food - 318 = 182 Net.
  await expandCardio(page);
  await fillBike(page, { duration: 30, level: 12 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(hero(page)).toContainText(/Burned:\s*318\s*kcal/i);
  await expect(hero(page)).toContainText(/Net:\s*182\s*kcal/i);
  expect(await hero(page).getAttribute("class"), "hero colour class must stay food-status-driven (P11-AC-5)").toBe(heroClassBefore);
  expect(normalize(await hero(page).locator(".calorie-ring").innerText()), "food calorie ring must stay on food totals (P11-AC-5)").toBe(ringBefore);
  expect(normalize(await hero(page).locator(".status-chip").innerText()), "status chip must stay food-only (P11-AC-5)").toBe(statusBefore);
  expect(normalize(await hero(page).locator(".macros").innerText()), "macro bars must stay food-only (P11-AC-5)").toBe(macrosBefore);
  expect(normalize(await entriesSection(page).innerText()), "cardio must not add entries or change food entries (P11-AC-5)").toBe(entriesBefore);
  expect(normalize(await gamificationPanel(page).innerText()), "streak/dots/badges/XP/quests must stay food-only (P11-AC-5)").toBe(gamifBefore);

  // Edit to 60 min => 636 kcal; Net becomes 500 - 636 = -136 (negative allowed).
  const row = sessionRows(page).first();
  await row.getByRole("button", { name: "Edit", exact: true }).click();
  await field(page, "Duration (minutes)").fill("60");
  await expect(cardioPanel(page)).toContainText(/Estimated burn:\s*636\s*kcal/i);
  await cardioPanel(page).getByRole("button", { name: "Save changes", exact: true }).click();
  await expect(sessionRows(page).first()).toContainText(/636\s*kcal/i);
  await expect(hero(page)).toContainText(/Burned:\s*636\s*kcal/i);
  await expect(hero(page), "Net must be allowed to go negative (500 - 636 = -136) (P11-AC-5)").toContainText(/Net:\s*-136\s*kcal/i);
  expect(await hero(page).getAttribute("class")).toBe(heroClassBefore);
  expect(normalize(await hero(page).locator(".calorie-ring").innerText())).toBe(ringBefore);
  expect(normalize(await hero(page).locator(".status-chip").innerText())).toBe(statusBefore);
  expect(normalize(await hero(page).locator(".macros").innerText())).toBe(macrosBefore);
  expect(normalize(await entriesSection(page).innerText())).toBe(entriesBefore);
  expect(normalize(await gamificationPanel(page).innerText())).toBe(gamifBefore);

  // Delete => Burned/Net disappear and hero food markup is unchanged.
  await sessionRows(page).first().getByRole("button", { name: "Delete", exact: true }).click();
  await expect(sessionRows(page)).toHaveCount(0);
  const heroAfterDelete = normalize(await hero(page).innerText());
  expect(heroAfterDelete).not.toMatch(/Burned:/i);
  expect(heroAfterDelete).not.toMatch(/\bNet:/i);
  expect(await hero(page).getAttribute("class")).toBe(heroClassBefore);
  expect(await hero(page).getAttribute("class")).toBe(heroClassBefore);
  expect(normalize(await hero(page).locator(".calorie-ring").innerText())).toBe(ringBefore);
  expect(normalize(await hero(page).locator(".status-chip").innerText())).toBe(statusBefore);
  expect(normalize(await hero(page).locator(".macros").innerText())).toBe(macrosBefore);
  expect(normalize(await entriesSection(page).innerText())).toBe(entriesBefore);
  expect(normalize(await gamificationPanel(page).innerText())).toBe(gamifBefore);
});

test("P11-AC-4 and P11-AC-5/P11-T4: keyboard operation, >=44px touch targets and no horizontal overflow at 412x915 and 360x800", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 7);
  await expectCardioPresent(page);

  // Keyboard: toggle disclosure with Enter/Space and switch machine with Enter.
  const toggle = cardioToggle(page);
  await toggle.focus();
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("Space");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Enter");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  const treadmillBtn = machineButton(page, "Treadmill");
  await treadmillBtn.focus();
  await page.keyboard.press("Enter");
  await expect(treadmillBtn).toHaveAttribute("aria-pressed", "true");
  await expect(field(page, "Incline (degrees)")).toBeVisible();
  await selectMachine(page, "Technogym bike");

  // Add one session so Edit/Delete row controls are present for touch checks.
  await fillBike(page, { duration: 30, level: 12 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);

  const collectViolations = async (label: string) => {
    const result = await cardioCard(page).evaluate((cardEl) => {
      const selector =
        'button, a[href], input:not([type="hidden"]), select, textarea, [role="button"], [role="checkbox"], [role="tab"], [role="radio"], summary';
      const isVisible = (htmlEl: HTMLElement) => {
        if (htmlEl.closest('[hidden], [aria-hidden="true"]')) return false;
        const style = getComputedStyle(htmlEl);
        if (style.display === "none" || style.visibility === "hidden") return false;
        if (htmlEl.getClientRects().length === 0) return false;
        const rect = htmlEl.getBoundingClientRect();
        return rect.width > 0 || rect.height > 0;
      };
      const accessibleName = (htmlEl: HTMLElement): string => {
        const ariaLabel = (htmlEl.getAttribute("aria-label") ?? "").trim();
        if (ariaLabel) return ariaLabel;
        const labelledBy = (htmlEl.getAttribute("aria-labelledby") ?? "").trim();
        if (labelledBy) {
          const text = labelledBy
            .split(/\s+/)
            .map((id) => document.getElementById(id)?.textContent ?? "")
            .join(" ")
            .trim();
          if (text) return text;
        }
        if (htmlEl.id) {
          const label = document.querySelector(`label[for="${CSS.escape(htmlEl.id)}"]`);
          if (label && (label.textContent ?? "").trim()) return (label.textContent ?? "").trim();
        }
        const wrapping = htmlEl.closest("label");
        if (wrapping && (wrapping.textContent ?? "").trim()) return (wrapping.textContent ?? "").trim();
        if (htmlEl.tagName === "BUTTON" || htmlEl.tagName === "A") {
          const text = (htmlEl.textContent ?? "").trim();
          if (text) return text;
          const title = (htmlEl.getAttribute("title") ?? "").trim();
          if (title) return title;
          const img = htmlEl.querySelector("img[alt]");
          const alt = (img?.getAttribute("alt") ?? "").trim();
          if (alt) return alt;
        }
        if (htmlEl.getAttribute("role") && (htmlEl.textContent ?? "").trim()) {
          return (htmlEl.textContent ?? "").trim();
        }
        const input = htmlEl as HTMLInputElement;
        if (htmlEl.tagName === "INPUT" && ["submit", "button", "reset"].includes(input.type)) {
          const value = (htmlEl.getAttribute("value") ?? input.value ?? "").trim();
          if (value) return value;
          const title = (htmlEl.getAttribute("title") ?? "").trim();
          if (title) return title;
        }
        return "";
      };

      const missingNames: Array<Record<string, unknown>> = [];
      const touchViolations: Array<Record<string, unknown>> = [];
      for (const el of Array.from(cardEl.querySelectorAll(selector))) {
        const htmlEl = el as HTMLElement;
        if (!isVisible(htmlEl)) continue;
        const name = accessibleName(htmlEl);
        if (!name) {
          missingNames.push({
            tag: htmlEl.tagName.toLowerCase(),
            type: htmlEl.getAttribute("type"),
            text: (htmlEl.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 40),
          });
        }
        const rect = htmlEl.getBoundingClientRect();
        if (rect.width >= 44 && rect.height >= 44) continue;
        const label =
          htmlEl.closest("label") ||
          (htmlEl.id ? document.querySelector(`label[for="${CSS.escape(htmlEl.id)}"]`) : null);
        if (label) {
          const lr = label.getBoundingClientRect();
          if (lr.width >= 44 && lr.height >= 44) continue;
        }
        touchViolations.push({
          tag: htmlEl.tagName.toLowerCase(),
          type: htmlEl.getAttribute("type"),
          text: (htmlEl.getAttribute("aria-label") || htmlEl.textContent || "")
            .replace(/\s+/g, " ")
            .trim()
            .slice(0, 60),
          width: Math.round(rect.width * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
        });
      }
      return {
        missingNames,
        touchViolations,
        overflow: {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        },
      };
    });
    expect(
      result.missingNames,
      `${label}: every visible Gym cardio control must have an accessible name (P11-AC-4)`,
    ).toEqual([]);
    expect(
      result.touchViolations,
      `${label}: every visible Gym cardio control must have an effective >=44x44px touch target (P11-AC-4)`,
    ).toEqual([]);
    expect(
      result.overflow.scrollWidth,
      `${label}: page must not overflow horizontally (P11-AC-4)`,
    ).toBeLessThanOrEqual(result.overflow.innerWidth + 1);
  };

  for (const vp of [VIEWPORT, SMALL_VIEWPORT]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(100);

    // Collapsed state.
    await collapseCardio(page);
    await collectViolations(`${vp.width}x${vp.height} collapsed`);

    // Expanded bike form + row controls.
    await expandCardio(page);
    await selectMachine(page, "Technogym bike");
    await collectViolations(`${vp.width}x${vp.height} expanded bike`);

    // Expanded treadmill form.
    await selectMachine(page, "Treadmill");
    await collectViolations(`${vp.width}x${vp.height} expanded treadmill`);

    // Edit mode shows Save changes/Cancel controls.
    await selectMachine(page, "Technogym bike");
    await sessionRows(page).first().getByRole("button", { name: "Edit", exact: true }).click();
    await expect(cardioPanel(page).getByRole("button", { name: "Save changes", exact: true })).toBeVisible();
    await collectViolations(`${vp.width}x${vp.height} edit mode`);
    await cardioPanel(page).getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(sessionRows(page)).toHaveCount(1);

    // Row Edit/Delete controls visible in non-edit mode.
    await collectViolations(`${vp.width}x${vp.height} session row`);
  }
});

test("P11-AC-6/P11-T5: /api/export JSON cardioSessions and CSV cardio columns include backdated sessions chronologically with attachment/no-store and no secrets", async ({
  page,
}) => {
  await signIn(page);
  await gotoDaysAgo(page, 9);
  const olderDate = await currentDate(page);
  await expandCardio(page);
  await fillBike(page, { duration: 30, level: 12 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);

  const newerDate = await stepDate(page, "next");
  await addManualFood(page, "p11 export food probe", "210");
  await expandCardio(page);
  await fillTreadmill(page, { duration: 30, incline: 5, speed: 4.8 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(sessionRows(page).first()).toContainText(/Treadmill/i);

  // JSON export.
  const jsonRes = await page.context().request.get("/api/export?format=json");
  expect(jsonRes.status()).toBe(200);
  expect(jsonRes.headers()["content-disposition"] ?? "").toMatch(/attachment/i);
  expect(jsonRes.headers()["cache-control"] ?? "").toMatch(/no-store/i);
  const jsonText = await jsonRes.text();
  expect(jsonText).not.toContain("passcodeHash");
  expect(jsonText).not.toContain("tokenHash");
  const parsed = JSON.parse(jsonText) as {
    schemaVersion?: number;
    units?: Record<string, string>;
    entries?: Array<{ name?: string; kcal?: number; localDate?: string }>;
    cardioSessions?: Array<Record<string, unknown>>;
  };
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.units?.energy).toBe("kcal");
  expect(parsed.entries?.some((e) => e.name === "p11 export food probe" && e.kcal === 210)).toBe(true);
  expect(Array.isArray(parsed.cardioSessions), "JSON export must include cardioSessions array (P11-AC-6)").toBe(true);
  const sessions = parsed.cardioSessions ?? [];
  const oldIdx = sessions.findIndex(
    (s) => s.localDate === olderDate && s.machine === "bike" && s.kcal === 318,
  );
  const newIdx = sessions.findIndex(
    (s) => s.localDate === newerDate && s.machine === "treadmill" && s.kcal === 307,
  );
  expect(oldIdx, "JSON cardioSessions must include the backdated bike session (P11-AC-6)").toBeGreaterThanOrEqual(0);
  expect(newIdx, "JSON cardioSessions must include the treadmill session (P11-AC-6)").toBeGreaterThanOrEqual(0);
  expect(oldIdx, "JSON cardioSessions must be chronological by localDate (older before newer) (P11-AC-6)").toBeLessThan(newIdx);
  expect(sessions[oldIdx]).toMatchObject({
    localDate: olderDate,
    machine: "bike",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    kcal: 318,
    resistanceLevel: 12,
    cadenceRpm: null,
    inclineDeg: null,
    speedKmh: null,
    distanceKm: null,
  });
  expect(typeof sessions[oldIdx].createdAt).toBe("string");
  expect(sessions[newIdx]).toMatchObject({
    localDate: newerDate,
    machine: "treadmill",
    durationMin: 30,
    ageYears: 22,
    weightKg: 85,
    kcal: 307,
    resistanceLevel: null,
    cadenceRpm: null,
    inclineDeg: 5,
    speedKmh: 4.8,
    distanceKm: null,
  });

  // CSV export.
  const csvRes = await page.context().request.get("/api/export?format=csv");
  expect(csvRes.status()).toBe(200);
  expect(csvRes.headers()["content-disposition"] ?? "").toMatch(/attachment/i);
  expect(csvRes.headers()["cache-control"] ?? "").toMatch(/no-store/i);
  const csvText = await csvRes.text();
  expect(csvText).not.toContain("passcodeHash");
  const rows = parseCsv(csvText);
  expect(rows[0].join(","), "CSV with cardio sessions must append the 10 cardio columns (P11-AC-6)").toBe(CSV_HEADER_CARDIO);
  for (const row of rows) {
    expect(row.length, "every CSV row must have 22 columns when cardio exists (P11-AC-6)").toBe(22);
  }
  const foodRow = rows.find((r) => r[3] === "p11 export food probe");
  expect(foodRow, "CSV must include the food row (P11-AC-6)").toBeTruthy();
  expect(foodRow![12]).toBe("food");
  expect(foodRow!.slice(13)).toEqual(["", "", "", "", "", "", "", "", ""]);
  const bikeRow = rows.find(
    (r) => r[12] === "cardio" && r[13] === "bike" && r[0] === olderDate && r[4] === "318",
  );
  expect(bikeRow, "CSV must include the backdated bike cardio row (P11-AC-6)").toBeTruthy();
  expect(bikeRow![3]).toBe("Cardio: Technogym bike");
  expect(bikeRow!.slice(5, 12)).toEqual(["", "", "", "", "", "", ""]);
  expect(bikeRow!.slice(14)).toEqual(["30", "22", "85", "12", "", "", "", ""]);
  const treadmillRow = rows.find(
    (r) => r[12] === "cardio" && r[13] === "treadmill" && r[0] === newerDate && r[4] === "307",
  );
  expect(treadmillRow, "CSV must include the treadmill cardio row (P11-AC-6)").toBeTruthy();
  expect(treadmillRow![3]).toBe("Cardio: treadmill");
  expect(treadmillRow!.slice(14)).toEqual(["30", "22", "85", "", "", "5", "4.8", ""]);
  expect(rows.indexOf(foodRow!), "older cardio row must precede newer food row in CSV (P11-AC-6)").toBeGreaterThan(rows.indexOf(bikeRow!));
  expect(rows.indexOf(treadmillRow!)).toBeGreaterThan(rows.indexOf(bikeRow!));
});

test("P11-AC-5/P11-T4: server-rendered initial dashboard data includes cardio Burned/Net after a reload", async ({
  page,
}) => {
  await signIn(page);
  const today = await currentDate(page);
  await expandCardio(page);
  await fillBike(page, { duration: 30, level: 12 });
  await submitCardioButton(page).click();
  await expect(sessionRows(page)).toHaveCount(1);
  await expect(hero(page)).toContainText(/Burned:\s*318\s*kcal/i);
  // No food logged today in this project's unique backdated fixtures => Net is -318.
  await expect(hero(page)).toContainText(/Net:\s*-318\s*kcal/i);

  // Raw server-rendered HTML (using the authenticated session cookie) must
  // already include the Burned/Net summary from the server data layer.
  const htmlRes = await page.context().request.get("/");
  expect(htmlRes.status()).toBe(200);
  const html = await htmlRes.text();
  expect(html, "server-rendered initial dashboard HTML must include Burned: when today has cardio (P11-AC-5)").toContain("Burned:");
  expect(html, "server-rendered initial dashboard HTML must include Net: when today has cardio (P11-AC-5)").toContain("Net:");

  // Reload hydrates from the server-rendered initial day data and keeps Burned/Net.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await expect(dateLabel(page)).toHaveText(today);
  await expect(hero(page)).toContainText(/Burned:\s*318\s*kcal/i);
  await expect(hero(page)).toContainText(/Net:\s*-318\s*kcal/i);
});
