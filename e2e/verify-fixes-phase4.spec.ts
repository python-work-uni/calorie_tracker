import { test, expect } from "@playwright/test";
import type { Page } from "@playwright/test";

function isoDateInTz(tz: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

function pickCrossDateTimezone(): { timezoneId: string; localDate: string; serverDate: string } {
  const serverTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const serverDate = isoDateInTz(serverTz);
  // Prefer a timezone ahead of the server date (e.g. UTC+14), else behind (UTC-11).
  for (const tz of ["Pacific/Kiritimati", "Pacific/Niue"]) {
    const d = isoDateInTz(tz);
    if (d !== serverDate) {
      return { timezoneId: tz, localDate: d, serverDate };
    }
  }
  return { timezoneId: "Pacific/Kiritimati", localDate: isoDateInTz("Pacific/Kiritimati"), serverDate };
}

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

test("AC-24/AC-25/AC-26/AC-30/AC-32: cross-timezone gamification, frozen yesterday snapshot, and auto-recalc clearing manual override", async ({
  browser,
}) => {
  const { timezoneId, localDate } = pickCrossDateTimezone();
  const context = await browser.newContext({ timezoneId });
  const page = await context.newPage();

  try {
    await signIn(page);
    await expandDisclosure(page, "tdee");
    await expandDisclosure(page, "history");

    // 1. Cross-timezone gamification: logging an entry on device-local today counts toward streak and weekly dots.
    const manual = page.locator("#manual-entry");
    await manual.getByLabel("Name", { exact: true }).fill("tz-fix breakfast");
    await manual.getByLabel("Calories (kcal)", { exact: true }).fill("500");
    await manual.getByLabel("Protein (g)", { exact: true }).fill("30");
    await manual.getByRole("button", { name: "Add entry" }).click();
    await expect(page.getByRole("region", { name: "Entries for the day" }).getByText("tz-fix breakfast")).toBeVisible();

    const gam = page.getByRole("region", { name: "Logging streak and goals" });
    await expect(gam.getByText(/Streak:\s*[1-9]\d*\s+day/i)).toBeVisible();
    await expect(gam.locator(`[aria-label^="${localDate} "]`)).toBeVisible();
    await expect(gam.locator(`[aria-label^="${localDate} "]`)).not.toHaveAttribute("aria-label", `${localDate} empty`);

    // 2. Freeze yesterday's snapshot at 1950 kcal so we can verify auto-recalc never overwrites it.
    await page.getByRole("button", { name: /Prev/ }).click();
    const tdee = page.locator("section", {
      has: page.getByRole("heading", { name: "TDEE calculator (metric)" }),
    });
    await tdee.getByLabel("Calories (kcal)").fill("1950");
    await tdee.getByLabel("Protein (g)").fill("140");
    await tdee.getByLabel("Carbs (g)").fill("190");
    await tdee.getByLabel("Fat (g)").fill("60");
    await tdee.getByRole("button", { name: "Save override" }).click();
    await expect(page.getByText("/ 1950 kcal")).toBeVisible();

    // Return to device-local today, set TDEE goal at 80 kg (2759 kcal), then apply a manual override of 1900 kcal.
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await tdee.getByLabel("Weight (kg)").fill("80");
    await tdee.getByRole("button", { name: "Calculate" }).click();
    await tdee.getByRole("button", { name: "Set as my daily goal" }).first().click();
    await expect(page.getByText("/ 2759 kcal")).toBeVisible();

    await tdee.getByLabel("Calories (kcal)").fill("1900");
    await tdee.getByLabel("Protein (g)").fill("140");
    await tdee.getByLabel("Carbs (g)").fill("180");
    await tdee.getByLabel("Fat (g)").fill("55");
    await tdee.getByRole("button", { name: "Save override" }).click();
    await expect(page.getByText("/ 1900 kcal")).toBeVisible();

    // 3. Enable auto-recalc and log 72 kg on device-local today -> Mifflin-St Jeor 72kg/180cm/30y = 2635 kcal.
    const trends = page.locator("section", { has: page.getByRole("heading", { name: "History & Trends" }) });
    const autoCheckbox = trends.getByLabel("Auto-recalculate TDEE on weight check-in");
    if (!(await autoCheckbox.isChecked())) {
      await autoCheckbox.check();
    }
    await trends.getByLabel("Check-in weight (kg)").fill("72");
    await trends.getByRole("button", { name: "Log weight" }).click();

    // Today's goal must update from stale 1900 kcal override to recalculated 2635 kcal.
    await expect(page.getByText("/ 2635 kcal")).toBeVisible();

    // Tomorrow ("Next →") must inherit recalculated 2635 kcal, NOT the stale 1900 kcal manual override.
    await page.getByRole("button", { name: /Next/ }).click();
    await expect(page.getByText("/ 2635 kcal")).toBeVisible();

    // Yesterday must remain frozen at 1950 kcal (never overwritten by today's cross-timezone weigh-in).
    await page.getByRole("button", { name: "Today", exact: true }).click();
    await page.getByRole("button", { name: /Prev/ }).click();
    await expect(page.getByText("/ 1950 kcal")).toBeVisible();
  } finally {
    await context.close();
  }
});
