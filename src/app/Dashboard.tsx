"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  addManualEntries,
  addManualEntry,
  applyGoal,
  changePasscode,
  confirmAiEntries,
  confirmEntryCorrection,
  deleteEntry,
  deleteFavoriteMealAction,
  deletePantryItemAction,
  deleteWeightCheckInAction,
  editEntry,
  getDay,
  getFavoritesAndRecents,
  getTrendsView,
  logWeightCheckIn,
  logout,
  overrideGoal,
  relogFavoriteMeal,
  relogPantryItem,
  relogRecentMeal,
  saveAiSettings,
  saveAutoRecalcTdee,
  saveEntryToFavorites,
  saveFavoriteMealAction,
  saveFoodDefaults,
  saveGroupToFavorites,
  savePantryItemAction,
  saveTheme,
  scaleEntryByGrams,
  scaleEntryByMultiplier,
  undoDeleteEntry,
  type ConfirmedAiItem,
  type DayView,
} from "./actions";
import { calorieColour } from "@/lib/colour";
import { localDateKey, shiftLocalDate } from "@/lib/dates";
import { preparePhotoBatch, type PreparedPhoto } from "@/lib/media/image-compress";
import { detectFirstBarcodeFromImage } from "@/lib/barcode/decoder";
import {
  ACTIVITY_LEVELS,
  calculateTdee,
  goalFromSelection,
  type DailyGoal,
  type GoalSelection,
  type TdeeProfile,
  type TdeeResult,
} from "@/lib/tdee";

type FavoritesData = Awaited<ReturnType<typeof getFavoritesAndRecents>>;
type TrendsData = Awaited<ReturnType<typeof getTrendsView>>;

const r1 = (n: number) => Math.round(n * 10) / 10;
const r0 = (n: number) => Math.round(n);

function todayKey(): string {
  return localDateKey(new Date(), Intl.DateTimeFormat().resolvedOptions().timeZone);
}

// Applies the persisted theme preference to <html> (AC-31). "system"
// removes the attribute so the CSS prefers-color-scheme rules apply
// (AMOLED true-black in dark mode).
function applyThemeSetting(t: "system" | "light" | "dark") {
  const root = document.documentElement;
  if (t === "system") delete root.dataset.theme;
  else root.dataset.theme = t;
}

interface PreviewItem {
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

interface PreviewPantryCandidate {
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

interface PreviewState {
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

interface AiErrorState {
  message: string;
  partialManual: Record<string, unknown> | null;
}

interface BarcodeProductClient {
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

interface BarcodeLookupState {
  found: boolean;
  source: string;
  barcode: string;
  product: BarcodeProductClient | null;
  suggestLabelPhoto: boolean;
  message?: string;
}

interface RetainedAudio {
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(reader.error ?? new Error("Could not read recording."));
    reader.readAsDataURL(blob);
  });
}

function fieldDisplayName(field: string): string {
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

function flaggedFieldToPreviewKey(field: string): "name" | "kcal" | "proteinG" | "carbsG" | "fatG" | null {
  if (field === "kcal" || field === "kcalPer100g" || field === "energyKjPer100g" || field === "energy") {
    return "kcal";
  }
  if (field === "proteinG" || field === "proteinPer100g" || field === "protein") return "proteinG";
  if (field === "carbsG" || field === "carbsPer100g" || field === "carbs") return "carbsG";
  if (field === "fatG" || field === "fatPer100g" || field === "fat") return "fatG";
  return null;
}

function derivePantryCandidate(preview: PreviewState): PreviewPantryCandidate | null {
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

function previewHasMissingRequiredValues(items: PreviewItem[]): boolean {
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

function toPreviewItem(item: Record<string, unknown>): PreviewItem {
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

function fromPreviewItem(item: PreviewItem): ConfirmedAiItem {
  const grams = item.grams ? Number(item.grams) : null;
  return {
    name: item.name.trim(),
    kcal: Number(item.kcal || 0),
    proteinG: Number(item.proteinG || 0),
    carbsG: Number(item.carbsG || 0),
    fatG: Number(item.fatG || 0),
    grams,
    quantity: grams ? null : item.quantity ? Number(item.quantity) : null,
    unit: grams ? null : item.unit.trim() ? item.unit.trim() : null,
    assumptionNote: item.assumptionNote || null,
  };
}

function searchBadgeText(searchStatus: string): string {
  if (searchStatus === "web-backed") return "web-backed";
  if (searchStatus === "no-web-result") return "No web result found";
  if (searchStatus === "ai-only") return "AI-only";
  if (searchStatus === "open-food-facts") return "Open Food Facts";
  return searchStatus;
}

function IconChevronLeft() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m15 18-6-6 6-6" />
    </svg>
  );
}

function IconChevronRight() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20 6 9 17l-5-5" />
    </svg>
  );
}

function IconFlame() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />
    </svg>
  );
}

function IconPencil() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z" />
    </svg>
  );
}

function IconCamera() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" />
      <circle cx="12" cy="13" r="3" />
    </svg>
  );
}

function IconBarcode() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 6v12M8 6v12M12 6v12M16 6v12M20 6v12" />
    </svg>
  );
}

function IconMic() {
  return (
    <svg className="icon" aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z" />
      <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
      <path d="M12 19v3" />
    </svg>
  );
}

export default function Dashboard() {
  const [date, setDate] = useState<string>(() => todayKey());
  const [day, setDay] = useState<DayView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [undoId, setUndoId] = useState<string | null>(null);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Phase 4 Favorites/Pantry/Recent panel and History & Trends state (P4-T6/T7).
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [favoritesData, setFavoritesData] = useState<FavoritesData | null>(null);
  const [favoritesError, setFavoritesError] = useState<string | null>(null);
  const [trends, setTrends] = useState<TrendsData | null>(null);
  const [trendsError, setTrendsError] = useState<string | null>(null);

  // Phase 2 AI text logging / correction state (P2-T6, P2-T7).
  const [mealText, setMealText] = useState("");
  const [forceWebSearch, setForceWebSearch] = useState(false);
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [estimateError, setEstimateError] = useState<AiErrorState | null>(null);
  const [correctingEntry, setCorrectingEntry] = useState<DayView["entries"][number] | null>(null);
  const [correctionText, setCorrectionText] = useState("");
  const [correctionForce, setCorrectionForce] = useState(false);
  const [correctionError, setCorrectionError] = useState<AiErrorState | null>(null);
  const [manualPrefill, setManualPrefill] = useState<{
    nonce: number;
    values: Record<string, unknown>;
  } | null>(null);

  // Phase 3 photo capture state (P3-T6).
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoMode, setPhotoMode] = useState<"label" | "meal">("label");
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPrepared, setPhotoPrepared] = useState<PreparedPhoto[] | null>(null);
  const [photoGrams, setPhotoGrams] = useState("");
  const [photoNote, setPhotoNote] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const [photoError, setPhotoError] = useState<{ message: string; partialManual: Record<string, unknown> | null } | null>(null);

  // Phase 3 barcode scanner state (P3-T7).
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [barcodeResult, setBarcodeResult] = useState<BarcodeLookupState | null>(null);
  const [barcodeGrams, setBarcodeGrams] = useState("");
  const [barcodePantryMsg, setBarcodePantryMsg] = useState<string | null>(null);
  const [barcodeCameraActive, setBarcodeCameraActive] = useState(false);
  const barcodeVideoRef = useRef<HTMLVideoElement | null>(null);
  const barcodeStreamRef = useRef<MediaStream | null>(null);
  const barcodeScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeScanBusyRef = useRef(false);

  // Phase 3 in-app voice capture state (P3-T8).
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceAudio, setVoiceAudio] = useState<RetainedAudio | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceStartedAtRef = useRef<number>(0);

  const load = useCallback(async (d: string) => {
    try {
      const deviceToday = todayKey();
      const [dayView, trendsView] = await Promise.all([getDay(d, deviceToday), getTrendsView(d)]);
      setDay(dayView);
      setTrends(trendsView);
      setTrendsError(null);
      setError(null);
    } catch {
      setError("Could not load this day. Your entries were not changed — please reload.");
    }
  }, []);

  const loadFavorites = useCallback(async () => {
    try {
      setFavoritesData(await getFavoritesAndRecents());
      setFavoritesError(null);
    } catch {
      setFavoritesError("Could not load Favorites & Recent right now.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const initialToday = todayKey();
    getDay(initialToday, initialToday)
      .then((d) => {
        if (!cancelled) {
          setDay(d);
          setError(null);
          applyThemeSetting(d.settings.theme);
          void getTrendsView(initialToday)
            .then((view) => {
              if (!cancelled) setTrends(view);
            })
            .catch(() => {
              if (!cancelled) setTrendsError("Could not load History & Trends right now.");
            });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError("Could not load this day. Your entries were not changed — please reload.");
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      if (barcodeScanTimerRef.current !== null) {
        clearTimeout(barcodeScanTimerRef.current);
        barcodeScanTimerRef.current = null;
      }
      if (barcodeStreamRef.current) {
        for (const track of barcodeStreamRef.current.getTracks()) track.stop();
        barcodeStreamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!barcodeCameraActive) return;
    const video = barcodeVideoRef.current;
    const stream = barcodeStreamRef.current;
    if (!video || !stream) return;
    video.srcObject = stream;
    const playResult = video.play();
    if (playResult && typeof playResult.catch === "function") playResult.catch(() => {});

    let cancelled = false;
    const scanFrame = async () => {
      if (cancelled) return;
      if (!barcodeScanBusyRef.current && video.readyState >= 2 && video.videoWidth > 0) {
        barcodeScanBusyRef.current = true;
        try {
          const raw = await detectFirstBarcodeFromImage(video);
          if (raw && !cancelled) {
            setBarcodeInput(raw);
            stopBarcodeCamera();
            await runBarcodeLookup(raw);
            return;
          }
        } catch {
          // Decoder may not be ready yet; keep polling the live stream.
        } finally {
          barcodeScanBusyRef.current = false;
        }
      }
      if (!cancelled) {
        barcodeScanTimerRef.current = setTimeout(() => {
          void scanFrame();
        }, 250);
      }
    };
    void scanFrame();
    return () => {
      cancelled = true;
      if (barcodeScanTimerRef.current !== null) {
        clearTimeout(barcodeScanTimerRef.current);
        barcodeScanTimerRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [barcodeCameraActive]);

  const totals = useMemo(() => {
    const entries = day?.entries ?? [];
    return entries.reduce(
      (acc, e) => ({
        kcal: acc.kcal + e.kcal,
        proteinG: acc.proteinG + e.proteinG,
        carbsG: acc.carbsG + e.carbsG,
        fatG: acc.fatG + e.fatG,
      }),
      { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );
  }, [day]);

  async function refresh() {
    if (date) await load(date);
    if (favoritesOpen) await loadFavorites();
  }

  async function toggleFavorites() {
    const next = !favoritesOpen;
    setFavoritesOpen(next);
    if (next) await loadFavorites();
  }

  async function onDelete(id: string) {
    await deleteEntry(id);
    setUndoId(id);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoId(null), 10000);
    await refresh();
  }

  async function onUndo(id: string) {
    await undoDeleteEntry(id);
    setUndoId(null);
    await refresh();
  }

  async function callEstimate() {
    setEstimateError(null);
    try {
      const res = await fetch("/api/ai/estimate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: mealText, forceWebSearch }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data || !Array.isArray(data.items)) {
        setEstimateError({
          message:
            typeof data?.error === "string" && data.error
              ? data.error
              : "The AI provider could not estimate that meal right now. Your text has been kept — please retry, or enter it manually.",
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        return;
      }
      setPreview({
        mode: "estimate",
        items: (data.items as Array<Record<string, unknown>>).map(toPreviewItem),
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
      });
    } catch {
      setEstimateError({
        message:
          "Could not reach the AI provider. Your text has been kept — please retry, or enter it manually.",
        partialManual: null,
      });
    }
  }

  async function callCorrect() {
    if (!correctingEntry) return;
    const entry = correctingEntry;
    setCorrectionError(null);
    try {
      const res = await fetch("/api/ai/correct", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          entryId: entry.id,
          correctionText,
          forceWebSearch: correctionForce,
        }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      const item = data?.item as Record<string, unknown> | undefined;
      if (!res.ok || !data || !item) {
        setCorrectionError({
          message:
            typeof data?.error === "string" && data.error
              ? data.error
              : "The AI provider could not correct that entry right now. Your correction has been kept — please retry.",
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        return;
      }
      setPreview({
        mode: "correction",
        items: [toPreviewItem(item)],
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
        originalEntryId: entry.id,
        originalKcal: entry.kcal,
      });
      setCorrectingEntry(null);
    } catch {
      setCorrectionError({
        message:
          "Could not reach the AI provider. Your correction has been kept — please retry.",
        partialManual: null,
      });
    }
  }

  function startCorrection(entry: DayView["entries"][number]) {
    setCorrectingEntry(entry);
    setCorrectionText("");
    setCorrectionForce(false);
    setCorrectionError(null);
    setPreview(null);
  }

  function enterManuallyFrom(partialManual: Record<string, unknown> | null) {
    setManualPrefill({
      nonce: Date.now(),
      values: partialManual ?? {},
    });
    document.getElementById("manual-entry")?.scrollIntoView({ behavior: "smooth" });
  }

  function enterManually() {
    enterManuallyFrom(estimateError?.partialManual ?? null);
  }

  function onPhotoFilesChange(files: FileList | null) {
    const next = Array.from(files ?? []);
    if (photoPrepared) {
      for (const p of photoPrepared) URL.revokeObjectURL(p.previewUrl);
    }
    setPhotoPrepared(null);
    setPhotoFiles(next);
    setPhotoError(null);
  }

  async function analyzePhoto() {
    setPhotoError(null);
    setPhotoBusy(true);
    try {
      if (photoFiles.length === 0) {
        setPhotoError({ message: "Select at least one photo first.", partialManual: null });
        return;
      }
      let prepared = photoPrepared;
      if (!prepared) {
        prepared = await preparePhotoBatch(photoFiles);
        setPhotoPrepared(prepared);
      }
      const payload: Record<string, unknown> = {
        mode: photoMode,
        photos: prepared.map((p) => ({
          mimeType: p.mimeType,
          dataBase64: p.dataBase64,
          sizeBytes: p.sizeBytes,
        })),
      };
      if (photoMode === "label") {
        payload.gramsEaten = Number(photoGrams);
      } else if (photoNote.trim()) {
        payload.note = photoNote;
      }
      const res = await fetch("/api/ai/photo", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data || !Array.isArray(data.items)) {
        setPhotoError({
          message:
            typeof data?.error === "string" && data.error
              ? data.error
              : "The vision provider could not analyze those photos right now. Your photos have been kept — please retry, or enter the item manually.",
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        return;
      }
      setPreview({
        mode: "photo",
        items: (data.items as Array<Record<string, unknown>>).map(toPreviewItem),
        searchStatus: typeof data.mode === "string" ? `photo (${data.mode})` : "photo",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
        flaggedFields: Array.isArray(data.flaggedFields)
          ? data.flaggedFields.filter((f): f is string => typeof f === "string")
          : [],
        hasMissingRequiredValues: data.hasMissingRequiredValues === true,
        pantryCandidate:
          data.pantryCandidate &&
          typeof data.pantryCandidate === "object" &&
          !Array.isArray(data.pantryCandidate)
            ? (data.pantryCandidate as PreviewPantryCandidate)
            : null,
      });
    } catch (err) {
      setPhotoError({
        message:
          err instanceof Error && err.message
            ? err.message
            : "Could not analyze those photos. Your photos have been kept — please retry, or enter the item manually.",
        partialManual: null,
      });
    } finally {
      setPhotoBusy(false);
    }
  }

  function stopBarcodeCamera() {
    if (barcodeScanTimerRef.current !== null) {
      clearTimeout(barcodeScanTimerRef.current);
      barcodeScanTimerRef.current = null;
    }
    barcodeScanBusyRef.current = false;
    if (barcodeVideoRef.current) {
      barcodeVideoRef.current.srcObject = null;
    }
    if (barcodeStreamRef.current) {
      for (const track of barcodeStreamRef.current.getTracks()) track.stop();
      barcodeStreamRef.current = null;
    }
    setBarcodeCameraActive(false);
  }

  async function startBarcodeCamera() {
    setBarcodeError(null);
    setBarcodePantryMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setBarcodeError(
        "Camera access is not available in this browser. Enter the barcode number manually or upload a barcode image.",
      );
      return;
    }
    stopBarcodeCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: false,
      });
      barcodeStreamRef.current = stream;
      setBarcodeCameraActive(true);
    } catch {
      setBarcodeCameraActive(false);
      setBarcodeError(
        "Camera access was denied or unavailable. Enter the barcode number manually or upload a barcode image.",
      );
    }
  }

  async function runBarcodeLookup(rawOverride?: string) {
    const raw = rawOverride ?? barcodeInput;
    stopBarcodeCamera();
    setBarcodeError(null);
    setBarcodePantryMsg(null);
    setBarcodeBusy(true);
    try {
      const res = await fetch("/api/barcode/lookup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ barcode: raw }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data) {
        setBarcodeResult(null);
        setBarcodeError(
          typeof data?.error === "string" && data.error
            ? data.error
            : "Barcode lookup is unavailable right now. Please photograph the nutrition label or enter the item manually.",
        );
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
    } catch {
      setBarcodeResult(null);
      setBarcodeError(
        "Could not reach barcode lookup. Please photograph the nutrition label or enter the item manually.",
      );
    } finally {
      setBarcodeBusy(false);
    }
  }

  async function onBarcodeImageSelected(file: File | null) {
    if (!file) return;
    setBarcodeError(null);
    try {
      const raw = await detectFirstBarcodeFromImage(file);
      if (!raw) {
        setBarcodeError("No barcode found in that image. Try a clearer photo or enter the digits manually.");
        return;
      }
      setBarcodeInput(raw);
      await runBarcodeLookup(raw);
    } catch {
      setBarcodeError("Could not decode that barcode image. Enter the digits manually or photograph the label.");
    }
  }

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
    setPreview({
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

  async function submitVoiceAudio(audio: RetainedAudio) {
    setVoiceBusy(true);
    setVoiceError(null);
    try {
      const audioBase64 = await blobToBase64(audio.blob);
      const res = await fetch("/api/ai/transcribe", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          audioBase64,
          mimeType: audio.mimeType,
          sizeBytes: audio.sizeBytes,
          durationSeconds: audio.durationSeconds,
        }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data || typeof data.transcript !== "string") {
        setVoiceError(
          typeof data?.error === "string" && data.error
            ? data.error
            : "Transcription is unavailable right now. Your recording was kept — retry or type your meal manually.",
        );
        return;
      }
      setMealText(data.transcript);
      setVoiceAudio(null);
    } catch {
      setVoiceError(
        "Could not reach transcription. Your recording was kept — retry or type your meal manually.",
      );
    } finally {
      setVoiceBusy(false);
    }
  }

  function finalizeVoiceRecording() {
    if (voiceTimerRef.current) {
      clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = null;
    }
    setVoiceRecording(false);
    if (voiceStreamRef.current) {
      for (const track of voiceStreamRef.current.getTracks()) track.stop();
      voiceStreamRef.current = null;
    }
    const recorder = recorderRef.current;
    const mimeType = recorder?.mimeType || "audio/webm";
    recorderRef.current = null;
    const blob = new Blob(voiceChunksRef.current, { type: mimeType });
    voiceChunksRef.current = [];
    const durationSeconds = Math.max(1, Math.round((Date.now() - voiceStartedAtRef.current) / 1000));
    if (blob.size <= 0) {
      setVoiceError("No audio was captured. Please try recording again or type your meal manually.");
      return;
    }
    if (blob.size > 3_670_016) {
      setVoiceError("That recording is over 3.5 MB. Please record a shorter clip or type your meal manually.");
      return;
    }
    const audio: RetainedAudio = {
      blob,
      mimeType,
      sizeBytes: blob.size,
      durationSeconds: Math.min(60, durationSeconds),
    };
    setVoiceAudio(audio);
    void submitVoiceAudio(audio);
  }

  async function startVoiceRecording() {
    if (voiceRecording || recorderRef.current) return;
    setVoiceError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
        setVoiceError("Audio recording is not supported here. You can type your meal manually.");
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      voiceStreamRef.current = stream;
      const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      let mimeType = "audio/webm";
      for (const candidate of candidates) {
        if (typeof MediaRecorder.isTypeSupported !== "function" || MediaRecorder.isTypeSupported(candidate)) {
          mimeType = candidate;
          break;
        }
      }
      const recorder = new MediaRecorder(stream, { mimeType });
      recorderRef.current = recorder;
      voiceChunksRef.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size > 0) voiceChunksRef.current.push(event.data);
      };
      recorder.onstop = () => finalizeVoiceRecording();
      recorder.start();
      voiceStartedAtRef.current = Date.now();
      setVoiceElapsed(0);
      setVoiceRecording(true);
      if (voiceTimerRef.current) clearInterval(voiceTimerRef.current);
      voiceTimerRef.current = setInterval(() => {
        const seconds = (Date.now() - voiceStartedAtRef.current) / 1000;
        setVoiceElapsed(Math.floor(seconds));
        if (seconds >= 60 && recorderRef.current && recorderRef.current.state === "recording") {
          recorderRef.current.stop();
        }
      }, 250);
    } catch {
      setVoiceError("Microphone access was denied or is unavailable. You can type your meal manually.");
    }
  }

  function stopVoiceRecording() {
    const recorder = recorderRef.current;
    if (recorder && recorder.state === "recording") recorder.stop();
  }

  function updatePreviewItem(index: number, patch: Partial<PreviewItem>) {
    setPreview((prev) => {
      if (!prev) return prev;
      const items = prev.items.map((it, i) => (i === index ? { ...it, ...patch } : it));
      const next: PreviewState = { ...prev, items };
      if (next.hasMissingRequiredValues && !previewHasMissingRequiredValues(items)) {
        const flaggedKeys = new Set<string>(
          (next.flaggedFields ?? [])
            .map((field) => flaggedFieldToPreviewKey(field))
            .filter((key): key is NonNullable<typeof key> => key !== null),
        );
        const touchesFlagged =
          flaggedKeys.size === 0 || Object.keys(patch).some((key) => flaggedKeys.has(key));
        if (touchesFlagged) next.hasMissingRequiredValues = false;
      }
      return next;
    });
  }

  function removePreviewItem(index: number) {
    setPreview((prev) => {
      if (!prev) return prev;
      const items = prev.items.filter((_, i) => i !== index);
      return items.length > 0 ? { ...prev, items } : null;
    });
  }

  async function confirmPreview() {
    if (!preview) return;
    if (previewHasMissingRequiredValues(preview.items)) {
      setError("Fill in every required preview value before saving.");
      return;
    }
    const items = preview.items
      .filter((it) => it.name.trim())
      .map(fromPreviewItem);
    if (items.length === 0) {
      setError("Preview needs at least one named item before saving.");
      return;
    }
    try {
      if (preview.mode === "estimate" || preview.mode === "photo" || preview.mode === "barcode") {
        await confirmAiEntries(date, items);
      } else if (preview.originalEntryId) {
        await confirmEntryCorrection(preview.originalEntryId, items[0]);
      }
    } catch {
      setError("Could not save the confirmed item. Nothing was changed — please try again.");
      return;
    }
    setPreview(null);
    setMealText("");
    setCorrectionText("");
    setCorrectingEntry(null);
    await refresh();
  }

  if (!day) {
    return <main className="app-shell"><p className="loading-note">{error ?? "Loading…"}</p></main>;
  }

  const target = day.target;
  const percent = target.kcal > 0 ? (totals.kcal / target.kcal) * 100 : 0;
  const colour = calorieColour(percent, target.kind);
  const overKcal = totals.kcal - target.kcal;
  const heroClass =
    colour === "red" ? "hero-red" : colour === "amber" ? "hero-amber" : "hero-neutral";

  // Group contiguous entries sharing a groupId into bordered cards (AC-17).
  const rows: Array<
    | { type: "single"; entry: DayView["entries"][number] }
    | { type: "group"; groupId: string; entries: DayView["entries"] }
  > = [];
  for (const e of day.entries) {
    if (e.groupId) {
      const last = rows[rows.length - 1];
      if (last?.type === "group" && last.groupId === e.groupId) last.entries.push(e);
      else rows.push({ type: "group", groupId: e.groupId, entries: [e] });
    } else {
      rows.push({ type: "single", entry: e });
    }
  }

  const ringPct = Math.max(0, Math.min(100, percent));
  const gamification = day.gamification;
  const xpPct = gamification.xpForNextLevel > 0
    ? Math.max(0, Math.min(1, gamification.xpIntoLevel / gamification.xpForNextLevel))
    : 0;
  const weekdayLabels = gamification.weeklyDots.map((dot) =>
    new Date(`${dot.date}T12:00:00`).toLocaleDateString("en-AU", { weekday: "narrow" }),
  );
  const statusText =
    target.kind === "surplus" && overKcal > 0
      ? `+${r0(overKcal)} over bulking target`
      : target.kind === "limit" && overKcal > 0
        ? `${r0(overKcal)} kcal over goal`
        : day.entries.length === 0
          ? "Nothing logged yet"
          : target.kind === "surplus"
            ? `${r0(Math.max(0, target.kcal - totals.kcal))} kcal to bulking target`
            : `${r0(Math.max(0, target.kcal - totals.kcal))} kcal left`;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <h1 className="brand-title">Calorie Tracker</h1>
          </div>
          <form action={logout}>
            <button type="submit" className="btn btn-ghost btn-sm">Log out</button>
          </form>
        </div>
      </header>

      <div className="app-container">
        {error ? (
          <p role="alert" className="form-error">{error}</p>
        ) : null}

        {/* Date navigation (AC-24) */}
        <nav className="datenav" aria-label="Day navigation">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { const d = shiftLocalDate(date, -1); setDate(d); void load(d); }}
          >
            <IconChevronLeft />
            Prev
          </button>
          <strong className="datenav-date" suppressHydrationWarning>{date}</strong>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => { const d = shiftLocalDate(date, 1); setDate(d); void load(d); }}
          >
            Next
            <IconChevronRight />
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => { const t = todayKey(); setDate(t); void load(t); }}
          >
            Today
          </button>
        </nav>

        <div className="overview-grid">
          {/* Hero + macros (AC-6, AC-7): the daily plate ring on the pear field */}
          <section className={`hero-panel ${heroClass}`} aria-label="Calorie summary">
            <div className="hero-main">
              <div
                className="calorie-ring"
                style={{ "--pct": ringPct } as React.CSSProperties}
                aria-hidden="true"
              >
                <div className="calorie-ring-core">
                  <span className="hero-kcal">{r0(totals.kcal)}</span>
                  <span className="hero-target">/ {r0(target.kcal)} kcal</span>
                </div>
              </div>
              <div className="hero-side">
                <span className="status-chip">{statusText}</span>
                <div className="macros">
                  <MacroBar label="Protein" value={totals.proteinG} goal={target.proteinG} />
                  <MacroBar label="Carbs" value={totals.carbsG} goal={target.carbsG} />
                  <MacroBar label="Fat" value={totals.fatG} goal={target.fatG} />
                </div>
              </div>
            </div>
          </section>

          {/* Lightweight gamification board (P4-T4/P4-T7, AC-32, U2, RYA-77) */}
          <section className="panel gamif-panel" aria-label="Logging streak and goals">
            <div className="gamif-head">
              <div className="streak-block">
                <span className="streak-glyph" aria-hidden="true"><IconFlame /></span>
                <div>
                  <strong className="streak-count">
                    Streak: {gamification.currentStreak} {gamification.currentStreak === 1 ? "day" : "days"}
                  </strong>
                  <span className="gamif-sub">
                    Best run: {gamification.longestStreak} {gamification.longestStreak === 1 ? "day" : "days"}
                  </span>
                </div>
              </div>
              <div className="level-chip" aria-label={`Level ${gamification.level}`}>
                <span className="level-name">Level {gamification.level}</span>
                <span className="level-xp">
                  {gamification.xpIntoLevel} / {gamification.xpForNextLevel} XP
                </span>
              </div>
            </div>
            <div className="xp-track" aria-hidden="true">
              <div className="xp-fill" style={{ transform: `scaleX(${xpPct})` }} />
            </div>
            <div className="week-block">
              <div aria-label="Weekly target-hit calendar" className="week-dots">
                {gamification.weeklyDots.map((dot) => (
                  <span
                    key={dot.date}
                    aria-label={`${dot.date} ${dot.status}`}
                    title={`${dot.date}: ${dot.status} (${r0(dot.totalKcal)} / ${r0(dot.targetKcal)} kcal)`}
                    className={`dot ${
                      dot.status === "hit" ? "dot-hit" : dot.status === "miss" ? "dot-miss" : "dot-empty"
                    }`}
                  />
                ))}
              </div>
              <div className="week-days" aria-hidden="true">
                {weekdayLabels.map((label, i) => (
                  <span key={i}>{label}</span>
                ))}
              </div>
            </div>
            <div aria-label="Milestone badges" className="badges">
              {gamification.badges.map((badge) => (
                <span
                  key={badge.id}
                  className={`badge ${badge.earned ? "badge-earned" : "badge-locked"}`}
                >
                  {badge.earned ? <IconCheck /> : null}
                  <span>
                    {badge.label}
                    {badge.earned ? " earned" : ` (${badge.progress}/${badge.threshold})`}
                  </span>
                </span>
              ))}
            </div>
            <div className="quests">
              <h2 className="quests-title">Today&apos;s goals</h2>
              <ul className="quest-list">
                {gamification.todayQuests.map((quest) => (
                  <li key={quest.id} className={`quest ${quest.done ? "quest-done" : ""}`}>
                    <span className="quest-mark" aria-hidden="true">
                      {quest.done ? <IconCheck /> : null}
                    </span>
                    <span className="quest-label">{quest.label}</span>
                    <span className="quest-state">{quest.done ? "Done" : "To do"}</span>
                  </li>
                ))}
              </ul>
              <p className="gamif-note">
                10 XP a day logged, 25 XP a badge. A fresh level every 100 XP.
              </p>
            </div>
          </section>
        </div>

        {/* Collapsible Favorites & Recent panel (P4-T6, AC-11/AC-17/AC-19/AC-22) */}
        <div className="toolbar-row">
          <button
            type="button"
            onClick={() => void toggleFavorites()}
            aria-expanded={favoritesOpen}
            className="btn btn-secondary"
          >
            Favorites &amp; Recent
          </button>
        </div>
        {favoritesOpen ? (
          <FavoritesPanel
            data={favoritesData}
            error={favoritesError}
            date={date}
            onChanged={refresh}
          />
        ) : null}

        <div className="capture-stack">
          {/* AI failure banner (AC-34): input/toggle preserved, Retry/manual options */}
          {estimateError ? (
            <section className="panel">
              <div role="alert" className="error-box">
                <p className="form-error">{estimateError.message}</p>
                <div className="row">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => void callEstimate()}>
                    Retry
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={enterManually}>
                    Enter manually
                  </button>
                </div>
              </div>
            </section>
          ) : null}

          {/* Photo capture panel (P3-T6, AC-8/AC-11/AC-14/AC-22/AC-23/AC-34) */}
          {photoOpen ? (
            <section className="panel" aria-labelledby="photo-capture-title">
              <div className="panel-head">
                <h2 id="photo-capture-title" className="panel-title">Photo capture</h2>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPhotoOpen(false)}>
                  Close photo panel
                </button>
              </div>
              <div className="row">
                <button
                  type="button"
                  className="btn btn-sm toggle-btn"
                  aria-pressed={photoMode === "label"}
                  onClick={() => setPhotoMode("label")}
                >
                  Nutrition label
                </button>
                <button
                  type="button"
                  className="btn btn-sm toggle-btn"
                  aria-pressed={photoMode === "meal"}
                  onClick={() => setPhotoMode("meal")}
                >
                  Meal photo(s)
                </button>
              </div>
              <label className="field">
                Add photos
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  onChange={(e) => onPhotoFilesChange(e.target.files)}
                />
              </label>
              {photoPrepared ? (
                <div className="photo-strip">
                  {photoPrepared.map((p, i) => (
                    <span key={i} className="thumb">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={p.previewUrl}
                        alt={`Selected photo ${i + 1}`}
                        width={72}
                        height={72}
                        className="thumb-img"
                      />
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          URL.revokeObjectURL(p.previewUrl);
                          setPhotoPrepared((prev) => {
                            const next = (prev ?? []).filter((_, idx) => idx !== i);
                            return next.length > 0 ? next : null;
                          });
                          setPhotoFiles((prev) => prev.filter((_, idx) => idx !== i));
                        }}
                      >
                        Remove photo {i + 1}
                      </button>
                    </span>
                  ))}
                </div>
              ) : photoFiles.length > 0 ? (
                <p className="hint">
                  {photoFiles.map((f) => f.name).join(", ")}
                </p>
              ) : null}
              <div className="stack-sm">
                {photoMode === "label" ? (
                  <label className="field">
                    Grams eaten
                    <input
                      type="number"
                      step="any"
                      min="0"
                      value={photoGrams}
                      onChange={(e) => setPhotoGrams(e.target.value)}
                    />
                  </label>
                ) : (
                  <label className="field">
                    Photo note (optional)
                    <textarea
                      rows={2}
                      value={photoNote}
                      onChange={(e) => setPhotoNote(e.target.value)}
                    />
                  </label>
                )}
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void analyzePhoto()}
                    disabled={photoBusy}
                  >
                    Analyze photo
                  </button>
                </div>
                {photoError ? (
                  <div role="alert" className="error-box">
                    <p className="form-error">{photoError.message}</p>
                    <div className="row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void analyzePhoto()}>
                        Retry
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => enterManuallyFrom(photoError.partialManual)}
                      >
                        Enter manually
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Barcode scanner panel (P3-T7, AC-8/AC-12/AC-14/AC-22/AC-33/AC-34) */}
          {barcodeOpen ? (
            <section className="panel" aria-labelledby="barcode-scanner-title">
              <div className="panel-head">
                <h2 id="barcode-scanner-title" className="panel-title">Barcode scanner</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    stopBarcodeCamera();
                    setBarcodeOpen(false);
                  }}
                >
                  Close barcode panel
                </button>
              </div>
              <div className="stack-sm">
                <div className="row">
                  {barcodeCameraActive ? (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={stopBarcodeCamera}>
                      Stop camera
                    </button>
                  ) : (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => void startBarcodeCamera()}>
                      Start camera scan
                    </button>
                  )}
                </div>
                {barcodeCameraActive ? (
                  <video
                    ref={barcodeVideoRef}
                    autoPlay
                    muted
                    playsInline
                    poster="/icon-192.png"
                    aria-label="Barcode camera preview"
                    className="video-preview"
                  />
                ) : null}
                <label className="field">
                  Barcode number
                  <input
                    inputMode="numeric"
                    value={barcodeInput}
                    onChange={(e) => setBarcodeInput(e.target.value)}
                    placeholder="e.g. 9300652011005"
                  />
                </label>
                <label className="field">
                  Upload barcode image
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void onBarcodeImageSelected(e.target.files?.[0] ?? null)}
                  />
                </label>
                <div className="row">
                  <button
                    type="button"
                    className="btn btn-primary"
                    onClick={() => void runBarcodeLookup()}
                    disabled={barcodeBusy}
                  >
                    Look up barcode
                  </button>
                </div>
                {barcodeError ? (
                  <p role="alert" className="form-error">{barcodeError}</p>
                ) : null}
                {barcodeResult?.suggestLabelPhoto ? (
                  <div className="stack-sm">
                    <p role="alert" className="warn-box">
                      {barcodeResult.message ?? "Barcode not found. Photograph the nutrition label instead."}
                    </p>
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          stopBarcodeCamera();
                          setPhotoMode("label");
                          setPhotoError(null);
                          setPhotoOpen(true);
                          setBarcodeOpen(false);
                        }}
                      >
                        Photograph nutrition label
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => enterManuallyFrom(null)}>
                        Enter manually
                      </button>
                    </div>
                  </div>
                ) : null}
                {barcodeResult?.found && barcodeResult.product ? (
                  <div className="result-box">
                    <p className="item-title">
                      <span>{barcodeResult.product.name}</span>
                      {barcodeResult.product.brand ? (
                        <span className="muted"> ({barcodeResult.product.brand})</span>
                      ) : null}
                    </p>
                    <p className="hint">
                      Source:{" "}
                      {barcodeResult.source === "open_food_facts"
                        ? "Open Food Facts"
                        : barcodeResult.source === "tavily"
                          ? "Tavily web search"
                          : barcodeResult.source}
                    </p>
                    <p className="chip-line">
                      <span>Per 100g</span>
                      <span>{r1(barcodeResult.product.kcalPer100g)} kcal</span>
                      <span>P {r1(barcodeResult.product.proteinPer100g)}g</span>
                      <span>C {r1(barcodeResult.product.carbsPer100g)}g</span>
                      <span>F {r1(barcodeResult.product.fatPer100g)}g</span>
                    </p>
                    {barcodeResult.product.assumptionNote ? (
                      <p className="hint">{barcodeResult.product.assumptionNote}</p>
                    ) : null}
                    <label className="field">
                      Grams eaten
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={barcodeGrams}
                        onChange={(e) => setBarcodeGrams(e.target.value)}
                      />
                    </label>
                    <div className="row">
                      <button type="button" className="btn btn-secondary" onClick={continueBarcodeToPreview}>
                        Continue to Preview
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={async () => {
                          if (!barcodeResult.product) return;
                          try {
                            await savePantryItemAction({
                              name: barcodeResult.product.name,
                              brand: barcodeResult.product.brand ?? null,
                              barcode: barcodeResult.product.barcode ?? barcodeResult.barcode,
                              kcalPer100g: barcodeResult.product.kcalPer100g,
                              proteinPer100g: barcodeResult.product.proteinPer100g,
                              carbsPer100g: barcodeResult.product.carbsPer100g,
                              fatPer100g: barcodeResult.product.fatPer100g,
                              defaultServingGrams: barcodeResult.product.defaultServingGrams,
                              assumptionNote: barcodeResult.product.assumptionNote ?? null,
                            });
                            setBarcodePantryMsg("Saved to Favorites/Pantry.");
                            if (favoritesOpen || favoritesData !== null) {
                              void loadFavorites();
                            }
                          } catch {
                            setBarcodePantryMsg("Could not save to Favorites/Pantry.");
                          }
                        }}
                      >
                        Save to Favorites/Pantry
                      </button>
                    </div>
                    {barcodePantryMsg ? <p role="status" className="form-ok">{barcodePantryMsg}</p> : null}
                  </div>
                ) : null}
              </div>
            </section>
          ) : null}

          {/* Voice recording panel (P3-T8, AC-8/AC-13/AC-34) */}
          {voiceRecording || voiceBusy || voiceError || voiceAudio ? (
            <section className="panel" aria-label="Voice recording">
              <h2 className="panel-title">Voice recording</h2>
              {voiceRecording ? (
                <div className="stack-sm">
                  <p className="hint" role="status">
                    Recording… {voiceElapsed}s / 60s
                  </p>
                  <div className="row">
                    <button type="button" className="btn btn-secondary" onClick={stopVoiceRecording}>
                      Stop recording
                    </button>
                  </div>
                </div>
              ) : null}
              {voiceBusy ? (
                <p className="hint" role="status">
                  Transcribing recording…
                </p>
              ) : null}
              {voiceError ? (
                <div className="error-box">
                  <p role="alert" className="form-error">{voiceError}</p>
                  {voiceAudio && !voiceBusy ? (
                    <div className="row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => void submitVoiceAudio(voiceAudio)}
                      >
                        Retry transcription
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </section>
          ) : null}

          {/* Preview & Confirm (AC-14): nothing is saved until Confirm */}
          {preview ? (
            <PreviewConfirmPanel
              preview={preview}
              onChangeItem={updatePreviewItem}
              onRemoveItem={removePreviewItem}
              onCancel={() => { setPreview(null); setCorrectingEntry(null); }}
              onConfirm={() => void confirmPreview()}
              onSavePantry={async (candidate) => {
                const per100 = (value: number | null, field: string): number => {
                  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
                    throw new Error(`Fill in a valid ${field} per 100g value before saving to Favorites/Pantry.`);
                  }
                  return value;
                };
                await savePantryItemAction({
                  name: candidate.name,
                  brand: candidate.brand ?? null,
                  barcode: candidate.barcode ?? null,
                  kcalPer100g: per100(candidate.kcalPer100g, "calories"),
                  proteinPer100g: per100(candidate.proteinPer100g, "protein"),
                  carbsPer100g: per100(candidate.carbsPer100g, "carbs"),
                  fatPer100g: per100(candidate.fatPer100g, "fat"),
                  defaultServingGrams: candidate.defaultServingGrams,
                  assumptionNote: candidate.assumptionNote ?? null,
                });
                if (favoritesOpen || favoritesData !== null) {
                  void loadFavorites();
                }
              }}
              onRetake={() => {
                setPreview(null);
                setPhotoOpen(true);
                setBarcodeOpen(false);
              }}
            />
          ) : null}

          {/* Natural-language correction prompt (AC-20, P2-T7) */}
          {correctingEntry ? (
            <section className="panel" aria-label="Correct entry with AI">
              <h2 className="panel-title">Correct with AI</h2>
              <p className="panel-sub">
                Correcting: {correctingEntry.name} ({r0(correctingEntry.kcal)} kcal)
              </p>
              <div className="stack-sm">
                <label className="field">
                  Correction instruction
                  <textarea
                    rows={2}
                    value={correctionText}
                    onChange={(e) => setCorrectionText(e.target.value)}
                  />
                </label>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={correctionForce}
                    onChange={(e) => setCorrectionForce(e.target.checked)}
                  />
                  Force web search
                </label>
                {correctionError ? (
                  <div className="error-box">
                    <p role="alert" className="form-error">{correctionError.message}</p>
                    <p className="hint">
                      Your correction text is kept above. Retry, or use Edit on the entry to change it manually.
                    </p>
                  </div>
                ) : null}
                <div className="row">
                  <button type="button" className="btn btn-primary" onClick={() => void callCorrect()}>
                    Correct
                  </button>
                  {correctionError ? (
                    <button type="button" className="btn btn-secondary" onClick={() => void callCorrect()}>
                      Retry
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="btn btn-ghost"
                    onClick={() => { setCorrectingEntry(null); setCorrectionError(null); }}
                  >
                    Cancel
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>

        <div className="workbench">
          <div className="col-main">
            {/* Day list (AC-17) */}
            <section className="day-section" aria-label="Entries for the day">
              <div className="section-head">
                <h2 className="section-title">Entries for the day</h2>
              </div>
              {rows.length === 0 ? (
                <p className="empty-state">No entries for this day yet. Use Manual entry below.</p>
              ) : null}
              {rows.map((row) =>
                row.type === "single" ? (
                  <EntryRow
                    key={row.entry.id}
                    entry={row.entry}
                    onChanged={refresh}
                    onDelete={() => void onDelete(row.entry.id)}
                    onCorrect={() => startCorrection(row.entry)}
                    onSaveFavorite={async () => {
                      await saveEntryToFavorites(row.entry.id);
                      await refresh();
                    }}
                  />
                ) : (
                  <div key={row.groupId} className="card group-card">
                    <div className="group-head">
                      <div className="group-summary">
                        <span>
                          {new Date(row.entries[0].createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span>
                          {r0(row.entries.reduce((s, e) => s + e.kcal, 0))} kcal · P{" "}
                          {r1(row.entries.reduce((s, e) => s + e.proteinG, 0))}g
                        </span>
                        <span>C {r1(row.entries.reduce((s, e) => s + e.carbsG, 0))}g</span>
                        <span>F {r1(row.entries.reduce((s, e) => s + e.fatG, 0))}g</span>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={async () => {
                          await saveGroupToFavorites(row.groupId);
                          await refresh();
                        }}
                      >
                        Save to Favorites
                      </button>
                    </div>
                    {row.entries.map((e) => (
                      <EntryRow
                        key={e.id}
                        entry={e}
                        onChanged={refresh}
                        onDelete={() => void onDelete(e.id)}
                        onCorrect={() => startCorrection(e)}
                        nested
                      />
                    ))}
                  </div>
                ),
              )}
            </section>

            <HistoryTrendsSection
              trends={trends}
              error={trendsError}
              onChanged={refresh}
            />
          </div>

          <div className="col-side">
            <ManualEntryForm
              key={manualPrefill ? manualPrefill.nonce : "manual-base"}
              date={date}
              onSaved={refresh}
              prefill={manualPrefill}
            />
            <TdeeCalculator
              onSetGoal={async (goal, meta) => {
                await applyGoal(date, goal, meta);
                await refresh();
              }}
              onOverride={async (g) => {
                await overrideGoal(g, date);
                await refresh();
              }}
            />
            <SettingsPanel day={day} onSaved={refresh} />
          </div>
        </div>
      </div>

      {undoId ? (
        <div role="status" className="toast">
          <span>Entry deleted.</span>
          <button type="button" className="btn btn-sm" onClick={() => void onUndo(undoId)}>
            Undo
          </button>
        </div>
      ) : null}

      {/* Bottom thumb-zone input bar (AC-8): text composer + Force web
          search toggle, Manual entry link, and Photo/Barcode/Voice capture */}
      <div className="dock">
        <div className="dock-inner">
          <div className="dock-composer">
            <label className="field dock-field">
              Meal description
              <textarea
                rows={2}
                value={mealText}
                onChange={(e) => setMealText(e.target.value)}
                placeholder="e.g. 200g chicken breast and a bowl of white rice"
              />
            </label>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void callEstimate()}
            >
              Estimate
            </button>
          </div>
          <div className="dock-actions">
            <a href="#manual-entry" className="btn btn-secondary btn-sm">
              <IconPencil />
              Manual
            </a>
            <label className="check dock-check">
              <input
                type="checkbox"
                checked={forceWebSearch}
                onChange={(e) => setForceWebSearch(e.target.checked)}
              />
              Force web search
            </label>
            <div className="dock-tools">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  stopBarcodeCamera();
                  setPhotoOpen(true);
                  setBarcodeOpen(false);
                  setPhotoError(null);
                }}
              >
                <IconCamera />
                Photo
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setBarcodeOpen(true);
                  setPhotoOpen(false);
                  setBarcodeError(null);
                }}
              >
                <IconBarcode />
                Barcode
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void startVoiceRecording()}
              >
                <IconMic />
                Voice
              </button>
            </div>
          </div>
        </div>
      </div>
    </main>
  );

}

function PreviewConfirmPanel({
  preview,
  onChangeItem,
  onRemoveItem,
  onCancel,
  onConfirm,
  onSavePantry,
  onRetake,
}: {
  preview: PreviewState;
  onChangeItem: (index: number, patch: Partial<PreviewItem>) => void;
  onRemoveItem: (index: number) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onSavePantry: (candidate: PreviewPantryCandidate) => Promise<void>;
  onRetake: () => void;
}) {
  const [pantryMsg, setPantryMsg] = useState<string | null>(null);
  const totals = preview.items.reduce(
    (acc, it) => ({
      kcal: acc.kcal + Number(it.kcal || 0),
      proteinG: acc.proteinG + Number(it.proteinG || 0),
      carbsG: acc.carbsG + Number(it.carbsG || 0),
      fatG: acc.fatG + Number(it.fatG || 0),
    }),
    { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 },
  );
  const missingRequired =
    previewHasMissingRequiredValues(preview.items) || preview.hasMissingRequiredValues === true;
  const effectivePantryCandidate = derivePantryCandidate(preview);
  const field = (label: string, el: React.ReactNode) => (
    <label className="field">
      {label}
      {el}
    </label>
  );

  return (
    <section className="panel" aria-label="Preview and confirm AI estimate">
      <h2 className="panel-title">Preview &amp; Confirm</h2>
      <p className="panel-sub">
        <span>Search: {searchBadgeText(preview.searchStatus)}</span>
        {preview.providerUsed ? <span>{" "}Provider: {preview.providerUsed}</span> : null}
      </p>
      {preview.fallbackUsed ? (
        <p className="hint">Fallback provider used for this estimate.</p>
      ) : null}
      {preview.flaggedFields && preview.flaggedFields.length > 0 ? (
        <div role="alert" className="warn-box">
          {preview.flaggedFields.map((f) => (
            <p key={f}>
              {fieldDisplayName(f)} was unreadable or low-confidence. Enter it manually before confirming.
            </p>
          ))}
        </div>
      ) : null}
      {preview.mode === "correction" && preview.originalKcal !== undefined ? (
        <p className="hint">
          kcal change: {r0(Math.abs(totals.kcal - preview.originalKcal))} kcal ({r0(preview.originalKcal)} to{" "}
          {r0(totals.kcal)})
        </p>
      ) : null}
      <div className="stack-sm">
        {preview.items.map((item, i) => (
          <div key={i} className="preview-item">
            {item.assumptionNote ? (
              <p className="hint">{item.assumptionNote}</p>
            ) : null}
            {field(
              `Preview item ${i + 1} name`,
              <input value={item.name} onChange={(e) => onChangeItem(i, { name: e.target.value })} />,
            )}
            <div className="field-grid-2">
              {field(
                `Preview item ${i + 1} calories (kcal)`,
                <input type="number" step="any" min="0" value={item.kcal} onChange={(e) => onChangeItem(i, { kcal: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} protein (g)`,
                <input type="number" step="any" min="0" value={item.proteinG} onChange={(e) => onChangeItem(i, { proteinG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} carbs (g)`,
                <input type="number" step="any" min="0" value={item.carbsG} onChange={(e) => onChangeItem(i, { carbsG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} fat (g)`,
                <input type="number" step="any" min="0" value={item.fatG} onChange={(e) => onChangeItem(i, { fatG: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} grams (optional)`,
                <input type="number" step="any" min="0" value={item.grams} onChange={(e) => onChangeItem(i, { grams: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} quantity (optional)`,
                <input type="number" step="any" min="0" value={item.quantity} onChange={(e) => onChangeItem(i, { quantity: e.target.value })} />,
              )}
              {field(
                `Preview item ${i + 1} unit (optional)`,
                <input value={item.unit} onChange={(e) => onChangeItem(i, { unit: e.target.value })} />,
              )}
            </div>
            <div className="row">
              <button type="button" className="btn btn-ghost btn-sm btn-danger-text" onClick={() => onRemoveItem(i)}>
                Remove item {i + 1}
              </button>
            </div>
          </div>
        ))}
      </div>
      {preview.items.length > 1 ? (
        <p className="subtotal">
          <span>Subtotal: {r0(totals.kcal)} kcal · P {r1(totals.proteinG)}g</span>
          <span>C {r1(totals.carbsG)}g</span>
          <span>F {r1(totals.fatG)}g</span>
        </p>
      ) : null}
      <div className="row">
        <button type="button" className="btn btn-ghost" onClick={onCancel}>Cancel</button>
        {preview.mode === "photo" ? (
          <button type="button" className="btn btn-secondary" onClick={onRetake}>
            Retake photo
          </button>
        ) : null}
        {effectivePantryCandidate ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={missingRequired}
            onClick={async () => {
              if (!effectivePantryCandidate || missingRequired) return;
              setPantryMsg(null);
              try {
                await onSavePantry(effectivePantryCandidate);
                setPantryMsg("Saved to Favorites/Pantry.");
              } catch {
                setPantryMsg("Could not save to Favorites/Pantry.");
              }
            }}
          >
            Save to Favorites/Pantry
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          onClick={onConfirm}
          disabled={missingRequired}
        >
          Confirm &amp; Save
        </button>
      </div>
      {pantryMsg ? <p role="status" className="form-ok">{pantryMsg}</p> : null}
    </section>
  );
}

function FavoritesPanel({
  data,
  error,
  date,
  onChanged,
}: {
  data: FavoritesData | null;
  error: string | null;
  date: string;
  onChanged: () => Promise<void>;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [gramsById, setGramsById] = useState<Record<string, string>>({});

  async function runAction(fn: () => Promise<unknown>) {
    setActionError(null);
    try {
      await fn();
      await onChanged();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not complete that action.");
    }
  }

  return (
    <section className="panel" aria-labelledby="favorites-title">
      <h2 id="favorites-title" className="panel-title">Favorites &amp; Recent</h2>
      {error || actionError ? (
        <p role="alert" className="form-error">
          {actionError ?? error}
        </p>
      ) : null}
      {!data ? (
        <p className="hint">Loading…</p>
      ) : (
        <>
          <div className="fav-group">
            <h3 className="fav-title">Pantry</h3>
            {data.pantryItems.length === 0 ? (
              <p className="empty-state">
                No Pantry items yet. Save a scanned label or barcode product to reuse it here.
              </p>
            ) : (
              <ul className="item-list">
                {data.pantryItems.map((item) => (
                  <li key={item.id} className="card item-card">
                    <div className="item-head">
                      <strong>{item.name}</strong>
                    </div>
                    <div className="item-meta">
                      <span>{r1(item.kcalPer100g)} kcal/100g</span>
                      <span>P {r1(item.proteinPer100g)}g</span>
                      <span>C {r1(item.carbsPer100g)}g</span>
                      <span>F {r1(item.fatPer100g)}g</span>
                      <span>Default {item.defaultServingGrams}g</span>
                    </div>
                    <label className="field">
                      Re-log grams for {item.name}
                      <input
                        type="number"
                        step="any"
                        min="0"
                        value={gramsById[item.id] ?? ""}
                        placeholder={`Default ${item.defaultServingGrams}g`}
                        onChange={(e) => setGramsById((prev) => ({ ...prev, [item.id]: e.target.value }))}
                      />
                    </label>
                    <div className="action-row">
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void runAction(async () => {
                            const raw = (gramsById[item.id] ?? "").trim();
                            const opts = raw ? { grams: Number(raw) } : {};
                            await relogPantryItem(item.id, date, opts);
                          })
                        }
                      >
                        Re-log
                      </button>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-danger-text"
                        onClick={() => void runAction(() => deletePantryItemAction(item.id))}
                      >
                        Remove from Pantry
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="fav-group">
            <h3 className="fav-title">Favorites</h3>
            {data.favoriteMeals.length === 0 ? (
              <p className="empty-state">
                No saved Favorites yet. Use Save to Favorites on a day entry, grouped card, or Recent meal.
              </p>
            ) : (
              <ul className="item-list">
                {data.favoriteMeals.map((fav) => {
                  const kcal = fav.items.reduce((sum, it) => sum + it.kcal, 0);
                  const protein = fav.items.reduce((sum, it) => sum + it.proteinG, 0);
                  const carbs = fav.items.reduce((sum, it) => sum + it.carbsG, 0);
                  const fat = fav.items.reduce((sum, it) => sum + it.fatG, 0);
                  return (
                    <li key={fav.id} className="card item-card">
                      <div className="item-head">
                        <strong>{fav.name}</strong>
                      </div>
                      <div className="item-meta">
                        <span>{fav.kind === "group" ? `${fav.items.length} items` : "Single item"}</span>
                        <span>{r0(kcal)} kcal</span>
                        <span>P {r1(protein)}g</span>
                        <span>C {r1(carbs)}g</span>
                        <span>F {r1(fat)}g</span>
                      </div>
                      <div className="action-row">
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void runAction(() => relogFavoriteMeal(fav.id, date))}>
                          Re-log
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-danger-text"
                          onClick={() => void runAction(() => deleteFavoriteMealAction(fav.id))}
                        >
                          Remove from Favorites
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="fav-group">
            <h3 className="fav-title">Recent meals</h3>
            {data.recentMeals.length === 0 ? (
              <p className="empty-state">No recent meals yet.</p>
            ) : (
              <ul className="item-list">
                {data.recentMeals.map((recent) => (
                  <li key={recent.key} className="card item-card">
                    <div className="item-head">
                      <strong>{recent.name}</strong>
                    </div>
                    <div className="item-meta">
                      <span>{recent.kind === "group" ? `${recent.items.length} items` : "Single item"}</span>
                      <span>{r0(recent.totalKcal)} kcal</span>
                      <span>P {r1(recent.totalProteinG)}g</span>
                      <span>C {r1(recent.totalCarbsG)}g</span>
                      <span>F {r1(recent.totalFatG)}g</span>
                    </div>
                    <div className="action-row">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void runAction(() => relogRecentMeal(recent, date))}>
                        Re-log
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() =>
                          void runAction(() =>
                            saveFavoriteMealAction({
                              name: recent.name,
                              items: recent.items.map((it) => ({
                                name: it.name,
                                kcal: it.kcal,
                                proteinG: it.proteinG,
                                carbsG: it.carbsG,
                                fatG: it.fatG,
                                grams: it.grams,
                                quantity: it.quantity,
                                unit: it.unit,
                                assumptionNote: it.assumptionNote,
                              })),
                            }),
                          )
                        }
                      >
                        Save to Favorites
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function HistoryTrendsSection({
  trends,
  error,
  onChanged,
}: {
  trends: TrendsData | null;
  error: string | null;
  onChanged: () => Promise<void>;
}) {
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [weightKg, setWeightKg] = useState("");
  const [checkInDate, setCheckInDate] = useState(() => todayKey());
  const [weightNote, setWeightNote] = useState("");
  const [weightError, setWeightError] = useState<string | null>(null);
  const [autoRecalcOverride, setAutoRecalcOverride] = useState<boolean | null>(null);
  const autoRecalc = autoRecalcOverride ?? trends?.autoRecalcTdee ?? false;

  const series = trends ? (windowDays === 7 ? trends.series7 : trends.series30) : null;
  const points = series?.points ?? [];
  const maxKcal = Math.max(1, ...points.map((p) => Math.max(p.kcal, p.target.kcal)));
  const chartW = 320;
  const chartH = 120;
  const baseline = 110;
  const usableH = 90;
  const slot = (chartW - 16) / Math.max(1, points.length);
  const barW = Math.max(2, slot * 0.55);

  const weightPoints = trends?.weightTrend.points ?? [];
  const weightValues = weightPoints.map((p) => p.weightKg);
  const trendValues = weightPoints.map((p) => p.trendKg);
  const allWeights = [...weightValues, ...trendValues];
  const minWeight = allWeights.length ? Math.min(...allWeights) - 0.5 : 0;
  const maxWeight = allWeights.length ? Math.max(...allWeights) + 0.5 : 1;
  const weightRange = Math.max(0.1, maxWeight - minWeight);
  const wx = (index: number) =>
    weightPoints.length <= 1 ? chartW / 2 : 16 + (index * (chartW - 32)) / (weightPoints.length - 1);
  const wy = (value: number) => 10 + ((maxWeight - value) / weightRange) * 60;
  const trendLine = weightPoints.map((p, i) => `${wx(i)},${wy(p.trendKg)}`).join(" ");

  async function submitWeight() {
    setWeightError(null);
    const kg = Number(weightKg);
    if (!Number.isFinite(kg) || kg <= 0) {
      setWeightError("Enter a positive weight in kg.");
      return;
    }
    try {
      const deviceToday = todayKey();
      await logWeightCheckIn({
        localDate: checkInDate || deviceToday,
        weightKg: kg,
        note: weightNote.trim() || null,
        todayLocalDate: deviceToday,
      });
      await onChanged();
    } catch (err) {
      setWeightError(err instanceof Error ? err.message : "Could not log weight check-in.");
    }
  }

  return (
    <section className="panel" aria-labelledby="trends-title">
      <h2 id="trends-title" className="panel-title">History &amp; Trends</h2>
      {error ? <p role="alert" className="form-error">{error}</p> : null}

      <div className="row">
        <button
          type="button"
          className="btn btn-sm toggle-btn"
          aria-pressed={windowDays === 7}
          onClick={() => setWindowDays(7)}
        >
          7 days
        </button>
        <button
          type="button"
          className="btn btn-sm toggle-btn"
          aria-pressed={windowDays === 30}
          onClick={() => setWindowDays(30)}
        >
          30 days
        </button>
      </div>

      <svg
        role="img"
        aria-label="Calorie trend chart"
        viewBox={`0 0 ${chartW} ${chartH}`}
        className="chart-svg"
      >
        <line x1="8" y1={baseline} x2={chartW - 8} y2={baseline} className="chart-axis" strokeWidth="1" />
        {points.map((p, i) => {
          const x = 8 + i * slot + (slot - barW) / 2;
          const h = Math.max(0, (p.kcal / maxKcal) * usableH);
          const th = Math.max(0, (p.target.kcal / maxKcal) * usableH);
          return (
            <g key={p.date}>
              <rect
                x={x}
                y={baseline - th}
                width={barW}
                height={th}
                className="chart-target"
                opacity="0.6"
              />
              <rect
                x={x}
                y={baseline - h}
                width={barW}
                height={h}
                className="chart-bar"
                rx="1"
              />
            </g>
          );
        })}
      </svg>
      <p className="stat-line">
        <span>
          {windowDays === 7 ? "7-day average" : "30-day average"}:{" "}
          {r0(series?.averageLoggedKcal ?? 0)} kcal logged
          {series ? ` across ${series.loggedDaysCount} day(s)` : ""}
        </span>
        <span>Full window: {r0(series?.averageWindowKcal ?? 0)} kcal</span>
        <span>Protein: {r1(series?.averageLoggedMacros.proteinG ?? 0)}g</span>
      </p>

      <div className="result-box">
        <h3 className="fav-title">Weight log</h3>
        <div className="field-grid-2">
          <label className="field">
            Check-in weight (kg)
            <input
              type="number"
              step="any"
              min="0"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </label>
          <label className="field">
            Check-in date
            <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
          </label>
        </div>
        <label className="field">
          Weight note (optional)
          <input value={weightNote} onChange={(e) => setWeightNote(e.target.value)} />
        </label>
        <div className="row">
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => void submitWeight()}>Log weight</button>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={autoRecalc}
            onChange={(e) => {
              const checked = e.target.checked;
              setAutoRecalcOverride(checked);
              void saveAutoRecalcTdee(checked)
                .then(() => onChanged())
                .catch((err) => {
                  setAutoRecalcOverride(!checked);
                  setWeightError(err instanceof Error ? err.message : "Could not save auto-recalc setting.");
                });
            }}
          />
          Auto-recalculate TDEE on weight check-in
        </label>
        {weightError ? <p role="alert" className="form-error">{weightError}</p> : null}

        <svg
          role="img"
          aria-label="Weight trend chart"
          viewBox={`0 0 ${chartW} 80`}
          className="chart-svg weight-chart"
        >
          {weightPoints.length > 1 ? (
            <polyline points={trendLine} className="chart-line" strokeWidth="2" />
          ) : null}
          {weightPoints.map((p, i) => (
            <circle key={p.id} cx={wx(i)} cy={wy(p.weightKg)} r="3" className="chart-dot" />
          ))}
        </svg>

        {trends && trends.weightCheckIns.length > 0 ? (
          <ul className="item-list">
            {trends.weightCheckIns.map((w) => (
              <li key={w.id} className="row-between">
                <span className="chip-line">
                  <span>{w.localDate}</span>
                  <span>{w.weightKg} kg</span>
                  {w.note ? <span>{w.note}</span> : null}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-danger-text"
                  onClick={() => {
                    void deleteWeightCheckInAction(w.id).then(() => onChanged());
                  }}
                >
                  Remove check-in
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div className="row result-box">
        <a
          href="/api/export?format=csv"
          download
          className="btn btn-secondary btn-sm"
        >
          Export CSV
        </a>
        <a
          href="/api/export?format=json"
          download
          className="btn btn-secondary btn-sm"
        >
          Export JSON
        </a>
      </div>
    </section>
  );
}

function MacroBar({ label, value, goal }: { label: string; value: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div className="macro-row">
      <div className="macro-head">
        <span className="macro-label">{label}</span>
        <span className="macro-value">{r1(value)}g / {r1(goal)}g</span>
      </div>
      <div className="macro-bar-bg">
        <div className="macro-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

type Entry = DayView["entries"][number];

function EntryRow({
  entry,
  onChanged,
  onDelete,
  onCorrect,
  onSaveFavorite,
  nested,
}: {
  entry: Entry;
  onChanged: () => Promise<void>;
  onDelete: () => void;
  onCorrect?: () => void;
  onSaveFavorite?: () => Promise<void>;
  nested?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [gramsDraft, setGramsDraft] = useState<{ forGrams: number | null; value: string } | null>(null);
  const [editGrams, setEditGrams] = useState<string>(entry.grams ? String(entry.grams) : "");
  const [name, setName] = useState(entry.name);
  const [kcal, setKcal] = useState(String(entry.kcal));
  const [proteinG, setProteinG] = useState(String(entry.proteinG));
  const [carbsG, setCarbsG] = useState(String(entry.carbsG));
  const [fatG, setFatG] = useState(String(entry.fatG));

  // Derive inline scale input from the latest entry.grams unless the user is
  // actively editing the current value, so in-place AI corrections or scaling
  // never leave stale pre-update grams in the input (AC-18 / P2-AC-8).
  const scaleGrams =
    gramsDraft && gramsDraft.forGrams === entry.grams
      ? gramsDraft.value
      : entry.grams
        ? String(entry.grams)
        : "";

  function openEdit() {
    setName(entry.name);
    setKcal(String(entry.kcal));
    setProteinG(String(entry.proteinG));
    setCarbsG(String(entry.carbsG));
    setFatG(String(entry.fatG));
    setEditGrams(entry.grams ? String(entry.grams) : "");
    setEditing(true);
  }

  async function saveEdit() {
    await editEntry(entry.id, {
      name,
      kcal: Number(kcal),
      proteinG: Number(proteinG),
      carbsG: Number(carbsG),
      fatG: Number(fatG),
      grams: entry.grams ? Number(editGrams || entry.grams) : entry.grams,
      quantity: entry.quantity,
      unit: entry.unit,
    });
    setGramsDraft(null);
    setEditing(false);
    await onChanged();
  }

  const body = (
    <>
      <div className="entry-top">
        <strong className="entry-name">{entry.name}</strong>
        <div className="entry-figures">
          <span>
            {r0(entry.kcal)} kcal · P {r1(entry.proteinG)}g
          </span>
          <span>C {r1(entry.carbsG)}g</span>
          <span>F {r1(entry.fatG)}g</span>
        </div>
      </div>
      <div className="entry-meta">
        {entry.grams ? <span>{entry.grams}g</span> : entry.quantity ? <span>{entry.quantity} {entry.unit ?? ""}</span> : null}
        <span>
          {new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
        {entry.assumptionNote ? <span className="entry-assumption">{entry.assumptionNote}</span> : null}
      </div>
      {editing ? (
        <div className="entry-edit">
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="entry-edit-grid">
            <input aria-label="Calories kcal" type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} />
            <input aria-label="Protein g" type="number" value={proteinG} onChange={(e) => setProteinG(e.target.value)} />
            <input aria-label="Carbs g" type="number" value={carbsG} onChange={(e) => setCarbsG(e.target.value)} />
            <input aria-label="Fat g" type="number" value={fatG} onChange={(e) => setFatG(e.target.value)} />
          </div>
          {entry.grams ? (
            <input aria-label="Grams" type="number" value={editGrams} onChange={(e) => setEditGrams(e.target.value)} />
          ) : null}
          <div className="row">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void saveEdit()}>Save</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div className="entry-actions">
          <button type="button" className="btn btn-secondary btn-sm" onClick={openEdit}>Edit</button>
          {onCorrect ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={onCorrect}>Correct with AI</button>
          ) : null}
          {onSaveFavorite ? (
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void onSaveFavorite()}>
              Save to Favorites
            </button>
          ) : null}
          {entry.grams ? (
            <span className="scale-control">
              <input
                className="scale-input"
                aria-label={`New grams for ${entry.name}`}
                type="number"
                value={scaleGrams}
                onChange={(e) => setGramsDraft({ forGrams: entry.grams, value: e.target.value })}
              />
              g
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={async () => {
                  await scaleEntryByGrams(entry.id, Number(scaleGrams));
                  setGramsDraft(null);
                  await onChanged();
                }}
              >
                Scale
              </button>
            </span>
          ) : (
            <span className="row">
              {[0.5, 1.5, 2].map((m) => (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  key={m}
                  onClick={async () => {
                    await scaleEntryByMultiplier(entry.id, m);
                    await onChanged();
                  }}
                >
                  {m}×
                </button>
              ))}
            </span>
          )}
          <button type="button" className="btn btn-ghost btn-sm btn-danger-text" onClick={onDelete}>Delete</button>
        </div>
      )}
    </>
  );

  return nested ? (
    <div className="nested-entry">{body}</div>
  ) : (
    <div className="card entry-card">{body}</div>
  );
}

interface ManualItem {
  name: string;
  kcal: string;
  proteinG: string;
  carbsG: string;
  fatG: string;
  grams: string;
  quantity: string;
  unit: string;
}

const blankItem = (): ManualItem => ({
  name: "", kcal: "", proteinG: "", carbsG: "", fatG: "", grams: "", quantity: "", unit: "",
});

function ManualEntryForm({
  date,
  onSaved,
  prefill,
}: {
  date: string;
  onSaved: () => Promise<void>;
  prefill?: { nonce: number; values: Record<string, unknown> } | null;
}) {
  // "Enter manually" after an AI failure prefills (never saves) the form
  // with any partial values carried by the error response (AC-34). The
  // parent remounts this form (key = prefill nonce) so initial state picks
  // the prefill up without an effect.
  const initialItem = (): ManualItem => {
    if (!prefill) return blankItem();
    const v = prefill.values;
    const str = (value: unknown) =>
      value === null || value === undefined ? "" : String(value);
    return {
      name: typeof v.name === "string" ? v.name : "",
      kcal: str(v.kcal),
      proteinG: str(v.proteinG),
      carbsG: str(v.carbsG),
      fatG: str(v.fatG),
      grams: str(v.grams),
      quantity: str(v.quantity),
      unit: typeof v.unit === "string" ? v.unit : "",
    };
  };
  const [items, setItems] = useState<ManualItem[]>(() => [initialItem()]);
  const [error, setError] = useState<string | null>(null);

  function setItem(i: number, patch: Partial<ManualItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const filled = items.filter((it) => it.name.trim() || it.kcal);
    if (filled.length === 0 || filled.some((it) => !it.name.trim() || !(Number(it.kcal) >= 0))) {
      setError("Each item needs a name and calories.");
      return;
    }
    const inputs = filled.map((it) => ({
      localDate: date,
      name: it.name.trim(),
      kcal: Number(it.kcal),
      proteinG: Number(it.proteinG || 0),
      carbsG: Number(it.carbsG || 0),
      fatG: Number(it.fatG || 0),
      grams: it.grams ? Number(it.grams) : null,
      quantity: it.quantity ? Number(it.quantity) : null,
      unit: it.unit || null,
      groupId: null,
    }));
    // >1 item in one submission creates a grouped card (AC-17).
    if (inputs.length > 1) await addManualEntries(inputs);
    else await addManualEntry(inputs[0]);
    setItems([blankItem()]);
    await onSaved();
  }

  const field = (label: string, el: React.ReactNode) => (
    <label className="field">
      {label}
      {el}
    </label>
  );

  return (
    <section id="manual-entry" className="panel" aria-labelledby="manual-entry-title">
      <h2 id="manual-entry-title" className="panel-title">Manual entry</h2>
      <p className="hint" suppressHydrationWarning>
        Saves to {date}. Grams XOR quantity+unit. Add another item to log a
        multi-item submission as one grouped card.
      </p>
      <form onSubmit={submit} className="stack-sm">
        {items.map((it, i) => (
          <div key={i} className={i > 0 ? "preview-item" : "stack-xs"}>
            {field(
              i === 0 ? "Name" : `Item ${i + 1} name`,
              <input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} required={i === 0} />
            )}
            <div className="field-grid-2">
              {field(i === 0 ? "Calories (kcal)" : `Item ${i + 1} calories (kcal)`, <input type="number" step="any" min="0" value={it.kcal} onChange={(e) => setItem(i, { kcal: e.target.value })} required={i === 0} />)}
              {field(i === 0 ? "Protein (g)" : `Item ${i + 1} protein (g)`, <input type="number" step="any" min="0" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value })} />)}
              {field(i === 0 ? "Carbs (g)" : `Item ${i + 1} carbs (g)`, <input type="number" step="any" min="0" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value })} />)}
              {field(i === 0 ? "Fat (g)" : `Item ${i + 1} fat (g)`, <input type="number" step="any" min="0" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value })} />)}
              {field(i === 0 ? "Grams (optional)" : `Item ${i + 1} grams (optional)`, <input type="number" step="any" min="0" value={it.grams} onChange={(e) => setItem(i, { grams: e.target.value })} />)}
              {i === 0 ? field("Quantity (optional)", <input type="number" step="any" min="0" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />) : null}
              {i === 0 ? field("Unit (e.g. egg)", <input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} />) : null}
            </div>
            {items.length > 1 ? (
              <div className="row">
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-danger-text"
                  onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  Remove item {i + 1}
                </button>
              </div>
            ) : null}
          </div>
        ))}
        <div className="row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => setItems((prev) => [...prev, blankItem()])}
          >
            Add another item
          </button>
        </div>
        {error ? <p role="alert" className="form-error">{error}</p> : null}
        <button type="submit" className="btn btn-primary btn-block">
          Add entry
        </button>
      </form>
    </section>
  );
}

function TdeeCalculator({
  onSetGoal,
  onOverride,
}: {
  onSetGoal: (
    g: DailyGoal,
    meta: { profile: TdeeProfile; selection: GoalSelection },
  ) => Promise<void>;
  onOverride: (g: { kcal: number; proteinG: number; carbsG: number; fatG: number }) => Promise<void>;
}) {
  const [gender, setGender] = useState<"male" | "female">("male");
  const [ageYears, setAgeYears] = useState("30");
  const [weightKg, setWeightKg] = useState("80");
  const [heightCm, setHeightCm] = useState("180");
  const [multiplier, setMultiplier] = useState("1.55");
  const [bodyFat, setBodyFat] = useState("");
  const [customOffset, setCustomOffset] = useState("");
  const [result, setResult] = useState<TdeeResult | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [ovKcal, setOvKcal] = useState("");
  const [ovP, setOvP] = useState("");
  const [ovC, setOvC] = useState("");
  const [ovF, setOvF] = useState("");

  function buildProfile(): TdeeProfile {
    return {
      gender,
      ageYears: Number(ageYears),
      weightKg: Number(weightKg),
      heightCm: Number(heightCm),
      activityMultiplier: Number(multiplier),
      bodyFatPercent: bodyFat ? Number(bodyFat) : undefined,
    };
  }

  function compute() {
    setCalcError(null);
    try {
      setResult(calculateTdee(buildProfile()));
    } catch (err) {
      setResult(null);
      setCalcError(err instanceof Error ? err.message : "Check the inputs.");
    }
  }

  async function setGoal(sel: GoalSelection) {
    if (!result) return;
    await onSetGoal(goalFromSelection(result, sel), { profile: buildProfile(), selection: sel });
    setNotice("Daily goal updated for the viewed date.");
  }

  return (
    <section className="panel" aria-labelledby="tdee-title">
      <h2 id="tdee-title" className="panel-title">TDEE calculator (metric)</h2>
      <div className="field-grid-2">
        <label className="field">Gender
          <select value={gender} onChange={(e) => setGender(e.target.value as "male" | "female")}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <label className="field">Age (years)<input type="number" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} /></label>
        <label className="field">Weight (kg)<input type="number" step="any" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></label>
        <label className="field">Height (cm)<input type="number" step="any" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} /></label>
        <label className="field">Activity
          <select value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a.key} value={a.multiplier}>{a.label} ({a.multiplier})</option>
            ))}
          </select>
        </label>
        <label className="field">Body fat % (optional)<input type="number" step="any" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} /></label>
      </div>
      <div className="row">
        <button type="button" className="btn btn-primary" onClick={compute}>
          Calculate
        </button>
      </div>
      {calcError ? <p role="alert" className="form-error">{calcError}</p> : null}
      {notice ? <p role="status" className="form-ok">{notice}</p> : null}
      {result ? (
        <div className="stack-md">
          <div className="tdee-summary">
            <span>BMR {r0(result.bmr)} kcal</span>
            <span>Maintenance {r0(result.tabs.maintenance.kcal)} kcal/day ({r0(result.weeklyMaintenanceKcal)}/week)</span>
          </div>
          <div className="kv-grid">
            <div className="kv"><span className="kv-label">Sedentary</span><span className="kv-value">{r0(result.tdeeByActivity.sedentary)} kcal</span></div>
            <div className="kv"><span className="kv-label">Light</span><span className="kv-value">{r0(result.tdeeByActivity.light)} kcal</span></div>
            <div className="kv"><span className="kv-label">Moderate</span><span className="kv-value">{r0(result.tdeeByActivity.moderate)} kcal</span></div>
            <div className="kv"><span className="kv-label">Heavy</span><span className="kv-value">{r0(result.tdeeByActivity.heavy)} kcal</span></div>
            <div className="kv"><span className="kv-label">Athlete</span><span className="kv-value">{r0(result.tdeeByActivity.athlete)} kcal</span></div>
          </div>
          <p className="stat-line">BMI {r1(result.bmi.value)} ({result.bmi.classification})</p>
          <div className="kv-grid">
            <div className="kv"><span className="kv-label">Ideal weight Hamwi</span><span className="kv-value">{r1(result.idealWeightKg.hamwi)} kg</span></div>
            <div className="kv"><span className="kv-label">Ideal weight Devine</span><span className="kv-value">{r1(result.idealWeightKg.devine)} kg</span></div>
            <div className="kv"><span className="kv-label">Ideal weight Robinson</span><span className="kv-value">{r1(result.idealWeightKg.robinson)} kg</span></div>
            <div className="kv"><span className="kv-label">Ideal weight Miller</span><span className="kv-value">{r1(result.idealWeightKg.miller)} kg</span></div>
            <div className="kv"><span className="kv-label">Max muscular potential (Berkhan, weight at 5% body fat)</span><span className="kv-value">{r1(result.maxMuscularPotentialKg)} kg</span></div>
          </div>
          <div className="tier-list">
            {(["maintenance", "cutting", "bulking"] as const).map((tab) => (
              <div key={tab} className="tier">
                <div className="tier-head">
                  <strong className="tier-name">{tab}</strong>
                  <span className="num">{r0(result.tabs[tab].kcal)} kcal</span>
                </div>
                {(["moderateCarb", "lowerCarb", "higherCarb"] as const).map((split) => {
                  const s = result.tabs[tab].splits[split];
                  const label = split === "moderateCarb" ? "Moderate Carb 30/35/35" : split === "lowerCarb" ? "Lower Carb 40/40/20" : "Higher Carb 30/20/50";
                  return (
                    <div key={split} className="split-row">
                      <span>{label}</span>
                      <span className="split-macros">
                        <span>P {r1(s.proteinG)}g</span>
                        <span>C {r1(s.carbsG)}g</span>
                        <span>F {r1(s.fatG)}g</span>
                      </span>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => void setGoal({ tab, split })}>
                        Set as my daily goal
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
          <div className="row">
            <label className="field">Custom offset (kcal)
              <input type="number" value={customOffset} onChange={(e) => setCustomOffset(e.target.value)} />
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => void setGoal({ customOffsetKcal: Number(customOffset || 0) })}>
              Set custom goal
            </button>
          </div>
        </div>
      ) : null}

      <div className="result-box">
        <h3 className="fav-title">Manual target override</h3>
        <div className="field-grid-2">
          <label className="field">Calories (kcal)<input type="number" value={ovKcal} onChange={(e) => setOvKcal(e.target.value)} /></label>
          <label className="field">Protein (g)<input type="number" value={ovP} onChange={(e) => setOvP(e.target.value)} /></label>
          <label className="field">Carbs (g)<input type="number" value={ovC} onChange={(e) => setOvC(e.target.value)} /></label>
          <label className="field">Fat (g)<input type="number" value={ovF} onChange={(e) => setOvF(e.target.value)} /></label>
        </div>
        <div className="row">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={async () => {
              await onOverride({ kcal: Number(ovKcal), proteinG: Number(ovP), carbsG: Number(ovC), fatG: Number(ovF) });
              setNotice("Manual override saved (applies as the viewed date's limit goal).");
            }}
          >
            Save override
          </button>
        </div>
      </div>
    </section>
  );
}

function SettingsPanel({ day, onSaved }: { day: DayView; onSaved: () => Promise<void> }) {
  const router = useRouter();
  const defaults = day.settings.foodDefaults;
  const [meatVeg, setMeatVeg] = useState(defaults.meatVegDefault);
  const [rice, setRice] = useState(defaults.riceDefault);
  const [extra, setExtra] = useState(defaults.extraRules);
  const [theme, setTheme] = useState(day.settings.theme);
  const [currentPw, setCurrentPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const aiSettings = day.settings.aiSettings ?? {
    primaryProvider: null,
    opencodeGoModel: "",
    openrouterModel: "",
  };
  const aiSummary = day.aiConfigSummary;
  const [aiProvider, setAiProvider] = useState<"opencode_go" | "openrouter">(
    aiSettings.primaryProvider ?? aiSummary?.primaryProvider ?? "opencode_go",
  );
  const [opencodeGoModel, setOpencodeGoModel] = useState(aiSettings.opencodeGoModel);
  const [openrouterModel, setOpenrouterModel] = useState(aiSettings.openrouterModel);
  const [aiSavedMsg, setAiSavedMsg] = useState<string | null>(null);

  return (
    <section className="panel" aria-labelledby="settings-title">
      <h2 id="settings-title" className="panel-title">Settings</h2>

      <div className="result-box">
        <h3 className="fav-title">My Food Defaults</h3>
        <p className="hint">
          Region: Australia. Actively used by AI estimation, correction, and meal photo prompts.
        </p>
        <div className="stack-sm">
          <label className="field">Meat &amp; vegetables measured
            <select value={meatVeg} onChange={(e) => setMeatVeg(e.target.value as "raw" | "cooked")}>
              <option value="raw">Raw (default)</option>
              <option value="cooked">Cooked</option>
            </select>
          </label>
          <label className="field">Jasmine white rice measured
            <select value={rice} onChange={(e) => setRice(e.target.value as "cooked" | "raw")}>
              <option value="cooked">Cooked (default)</option>
              <option value="raw">Raw</option>
            </select>
          </label>
          <label className="field">Extra personal rules
            <textarea rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
          </label>
        </div>
      </div>

      <div className="result-box">
        <h3 className="fav-title">AI provider</h3>
        <p className="hint">
          Choose the primary AI provider and optional model overrides. API keys stay
          server-side in environment variables and are never shown here.
        </p>
        <div className="stack-sm">
          <label className="field">
            Primary AI provider
            <select
              value={aiProvider}
              onChange={(e) => setAiProvider(e.target.value as "opencode_go" | "openrouter")}
            >
              <option value="opencode_go">OpenCode Go (primary)</option>
              <option value="openrouter">OpenRouter (primary)</option>
            </select>
          </label>
          <label className="field">
            OpenCode Go model
            <input value={opencodeGoModel} onChange={(e) => setOpencodeGoModel(e.target.value)} />
          </label>
          <label className="field">
            OpenRouter model
            <input value={openrouterModel} onChange={(e) => setOpenrouterModel(e.target.value)} />
          </label>
          {aiSummary ? (
            <p className="hint">
              <span>Effective AI models: primary {aiSummary.primary.provider} ({aiSummary.primary.model}); fallback {aiSummary.fallback.provider} ({aiSummary.fallback.model}). </span>
              <span>{aiSummary.primary.configured ? "Primary configured." : "Primary not configured."} </span>
              <span>{aiSummary.fallback.configured ? "Fallback configured." : "Fallback not configured."}</span>
            </p>
          ) : null}
          <div className="row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                await saveAiSettings({
                  primaryProvider: aiProvider,
                  opencodeGoModel,
                  openrouterModel,
                });
                setAiSavedMsg("AI settings saved.");
                await onSaved();
              }}
            >
              Save AI settings
            </button>
          </div>
          {aiSavedMsg ? <p role="status" className="form-ok">{aiSavedMsg}</p> : null}
        </div>
      </div>

      <div className="result-box">
        <h3 className="fav-title">Theme</h3>
        <select
          aria-label="Theme"
          value={theme}
          onChange={async (e) => {
            const t = e.target.value as "system" | "light" | "dark";
            setTheme(t);
            applyThemeSetting(t);
            await saveTheme(t);
          }}
        >
          <option value="system">System (AMOLED true-black in dark)</option>
          <option value="light">Light</option>
          <option value="dark">Dark (AMOLED true-black)</option>
        </select>
      </div>

      <div className="result-box">
        <h3 className="fav-title">Change passcode</h3>
        <div className="stack-sm">
          <input type="password" placeholder="Current passcode" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
          <input type="password" placeholder="New passcode (6+ characters)" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
          {pwMsg ? <p role="status" className="form-ok">{pwMsg}</p> : null}
          <div className="row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={async () => {
                const res = await changePasscode(currentPw, newPw);
                setPwMsg(res.ok ? "Passcode changed. Sign in again with the new passcode." : res.error ?? "Could not change passcode.");
                if (res.ok) {
                  setCurrentPw(""); setNewPw("");
                  // Server revoked all sessions including this one.
                  router.push("/login");
                  router.refresh();
                }
              }}
            >
              Change passcode
            </button>
          </div>
        </div>
      </div>

      <div className="row">
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            await saveFoodDefaults({ meatVegDefault: meatVeg, riceDefault: rice, extraRules: extra });
            setSavedMsg("Settings saved.");
            await onSaved();
          }}
        >
          Save settings
        </button>
      </div>
      {savedMsg ? <p role="status" className="form-ok">{savedMsg}</p> : null}

      <p className="hint">
        AI provider keys are configured server-side via environment variables; the
        switcher above stores only non-secret provider/model overrides. Voice
        transcription runs server-side through OpenRouter when configured.
      </p>
    </section>
  );
}
