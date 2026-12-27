// Phase 10: Confirm write mapping + server-action call is dynamically loaded
// only when Confirm is pressed, keeping it out of the initial dashboard JS.
import { confirmAiEntries, confirmEntryCorrection } from "./actions";
import type { ConfirmedAiItem } from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import type { PreviewItem, PreviewState } from "./dashboard-shared";
import { todayKey } from "./dashboard-shared";

function fromPreviewItem(item: PreviewItem): ConfirmedAiItem {
  const grams = item.grams ? Number(item.grams) : null;
  return {
    name: item.name.trim(),
    kcal: Number(item.kcal || 0),
    proteinG: Number(item.proteinG || 0),
    carbsG: Number(item.carbsG || 0),
    fatG: Number(item.fatG || 0),
    grams,
    quantity: grams ? null : item.quantity ? Number(item.quantity) : null,
    unit: grams ? null : item.unit.trim() ? item.unit.trim() : null,
    assumptionNote: item.assumptionNote || null,
  };
}

export interface ConfirmPreviewHooks {
  setError: (message: string) => void;
  announce: (message: string) => void;
  onSaved: (result: DashboardSnapshot) => void;
}

export async function runConfirmPreview(
  preview: PreviewState,
  date: string,
  hooks: ConfirmPreviewHooks,
): Promise<void> {
  const { setError, announce } = hooks;
  const missing = preview.items.some(
    (item) =>
      !item.name.trim() ||
      [item.kcal, item.proteinG, item.carbsG, item.fatG].some((value) => {
        if (!value.trim()) return true;
        const n = Number(value);
        return !Number.isFinite(n) || n < 0;
      }),
  );
  if (missing) {
    setError("Fill in every required preview value before saving.");
    announce("Could not save: fill in every required preview value before saving.");
    return;
  }
  const namedItems = preview.items.filter((it) => it.name.trim());
  if (namedItems.length === 0) {
    setError("Preview needs at least one named item before saving.");
    announce("Could not save: preview needs at least one named item.");
    return;
  }
  announce("Saving confirmed entry…");
  try {
    const { result, message } = await saveConfirmedPreview(
      preview,
      namedItems,
      date,
      todayKey(),
    );
    hooks.onSaved(result);
    announce(message);
  } catch {
    setError("Could not save the confirmed item. Nothing was changed — please try again.");
    announce("Could not save the confirmed item. Please try again.");
  }
}

export async function saveConfirmedPreview(
  preview: PreviewState,
  namedItems: PreviewItem[],
  date: string,
  todayKey: string,
): Promise<{ result: DashboardSnapshot; message: string }> {
  const items = namedItems.map(fromPreviewItem);
  if (preview.mode === "estimate" || preview.mode === "photo" || preview.mode === "barcode") {
    const result = await confirmAiEntries(date, items, todayKey);
    return { result, message: "Saved. Entry added to your day." };
  }
  if (preview.originalEntryId) {
    const result = await confirmEntryCorrection(preview.originalEntryId, items[0], todayKey);
    return { result, message: "Saved. Entry updated." };
  }
  throw new Error("Unsupported preview mode");
}
