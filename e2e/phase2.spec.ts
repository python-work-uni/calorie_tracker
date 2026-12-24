import { test, expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

// Phase 2 e2e (P2-T4, P2-T5, P2-T6, P2-T7). Dev fallback passcode "changeme".
// Provider mocking strategy (see TASKS.md "Phase 2 acceptance tests"):
// - Server-route contract (auth, validation, failure no-save) is exercised
//   against the real dev server with zero live keys configured.
// - UI flows mock POST /api/ai/estimate and /api/ai/correct at the browser
//   boundary via page.route; Confirm/Cancel then run the real Server Actions
//   against the in-memory store, so persistence/grouping/backdating are real.
// UI contract (see TASKS.md): textbox label "Meal description", checkbox label
// "Force web search", button "Estimate", heading "Preview & Confirm",
// buttons "Cancel" / "Confirm & Save" / "Retry" / "Enter manually" /
// "Correct with AI", correction textbox label "Correction instruction",
// preview field labels "Preview item N name|calories (kcal)|protein (g)|
// carbs (g)|fat (g)|grams (optional)", Settings selects/inputs labelled
// "Primary AI provider", "OpenCode Go model", "OpenRouter model" with
// button "Save AI settings".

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

const chickenRiceItems = [
  {
    name: "chicken breast",
    kcal: 250,
    proteinG: 46,
    carbsG: 0,
    fatG: 5,
    grams: 200,
    quantity: null,
    unit: null,
    assumptionNote: "assumed raw skinless chicken breast",
  },
  {
    name: "cooked jasmine white rice",
    kcal: 260,
    proteinG: 5,
    carbsG: 56,
    fatG: 1,
    grams: 200,
    quantity: null,
    unit: null,
    assumptionNote: "assumed cooked jasmine white rice",
  },
];

function previewSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
}

// Tests share one dev-server store, so entry-scoped actions must target the
// card holding the entry this test seeded, not the first row of the day.
function correctButtonFor(page: Page, entryName: string) {
  return page
    .locator("div.card")
    .filter({ has: page.getByText(entryName, { exact: true }) })
    .getByRole("button", { name: "Correct with AI" });
}

test("AC-2/P2-T4: unauthenticated AI routes return 401 (no cookie and bogus cookie), authenticated bogus entry returns 404", async ({
  page,
  request,
}) => {
  const unauthenticated = await request.post("/api/ai/estimate", {
    data: { text: "2 eggs", forceWebSearch: false },
  });
  expect(unauthenticated.status()).toBe(401);
  const unauthenticatedBody = (await unauthenticated.json()) as { code?: unknown };
  expect(unauthenticatedBody.code).toBe("UNAUTHORIZED");

  const bogus = await request.post("/api/ai/estimate", {
    data: { text: "2 eggs", forceWebSearch: false },
    headers: { Cookie: "session=bogus-token-value" },
  });
  expect(bogus.status()).toBe(401);

  const unauthenticatedCorrect = await request.post("/api/ai/correct", {
    data: { entryId: "missing", correctionText: "actually 1 egg", forceWebSearch: false },
  });
  expect(unauthenticatedCorrect.status()).toBe(401);

  await signIn(page);
  const cookie = await sessionCookieHeader(page);
  const missing = await page.context().request.post("/api/ai/correct", {
    data: { entryId: "does-not-exist", correctionText: "actually 1 egg", forceWebSearch: false },
    headers: { Cookie: cookie },
  });
  expect(missing.status()).toBe(404);
  const missingBody = (await missing.json()) as { code?: unknown; error?: unknown };
  expect(missingBody.code).toBe("ENTRY_NOT_FOUND");
  expect(typeof missingBody.error).toBe("string");
});

test("AC-34/P2-T4: authenticated estimate with no provider keys fails with 502 typed error, saves nothing, and oversized text is a 400 before providers", async ({
  page,
}) => {
  await signIn(page);
  const cookie = await sessionCookieHeader(page);
  const api = page.context().request;

  const oversized = await api.post("/api/ai/estimate", {
    data: { text: "x".repeat(1001), forceWebSearch: false },
    headers: { Cookie: cookie },
  });
  expect(oversized.status()).toBe(400);
  const oversizedBody = (await oversized.json()) as { code?: unknown };
  expect(oversizedBody.code).toBe("VALIDATION_ERROR");

  const failed = await api.post("/api/ai/estimate", {
    data: { text: "ghostprobe 200g chicken breast", forceWebSearch: false },
    headers: { Cookie: cookie },
  });
  expect(failed.status()).toBe(502);
  const failedBody = (await failed.json()) as {
    code?: unknown;
    error?: unknown;
    partialManual?: unknown;
  };
  expect(failedBody.code).toBe("AI_PROVIDER_FAILED");
  expect(typeof failedBody.error).toBe("string");
  expect(failedBody.partialManual).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await expect(page.getByText("ghostprobe")).toHaveCount(0);
});

test("AC-8/AC-9/AC-14/AC-15/AC-17/P2-T6: multi-item text previews, Cancel saves nothing, Confirm saves one grouped card with subtotal and assumption notes", async ({
  page,
}) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/estimate", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await fulfillJson(route, {
      items: chickenRiceItems,
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await page.getByLabel("Meal description").fill("200g chicken breast and a bowl of white rice");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(page.getByLabel("Preview item 1 name")).toHaveValue("chicken breast");
  await expect(page.getByLabel("Preview item 2 name")).toHaveValue("cooked jasmine white rice");
  await expect(preview).toContainText("assumed raw skinless chicken breast");
  await expect(preview).toContainText("assumed cooked jasmine white rice");
  await expect(preview).toContainText(/510 kcal/);
  expect(bodies[0]?.text).toBe("200g chicken breast and a bowl of white rice");
  expect(bodies[0]?.forceWebSearch).toBe(false);

  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview).toBeHidden();
  await expect(page.getByText("chicken breast", { exact: true })).toHaveCount(0);

  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(previewSection(page)).toBeVisible();
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText("chicken breast", { exact: true })).toBeVisible();
  await expect(page.getByText("cooked jasmine white rice", { exact: true })).toBeVisible();
  await expect(page.getByText(/510 kcal · P/)).toBeVisible();
  await expect(page.getByText("assumed raw skinless chicken breast")).toBeVisible();
});

test("AC-14/AC-24/P2-T6: Confirm & Save persists on a backdated day, not today", async ({ page }) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "backdated soup probe",
          kcal: 180,
          proteinG: 9,
          carbsG: 20,
          fatG: 7,
          grams: 300,
          quantity: null,
          unit: null,
          assumptionNote: "assumed homemade vegetable soup",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: /Prev/ }).click();
  await page.getByLabel("Meal description").fill("300g vegetable soup");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(previewSection(page)).toBeVisible();
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText("backdated soup probe")).toBeVisible();

  await page.getByRole("button", { name: /Next/ }).click();
  await expect(page.getByText("backdated soup probe")).toHaveCount(0);
});

test("AC-9/P2-T6: explicit user-supplied values survive Preview & Confirm to the saved entry", async ({ page }) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "protein bar probe",
          kcal: 210,
          proteinG: 20,
          carbsG: 18,
          fatG: 6,
          grams: null,
          quantity: 1,
          unit: "bar",
          assumptionNote: "values as stated by the user",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await page.getByLabel("Meal description").fill("protein bar 210 kcal 20g P");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(page.getByLabel("Preview item 1 calories (kcal)")).toHaveValue("210");
  await expect(page.getByLabel("Preview item 1 protein (g)")).toHaveValue("20");
  await page.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText(/210 kcal · P 20g/)).toBeVisible();
});

test("AC-14/P2-T6: preview fields are editable and an item can be removed before confirming", async ({ page }) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      // Unique probe name for item 2: the shared mock name is saved by an
      // earlier test on the same viewed day (shared dev-server store).
      items: chickenRiceItems.map((it, idx) =>
        idx === 1 ? { ...it, name: "editable rice probe" } : it,
      ),
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: true,
    });
  });

  await signIn(page);
  await page.getByLabel("Meal description").fill("200g chicken breast and a bowl of white rice");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/fallback/i);

  await page.getByLabel("Preview item 1 name").fill("edited chicken probe");
  await page.getByLabel("Preview item 1 calories (kcal)").fill("111");
  await page.getByRole("button", { name: /Remove item 2/ }).click();
  await page.getByRole("button", { name: "Confirm & Save" }).click();

  await expect(page.getByText("edited chicken probe")).toBeVisible();
  await expect(page.getByText(/111 kcal/)).toBeVisible();
  await expect(page.getByText("editable rice probe", { exact: true })).toHaveCount(0);
});

test("AC-8/AC-33/P2-T6: Force web search toggle is sent to the API and a web-backed badge is shown; empty search shows the no-web-result note", async ({
  page,
}) => {
  const bodies: Array<Record<string, unknown>> = [];
  let mode: "web" | "empty" = "web";
  await page.route("**/api/ai/estimate", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    if (mode === "web") {
      await fulfillJson(route, {
        items: [
          {
            name: "Woolworths protein bar probe",
            kcal: 215,
            proteinG: 20,
            carbsG: 10,
            fatG: 5,
            grams: 60,
            quantity: null,
            unit: null,
            assumptionNote: "from the Woolworths product page",
          },
        ],
        searchStatus: "web-backed",
        providerUsed: "opencode_go",
        fallbackUsed: false,
      });
    } else {
      await fulfillJson(route, {
        items: [
          {
            name: "obscure snack probe",
            kcal: 150,
            proteinG: 3,
            carbsG: 22,
            fatG: 5,
            grams: 40,
            quantity: null,
            unit: null,
            assumptionNote: "AI-only estimate. No web result was found, so this is a generic estimate.",
          },
        ],
        searchStatus: "no-web-result",
        providerUsed: "openrouter",
        fallbackUsed: true,
      });
    }
  });

  await signIn(page);
  await page.getByLabel("Force web search").check();
  await page.getByLabel("Meal description").fill("Woolworths macro protein bar");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(previewSection(page)).toBeVisible();
  await expect(previewSection(page)).toContainText(/web-backed/i);
  // The Force web search toggle must be sent to the API (AC-33).
  expect(bodies[0]?.forceWebSearch).toBe(true);
  await previewSection(page).getByRole("button", { name: "Cancel", exact: true }).click();

  mode = "empty";
  await page.getByLabel("Meal description").fill("obscure snack probe");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/no web result/i);
  await expect(preview).toContainText(/no web result was found/i);
});

test("AC-34/P2-T6: terminal provider failure preserves text and toggle, Retry succeeds, and Enter manually prefills without saving", async ({
  page,
}) => {
  let attempts = 0;
  await page.route("**/api/ai/estimate", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await fulfillJson(
        route,
        {
          error: "Mock provider unavailable. Please retry.",
          code: "AI_PROVIDER_FAILED",
          partialManual: { name: "protein bar", kcal: 210, proteinG: 20 },
        },
        502
      );
      return;
    }
    await fulfillJson(route, {
      items: [
        {
          name: "retried chicken probe",
          kcal: 250,
          proteinG: 46,
          carbsG: 0,
          fatG: 5,
          grams: 200,
          quantity: null,
          unit: null,
          assumptionNote: "assumed raw skinless chicken breast",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "openrouter",
      fallbackUsed: true,
    });
  });

  await signIn(page);
  await page.getByLabel("Force web search").check();
  await page.getByLabel("Meal description").fill("protein bar 210 kcal 20g P");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();

  await expect(page.getByText("Mock provider unavailable. Please retry.")).toBeVisible();
  await expect(page.getByLabel("Meal description")).toHaveValue("protein bar 210 kcal 20g P");
  await expect(page.getByLabel("Force web search")).toBeChecked();

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(previewSection(page)).toBeVisible();
  await expect(page.getByLabel("Preview item 1 name")).toHaveValue("retried chicken probe");
  await previewSection(page).getByRole("button", { name: "Cancel", exact: true }).click();

  // Second failure -> Enter manually prefills Manual Entry without saving.
  attempts = 0;
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  await expect(page.getByText("Mock provider unavailable. Please retry.")).toBeVisible();
  await page.getByRole("button", { name: "Enter manually" }).click();
  const manual = page.locator("#manual-entry");
  await expect(manual.getByLabel("Name", { exact: true })).toHaveValue("protein bar");
  await expect(manual.getByLabel("Calories (kcal)", { exact: true })).toHaveValue("210");
  await expect(manual.getByLabel("Protein (g)", { exact: true })).toHaveValue("20");
  await expect(page.getByText("protein bar", { exact: true })).toHaveCount(0);
});

test("AC-3/AC-5/AC-16/P2-T5: Settings AI provider/model switcher and food defaults persist across reload with no key material in the DOM", async ({
  page,
}) => {
  await signIn(page);
  await expandDisclosure(page, "settings");
  await page.getByLabel("Meat & vegetables measured").selectOption("cooked");
  await page.getByLabel("Jasmine white rice measured").selectOption("raw");
  await page.getByLabel("Extra personal rules").fill("no butter on toast");
  await page.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(page.getByText("Settings saved.")).toBeVisible();

  await page.getByLabel("Primary AI provider").selectOption("openrouter");
  await page.getByLabel("OpenCode Go model").fill("settings-primary-model");
  await page.getByLabel("OpenRouter model").fill("settings-fallback-model");
  await page.getByRole("button", { name: "Save AI settings" }).click();
  await expect(page.getByText(/settings saved/i).first()).toBeVisible();

  await page.reload();
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
  await expandDisclosure(page, "settings");
  await expect(page.getByLabel("Meat & vegetables measured")).toHaveValue("cooked");
  await expect(page.getByLabel("Jasmine white rice measured")).toHaveValue("raw");
  await expect(page.getByLabel("Extra personal rules")).toHaveValue("no butter on toast");
  await expect(page.getByLabel("Primary AI provider")).toHaveValue("openrouter");
  await expect(page.getByLabel("OpenCode Go model")).toHaveValue("settings-primary-model");
  await expect(page.getByLabel("OpenRouter model")).toHaveValue("settings-fallback-model");
  await expect(page.getByText(/settings-fallback-model/)).toBeVisible();
  const bodyText = await page.locator("body").innerText();
  expect(bodyText).not.toMatch(/test-key-|sk-[A-Za-z0-9_-]{16,}/);

  // Restore default food preferences so shared dev-server store stays clean.
  await page.getByLabel("Meat & vegetables measured").selectOption("raw");
  await page.getByLabel("Jasmine white rice measured").selectOption("cooked");
  await page.getByLabel("Extra personal rules").fill("");
  await page.getByRole("button", { name: "Save settings", exact: true }).click();
});

test("AC-14/AC-15/AC-20/P2-T7: Correct with AI previews the diff, Cancel preserves the entry, Confirm updates it in place", async ({
  page,
}) => {
  await signIn(page);

  // Seed a standalone entry through the real manual form.
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("correction demo meal");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("650");
  await manual.getByLabel("Protein (g)", { exact: true }).fill("50");
  await manual.getByLabel("Carbs (g)", { exact: true }).fill("70");
  await manual.getByLabel("Fat (g)", { exact: true }).fill("12");
  await manual.getByLabel("Grams (optional)", { exact: true }).fill("350");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByText("correction demo meal")).toBeVisible();

  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/correct", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await fulfillJson(route, {
      originalEntryId: "server-resolved",
      item: {
        name: "correction demo meal, brown rice",
        kcal: 480,
        proteinG: 42,
        carbsG: 55,
        fatG: 8,
        grams: 280,
        quantity: null,
        unit: null,
        assumptionNote: "corrected: 100g brown rice and half the oil, per the user",
      },
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await correctButtonFor(page, "correction demo meal").click();
  await page.getByLabel("Correction instruction").fill("actually it was 100g brown rice and half the oil");
  await page.getByRole("button", { name: "Correct", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/480/);
  await expect(preview).toContainText(/170/);
  await expect(preview).toContainText("corrected: 100g brown rice and half the oil, per the user");
  expect(typeof bodies[0]?.entryId).toBe("string");
  expect((bodies[0]?.entryId as string).length).toBeGreaterThan(0);
  expect(bodies[0]?.correctionText).toBe("actually it was 100g brown rice and half the oil");

  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByText(/650 kcal/)).toBeVisible();
  await expect(page.getByText("correction demo meal, brown rice")).toHaveCount(0);

  await correctButtonFor(page, "correction demo meal").click();
  await page.getByLabel("Correction instruction").fill("actually it was 100g brown rice and half the oil");
  await page.getByRole("button", { name: "Correct", exact: true }).click();
  await expect(previewSection(page)).toBeVisible();
  await page.getByRole("button", { name: "Confirm & Save" }).click();

  await expect(page.getByText("correction demo meal, brown rice")).toBeVisible();
  await expect(page.getByText(/480 kcal/)).toBeVisible();
  await expect(page.getByText("corrected: 100g brown rice and half the oil, per the user")).toBeVisible();
  await expect(page.getByText("correction demo meal", { exact: true })).toHaveCount(0);

  // Inline scale input and inline Edit form must reflect the updated entry, not stale pre-correction state (AC-18).
  const correctedCard = page
    .locator("div.card")
    .filter({ has: page.getByText("correction demo meal, brown rice", { exact: true }) });
  await expect(correctedCard.getByLabel("New grams for correction demo meal, brown rice")).toHaveValue("280");
  await correctedCard.getByRole("button", { name: "Edit", exact: true }).click();
  await expect(correctedCard.getByLabel("Name", { exact: true })).toHaveValue("correction demo meal, brown rice");
  await expect(correctedCard.getByLabel("Calories kcal", { exact: true })).toHaveValue("480");
  await expect(correctedCard.getByLabel("Grams", { exact: true })).toHaveValue("280");
  await correctedCard.getByRole("button", { name: "Cancel", exact: true }).click();
});

test("AC-34/P2-T7: correction provider failure preserves the correction prompt and Retry then previews", async ({ page }) => {
  await signIn(page);
  const manual = page.locator("#manual-entry");
  await manual.getByLabel("Name", { exact: true }).fill("correction retry meal");
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill("300");
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(page.getByText("correction retry meal")).toBeVisible();

  let attempts = 0;
  await page.route("**/api/ai/correct", async (route) => {
    attempts += 1;
    if (attempts === 1) {
      await fulfillJson(
        route,
        { error: "Mock correction provider unavailable. Please retry.", code: "AI_PROVIDER_FAILED", partialManual: {} },
        502
      );
      return;
    }
    await fulfillJson(route, {
      originalEntryId: "server-resolved",
      item: {
        name: "correction retry meal, corrected",
        kcal: 260,
        proteinG: 20,
        carbsG: 30,
        fatG: 8,
        grams: null,
        quantity: null,
        unit: null,
        assumptionNote: "corrected per user instruction",
      },
      searchStatus: "ai-only",
      providerUsed: "openrouter",
      fallbackUsed: true,
    });
  });

  await correctButtonFor(page, "correction retry meal").click();
  await page.getByLabel("Correction instruction").fill("actually it was half the oil");
  await page.getByRole("button", { name: "Correct", exact: true }).click();
  await expect(page.getByText("Mock correction provider unavailable. Please retry.")).toBeVisible();
  await expect(page.getByLabel("Correction instruction")).toHaveValue("actually it was half the oil");

  await page.getByRole("button", { name: "Retry" }).click();
  await expect(previewSection(page)).toBeVisible();
  await expect(page.getByLabel("Preview item 1 name")).toHaveValue("correction retry meal, corrected");
});
