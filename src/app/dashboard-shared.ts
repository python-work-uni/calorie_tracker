// Shared helpers for the dashboard client components (Phase 10 extraction).

import { localDateKey } from "@/lib/dates";

export const r1 = (n: number) => Math.round(n * 10) / 10;
export const r0 = (n: number) => Math.round(n);

export function todayKey(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

// Applies the persisted theme preference to <html> (AC-31). "system"
// removes the attribute so the CSS prefers-color-scheme rules apply
// (AMOLED true-black in dark mode).
export function applyThemeSetting(t: "system" | "light" | "dark") {
  const root = document.documentElement;
  if (t === "system") delete root.dataset.theme;
  else root.dataset.theme = t;
}

// ---- Shared dashboard view types and preview helpers (Phase 10 split) ----

export interface PreviewItem {
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  grams: string;
  quantity: string;
  unit: string;
  assumptionNote: string;
}

export interface PreviewPantryCandidate {
  name: string;
  brand?: string | null;
  barcode?: string | null;
  kcalPer100g: number | null;
  proteinPer100g: number | null;
  carbsPer100g: number | null;
  fatPer100g: number | null;
  defaultServingGrams: number;
  assumptionNote?: string | null;
}

export interface PreviewState {
  mode: "estimate" | "correction" | "photo" | "barcode";
  items: PreviewItem[];
  searchStatus: string;
  providerUsed?: string;
  fallbackUsed: boolean;
  originalEntryId?: string;
  originalKcal?: number;
  flaggedFields?: string[];
  hasMissingRequiredValues?: boolean;
  pantryCandidate?: PreviewPantryCandidate | null;
}

export interface AiErrorState {
  message: string;
  partialManual: Record<string, unknown> | null;
}

export interface BarcodeProductClient {
  name: string;
  brand?: string | null;
  barcode?: string | null;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  defaultServingGrams: number;
  assumptionNote?: string | null;
}

export interface BarcodeLookupState {
  found: boolean;
  source: string;
  barcode: string;
  product: BarcodeProductClient | null;
  suggestLabelPhoto: boolean;
  message?: string;
}

export interface OptimisticDraft {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  busyLabel?: string;
}
