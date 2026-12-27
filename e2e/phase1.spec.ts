import { test, expect } from "@playwright/test";

// Phase 1 e2e evidence (TASKS T2/T4/T7). Dev fallback passcode "changeme".

async function signIn(page: import("@playwright/test").Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("changeme");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
}

async function expandDisclosure(
  page: import("@playwright/test").Page,
  key: "history" | "tdee" | "settings",
) {
  const re =
    key === "history" ? /History & Trends/i : key === "tdee" ? /TDEE calculator/i : /^Settings$/i;
  const btn = page.locator("button[aria-expanded]").filter({ hasText: re }).first();
  if ((await btn.count()) === 0) return;
  if ((await btn.getAttribute("aria-expanded")) === "false") {
    await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  }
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

test("persisted theme is applied on load after reload (AC-31, verify-fix)", async ({ page }) => {
  await signIn(page);
  await expandDisclosure(page, "settings");
  await page.getByLabel("Theme").selectOption("dark");
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("dark");
  await page.reload();
  await expect(page.getByText("Calorie Tracker").first()).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.theme))
    .toBe("dark");
});

test("multi-item manual submission renders as one grouped card with subtotal (AC-17, verify-fix)", async ({ page }) => {
  await signIn(page);
  const section = page.locator("#manual-entry");
  await section.getByLabel("Name", { exact: true }).fill("Group item alpha");
  await section.getByLabel("Calories (kcal)").fill("140");
  await section.getByRole("button", { name: "Add another item" }).click();
  await section.getByLabel("Item 2 name").fill("Group item beta");
  await section.getByLabel("Item 2 calories (kcal)").fill("60");
  await section.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByText("Group item alpha")).toBeVisible();
  await expect(page.getByText("Group item beta")).toBeVisible();
  // Grouped-card subtotal line: 140 + 60 = 200 kcal.
  await expect(page.getByText(/200 kcal · P/)).toBeVisible();
});

test("TDEE calculator computes BMR and can set a daily goal (AC-28, AC-30)", async ({ page }) => {
  await signIn(page);
  await expandDisclosure(page, "tdee");
  await page.getByRole("button", { name: "Calculate" }).click();
  // Default profile male 80kg/180cm/30y moderate: BMR 1780, maintenance 2759.
  await expect(page.getByText(/BMR 1780 kcal/)).toBeVisible();
  await expect(page.getByText(/Maintenance 2759 kcal\/day/)).toBeVisible();
  await page.getByRole("button", { name: "Set as my daily goal" }).first().click();
  await expect(page.getByText("Daily goal updated for the viewed date.")).toBeVisible();
});

test("session cookie is re-issued with fresh 180-day Max-Age on use (AC-2, verify-fix)", async ({ page }) => {
  await signIn(page);
  const sessionCookies: string[] = [];
  page.on("response", (response) => {
    void response.headersArray().then((headers) => {
      for (const h of headers) {
        if (h.name.toLowerCase() === "set-cookie" && h.value.startsWith("session=")) {
          sessionCookies.push(h.value);
        }
      }
    });
  });
  // Reload: the page itself is a Server Component (cannot set cookies);
  // renewal must arrive via the getDay server action on app use.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await expect
    .poll(
      () =>
        sessionCookies.some((c) => {
          const v = c.toLowerCase();
          return (
            v.includes("max-age=15552000") &&
            v.includes("httponly") &&
            v.includes("samesite=lax")
          );
        }),
      { timeout: 10_000 },
    )
    .toBe(true);
});

test("revoked or stale session cookie redirects cleanly to /login without a redirect loop (AC-2, verify-fix)", async ({
  page,
  context,
}) => {
  await context.addCookies([
    {
      name: "session",
      value: "revoked-stale-token",
      url: "http://localhost:3100",
    },
  ]);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Passcode")).toBeVisible();

  await page.goto("/login");
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByLabel("Passcode")).toBeVisible();
});
