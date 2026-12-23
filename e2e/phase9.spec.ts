import { test, expect } from "@playwright/test";
import type { Locator, Page, Route } from "@playwright/test";

// Phase 9 e2e (P9-T1, P9-T2).
// Covers:
// - P9-AC-1: today's entries section directly after the calorie hero/macros;
//   History & Trends, TDEE calculator and Settings collapsed by default as
//   accessible aria-expanded/aria-controls disclosures with keyboard operation
//   and full functions restored when expanded; reduced pre-entry height.
// - P9-AC-2: fixed bottom composer hierarchy (Manual secondary link, Estimate
//   primary, Photo/Barcode/Voice consistent secondary controls) in one
//   non-wrapping row at 360 and 412px with >=44px targets, no overflow, no
//   wrapped Voice line, and main padding clearing the composer.
// - P9-AC-3: 7/30-day window and Label/Meal-photo segmented pill groups with
//   aria-pressed/keyboard semantics and visible selected styling in light,
//   dark and system-dark (AMOLED) themes.
// - P9-AC-4: brief new-entry highlight + "added" live announcement for manual
//   add, Confirm and Re-log; distinguishable optimistic pending rows;
//   reduced-motion handling; Undo toast above the fixed composer at 360/412.
// - P9-AC-5: accessible names, 44px touch targets, no horizontal overflow at
//   360/412 across default, expanded and open-panel states; visible
//   :focus-visible rings; keyboard order covering the main logging flow;
//   busy/error/added announcements and no positive tabindex.
// - P9-AC-6: Preview & Confirm, correction, favorites, undo, export, history,
//   TDEE and settings flows remain functional in collapsed/expanded layouts.
// Contracts assumed: see TASKS.md "Phase 9 acceptance contract (2026-12-24)".
// Dev fallback passcode "changeme"; provider routes mocked at the browser
// boundary; server actions run against the real in-memory store.

const VIEWPORT = { width: 412, height: 915 };
const SMALL_VIEWPORT = { width: 360, height: 800 };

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

function entriesSection(page: Page) {
  return page.locator('section[aria-label="Entries for the day"]');
}

function manualSection(page: Page) {
  return page.locator("#manual-entry");
}

function composer(page: Page) {
  return page.locator(".composer");
}

function disclosureButton(page: Page, key: "history" | "tdee" | "settings") {
  const re =
    key === "history" ? /History & Trends/i : key === "tdee" ? /TDEE calculator/i : /Settings/i;
  return page.locator("button[aria-expanded]").filter({ hasText: re }).first();
}

async function expandIfCollapsed(page: Page, key: "history" | "tdee" | "settings") {
  const btn = disclosureButton(page, key);
  if ((await btn.count()) > 0) {
    const expanded = await btn.getAttribute("aria-expanded");
    if (expanded === "false") await btn.click();
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  }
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

function correctionSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Correct with AI" }),
  });
}

function favoritesSection(page: Page) {
  return page.locator("section", {
    has: page.getByRole("heading", { name: "Favorites & Recent" }),
  });
}

function entryCards(page: Page, name: string) {
  return entriesSection(page)
    .locator(".card")
    .filter({ has: page.getByText(name, { exact: true }) });
}

function entryCard(page: Page, name: string) {
  return entryCards(page, name).last();
}

function announceRegion(page: Page) {
  return page.locator('[aria-live="polite"]').first();
}

function parseRgb(color: string): [number, number, number, number] {
  const m = /rgba?\(([^)]+)\)/.exec(color);
  if (!m) return [0, 0, 0, 0];
  const parts = m[1].split(",").map((part) => parseFloat(part.trim()));
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0, parts[3] ?? 1];
}

function luminance([r, g, b]: number[]): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function contrastRatio(a: string, b: string): number {
  const la = luminance(parseRgb(a));
  const lb = luminance(parseRgb(b));
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return (hi + 0.05) / (lo + 0.05);
}

async function applyThemeContext(page: Page, theme: "light" | "dark" | "amoled") {
  if (theme === "light" || theme === "dark") {
    await page.emulateMedia({ colorScheme: "light" });
    await page.evaluate((t) => {
      document.documentElement.dataset.theme = t;
    }, theme);
  } else {
    // System dark / AMOLED true-black context (no explicit data-theme).
    await page.emulateMedia({ colorScheme: "dark" });
    await page.evaluate(() => {
      delete document.documentElement.dataset.theme;
    });
  }
}

async function isNewEntryMarker(card: Locator): Promise<boolean> {
  return await card.evaluate((el) => {
    const html = el as HTMLElement;
    return (
      html.getAttribute("data-entry-new") === "true" ||
      html.classList.contains("entry-new") ||
      html.getAttribute("data-new") === "true" ||
      html.getAttribute("data-added") === "true"
    );
  });
}

async function waitForNewEntryMarker(card: Locator, timeout = 1800) {
  await expect
    .poll(() => isNewEntryMarker(card), {
      message:
        'newly added/re-logged/confirmed entry card must briefly carry data-entry-new="true" / .entry-new (P9-AC-4)',
      timeout,
    })
    .toBe(true);
}

async function waitForMarkerCleared(card: Locator, timeout = 6000) {
  await expect
    .poll(() => isNewEntryMarker(card), {
      message: "new-entry highlight must clear after a brief interval (P9-AC-4)",
      timeout,
    })
    .toBe(false);
}

async function visualStyle(locator: Locator) {
  return await locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      bg: s.backgroundColor,
      border: s.borderColor,
      borderStyle: s.borderStyle,
      shadow: s.boxShadow,
      outline: `${s.outlineColor} ${s.outlineStyle} ${s.outlineWidth}`,
      opacity: s.opacity,
      animationName: s.animationName,
      animationDuration: s.animationDuration,
      transitionDuration: s.transitionDuration,
    };
  });
}

function hasStaticHighlightCue(
  style: Awaited<ReturnType<typeof visualStyle>>,
  baseline: Awaited<ReturnType<typeof visualStyle>>,
): boolean {
  return (
    style.bg !== baseline.bg ||
    style.border !== baseline.border ||
    style.shadow !== baseline.shadow ||
    style.outline !== baseline.outline
  );
}

async function installActionDelay(
  page: Page,
  delayMs: number,
  counter: { count: number },
): Promise<(route: Route) => Promise<void>> {
  const handler = async (route: Route) => {
    const req = route.request();
    const headers = req.headers();
    let isAction = false;
    if (req.method() === "POST") {
      if (headers["next-action"] !== undefined) isAction = true;
      else {
        try {
          isAction = new URL(req.url()).pathname === "/";
        } catch {
          isAction = false;
        }
      }
    }
    if (isAction) {
      counter.count += 1;
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      await route.continue();
      return;
    }
    await route.fallback();
  };
  await page.route("**/*", handler);
  return handler;
}

async function seedManualEntry(page: Page, name: string, kcal: string) {
  const manual = manualSection(page);
  await manual.getByLabel("Name", { exact: true }).fill(name);
  await manual.getByLabel("Calories (kcal)", { exact: true }).fill(kcal);
  await manual.getByRole("button", { name: "Add entry" }).click();
  await expect(entriesSection(page).getByText(name, { exact: true }).first()).toBeVisible();
}

function segmentedState(locator: Locator) {
  return locator.evaluate((el) => {
    const s = getComputedStyle(el);
    return {
      pressed: el.getAttribute("aria-pressed"),
      selected: el.getAttribute("aria-selected"),
      checked: el.getAttribute("aria-checked"),
      bg: s.backgroundColor,
      color: s.color,
      border: s.borderColor,
      fontWeight: s.fontWeight,
    };
  });
}

async function assertSelectedPillVisible(
  selected: Locator,
  unselected: Locator,
  label: string,
) {
  const sel = await segmentedState(selected);
  const unsel = await segmentedState(unselected);
  expect(sel.bg, `${label}: selected pill must have a filled background`).not.toBe(unsel.bg);
  expect(parseRgb(sel.bg)[3], `${label}: selected pill background must not be transparent`).toBeGreaterThan(0);
  expect(
    contrastRatio(sel.bg, unsel.bg),
    `${label}: selected pill fill must be visibly distinct from the unselected pill (${sel.bg} vs ${unsel.bg})`,
  ).toBeGreaterThanOrEqual(1.5);
  expect(
    contrastRatio(sel.color, sel.bg),
    `${label}: selected pill text must contrast with its fill (${sel.color} on ${sel.bg})`,
  ).toBeGreaterThanOrEqual(3);
}

async function segmentGroupFor(page: Page, names: [string, string]) {
  const group = page
    .locator('[role="group"]')
    .filter({ has: page.getByRole("button", { name: names[0], exact: true }) })
    .filter({ has: page.getByRole("button", { name: names[1], exact: true }) });
  await expect(
    group,
    `segmented controls "${names[0]}" / "${names[1]}" must be wrapped in a role=group .segmented-group (P9-AC-3)`,
  ).toHaveCount(1, { timeout: 2000 });
  const info = await group.evaluate((el) => {
    const labelledBy = el.getAttribute("aria-labelledby");
    const labelledText = labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
      : "";
    return {
      label: (el.getAttribute("aria-label") ?? labelledText).trim(),
      cls: el.className,
    };
  });
  expect(info.label.length, `segmented group "${names[0]}" must expose an accessible label`).toBeGreaterThan(0);
  expect(info.cls, `segmented group "${names[0]}" must use .segmented-group`).toMatch(/\bsegmented-group\b/);
  return group;
}

async function assertPillKeyboardToggle(group: Locator, first: Locator, second: Locator) {
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "false");
  await second.focus();
  await test.step("keyboard selects second pill", async () => {
    await group.page().keyboard.press("Space");
  });
  await expect(second).toHaveAttribute("aria-pressed", "true");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await first.focus();
  await group.page().keyboard.press("Enter");
  await expect(first).toHaveAttribute("aria-pressed", "true");
  await expect(second).toHaveAttribute("aria-pressed", "false");
}

// ---------------------------------------------------------------------------

test("P9-AC-1/P9-T1: entries appear directly after the calorie hero; History & Trends, TDEE calculator and Settings are collapsed accessible disclosures with keyboard operation", async ({
  page,
}) => {
  await signIn(page);
  const entries = entriesSection(page);
  await expect(
    entries,
    'day entries region (section[aria-label="Entries for the day"]) must be rendered',
  ).toBeVisible({ timeout: 3000 });

  const layout = await page.evaluate(() => {
    const entriesEl = document.querySelector('section[aria-label="Entries for the day"]');
    if (!entriesEl) return { error: "missing entries section" };
    const sections = Array.from(document.querySelectorAll("main section"));
    const hero = sections.find(
      (s) =>
        !s.querySelector("section") &&
        /\/\s*[\d,]+\s*kcal/.test(s.textContent ?? "") &&
        /Protein/.test(s.textContent ?? ""),
    );
    if (!hero) return { error: "missing calorie hero/macros section" };
    const follows = (a: Element, b: Element) =>
      !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    const heroBeforeEntries = follows(hero, entriesEl);

    const forbiddenTags = new Set([
      "SECTION",
      "H1",
      "H2",
      "H3",
      "H4",
      "FORM",
      "BUTTON",
      "A",
      "INPUT",
      "SELECT",
      "TEXTAREA",
      "NAV",
    ]);
    const between: string[] = [];
    for (const el of Array.from(document.querySelectorAll("main *"))) {
      if (el === hero || el === entriesEl) continue;
      if (hero.contains(el) || entriesEl.contains(el)) continue;
      if (follows(hero, el) && follows(el, entriesEl)) {
        if (forbiddenTags.has(el.tagName)) {
          between.push(
            `${el.tagName}:${(el.textContent ?? el.getAttribute("aria-label") ?? "")
              .replace(/\s+/g, " ")
              .trim()
              .slice(0, 40)}`,
          );
        }
      }
    }

    const entriesRectEl = entriesEl.getBoundingClientRect();
    const manual = document.querySelector("#manual-entry");
    const secByHeading = (re: RegExp) =>
      Array.from(document.querySelectorAll("main section")).find((s) =>
        re.test(s.querySelector("h2,h3")?.textContent ?? ""),
      );
    const history = secByHeading(/History & Trends/i);
    const tdee = secByHeading(/TDEE calculator/i);
    const settings = secByHeading(/^Settings$/i);
    const favoritesTrigger = Array.from(document.querySelectorAll("button")).find((b) =>
      /Favorites & Recent/i.test(b.textContent ?? ""),
    );

    return {
      heroBeforeEntries,
      between,
      entriesTop: entriesRectEl.top,
      entriesBottom: entriesRectEl.bottom,
      viewportHeight: window.innerHeight,
      entriesBeforeManual: manual ? follows(entriesEl, manual) : false,
      entriesBeforeFavorites: favoritesTrigger ? follows(entriesEl, favoritesTrigger) : false,
      entriesBeforeHistory: history ? follows(entriesEl, history) : false,
      entriesBeforeTdee: tdee ? follows(entriesEl, tdee) : false,
      entriesBeforeSettings: settings ? follows(entriesEl, settings) : false,
    };
  });

  expect(layout.error, `layout probe failed: ${JSON.stringify(layout)}`).toBeUndefined();
  expect(layout.heroBeforeEntries, "today's entries must follow the calorie hero/macros summary (P9-AC-1)").toBe(true);
  expect(
    layout.between,
    `no section/heading/form/control may appear between the hero/macros and today's entries (P9-AC-1); found ${JSON.stringify(layout.between)}`,
  ).toEqual([]);
  expect(
    layout.entriesTop,
    "today's entries section must be visible in the first phone viewport right below the hero (P9-AC-1)",
  ).toBeLessThan(550);
  expect(layout.entriesTop).toBeGreaterThanOrEqual(0);
  expect(layout.entriesBottom).toBeGreaterThan(0);
  expect(layout.entriesBeforeManual, "today's entries must precede the Manual entry panel (P9-AC-1)").toBe(true);
  expect(layout.entriesBeforeFavorites, "today's entries must precede the Favorites & Recent trigger (P9-AC-1)").toBe(true);
  expect(layout.entriesBeforeHistory, "today's entries must precede History & Trends (P9-AC-1)").toBe(true);
  expect(layout.entriesBeforeTdee, "today's entries must precede the TDEE calculator (P9-AC-1)").toBe(true);
  expect(layout.entriesBeforeSettings, "today's entries must precede Settings (P9-AC-1)").toBe(true);

  // Three advanced sections are collapsed accessible disclosures by default.
  const keys: Array<"history" | "tdee" | "settings"> = ["history", "tdee", "settings"];
  const labels = {
    history: "History & Trends",
    tdee: "TDEE calculator",
    settings: "Settings",
  } as const;
  const controlsIds: Record<string, string> = {};
  for (const key of keys) {
    const btn = disclosureButton(page, key);
    expect(
      await btn.count(),
      `${labels[key]} must have an accessible disclosure button with aria-expanded (P9-AC-1)`,
    ).toBe(1);
    await expect(btn).toHaveAttribute("aria-expanded", "false");
    const controlsId = await btn.getAttribute("aria-controls");
    expect(controlsId, `${labels[key]} disclosure must point at its panel with aria-controls (P9-AC-1)`).toBeTruthy();
    controlsIds[key] = controlsId as string;
    const panel = await page.evaluate((id) => {
      const el = document.getElementById(id);
      if (!el) return { exists: false };
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        exists: true,
        hiddenAttr: el.hasAttribute("hidden") || !!el.closest("[hidden]"),
        display: cs.display,
        visibility: cs.visibility,
        width: rect.width,
        height: rect.height,
        clientRects: el.getClientRects().length,
      };
    }, controlsId as string);
    expect(panel.exists, `${labels[key]} aria-controls target #${controlsId} must exist in the DOM (P9-AC-1)`).toBe(true);
    expect(
      panel.hiddenAttr || panel.display === "none" || panel.visibility === "hidden" || panel.clientRects === 0 || (panel.width === 0 && panel.height === 0),
      `${labels[key]} controlled panel must be hidden while collapsed (P9-AC-1)`,
    ).toBe(true);
  }

  // Collapsed content is not visible.
  await expect(page.getByRole("img", { name: "Calorie trend chart" }), "History & Trends chart must be hidden while collapsed (P9-AC-1)").toBeHidden({ timeout: 1500 });
  await expect(page.getByRole("button", { name: "Calculate" }), "TDEE calculator controls must be hidden while collapsed (P9-AC-1)").toBeHidden({ timeout: 1500 });
  await expect(page.getByLabel("Theme"), "Settings controls must be hidden while collapsed (P9-AC-1)").toBeHidden({ timeout: 1500 });

  const collapsedHeight = await page.evaluate(() => document.documentElement.scrollHeight);

  // Keyboard operation: Enter opens History & Trends and restores chart.
  const historyBtn = disclosureButton(page, "history");
  await historyBtn.focus();
  await page.keyboard.press("Enter");
  await expect(historyBtn).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("img", { name: "Calorie trend chart" })).toBeVisible({ timeout: 2000 });

  // Space opens TDEE calculator and Calculate works.
  const tdeeBtn = disclosureButton(page, "tdee");
  await tdeeBtn.focus();
  await page.keyboard.press("Space");
  await expect(tdeeBtn).toHaveAttribute("aria-expanded", "true");
  const calculate = page.getByRole("button", { name: "Calculate" });
  await expect(calculate).toBeVisible();
  await calculate.click();
  await expect(page.getByText(/BMR 1780 kcal/)).toBeVisible();

  // Enter opens Settings and restores food defaults/theme controls.
  const settingsBtn = disclosureButton(page, "settings");
  await settingsBtn.focus();
  await page.keyboard.press("Enter");
  await expect(settingsBtn).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("heading", { name: "My Food Defaults" })).toBeVisible();
  await expect(page.getByLabel("Theme")).toBeVisible();

  const expandedHeight = await page.evaluate(() => document.documentElement.scrollHeight);
  expect(
    expandedHeight,
    `collapsed default page (${collapsedHeight}px) must be shorter than fully expanded (${expandedHeight}px) (P9-AC-1)`,
  ).toBeGreaterThan(collapsedHeight + 100);

  // Toggling collapsed again hides the panel.
  await historyBtn.focus();
  await page.keyboard.press("Space");
  await expect(historyBtn).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("img", { name: "Calorie trend chart" })).toBeHidden({ timeout: 1500 });

  for (const id of Object.values(controlsIds)) {
    expect(id.length).toBeGreaterThan(0);
  }
});

test("P9-AC-2/P9-T1: bottom bar keeps Manual secondary, Estimate primary and Photo/Barcode/Voice secondary in one non-wrapping row at 360 and 412px with >=44px targets and no overflow", async ({
  page,
}) => {
  await signIn(page);
  const sizes = [SMALL_VIEWPORT, VIEWPORT];

  for (const vp of sizes) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(150);

    const bar = composer(page);
    await expect(bar, "fixed bottom .composer must exist (P9-AC-2)").toHaveCount(1);
    await expect(bar).toBeVisible();

    const row = bar.locator(".composer-actions");
    expect(
      await row.count(),
      "bottom composer must render a .composer-actions row (P9-AC-2)",
    ).toBe(1);
    await expect(row).toBeVisible();

    const manual = bar.getByRole("link", { name: "Manual", exact: true });
    const estimate = bar.getByRole("button", { name: "Estimate", exact: true });
    const photo = bar.getByRole("button", { name: "Photo", exact: true });
    const barcode = bar.getByRole("button", { name: "Barcode", exact: true });
    const voice = bar.getByRole("button", { name: "Voice", exact: true });

    const controls: Array<[string, Locator]> = [
      ["Manual", manual],
      ["Estimate", estimate],
      ["Photo", photo],
      ["Barcode", barcode],
      ["Voice", voice],
    ];

    for (const [name, loc] of controls) {
      await expect(loc, `${name} control must be visible in the bottom composer (${vp.width}px)`).toBeVisible();
      const inRow = await loc.evaluate((el) => !!el.closest(".composer-actions"));
      expect(inRow, `${name} must be inside the .composer-actions row (P9-AC-2)`).toBe(true);
    }

    // Hierarchy and consistent styling.
    const manualClass = (await manual.getAttribute("class")) ?? "";
    const estimateClass = (await estimate.getAttribute("class")) ?? "";
    const photoClass = ((await photo.getAttribute("class")) ?? "").split(/\s+/).sort().join(" ");
    const barcodeClass = ((await barcode.getAttribute("class")) ?? "").split(/\s+/).sort().join(" ");
    const voiceClass = ((await voice.getAttribute("class")) ?? "").split(/\s+/).sort().join(" ");
    expect(manualClass, "Manual must be a secondary (pill/link) control (.btn.btn-secondary) (P9-AC-2)").toMatch(/\bbtn\b/);
    expect(manualClass, "Manual must remain a .btn-secondary link (P9-AC-2)").toMatch(/\bbtn-secondary\b/);
    expect(await manual.getAttribute("href"), "Manual must remain a link to #manual-entry (P9-AC-2)").toBe("#manual-entry");
    expect(estimateClass, "Estimate must remain the primary action (.btn-primary) (P9-AC-2)").toMatch(/\bbtn-primary\b/);
    for (const [name, cls] of [
      ["Photo", photoClass],
      ["Barcode", barcodeClass],
      ["Voice", voiceClass],
    ] as const) {
      expect(cls, `${name} must be a consistent secondary control (.btn.btn-secondary) (P9-AC-2)`).toMatch(/\bbtn\b/);
      expect(cls, `${name} must use .btn-secondary (P9-AC-2)`).toMatch(/\bbtn-secondary\b/);
    }
    expect(photoClass, "Photo/Barcode/Voice must share consistent secondary control classes (P9-AC-2)").toBe(voiceClass);
    expect(barcodeClass, "Photo/Barcode/Voice must share consistent secondary control classes (P9-AC-2)").toBe(voiceClass);

    // Force web search remains in the bottom composer.
    await expect(
      bar.getByLabel("Force web search"),
      "Force web search toggle must remain available in the bottom composer (AC-8/P9-AC-2)",
    ).toBeVisible();

    const boxes = [];
    for (const [name, loc] of controls) {
      const box = await loc.boundingBox();
      expect(box, `${name} must have a bounding box at ${vp.width}px (P9-AC-2)`).not.toBeNull();
      boxes.push({ name, box: box! });
    }
    for (const { name, box } of boxes) {
      expect(box.width, `${name} touch target width must be >=44px at ${vp.width}px (P9-AC-2)`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${name} touch target height must be >=44px at ${vp.width}px (P9-AC-2)`).toBeGreaterThanOrEqual(44);
      expect(box.x, `${name} must not overflow the left edge at ${vp.width}px (P9-AC-2)`).toBeGreaterThanOrEqual(-0.5);
      expect(box.x + box.width, `${name} must not overflow the right edge at ${vp.width}px (P9-AC-2)`).toBeLessThanOrEqual(vp.width + 0.5);
      expect(box.y, `${name} must stay inside the viewport top (P9-AC-2)`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${name} must stay inside the viewport bottom (P9-AC-2)`).toBeLessThanOrEqual(vp.height + 0.5);
    }

    // One horizontal row: all centers aligned and left-to-right order.
    const centers = boxes.map(({ box }) => box.y + box.height / 2);
    const maxCenter = Math.max(...centers);
    const minCenter = Math.min(...centers);
    expect(
      maxCenter - minCenter,
      `Manual, Estimate, Photo, Barcode and Voice must sit on one non-wrapping row at ${vp.width}px (center spread ${maxCenter - minCenter}px) (P9-AC-2)`,
    ).toBeLessThanOrEqual(4);
    for (let i = 1; i < boxes.length; i += 1) {
      expect(
        boxes[i].box.x,
        `${boxes[i].name} must sit to the right of ${boxes[i - 1].name} at ${vp.width}px (P9-AC-2)`,
      ).toBeGreaterThan(boxes[i - 1].box.x);
    }
    const voiceBox = boxes.find((b) => b.name === "Voice")!.box;
    const photoBox = boxes.find((b) => b.name === "Photo")!.box;
    expect(
      Math.abs(voiceBox.y - photoBox.y),
      `Voice must no longer wrap onto its own line at ${vp.width}px (P9-AC-2)`,
    ).toBeLessThanOrEqual(4);

    const rowStyle = await row.evaluate((el) => {
      const s = getComputedStyle(el);
      return { flexWrap: s.flexWrap, display: s.display };
    });
    expect(rowStyle.display, ".composer-actions must be flex (P9-AC-2)").toMatch(/flex/);
    expect(rowStyle.flexWrap, ".composer-actions must not wrap at phone widths (P9-AC-2)").toBe("nowrap");
    for (const [name, loc] of controls) {
      const whiteSpace = await loc.evaluate((el) => getComputedStyle(el).whiteSpace);
      expect(whiteSpace, `${name} label must not wrap internally (P9-AC-2)`).toBe("nowrap");
    }

    const metrics = await page.evaluate(() => {
      const barEl = document.querySelector(".composer");
      const main = document.querySelector("main");
      const barRect = barEl?.getBoundingClientRect();
      return {
        composerPosition: barEl ? getComputedStyle(barEl).position : null,
        composerHeight: barRect ? barRect.height : 0,
        mainPaddingBottom: main ? parseFloat(getComputedStyle(main).paddingBottom) : 0,
        overflow: {
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        },
      };
    });
    expect(metrics.composerPosition, "bottom composer must stay fixed (P9-AC-2)").toBe("fixed");
    expect(
      metrics.overflow.scrollWidth,
      `page must not overflow horizontally at ${vp.width}px (P9-AC-2)`,
    ).toBeLessThanOrEqual(metrics.overflow.innerWidth + 1);
    expect(
      metrics.mainPaddingBottom,
      `main bottom padding (${metrics.mainPaddingBottom}px) must account for composer height (${metrics.composerHeight}px) + spacing at ${vp.width}px (P9-AC-2)`,
    ).toBeGreaterThanOrEqual(metrics.composerHeight + 12 - 0.5);
  }
});

test("P9-AC-3/P9-T2: 7/30-day window and Label/Meal-photo controls are filled segmented pill groups with aria-pressed/keyboard semantics visible in light, dark and AMOLED themes", async ({
  page,
}) => {
  await signIn(page);
  await expandIfCollapsed(page, "history");

  const historyGroup = await segmentGroupFor(page, ["7 days", "30 days"]);
  const btn7 = historyGroup.getByRole("button", { name: "7 days", exact: true });
  const btn30 = historyGroup.getByRole("button", { name: "30 days", exact: true });
  await assertPillKeyboardToggle(historyGroup, btn7, btn30);

  // Restore 7 days as selected before theme checks.
  await btn7.click();
  await expect(btn7).toHaveAttribute("aria-pressed", "true");

  for (const theme of ["light", "dark", "amoled"] as const) {
    await applyThemeContext(page, theme);
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    if (theme === "light") {
      expect(luminance(parseRgb(bodyBg)), "light theme must render a light body background").toBeGreaterThan(0.5);
    } else {
      expect(
        luminance(parseRgb(bodyBg)),
        `${theme === "amoled" ? "AMOLED/system-dark" : "dark"} theme must render a dark/true-black body background (${bodyBg})`,
      ).toBeLessThan(0.1);
    }
    await assertSelectedPillVisible(btn7, btn30, `7/30-day segmented pills (${theme})`);
    // Also verify the unselected/selected flip is visible when 30 days is chosen.
    await btn30.click();
    await assertSelectedPillVisible(btn30, btn7, `30/7-day segmented pills (${theme})`);
    await btn7.click();
  }

  // Photo mode segmented group.
  await applyThemeContext(page, "light");
  await composer(page).getByRole("button", { name: "Photo", exact: true }).click();
  const photoPanel = photoSection(page);
  await expect(photoPanel).toBeVisible();
  const photoGroup = await segmentGroupFor(page, ["Nutrition label", "Meal photo(s)"]);
  const labelBtn = photoGroup.getByRole("button", { name: "Nutrition label", exact: true });
  const mealBtn = photoGroup.getByRole("button", { name: "Meal photo(s)", exact: true });

  await assertPillKeyboardToggle(photoGroup, labelBtn, mealBtn);
  // Toggle back to Nutrition label via keyboard and verify selected fill.
  await labelBtn.focus();
  await page.keyboard.press("Space");
  await expect(labelBtn).toHaveAttribute("aria-pressed", "true");
  await mealBtn.click();
  await expect(mealBtn).toHaveAttribute("aria-pressed", "true");

  for (const theme of ["light", "dark", "amoled"] as const) {
    await applyThemeContext(page, theme);
    await assertSelectedPillVisible(mealBtn, labelBtn, `Label/Meal-photo segmented pills (${theme})`);
  }
  await applyThemeContext(page, "light");
  await photoPanel.getByRole("button", { name: "Close photo panel" }).click();
  await expect(photoPanel).toBeHidden();
});

test("P9-AC-5/P9-T2: accessible names, >=44px touch targets and no horizontal overflow at 360/412 across default, expanded and open-panel states", async ({
  page,
}) => {
  let previewName = "p9 a11y preview probe";
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: previewName,
          kcal: 160,
          proteinG: 12,
          carbsG: 14,
          fatG: 6,
          grams: 120,
          quantity: null,
          unit: null,
          assumptionNote: "p9 a11y preview probe",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);

  const collectViolations = () =>
    page.evaluate(() => {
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
        if (
          htmlEl.tagName === "INPUT" &&
          ["submit", "button", "reset"].includes(input.type)
        ) {
          const value = (htmlEl.getAttribute("value") ?? input.value ?? "").trim();
          if (value) return value;
          const title = (htmlEl.getAttribute("title") ?? "").trim();
          if (title) return title;
        }
        // Deliberately do NOT accept placeholder as an accessible name.
        return "";
      };

      const missingNames: Array<Record<string, unknown>> = [];
      const touchViolations: Array<Record<string, unknown>> = [];
      for (const el of Array.from(document.querySelectorAll(selector))) {
        const htmlEl = el as HTMLElement;
        if (!isVisible(htmlEl)) continue;
        const name = accessibleName(htmlEl);
        if (!name) {
          missingNames.push({
            tag: htmlEl.tagName.toLowerCase(),
            type: htmlEl.getAttribute("type"),
            placeholder: htmlEl.getAttribute("placeholder"),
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

  const expectState = async (label: string) => {
    const result = await collectViolations();
    expect(
      result.missingNames,
      `${label}: every interactive control must have an accessible name (label/aria-label/aria-labelledby/text) (P9-AC-5); violations: ${JSON.stringify(result.missingNames)}`,
    ).toEqual([]);
    expect(
      result.touchViolations,
      `${label}: every interactive control must have an effective >=44x44px touch target (P9-AC-5); violations: ${JSON.stringify(result.touchViolations)}`,
    ).toEqual([]);
    expect(
      result.overflow.scrollWidth,
      `${label}: page must not overflow horizontally (P9-AC-5)`,
    ).toBeLessThanOrEqual(result.overflow.innerWidth + 1);
  };

  for (const vp of [VIEWPORT, SMALL_VIEWPORT]) {
    await page.setViewportSize(vp);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Calorie Tracker" })).toBeVisible();
    await page.waitForTimeout(100);

    await expectState(`${vp.width}px default dashboard`);

    for (const key of ["history", "tdee", "settings"] as const) {
      await expandIfCollapsed(page, key);
    }
    await expectState(`${vp.width}px expanded History/TDEE/Settings`);

    await page.getByRole("button", { name: "Favorites & Recent" }).click();
    await expect(favoritesSection(page)).toBeVisible();
    await expectState(`${vp.width}px Favorites & Recent panel`);
    await page.getByRole("button", { name: "Favorites & Recent" }).click();

    await composer(page).getByRole("button", { name: "Photo", exact: true }).click();
    await expect(photoSection(page)).toBeVisible();
    await expectState(`${vp.width}px Photo panel`);
    await photoSection(page).getByRole("button", { name: "Close photo panel" }).click();

    await composer(page).getByRole("button", { name: "Barcode", exact: true }).click();
    await expect(barcodeSection(page)).toBeVisible();
    await expectState(`${vp.width}px Barcode panel`);
    await barcodeSection(page).getByRole("button", { name: "Close barcode panel" }).click();

    const name = `p9 a11y ${vp.width}`;
    await seedManualEntry(page, name, "180");
    await expectState(`${vp.width}px day entry actions`);

    const card = entryCard(page, name);
    await card.getByRole("button", { name: "Edit" }).click();
    await expectState(`${vp.width}px entry edit form`);
    await card.getByRole("button", { name: "Cancel" }).click();

    previewName = `p9 a11y preview ${vp.width}`;
    await page.getByLabel("Meal description").fill(`p9 a11y preview meal ${vp.width}`);
    await composer(page).getByRole("button", { name: "Estimate", exact: true }).click();
    const preview = previewSection(page);
    await expect(preview).toBeVisible({ timeout: 3000 });
    await expectState(`${vp.width}px Preview & Confirm panel`);
    await preview.getByRole("button", { name: "Cancel", exact: true }).click();

    await card.getByRole("button", { name: "Correct with AI" }).click();
    const correction = correctionSection(page);
    await expect(correction).toBeVisible();
    await expectState(`${vp.width}px Correct with AI panel`);
    await correction.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("P9-AC-5/P9-T2: :focus-visible rings on keyboard focus, natural keyboard order covering the main logging flow, and busy/error/added announcements", async ({
  page,
}) => {
  let actionDelay: ((route: Route) => Promise<void>) | null = null;
  try {
    await signIn(page);

    // P9-AC-5: no positive tabindex in the rendered dashboard.
    const positiveTabindex = await page.evaluate(() =>
      Array.from(document.querySelectorAll("[tabindex]"))
        .map((el) => Number(el.getAttribute("tabindex")))
        .filter((value) => Number.isFinite(value) && value > 0),
    );
    expect(positiveTabindex, "dashboard must not use positive tabindex values (P9-AC-5)").toEqual([]);

    // Fill the meal description so Estimate is enabled and tabbable.
    await page.getByLabel("Meal description").fill("p9 keyboard meal");
    await page.evaluate(() => {
      (document.activeElement as HTMLElement | null)?.blur();
      window.scrollTo(0, 0);
    });

    const seen: Array<{ key: string; id: string; tag: string }> = [];
    const ringViolations: Array<Record<string, unknown>> = [];
    let firstKey = "";
    for (let i = 0; i < 180; i += 1) {
      await page.keyboard.press("Tab");
      const info = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        let label = (el.getAttribute("aria-label") ?? "").trim();
        if (!label && el.id) {
          const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
          if (l && (l.textContent ?? "").trim()) label = (l.textContent ?? "").trim();
        }
        if (!label) {
          const wrap = el.closest("label");
          if (wrap && (wrap.textContent ?? "").trim()) label = (wrap.textContent ?? "").trim();
        }
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        const id = label || text || el.getAttribute("placeholder") || el.getAttribute("name") || el.id || el.tagName;
        const s = getComputedStyle(el);
        const outlineOk =
          s.outlineStyle !== "none" && parseFloat(s.outlineWidth || "0") >= 2;
        const shadowOk =
          !!s.boxShadow && s.boxShadow !== "none" && s.boxShadow.trim() !== "";
        return {
          key: `${el.tagName.toLowerCase()}|${id.slice(0, 80)}`,
          id,
          tag: el.tagName.toLowerCase(),
          type: el.getAttribute("type") ?? "",
          ringOk: outlineOk || shadowOk,
          outlineStyle: s.outlineStyle,
          outlineWidth: s.outlineWidth,
          boxShadow: s.boxShadow,
        };
      });
      if (!info) continue;
      if (i > 5 && info.key === firstKey) break;
      if (!firstKey) firstKey = info.key;
      if (!seen.some((entry) => entry.key === info.key)) {
        seen.push({ key: info.key, id: info.id, tag: info.tag });
      }
      if (!info.ringOk && !ringViolations.some((v) => v.key === info.key)) {
        ringViolations.push({
          key: info.key,
          tag: info.tag,
          type: info.type,
          id: info.id.slice(0, 40),
          outline: `${info.outlineStyle} ${info.outlineWidth}`,
          shadow: info.boxShadow,
        });
      }
    }

    const hasSeen = (pattern: RegExp) => seen.some((entry) => pattern.test(entry.id.trim()));
    const required: Array<[RegExp, string]> = [
      [/History & Trends/i, "History & Trends disclosure trigger"],
      [/TDEE calculator/i, "TDEE calculator disclosure trigger"],
      [/^Settings\b/i, "Settings disclosure trigger"],
      [/Meal description/i, "Meal description textbox"],
      [/^Estimate$/i, "Estimate button"],
      [/^Manual$/i, "Manual secondary link"],
      [/^Photo$/i, "Photo button"],
      [/^Barcode$/i, "Barcode button"],
      [/^Voice$/i, "Voice button"],
      [/^Name\b/i, "Manual entry Name input"],
      [/Add entry/i, "Add entry button"],
    ];
    const seenSummary = seen.map((entry) => `${entry.tag}:${entry.id.slice(0, 40)}`).join(" | ");
    for (const [pattern, description] of required) {
      expect(
        hasSeen(pattern),
        `keyboard Tab order must reach the ${description} without a focus trap (P9-AC-5); seen: ${seenSummary}`,
      ).toBe(true);
    }

    expect(
      ringViolations,
      `every keyboard-focused interactive control must draw a visible :focus-visible ring (outline >=2px or box-shadow) (P9-AC-5); violations: ${JSON.stringify(ringViolations)}`,
    ).toEqual([]);

    // Busy/error/status announcements (P9-AC-5).
    await page.route("**/api/ai/estimate", async (route) => {
      await fulfillJson(
        route,
        { error: "p9 a11y error probe", code: "AI_PROVIDER_FAILED" },
        502,
      );
    });
    const announcer = announceRegion(page);
    await page.getByLabel("Meal description").fill("p9 a11y error meal");
    await composer(page).getByRole("button", { name: "Estimate", exact: true }).click();
    await expect(page.getByRole("alert").filter({ hasText: "p9 a11y error probe" })).toBeVisible();
    await expect(
      announcer,
      "aria-live status must announce the error outcome (P9-AC-5)",
    ).toContainText(/fail|error|could not|unable|try again/i);
    await expect(
      page.getByLabel("Meal description"),
      "error must preserve the meal description input (P9-AC-5)",
    ).toHaveValue("p9 a11y error meal");

    // Manual Add busy + added announcement (delayed server action).
    const manual = manualSection(page);
    await manual.getByLabel("Name", { exact: true }).fill("p9 a11y busy probe");
    await manual.getByLabel("Calories (kcal)", { exact: true }).fill("110");
    const counter = { count: 0 };
    actionDelay = await installActionDelay(page, 650, counter);
    const addBtn = manual.getByRole("button", { name: /^(Add entry|Adding)/ });
    await addBtn.click();
    await expect(addBtn, "Add entry must be disabled while in flight (P9-AC-5)").toBeDisabled();
    await expect(addBtn, 'Add entry must expose aria-busy="true" while in flight (P9-AC-5)').toHaveAttribute("aria-busy", "true");
    await expect(
      announcer,
      "polite live region must announce the in-flight add/busy state (P9-AC-5)",
    ).toContainText(/adding|saving/i, { timeout: 600 });
    await expect(entriesSection(page).getByText("p9 a11y busy probe", { exact: true })).toBeVisible({ timeout: 4000 });
    await expect(
      announcer,
      'manual entry save must be announced as "added" (P9-AC-4/P9-AC-5)',
    ).toContainText(/added/i, { timeout: 2000 });
  } finally {
    if (actionDelay) await page.unroute("**/*", actionDelay).catch(() => undefined);
  }
});

test("P9-AC-4/P9-T2: newly added, confirmed and re-logged entries receive a brief highlight and added announcement; pending rows are distinguishable; reduced motion is respected", async ({
  page,
}) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "p9 a4 confirm probe",
          kcal: 240,
          proteinG: 18,
          carbsG: 20,
          fatG: 8,
          grams: 150,
          quantity: null,
          unit: null,
          assumptionNote: "p9 a4 confirm probe",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);
  const announcer = announceRegion(page);
  const dayList = entriesSection(page);

  // Baseline entry: wait for its highlight to clear, then measure normal style.
  await seedManualEntry(page, "p9 a4 baseline", "90");
  const baselineCard = entryCard(page, "p9 a4 baseline");
  await waitForMarkerCleared(baselineCard, 6000);
  const normalStyle = await visualStyle(baselineCard);

  // 1) Manual add: brief highlight + "added" announcement.
  await seedManualEntry(page, "p9 a4 manual", "120");
  const manualCard = entryCard(page, "p9 a4 manual");
  await waitForNewEntryMarker(manualCard);
  await expect(
    announcer,
    'manual add must be announced as "added" in the polite live region (P9-AC-4)',
  ).toContainText(/added/i, { timeout: 2000 });
  const manualHighlight = await visualStyle(manualCard);
  expect(
    manualHighlight.animationName !== "none" || hasStaticHighlightCue(manualHighlight, normalStyle),
    `new entry must be visibly highlighted (animation or background/border/box-shadow/outline distinct from a normal entry) (P9-AC-4); normal=${JSON.stringify(normalStyle)} highlighted=${JSON.stringify(manualHighlight)}`,
  ).toBe(true);
  await waitForMarkerCleared(manualCard, 6000);

  // 2) Confirm & Save from Preview & Confirm: highlight + "added" announcement.
  await page.getByLabel("Meal description").fill("p9 a4 confirm meal");
  await composer(page).getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible({ timeout: 3000 });
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(dayList.getByText("p9 a4 confirm probe", { exact: true })).toBeVisible({ timeout: 4000 });
  const confirmCard = entryCard(page, "p9 a4 confirm probe");
  await waitForNewEntryMarker(confirmCard);
  await expect(
    announcer,
    'confirmed AI entry must be announced as "added" (P9-AC-4)',
  ).toContainText(/added/i, { timeout: 2000 });

  // 3) Re-log with delayed server action: pending row distinguishable, then
  // canonical row highlighted + announced as added.
  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const favPanel = favoritesSection(page);
  await expect(favPanel).toBeVisible();
  const favRow = favPanel
    .locator("li")
    .filter({ has: page.getByText("p9 a4 baseline", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: /^(Re-log|Re-logging)/ }) })
    .first();
  await expect(favRow).toBeVisible({ timeout: 3000 });

  const counter = { count: 0 };
  const actionDelay = await installActionDelay(page, 700, counter);
  try {
    await favRow.getByRole("button", { name: /^(Re-log|Re-logging)/ }).first().click();
    const pendingRow = dayList.locator('[data-pending="true"]').filter({ hasText: "p9 a4 baseline" }).first();
    await expect(pendingRow, "optimistic re-log must render a pending row immediately (P9-AC-4)").toBeVisible({ timeout: 1500 });
    await expect(pendingRow).toHaveAttribute("aria-busy", "true");
    const pendingInfo = await pendingRow.evaluate((el) => {
      const s = getComputedStyle(el);
      return {
        text: (el.textContent ?? "").replace(/\s+/g, " ").trim(),
        opacity: parseFloat(s.opacity),
        hasSpinner: !!el.querySelector('[data-spinner], .spinner, [role="progressbar"]'),
      };
    });
    expect(
      pendingInfo.opacity < 1 || pendingInfo.hasSpinner || /re-log|adding|saving/i.test(pendingInfo.text),
      `optimistic pending row must be distinguishable (dimmed/spinner/busy label) (P9-AC-4); got ${JSON.stringify(pendingInfo)}`,
    ).toBe(true);
    expect(pendingInfo.hasSpinner || /re-log|adding|saving/i.test(pendingInfo.text), "pending row must show a visible pending indicator (P9-AC-4)").toBe(true);

    await expect(dayList.getByText("p9 a4 baseline", { exact: true })).toHaveCount(2, { timeout: 4000 });
    const reloggedCard = entryCards(page, "p9 a4 baseline").last();
    await waitForNewEntryMarker(reloggedCard);
    await expect(
      announcer,
      're-logged entry must be announced as "added" (P9-AC-4)',
    ).toContainText(/added/i, { timeout: 2000 });
  } finally {
    await page.unroute("**/*", actionDelay).catch(() => undefined);
  }

  // 4) Reduced motion: highlight still present as static cue, no animation.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await seedManualEntry(page, "p9 a4 reduced", "60");
  const reducedCard = entryCard(page, "p9 a4 reduced");
  await waitForNewEntryMarker(reducedCard);
  const reducedStyle = await visualStyle(reducedCard);
  const normalCardStyle = await visualStyle(manualSection(page));
  const motionDisabled =
    reducedStyle.animationName === "none" ||
    reducedStyle.animationDuration
      .split(",")
      .every((part) => parseFloat(part.trim()) <= 0.01);
  const transitionsDisabled = reducedStyle.transitionDuration
    .split(",")
    .every((part) => parseFloat(part.trim()) <= 0.01);
  expect(
    motionDisabled && transitionsDisabled,
    `under prefers-reduced-motion the highlight must not animate (animation=${reducedStyle.animationName}/${reducedStyle.animationDuration}, transition=${reducedStyle.transitionDuration}) (P9-AC-4)`,
  ).toBe(true);
  expect(
    hasStaticHighlightCue(reducedStyle, normalCardStyle),
    `under prefers-reduced-motion the new entry must still have a static highlight cue (bg/border/box-shadow/outline) (P9-AC-4); normal=${JSON.stringify(normalCardStyle)} reduced=${JSON.stringify(reducedStyle)}`,
  ).toBe(true);
  await page.emulateMedia({ reducedMotion: "no-preference" });
});

test("P9-AC-4/P6-AC-6: Undo toast sits above the fixed composer without overlapping and stays clickable at 360 and 412px", async ({
  page,
}) => {
  await signIn(page);

  const toastGeometry = () =>
    page.evaluate(() => {
      const meal = Array.from(document.querySelectorAll("textarea")).find((t) =>
        (t.getAttribute("aria-label") || t.closest("label")?.textContent || "").includes("Meal description"),
      );
      let composerEl: Element | null = meal ?? null;
      while (composerEl && getComputedStyle(composerEl).position !== "fixed") {
        composerEl = composerEl.parentElement;
      }
      const toastEl = Array.from(document.querySelectorAll('[role="status"]')).find((el) =>
        (el.textContent ?? "").includes("Entry deleted."),
      );
      const rect = (el: Element | null) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
      };
      return {
        composer: rect(composerEl),
        toast: rect(toastEl ?? null),
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
      };
    });

  for (const vp of [VIEWPORT, SMALL_VIEWPORT]) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(100);
    const name = `p9 undo toast ${vp.width}`;
    await seedManualEntry(page, name, "140");
    const card = entryCard(page, name);
    await card.getByRole("button", { name: "Delete" }).click();
    const toast = page.locator('[role="status"]').filter({ hasText: "Entry deleted." }).first();
    await expect(toast).toBeVisible();
    const geometry = await toastGeometry();
    expect(geometry.composer, `fixed bottom composer must exist at ${vp.width}px`).toBeTruthy();
    expect(geometry.toast, `Undo toast must be visible at ${vp.width}px`).toBeTruthy();
    const c = geometry.composer!;
    const t = geometry.toast!;
    expect(
      t.bottom,
      `Undo toast must sit above the fixed composer without overlapping at ${vp.width}px (P9-AC-4); toast=${JSON.stringify(t)} composer=${JSON.stringify(c)}`,
    ).toBeLessThanOrEqual(c.top + 0.5);
    expect(t.top, `Undo toast must stay inside the viewport at ${vp.width}px`).toBeGreaterThanOrEqual(0);
    expect(t.left, `Undo toast must stay inside the viewport at ${vp.width}px`).toBeGreaterThanOrEqual(0);
    expect(t.right, `Undo toast must stay inside the viewport at ${vp.width}px`).toBeLessThanOrEqual(geometry.innerWidth);
    expect(t.bottom, `Undo toast must stay inside the viewport at ${vp.width}px`).toBeLessThanOrEqual(geometry.innerHeight);

    const undoBtn = toast.getByRole("button", { name: /^Undo/ });
    await undoBtn.click();
    await expect(toast).toBeHidden();
    await expect(entriesSection(page).getByText(name, { exact: true })).toBeVisible();
  }
});

test("P9-AC-6/P9-T1/T2: collapsed-layout daily flows remain functional (Preview & Confirm, correction, favorites re-log, undo)", async ({
  page,
}) => {
  await page.route("**/api/ai/estimate", async (route) => {
    await fulfillJson(route, {
      items: [
        {
          name: "p9 regression meal",
          kcal: 300,
          proteinG: 22,
          carbsG: 30,
          fatG: 10,
          grams: 200,
          quantity: null,
          unit: null,
          assumptionNote: "p9 regression meal note",
        },
      ],
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });
  await page.route("**/api/ai/correct", async (route) => {
    await fulfillJson(route, {
      item: {
        name: "p9 regression corrected",
        kcal: 220,
        proteinG: 18,
        carbsG: 20,
        fatG: 8,
        grams: 150,
        quantity: null,
        unit: null,
        assumptionNote: "p9 regression corrected half portion",
      },
      searchStatus: "ai-only",
      providerUsed: "opencode_go",
      fallbackUsed: false,
    });
  });

  await signIn(page);

  // Advanced panels are collapsed disclosures, and daily flows work while
  // they stay collapsed.
  for (const key of ["history", "tdee", "settings"] as const) {
    const btn = disclosureButton(page, key);
    expect(
      await btn.count(),
      `${key} disclosure trigger must exist (P9-AC-6)`,
    ).toBe(1);
    await expect(btn).toHaveAttribute("aria-expanded", "false");
  }

  // Preview & Confirm.
  await page.getByLabel("Meal description").fill("p9 regression meal");
  await composer(page).getByRole("button", { name: "Estimate", exact: true }).click();
  const preview = previewSection(page);
  await expect(preview).toBeVisible({ timeout: 3000 });
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  const dayList = entriesSection(page);
  await expect(dayList.getByText("p9 regression meal", { exact: true })).toBeVisible({ timeout: 4000 });

  // Correction.
  const mealCard = entryCard(page, "p9 regression meal");
  await mealCard.getByRole("button", { name: "Correct with AI" }).click();
  const correction = correctionSection(page);
  await expect(correction).toBeVisible();
  await correction.getByLabel("Correction instruction").fill("half portion");
  await correction.getByRole("button", { name: "Correct", exact: true }).click();
  await expect(preview).toBeVisible({ timeout: 3000 });
  await preview.getByRole("button", { name: "Confirm & Save" }).click();
  await expect(dayList.getByText("p9 regression corrected", { exact: true })).toBeVisible({ timeout: 4000 });

  // Favorites one-tap re-log.
  const correctedCard = entryCard(page, "p9 regression corrected");
  await correctedCard.getByRole("button", { name: "Save to Favorites" }).click();
  await expect(correctedCard.getByRole("button", { name: "Save to Favorites" })).toBeEnabled({ timeout: 6000 });
  await page.getByRole("button", { name: "Favorites & Recent" }).click();
  const favPanel = favoritesSection(page);
  await expect(favPanel).toBeVisible();
  const favRow = favPanel
    .locator("li")
    .filter({ has: page.getByText("p9 regression corrected", { exact: true }) })
    .filter({ has: page.getByRole("button", { name: /^(Re-log|Re-logging)/ }) })
    .first();
  await expect(favRow).toBeVisible({ timeout: 3000 });
  await favRow.getByRole("button", { name: /^(Re-log|Re-logging)/ }).first().click();
  await expect(dayList.getByText("p9 regression corrected", { exact: true })).toHaveCount(2, { timeout: 5000 });

  // Undo delete.
  const newestCard = entryCards(page, "p9 regression corrected").last();
  await newestCard.getByRole("button", { name: "Delete" }).click();
  const toast = page.locator('[role="status"]').filter({ hasText: "Entry deleted." }).first();
  await expect(toast).toBeVisible();
  await toast.getByRole("button", { name: /^Undo/ }).click();
  await expect(dayList.getByText("p9 regression corrected", { exact: true })).toHaveCount(2, { timeout: 4000 });

  // Advanced panels stayed collapsed during these flows.
  for (const key of ["history", "tdee", "settings"] as const) {
    await expect(disclosureButton(page, key)).toHaveAttribute("aria-expanded", "false");
  }
});

test("P9-AC-6/P9-T1/T2: expanded-layout flows remain functional (History & Trends charts/export, TDEE goal, Settings save)", async ({
  page,
}) => {
  await signIn(page);
  for (const key of ["history", "tdee", "settings"] as const) {
    const btn = disclosureButton(page, key);
    expect(await btn.count(), `${key} disclosure trigger must exist (P9-AC-6)`).toBe(1);
    await expandIfCollapsed(page, key);
    await expect(btn).toHaveAttribute("aria-expanded", "true");
  }

  // History & Trends: chart, 7/30-day toggle, CSV/JSON export.
  const trends = page.locator("section", {
    has: page.getByRole("heading", { name: "History & Trends" }),
  });
  await expect(trends).toBeVisible();
  await expect(trends.getByRole("img", { name: "Calorie trend chart" })).toBeVisible();
  await trends.getByRole("button", { name: "30 days", exact: true }).click();
  await expect(trends).toContainText(/30-day average/i);
  await trends.getByRole("button", { name: "7 days", exact: true }).click();
  await expect(trends).toContainText(/7-day average/i);

  const exportCsv = trends
    .getByRole("link", { name: "Export CSV" })
    .or(trends.getByRole("button", { name: "Export CSV" }));
  const exportJson = trends
    .getByRole("link", { name: "Export JSON" })
    .or(trends.getByRole("button", { name: "Export JSON" }));
  const [csvDownload] = await Promise.all([
    page.waitForEvent("download"),
    exportCsv.click(),
  ]);
  expect(csvDownload.suggestedFilename()).toMatch(/\.csv$/i);
  const [jsonDownload] = await Promise.all([
    page.waitForEvent("download"),
    exportJson.click(),
  ]);
  expect(jsonDownload.suggestedFilename()).toMatch(/\.json$/i);

  // TDEE calculator: compute and set daily goal.
  const tdee = page.locator("section", {
    has: page.getByRole("heading", { name: /TDEE calculator/ }),
  });
  await expect(tdee).toBeVisible();
  await tdee.getByRole("button", { name: "Calculate" }).click();
  await expect(page.getByText(/BMR 1780 kcal/)).toBeVisible();
  await expect(page.getByText(/Maintenance 2759 kcal\/day/)).toBeVisible();
  await tdee.getByRole("button", { name: "Set as my daily goal" }).first().click();
  await expect(page.getByText("Daily goal updated for the viewed date.")).toBeVisible();
  await expect(page.getByText("/ 2759 kcal")).toBeVisible();

  // Settings: save defaults, restore defaults.
  const settings = page.locator("section", {
    has: page.getByRole("heading", { name: "Settings", exact: true }),
  });
  await expect(settings).toBeVisible();
  await settings.getByLabel("Meat & vegetables measured").selectOption("cooked");
  await settings.getByRole("button", { name: "Save settings", exact: true }).click();
  await expect(settings.getByText("Settings saved.")).toBeVisible();
  await settings.getByLabel("Meat & vegetables measured").selectOption("raw");
  await settings.getByRole("button", { name: "Save settings", exact: true }).click();
});
