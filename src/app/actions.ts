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
  currentTarget,
  deleteFavoriteMeal,
  deletePantryItem,
  deleteWeightCheckIn,
  getEntryById,
  getSettings,
  listAllEntries,
  listEntries,
  listFavoriteMeals,
  listPantryItems,
  listSnapshots,
  listWeightCheckIns,
  restoreEntry,
  resolveStoredTarget,
  saveFavoriteMeal,
  savePantryItem,
  saveWeightCheckIn,
  setGoalForDate,
  softDeleteEntry,
  updateEntry,
  updateSettings,
  type AiSettings,
  type AppSettings,
  type EntryInput,
  type FavoriteMeal,
  type FavoriteMealInput,
  type FoodEntry,
  type PantryItem,
  type PantryItemInput,
  type WeightCheckIn,
} from "@/lib/store";
import { resolveAiConfig } from "@/lib/ai/config";
import { scaleByGrams, scaleByQuantity } from "@/lib/scaling";
import { localDateKey } from "@/lib/dates";
import { computeGamification, type GamificationSummary } from "@/lib/gamification";
import {
  buildRelogEntriesFromFavorite,
  buildRelogEntriesFromPantry,
  buildRelogEntriesFromRecent,
  deriveRecentMeals,
  type RecentMeal,
} from "@/lib/favorites";
import {
  buildCalorieSeries,
  buildWeightTrend,
  recalculateTdeeForWeight,
} from "@/lib/trends";
import type { GoalSelection, TdeeProfile } from "@/lib/tdee";

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function todayLocalDate(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

function resolveDeviceToday(candidate?: string): string {
  return candidate && ISO_DATE_RE.test(candidate) ? candidate : todayLocalDate();
}

async function requireSession(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token || !(await validateSession(token))) {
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
  // Phase 4 streak, weekly target-hit dots, and milestone badges (AC-32).
  gamification: GamificationSummary;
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

export async function getDay(localDate: string, deviceToday?: string): Promise<DayView> {
  await requireSession();
  const settings = await getSettings();
  // Snapshot for the date if one was frozen; otherwise materialise the
  // currently active target for this date so later goal changes cannot
  // retroactively rewrite it (AC-25/AC-30).
  const resolved = await resolveStoredTarget(localDate);
  const publicSettings: PublicSettings = {
    foodDefaults: settings.foodDefaults,
    aiSettings: settings.aiSettings,
    theme: settings.theme,
    goal: settings.goal,
    manualGoal: settings.manualGoal,
    tdeeProfile: settings.tdeeProfile,
    tdeeGoalSelection: settings.tdeeGoalSelection,
    autoRecalcTdee: settings.autoRecalcTdee,
  };
  return {
    date: localDate,
    entries: await listEntries(localDate),
    target: {
      kcal: resolved.kcal,
      proteinG: resolved.proteinG,
      carbsG: resolved.carbsG,
      fatG: resolved.fatG,
      kind: resolved.kind,
    },
    settings: publicSettings,
    aiConfigSummary: resolveAiConfig(process.env, settings.aiSettings),
    gamification: computeGamification({
      entries: await listAllEntries(),
      snapshots: await listSnapshots(),
      currentGoal: await currentTarget(),
      todayLocalDate: resolveDeviceToday(deviceToday),
    }),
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
  return await createEntry(input);
}

// Multi-item submission: items saved together share a group (AC-17).
export async function addManualEntries(inputs: EntryInput[]): Promise<FoodEntry[]> {
  await requireSession();
  return await createEntriesSubmission(inputs);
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
  return await createEntriesSubmission(inputs);
}

// Confirming an AI correction updates the entry in place, preserving id,
// localDate, createdAt and groupId (AC-20).
export async function confirmEntryCorrection(
  entryId: string,
  patch: ConfirmedAiItem,
): Promise<FoodEntry | null> {
  await requireSession();
  if (!(await getEntryById(entryId))) return null;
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
  return await updateEntry(entryId, clean);
}

// Save a packaged product from a label photo or barcode scan into
// Favorites/Pantry (P3-T3, AC-22); session-guarded like every action.
export async function savePantryItemAction(input: PantryItemInput): Promise<PantryItem> {
  await requireSession();
  return await savePantryItem(input);
}

// Non-secret AI provider/model switcher persistence (P2-T5, AC-5/AC-3).
export async function saveAiSettings(input: AiSettings): Promise<void> {
  await requireSession();
  const primaryProvider =
    input.primaryProvider === "openrouter" || input.primaryProvider === "opencode_go"
      ? input.primaryProvider
      : null;
  await updateSettings({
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
  await updateEntry(id, patch);
}

export async function scaleEntryByGrams(id: string, grams: number): Promise<void> {
  await requireSession();
  const all = await listAllEntries();
  const found = all.find((e) => e.id === id);
  if (!found) return;
  const scaled = scaleByGrams(found, grams);
  await updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    grams: scaled.grams ?? null,
  });
}

export async function scaleEntryByMultiplier(id: string, multiplier: number): Promise<void> {
  await requireSession();
  const found = (await listAllEntries()).find((e) => e.id === id);
  if (!found) return;
  const scaled = scaleByQuantity(found, multiplier);
  await updateEntry(id, {
    kcal: scaled.kcal,
    proteinG: scaled.proteinG,
    carbsG: scaled.carbsG,
    fatG: scaled.fatG,
    quantity: scaled.quantity ?? null,
  });
}

export async function deleteEntry(id: string): Promise<void> {
  await requireSession();
  await softDeleteEntry(id);
}

export async function undoDeleteEntry(id: string): Promise<void> {
  await requireSession();
  await restoreEntry(id);
}

export async function saveFoodDefaults(input: {
  meatVegDefault: "raw" | "cooked";
  riceDefault: "cooked" | "raw";
  extraRules: string;
}): Promise<void> {
  await requireSession();
  await updateSettings({ foodDefaults: input });
}

export async function saveTheme(theme: "system" | "light" | "dark"): Promise<void> {
  await requireSession();
  await updateSettings({ theme });
}

export async function applyGoal(
  localDate: string,
  goal: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" },
  meta?: { profile: TdeeProfile; selection: GoalSelection },
): Promise<void> {
  await requireSession();
  await setGoalForDate(localDate, goal);
  await updateSettings({
    manualGoal: null,
    ...(meta ? { tdeeProfile: meta.profile, tdeeGoalSelection: meta.selection } : {}),
  });
}

export async function overrideGoal(
  input: { kcal: number; proteinG: number; carbsG: number; fatG: number },
  localDate: string
): Promise<void> {
  await requireSession();
  // Written as the viewed date's snapshot so the override takes effect
  // for that day at any time, even if a goal snapshot already exists (AC-30).
  await applyManualOverride(localDate, input);
}

// ---------------------------------------------------------------------------
// Phase 4: Favorites/Pantry/Recent one-tap re-log, Trends/Weight, and
// opt-in auto TDEE recalculation (P4-T2/P4-T3, AC-2/AC-11/AC-17/AC-19/
// AC-22/AC-23/AC-24/AC-25/AC-26/AC-30).

function favoriteItemFromEntry(entry: FoodEntry) {
  return {
    name: entry.name,
    kcal: entry.kcal,
    proteinG: entry.proteinG,
    carbsG: entry.carbsG,
    fatG: entry.fatG,
    grams: entry.grams,
    quantity: entry.quantity,
    unit: entry.unit,
    assumptionNote: entry.assumptionNote,
  };
}

export async function getFavoritesAndRecents(): Promise<{
  pantryItems: PantryItem[];
  favoriteMeals: FavoriteMeal[];
  recentMeals: RecentMeal[];
}> {
  await requireSession();
  return {
    pantryItems: await listPantryItems(),
    favoriteMeals: await listFavoriteMeals(),
    recentMeals: deriveRecentMeals(await listAllEntries()),
  };
}

export async function saveEntryToFavorites(entryId: string, name?: string): Promise<FavoriteMeal> {
  await requireSession();
  const entry = await getEntryById(entryId);
  if (!entry) throw new Error("Entry not found.");
  return await saveFavoriteMeal({
    name: name?.trim() || entry.name,
    items: [favoriteItemFromEntry(entry)],
  });
}

export async function saveGroupToFavorites(groupId: string, name?: string): Promise<FavoriteMeal> {
  await requireSession();
  const entries = (await listAllEntries()).filter((e) => e.groupId === groupId);
  if (entries.length === 0) throw new Error("Grouped meal not found.");
  return await saveFavoriteMeal({
    name: name?.trim() || entries.map((e) => e.name).join(" + "),
    items: entries.map(favoriteItemFromEntry),
  });
}

export async function saveFavoriteMealAction(input: FavoriteMealInput): Promise<FavoriteMeal> {
  await requireSession();
  return await saveFavoriteMeal(input);
}

export async function deleteFavoriteMealAction(id: string): Promise<boolean> {
  await requireSession();
  return await deleteFavoriteMeal(id);
}

export async function deletePantryItemAction(id: string): Promise<boolean> {
  await requireSession();
  return await deletePantryItem(id);
}

export async function relogPantryItem(
  pantryId: string,
  localDate: string,
  opts: { grams?: number } = {},
): Promise<FoodEntry[]> {
  await requireSession();
  const item = (await listPantryItems()).find((p) => p.id === pantryId);
  if (!item) throw new Error("Pantry item not found.");
  return await createEntriesSubmission(buildRelogEntriesFromPantry(item, localDate, opts));
}

export async function relogFavoriteMeal(favoriteId: string, localDate: string): Promise<FoodEntry[]> {
  await requireSession();
  const favorite = (await listFavoriteMeals()).find((f) => f.id === favoriteId);
  if (!favorite) throw new Error("Favorite meal not found.");
  return await createEntriesSubmission(buildRelogEntriesFromFavorite(favorite, localDate));
}

export async function relogRecentMeal(
  recent: RecentMeal | string,
  localDate: string,
): Promise<FoodEntry[]> {
  await requireSession();
  const resolved =
    typeof recent === "string"
      ? deriveRecentMeals(await listAllEntries()).find((r) => r.key === recent)
      : recent;
  if (!resolved) throw new Error("Recent meal not found.");
  return await createEntriesSubmission(buildRelogEntriesFromRecent(resolved, localDate));
}

export async function getTrendsView(anchorDate: string) {
  await requireSession();
  const entries = await listAllEntries();
  const snapshots = await listSnapshots();
  const currentGoal = await currentTarget();
  const weightCheckIns = await listWeightCheckIns();
  return {
    series7: buildCalorieSeries({
      entries,
      snapshots,
      currentGoal,
      anchorDate,
      days: 7,
    }),
    series30: buildCalorieSeries({
      entries,
      snapshots,
      currentGoal,
      anchorDate,
      days: 30,
    }),
    weightCheckIns,
    weightTrend: buildWeightTrend(weightCheckIns),
    autoRecalcTdee: (await getSettings()).autoRecalcTdee,
  };
}

export async function logWeightCheckIn(input: {
  localDate: string;
  weightKg: number;
  note?: string | null;
  todayLocalDate?: string;
}): Promise<WeightCheckIn> {
  await requireSession();
  const record = await saveWeightCheckIn({
    localDate: input.localDate,
    weightKg: input.weightKg,
    note: input.note,
  });
  const settings = await getSettings();
  const checkIns = await listWeightCheckIns();
  const effectiveToday = resolveDeviceToday(input.todayLocalDate);
  // Ignore future-dated check-ins (e.g. another timezone) when deciding whether
  // this weigh-in is the latest one that should recalculate today's goal.
  const eligible = checkIns.filter((c) => c.localDate <= effectiveToday);
  const latest = eligible[eligible.length - 1];
  if (
    settings.autoRecalcTdee &&
    settings.tdeeProfile &&
    settings.tdeeGoalSelection &&
    latest &&
    latest.localDate === record.localDate
  ) {
    const recalculated = recalculateTdeeForWeight(
      settings.tdeeProfile,
      settings.tdeeGoalSelection,
      record.weightKg,
    );
    await setGoalForDate(effectiveToday, recalculated);
    await updateSettings({
      manualGoal: null,
      tdeeProfile: { ...settings.tdeeProfile, weightKg: record.weightKg },
    });
  }
  return record;
}

export async function deleteWeightCheckInAction(id: string): Promise<boolean> {
  await requireSession();
  return await deleteWeightCheckIn(id);
}

export async function saveAutoRecalcTdee(enabled: boolean): Promise<void> {
  await requireSession();
  await updateSettings({ autoRecalcTdee: enabled === true });
}

export async function changePasscode(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!(await checkPasscode(current))) return { ok: false, error: "Current passcode is wrong." };
  if (next.length < 6) return { ok: false, error: "New passcode must be at least 6 characters." };
  await updateSettings({ passcodeHash: hashPasscode(next) });
  await revokeAllSessions();
  (await cookies()).delete(SESSION_COOKIE);
  return { ok: true };
}

export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  await revokeSession(cookieStore.get(SESSION_COOKIE)?.value);
  cookieStore.delete(SESSION_COOKIE);
  redirect("/login");
}
