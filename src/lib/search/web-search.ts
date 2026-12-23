// Tavily web search + selective Firecrawl scraping (P2-T2, AC-33/AC-34, U5).
// Server-only. Never throws on search failure: fallthrough returns
// { status: "empty" | "error", context: null, noWebResult: true } so
// estimation proceeds AI-only with an explicit assumption note.

import { shouldSearchWeb } from "./classifier.ts";

export interface SearchResultItem {
  url: string;
  title: string;
  content: string;
  snippet: string;
}

export interface SearchWebResult {
  status: "skipped" | "ok" | "empty" | "error";
  context: string | null;
  noWebResult: boolean;
  results: SearchResultItem[];
}

export interface SearchWebDeps {
  fetchImpl?: typeof fetch;
  env?: Record<string, string | undefined>;
  forceWebSearch?: boolean;
}

const TAVILY_URL = "https://api.tavily.com/search";
const FIRECRAWL_URL = "https://api.firecrawl.dev/v2/scrape";
const TAVILY_TIMEOUT_MS = 6000;
const FIRECRAWL_TIMEOUT_MS = 8000;
const MAX_RESULTS = 5;
const MAX_CONTEXT_CHARS = 4000;

function failed(status: "empty" | "error", results: SearchResultItem[] = []): SearchWebResult {
  return { status, context: null, noWebResult: true, results };
}

function hasEnergyFigure(text: string): boolean {
  return (
    /\b\d[\d,]*(?:\.\d+)?\s*(?:kcal|kj)\b/i.test(text) ||
    /\b(?:kcal|kj)\b\s*[:|)\-\s]{0,6}\d[\d,]*(?:\.\d+)?\b/i.test(text)
  );
}

function hasMacroFigure(text: string, labelPattern: string): boolean {
  const labelFirst = new RegExp(
    `\\b(?:${labelPattern})\\b(?:\\s*[,\\-/]?\\s*total)?(?:\\s*\\(g\\))?(?:\\s*[:|\\-=]\\s*|\\s+)<?\\s*\\d+(?:\\.\\d+)?\\s*(?:g\\b|mg\\b|(?=[\\s,;|)\\n]|$))`,
    "i",
  );
  const valueFirst = new RegExp(
    `\\b\\d+(?:\\.\\d+)?\\s*g\\s+(?:${labelPattern})\\b(?!\\s*[- ]?free\\b)`,
    "i",
  );
  return labelFirst.test(text) || valueFirst.test(text);
}

function hasCompleteNutrition(text: string): boolean {
  return (
    hasEnergyFigure(text) &&
    hasMacroFigure(text, "protein") &&
    hasMacroFigure(text, "carbs?|carbohydrates?") &&
    hasMacroFigure(text, "fat")
  );
}

function snippetsText(results: SearchResultItem[]): string {
  return results
    .map((r) => `${r.title} ${r.url} ${r.content || r.snippet}`.trim())
    .join("\n");
}

async function timedFetch(
  fetchImpl: typeof fetch,
  url: string,
  body: unknown,
  apiKey: string,
  timeoutMs: number,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Search provider responded with HTTP ${res.status}.`);
    return (await res.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

function normalizeResults(payload: unknown): SearchResultItem[] {
  const raw = (payload as { results?: unknown })?.results;
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_RESULTS).map((entry) => {
    const r = (entry ?? {}) as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    return {
      url: str(r.url),
      title: str(r.title),
      content: str(r.content) || str(r.snippet) || str(r.text),
      snippet: str(r.snippet) || str(r.content) || str(r.text),
    };
  });
}

function scrapedText(payload: unknown): string {
  const p = payload as { data?: Record<string, unknown>; markdown?: unknown; content?: unknown };
  const data = p?.data ?? {};
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return str(data.markdown) || str(data.content) || str(p?.markdown) || str(p?.content) || str(data.text);
}

export async function searchWeb(text: string, deps: SearchWebDeps = {}): Promise<SearchWebResult> {
  const env = deps.env ?? process.env;
  const fetchImpl = deps.fetchImpl ?? fetch;
  const forceWebSearch = deps.forceWebSearch ?? false;

  if (!shouldSearchWeb(text, forceWebSearch)) {
    return { status: "skipped", context: null, noWebResult: false, results: [] };
  }

  const tavilyKey = env.TAVILY_API_KEY?.trim();
  if (!tavilyKey) return failed("error");

  let results: SearchResultItem[];
  try {
    const payload = await timedFetch(
      fetchImpl,
      TAVILY_URL,
      {
        api_key: tavilyKey,
        query: `${text} nutrition Australia per 100g kcal protein carbs fat`,
        max_results: MAX_RESULTS,
        include_domains: [],
      },
      tavilyKey,
      TAVILY_TIMEOUT_MS,
    );
    results = normalizeResults(payload);
  } catch {
    return failed("error");
  }

  if (results.length === 0) return failed("empty", results);

  const snippets = snippetsText(results);
  if (hasCompleteNutrition(snippets)) {
    return {
      status: "ok",
      context: snippets.slice(0, MAX_CONTEXT_CHARS),
      noWebResult: false,
      results,
    };
  }

  // Sparse snippets: scrape at most 1 candidate URL, selectively (U5).
  const firecrawlKey = env.FIRECRAWL_API_KEY?.trim();
  const candidate = results.find((r) => r.url);
  if (!firecrawlKey || !candidate) return failed("error", results);

  try {
    const payload = await timedFetch(
      fetchImpl,
      FIRECRAWL_URL,
      { url: candidate.url, formats: ["markdown"] },
      firecrawlKey,
      FIRECRAWL_TIMEOUT_MS,
    );
    const text = scrapedText(payload);
    if (!text.trim()) return failed("error", results);
    const header = `${candidate.title} ${candidate.url}\n`;
    const context = `${header}${text}`.slice(0, MAX_CONTEXT_CHARS);
    return { status: "ok", context, noWebResult: false, results };
  } catch {
    return failed("error", results);
  }
}
