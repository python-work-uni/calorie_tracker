import { test, expect } from "@playwright/test";

// Phase 1 e2e evidence (TASKS T2/T4/T7). Dev fallback passcode "changeme".

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("changeme");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
}

test("unauthenticated visit redirects to /login (AC-2)", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
});

test("wrong passcode is rejected (AC-2)", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("wrong-passcode");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("Invalid passcode.")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
});

test("correct passcode signs in and home renders hero + manual entry (AC-2, AC-6, AC-10)", async ({ page }) => {
  await signIn(page);
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Manual entry" })).toBeVisible();
  await expect(page.getByText("/ 2000 kcal")).toBeVisible();
});

test("manual entry saves, appears in day list, delete shows Undo and Undo restores (AC-10, AC-17, AC-21)", async ({ page }) => {
  await signIn(page);
  const section = page.locator("#manual-entry");
  await section.getByLabel("Name", { exact: true }).fill("E2E test eggs");
  await section.getByLabel("Calories (kcal)").fill("140");
  await section.getByLabel("Protein (g)").fill("12");
  await section.getByLabel("Grams (optional)").fill("120");
  await section.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByText("E2E test eggs")).toBeVisible();

  await page.getByRole("button", { name: "Delete" }).first().click();
  await expect(page.getByText("Entry deleted.")).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByText("E2E test eggs")).toBeVisible();
});

test("TDEE calculator computes BMR and can set a daily goal (AC-28, AC-30)", async ({ page }) => {
  await signIn(page);
  await page.getByRole("button", { name: "Calculate" }).click();
  // Default profile male 80kg/180cm/30y moderate: BMR 1780, maintenance 2759.
  await expect(page.getByText(/BMR 1780 kcal/)).toBeVisible();
  await expect(page.getByText(/Maintenance 2759 kcal\/day/)).toBeVisible();
  await page.getByRole("button", { name: "Set as my daily goal" }).first().click();
  await expect(page.getByText("Daily goal updated for the viewed date.")).toBeVisible();
});
