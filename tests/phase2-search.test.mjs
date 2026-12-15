import { test } from "node:test";
import assert from "node:assert/strict";
import { loadModule } from "./helpers.mjs";

// Phase 2 / P2-T2 (AC-3, AC-23, AC-33, AC-34; U5 budgets in TASKS.md).
// Contracts assumed (see TASKS.md "Phase 2 acceptance tests"):
// - src/lib/search/classifier.ts exports shouldSearchWeb(text, forceWebSearch).
// - src/lib/search/web-search.ts exports searchWeb(text, deps?) with
//   deps = { fetchImpl, env, forceWebSearch }, resolving
//   { status: "skipped"|"ok"|"empty"|"error", context, noWebResult, results }
//   and never throwing on provider/search failure.

const TAVILY_KEY = "test-key-tavily-0003";
const FIRECRAWL_KEY = "test-key-firecrawl-0004";
const envWithKeys = { TAVILY_API_KEY: TAVILY_KEY, FIRECRAWL_API_KEY: FIRECRAWL_KEY };

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function tavilyResult(overrides = {}) {
  return {
    url: "https://www.woolworths.com.au/shop/productdetails/example",
    title: "Example product",
    content:
      "Nutrition per 100g: energy 900kJ, protein 20g, carbs 10g, fat 5g, 215 kcal per 100g serving.",
    snippet:
      "Nutrition per 100g: energy 900kJ, protein 20g, carbs 10g, fat 5g, 215 kcal per 100g serving.",
    ...overrides,
  };
}

test("AC-33/P2-T2: classifier searches for AU branded supermarket products and takeaway chains, case-insensitively", async () => {
  const { shouldSearchWeb } = await loadModule("../src/lib/search/classifier.ts", [
    "shouldSearchWeb",
  ]);
  const branded = [
    "Woolworths macro protein bar",
    "coles deli leg ham 200g",
    "Aldi Luv'a'Latte iced coffee",
    "Guzman y Gomez burrito",
    "Grill'd healthy burger",
    "McDonald's Big Mac",
    "Hungry Jack's Whopper",
    "woolworths home brand cheese",
  ];
  for (const text of branded) {
    assert.equal(shouldSearchWeb(text, false), true, `expected search for branded item: ${text}`);
  }
});

test("AC-33/P2-T2: classifier skips basic whole foods, and Force web search overrides the skip", async () => {
  const { shouldSearchWeb } = await loadModule("../src/lib/search/classifier.ts", [
    "shouldSearchWeb",
  ]);
  const wholeFoods = [
    "200g chicken breast and a bowl of white rice",
    "2 eggs",
    "150g broccoli",
    "1 flat white",
  ];
  for (const text of wholeFoods) {
    assert.equal(shouldSearchWeb(text, false), false, `expected no auto search for whole food: ${text}`);
    assert.equal(shouldSearchWeb(text, true), true, `Force web search must override the skip: ${text}`);
  }
});

test("AC-33/P2-T2: whole-food text skips search entirely (zero HTTP calls, status skipped)", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    throw new Error("fetch must not be called for a skipped search");
  };
  const result = await searchWeb("200g chicken breast and a bowl of white rice", {
    fetchImpl,
    env: envWithKeys,
    forceWebSearch: false,
  });
  assert.equal(calls, 0);
  assert.equal(result.status, "skipped");
  assert.equal(result.context, null);
  assert.equal(result.noWebResult, false, "a deliberately skipped search is not a failed search (AC-34)");
});

test("AC-33/U5/P2-T2: complete Tavily snippets return ok context, cap results at 5, and never call Firecrawl", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init, body: JSON.parse(init.body ?? "{}") });
    return jsonResponse({ results: [tavilyResult(), tavilyResult({ url: "https://example.test/other" })] });
  };
  const result = await searchWeb("Woolworths macro protein bar", {
    fetchImpl,
    env: envWithKeys,
    forceWebSearch: false,
  });
  assert.equal(result.status, "ok");
  assert.equal(result.noWebResult, false);
  assert.ok(
    typeof result.context === "string" && result.context.includes("215 kcal"),
    "ok context must contain the grounded nutrition figures from the snippets"
  );
  assert.equal(result.results.length, 2);
  const tavilyCalls = calls.filter((c) => c.url.includes("api.tavily.com"));
  const firecrawlCalls = calls.filter((c) => c.url.includes("api.firecrawl.dev"));
  assert.equal(tavilyCalls.length, 1, "exactly one Tavily call");
  assert.ok(
    tavilyCalls[0].url.startsWith("https://api.tavily.com/search"),
    "Tavily search must use https://api.tavily.com/search"
  );
  assert.ok(
    (tavilyCalls[0].body.max_results ?? 99) <= 5,
    "U5 caps Tavily at max 5 results"
  );
  assert.ok(
    tavilyCalls[0].init.signal instanceof AbortSignal,
    "Tavily call must carry an AbortSignal for the U5 6s timeout"
  );
  assert.equal(firecrawlCalls.length, 0, "Firecrawl must not run when snippets already carry kcal/kJ + macros");
});

test("AC-33/U5/P2-T2: sparse Tavily snippets trigger Firecrawl for at most 1 URL, with scraped text truncated to 4000 chars", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  const longScrape = `Nutrition per 100g 900kJ protein 20g carbs 10g fat 5g ${"x".repeat(5000)}`;
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body ?? "{}");
    calls.push({ url: String(url), init, body });
    if (String(url).includes("api.tavily.com")) {
      return jsonResponse({
        results: [
          tavilyResult({ content: "Product page with no figures.", snippet: "Product page." }),
          tavilyResult({ url: "https://example.test/b", content: "Also sparse.", snippet: "Sparse." }),
          tavilyResult({ url: "https://example.test/c", content: "Sparse too.", snippet: "Sparse." }),
        ],
      });
    }
    return jsonResponse({
      success: true,
      data: { markdown: longScrape, content: longScrape },
    });
  };
  const result = await searchWeb("Coles deli leg ham", {
    fetchImpl,
    env: envWithKeys,
    forceWebSearch: false,
  });
  const firecrawlCalls = calls.filter((c) => c.url.includes("api.firecrawl.dev"));
  assert.equal(firecrawlCalls.length, 1, "sparse snippets must trigger exactly one selective Firecrawl scrape");
  assert.ok(
    firecrawlCalls[0].url.startsWith("https://api.firecrawl.dev/v1/scrape"),
    "Firecrawl scrape must use https://api.firecrawl.dev/v1/scrape"
  );
  const scrapedUrls = firecrawlCalls[0].body.urls ?? (firecrawlCalls[0].body.url ? [firecrawlCalls[0].body.url] : []);
  assert.equal(scrapedUrls.length, 1, "U5 caps Firecrawl at max 1 URL per request");
  assert.equal(result.status, "ok");
  assert.equal(result.noWebResult, false);
  assert.ok(result.context.includes("900kJ"), "context must include the scraped nutrition figures");
  assert.ok(
    result.context.length <= 4000,
    `scraped context must be truncated to 4000 chars, got ${result.context.length}`
  );
});

test("AC-34/P2-T2: zero Tavily results fall through as { status: empty, context: null, noWebResult: true } without throwing or scraping", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(String(url));
    return jsonResponse({ results: [] });
  };
  const result = await searchWeb("Woolworths obscure brand xyz", {
    fetchImpl,
    env: envWithKeys,
    forceWebSearch: false,
  });
  assert.equal(result.status, "empty");
  assert.equal(result.context, null);
  assert.equal(result.noWebResult, true);
  assert.equal(calls.filter((u) => u.includes("firecrawl")).length, 0, "no Firecrawl scrape without candidate URLs");
});

test("AC-34/P2-T2: Tavily HTTP error, timeout, and missing key all fall through with noWebResult: true and never throw", async () => {
  const { searchWeb } = await loadModule("../src/lib/search/web-search.ts", [
    "searchWeb",
  ]);

  const httpError = await searchWeb("Woolworths macro bar", {
    fetchImpl: async () => jsonResponse({ error: "down" }, 500),
    env: envWithKeys,
    forceWebSearch: false,
  });
  assert.equal(httpError.status, "error");
  assert.equal(httpError.context, null);
  assert.equal(httpError.noWebResult, true);

  const timeout = await searchWeb("Woolworths macro bar", {
    fetchImpl: async () => {
      const err = new Error("timed out");
      err.name = "TimeoutError";
      throw err;
    },
    env: envWithKeys,
    forceWebSearch: false,
  });
  assert.equal(timeout.status, "error");
  assert.equal(timeout.context, null);
  assert.equal(timeout.noWebResult, true);

  let calls = 0;
  const noKey = await searchWeb("Woolworths macro bar", {
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ results: [tavilyResult()] });
    },
    env: {},
    forceWebSearch: false,
  });
  assert.equal(calls, 0, "missing Tavily key must make zero HTTP calls");
  assert.ok(
    noKey.status === "empty" || noKey.status === "error",
    `missing key must fall through as empty/error, got ${noKey.status}`
  );
  assert.equal(noKey.context, null);
  assert.equal(noKey.noWebResult, true);
});
