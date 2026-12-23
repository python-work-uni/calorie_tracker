// Phase 10: manual-entry validation/submit flow + server-action call is
// dynamically loaded on submit so the action references/logic stay out of
// initial JS.
import { addManualEntries, addManualEntry } from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import { todayKey, type OptimisticDraft } from "./dashboard-shared";

export interface ManualSaveItem {
  localDate: string;
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number | null;
  quantity: number | null;
  unit: string | null;
  groupId: null;
}

export interface ManualFormItem {
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  grams: string;
  quantity: string;
  unit: string;
}

export interface ManualSubmitHooks {
  onBusy: (busy: boolean) => void;
  onError: (message: string | null) => void;
  onAnnounce: (message: string) => void;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onSaved: () => void;
}

export async function saveManualItems(
  inputs: ManualSaveItem[],
  todayLocalDate: string,
): Promise<DashboardSnapshot> {
  return inputs.length > 1
    ? await addManualEntries(inputs, todayLocalDate)
    : await addManualEntry(inputs[0], todayLocalDate);
}

export async function submitManualItems(
  items: ManualFormItem[],
  date: string,
  hooks: ManualSubmitHooks,
): Promise<void> {
  const { onBusy, onError, onAnnounce } = hooks;
  onError(null);
  const filled = items.filter((it) =>
    [it.name, it.kcal, it.proteinG, it.carbsG, it.fatG, it.grams, it.quantity, it.unit].some((v) => v.trim()),
  );
  const invalid = filled.some((it) => {
    if (!it.name.trim() || !it.kcal.trim()) return true;
    const kcal = Number(it.kcal);
    if (!Number.isFinite(kcal) || kcal < 0) return true;
    return [it.proteinG, it.carbsG, it.fatG, it.grams, it.quantity].some((raw) => {
      if (!raw.trim()) return false;
      const n = Number(raw);
      return !Number.isFinite(n) || n < 0;
    });
  });
  if (filled.length === 0 || invalid) {
    onError("Each item needs a name and calories (non-negative numbers).");
    onAnnounce("Could not add entry: each item needs a name and calories.");
    return;
  }
  const inputs: ManualSaveItem[] = filled.map((it) => ({
    localDate: date,
    name: it.name.trim(),
    kcal: Number(it.kcal),
    proteinG: Number(it.proteinG || 0),
    carbsG: Number(it.carbsG || 0),
    fatG: Number(it.fatG || 0),
    grams: it.grams ? Number(it.grams) : null,
    quantity: it.quantity ? Number(it.quantity) : null,
    unit: it.unit || null,
    groupId: null,
  }));
  // >1 item in one submission creates a grouped card (AC-17).
  onBusy(true);
  onAnnounce("Adding entry…");
  const tempIds = hooks.onBeginOptimistic(
    inputs.map((input) => ({
      name: input.name,
      kcal: input.kcal,
      proteinG: input.proteinG,
      carbsG: input.carbsG,
      fatG: input.fatG,
      busyLabel: "Adding…",
    })),
  );
  try {
    const result = await saveManualItems(inputs, todayKey());
    hooks.onCommitOptimistic(tempIds, result);
    // Only clear the form if the user has not started typing the next
    // entry while this save was in flight.
    hooks.onSaved();
    onAnnounce("Entry added.");
  } catch {
    hooks.onRollbackOptimistic(tempIds);
    onError("Could not save that entry. Your input was kept — please try again.");
    onAnnounce("Could not add entry. Please try again.");
  }
}
