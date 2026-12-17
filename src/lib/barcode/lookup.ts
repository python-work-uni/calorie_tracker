// Barcode lookup pipeline (P3-T4, AC-3/AC-12/AC-15/AC-23/AC-33/AC-34; U5).
// Open Food Facts first (6s timeout, kJ / 4.184 fallback), then Tavily web
// search fallback (6s timeout, shared rate limit, server-only key), then a
// plain-language miss prompting a nutrition-label photo (never inventing
// numbers).

import { consumeSessionRateLimit } from "../ai/client.ts";

const OFF_TIMEOUT_MS = 6000;
const TAVILY_TIMEOUT_MS = 6000;

export interface BarcodeProduct {
  name: string;
  brand: string | null;
  barcode: string;
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
  defaultServingGrams: number;
  assumptionNote: string;
}

export interface BarcodeLookupResult {
  found: boolean;
  source: "open_food_facts" | "tavily" | "none";
  barcode: string;
  product: BarcodeProduct | null;
  suggestLabelPhoto: boolean;
  message?: string;
}

export interface BarcodeLookupDeps {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  sessionKey?: string;
}

export interface ScaledBarcodeItem {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  grams: number;
  quantity: null;
  unit: null;
  assumptionNote: string;
}

const round2 = (n: number) => Math.round(n * 100) / 100;

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export function normalizeBarcode(raw: string): string {
  if (typeof raw !== "string") throw new Error("Barcode must be a string.");
  const normalized = raw.replace(/[\s-]+/g, "");
  if (!/^\d{8,14}$/.test(normalized)) {
    throw new Error("Enter an 8-14 digit EAN/UPC barcode.");
  }
  return normalized;
}

async function fetchJsonWithTimeout(
  fetchImpl: typeof fetch,
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, { ...init, signal: controller.signal });
    if (!res.ok) throw new Error(`Barcode provider responded with HTTP ${res.status}.`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function parseServingGrams(value: unknown): number {
  const n = toNumber(value);
  return n !== null && n > 0 ? n : 100;
}

function extractOffProduct(payload: unknown, barcode: string): BarcodeProduct | null {
  const root = payload as {
    status?: unknown;
    product?: Record<string, unknown> | null;
  };
  if (!root || toNumber(root.status) !== 1 || !root.product) return null;
  const p = root.product;
  const nutrients = (p.nutriments ?? {}) as Record<string, unknown>;
  const name =
    (typeof p.product_name === "string" && p.product_name.trim()) ||
    (typeof p.product_name_en === "string" && p.product_name_en.trim()) ||
    "";
  if (!name) return null;

  const energyKcal = toNumber(nutrients["energy-kcal_100g"]);
  const energyKj = toNumber(nutrients["energy-kj_100g"]);
  const kcalPer100g =
    energyKcal !== null && energyKcal >= 0
      ? energyKcal
      : energyKj !== null && energyKj >= 0
        ? energyKj / 4.184
        : null;
  const proteinPer100g = toNumber(nutrients.proteins_100g);
  const carbsPer100g = toNumber(nutrients.carbohydrates_100g);
  const fatPer100g = toNumber(nutrients.fat_100g);
  if (
    kcalPer100g === null ||
    proteinPer100g === null ||
    carbsPer100g === null ||
    fatPer100g === null ||
    kcalPer100g < 0 ||
    proteinPer100g < 0 ||
    carbsPer100g < 0 ||
    fatPer100g < 0
  ) {
    return null;
  }
  const brand =
    typeof p.brands === "string" && p.brands.trim() ? p.brands.split(",")[0].trim() : null;
  return {
    name,
    brand,
    barcode,
    kcalPer100g,
    proteinPer100g,
    carbsPer100g,
    fatPer100g,
    defaultServingGrams: parseServingGrams(p.serving_quantity),
    assumptionNote: `Open Food Facts barcode ${barcode} per 100g (energy converted kJ / 4.184 when needed)`,
  };
}

function parseTavilyNutrition(text: string): {
  kcalPer100g: number;
  proteinPer100g: number;
  carbsPer100g: number;
  fatPer100g: number;
} | null {
  const energyMatch =
    /\b(?:energy|calories)\b[^0-9]{0,20}(\d+(?:\.\d+)?)\s*(kj|kcal)\b/i.exec(text) ??
    /(\d+(?:\.\d+)?)\s*(kj|kcal)\b/i.exec(text);
  if (!energyMatch) return null;
  const energyValue = Number(energyMatch[1]);
  const energyUnit = energyMatch[2].toLowerCase();
  if (!Number.isFinite(energyValue) || energyValue < 0) return null;
  const kcalPer100g = energyUnit === "kj" ? energyValue / 4.184 : energyValue;

  const proteinMatch = /\bprotein\b[^0-9]{0,12}(\d+(?:\.\d+)?)\s*g\b/i.exec(text);
  const carbsMatch =
    /\b(?:carbohydrates?|carbs?)\b[^0-9]{0,12}(\d+(?:\.\d+)?)\s*g\b/i.exec(text);
  const fatMatch = /\b(?:total\s+)?fat\b[^0-9]{0,12}(\d+(?:\.\d+)?)\s*g\b/i.exec(text);
  if (!proteinMatch || !carbsMatch || !fatMatch) return null;
  const proteinPer100g = Number(proteinMatch[1]);
  const carbsPer100g = Number(carbsMatch[1]);
  const fatPer100g = Number(fatMatch[1]);
  if (
    ![kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g].every(
      (n) => Number.isFinite(n) && n >= 0,
    )
  ) {
    return null;
  }
  return { kcalPer100g, proteinPer100g, carbsPer100g, fatPer100g };
}

function extractTavilyProduct(payload: unknown, barcode: string): BarcodeProduct | null {
  const results = (payload as { results?: unknown })?.results;
  if (!Array.isArray(results)) return null;
  for (const entry of results) {
    if (!entry || typeof entry !== "object") continue;
    const r = entry as Record<string, unknown>;
    const content =
      (typeof r.content === "string" && r.content) ||
      (typeof r.snippet === "string" && r.snippet) ||
      "";
    if (!content) continue;
    const nutrition = parseTavilyNutrition(content);
    if (!nutrition) continue;
    const title = typeof r.title === "string" && r.title.trim() ? r.title.trim() : "";
    const name = title || `Barcode ${barcode} product`;
    return {
      name,
      brand: null,
      barcode,
      ...nutrition,
      defaultServingGrams: 100,
      assumptionNote: `Tavily web search fallback for barcode ${barcode} per 100g (Australia)`,
    };
  }
  return null;
}

function notFound(barcode: string): BarcodeLookupResult {
  return {
    found: false,
    source: "none",
    barcode,
    product: null,
    suggestLabelPhoto: true,
    message:
      "Barcode not found in Open Food Facts or web search. Photograph the nutrition label instead.",
  };
}

export async function lookupBarcode(
  rawBarcode: string,
  deps: BarcodeLookupDeps = {},
): Promise<BarcodeLookupResult> {
  const barcode = normalizeBarcode(rawBarcode);
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;

  // 1) Open Food Facts (6s timeout).
  try {
    const payload = await fetchJsonWithTimeout(
      fetchImpl,
      `https://world.openfoodfacts.org/api/v2/product/${barcode}.json`,
      { method: "GET", headers: { accept: "application/json" } },
      OFF_TIMEOUT_MS,
    );
    const product = extractOffProduct(payload, barcode);
    if (product) {
      return {
        found: true,
        source: "open_food_facts",
        barcode,
        product,
        suggestLabelPhoto: false,
      };
    }
  } catch {
    // Miss, incomplete data, timeout or provider error falls through to Tavily.
  }

  // 2) Tavily web search fallback (6s timeout, shared rate limit, server key).
  const tavilyKey = env.TAVILY_API_KEY?.trim();
  if (!tavilyKey) return notFound(barcode);
  consumeSessionRateLimit(deps.sessionKey);
  try {
    const payload = await fetchJsonWithTimeout(
      fetchImpl,
      "https://api.tavily.com/search",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${tavilyKey}`,
        },
        body: JSON.stringify({
          api_key: tavilyKey,
          query: `${barcode} nutrition per 100g Australia kcal protein carbs fat`,
          max_results: 5,
          include_domains: [],
        }),
      },
      TAVILY_TIMEOUT_MS,
    );
    const product = extractTavilyProduct(payload, barcode);
    if (product) {
      return {
        found: true,
        source: "tavily",
        barcode,
        product,
        suggestLabelPhoto: false,
      };
    }
  } catch {
    // Double miss: never invent numbers; prompt a label photo.
  }

  return notFound(barcode);
}

export function scalePer100gToItem(
  product: {
    name: string;
    brand?: string | null;
    barcode?: string | null;
    kcalPer100g: number;
    proteinPer100g: number;
    carbsPer100g: number;
    fatPer100g: number;
    defaultServingGrams?: number;
    assumptionNote?: string | null;
  },
  gramsEaten: number,
): ScaledBarcodeItem {
  if (typeof gramsEaten !== "number" || !Number.isFinite(gramsEaten) || gramsEaten <= 0) {
    throw new Error("Grams eaten must be a positive number.");
  }
  const values = [
    product.kcalPer100g,
    product.proteinPer100g,
    product.carbsPer100g,
    product.fatPer100g,
  ];
  if (!values.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0)) {
    throw new Error("Product per-100g nutrition must be finite and non-negative.");
  }
  const ratio = gramsEaten / 100;
  return {
    name: product.name,
    kcal: round2(product.kcalPer100g * ratio),
    proteinG: round2(product.proteinPer100g * ratio),
    carbsG: round2(product.carbsPer100g * ratio),
    fatG: round2(product.fatPer100g * ratio),
    grams: gramsEaten,
    quantity: null,
    unit: null,
    assumptionNote:
      (typeof product.assumptionNote === "string" && product.assumptionNote.trim()) ||
      `Barcode ${product.barcode ?? ""} per 100g scaled to ${gramsEaten}g`,
  };
}
