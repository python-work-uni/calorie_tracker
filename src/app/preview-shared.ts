// Helpers used only by lazy-loaded preview/photo/correction/barcode panels.
// Kept out of dashboard-shared so the initial dashboard bundle does not pull
// in preview/form utilities that are only needed after a panel opens.
import type { PreviewItem, PreviewPantryCandidate, PreviewState } from "./dashboard-shared";

export function fieldDisplayName(field: string): string {
  if (field === "proteinG" || field === "proteinPer100g" || field === "protein") return "protein (g)";
  if (field === "carbsG" || field === "carbsPer100g" || field === "carbs") return "carbs (g)";
  if (field === "fatG" || field === "fatPer100g" || field === "fat") return "fat (g)";
  if (
    field === "kcal" ||
    field === "kcalPer100g" ||
    field === "energyKjPer100g" ||
    field === "energy"
  ) {
    return "calories (kcal)";
  }
  return field;
}

export function flaggedFieldToPreviewKey(
  field: string,
): "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | null {
  if (field === "kcal" || field === "kcalPer100g" || field === "energyKjPer100g" || field === "energy") {
    return "kcal";
  }
  if (field === "proteinG" || field === "proteinPer100g" || field === "protein") return "proteinG";
  if (field === "carbsG" || field === "carbsPer100g" || field === "carbs") return "carbsG";
  if (field === "fatG" || field === "fatPer100g" || field === "fat") return "fatG";
  return null;
}

export function derivePantryCandidate(preview: PreviewState): PreviewPantryCandidate | null {
  const candidate = preview.pantryCandidate;
  if (!candidate) return null;
  const item = preview.items[0];
  if (!item) return candidate;
  const grams = Number(item.grams);
  if (!Number.isFinite(grams) || grams <= 0) return candidate;
  const ratio = grams / 100;
  const per100 = (raw: string, fallback: number | null): number | null => {
    if (!raw.trim()) return fallback;
    const total = Number(raw);
    if (!Number.isFinite(total) || total < 0) return fallback;
    return Math.round((total / ratio) * 100) / 100;
  };
  return {
    ...candidate,
    kcalPer100g: per100(item.kcal, candidate.kcalPer100g ?? null),
    proteinPer100g: per100(item.proteinG, candidate.proteinPer100g ?? null),
    carbsPer100g: per100(item.carbsG, candidate.carbsPer100g ?? null),
    fatPer100g: per100(item.fatG, candidate.fatPer100g ?? null),
  };
}

export function searchBadgeText(searchStatus: string): string {
  if (searchStatus === "web-backed") return "web-backed";
  if (searchStatus === "no-web-result") return "No web result found";
  if (searchStatus === "ai-only") return "AI-only";
  if (searchStatus === "open-food-facts") return "Open Food Facts";
  return searchStatus;
}

export function previewHasMissingRequiredValues(items: PreviewItem[]): boolean {
  return items.some(
    (item) =>
      !item.name.trim() ||
      [item.kcal, item.proteinG, item.carbsG, item.fatG].some((value) => {
        if (!value.trim()) return true;
        const n = Number(value);
        return !Number.isFinite(n) || n < 0;
      }),
  );
}

export function toPreviewItem(item: Record<string, unknown>): PreviewItem {
  const str = (v: unknown) => (v === null || v === undefined ? "" : String(v));
  return {
    name: str(item.name),
    kcal: str(item.kcal),
    proteinG: str(item.proteinG),
    carbsG: str(item.carbsG),
    fatG: str(item.fatG),
    grams: str(item.grams),
    quantity: str(item.quantity),
    unit: str(item.unit),
    assumptionNote: str(item.assumptionNote),
  };
}

export function forceWebSearchField(force: boolean): { forceWebSearch: boolean } {
  return { forceWebSearch: force };
}
