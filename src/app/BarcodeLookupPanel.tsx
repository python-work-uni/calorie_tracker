"use client";

import { useEffect, useRef, useState } from "react";
import { savePantryItemAction } from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import {
  r1,
  todayKey,
  type BarcodeLookupState,
  type BarcodeProductClient,
  type PreviewState,
} from "./dashboard-shared";

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

// Phase 10: barcode lookup/results/preview/pantry UI is client-loaded on
// demand when the Barcode panel opens, keeping it out of the initial bundle.
export default function BarcodeLookupPanel({
  barcodeInput,
  request,
  date,
  onPreview,
  onSnapshot,
  onAnnounce,
  onManualPrefill,
  onOpenLabelPhoto,
  onFavoritesChanged,
}: {
  barcodeInput: string;
  request: { barcode: string; nonce: number } | null;
  date: string;
  onPreview: (preview: PreviewState) => void;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onAnnounce: (message: string) => void;
  onManualPrefill: (partial: Record<string, unknown> | null) => void;
  onOpenLabelPhoto: () => void;
  onFavoritesChanged: () => void;
}) {
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const barcodeBusyRef = useRef(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [barcodeResult, setBarcodeResult] = useState<BarcodeLookupState | null>(null);
  const [barcodeGrams, setBarcodeGrams] = useState("");
  const [barcodePantryMsg, setBarcodePantryMsg] = useState<string | null>(null);
  const [barcodeSaving, setBarcodeSaving] = useState(false);
  const barcodeSavingRef = useRef(false);

  async function runBarcodeLookup(rawOverride?: string) {
    if (barcodeBusyRef.current) return;
    const raw = rawOverride ?? barcodeInput;
    barcodeBusyRef.current = true;
    setBarcodeBusy(true);
    setBarcodeError(null);
    setBarcodePantryMsg(null);
    onAnnounce("Looking up barcode…");
    try {
      const res = await fetch("/api/barcode/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ barcode: raw }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data) {
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "Barcode lookup is unavailable right now. Please photograph the nutrition label or enter the item manually.";
        setBarcodeResult(null);
        setBarcodeError(message);
        onAnnounce("Barcode lookup failed. Please try again.");
        return;
      }
      setBarcodeResult({
        found: data.found === true,
        source: typeof data.source === "string" ? data.source : "none",
        barcode: typeof data.barcode === "string" ? data.barcode : raw,
        product:
          data.product && typeof data.product === "object"
            ? (data.product as BarcodeProductClient)
            : null,
        suggestLabelPhoto: data.suggestLabelPhoto === true,
        message: typeof data.message === "string" ? data.message : undefined,
      });
      onAnnounce(data.found === true ? "Barcode product found." : "Barcode not found.");
    } catch {
      setBarcodeResult(null);
      setBarcodeError(
        "Could not reach barcode lookup. Please photograph the nutrition label or enter the item manually.",
      );
      onAnnounce("Barcode lookup failed. Please try again.");
    } finally {
      barcodeBusyRef.current = false;
      setBarcodeBusy(false);
    }
  }

  useEffect(() => {
    if (!request) return;
    const timer = setTimeout(() => {
      void runBarcodeLookup(request.barcode);
    }, 0);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request?.nonce]);

  function continueBarcodeToPreview() {
    const result = barcodeResult;
    if (!result?.found || !result.product) return;
    const grams = Number(barcodeGrams);
    if (!Number.isFinite(grams) || grams <= 0) {
      setBarcodeError("Enter a positive grams eaten value.");
      return;
    }
    const product = result.product;
    const ratio = grams / 100;
    const r2 = (n: number) => Math.round(n * 100) / 100;
    setBarcodeError(null);
    onPreview({
      mode: "barcode",
      items: [
        {
          name: product.name,
          kcal: String(r2(product.kcalPer100g * ratio)),
          proteinG: String(r2(product.proteinPer100g * ratio)),
          carbsG: String(r2(product.carbsPer100g * ratio)),
          fatG: String(r2(product.fatPer100g * ratio)),
          grams: String(grams),
          quantity: "",
          unit: "",
          assumptionNote: product.assumptionNote ?? "",
        },
      ],
      searchStatus: result.source === "tavily" ? "web-backed" : "open-food-facts",
      providerUsed: result.source,
      fallbackUsed: false,
      flaggedFields: [],
      hasMissingRequiredValues: false,
      pantryCandidate: {
        name: product.name,
        brand: product.brand ?? null,
        barcode: product.barcode ?? result.barcode,
        kcalPer100g: product.kcalPer100g,
        proteinPer100g: product.proteinPer100g,
        carbsPer100g: product.carbsPer100g,
        fatPer100g: product.fatPer100g,
        defaultServingGrams: product.defaultServingGrams,
        assumptionNote: product.assumptionNote ?? null,
      },
    });
  }

  async function saveBarcodeProductToPantry() {
    if (barcodeSavingRef.current) return;
    const product = barcodeResult?.product;
    if (!product || !barcodeResult) return;
    barcodeSavingRef.current = true;
    setBarcodeSaving(true);
    setBarcodePantryMsg(null);
    onAnnounce("Saving product to Favorites/Pantry…");
    try {
      const result = await savePantryItemAction(
        {
          name: product.name,
          brand: product.brand ?? null,
          barcode: product.barcode ?? barcodeResult.barcode,
          kcalPer100g: product.kcalPer100g,
          proteinPer100g: product.proteinPer100g,
          carbsPer100g: product.carbsPer100g,
          fatPer100g: product.fatPer100g,
          defaultServingGrams: product.defaultServingGrams,
          assumptionNote: product.assumptionNote ?? null,
        },
        date,
        todayKey(),
      );
      onSnapshot(result);
      setBarcodePantryMsg("Saved to Favorites/Pantry.");
      onAnnounce("Product saved.");
      onFavoritesChanged();
    } catch {
      setBarcodePantryMsg("Could not save to Favorites/Pantry.");
      onAnnounce("Could not save product. Please try again.");
    } finally {
      barcodeSavingRef.current = false;
      setBarcodeSaving(false);
    }
  }

  return (
    <div style={{ display: "grid", gap: 8 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void runBarcodeLookup()}
          disabled={barcodeBusy}
          aria-busy={barcodeBusy ? "true" : undefined}
        >
          {barcodeBusy ? <><Spinner />Looking up…</> : "Look up barcode"}
        </button>
      </div>
      {barcodeError ? (
        <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{barcodeError}</p>
      ) : null}
      {barcodeResult?.suggestLabelPhoto ? (
        <div style={{ display: "grid", gap: 8 }}>
          <p role="alert" style={{ margin: 0 }}>
            {barcodeResult.message ?? "Barcode not found. Photograph the nutrition label instead."}
          </p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenLabelPhoto}
            >
              Photograph nutrition label
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => onManualPrefill(null)}>
              Enter manually
            </button>
          </div>
        </div>
      ) : null}
      {barcodeResult?.found && barcodeResult.product ? (
        <div style={{ display: "grid", gap: 8, borderTop: "1px solid var(--border)", paddingTop: 10 }}>
          <p style={{ margin: 0 }}>
            <strong>{barcodeResult.product.name}</strong>
            {barcodeResult.product.brand ? ` · ${barcodeResult.product.brand}` : ""}
          </p>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Source:{" "}
            {barcodeResult.source === "open_food_facts"
              ? "Open Food Facts"
              : barcodeResult.source === "tavily"
                ? "Tavily web search"
                : barcodeResult.source}
          </p>
          <p className="muted" style={{ margin: 0, fontSize: 13 }}>
            Per 100g: {r1(barcodeResult.product.kcalPer100g)} kcal · P{" "}
            {r1(barcodeResult.product.proteinPer100g)}g · C{" "}
            {r1(barcodeResult.product.carbsPer100g)}g · F{" "}
            {r1(barcodeResult.product.fatPer100g)}g
          </p>
          {barcodeResult.product.assumptionNote &&
          barcodeResult.product.assumptionNote !== barcodeResult.product.name ? (
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {barcodeResult.product.assumptionNote}
            </p>
          ) : null}
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Grams eaten
            <input
              type="number"
              step="any"
              min="0"
              value={barcodeGrams}
              onChange={(e) => setBarcodeGrams(e.target.value)}
            />
          </label>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn btn-primary" onClick={continueBarcodeToPreview}>
              Continue to Preview
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={barcodeSaving}
              aria-busy={barcodeSaving ? "true" : undefined}
              onClick={() => void saveBarcodeProductToPantry()}
            >
              {barcodeSaving ? <><Spinner />Saving…</> : "Save to Favorites/Pantry"}
            </button>
          </div>
          {barcodePantryMsg ? <p role="status" style={{ margin: 0 }}>{barcodePantryMsg}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
