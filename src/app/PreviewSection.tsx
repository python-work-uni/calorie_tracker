"use client";

import type { Dispatch, SetStateAction } from "react";
import { savePantryItemAction } from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import {
  todayKey,
  type PreviewItem,
  type PreviewState,
} from "./dashboard-shared";
import { flaggedFieldToPreviewKey, previewHasMissingRequiredValues } from "./preview-shared";
import { PreviewConfirmPanel } from "./PreviewConfirmPanel";

// Phase 10: Preview & Confirm (plus the pantry-save handler) is loaded on
// demand when a preview exists, keeping it out of the initial bundle.
export default function PreviewSection({
  preview,
  confirming,
  date,
  onPreviewChange,
  onCancel,
  onConfirm,
  onSnapshot,
  onRetake,
  onFavoritesChanged,
}: {
  preview: PreviewState;
  confirming: boolean;
  date: string;
  onPreviewChange: Dispatch<SetStateAction<PreviewState | null>>;
  onCancel: () => void;
  onConfirm: () => void;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onRetake: () => void;
  onFavoritesChanged: () => void;
}) {
  function updatePreviewItem(index: number, patch: Partial<PreviewItem>) {
    onPreviewChange((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
      const next: PreviewState = { ...prev, items };
      if (next.hasMissingRequiredValues && !previewHasMissingRequiredValues(items)) {
        const flaggedKeys = new Set<string>(
          (next.flaggedFields ?? [])
            .map((field) => flaggedFieldToPreviewKey(field))
            .filter((key): key is NonNullable<typeof key> => key !== null),
        );
        const touchesFlagged =
          flaggedKeys.size === 0 || Object.keys(patch).some((key) => flaggedKeys.has(key));
        if (touchesFlagged) next.hasMissingRequiredValues = false;
      }
      return next;
    });
  }

  function removePreviewItem(index: number) {
    onPreviewChange((prev) => {
      if (!prev) return prev;
      const items = prev.items.filter((_, i) => i !== index);
      return items.length > 0 ? { ...prev, items } : null;
    });
  }

  return (
    <PreviewConfirmPanel
      preview={preview}
      confirming={confirming}
      onChangeItem={updatePreviewItem}
      onRemoveItem={removePreviewItem}
      onCancel={onCancel}
      onConfirm={onConfirm}
      onSavePantry={async (candidate) => {
        const per100 = (value: number | null, field: string): number => {
          if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
            throw new Error(`Fill in a valid ${field} per 100g value before saving to Favorites/Pantry.`);
          }
          return value;
        };
        const result = await savePantryItemAction(
          {
            name: candidate.name,
            brand: candidate.brand ?? null,
            barcode: candidate.barcode ?? null,
            kcalPer100g: per100(candidate.kcalPer100g, "calories"),
            proteinPer100g: per100(candidate.proteinPer100g, "protein"),
            carbsPer100g: per100(candidate.carbsPer100g, "carbs"),
            fatPer100g: per100(candidate.fatPer100g, "fat"),
            defaultServingGrams: candidate.defaultServingGrams,
            assumptionNote: candidate.assumptionNote ?? null,
          },
          date,
          todayKey(),
        );
        onSnapshot(result);
        onFavoritesChanged();
      }}
      onRetake={onRetake}
    />
  );
}
