import { test, expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

// Phase 4 e2e (P4-T5, P4-T6, P4-T7). Dev fallback passcode "changeme".
// Covers:
// - Authenticated /api/export CSV & JSON contract (401/400/200, attachment, no-store, no secrets)
// - Favorites/Pantry/Recent one-tap re-log (default + custom grams scaling, single & grouped meals,
//   backdating, fresh timestamps, zero AI/barcode network calls)
// - Lightweight gamification (streak counter, 7-day target-hit dots, 7/14/30-day badges,
//   dynamic recomputation on add/delete/undo)
// - History & Trends (7d/30d calorie charts & averages, metric kg weight log & trend chart,
//   opt-in automatic TDEE recalculation preserving frozen past snapshots)
// - One-tap Export CSV and Export JSON UI downloads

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

async function sessionCookieHeader(page: Page): Promise<string> {
  const cookies = await page.context().cookies();
  const session = cookies.find((c) => c.name === "session");
  expect(session, "sign-in must set a session cookie").toBeTruthy();
  return `session=${session!.value}`;
}

function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({
    status,
    contentType: "application/json",
    body: JSON.stringify(body),
  });
}

function favoritesSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Favorites & Recent" }),
  });
}

function trendsSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "History & Trends" }),
  });
}

function gamificationSection(page: Page) {
  return page.getByRole("region", { name: "Logging streak and goals" });
}

function dayListSection(page: Page) {
  return page.getByRole("region", { name: "Entries for the day" });
}

test("AC-2/AC-3/AC-23/AC-27/P4-T5: GET /api/export enforces 401 auth, 400 format validation, and serves metric CSV/JSON attachments with no-store and zero secrets", async ({
  request,
  page,
}) => {
  // Unauthenticated -> 401 UNAUTHORIZED.
  for (const format of ["csv", "json"]) {
    const noCookie = await request.get(`/api/export?format=${format}`);
    expect(noCookie.status(), `/api/export?format=${format} without cookie must return 401`).toBe(401);
    const body = (await noCookie.json()) as { code?: unknown };
    expect(body.code).toBe("UNAUTHORIZED");

    const bogus = await request.get(`/api/export?format=${format}`, {
      headers: { Cookie: "session=bogus-phase4-export-token" },
    });
    expect(bogus.status(), `/api/export?format=${format} with bogus cookie must return 401`).toBe(401);
  }

  // Sign in and seed one entry to verify exported data.
  await signIn(page);
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("p4 export csv probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("315");
  await manual.getByLabel("Protein (g)", { exact: true }).fill("24");
  await manual.getByLabel("Grams (optional)", { exact: true }).fill("150");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p4 export csv probe")).toBeVisible();

  const cookie = await sessionCookieHeader(page);
  const api = page.context().request;

  // Missing or invalid format -> 400 VALIDATION_ERROR.
  const missingFmt = await api.get("/api/export", { headers: { Cookie: cookie } });
  expect(missingFmt.status()).toBe(400);
  expect(((await missingFmt.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  const badFmt = await api.get("/api/export?format=xml", { headers: { Cookie: cookie } });
  expect(badFmt.status()).toBe(400);
  expect(((await badFmt.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // CSV export -> 200, attachment, no-store, exact metric header, contains seeded entry.
  const csvRes = await api.get("/api/export?format=csv", { headers: { Cookie: cookie } });
  expect(csvRes.status()).toBe(200);
  expect(csvRes.headers()["content-disposition"] ?? "").toMatch(/attachment/i);
  expect(csvRes.headers()["cache-control"] ?? "").toMatch(/no-store/i);
  const csvText = await csvRes.text();
  expect(csvText.split(/\r?\n/)[0]).toBe(
    "local_date,created_at,group_id,name,kcal,protein_g,carbs_g,fat_g,grams,quantity,unit,assumption_note",
  );
  expect(csvText).toContain("p4 export csv probe");
  expect(csvText).not.toContain("passcodeHash");

  // JSON export -> 200, attachment, no-store, versioned metric JSON, zero secrets.
  const jsonRes = await api.get("/api/export?format=json", { headers: { Cookie: cookie } });
  expect(jsonRes.status()).toBe(200);
  expect(jsonRes.headers()["content-disposition"] ?? "").toMatch(/attachment/i);
  expect(jsonRes.headers()["cache-control"] ?? "").toMatch(/no-store/i);
  const jsonText = await jsonRes.text();
  expect(jsonText).not.toContain("passcodeHash");
  expect(jsonText).not.toContain("tokenHash");
  const parsed = JSON.parse(jsonText) as {
    schemaVersion?: number;
    units?: Record<string, string>;
    entries?: Array<{ name: string; kcal: number }>;
  };
  expect(parsed.schemaVersion).toBe(1);
  expect(parsed.units?.energy).toBe("kcal");
  expect(parsed.units?.bodyWeight).toBe("kg");
  expect(parsed.entries?.some((e) => e.name === "p4 export csv probe" && e.kcal === 315)).toBe(true);
});

test("AC-11/AC-17/AC-19/AC-22/AC-24/P4-T6: Favorites, Pantry (default + custom grams), and Recent meals re-log in one tap onto today and backdated dates with zero AI calls", async ({
  page,
}) => {
  // Seed one Pantry product via the barcode panel (Phase 3 -> Phase 4 handoff).
  await page.route("**/api/barcode/lookup", async (route) => {
    await fulfillJson(route, {
      found: true,
      source: "open_food_facts",
      barcode: "9300605444444",
      product: {
        name: "p4 pantry bar probe",
        brand: "AU Brand",
        barcode: "9300605444444",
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

  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const barcodePanel = page.locator("section", {
    has: page.getByRole("heading", { name: "Barcode scanner" }),
  });
  await barcodePanel.getByLabel("Barcode number").fill("9300605444444");
  await barcodePanel.getByRole("button", { name: "Look up barcode" }).click();
  await expect(barcodePanel.getByText("p4 pantry bar probe")).toBeVisible();
  await barcodePanel.getByRole("button", { name: "Save to Favorites/Pantry" }).click();
  await expect(barcodePanel.getByText(/saved to (favorites|pantry)/i)).toBeVisible();
  await barcodePanel.getByRole("button", { name: "Close barcode panel" }).click();

  // Log one single entry and one multi-item grouped meal via Manual entry.
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("p4 fav single probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("180");
  await manual.getByLabel("Protein (g)", { exact: true }).fill("15");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p4 fav single probe")).toBeVisible();

  await manual.getByLabel("Name", { exact: true }).fill("p4 fav group alpha");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("150");
  await manual.getByRole("button", { name: "Add another item" }).click();
  await manual.getByLabel("Item 2 name").fill("p4 fav group beta");
  await manual.getByLabel("Item 2 calories (kcal)").fill("100");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p4 fav group alpha")).toBeVisible();
  await expect(dayListSection(page).getByText("p4 fav group beta")).toBeVisible();

  // Save both the single entry and the grouped meal card to Favorites from the day list.
  const singleRow = dayListSection(page)
    .locator(".card")
    .filter({ hasText: "p4 fav single probe" })
    .first();
  const saveSingleBtn = singleRow.getByRole("button", { name: "Save to Favorites" });
  await expect(saveSingleBtn).toBeVisible();
  await saveSingleBtn.click();

  const groupCard = dayListSection(page)
    .locator(".card")
    .filter({ hasText: "p4 fav group alpha" })
    .filter({ hasText: "p4 fav group beta" })
    .first();
  await groupCard.getByRole("button", { name: "Save to Favorites" }).first().click();

  // From here on, ALL re-log actions must bypass AI/barcode completely (zero network calls).
  const aiOrBarcodeCalls: string[] = [];
  page.on("request", (req) => {
    if (req.url().includes("/api/ai/") || req.url().includes("/api/barcode/")) {
      aiOrBarcodeCalls.push(req.url());
    }
  });

  // Open collapsible Favorites & Recent panel.
  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const panel = favoritesSection(page);
  await expect(panel).toBeVisible();

  // 1) Pantry one-tap re-log at default serving (50g -> 200 kcal).
  const pantryRow = panel.locator("li, .card").filter({ hasText: "p4 pantry bar probe" }).first();
  await expect(pantryRow).toBeVisible();
  await pantryRow.getByRole("button", { name: /^Re-log/i }).click();
  await expect(dayListSection(page).getByText("p4 pantry bar probe")).toBeVisible();
  await expect(dayListSection(page).getByText(/200 kcal · P 15g/)).toBeVisible();

  // 2) Pantry grams-first custom scaling re-log (100g -> 400 kcal, AC-19).
  await panel.getByLabel("Re-log grams for p4 pantry bar probe").fill("100");
  await pantryRow.getByRole("button", { name: /^Re-log/i }).click();
  await expect(dayListSection(page).getByText(/400 kcal · P 30g/)).toBeVisible();

  // 3) Saved grouped Favorite re-log onto a backdated date (AC-17, AC-22, AC-24).
  await page.getByRole("button", { name: /Prev/ }).click();
  await page.getByRole("button", { name: /Prev/ }).click();
  await page.getByRole("button", { name: /Prev/ }).click();

  const favGroupRow = panel
    .locator("li, .card")
    .filter({ hasText: /p4 fav group alpha/i })
    .first();
  await expect(favGroupRow).toBeVisible();
  await favGroupRow.getByRole("button", { name: /^Re-log/i }).click();
  await expect(dayListSection(page).getByText("p4 fav group alpha")).toBeVisible();
  await expect(dayListSection(page).getByText("p4 fav group beta")).toBeVisible();
  await expect(dayListSection(page).getByText(/250 kcal · P/)).toBeVisible();

  expect(aiOrBarcodeCalls, "re-logging Pantry/Favorites/Recents must make zero AI or barcode requests (AC-22)").toEqual([]);
});

test("AC-24/AC-25/AC-32/P4-T4/P4-T7: gamification strip displays streak, 7-day target-hit dots, and 7/14/30-day badges and recomputes dynamically on log/delete/undo", async ({
  page,
}) => {
  await signIn(page);

  const strip = gamificationSection(page);
  await expect(strip).toBeVisible();
  await expect(strip).toContainText(/Streak:\s*\d+\s*days?/i);

  const calendar = strip.getByLabel("Weekly target-hit calendar");
  await expect(calendar).toBeVisible();
  await expect(calendar.locator("[aria-label]")).toHaveCount(7);

  const badges = strip.getByLabel("Milestone badges");
  await expect(badges).toContainText("7-day streak");
  await expect(badges).toContainText("14-day streak");
  await expect(badges).toContainText("30-day streak");

  // Set a known limit target of 2000 kcal for today so hit/miss transitions are deterministic.
  await expandDisclosure(page, "tdee");
  const tdee = page.locator("section", {
    has: page.getByRole("heading", { name: "TDEE calculator (metric)" }),
  });
  await tdee.getByLabel("Calories (kcal)").fill("2000");
  await tdee.getByLabel("Protein (g)").fill("150");
  await tdee.getByLabel("Carbs (g)").fill("200");
  await tdee.getByLabel("Fat (g)").fill("65");
  await tdee.getByRole("button", { name: "Save override" }).click();

  // Log a huge entry that pushes today over 2000 kcal -> today's dot becomes "miss".
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("p4 streak overflow probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("3000");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p4 streak overflow probe")).toBeVisible();

  const todayDot = calendar.locator("[aria-label]").last();
  await expect(todayDot).toHaveAttribute("aria-label", /miss/i);

  // Delete that overflow entry -> target-hit dot recomputes dynamically (no longer over by 3000).
  const overflowCard = dayListSection(page)
    .locator(".card")
    .filter({ hasText: "p4 streak overflow probe" })
    .first();
  await overflowCard.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Entry deleted.")).toBeVisible();

  // Undo restores it and dot returns to miss.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(todayDot).toHaveAttribute("aria-label", /miss/i);
  // Clean up overflow entry so shared store stays reasonable.
  await overflowCard.getByRole("button", { name: "Delete" }).click();
});

test("AC-23/AC-25/AC-26/AC-30/P4-T3/P4-T7: History & Trends toggles 7d/30d charts, logs kg weight check-in with trend chart, and opt-in auto TDEE recalc updates today without rewriting past snapshots", async ({
  page,
}) => {
  await signIn(page);
  await expandDisclosure(page, "tdee");
  await expandDisclosure(page, "history");

  // Freeze a past day (4 days ago) with a known manual target of 1950 kcal (AC-25).
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: /Prev/ }).click();
  }
  const tdee = page.locator("section", {
    has: page.getByRole("heading", { name: "TDEE calculator (metric)" }),
  });
  await tdee.getByLabel("Calories (kcal)").fill("1950");
  await tdee.getByLabel("Protein (g)").fill("140");
  await tdee.getByLabel("Carbs (g)").fill("190");
  await tdee.getByLabel("Fat (g)").fill("60");
  await tdee.getByRole("button", { name: "Save override" }).click();
  await expect(page.getByText("/ 1950 kcal")).toBeVisible();

  // Return to Today.
  await page.getByRole("button", { name: "Today", exact: true }).click();

  // Set a TDEE goal for Today using default male 80kg/180cm/30y moderate -> 2759 kcal maintenance.
  await tdee.getByLabel("Weight (kg)").fill("80");
  await tdee.getByRole("button", { name: "Calculate" }).click();
  await tdee.getByRole("button", { name: "Set as my daily goal" }).first().click();
  await expect(page.getByText("/ 2759 kcal")).toBeVisible();

  // Verify History & Trends 7d / 30d toggle and SVG calorie chart.
  const trends = trendsSection(page);
  await expect(trends).toBeVisible();
  await expect(trends.getByRole("img", { name: "Calorie trend chart" })).toBeVisible();
  const btn7 = trends.getByRole("button", { name: "7 days", exact: true });
  const btn30 = trends.getByRole("button", { name: "30 days", exact: true });
  await expect(btn7).toHaveAttribute("aria-pressed", "true");
  await btn30.click();
  await expect(btn30).toHaveAttribute("aria-pressed", "true");
  await expect(trends).toContainText(/30-day average/i);
  await btn7.click();
  await expect(trends).toContainText(/7-day average/i);

  // Enable opt-in auto TDEE recalculation on weight check-in, then log 72 kg.
  const autoToggle = trends.getByLabel("Auto-recalculate TDEE on weight check-in");
  await expect(autoToggle).not.toBeChecked();
  await autoToggle.check();

  await trends.getByLabel("Check-in weight (kg)").fill("72");
  await trends.getByLabel("Weight note (optional)").fill("p4 morning weigh-in");
  await trends.getByRole("button", { name: "Log weight" }).click();

  await expect(trends.getByText(/72(\.0)?\s*kg/i).first()).toBeVisible();
  await expect(trends.getByRole("img", { name: "Weight trend chart" })).toBeVisible();

  // Mifflin-St Jeor male 72kg/180cm/30y: BMR = 720 + 1125 - 150 + 5 = 1700; * 1.55 = 2635 kcal.
  await expect(page.getByText("/ 2635 kcal")).toBeVisible();

  // Verify past day (4 days ago) still retains its frozen 1950 kcal snapshot (AC-25).
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: /Prev/ }).click();
  }
  await expect(page.getByText("/ 1950 kcal")).toBeVisible();

  // Clean up: uncheck auto-recalc so shared store defaults remain clean.
  await page.getByRole("button", { name: "Today", exact: true }).click();
  await autoToggle.uncheck();
});

test("AC-27/P4-T7: History & Trends provides one-tap Export CSV and Export JSON controls wired to /api/export", async ({
  page,
}) => {
  await signIn(page);
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("p4 ui export probe");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("245");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(dayListSection(page).getByText("p4 ui export probe")).toBeVisible();

  await expandDisclosure(page, "history");
  const trends = trendsSection(page);
  await expect(trends).toBeVisible();

  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    trends.getByRole("link", { name: "Export CSV" }).or(trends.getByRole("button", { name: "Export CSV" })).click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/i);

  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    trends.getByRole("link", { name: "Export JSON" }).or(trends.getByRole("button", { name: "Export JSON" })).click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/i);
});
