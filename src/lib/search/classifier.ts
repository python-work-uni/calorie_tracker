// Deterministic web-search classifier (P2-T2, AC-33).
// Searches automatically for branded Australian supermarket products and
// takeaway/restaurant chains; skips basic whole foods. The manual
// "Force web search" toggle always overrides the automatic choice.

const SEARCH_TERMS: string[] = [
  // Australian supermarkets / grocers
  "woolworths",
  "coles",
  "aldi",
  "iga",
  "foodworks",
  "farmer jacks",
  "drakes",
  "costco",
  // Packaged Australian / widely sold brands
  "macro wholefoods",
  "sanitarium",
  "arnotts",
  "cadbury",
  "vita weat",
  "weeta bix",
  "tim tam",
  "coca cola",
  "pepsi",
  "red bull",
  "mother energy",
  // Takeaway and restaurant chains
  "mcdonalds",
  "mcdonald s",
  "kfc",
  "subway",
  "hungry jacks",
  "hungry jack s",
  "guzman y gomez",
  "guzman",
  "grilld",
  "nandos",
  "zambrero",
  "dominos",
  "domino s",
  "pizza hut",
  "rolld",
  "oporto",
  "boost juice",
  "red rooster",
  "bakers delight",
  "soul origin",
  "mad mexico",
  "taco bell",
  "carls jr",
  "wendys",
  "five guys",
  "sushi sushi",
  "san churo",
  "chatime",
  "gong cha",
];

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/['’]/g, "")
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const PATTERNS: RegExp[] = SEARCH_TERMS.map((term) => {
  const normalized = normalize(term);
  const escaped = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`\\b${escaped}\\b`);
});

export function shouldSearchWeb(text: string, forceWebSearch = false): boolean {
  if (forceWebSearch) return true;
  if (typeof text !== "string" || !text.trim()) return false;
  const normalized = ` ${normalize(text)} `;
  return PATTERNS.some((pattern) => pattern.test(normalized));
}
