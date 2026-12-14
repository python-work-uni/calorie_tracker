"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import {
  checkPasscode,
  hashPasscode,
  revokeAllSessions,
  revokeSession,
  SESSION_COOKIE,
  validateSession,
} from "@/lib/auth";
import {
  createEntry,
  getSettings,
  getStore,
  listEntries,
  listSnapshots,
  restoreEntry,
  setGoalForDate,
  softDeleteEntry,
  updateEntry,
  updateSettings,
  type FoodEntry,
} from "@/lib/store";
import { scaleByGrams, scaleByQuantity } from "@/lib/scaling";
import { targetForDate, type TargetSnapshot } from "@/lib/dates";

async function requireSession(): Promise<void> {
  const cookieStore = await cookies();
  if (!validateSession(cookieStore.get(SESSION_COOKIE)?.value)) {
    redirect("/login");
  }
}

export interface DayView {
  date: string;
  entries: FoodEntry[];
  target: { kcal: number; proteinG: number; carbsG: number; fatG: number; kind: "limit" | "surplus" };
  settings: ReturnType<typeof getSettings>;
}

export async function getDay(localDate: string): Promise<DayView> {
  await requireSession();
  const settings = getSettings();
  const currentGoal = settings.manualGoal
    ? { ...settings.manualGoal, kind: "limit" as const }
    : (settings.goal ?? { kcal: 2000, proteinG: 150, carbsG: 200, fatG: 65, kind: "limit" as const });
  const resolved = targetForDate(
    listSnapshots(),
    currentGoal,
    localDate
  ) as TargetSnapshot;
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
    settings,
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

export async function overrideGoal(input: {
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}): Promise<void> {
  await requireSession();
  updateSettings({ manualGoal: input });
}

export async function changePasscode(current: string, next: string): Promise<{ ok: boolean; error?: string }> {
  await requireSession();
  if (!checkPasscode(current)) return { ok: false, error: "Current passcode is wrong." };
  if (next.length < 6) return { ok: false, error: "New passcode must be at least 6 characters." };
  updateSettings({ passcodeHash: hashPasscode(next) });
  revokeAllSessions();
  return { ok: true };
}

export async function logout(): Promise<void> {
  const cookieStore = await cookies();
  revokeSession(cookieStore.get(SESSION_COOKIE)?.value);
  cookieStore.delete(SESSION_COOKIE);
  redirect("/login");
}
