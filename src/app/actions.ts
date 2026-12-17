"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  checkPasscode,
  hashPasscode,
  revokeAllSessions,
  revokeSession,
  SESSION_COOKIE,
  sessionCookieOptions,
  validateSession,
} from "@/lib/auth";
import {
  applyManualOverride,
  createEntriesSubmission,
  createEntry,
  getEntryById,
  getSettings,
  getStore,
  listEntries,
  restoreEntry,
  resolveStoredTarget,
  savePantryItem,
  setGoalForDate,
  softDeleteEntry,
  updateEntry,
  updateSettings,
  type AiSettings,
  type AppSettings,
  type EntryInput,
  type FoodEntry,
  type PantryItem,
  type PantryItemInput,
} from "@/lib/store";
import { resolveAiConfig } from "@/lib/ai/config";
import { scaleByGrams, scaleByQuantity } from "@/lib/scaling";

async function requireSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !validateSession(token)) {
    if (token) cookieStore.delete(SESSION_COOKIE);
    redirect("/login");
  }
  // Renewable on use (AC-2): validateSession extended the server-side
  // expiry; re-issue the cookie with a fresh 180-day Max-Age so the
  // browser does not drop it 180 days after login regardless of activity.
  // Cookies can only be set in Server Actions/Route Handlers, not Server
  // Components — every app open validates via getDay below, so this is
  // where renewal happens.
  cookieStore.set(SESSION_COOKIE, token, sessionCookieOptions());
}

export type PublicSettings = Omit<AppSettings, "passcodeHash">;

export interface DayView {
  date: string;
  entries: FoodEntry[];
  target: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" };
  settings: PublicSettings;
  // Non-secret effective provider/model summary (AC-3, P2-T5).
  aiConfigSummary: ReturnType<typeof resolveAiConfig>;
}

export interface ConfirmedAiItem {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams?: number | null;
  quantity?: number | null;
  unit?: string | null;
  assumptionNote?: string | null;
}

export async function getDay(localDate: string): Promise<DayView> {
  await requireSession();
  const settings = getSettings();
  // Snapshot for the date if one was frozen; otherwise materialise the
  // currently active target for this date so later goal changes cannot
  // retroactively rewrite it (AC-25/AC-30).
  const resolved = resolveStoredTarget(localDate);
  const publicSettings: PublicSettings = {
    foodDefaults: settings.foodDefaults,
    aiSettings: settings.aiSettings,
    theme: settings.theme,
    goal: settings.goal,
    manualGoal: settings.manualGoal,
  };
  return {
    date: localDate,
    entries: listEntries(localDate),
    target: {
      kcal: resolved.kcal,
      proteinG: resolved.proteinG,
      carbsG: resolved.carbsG,
      fatG: resolved.fatG,
      kind: resolved.kind,
    },
    settings: publicSettings,
    aiConfigSummary: resolveAiConfig(process.env, settings.aiSettings),
  };
}

export async function addManualEntry(input: {
  localDate: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
}): Promise<FoodEntry> {
  await requireSession();
  return createEntry(input);
}

// Multi-item submission: items saved together share a group (AC-17).
export async function addManualEntries(inputs: EntryInput[]): Promise<FoodEntry[]> {
  await requireSession();
  return createEntriesSubmission(inputs);
}

// The ONLY persisting path for AI estimates (AC-14): the /api/ai routes
// never save; Preview & Confirm calls this. Multi-item saves are grouped
// (AC-17) on the viewed/backdated date (AC-24) with assumption notes (AC-15).
export async function confirmAiEntries(localDate: string, items: ConfirmedAiItem[]): Promise<FoodEntry[]> {
  await requireSession();
  const inputs: EntryInput[] = items.map((item) => ({
    localDate,
    name: item.name,
    kcal: Number(item.kcal),
    proteinG: Number(item.proteinG),
    carbsG: Number(item.carbsG),
    fatG: Number(item.fatG),
    grams: item.grams ?? null,
    quantity: item.quantity ?? null,
    unit: item.unit ?? null,
    groupId: null,
    assumptionNote: item.assumptionNote ?? null,
  }));
  return createEntriesSubmission(inputs);
}

// Confirming an AI correction updates the entry in place, preserving id,
// localDate, createdAt and groupId (AC-20).
export async function confirmEntryCorrection(
  entryId: string,
  patch: ConfirmedAiItem,
): Promise<FoodEntry | null> {
  await requireSession();
  if (!getEntryById(entryId)) return null;
  const clean: Partial<
    Pick<FoodEntry, "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | "grams" | "quantity" | "unit" | "assumptionNote">
  > = {};
  if (patch.name !== undefined) clean.name = patch.name;
  if (patch.kcal !== undefined) clean.kcal = Number(patch.kcal);
  if (patch.proteinG !== undefined) clean.proteinG = Number(patch.proteinG);
  if (patch.carbsG !== undefined) clean.carbsG = Number(patch.carbsG);
  if (patch.fatG !== undefined) clean.fatG = Number(patch.fatG);
  if (patch.grams !== undefined) clean.grams = patch.grams ?? null;
  if (patch.quantity !== undefined) clean.quantity = patch.quantity ?? null;
  if (patch.unit !== undefined) clean.unit = patch.unit ?? null;
  if (patch.assumptionNote !== undefined) clean.assumptionNote = patch.assumptionNote ?? null;
  return updateEntry(entryId, clean);
}

// Save a packaged product from a label photo or barcode scan into
// Favorites/Pantry (P3-T3, AC-22); session-guarded like every action.
export async function savePantryItemAction(input: PantryItemInput): Promise<PantryItem> {
  await requireSession();
  return savePantryItem(input);
}

// Non-secret AI provider/model switcher persistence (P2-T5, AC-5/AC-3).
export async function saveAiSettings(input: AiSettings): Promise<void> {
  await requireSession();
  const primaryProvider =
    input.primaryProvider === "openrouter" || input.primaryProvider === "opencode_go"
      ? input.primaryProvider
      : null;
  updateSettings({
    aiSettings: {
      primaryProvider,
      opencodeGoModel: typeof input.opencodeGoModel === "string" ? input.opencodeGoModel : "",
      openrouterModel: typeof input.openrouterModel === "string" ? input.openrouterModel : "",
    },
  });
}

export async function editEntry(
  id: string,
  patch: {
    name: string;
    kcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    grams: number | null;
    quantity: number | null;
    unit: string | null;
  }
): Promise<void> {
  await requireSession();
  updateEntry(id, patch);
}

export async function scaleEntryByGrams(id: string, grams: number): Promise<void> {
  await requireSession();
  const all = listEntriesAll();
  const found = all.find((e) => e.id === id);
  if (!found) return;
  const scaled = scaleByGrams(found, grams);
  updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    grams: scaled.grams ?? null,
  });
}

export async function scaleEntryByMultiplier(id: string, multiplier: number): Promise<void> {
  await requireSession();
  const found = listEntriesAll().find((e) => e.id === id);
  if (!found) return;
  const scaled = scaleByQuantity(found, multiplier);
  updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    quantity: scaled.quantity ?? null,
  });
}

function listEntriesAll(): FoodEntry[] {
  return getStore().entries.filter((e) => !e.deletedAt);
}

export async function deleteEntry(id: string): Promise<void> {
  await requireSession();
  softDeleteEntry(id);
}

export async function undoDeleteEntry(id: string): Promise<void> {
  await requireSession();
  restoreEntry(id);
}

export async function saveFoodDefaults(input: {
  meatVegDefault: "raw" | "cooked";
  riceDefault: "cooked" | "raw";
  extraRules: string;
}): Promise<void> {
  await requireSession();
  updateSettings({ foodDefaults: input });
}

export async function saveTheme(theme: "system" | "light" | "dark"): Promise<void> {
  await requireSession();
  updateSettings({ theme });
}

export async function applyGoal(
  localDate: string,
  goal: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" }
): Promise<void> {
  await requireSession();
  setGoalForDate(localDate, goal);
  updateSettings({ manualGoal: null });
}

export async function overrideGoal(
  input: { kcal: number; proteinG: number; carbsG: number; fatG: number },
  localDate: string
): Promise<void> {
  await requireSession();
  // Written as the viewed date's snapshot so the override takes effect
  // for that day at any time, even if a goal snapshot already exists (AC-30).
  applyManualOverride(localDate, input);
}

export async function changePasscode(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!checkPasscode(current)) return { ok: false, error: "Current passcode is wrong." };
  if (next.length < 6) return { ok: false, error: "New passcode must be at least 6 characters." };
  updateSettings({ passcodeHash: hashPasscode(next) });
  revokeAllSessions();
  (await cookies()).delete(SESSION_COOKIE);
  return { ok: true };
}

export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  revokeSession(cookieStore.get(SESSION_COOKIE)?.value);
  cookieStore.delete(SESSION_COOKIE);
  redirect("/login");
}
