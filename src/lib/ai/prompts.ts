// Estimation and correction prompt builders (P2-T3, AC-9/AC-16/AC-20/AC-23).
// Pure string builders: Australia region, strict metric four-nutrient
// schema, the kJ / 4.184 rule, active My Food Defaults, grounded web
// context, and the user's text verbatim.

export interface FoodDefaultsInput {
  meatVegDefault?: string;
  riceDefault?: string;
  extraRules?: string;
}

const SCHEMA_INSTRUCTION = [
  "Return ONLY a JSON object of exactly this shape:",
  '{"items":[{"name":"string","kcal":number,"proteinG":number,"carbsG":number,"fatG":number,"grams":number,"assumptionNote":"short string"}]}',
  "Give each item either a positive grams amount XOR a positive quantity plus a non-empty unit (for example 2 eggs).",
  "Every item needs a short assumptionNote stating what you assumed (AC-15).",
  "Return between 1 and 20 items, one per distinct food in the description.",
  "If the user states explicit values (for example 210 kcal or 20g P), preserve those exact values for that item.",
].join("\n");

function defaultsBlock(foodDefaults?: FoodDefaultsInput | null): string {
  const meatVeg = foodDefaults?.meatVegDefault?.trim() || "raw";
  const rice = foodDefaults?.riceDefault?.trim() || "cooked";
  const lines = [
    `My Food Defaults: meat and vegetables are measured ${meatVeg} unless the user specifies otherwise.`,
    `For rice: jasmine white rice is measured ${rice} unless the user specifies otherwise.`,
  ];
  const extra = foodDefaults?.extraRules?.trim();
  if (extra) lines.push(`Extra personal rules: ${extra}`);
  return lines.join("\n");
}

const BASE_RULES = [
  "You estimate nutrition for a personal calorie tracker in Australia.",
  "Use strict metric units only: kcal for energy and grams (g) for protein, carbs (carbs) and fat.",
  "Only four nutrients are tracked: kcal, proteinG, carbsG, fatG. Never return kJ values.",
  "If search text gives energy in kJ, convert it to kcal by dividing kJ / 4.184 (4.184 kJ per kcal).",
].join("\n");

export function buildEstimatePrompt(input: {
  text: string;
  foodDefaults?: FoodDefaultsInput | null;
  webContext?: string | null;
}): string {
  const parts = [BASE_RULES, defaultsBlock(input.foodDefaults)];
  if (input.webContext) {
    parts.push(`Web search context (grounded nutrition figures, Australia):\n${input.webContext}`);
  }
  parts.push(SCHEMA_INSTRUCTION);
  parts.push(`User description:\n${input.text}`);
  return parts.join("\n\n");
}

export function buildCorrectionPrompt(input: {
  entry: {
    name: string;
    kcal: number;
    proteinG?: number;
    carbsG?: number;
    fatG?: number;
    grams?: number | null;
    quantity?: number | null;
    unit?: string | null;
    assumptionNote?: string | null;
  };
  correctionText: string;
  foodDefaults?: FoodDefaultsInput | null;
  webContext?: string | null;
}): string {
  const entry = input.entry;
  const snapshot = [
    `name: ${entry.name}`,
    `kcal: ${entry.kcal}`,
    `proteinG: ${entry.proteinG ?? ""}`,
    `carbsG: ${entry.carbsG ?? ""}`,
    `fatG: ${entry.fatG ?? ""}`,
    `grams: ${entry.grams ?? ""}`,
    `quantity: ${entry.quantity ?? ""}`,
    `unit: ${entry.unit ?? ""}`,
    `assumptionNote: ${entry.assumptionNote ?? ""}`,
  ].join("\n");
  const parts = [
    BASE_RULES,
    defaultsBlock(input.foodDefaults),
    `Existing entry to correct:\n${snapshot}`,
  ];
  if (input.webContext) {
    parts.push(`Web search context (grounded nutrition figures, Australia):\n${input.webContext}`);
  }
  parts.push(
    "Return exactly 1 corrected item in the same JSON shape, with a refreshed assumptionNote reflecting the correction:",
  );
  parts.push(SCHEMA_INSTRUCTION);
  parts.push(`User correction instruction:\n${input.correctionText}`);
  return parts.join("\n\n");
}
