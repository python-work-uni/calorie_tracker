import { test, expect } from "@playwright/test";
import type { Page, Route } from "@playwright/test";

// Phase 3 e2e (P3-T2, P3-T4, P3-T5, P3-T6, P3-T7, P3-T8). Dev fallback passcode "changeme".
// Mocking strategy (see TASKS.md "Phase 3 acceptance tests"):
// - Server-route contracts (401 auth, 400 U5 validation, 502 no-save) hit the real
//   dev server with zero live provider keys configured.
// - UI flows mock POST /api/ai/photo, /api/barcode/lookup, /api/ai/transcribe, and
//   /api/ai/estimate at the browser boundary via page.route (plus stubbed MediaRecorder
//   for in-app voice), while Confirm & Save and Save to Favorites/Pantry run the real
//   Server Actions against the in-memory store.

const TINY_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aK4cAAAAASUVORK5CYII=",
  "base64",
);

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Passcode").fill("changeme");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/");
  await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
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

function previewSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Preview & Confirm" }),
  });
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

test("AC-2/P3-T2/P3-T4/P3-T5: unauthenticated and bogus-cookie requests to photo, barcode, and transcribe routes return 401 UNAUTHORIZED", async ({
  request,
}) => {
  const routes: Array<[string, Record<string, unknown>]> = [
    [
      "/api/ai/photo",
      {
        mode: "label",
        gramsEaten: 50,
        photos: [{ mimeType: "image/png", dataBase64: TINY_PNG.toString("base64"), sizeBytes: TINY_PNG.length }],
      },
    ],
    ["/api/barcode/lookup", { barcode: "9300652011005" }],
    [
      "/api/ai/transcribe",
      {
        audioBase64: Buffer.from("fake").toString("base64"),
        mimeType: "audio/webm",
        sizeBytes: 4,
        durationSeconds: 2,
      },
    ],
  ];

  for (const [url, data] of routes) {
    const noCookie = await request.post(url, { data });
    expect(noCookie.status(), `${url} without cookie must return 401`).toBe(401);
    const noCookieBody = (await noCookie.json()) as { code?: unknown };
    expect(noCookieBody.code).toBe("UNAUTHORIZED");

    const bogusCookie = await request.post(url, {
      data,
      headers: { Cookie: "session=bogus-phase3-token" },
    });
    expect(bogusCookie.status(), `${url} with bogus cookie must return 401`).toBe(401);
  }
});

test("AC-34/U5/P3-T2/P3-T4/P3-T5: authenticated Phase 3 routes reject over-limit payloads with 400 and fail cleanly with 502 and zero saved entries", async ({
  page,
}) => {
  await signIn(page);
  const cookie = await sessionCookieHeader(page);
  const api = page.context().request;

  const tinyPhoto = {
    mimeType: "image/png",
    dataBase64: TINY_PNG.toString("base64"),
    sizeBytes: TINY_PNG.length,
  };

  // Over U5 4-photo cap -> 400 VALIDATION_ERROR.
  const tooManyPhotos = await api.post("/api/ai/photo", {
    data: { mode: "meal", photos: [tinyPhoto, tinyPhoto, tinyPhoto, tinyPhoto, tinyPhoto] },
    headers: { Cookie: cookie },
  });
  expect(tooManyPhotos.status()).toBe(400);
  expect(((await tooManyPhotos.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // Decoded photo bytes over U5 1 MB cap with spoofed small sizeBytes -> 400 VALIDATION_ERROR.
  const oversizedPhoto = await api.post("/api/ai/photo", {
    data: {
      mode: "meal",
      photos: [
        {
          mimeType: "image/jpeg",
          dataBase64: Buffer.alloc(1_100_000, 1).toString("base64"),
          sizeBytes: 100,
        },
      ],
    },
    headers: { Cookie: cookie },
  });
  expect(oversizedPhoto.status()).toBe(400);
  expect(((await oversizedPhoto.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // Valid photo request with zero provider keys -> 502 AI_PROVIDER_FAILED, saves nothing.
  const failedPhoto = await api.post("/api/ai/photo", {
    data: { mode: "meal", photos: [tinyPhoto], note: "ghostphotoprobe" },
    headers: { Cookie: cookie },
  });
  expect(failedPhoto.status()).toBe(502);
  expect(((await failedPhoto.json()) as { code?: unknown }).code).toBe("AI_PROVIDER_FAILED");

  // Invalid barcode -> 400 VALIDATION_ERROR.
  const badBarcode = await api.post("/api/barcode/lookup", {
    data: { barcode: "not-a-barcode" },
    headers: { Cookie: cookie },
  });
  expect(badBarcode.status()).toBe(400);
  expect(((await badBarcode.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // Over U5 60s duration -> 400 VALIDATION_ERROR.
  const tooLongAudio = await api.post("/api/ai/transcribe", {
    data: {
      audioBase64: Buffer.from("fake").toString("base64"),
      mimeType: "audio/webm",
      sizeBytes: 4,
      durationSeconds: 61,
    },
    headers: { Cookie: cookie },
  });
  expect(tooLongAudio.status()).toBe(400);
  expect(((await tooLongAudio.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // Decoded audio bytes over U5 3.5 MB cap with spoofed small sizeBytes -> 400 VALIDATION_ERROR.
  const oversizedAudio = await api.post("/api/ai/transcribe", {
    data: {
      audioBase64: Buffer.alloc(3_700_000, 2).toString("base64"),
      mimeType: "audio/webm",
      sizeBytes: 100,
      durationSeconds: 5,
    },
    headers: { Cookie: cookie },
  });
  expect(oversizedAudio.status()).toBe(400);
  expect(((await oversizedAudio.json()) as { code?: unknown }).code).toBe("VALIDATION_ERROR");

  // Valid audio request with zero OpenRouter key -> 502 TRANSCRIPTION_FAILED, saves nothing.
  const failedAudio = await api.post("/api/ai/transcribe", {
    data: {
      audioBase64: Buffer.from("fake").toString("base64"),
      mimeType: "audio/webm",
      sizeBytes: 4,
      durationSeconds: 3,
    },
    headers: { Cookie: cookie },
  });
  expect(failedAudio.status()).toBe(502);
  expect(((await failedAudio.json()) as { code?: unknown }).code).toBe("TRANSCRIPTION_FAILED");

  await page.reload();
  await expect(page.getByText("ghostphotoprobe")).toHaveCount(0);
});

test("AC-8/AC-11/AC-14/AC-15/AC-22/AC-23/P3-T6: nutrition-label photo converts kJ->kcal + grams, Cancel saves nothing, Save to Favorites/Pantry and Confirm & Save work", async ({
  page,
}) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/photo", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await fulfillJson(route, {
      mode: "label",
      items: [
        {
          name: "YoPRO Yoghurt label probe",
          kcal: 200,
          proteinG: 15,
          carbsG: 6,
          fatG: 0.4,
          grams: 160,
          quantity: null,
          unit: null,
          assumptionNote: "Australian nutrition panel converted kJ / 4.184 to kcal for 160g",
        },
      ],
      flaggedFields: [],
      hasMissingRequiredValues: false,
      pantryCandidate: {
        name: "YoPRO Yoghurt label probe",
        brand: "Danone",
        barcode: null,
        kcalPer100g: 125,
        proteinPer100g: 9.4,
        carbsPer100g: 3.75,
        fatPer100g: 0.25,
        defaultServingGrams: 160,
        assumptionNote: "Australian nutrition panel per 100g",
      },
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const photoBtn = page.getByRole("button", { name: "Photo", exact: true });
  await expect(photoBtn).toBeEnabled();
  await photoBtn.click();

  const panel = photoSection(page);
  await expect(panel).toBeVisible();
  await panel.getByRole("button", { name: "Nutrition label" }).click();
  await panel.getByLabel("Add photos").setInputFiles({
    name: "label.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await panel.getByLabel("Grams eaten").fill("160");
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(page.getByLabel("Preview item 1 name")).toHaveValue("YoPRO Yoghurt label probe");
  await expect(page.getByLabel("Preview item 1 calories (kcal)")).toHaveValue("200");
  await expect(preview).toContainText("kJ / 4.184");
  expect(bodies[0]?.mode).toBe("label");
  expect(bodies[0]?.gramsEaten).toBe(160);

  // Cancel saves nothing (AC-14).
  await preview.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(preview).toBeHidden();
  await expect(page.getByText("YoPRO Yoghurt label probe")).toHaveCount(0);

  // Re-analyze -> Save to Favorites/Pantry + Confirm & Save (AC-11, AC-22).
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "Save to Favorites/Pantry" }).click();
  await expect(preview).toContainText(/saved to (favorites|pantry)/i);
  await preview.getByRole("button", { name: "Confirm & Save" }).click();

  await expect(page.getByText("YoPRO Yoghurt label probe")).toBeVisible();
  await expect(page.getByText(/200 kcal · P 15g/)).toBeVisible();
});

test("AC-11/AC-14/AC-15/AC-17/AC-24/P3-T6: multi-photo + text note saves a grouped card with subtotal on a backdated day", async ({
  page,
}) => {
  const bodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/photo", async (route) => {
    bodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await fulfillJson(route, {
      mode: "meal",
      items: [
        {
          name: "photo steak probe",
          kcal: 420,
          proteinG: 48,
          carbsG: 0,
          fatG: 24,
          grams: 220,
          quantity: null,
          unit: null,
          assumptionNote: "estimated grilled rump steak from meal photo",
        },
        {
          name: "photo mash probe",
          kcal: 210,
          proteinG: 4,
          carbsG: 34,
          fatG: 6,
          grams: 180,
          quantity: null,
          unit: null,
          assumptionNote: "estimated mashed potato with butter from side photo",
        },
      ],
      flaggedFields: [],
      hasMissingRequiredValues: false,
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: /Prev/ }).click();

  const photoBtn = page.getByRole("button", { name: "Photo", exact: true });
  await expect(photoBtn).toBeEnabled();
  await photoBtn.click();

  const panel = photoSection(page);
  await panel.getByRole("button", { name: "Meal photo(s)" }).click();
  await panel.getByLabel("Add photos").setInputFiles([
    { name: "plate1.png", mimeType: "image/png", buffer: TINY_PNG },
    { name: "plate2.png", mimeType: "image/png", buffer: TINY_PNG },
  ]);
  await panel.getByLabel("Photo note (optional)").fill("ate all the steak and mash");
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/630 kcal/);
  expect(bodies[0]?.mode).toBe("meal");
  expect((bodies[0]?.photos as unknown[])?.length).toBe(2);
  expect(bodies[0]?.note).toBe("ate all the steak and mash");

  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText("photo steak probe")).toBeVisible();
  await expect(page.getByText("photo mash probe")).toBeVisible();
  await expect(page.getByText(/630 kcal · P/)).toBeVisible();

  // Confirm it saved to the backdated date, not today (AC-24).
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(page.getByText("photo steak probe")).toHaveCount(0);
});

test("AC-11/AC-34/P3-T6: unreadable label field is flagged and blocks Confirm until filled (with Retake), and photo failure offers Retry and Enter manually", async ({
  page,
}) => {
  let mode: "unreadable" | "fail" | "recover" = "unreadable";
  await page.route("**/api/ai/photo", async (route) => {
    if (mode === "unreadable") {
      await fulfillJson(route, {
        mode: "label",
        items: [
          {
            name: "blurry bar probe",
            kcal: 190,
            proteinG: null,
            carbsG: 20,
            fatG: 7,
            grams: 50,
            quantity: null,
            unit: null,
            assumptionNote: "protein row unreadable due to glare",
          },
        ],
        flaggedFields: ["proteinG"],
        hasMissingRequiredValues: true,
        providerUsed: "opencode_go",
        fallbackUsed: false,
      });
      return;
    }
    if (mode === "fail") {
      await fulfillJson(
        route,
        {
          error: "Mock vision provider unavailable. Photos kept — please retry.",
          code: "AI_PROVIDER_FAILED",
          partialManual: { name: "failed photo snack", grams: 80 },
        },
        502,
      );
      return;
    }
    await fulfillJson(route, {
      mode: "label",
      items: [
        {
          name: "recovered photo snack",
          kcal: 240,
          proteinG: 12,
          carbsG: 28,
          fatG: 8,
          grams: 80,
          quantity: null,
          unit: null,
          assumptionNote: "recovered on retry",
        },
      ],
      flaggedFields: [],
      hasMissingRequiredValues: false,
      providerUsed: "openrouter",
      fallbackUsed: true,
    });
  });

  await signIn(page);
  const photoBtn = page.getByRole("button", { name: "Photo", exact: true });
  await expect(photoBtn).toBeEnabled();
  await photoBtn.click();

  const panel = photoSection(page);
  await panel.getByRole("button", { name: "Nutrition label" }).click();
  await panel.getByLabel("Add photos").setInputFiles({
    name: "blurry.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await panel.getByLabel("Grams eaten").fill("50");
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(preview).toContainText(/protein/i);
  await expect(preview.getByRole("button", { name: "Retake photo" })).toBeVisible();
  await expect(page.getByLabel("Preview item 1 protein (g)")).toHaveValue("");

  // Confirm & Save must be blocked while the missing/unreadable field is empty (AC-34).
  const confirmBtn = preview.getByRole("button", { name: "Confirm & Save" });
  const isDisabled = await confirmBtn.isDisabled();
  if (!isDisabled) {
    await confirmBtn.click();
    await expect(page.getByText("blurry bar probe", { exact: true })).toHaveCount(0);
    await expect(preview).toBeVisible();
  } else {
    await expect(confirmBtn).toBeDisabled();
  }

  // Supplying the missing value manually unblocks Confirm & Save.
  await page.getByLabel("Preview item 1 protein (g)").fill("18");
  await expect(confirmBtn).toBeEnabled();
  await confirmBtn.click();
  await expect(page.getByText("blurry bar probe")).toBeVisible();
  await expect(page.getByText(/190 kcal · P 18g/)).toBeVisible();

  // Failure path: preserves input, offers Retry (succeeds) and Enter manually (prefills without saving).
  mode = "fail";
  await panel.getByLabel("Grams eaten").fill("80");
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();
  await expect(page.getByText("Mock vision provider unavailable. Photos kept — please retry.")).toBeVisible();
  await expect(panel.getByLabel("Grams eaten")).toHaveValue("80");

  await page.getByRole("button", { name: "Enter manually" }).click();
  const manual = page.locator("#manual-entry");
  await expect(manual.getByLabel("Name", { exact: true })).toHaveValue("failed photo snack");
  await expect(manual.getByLabel("Grams (optional)", { exact: true })).toHaveValue("80");
  await expect(page.getByText("failed photo snack", { exact: true })).toHaveCount(0);

  mode = "recover";
  await page.getByRole("button", { name: "Retry" }).click();
  await expect(previewSection(page)).toBeVisible();
  await expect(page.getByLabel("Preview item 1 name")).toHaveValue("recovered photo snack");
});

test("AC-11/AC-22/AC-34/P3-T6: unreadable label kcal blocks Save to Favorites/Pantry until filled manually, then saves corrected values", async ({
  page,
}) => {
  await page.route("**/api/ai/photo", async (route) => {
    await fulfillJson(route, {
      mode: "label",
      items: [
        {
          name: "unreadable pantry probe",
          kcal: null,
          proteinG: 5,
          carbsG: 10,
          fatG: 2,
          grams: 50,
          quantity: null,
          unit: null,
          assumptionNote: "calories row unreadable on label",
        },
      ],
      flaggedFields: ["kcal"],
      hasMissingRequiredValues: true,
      pantryCandidate: {
        name: "unreadable pantry probe",
        brand: "Probe Foods",
        barcode: null,
        kcalPer100g: null,
        proteinPer100g: 10,
        carbsPer100g: 20,
        fatPer100g: 4,
        defaultServingGrams: 100,
        assumptionNote: "calories row unreadable on label",
      },
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: "Photo", exact: true }).click();
  const panel = photoSection(page);
  await panel.getByRole("button", { name: "Nutrition label" }).click();
  await panel.getByLabel("Add photos").setInputFiles({
    name: "unreadable.png",
    mimeType: "image/png",
    buffer: TINY_PNG,
  });
  await panel.getByLabel("Grams eaten").fill("50");
  await panel.getByRole("button", { name: "Analyze photo", exact: true }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(page.getByLabel("Preview item 1 calories (kcal)")).toHaveValue("");
  const savePantry = preview.getByRole("button", { name: "Save to Favorites/Pantry" });
  await expect(savePantry).toBeDisabled();

  await page.getByLabel("Preview item 1 calories (kcal)").fill("125");
  await expect(savePantry).toBeEnabled();
  await savePantry.click();
  await expect(preview).toContainText(/saved to (favorites|pantry)/i);
});

test("AC-12/P3-T7: Barcode scanner starts a live camera video stream and keeps manual/upload fallbacks", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: async (constraints: unknown) => {
          (window as unknown as Record<string, unknown>).__barcodeConstraints = constraints;
          return new MediaStream();
        },
      },
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: "Barcode", exact: true }).click();
  const scanner = barcodeSection(page);
  await scanner.getByRole("button", { name: "Start camera scan" }).click();

  const preview = scanner.locator('video[aria-label="Barcode camera preview"]');
  await expect(preview).toBeVisible();
  const constraints = (await page.evaluate(
    () => (window as unknown as Record<string, unknown>).__barcodeConstraints,
  )) as { video?: unknown; audio?: unknown } | undefined;
  expect(constraints?.video).toBeTruthy();
  expect(constraints?.audio).toBe(false);

  await scanner.getByRole("button", { name: "Stop camera" }).click();
  await expect(preview).toBeHidden();
  await expect(scanner.getByLabel("Barcode number")).toBeAttached();
  await expect(scanner.getByLabel("Upload barcode image")).toBeAttached();
});

test("AC-8/AC-12/AC-14/AC-15/AC-22/AC-23/AC-24/AC-33/P3-T7: Barcode manual entry supports OFF & Tavily hits -> per-100g -> grams -> Preview & Confirm + Pantry on backdated day", async ({
  page,
}) => {
  await page.route("**/api/barcode/lookup", async (route) => {
    const req = route.request().postDataJSON() as { barcode?: string };
    if (req.barcode === "9300652011005") {
      await fulfillJson(route, {
        found: true,
        source: "open_food_facts",
        barcode: "9300652011005",
        product: {
          name: "Weet-Bix barcode probe",
          brand: "Sanitarium",
          barcode: "9300652011005",
          kcalPer100g: 356,
          proteinPer100g: 12.4,
          carbsPer100g: 67,
          fatPer100g: 1.4,
          defaultServingGrams: 30,
          assumptionNote: "Open Food Facts barcode 9300652011005 (kJ / 4.184)",
        },
        suggestLabelPhoto: false,
      });
      return;
    }
    await fulfillJson(route, {
      found: true,
      source: "tavily",
      barcode: req.barcode,
      product: {
        name: "Coles Tavily bar probe",
        brand: "Coles",
        barcode: req.barcode,
        kcalPer100g: 400,
        proteinPer100g: 30,
        carbsPer100g: 25,
        fatPer100g: 10,
        defaultServingGrams: 50,
        assumptionNote: "Tavily web search fallback for AU barcode",
      },
      suggestLabelPhoto: false,
    });
  });

  await signIn(page);
  await page.getByRole("button", { name: /Prev/ }).click();

  const barcodeBtn = page.getByRole("button", { name: "Barcode", exact: true });
  await expect(barcodeBtn).toBeEnabled();
  await barcodeBtn.click();

  const scanner = barcodeSection(page);
  await expect(scanner).toBeVisible();
  await expect(scanner.getByLabel("Upload barcode image")).toBeAttached();

  // OFF hit -> per-100g -> grams -> Save to Favorites/Pantry -> Preview & Confirm -> backdated save.
  await scanner.getByLabel("Barcode number").fill("9300652011005");
  await scanner.getByRole("button", { name: "Look up barcode" }).click();
  await expect(scanner).toContainText("Weet-Bix barcode probe");
  await expect(scanner).toContainText(/356/);
  await expect(scanner).toContainText(/100g/i);
  await scanner.getByLabel("Grams eaten").fill("50");
  await scanner.getByRole("button", { name: "Continue to Preview" }).click();

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await expect(page.getByLabel("Preview item 1 calories (kcal)")).toHaveValue("178");
  await preview.getByRole("button", { name: "Save to Favorites/Pantry" }).click();
  await expect(preview).toContainText(/saved to (favorites|pantry)/i);
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText("Weet-Bix barcode probe")).toBeVisible();

  // Tavily fallback hit shows source-attributed note in Preview.
  await scanner.getByLabel("Barcode number").fill("9310012345678");
  await scanner.getByRole("button", { name: "Look up barcode" }).click();
  await expect(scanner).toContainText(/Tavily/i);
  await scanner.getByLabel("Grams eaten").fill("50");
  await scanner.getByRole("button", { name: "Continue to Preview" }).click();
  await expect(previewSection(page)).toContainText("Tavily web search fallback");
  await previewSection(page).getByRole("button", { name: "Cancel", exact: true }).click();

  // Backdated entry should not appear on today.
  await page.getByRole("button", { name: /Next/ }).click();
  await expect(page.getByText("Weet-Bix barcode probe")).toHaveCount(0);
});

test("AC-12/AC-34/P3-T7: Barcode double miss prompts to photograph the nutrition label and switches directly to Label Photo mode", async ({
  page,
}) => {
  await page.route("**/api/barcode/lookup", async (route) => {
    await fulfillJson(route, {
      found: false,
      source: "none",
      barcode: "9300999888777",
      product: null,
      suggestLabelPhoto: true,
      message: "Barcode not found in Open Food Facts or web search. Photograph the nutrition label instead.",
    });
  });

  await signIn(page);
  const barcodeBtn = page.getByRole("button", { name: "Barcode", exact: true });
  await expect(barcodeBtn).toBeEnabled();
  await barcodeBtn.click();

  const scanner = barcodeSection(page);
  await scanner.getByLabel("Barcode number").fill("9300999888777");
  await scanner.getByRole("button", { name: "Look up barcode" }).click();

  await expect(scanner).toContainText(/Photograph the nutrition label/i);
  await expect(scanner.getByRole("button", { name: "Enter manually" })).toBeVisible();
  await scanner.getByRole("button", { name: "Photograph nutrition label" }).click();

  const panel = photoSection(page);
  await expect(panel).toBeVisible();
  await expect(panel.getByLabel("Grams eaten")).toBeVisible();
});

test("AC-8/AC-13/AC-14/P3-T8: Voice capture records in-app, populates editable Meal description, and flows through Estimate -> Preview & Confirm", async ({
  page,
}) => {
  await stubMediaRecorder(page);

  await page.route("**/api/ai/transcribe", async (route) => {
    await fulfillJson(route, {
      transcript: "200g chicken breast and jasmine rice",
      model: "xiaomi/mimo-v2.6-flash",
      retried: false,
    });
  });

  const estimateBodies: Array<Record<string, unknown>> = [];
  await page.route("**/api/ai/estimate", async (route) => {
    estimateBodies.push(route.request().postDataJSON() as Record<string, unknown>);
    await fulfillJson(route, {
      items: [
        {
          name: "voice chicken probe",
          kcal: 250,
          proteinG: 46,
          carbsG: 0,
          fatG: 5,
          grams: 200,
          quantity: null,
          unit: null,
          assumptionNote: "estimated from edited voice transcript",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const voiceBtn = page.getByRole("button", { name: "Voice", exact: true });
  await expect(voiceBtn).toBeEnabled();
  await voiceBtn.click();

  await page.getByRole("button", { name: "Stop recording" }).click();
  const mealBox = page.getByLabel("Meal description");
  await expect(mealBox).toHaveValue("200g chicken breast and jasmine rice");

  // User edits transcript before estimation (AC-13).
  await mealBox.fill("200g chicken breast only");
  await page.getByRole("button", { name: "Estimate", exact: true }).click();
  expect(estimateBodies[0]?.text).toBe("200g chicken breast only");

  const preview = previewSection(page);
  await expect(preview).toBeVisible();
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(page.getByText("voice chicken probe")).toBeVisible();
});

test("AC-13/AC-34/P3-T8: Voice transcription failure retains recording for Retry transcription while manual typing stays available", async ({
  page,
}) => {
  await stubMediaRecorder(page);

  let attempts = 0;
  await page.route("**/api/ai/transcribe", async (route) => {
    attempts += 1;
    if (attempts === 1) {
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
    await fulfillJson(route, {
      transcript: "retried flat white",
      model: "xiaomi/mimo-v2.6-flash",
      retried: true,
    });
  });

  await signIn(page);
  const voiceBtn = page.getByRole("button", { name: "Voice", exact: true });
  await expect(voiceBtn).toBeEnabled();
  await voiceBtn.click();
  await page.getByRole("button", { name: "Stop recording" }).click();

  await expect(
    page.getByText("Transcription unavailable right now. Your recording was kept — retry or type manually."),
  ).toBeVisible();

  // Manual typing into Meal description remains usable while recording is retained (AC-13/AC-34).
  const mealBox = page.getByLabel("Meal description");
  await mealBox.fill("manual fallback typing works");
  await expect(mealBox).toHaveValue("manual fallback typing works");

  await page.getByRole("button", { name: "Retry transcription" }).click();
  await expect(mealBox).toHaveValue("retried flat white");
  expect(attempts).toBe(2);
});
