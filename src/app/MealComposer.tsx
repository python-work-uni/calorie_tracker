"use client";

import { useEffect, useRef, useState } from "react";

export interface MealComposerHandle {
  setMealText: (text: string) => void;
  clear: () => void;
}

// Phase 10 (P10-AC-2): the fixed bottom meal composer owns its own text and
// Force web search state so typing/toggling never rerenders the dashboard
// sections, entries or forms above it.
export function MealComposer({
  apiRef,
  estimateBusy,
  onEstimate,
  onOpenPhoto,
  onOpenBarcode,
  onVoice,
}: {
  apiRef?: { current: MealComposerHandle | null };
  estimateBusy: boolean;
  onEstimate: (text: string, forceWebSearch: boolean) => void;
  onOpenPhoto: () => void;
  onOpenBarcode: () => void;
  onVoice: () => void;
}) {
  const [mealText, setMealText] = useState("");
  const [forceWebSearch, setForceWebSearch] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!apiRef) return;
    apiRef.current = { setMealText, clear: () => setMealText("") };
    return () => {
      apiRef.current = null;
    };
  }, [apiRef]);

  // Publish the dynamic fixed-composer height so the Undo toast can sit
  // directly above it at any textarea size / safe-area inset (P6-AC-6).
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) {
        document.documentElement.style.setProperty("--composer-height", `${h}px`);
      }
    };
    update();
    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== "undefined") {
      observer = new ResizeObserver(update);
      observer.observe(el);
    }
    window.addEventListener("resize", update);
    return () => {
      if (observer) observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, []);

  return (
    <div ref={rootRef} className="composer meal-composer">
      <label>
        Meal description
        <textarea
          rows={2}
          value={mealText}
          onChange={(e) => setMealText(e.target.value)}
          placeholder="e.g. 200g chicken breast and a bowl of white rice"
        />
      </label>
      <label className="check-label force-web-search-label">
        <input
          type="checkbox"
          checked={forceWebSearch}
          onChange={(e) => setForceWebSearch(e.target.checked)}
        />
        Force web search
      </label>
      <div className="composer-actions">
        <a href="#manual-entry" className="btn btn-secondary">
          Manual
        </a>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => onEstimate(mealText, forceWebSearch)}
          disabled={estimateBusy || !mealText.trim()}
          aria-busy={estimateBusy ? "true" : undefined}
        >
          {estimateBusy ? <><span className="spinner" data-spinner aria-hidden="true" />Estimating…</> : "Estimate"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onOpenPhoto}
        >
          Photo
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={onOpenBarcode}
        >
          Barcode
        </button>
        <button type="button" className="btn btn-secondary" onClick={onVoice}>
          Voice
        </button>
      </div>
    </div>
  );
}
