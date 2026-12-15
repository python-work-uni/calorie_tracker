// Explicit user-supplied values in natural-language text (P2-T3, AC-9).
// Values the user stated verbatim (e.g. "protein bar 210 kcal 20g P") are
// locked exactly (U3: 0% tolerance) over the AI estimate for the first item.
// Also extracts partial values to prefill Manual Entry when AI fails (AC-34).

export interface ExplicitValues {
  kcal?: number;
  proteinG?: number;
  carbsG?: number;
  fatG?: number;
  grams?: number;
}

const NUM = "(\\d+(?:\\.\\d+)?)";

function firstMatch(text: string, pattern: RegExp): number | undefined {
  const m = text.match(pattern);
  if (!m) return undefined;
  const value = Number(m[1]);
  return Number.isFinite(value) ? value : undefined;
}

// A standalone "<n>g" amount that is not a macro marker such as "20g P" or
// "25g protein". The first such figure is treated as the item's grams.
function standaloneGrams(text: string): number | undefined {
  const pattern = new RegExp(`${NUM}\\s*g\\b`, "gi");
  let m: RegExpExecArray | null;
  while ((m = pattern.exec(text)) !== null) {
    const rest = text.slice(pattern.lastIndex);
    if (/^\s*(?:protein|carbs?|carbohydrates?|fat|p|c|f)\b/i.test(rest)) continue;
    const value = Number(m[1]);
    return Number.isFinite(value) ? value : undefined;
  }
  return undefined;
}

export function parseExplicitValues(text: string): ExplicitValues {
  const out: ExplicitValues = {};
  if (typeof text !== "string") return out;

  const kcal = firstMatch(text, new RegExp(`${NUM}\\s*kcal\\b`, "i"));
  if (kcal !== undefined) out.kcal = kcal;
  const proteinG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:protein|p\\b)`, "i"));
  if (proteinG !== undefined) out.proteinG = proteinG;
  const carbsG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:carbs?|carbohydrates?|c\\b)`, "i"));
  if (carbsG !== undefined) out.carbsG = carbsG;
  const fatG = firstMatch(text, new RegExp(`${NUM}\\s*g\\s*(?:fat|f\\b)`, "i"));
  if (fatG !== undefined) out.fatG = fatG;
  const grams = standaloneGrams(text);
  if (grams !== undefined) out.grams = grams;
  return out;
}

const STOP_TOKENS = new Set([
  "of",
  "the",
  "and",
  "with",
  "for",
  "per",
  "kcal",
  "kj",
  "protein",
  "carb",
  "carbs",
  "carbohydrate",
  "carbohydrates",
  "fat",
  "bowl",
  "cup",
  "cups",
  "slice",
  "slices",
  "piece",
  "pieces",
  "serve",
  "serving",
  "servings",
  "ml",
]);

function significantTokens(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !/^\d+(?:g|ml|kg|kcal|kj)?$/.test(t) && !STOP_TOKENS.has(t));
  return new Set(tokens);
}

function hasExplicitValues(v: ExplicitValues): boolean {
  return (
    v.kcal !== undefined ||
    v.proteinG !== undefined ||
    v.carbsG !== undefined ||
    v.fatG !== undefined ||
    v.grams !== undefined
  );
}

function applyExplicitToItem(item: Record<string, unknown>, explicit: ExplicitValues): Record<string, unknown> {
  const next: Record<string, unknown> = { ...item };
  if (explicit.kcal !== undefined) next.kcal = explicit.kcal;
  if (explicit.proteinG !== undefined) next.proteinG = explicit.proteinG;
  if (explicit.carbsG !== undefined) next.carbsG = explicit.carbsG;
  if (explicit.fatG !== undefined) next.fatG = explicit.fatG;
  if (explicit.grams !== undefined) {
    next.grams = explicit.grams;
    next.quantity = null;
    next.unit = null;
  }
  return next;
}

export function applyExplicitValues<T extends object>(
  items: T[],
  explicit: ExplicitValues,
  rawText?: string,
): T[] {
  if (!explicit || items.length === 0) return items.map((item) => ({ ...item }));

  // Single-item submission: lock all explicit values directly onto the one item.
  if (items.length === 1) {
    return [applyExplicitToItem(items[0] as Record<string, unknown>, explicit) as T];
  }

  // Multi-item submission: never blindly overwrite items[0] with unattributed
  // values (e.g. "a bowl of white rice and 200g chicken breast" must not stamp
  // 200g onto white rice). When rawText is supplied, match per-clause values
  // only to a uniquely matching item by token overlap.
  const cloned = items.map((item) => ({ ...(item as Record<string, unknown>) }));
  if (typeof rawText !== "string" || !rawText.trim()) {
    return cloned as T[];
  }

  const itemTokens = cloned.map((item) =>
    significantTokens(typeof item.name === "string" ? item.name : ""),
  );
  const clauses = rawText
    .split(/[,;\n+]+|\b(?:and|with)\b/i)
    .map((c) => c.trim())
    .filter(Boolean);

  for (const clause of clauses) {
    const clauseExplicit = parseExplicitValues(clause);
    if (!hasExplicitValues(clauseExplicit)) continue;
    const tokens = significantTokens(clause);
    if (tokens.size === 0) continue;

    let bestScore = 0;
    let bestIndexes: number[] = [];
    for (let i = 0; i < itemTokens.length; i += 1) {
      let overlap = 0;
      for (const tok of tokens) {
        if (itemTokens[i].has(tok)) overlap += 1;
      }
      if (overlap > bestScore) {
        bestScore = overlap;
        bestIndexes = [i];
      } else if (overlap > 0 && overlap === bestScore) {
        bestIndexes.push(i);
      }
    }

    if (bestScore > 0 && bestIndexes.length === 1) {
      const idx = bestIndexes[0];
      cloned[idx] = applyExplicitToItem(cloned[idx], clauseExplicit);
    }
  }

  return cloned as T[];
}

export function extractPartialManualValues(text: string): ExplicitValues {
  return parseExplicitValues(text);
}
