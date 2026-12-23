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
import type { DashboardSnapshot } from "@/lib/dashboard-data";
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

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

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

interface OptimisticDraft {
  name: string;
  kcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  busyLabel?: string;
}

interface PendingEntry extends OptimisticDraft {
  tempId: string;
  localDate: string;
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

export default function Dashboard({
  initialDate,
  initialDay,
  initialTrends,
}: {
  initialDate?: string;
  initialDay?: DayView | null;
  initialTrends?: TrendsData | null;
}) {
  const [date, setDate] = useState<string>(() => initialDate ?? initialDay?.date ?? todayKey());
  const [day, setDay] = useState<DayView | null>(() => initialDay ?? null);
  const dayRef = useRef<DayView | null>(day);
  dayRef.current = day;
  // Phase 9 (P9-AC-4): briefly mark newly added/re-logged entries.
  const [newEntryIds, setNewEntryIds] = useState<Set<string>>(() => new Set());
  const newEntryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Phase 8 (P8-AC-3): explicit loading state while an uncached date loads;
  // previous date's rows are hidden until the matching day view arrives.
  const [dayLoading, setDayLoading] = useState(false);
  const loadSeqRef = useRef(0);
  const visibleDay = dayLoading ? null : day && day.date === date ? day : null;
  const [error, setError] = useState<string | null>(null);
  const [pendingEntries, setPendingEntries] = useState<PendingEntry[]>([]);
  const pendingSeqRef = useRef(0);
  const didInitRef = useRef(false);
  const dateRef = useRef(date);
  const cacheRef = useRef<Map<string, DashboardSnapshot> | null>(null);
  if (!cacheRef.current) {
    const seed = new Map<string, DashboardSnapshot>();
    if (initialDay && initialTrends) {
      seed.set(initialDay.date, { day: initialDay, trends: initialTrends });
    }
    cacheRef.current = seed;
  }
  const [undoId, setUndoId] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const undoBusyRef = useRef(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerRef = useRef<HTMLDivElement | null>(null);
  const correctionRef = useRef<HTMLElement | null>(null);
  const [statusMessage, setStatusMessage] = useState("");
  const [estimateBusy, setEstimateBusy] = useState(false);
  const estimateBusyRef = useRef(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const confirmBusyRef = useRef(false);
  const [correctingBusy, setCorrectingBusy] = useState(false);
  const correctingBusyRef = useRef(false);

  function announce(message: string) {
    setStatusMessage(message);
  }

  // Phase 4 Favorites/Pantry/Recent panel and History & Trends state (P4-T6/T7).
  const [favoritesOpen, setFavoritesOpen] = useState(false);
  const [favoritesData, setFavoritesData] = useState<FavoritesData | null>(null);
  const [favoritesError, setFavoritesError] = useState<string | null>(null);
  const [trends, setTrends] = useState<TrendsData | null>(() => initialTrends ?? null);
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
  const photoBusyRef = useRef(false);
  const [photoError, setPhotoError] = useState<{ message: string; partialManual: Record<string, unknown> | null } | null>(null);

  // Phase 3 barcode scanner state (P3-T7).
  const [barcodeOpen, setBarcodeOpen] = useState(false);
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeBusy, setBarcodeBusy] = useState(false);
  const barcodeBusyRef = useRef(false);
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [barcodeResult, setBarcodeResult] = useState<BarcodeLookupState | null>(null);
  const [barcodeGrams, setBarcodeGrams] = useState("");
  const [barcodePantryMsg, setBarcodePantryMsg] = useState<string | null>(null);
  const [barcodeSaving, setBarcodeSaving] = useState(false);
  const barcodeSavingRef = useRef(false);
  const [barcodeCameraActive, setBarcodeCameraActive] = useState(false);
  const barcodeVideoRef = useRef<HTMLVideoElement | null>(null);
  const barcodeStreamRef = useRef<MediaStream | null>(null);
  const barcodeScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeScanBusyRef = useRef(false);

  // Phase 3 in-app voice capture state (P3-T8).
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const voiceBusyRef = useRef(false);
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceAudio, setVoiceAudio] = useState<RetainedAudio | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStreamRef = useRef<MediaStream | null>(null);
  const voiceTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceStartedAtRef = useRef<number>(0);

  // Store a write/load snapshot in the per-date client cache and, when it is
  // the date currently on screen, update the visible day + trends (P7-AC-7).
  const snapshotVersionRef = useRef<Map<string, number>>(new Map());
  const applySnapshot = useCallback((snapshot: DashboardSnapshot) => {
    if (!snapshot?.day?.date) return;
    const targetDate = snapshot.day.date;
    const previousTargetDay =
      dayRef.current?.date === targetDate ? dayRef.current : null;
    if (previousTargetDay) {
      const previousIds = new Set(previousTargetDay.entries.map((entry) => entry.id));
      const addedIds = snapshot.day.entries
        .filter((entry) => !previousIds.has(entry.id))
        .map((entry) => entry.id);
      if (addedIds.length > 0) {
        setNewEntryIds((prev) => {
          const next = new Set(prev);
          for (const id of addedIds) next.add(id);
          return next;
        });
        if (newEntryTimerRef.current) clearTimeout(newEntryTimerRef.current);
        newEntryTimerRef.current = setTimeout(() => {
          setNewEntryIds(new Set());
          newEntryTimerRef.current = null;
        }, 2800);
      }
    }
    snapshotVersionRef.current.set(
      targetDate,
      (snapshotVersionRef.current.get(targetDate) ?? 0) + 1,
    );
    const cache = cacheRef.current;
    const previous =
      cache?.get(targetDate) ?? (cache && cache.size > 0 ? [...cache.values()][0] : undefined);
    if (cache) {
      // A write response with changed settings/goals (e.g. auto-recalculated
      // TDEE) can change other dates' targets; drop those cached views so the
      // next visit loads fresh data instead of showing a stale target.
      if (
        previous &&
        JSON.stringify(previous.day.settings) !== JSON.stringify(snapshot.day.settings)
      ) {
        for (const key of [...cache.keys()]) {
          if (key !== targetDate) cache.delete(key);
        }
      }
      cache.set(targetDate, snapshot);
    }
    if (dateRef.current === targetDate) {
      // A write snapshot for the visible date supersedes any in-flight read.
      loadSeqRef.current += 1;
      setDayLoading(false);
      setDay(snapshot.day);
      setTrends(snapshot.trends);
      setTrendsError(null);
      setError(null);
    }
  }, []);

  const load = useCallback(async (d: string) => {
    const startVersion = snapshotVersionRef.current.get(d) ?? 0;
    // Monotonic request generation: only the latest selected date/load may
    // apply its snapshot; delayed out-of-order responses are ignored.
    const seq = ++loadSeqRef.current;
    setDayLoading(true);
    setStatusMessage(`Loading entries for ${d}…`);
    try {
      const deviceToday = todayKey();
      // Legacy-compatible pair; the shared server loader dedupes the reads
      // inside each request, and results are cached per date on the client.
      const [dayView, trendsView] = await Promise.all([getDay(d, deviceToday), getTrendsView(d)]);
      if (loadSeqRef.current !== seq || dateRef.current !== d) return;
      // If a write landed for this date while the read was in flight, keep the
      // newer write snapshot instead of overwriting it with the stale read.
      if ((snapshotVersionRef.current.get(d) ?? 0) !== startVersion) return;
      const snapshot: DashboardSnapshot = { day: dayView, trends: trendsView };
      cacheRef.current?.set(d, snapshot);
      setDay(dayView);
      setTrends(trendsView);
      setTrendsError(null);
      setError(null);
      applyThemeSetting(dayView.settings.theme);
      setDayLoading(false);
      setStatusMessage(`Loaded entries for ${d}.`);
    } catch {
      if (loadSeqRef.current !== seq || dateRef.current !== d) return;
      setDayLoading(false);
      setError("Could not load this day. Your entries were not changed — please reload.");
      setStatusMessage("Could not load this day.");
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

  const beginOptimistic = useCallback((localDate: string, drafts: OptimisticDraft[]): string[] => {
    const ids = drafts.map(() => {
      pendingSeqRef.current += 1;
      return `pending-${pendingSeqRef.current}`;
    });
    const rows: PendingEntry[] = drafts.map((draft, index) => ({
      ...draft,
      tempId: ids[index],
      localDate,
    }));
    setPendingEntries((prev) => [...prev, ...rows]);
    return ids;
  }, []);

  const rollbackOptimistic = useCallback((ids: string[]) => {
    if (ids.length === 0) return;
    const remove = new Set(ids);
    setPendingEntries((prev) => prev.filter((entry) => !remove.has(entry.tempId)));
  }, []);

  const commitOptimistic = useCallback(
    (ids: string[], snapshot: DashboardSnapshot) => {
      if (ids.length > 0) {
        const remove = new Set(ids);
        setPendingEntries((prev) => prev.filter((entry) => !remove.has(entry.tempId)));
      }
      applySnapshot(snapshot);
    },
    [applySnapshot],
  );

  useEffect(() => {
    if (initialDay && initialTrends) {
      // Server Action responses re-deliver fresh prop objects; only run the
      // one-time initial hydration work on mount.
      if (didInitRef.current) return;
      didInitRef.current = true;
      // Server-rendered initial dashboard: seed theme and renew the rolling
      // cookie via a lightweight route handler (no duplicate data fetch).
      applyThemeSetting(initialDay.settings.theme);
      void fetch("/api/session/renew", {
        method: "POST",
        credentials: "same-origin",
      }).catch(() => undefined);
      // The server rendered its own local date. If the device's timezone is
      // already on another calendar day (AC-24), switch to device-local today
      // and load just that day once.
      const clientToday = todayKey();
      if (clientToday !== initialDay.date) {
        void Promise.resolve().then(() => {
          dateRef.current = clientToday;
          setDate(clientToday);
          return load(clientToday);
        });
      }
      return;
    }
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
              if (!cancelled) {
                setTrends(view);
                cacheRef.current?.set(initialToday, { day: d, trends: view });
              }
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
  }, [initialDay, initialTrends, load]);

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
    return () => {
      if (newEntryTimerRef.current) {
        clearTimeout(newEntryTimerRef.current);
        newEntryTimerRef.current = null;
      }
    };
  }, []);

  // Publish the dynamic fixed-composer height so the Undo toast can sit
  // directly above it at any textarea size / safe-area inset (P6-AC-6).
  useEffect(() => {
    const el = composerRef.current;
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
  }, [day]);

  // Bring the Correct with AI panel into view and focus it when opened (P6-AC-5).
  useEffect(() => {
    if (!correctingEntry) return;
    const el = correctionRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, [correctingEntry]);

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

  const pendingForDate = useMemo(
    () => pendingEntries.filter((entry) => entry.localDate === date),
    [pendingEntries, date],
  );

  const totals = useMemo(() => {
    const entries = visibleDay?.entries ?? [];
    return [...entries, ...pendingForDate].reduce(
      (acc, e) => ({
        kcal: acc.kcal + e.kcal,
        proteinG: acc.proteinG + e.proteinG,
        carbsG: acc.carbsG + e.carbsG,
        fatG: acc.fatG + e.fatG,
      }),
      { kcal: 0, proteinG: 0, carbsG: 0, fatG: 0 }
    );
  }, [visibleDay, pendingForDate]);

  function navigateToDate(d: string) {
    dateRef.current = d;
    setDate(d);
    const cached = cacheRef.current?.get(d);
    if (cached) {
      // Cached selection supersedes any in-flight uncached read.
      loadSeqRef.current += 1;
      setDayLoading(false);
      setDay(cached.day);
      setTrends(cached.trends);
      setTrendsError(null);
      setError(null);
      applyThemeSetting(cached.day.settings.theme);
      return;
    }
    void load(d);
  }

  async function toggleFavorites() {
    const next = !favoritesOpen;
    setFavoritesOpen(next);
    if (next) await loadFavorites();
  }

  async function onDelete(id: string) {
    announce("Deleting entry…");
    let result;
    try {
      result = await deleteEntry(id, todayKey());
    } catch {
      setError("Could not delete that entry. Nothing was changed — please try again.");
      announce("Could not delete entry. Please try again.");
      return;
    }
    applySnapshot(result);
    setUndoId(id);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoId(null), 10000);
    announce("Entry removed. Undo is available.");
  }

  async function onUndo(id: string) {
    if (undoBusyRef.current) return;
    undoBusyRef.current = true;
    setUndoBusy(true);
    announce("Undoing delete…");
    const snapshotDate = date;
    try {
      const result = await undoDeleteEntry(id, snapshotDate, todayKey());
      applySnapshot(result);
      setUndoId(null);
      announce("Delete undone. Entry restored.");
    } catch {
      setError("Could not undo that delete. Please try again.");
      announce("Could not undo delete. Please try again.");
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  }

  async function callEstimate() {
    if (estimateBusyRef.current) return;
    if (!mealText.trim()) return;
    estimateBusyRef.current = true;
    setEstimateBusy(true);
    setEstimateError(null);
    announce("Estimating your meal…");
    try {
      const res = await fetch("/api/ai/estimate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: mealText, forceWebSearch }),
      });
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      if (!res.ok || !data || !Array.isArray(data.items)) {
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "The AI provider could not estimate that meal right now. Your text has been kept — please retry, or enter it manually.";
        setEstimateError({
          message,
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        announce("Estimate failed. Your text was kept — please try again.");
        return;
      }
      setPreview({
        mode: "estimate",
        items: (data.items as Array<Record<string, unknown>>).map(toPreviewItem),
        searchStatus: typeof data.searchStatus === "string" ? data.searchStatus : "ai-only",
        providerUsed: typeof data.providerUsed === "string" ? data.providerUsed : undefined,
        fallbackUsed: data.fallbackUsed === true,
      });
      announce("Estimate ready — review Preview & Confirm.");
    } catch {
      const message =
        "Could not reach the AI provider. Your text has been kept — please retry, or enter it manually.";
      setEstimateError({ message, partialManual: null });
      announce("Estimate failed. Your text was kept — please try again.");
    } finally {
      estimateBusyRef.current = false;
      setEstimateBusy(false);
    }
  }

  async function callCorrect() {
    if (!correctingEntry) return;
    if (correctingBusyRef.current) return;
    const entry = correctingEntry;
    correctingBusyRef.current = true;
    setCorrectingBusy(true);
    setCorrectionError(null);
    announce("Correcting entry…");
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
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "The AI provider could not correct that entry right now. Your correction has been kept — please retry.";
        setCorrectionError({
          message,
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        announce("Correction failed. Your correction was kept — please try again.");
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
      announce("Correction ready — review Preview & Confirm.");
    } catch {
      const message =
        "Could not reach the AI provider. Your correction has been kept — please retry.";
      setCorrectionError({ message, partialManual: null });
      announce("Correction failed. Your correction was kept — please try again.");
    } finally {
      correctingBusyRef.current = false;
      setCorrectingBusy(false);
    }
  }

  function startCorrection(entry: DayView["entries"][number]) {
    setCorrectingEntry(entry);
    setCorrectionText("");
    setCorrectionForce(false);
    setCorrectionError(null);
    setPreview(null);
    announce("Correction panel opened.");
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
    if (photoBusyRef.current) return;
    photoBusyRef.current = true;
    setPhotoBusy(true);
    setPhotoError(null);
    announce("Analyzing photos…");
    try {
      if (photoFiles.length === 0) {
        setPhotoError({ message: "Select at least one photo first.", partialManual: null });
        announce("Photo analysis failed. Select at least one photo first.");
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
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "The vision provider could not analyze those photos right now. Your photos have been kept — please retry, or enter the item manually.";
        setPhotoError({
          message,
          partialManual:
            data?.partialManual && typeof data.partialManual === "object"
              ? (data.partialManual as Record<string, unknown>)
              : null,
        });
        announce("Photo analysis failed. Your photos were kept — please try again.");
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
      announce("Photos analyzed — preview ready.");
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not analyze those photos. Your photos have been kept — please retry, or enter the item manually.";
      setPhotoError({ message, partialManual: null });
      announce("Photo analysis failed. Your photos were kept — please try again.");
    } finally {
      photoBusyRef.current = false;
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
    if (barcodeBusyRef.current) return;
    const raw = rawOverride ?? barcodeInput;
    stopBarcodeCamera();
    barcodeBusyRef.current = true;
    setBarcodeBusy(true);
    setBarcodeError(null);
    setBarcodePantryMsg(null);
    announce("Looking up barcode…");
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
        announce("Barcode lookup failed. Please try again.");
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
      announce(data.found === true ? "Barcode product found." : "Barcode not found.");
    } catch {
      setBarcodeResult(null);
      setBarcodeError(
        "Could not reach barcode lookup. Please photograph the nutrition label or enter the item manually.",
      );
      announce("Barcode lookup failed. Please try again.");
    } finally {
      barcodeBusyRef.current = false;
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

  async function saveBarcodeProductToPantry() {
    if (barcodeSavingRef.current) return;
    const product = barcodeResult?.product;
    if (!product || !barcodeResult) return;
    barcodeSavingRef.current = true;
    setBarcodeSaving(true);
    setBarcodePantryMsg(null);
    announce("Saving product to Favorites/Pantry…");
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
      applySnapshot(result);
      setBarcodePantryMsg("Saved to Favorites/Pantry.");
      announce("Product saved.");
      if (favoritesOpen || favoritesData !== null) {
        void loadFavorites();
      }
    } catch {
      setBarcodePantryMsg("Could not save to Favorites/Pantry.");
      announce("Could not save product. Please try again.");
    } finally {
      barcodeSavingRef.current = false;
      setBarcodeSaving(false);
    }
  }

  async function submitVoiceAudio(audio: RetainedAudio) {
    if (voiceBusyRef.current) return;
    voiceBusyRef.current = true;
    setVoiceBusy(true);
    announce("Transcribing recording…");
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
        const message =
          typeof data?.error === "string" && data.error
            ? data.error
            : "Transcription is unavailable right now. Your recording was kept — retry or type your meal manually.";
        setVoiceError(message);
        announce("Transcription failed. Your recording was kept — retry or type manually.");
        return;
      }
      setMealText(data.transcript);
      setVoiceAudio(null);
      setVoiceError(null);
      announce("Transcription complete — meal description updated.");
    } catch {
      const message =
        "Could not reach transcription. Your recording was kept — retry or type your meal manually.";
      setVoiceError(message);
      announce("Transcription failed. Your recording was kept — retry or type manually.");
    } finally {
      voiceBusyRef.current = false;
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
    if (confirmBusyRef.current) return;
    if (!preview) return;
    if (previewHasMissingRequiredValues(preview.items)) {
      setError("Fill in every required preview value before saving.");
      announce("Could not save: fill in every required preview value before saving.");
      return;
    }
    const items = preview.items
      .filter((it) => it.name.trim())
      .map(fromPreviewItem);
    if (items.length === 0) {
      setError("Preview needs at least one named item before saving.");
      announce("Could not save: preview needs at least one named item.");
      return;
    }
    confirmBusyRef.current = true;
    setConfirmBusy(true);
    setError(null);
    announce("Saving confirmed entry…");
    try {
      if (preview.mode === "estimate" || preview.mode === "photo" || preview.mode === "barcode") {
        const result = await confirmAiEntries(date, items, todayKey());
        setPreview(null);
        setMealText("");
        setCorrectionText("");
        setCorrectingEntry(null);
        applySnapshot(result);
        announce("Saved. Entry added to your day.");
        return;
      }
      if (preview.originalEntryId) {
        const result = await confirmEntryCorrection(preview.originalEntryId, items[0], todayKey());
        setPreview(null);
        setMealText("");
        setCorrectionText("");
        setCorrectingEntry(null);
        applySnapshot(result);
        announce("Saved. Entry updated.");
        return;
      }
    } catch {
      setError("Could not save the confirmed item. Nothing was changed — please try again.");
      announce("Could not save the confirmed item. Please try again.");
      return;
    } finally {
      confirmBusyRef.current = false;
      setConfirmBusy(false);
    }
  }

  if (!day) {
    return <main style={{ padding: 16 }}>{error ?? "Loading…"}</main>;
  }

  const viewDay: DayView = visibleDay ?? { ...day, entries: [] };
  const target = viewDay.target;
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
  for (const e of viewDay.entries) {
    if (e.groupId) {
      const last = rows[rows.length - 1];
      if (last?.type === "group" && last.groupId === e.groupId) last.entries.push(e);
      else rows.push({ type: "group", groupId: e.groupId, entries: [e] });
    } else {
      rows.push({ type: "single", entry: e });
    }
  }

  return (
    <main style={{ maxWidth: 640, margin: "0 auto", padding: "16px 16px calc(var(--composer-height, 120px) + 24px)" }}>
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {statusMessage}
      </div>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h1 style={{ fontSize: 20, margin: 0 }}>Calorie Tracker</h1>
        <form action={logout}>
          <button type="submit" className="btn btn-secondary">
            Log out
          </button>
        </form>
      </header>

      {error ? (
        <p role="alert" style={{ color: "var(--danger)" }}>{error}</p>
      ) : null}

      {/* Date navigation (AC-24) */}
      <nav style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", marginTop: 16 }} aria-label="Day navigation">
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigateToDate(shiftLocalDate(dateRef.current, -1))}
        >← Prev</button>
        <strong suppressHydrationWarning>{date}</strong>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigateToDate(shiftLocalDate(dateRef.current, 1))}
        >Next →</button>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => navigateToDate(todayKey())}
        >Today</button>
      </nav>

      {/* Hero + macros (AC-6, AC-7) */}
      <section className={`card ${heroClass}`} style={{ padding: 20, marginTop: 16, textAlign: "center" }}>
        <div style={{ fontSize: 40, fontWeight: 700 }}>
          {r0(totals.kcal)} <span className="muted" style={{ fontSize: 20 }}>/ {r0(target.kcal)} kcal</span>
        </div>
        {target.kind === "surplus" && overKcal > 0 ? (
          <div>+{r0(overKcal)} over bulking target</div>
        ) : null}
        {target.kind === "limit" && overKcal > 0 ? (
          <div>{r0(overKcal)} kcal over goal</div>
        ) : null}
        <div style={{ display: "grid", gap: 10, marginTop: 16, textAlign: "left" }}>
          <MacroBar label="Protein" value={totals.proteinG} goal={target.proteinG} />
          <MacroBar label="Carbs" value={totals.carbsG} goal={target.carbsG} />
          <MacroBar label="Fat" value={totals.fatG} goal={target.fatG} />
        </div>
      </section>

      {/* Day list (AC-17) */}
      <section
        style={{ marginTop: 16, display: "grid", gap: 10 }}
        aria-label="Entries for the day"
        aria-busy={dayLoading ? "true" : undefined}
      >
        {dayLoading ? (
          <div
            data-day-loading="true"
            className="card"
            style={{ padding: 12, display: "flex", alignItems: "center", gap: 8 }}
          >
            <Spinner />
            <span className="muted">Loading entries…</span>
          </div>
        ) : visibleDay === null && pendingForDate.length === 0 ? (
          <p className="muted">Loading entries…</p>
        ) : rows.length === 0 && pendingForDate.length === 0 ? (
          <p className="muted">No entries for this day yet. Use Manual entry below.</p>
        ) : null}
        {pendingForDate.map((pending) => (
          <div
            key={pending.tempId}
            className="card"
            data-pending="true"
            aria-busy="true"
            style={{ padding: 12, opacity: 0.75 }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
              <strong>{pending.name}</strong>
              <span>
                {r0(pending.kcal)} kcal · P {r1(pending.proteinG)}g · C {r1(pending.carbsG)}g · F {r1(pending.fatG)}g
              </span>
            </div>
            <div className="muted" style={{ fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
              <Spinner />
              {pending.busyLabel ?? "Saving…"}
            </div>
          </div>
        ))}
        {rows.map((row) =>
          row.type === "single" ? (
            <EntryRow
              key={row.entry.id}
              entry={row.entry}
              isNew={newEntryIds.has(row.entry.id)}
              onSnapshot={applySnapshot}
              onDelete={() => onDelete(row.entry.id)}
              onCorrect={() => startCorrection(row.entry)}
              onSaveFavorite={async () => {
                const result = await saveEntryToFavorites(row.entry.id, undefined, date, todayKey());
                applySnapshot(result);
                if (favoritesData !== null) {
                  setFavoritesData((prev) =>
                    prev ? { ...prev, favoriteMeals: [result.favorite, ...prev.favoriteMeals] } : prev,
                  );
                }
              }}
            />
          ) : (
            <div
              key={row.groupId}
              className={`card${row.entries.some((e) => newEntryIds.has(e.id)) ? " entry-new" : ""}`}
              data-entry-new={row.entries.some((e) => newEntryIds.has(e.id)) ? "true" : undefined}
              style={{ padding: 12 }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                <div className="muted" style={{ fontSize: 13 }}>
                  <span suppressHydrationWarning>
                    {new Date(row.entries[0].createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                  </span>
                  {" · "}
                  {r0(row.entries.reduce((s, e) => s + e.kcal, 0))} kcal · P{" "}
                  {r1(row.entries.reduce((s, e) => s + e.proteinG, 0))}g · C{" "}
                  {r1(row.entries.reduce((s, e) => s + e.carbsG, 0))}g · F{" "}
                  {r1(row.entries.reduce((s, e) => s + e.fatG, 0))}g
                </div>
                <GroupSaveButton
                  onSave={async () => {
                    const result = await saveGroupToFavorites(row.groupId, undefined, date, todayKey());
                    applySnapshot(result);
                    if (favoritesData !== null) {
                      setFavoritesData((prev) =>
                        prev ? { ...prev, favoriteMeals: [result.favorite, ...prev.favoriteMeals] } : prev,
                      );
                    }
                  }}
                />
              </div>
              {row.entries.map((e) => (
                <EntryRow key={e.id} entry={e} onSnapshot={applySnapshot} onDelete={() => onDelete(e.id)} onCorrect={() => startCorrection(e)} nested />
              ))}
            </div>
          )
        )}
      </section>

      {/* Lightweight gamification strip (P4-T4/P4-T7, AC-32, U2) */}
      <section
        className="card"
        aria-label="Logging streak and goals"
        style={{ padding: "12px 14px", marginTop: 16, display: "grid", gap: 8 }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14 }}>
            Streak: {day.gamification.currentStreak} {day.gamification.currentStreak === 1 ? "day" : "days"}
          </strong>
          <div
            aria-label="Weekly target-hit calendar"
            style={{ display: "flex", gap: 6, alignItems: "center" }}
          >
            {day.gamification.weeklyDots.map((dot) => (
              <span
                key={dot.date}
                aria-label={`${dot.date} ${dot.status}`}
                title={`${dot.date}: ${dot.status} (${r0(dot.totalKcal)} / ${r0(dot.targetKcal)} kcal)`}
                style={{
                  display: "inline-block",
                  width: 14,
                  height: 14,
                  borderRadius: 999,
                  border: "1px solid var(--border)",
                  background:
                    dot.status === "hit"
                      ? "var(--accent)"
                      : dot.status === "miss"
                        ? "var(--danger)"
                        : "transparent",
                }}
              />
            ))}
          </div>
        </div>
        <div
          aria-label="Milestone badges"
          style={{ display: "flex", gap: 8, flexWrap: "wrap", fontSize: 12 }}
        >
          {day.gamification.badges.map((badge) => (
            <span
              key={badge.id}
              className="muted"
              style={{
                padding: "2px 8px",
                borderRadius: 999,
                border: "1px solid var(--border)",
                opacity: badge.earned ? 1 : 0.55,
                fontWeight: badge.earned ? 700 : 400,
              }}
            >
              {badge.label}
              {badge.earned ? " ✓" : ` (${badge.progress}/${badge.threshold})`}
            </span>
          ))}
        </div>
      </section>

      {/* Collapsible Favorites & Recent panel (P4-T6, AC-11/AC-17/AC-19/AC-22) */}
      <div style={{ marginTop: 16 }}>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => void toggleFavorites()}
          aria-expanded={favoritesOpen}
        >
          Favorites &amp; Recent
        </button>
      </div>
      {favoritesOpen ? (
        <FavoritesPanel
          data={favoritesData}
          error={favoritesError}
          date={date}
          onSnapshot={applySnapshot}
          onBeginOptimistic={(drafts) => beginOptimistic(date, drafts)}
          onCommitOptimistic={commitOptimistic}
          onRollbackOptimistic={rollbackOptimistic}
          onAnnounce={announce}
          onPantryRemoved={(id) =>
            setFavoritesData((prev) =>
              prev ? { ...prev, pantryItems: prev.pantryItems.filter((item) => item.id !== id) } : prev,
            )
          }
          onFavoriteRemoved={(id) =>
            setFavoritesData((prev) =>
              prev ? { ...prev, favoriteMeals: prev.favoriteMeals.filter((fav) => fav.id !== id) } : prev,
            )
          }
          onFavoriteSaved={(favorite) =>
            setFavoritesData((prev) =>
              prev ? { ...prev, favoriteMeals: [favorite, ...prev.favoriteMeals] } : prev,
            )
          }
        />
      ) : null}

      {/* AI failure banner (AC-34): input/toggle preserved, Retry/manual options */}
      {estimateError ? (
        <section className="card" style={{ padding: 16, marginTop: 16 }}>
          <p role="alert" style={{ color: "var(--danger)", marginTop: 0 }}>{estimateError.message}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={estimateBusy}
              aria-busy={estimateBusy ? "true" : undefined}
              onClick={() => void callEstimate()}
            >
              {estimateBusy ? <><Spinner />Retrying…</> : "Retry"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={enterManually}>Enter manually</button>
          </div>
        </section>
      ) : null}

      {/* Photo capture panel (P3-T6, AC-8/AC-11/AC-14/AC-22/AC-23/AC-34) */}
      {photoOpen ? (
        <section className="card" style={{ padding: 16, marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Photo capture</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            <div className="segmented-group" role="group" aria-label="Photo mode">
              <button
                type="button"
                className="btn btn-segmented"
                aria-pressed={photoMode === "label"}
                onClick={() => setPhotoMode("label")}
              >
                Nutrition label
              </button>
              <button
                type="button"
                className="btn btn-segmented"
                aria-pressed={photoMode === "meal"}
                onClick={() => setPhotoMode("meal")}
              >
                Meal photo(s)
              </button>
            </div>
            <button type="button" className="btn btn-secondary" onClick={() => setPhotoOpen(false)}>
              Close photo panel
            </button>
          </div>
          <label style={{ display: "grid", gap: 4, fontSize: 13, marginTop: 10 }}>
            Add photos
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              onChange={(e) => onPhotoFilesChange(e.target.files)}
            />
          </label>
          {photoPrepared ? (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
              {photoPrepared.map((p, i) => (
                <span key={i} style={{ display: "grid", gap: 4 }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={p.previewUrl}
                    alt={`Selected photo ${i + 1}`}
                    style={{ width: 72, height: 72, objectFit: "cover", borderRadius: 8 }}
                  />
                  <button
                    type="button"
                    className="btn btn-destructive"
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
            <p className="muted" style={{ fontSize: 13, margin: "8px 0 0" }}>
              {photoFiles.map((f) => f.name).join(", ")}
            </p>
          ) : null}
          <div style={{ display: "grid", gap: 8, marginTop: 10 }}>
            {photoMode === "label" ? (
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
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
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                Photo note (optional)
                <textarea
                  rows={2}
                  value={photoNote}
                  onChange={(e) => setPhotoNote(e.target.value)}
                />
              </label>
            )}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void analyzePhoto()}
                disabled={photoBusy}
                aria-busy={photoBusy ? "true" : undefined}
              >
                {photoBusy ? <><Spinner />Analyzing…</> : "Analyze photo"}
              </button>
            </div>
            {photoError ? (
              <div role="alert" style={{ display: "grid", gap: 8 }}>
                <p style={{ color: "var(--danger)", margin: 0 }}>{photoError.message}</p>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={photoBusy}
                    aria-busy={photoBusy ? "true" : undefined}
                    onClick={() => void analyzePhoto()}
                  >
                    {photoBusy ? <><Spinner />Retrying…</> : "Retry"}
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => enterManuallyFrom(photoError.partialManual)}>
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
        <section className="card" style={{ padding: 16, marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Barcode scanner</h2>
          <div style={{ display: "grid", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {barcodeCameraActive ? (
                <button type="button" className="btn btn-secondary" onClick={stopBarcodeCamera}>
                  Stop camera
                </button>
              ) : (
                <button type="button" className="btn btn-secondary" onClick={() => void startBarcodeCamera()}>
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
                aria-label="Barcode camera preview"
                style={{ width: "100%", maxHeight: 240, borderRadius: 8, background: "#000", objectFit: "cover" }}
              />
            ) : null}
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Barcode number
              <input
                inputMode="numeric"
                value={barcodeInput}
                onChange={(e) => setBarcodeInput(e.target.value)}
                placeholder="e.g. 9300652011005"
              />
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Upload barcode image
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void onBarcodeImageSelected(e.target.files?.[0] ?? null)}
              />
            </label>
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
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  stopBarcodeCamera();
                  setBarcodeOpen(false);
                }}
              >
                Close barcode panel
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
                  <button type="button" className="btn btn-secondary" onClick={() => enterManuallyFrom(null)}>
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
        </section>
      ) : null}

      {/* Voice recording panel (P3-T8, AC-8/AC-13/AC-34) */}
      {voiceRecording || voiceBusy || voiceError || voiceAudio ? (
        <section
          className="card"
          style={{ padding: 16, marginTop: 16 }}
          aria-label="Voice recording"
          aria-busy={voiceBusy ? "true" : undefined}
        >
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Voice recording</h2>
          {voiceRecording ? (
            <div style={{ display: "grid", gap: 8 }}>
              <p className="muted" style={{ margin: 0, fontSize: 13 }} role="status">
                Recording… {voiceElapsed}s / 60s
              </p>
              <button type="button" className="btn btn-destructive" onClick={stopVoiceRecording}>
                Stop recording
              </button>
            </div>
          ) : null}
          {voiceBusy ? (
            <p className="muted" style={{ margin: 0, fontSize: 13, display: "flex", alignItems: "center", gap: 8 }} role="status">
              <Spinner />
              {voiceError ? "Retrying transcription…" : "Transcribing recording…"}
            </p>
          ) : null}
          {voiceError || (voiceAudio && !voiceBusy) ? (
            <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
              {voiceError ? (
                <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{voiceError}</p>
              ) : null}
              {voiceAudio ? (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={voiceBusy}
                  aria-busy={voiceBusy ? "true" : undefined}
                  onClick={() => void submitVoiceAudio(voiceAudio)}
                >
                  {voiceBusy ? <><Spinner />Retrying…</> : "Retry transcription"}
                </button>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}

      {/* Preview & Confirm (AC-14): nothing is saved until Confirm */}
      {preview ? (
        <PreviewConfirmPanel
          preview={preview}
          confirming={confirmBusy}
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
            const result = await savePantryItemAction(
              {
                name: candidate.name,
                brand: candidate.brand ?? null,
                barcode: candidate.barcode ?? null,
                kcalPer100g: per100(candidate.kcalPer100g, "calories"),
                proteinPer100g: per100(candidate.proteinPer100g, "protein"),
                carbsPer100g: per100(candidate.carbsPer100g, "carbs"),
                fatPer100g: per100(candidate.fatPer100g, "fat"),
                defaultServingGrams: candidate.defaultServingGrams,
                assumptionNote: candidate.assumptionNote ?? null,
              },
              date,
              todayKey(),
            );
            applySnapshot(result);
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

      {undoId ? (
        <div role="status" className="card toast">
          <span>Entry deleted.</span>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={undoBusy}
            aria-busy={undoBusy ? "true" : undefined}
            onClick={() => void onUndo(undoId)}
          >
            {undoBusy ? <><Spinner />Undoing…</> : "Undo"}
          </button>
        </div>
      ) : null}

      {/* Natural-language correction prompt (AC-20, P2-T7) */}
      {correctingEntry ? (
        <section
          ref={correctionRef}
          tabIndex={-1}
          className="card panel-focus"
          style={{ padding: 16, marginTop: 16, scrollMarginTop: 12 }}
          aria-label="Correct entry with AI"
        >
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Correct with AI</h2>
          <p className="muted" style={{ fontSize: 13 }}>
            Correcting: {correctingEntry.name} ({r0(correctingEntry.kcal)} kcal)
          </p>
          <div style={{ display: "grid", gap: 8 }}>
            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              Correction instruction
              <textarea
                rows={2}
                value={correctionText}
                onChange={(e) => setCorrectionText(e.target.value)}
              />
            </label>
            <label className="check-label">
              <input
                type="checkbox"
                checked={correctionForce}
                onChange={(e) => setCorrectionForce(e.target.checked)}
              />
              Force web search
            </label>
            {correctionError ? (
              <>
                <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{correctionError.message}</p>
                <p className="muted" style={{ fontSize: 13, margin: 0 }}>
                  Your correction text is kept above. Retry, or use Edit on the entry to change it manually.
                </p>
              </>
            ) : null}
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn btn-primary"
                disabled={correctingBusy}
                aria-busy={correctingBusy ? "true" : undefined}
                onClick={() => void callCorrect()}
              >
                {correctingBusy ? <><Spinner />Correcting…</> : "Correct"}
              </button>
              {correctionError ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={correctingBusy}
                  aria-busy={correctingBusy ? "true" : undefined}
                  onClick={() => void callCorrect()}
                >
                  {correctingBusy ? <><Spinner />Retrying…</> : "Retry"}
                </button>
              ) : null}
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => { setCorrectingEntry(null); setCorrectionError(null); }}
              >
                Cancel
              </button>
            </div>
          </div>
        </section>
      ) : null}

      <HistoryTrendsSection
        trends={trends}
        error={trendsError}
        localDate={date}
        onSnapshot={applySnapshot}
      />

      <ManualEntryForm
        key={manualPrefill ? manualPrefill.nonce : "manual-base"}
        date={date}
        onBeginOptimistic={(drafts) => beginOptimistic(date, drafts)}
        onCommitOptimistic={commitOptimistic}
        onRollbackOptimistic={rollbackOptimistic}
        onAnnounce={announce}
        prefill={manualPrefill}
      />
      <TdeeCalculator
        onSetGoal={async (goal, meta) => {
          const result = await applyGoal(date, goal, meta, todayKey());
          applySnapshot(result);
        }}
        onOverride={async (g) => {
          const result = await overrideGoal(g, date, todayKey());
          applySnapshot(result);
        }}
      />
      <SettingsPanel day={day} localDate={date} onSnapshot={applySnapshot} />

      {/* Bottom thumb-zone input bar (AC-8): text composer + Force web
          search toggle, Manual entry link, and Photo/Barcode/Voice capture */}
      <div
        ref={composerRef}
        className="composer"
        style={{
          position: "fixed", left: 0, right: 0, bottom: 0, padding: "10px 12px calc(10px + env(safe-area-inset-bottom))",
          background: "var(--bg)", borderTop: "1px solid var(--border)", display: "grid", gap: 8, zIndex: 10,
        }}
      >
        <label style={{ display: "grid", gap: 4, fontSize: 13, minWidth: 0 }}>
          Meal description
          <textarea
            rows={2}
            value={mealText}
            onChange={(e) => setMealText(e.target.value)}
            placeholder="e.g. 200g chicken breast and a bowl of white rice"
            style={{ width: "100%", boxSizing: "border-box" }}
          />
        </label>
        <label className="check-label" style={{ justifySelf: "flex-end" }}>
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
            onClick={() => void callEstimate()}
            disabled={estimateBusy || !mealText.trim()}
            aria-busy={estimateBusy ? "true" : undefined}
          >
            {estimateBusy ? <><Spinner />Estimating…</> : "Estimate"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              stopBarcodeCamera();
              setPhotoOpen(true);
              setBarcodeOpen(false);
              setPhotoError(null);
            }}
          >
            Photo
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setBarcodeOpen(true);
              setPhotoOpen(false);
              setBarcodeError(null);
            }}
          >
            Barcode
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => void startVoiceRecording()}>
            Voice
          </button>
        </div>
      </div>
    </main>
  );
}

function PreviewConfirmPanel({
  preview,
  confirming,
  onChangeItem,
  onRemoveItem,
  onCancel,
  onConfirm,
  onSavePantry,
  onRetake,
}: {
  preview: PreviewState;
  confirming: boolean;
  onChangeItem: (index: number, patch: Partial<PreviewItem>) => void;
  onRemoveItem: (index: number) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onSavePantry: (candidate: PreviewPantryCandidate) => Promise<void>;
  onRetake: () => void;
}) {
  const [pantryMsg, setPantryMsg] = useState<string | null>(null);
  const [pantrySaving, setPantrySaving] = useState(false);
  const pantrySavingRef = useRef(false);
  const panelRef = useRef<HTMLElement | null>(null);

  // Bring Preview & Confirm into view and focus it when results arrive (P6-AC-5).
  useEffect(() => {
    const el = panelRef.current;
    if (!el) return;
    el.scrollIntoView({ block: "start" });
    el.focus({ preventScroll: true });
  }, []);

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
    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
      {label}
      {el}
    </label>
  );

  return (
    <section
      ref={panelRef}
      tabIndex={-1}
      className="card panel-focus"
      style={{ padding: 16, marginTop: 16, scrollMarginTop: 12 }}
      aria-label="Preview and confirm AI estimate"
    >
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Preview &amp; Confirm</h2>
      <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
        Search: {searchBadgeText(preview.searchStatus)}
        {preview.providerUsed ? ` · provider: ${preview.providerUsed}` : ""}
      </p>
      {preview.fallbackUsed ? (
        <p>Fallback provider used for this estimate.</p>
      ) : null}
      {preview.flaggedFields && preview.flaggedFields.length > 0 ? (
        <div role="alert" style={{ display: "grid", gap: 4, color: "#b7791f", fontSize: 13 }}>
          {preview.flaggedFields.map((f) => (
            <p key={f} style={{ margin: 0 }}>
              {fieldDisplayName(f)} was unreadable or low-confidence — enter it manually before confirming.
            </p>
          ))}
        </div>
      ) : null}
      {preview.mode === "correction" && preview.originalKcal !== undefined ? (
        <p>
          kcal change: {r0(Math.abs(totals.kcal - preview.originalKcal))} kcal ({r0(preview.originalKcal)} →{" "}
          {r0(totals.kcal)})
        </p>
      ) : null}
      <div style={{ display: "grid", gap: 12 }}>
        {preview.items.map((item, i) => (
          <div key={i} style={{ display: "grid", gap: 8, borderTop: i > 0 ? "1px solid var(--border)" : undefined, paddingTop: i > 0 ? 10 : 0 }}>
            {item.assumptionNote ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>{item.assumptionNote}</p>
            ) : null}
            {field(
              `Preview item ${i + 1} name`,
              <input value={item.name} onChange={(e) => onChangeItem(i, { name: e.target.value })} />,
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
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
            <button type="button" className="btn btn-destructive" onClick={() => onRemoveItem(i)}>
              Remove item {i + 1}
            </button>
          </div>
        ))}
      </div>
      {preview.items.length > 1 ? (
        <p style={{ fontWeight: 600 }}>
          Subtotal: {r0(totals.kcal)} kcal · P {r1(totals.proteinG)}g · C {r1(totals.carbsG)}g · F {r1(totals.fatG)}g
        </p>
      ) : null}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
        <button type="button" className="btn btn-secondary" onClick={onCancel}>Cancel</button>
        {preview.mode === "photo" ? (
          <button type="button" className="btn btn-secondary" onClick={onRetake}>
            Retake photo
          </button>
        ) : null}
        {effectivePantryCandidate ? (
          <button
            type="button"
            className="btn btn-secondary"
            disabled={missingRequired || pantrySaving}
            aria-busy={pantrySaving ? "true" : undefined}
            onClick={async () => {
              if (!effectivePantryCandidate || missingRequired || pantrySavingRef.current) return;
              pantrySavingRef.current = true;
              setPantrySaving(true);
              setPantryMsg(null);
              try {
                await onSavePantry(effectivePantryCandidate);
                setPantryMsg("Saved to Favorites/Pantry.");
              } catch {
                setPantryMsg("Could not save to Favorites/Pantry.");
              } finally {
                pantrySavingRef.current = false;
                setPantrySaving(false);
              }
            }}
          >
            {pantrySaving ? <><Spinner />Saving…</> : "Save to Favorites/Pantry"}
          </button>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          onClick={onConfirm}
          disabled={missingRequired || confirming}
          aria-busy={confirming ? "true" : undefined}
        >
          {confirming ? <><Spinner />Saving…</> : "Confirm & Save"}
        </button>
      </div>
      {pantryMsg ? <p role="status">{pantryMsg}</p> : null}
    </section>
  );
}

function FavoritesPanel({
  data,
  error,
  date,
  onSnapshot,
  onBeginOptimistic,
  onCommitOptimistic,
  onRollbackOptimistic,
  onAnnounce,
  onPantryRemoved,
  onFavoriteRemoved,
  onFavoriteSaved,
}: {
  data: FavoritesData | null;
  error: string | null;
  date: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onAnnounce: (message: string) => void;
  onPantryRemoved: (id: string) => void;
  onFavoriteRemoved: (id: string) => void;
  onFavoriteSaved: (favorite: FavoritesData["favoriteMeals"][number]) => void;
}) {
  const [actionError, setActionError] = useState<string | null>(null);
  const [gramsById, setGramsById] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const busyRef = useRef(false);

  async function runAction<T extends DashboardSnapshot>(
    key: string,
    fn: () => Promise<T>,
    after?: (result: T) => void,
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    setActionError(null);
    try {
      const result = await fn();
      onSnapshot(result);
      after?.(result);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : "Could not complete that action.");
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  async function runRelog<T extends DashboardSnapshot>(
    key: string,
    optimistic: OptimisticDraft[],
    fn: () => Promise<T>,
  ) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyKey(key);
    setActionError(null);
    const tempIds = onBeginOptimistic(optimistic);
    onAnnounce("Re-logging entry…");
    try {
      const result = await fn();
      onCommitOptimistic(tempIds, result);
      onAnnounce("Entry re-logged and added.");
    } catch (err) {
      onRollbackOptimistic(tempIds);
      setActionError(err instanceof Error ? err.message : "Could not complete that action.");
      onAnnounce("Could not re-log entry. Please try again.");
    } finally {
      busyRef.current = false;
      setBusyKey(null);
    }
  }

  return (
    <section className="card" style={{ padding: 16, marginTop: 12, display: "grid", gap: 12 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Favorites &amp; Recent</h2>
      {error || actionError ? (
        <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>
          {actionError ?? error}
        </p>
      ) : null}
      {!data ? (
        <p className="muted" style={{ margin: 0 }}>Loading…</p>
      ) : (
        <>
          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Pantry</h3>
            {data.pantryItems.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                No Pantry items yet. Save a scanned label or barcode product to reuse it here.
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.pantryItems.map((item) => (
                  <li key={item.id} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                    <strong>{item.name}</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {r1(item.kcalPer100g)} kcal/100g · P {r1(item.proteinPer100g)}g · C{" "}
                      {r1(item.carbsPer100g)}g · F {r1(item.fatPer100g)}g · default {item.defaultServingGrams}g
                    </span>
                    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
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
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyKey === `${item.id}-relog`}
                        aria-busy={busyKey === `${item.id}-relog` ? "true" : undefined}
                        onClick={() => {
                          const raw = (gramsById[item.id] ?? "").trim();
                          const grams = raw ? Number(raw) : item.defaultServingGrams;
                          const optimisticGrams =
                            Number.isFinite(grams) && grams > 0 ? grams : item.defaultServingGrams;
                          const ratio = optimisticGrams / 100;
                          void runRelog(
                            `${item.id}-relog`,
                            [
                              {
                                name: item.name,
                                kcal: item.kcalPer100g * ratio,
                                proteinG: item.proteinPer100g * ratio,
                                carbsG: item.carbsPer100g * ratio,
                                fatG: item.fatPer100g * ratio,
                                busyLabel: "Re-logging…",
                              },
                            ],
                            async () => {
                              const opts = raw ? { grams: Number(raw) } : {};
                              return await relogPantryItem(item.id, date, opts, todayKey());
                            },
                          );
                        }}
                      >
                        {busyKey === `${item.id}-relog` ? <><Spinner />Re-logging…</> : "Re-log"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-destructive"
                        disabled={busyKey === `${item.id}-remove`}
                        aria-busy={busyKey === `${item.id}-remove` ? "true" : undefined}
                        onClick={() =>
                          void runAction(
                            `${item.id}-remove`,
                            () => deletePantryItemAction(item.id, date, todayKey()),
                            () => onPantryRemoved(item.id),
                          )
                        }
                      >
                        {busyKey === `${item.id}-remove` ? <><Spinner />Removing…</> : "Remove from Pantry"}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Favorites</h3>
            {data.favoriteMeals.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                No saved Favorites yet. Use Save to Favorites on a day entry, grouped card, or Recent meal.
              </p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.favoriteMeals.map((fav) => {
                  const kcal = fav.items.reduce((sum, it) => sum + it.kcal, 0);
                  const protein = fav.items.reduce((sum, it) => sum + it.proteinG, 0);
                  const carbs = fav.items.reduce((sum, it) => sum + it.carbsG, 0);
                  const fat = fav.items.reduce((sum, it) => sum + it.fatG, 0);
                  return (
                    <li key={fav.id} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                      <strong>{fav.name}</strong>
                      <span className="muted" style={{ fontSize: 12 }}>
                        {fav.kind === "group" ? `${fav.items.length} items` : "Single item"} · {r0(kcal)} kcal · P{" "}
                        {r1(protein)}g · C {r1(carbs)}g · F {r1(fat)}g
                      </span>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={busyKey === `${fav.id}-relog`}
                          aria-busy={busyKey === `${fav.id}-relog` ? "true" : undefined}
                          onClick={() =>
                            void runRelog(
                              `${fav.id}-relog`,
                              fav.items.map((it) => ({
                                name: it.name,
                                kcal: it.kcal,
                                proteinG: it.proteinG,
                                carbsG: it.carbsG,
                                fatG: it.fatG,
                                busyLabel: "Re-logging…",
                              })),
                              () => relogFavoriteMeal(fav.id, date, todayKey()),
                            )
                          }
                        >
                          {busyKey === `${fav.id}-relog` ? <><Spinner />Re-logging…</> : "Re-log"}
                        </button>
                        <button
                          type="button"
                          className="btn btn-destructive"
                          disabled={busyKey === `${fav.id}-remove`}
                          aria-busy={busyKey === `${fav.id}-remove` ? "true" : undefined}
                          onClick={() =>
                            void runAction(
                              `${fav.id}-remove`,
                              () => deleteFavoriteMealAction(fav.id, date, todayKey()),
                              () => onFavoriteRemoved(fav.id),
                            )
                          }
                        >
                          {busyKey === `${fav.id}-remove` ? <><Spinner />Removing…</> : "Remove from Favorites"}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div>
            <h3 style={{ fontSize: 15, margin: "0 0 6px" }}>Recent meals</h3>
            {data.recentMeals.length === 0 ? (
              <p className="muted" style={{ margin: 0, fontSize: 13 }}>No recent meals yet.</p>
            ) : (
              <ul style={{ listStyle: "none", padding: 0, margin: 0, display: "grid", gap: 8 }}>
                {data.recentMeals.map((recent) => (
                  <li key={recent.key} className="card" style={{ padding: 10, display: "grid", gap: 6 }}>
                    <strong>{recent.name}</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      {recent.kind === "group" ? `${recent.items.length} items` : "Single item"} ·{" "}
                      {r0(recent.totalKcal)} kcal · P {r1(recent.totalProteinG)}g · C{" "}
                      {r1(recent.totalCarbsG)}g · F {r1(recent.totalFatG)}g
                    </span>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={busyKey === `${recent.key}-relog`}
                        aria-busy={busyKey === `${recent.key}-relog` ? "true" : undefined}
                        onClick={() =>
                          void runRelog(
                            `${recent.key}-relog`,
                            recent.items.map((it) => ({
                              name: it.name,
                              kcal: it.kcal,
                              proteinG: it.proteinG,
                              carbsG: it.carbsG,
                              fatG: it.fatG,
                              busyLabel: "Re-logging…",
                            })),
                            () => relogRecentMeal(recent, date, todayKey()),
                          )
                        }
                      >
                        {busyKey === `${recent.key}-relog` ? <><Spinner />Re-logging…</> : "Re-log"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={busyKey === `${recent.key}-save`}
                        aria-busy={busyKey === `${recent.key}-save` ? "true" : undefined}
                        onClick={() =>
                          void runAction(
                            `${recent.key}-save`,
                            () =>
                              saveFavoriteMealAction(
                                {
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
                                },
                                date,
                                todayKey(),
                              ),
                            (result) => onFavoriteSaved(result.favorite),
                          )
                        }
                      >
                        {busyKey === `${recent.key}-save` ? <><Spinner />Saving…</> : "Save to Favorites"}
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
  localDate,
  onSnapshot,
}: {
  trends: TrendsData | null;
  error: string | null;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
}) {
  const [windowDays, setWindowDays] = useState<7 | 30>(7);
  const [weightKg, setWeightKg] = useState("");
  const [checkInDate, setCheckInDate] = useState(() => todayKey());
  const [weightNote, setWeightNote] = useState("");
  const [weightError, setWeightError] = useState<string | null>(null);
  const [autoRecalcOverride, setAutoRecalcOverride] = useState<boolean | null>(null);
  const [open, setOpen] = useState(false);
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
      const result = await logWeightCheckIn({
        localDate: checkInDate || deviceToday,
        weightKg: kg,
        note: weightNote.trim() || null,
        todayLocalDate: deviceToday,
        snapshotDate: localDate,
      });
      onSnapshot(result);
    } catch (err) {
      setWeightError(err instanceof Error ? err.message : "Could not log weight check-in.");
    }
  }

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="history-trends-panel"
          onClick={() => setOpen((value) => !value)}
        >
          History &amp; Trends
        </button>
      </h2>
      <div id="history-trends-panel" hidden={!open} style={{ display: "grid", gap: 12, marginTop: 8 }}>
      {error ? <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{error}</p> : null}

      <div className="segmented-group" role="group" aria-label="History window">
        <button
          type="button"
          className="btn btn-segmented"
          aria-pressed={windowDays === 7}
          onClick={() => setWindowDays(7)}
        >
          7 days
        </button>
        <button
          type="button"
          className="btn btn-segmented"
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
        style={{ width: "100%", height: 120 }}
      >
        <line x1="8" y1={baseline} x2={chartW - 8} y2={baseline} stroke="var(--border)" strokeWidth="1" />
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
                fill="var(--border)"
                opacity="0.6"
              />
              <rect
                x={x}
                y={baseline - h}
                width={barW}
                height={h}
                fill="var(--accent)"
                rx="1"
              />
            </g>
          );
        })}
      </svg>
      <p style={{ margin: 0, fontSize: 13 }}>
        {windowDays === 7 ? "7-day average" : "30-day average"}:{" "}
        {r0(series?.averageLoggedKcal ?? 0)} kcal logged
        {series ? ` across ${series.loggedDaysCount} day(s)` : ""} · full-window{" "}
        {r0(series?.averageWindowKcal ?? 0)} kcal · P {r1(series?.averageLoggedMacros.proteinG ?? 0)}g
      </p>

      <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <h3 style={{ fontSize: 15, margin: "0 0 8px" }}>Weight log</h3>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Check-in weight (kg)
            <input
              type="number"
              step="any"
              min="0"
              value={weightKg}
              onChange={(e) => setWeightKg(e.target.value)}
            />
          </label>
          <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
            Check-in date
            <input type="date" value={checkInDate} onChange={(e) => setCheckInDate(e.target.value)} />
          </label>
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 13, marginTop: 8 }}>
          Weight note (optional)
          <input value={weightNote} onChange={(e) => setWeightNote(e.target.value)} />
        </label>
        <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 8, flexWrap: "wrap" }}>
          <button type="button" className="btn btn-primary" onClick={() => void submitWeight()}>Log weight</button>
        </div>
        <label className="check-label" style={{ marginTop: 8 }}>
          <input
            type="checkbox"
            checked={autoRecalc}
            onChange={(e) => {
              const checked = e.target.checked;
              setAutoRecalcOverride(checked);
              void saveAutoRecalcTdee(checked, localDate, todayKey())
                .then((result) => onSnapshot(result))
                .catch((err) => {
                  setAutoRecalcOverride(!checked);
                  setWeightError(err instanceof Error ? err.message : "Could not save auto-recalc setting.");
                });
            }}
          />
          Auto-recalculate TDEE on weight check-in
        </label>
        {weightError ? <p role="alert" style={{ color: "var(--danger)", margin: "6px 0 0" }}>{weightError}</p> : null}

        <svg
          role="img"
          aria-label="Weight trend chart"
          viewBox={`0 0 ${chartW} 80`}
          style={{ width: "100%", height: 80, marginTop: 10 }}
        >
          {weightPoints.length > 1 ? (
            <polyline points={trendLine} fill="none" stroke="var(--accent)" strokeWidth="2" />
          ) : null}
          {weightPoints.map((p, i) => (
            <circle key={p.id} cx={wx(i)} cy={wy(p.weightKg)} r="3" fill="var(--accent)" />
          ))}
        </svg>

        {trends && trends.weightCheckIns.length > 0 ? (
          <ul style={{ listStyle: "none", padding: 0, margin: "8px 0 0", display: "grid", gap: 6 }}>
            {trends.weightCheckIns.map((w) => (
              <li
                key={w.id}
                style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center", fontSize: 13 }}
              >
                <span>
                  {w.localDate} · {w.weightKg} kg{w.note ? ` · ${w.note}` : ""}
                </span>
                <button
                  type="button"
                  className="btn btn-destructive"
                  onClick={() => {
                    void deleteWeightCheckInAction(w.id, localDate, todayKey())
                      .then((result) => onSnapshot(result))
                      .catch((err) => {
                        setWeightError(err instanceof Error ? err.message : "Could not delete weight check-in.");
                      });
                  }}
                >
                  Remove check-in
                </button>
              </li>
            ))}
          </ul>
        ) : null}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", borderTop: "1px solid var(--border)", paddingTop: 10 }}>
        <a href="/api/export?format=csv" download className="btn btn-secondary">
          Export CSV
        </a>
        <a href="/api/export?format=json" download className="btn btn-secondary">
          Export JSON
        </a>
      </div>
      </div>
    </section>
  );
}

function MacroBar({ label, value, goal }: { label: string; value: number; goal: number }) {
  const pct = goal > 0 ? Math.min(100, (value / goal) * 100) : 0;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}>
        <span>{label}</span>
        <span>{r1(value)}g / {r1(goal)}g</span>
      </div>
      <div className="macro-bar-bg">
        <div className="macro-bar-fill" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

type Entry = DayView["entries"][number];

function GroupSaveButton({ onSave }: { onSave: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busyRef = useRef(false);
  return (
    <span style={{ display: "inline-grid", gap: 6 }}>
      <button
        type="button"
        className="btn btn-secondary"
        disabled={busy}
        aria-busy={busy ? "true" : undefined}
        onClick={async () => {
          if (busyRef.current) return;
          busyRef.current = true;
          setBusy(true);
          setError(null);
          try {
            await onSave();
          } catch {
            setError("Could not save that meal to Favorites. Please try again.");
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        }}
      >
        {busy ? <><Spinner />Saving…</> : "Save to Favorites"}
      </button>
      {error ? <span role="alert" style={{ color: "var(--danger)", fontSize: 13 }}>{error}</span> : null}
    </span>
  );
}

function EntryRow({
  entry,
  onSnapshot,
  onDelete,
  onCorrect,
  onSaveFavorite,
  nested,
  isNew,
}: {
  entry: Entry;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onDelete: () => Promise<void>;
  onCorrect?: () => void;
  onSaveFavorite?: () => Promise<void>;
  nested?: boolean;
  isNew?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [busyActions, setBusyActions] = useState<Record<string, boolean>>({});
  const busyRefs = useRef<Record<string, boolean>>({});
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
    setEditError(null);
    setEditing(true);
  }

  function startBusy(action: string): boolean {
    if (busyRefs.current[action]) return false;
    busyRefs.current[action] = true;
    setBusyActions((prev) => ({ ...prev, [action]: true }));
    return true;
  }

  function finishBusy(action: string) {
    busyRefs.current[action] = false;
    setBusyActions((prev) => {
      const next = { ...prev };
      delete next[action];
      return next;
    });
  }

  async function saveEdit() {
    setEditError(null);
    if (!name.trim() || !kcal.trim() || !Number.isFinite(Number(kcal)) || Number(kcal) < 0) {
      setEditError("Each item needs a name and calories.");
      return;
    }
    if (!startBusy("edit")) return;
    try {
      const result = await editEntry(
        entry.id,
        {
          name: name.trim(),
          kcal: Number(kcal),
          proteinG: Number(proteinG || 0),
          carbsG: Number(carbsG || 0),
          fatG: Number(fatG || 0),
          grams: entry.grams ? Number(editGrams || entry.grams) : entry.grams,
          quantity: entry.quantity,
          unit: entry.unit,
        },
        todayKey(),
      );
      setGramsDraft(null);
      setEditing(false);
      setEditError(null);
      onSnapshot(result);
    } catch {
      setEditError("Could not save that entry. Your changes were kept — please try again.");
    } finally {
      finishBusy("edit");
    }
  }

  async function handleDelete() {
    if (!startBusy("delete")) return;
    try {
      await onDelete();
    } finally {
      finishBusy("delete");
    }
  }

  async function handleSaveFavorite() {
    if (!onSaveFavorite) return;
    if (!startBusy("save")) return;
    try {
      await onSaveFavorite();
    } finally {
      finishBusy("save");
    }
  }

  async function handleScale(fn: () => Promise<DashboardSnapshot>) {
    if (!startBusy("scale")) return;
    try {
      const result = await fn();
      setGramsDraft(null);
      onSnapshot(result);
    } finally {
      finishBusy("scale");
    }
  }

  const body = (
    <>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
        <strong>{entry.name}</strong>
        <span>
          {r0(entry.kcal)} kcal · P {r1(entry.proteinG)}g · C {r1(entry.carbsG)}g · F {r1(entry.fatG)}g
        </span>
      </div>
      <div className="muted" style={{ fontSize: 13 }}>
        {entry.grams ? `${entry.grams}g · ` : entry.quantity ? `${entry.quantity} ${entry.unit ?? ""} · ` : ""}
        <span suppressHydrationWarning>
          {new Date(entry.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
        </span>
        {entry.assumptionNote ? ` · ${entry.assumptionNote}` : ""}
      </div>
      {editing ? (
        <div style={{ display: "grid", gap: 6, marginTop: 8 }}>
          <input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} />
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
            <input aria-label="Calories kcal" type="number" value={kcal} onChange={(e) => setKcal(e.target.value)} />
            <input aria-label="Protein g" type="number" value={proteinG} onChange={(e) => setProteinG(e.target.value)} />
            <input aria-label="Carbs g" type="number" value={carbsG} onChange={(e) => setCarbsG(e.target.value)} />
            <input aria-label="Fat g" type="number" value={fatG} onChange={(e) => setFatG(e.target.value)} />
          </div>
          {entry.grams ? (
            <input aria-label="Grams" type="number" value={editGrams} onChange={(e) => setEditGrams(e.target.value)} />
          ) : null}
          {editError ? <p role="alert" style={{ color: "var(--danger)", margin: 0 }}>{editError}</p> : null}
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            <button
              type="button"
              className="btn btn-primary"
              disabled={busyActions.edit}
              aria-busy={busyActions.edit ? "true" : undefined}
              onClick={() => void saveEdit()}
            >
              {busyActions.edit ? <><Spinner />Saving…</> : "Save"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => { setEditError(null); setEditing(false); }}>Cancel</button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="btn btn-secondary" onClick={openEdit}>Edit</button>
          {onCorrect ? (
            <button type="button" className="btn btn-secondary" onClick={onCorrect}>Correct with AI</button>
          ) : null}
          {onSaveFavorite ? (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={busyActions.save}
              aria-busy={busyActions.save ? "true" : undefined}
              onClick={() => void handleSaveFavorite()}
            >
              {busyActions.save ? <><Spinner />Saving…</> : "Save to Favorites"}
            </button>
          ) : null}
          {entry.grams ? (
            <span style={{ display: "flex", gap: 4, alignItems: "center" }}>
              <input
                aria-label={`New grams for ${entry.name}`}
                type="number"
                value={scaleGrams}
                onChange={(e) => setGramsDraft({ forGrams: entry.grams, value: e.target.value })}
                style={{ width: 80 }}
              />
              g
              <button
                type="button"
                className="btn btn-secondary"
                disabled={busyActions.scale}
                aria-busy={busyActions.scale ? "true" : undefined}
                onClick={() => void handleScale(async () => {
                  return await scaleEntryByGrams(entry.id, Number(scaleGrams), todayKey());
                })}
              >
                {busyActions.scale ? <><Spinner />Scaling…</> : "Scale"}
              </button>
            </span>
          ) : (
            <span style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
              {[0.5, 1.5, 2].map((m) => (
                <button
                  key={m}
                  type="button"
                  className="btn btn-secondary"
                  disabled={busyActions.scale}
                  aria-busy={busyActions.scale ? "true" : undefined}
                  onClick={() => void handleScale(async () => {
                    return await scaleEntryByMultiplier(entry.id, m, todayKey());
                  })}
                >
                  {m}×
                </button>
              ))}
            </span>
          )}
          <button
            type="button"
            className="btn btn-destructive"
            disabled={busyActions.delete}
            aria-busy={busyActions.delete ? "true" : undefined}
            onClick={() => void handleDelete()}
          >
            {busyActions.delete ? <><Spinner />Deleting…</> : "Delete"}
          </button>
        </div>
      )}
    </>
  );

  return nested ? (
    <div style={{ padding: "8px 0", borderTop: "1px solid var(--border)" }}>{body}</div>
  ) : (
    <div
      className={`card${isNew ? " entry-new" : ""}`}
      data-entry-new={isNew ? "true" : undefined}
      style={{ padding: 12 }}
    >
      {body}
    </div>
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
  onBeginOptimistic,
  onCommitOptimistic,
  onRollbackOptimistic,
  onAnnounce,
  prefill,
}: {
  date: string;
  onBeginOptimistic: (drafts: OptimisticDraft[]) => string[];
  onCommitOptimistic: (ids: string[], snapshot: DashboardSnapshot) => void;
  onRollbackOptimistic: (ids: string[]) => void;
  onAnnounce: (message: string) => void;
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
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);

  function setItem(i: number, patch: Partial<ManualItem>) {
    setItems((prev) => prev.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busyRef.current) return;
    setError(null);
    const filled = items.filter((it) =>
      [it.name, it.kcal, it.proteinG, it.carbsG, it.fatG, it.grams, it.quantity, it.unit].some((v) => v.trim()),
    );
    const invalid = filled.some((it) => {
      if (!it.name.trim() || !it.kcal.trim()) return true;
      const kcal = Number(it.kcal);
      if (!Number.isFinite(kcal) || kcal < 0) return true;
      return [it.proteinG, it.carbsG, it.fatG, it.grams, it.quantity].some((raw) => {
        if (!raw.trim()) return false;
        const n = Number(raw);
        return !Number.isFinite(n) || n < 0;
      });
    });
    if (filled.length === 0 || invalid) {
      setError("Each item needs a name and calories (non-negative numbers).");
      onAnnounce("Could not add entry: each item needs a name and calories.");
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
    const submittedItemsSignature = JSON.stringify(items);
    busyRef.current = true;
    setBusy(true);
    onAnnounce("Adding entry…");
    const tempIds = onBeginOptimistic(
      inputs.map((input) => ({
        name: input.name,
        kcal: input.kcal,
        proteinG: input.proteinG,
        carbsG: input.carbsG,
        fatG: input.fatG,
        busyLabel: "Adding…",
      })),
    );
    try {
      const result =
        inputs.length > 1
          ? await addManualEntries(inputs, todayKey())
          : await addManualEntry(inputs[0], todayKey());
      onCommitOptimistic(tempIds, result);
      // Only clear the form if the user has not started typing the next
      // entry while this save was in flight.
      setItems((prev) =>
        JSON.stringify(prev) === submittedItemsSignature ? [blankItem()] : prev,
      );
      onAnnounce("Entry added.");
    } catch {
      onRollbackOptimistic(tempIds);
      setError("Could not save that entry. Your input was kept — please try again.");
      onAnnounce("Could not add entry. Please try again.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  const field = (label: string, el: React.ReactNode) => (
    <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
      {label}
      {el}
    </label>
  );

  return (
    <section id="manual-entry" className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>Manual entry</h2>
      <p className="muted" style={{ fontSize: 13 }} suppressHydrationWarning>
        Saves to {date}. Grams XOR quantity+unit. Add another item to log a
        multi-item submission as one grouped card.
      </p>
      <form onSubmit={submit} style={{ display: "grid", gap: 10 }}>
        {items.map((it, i) => (
          <div key={i} style={{ display: "grid", gap: 8, borderTop: i > 0 ? "1px solid var(--border)" : undefined, paddingTop: i > 0 ? 10 : 0 }}>
            {field(
              i === 0 ? "Name" : `Item ${i + 1} name`,
              <input value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
            )}
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {field(i === 0 ? "Calories (kcal)" : `Item ${i + 1} calories (kcal)`, <input type="number" step="any" min="0" value={it.kcal} onChange={(e) => setItem(i, { kcal: e.target.value })} />)}
              {field(i === 0 ? "Protein (g)" : `Item ${i + 1} protein (g)`, <input type="number" step="any" min="0" value={it.proteinG} onChange={(e) => setItem(i, { proteinG: e.target.value })} />)}
              {field(i === 0 ? "Carbs (g)" : `Item ${i + 1} carbs (g)`, <input type="number" step="any" min="0" value={it.carbsG} onChange={(e) => setItem(i, { carbsG: e.target.value })} />)}
              {field(i === 0 ? "Fat (g)" : `Item ${i + 1} fat (g)`, <input type="number" step="any" min="0" value={it.fatG} onChange={(e) => setItem(i, { fatG: e.target.value })} />)}
              {field(i === 0 ? "Grams (optional)" : `Item ${i + 1} grams (optional)`, <input type="number" step="any" min="0" value={it.grams} onChange={(e) => setItem(i, { grams: e.target.value })} />)}
              {i === 0 ? field("Quantity (optional)", <input type="number" step="any" min="0" value={it.quantity} onChange={(e) => setItem(i, { quantity: e.target.value })} />) : null}
              {i === 0 ? field("Unit (e.g. egg)", <input value={it.unit} onChange={(e) => setItem(i, { unit: e.target.value })} />) : null}
            </div>
            {items.length > 1 ? (
              <button
                type="button"
                className="btn btn-destructive"
                onClick={() => setItems((prev) => prev.filter((_, idx) => idx !== i))}
              >
                Remove item {i + 1}
              </button>
            ) : null}
          </div>
        ))}
        <button type="button" className="btn btn-secondary" onClick={() => setItems((prev) => [...prev, blankItem()])}>
          Add another item
        </button>
        {error ? <p role="alert" style={{ color: "var(--danger)" }}>{error}</p> : null}
        <button
          type="submit"
          className="btn btn-primary"
          disabled={busy}
          aria-busy={busy ? "true" : undefined}
        >
          {busy ? <><Spinner />Adding…</> : "Add entry"}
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
  const [open, setOpen] = useState(false);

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

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };
  const inp = sel;

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="tdee-panel"
          onClick={() => setOpen((value) => !value)}
        >
          TDEE calculator (metric)
        </button>
      </h2>
      <div id="tdee-panel" hidden={!open} style={{ marginTop: 12 }}>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Gender
          <select style={sel} value={gender} onChange={(e) => setGender(e.target.value as "male" | "female")}>
            <option value="male">Male</option>
            <option value="female">Female</option>
          </select>
        </label>
        <label>Age (years)<input style={inp} type="number" value={ageYears} onChange={(e) => setAgeYears(e.target.value)} /></label>
        <label>Weight (kg)<input style={inp} type="number" step="any" value={weightKg} onChange={(e) => setWeightKg(e.target.value)} /></label>
        <label>Height (cm)<input style={inp} type="number" step="any" value={heightCm} onChange={(e) => setHeightCm(e.target.value)} /></label>
        <label>Activity
          <select style={sel} value={multiplier} onChange={(e) => setMultiplier(e.target.value)}>
            {ACTIVITY_LEVELS.map((a) => (
              <option key={a.key} value={a.multiplier}>{a.label} ({a.multiplier})</option>
            ))}
          </select>
        </label>
        <label>Body fat % (optional)<input style={inp} type="number" step="any" value={bodyFat} onChange={(e) => setBodyFat(e.target.value)} /></label>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        onClick={compute}
        style={{ marginTop: 12 }}
      >
        Calculate
      </button>
      {calcError ? <p role="alert" style={{ color: "var(--danger)" }}>{calcError}</p> : null}
      {notice ? <p role="status">{notice}</p> : null}
      {result ? (
        <div style={{ marginTop: 16, display: "grid", gap: 12 }}>
          <div>BMR {r0(result.bmr)} kcal · Maintenance {r0(result.tabs.maintenance.kcal)} kcal/day ({r0(result.weeklyMaintenanceKcal)}/week)</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Sedentary {r0(result.tdeeByActivity.sedentary)} · Light {r0(result.tdeeByActivity.light)} · Moderate {r0(result.tdeeByActivity.moderate)} · Heavy {r0(result.tdeeByActivity.heavy)} · Athlete {r0(result.tdeeByActivity.athlete)}
          </div>
          <div>BMI {r1(result.bmi.value)} ({result.bmi.classification})</div>
          <div className="muted" style={{ fontSize: 13 }}>
            Ideal weight — Hamwi {r1(result.idealWeightKg.hamwi)}kg · Devine {r1(result.idealWeightKg.devine)}kg · Robinson {r1(result.idealWeightKg.robinson)}kg · Miller {r1(result.idealWeightKg.miller)}kg · Max muscular potential (Berkhan, weight at 5% body fat) {r1(result.maxMuscularPotentialKg)}kg
          </div>
          {(["maintenance", "cutting", "bulking"] as const).map((tab) => (
            <div key={tab} className="card" style={{ padding: 12 }}>
              <strong style={{ textTransform: "capitalize" }}>{tab}</strong> — {r0(result.tabs[tab].kcal)} kcal
              {(["moderateCarb", "lowerCarb", "higherCarb"] as const).map((split) => {
                const s = result.tabs[tab].splits[split];
                const label = split === "moderateCarb" ? "Moderate Carb 30/35/35" : split === "lowerCarb" ? "Lower Carb 40/40/20" : "Higher Carb 30/20/50";
                return (
                  <div key={split} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 6 }}>
                    <span style={{ fontSize: 14 }}>{label}: P {r1(s.proteinG)}g · C {r1(s.carbsG)}g · F {r1(s.fatG)}g</span>
                    <button type="button" className="btn btn-secondary" onClick={() => void setGoal({ tab, split })}>Set as my daily goal</button>
                  </div>
                );
              })}
            </div>
          ))}
          <div style={{ display: "flex", gap: 8, alignItems: "end", flexWrap: "wrap" }}>
            <label>Custom offset (kcal)
              <input style={inp} type="number" value={customOffset} onChange={(e) => setCustomOffset(e.target.value)} />
            </label>
            <button type="button" className="btn btn-secondary" onClick={() => void setGoal({ customOffsetKcal: Number(customOffset || 0) })}>Set custom goal</button>
          </div>
        </div>
      ) : null}

      <h3 style={{ fontSize: 15 }}>Manual target override</h3>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        <label>Calories (kcal)<input style={inp} type="number" value={ovKcal} onChange={(e) => setOvKcal(e.target.value)} /></label>
        <label>Protein (g)<input style={inp} type="number" value={ovP} onChange={(e) => setOvP(e.target.value)} /></label>
        <label>Carbs (g)<input style={inp} type="number" value={ovC} onChange={(e) => setOvC(e.target.value)} /></label>
        <label>Fat (g)<input style={inp} type="number" value={ovF} onChange={(e) => setOvF(e.target.value)} /></label>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        style={{ marginTop: 10 }}
        onClick={async () => {
          await onOverride({ kcal: Number(ovKcal), proteinG: Number(ovP), carbsG: Number(ovC), fatG: Number(ovF) });
          setNotice("Manual override saved (applies as the viewed date's limit goal).");
        }}
      >
        Save override
      </button>
      </div>
    </section>
  );
}

function SettingsPanel({
  day,
  localDate,
  onSnapshot,
}: {
  day: DayView;
  localDate: string;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
}) {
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
  const [open, setOpen] = useState(false);

  const sel = { width: "100%", padding: "8px", borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--fg)" };

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
      <h2 style={{ marginTop: 0, fontSize: 17 }}>
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="settings-panel"
          onClick={() => setOpen((value) => !value)}
        >
          Settings
        </button>
      </h2>
      <div id="settings-panel" hidden={!open} style={{ marginTop: 8 }}>

      <h3 style={{ fontSize: 15 }}>My Food Defaults</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Region: Australia. Actively used by AI estimation, correction, and meal photo prompts.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>Meat &amp; vegetables measured
          <select style={sel} value={meatVeg} onChange={(e) => setMeatVeg(e.target.value as "raw" | "cooked")}>
            <option value="raw">Raw (default)</option>
            <option value="cooked">Cooked</option>
          </select>
        </label>
        <label>Jasmine white rice measured
          <select style={sel} value={rice} onChange={(e) => setRice(e.target.value as "cooked" | "raw")}>
            <option value="cooked">Cooked (default)</option>
            <option value="raw">Raw</option>
          </select>
        </label>
        <label>Extra personal rules
          <textarea style={sel} rows={3} value={extra} onChange={(e) => setExtra(e.target.value)} />
        </label>
      </div>

      <h3 style={{ fontSize: 15 }}>AI provider</h3>
      <p className="muted" style={{ fontSize: 13 }}>
        Choose the primary AI provider and optional model overrides. API keys stay
        server-side in environment variables and are never shown here.
      </p>
      <div style={{ display: "grid", gap: 8 }}>
        <label>
          Primary AI provider
          <select
            style={sel}
            value={aiProvider}
            onChange={(e) => setAiProvider(e.target.value as "opencode_go" | "openrouter")}
          >
            <option value="opencode_go">OpenCode Go (primary)</option>
            <option value="openrouter">OpenRouter (primary)</option>
          </select>
        </label>
        <label>
          OpenCode Go model
          <input style={sel} value={opencodeGoModel} onChange={(e) => setOpencodeGoModel(e.target.value)} />
        </label>
        <label>
          OpenRouter model
          <input style={sel} value={openrouterModel} onChange={(e) => setOpenrouterModel(e.target.value)} />
        </label>
        {aiSummary ? (
          <p className="muted" style={{ fontSize: 12, margin: 0 }}>
            Effective AI models — primary: {aiSummary.primary.provider} ({aiSummary.primary.model}); fallback:{" "}
            {aiSummary.fallback.provider} ({aiSummary.fallback.model})
            {aiSummary.primary.configured ? " · primary configured" : " · primary not configured"}
            {aiSummary.fallback.configured ? " · fallback configured" : " · fallback not configured"}.
          </p>
        ) : null}
        <button
          type="button"
          className="btn btn-primary"
          onClick={async () => {
            const result = await saveAiSettings(
              {
                primaryProvider: aiProvider,
                opencodeGoModel,
                openrouterModel,
              },
              localDate,
              todayKey(),
            );
            onSnapshot(result);
            setAiSavedMsg("AI settings saved.");
          }}
        >
          Save AI settings
        </button>
        {aiSavedMsg ? <p role="status">{aiSavedMsg}</p> : null}
      </div>

      <h3 style={{ fontSize: 15 }}>Theme</h3>
      <select
        aria-label="Theme"
        style={sel}
        value={theme}
        onChange={async (e) => {
          const t = e.target.value as "system" | "light" | "dark";
          setTheme(t);
          applyThemeSetting(t);
          try {
            const result = await saveTheme(t, localDate, todayKey());
            onSnapshot(result);
          } catch {
            setTheme(day.settings.theme);
            applyThemeSetting(day.settings.theme);
          }
        }}
      >
        <option value="system">System (AMOLED true-black in dark)</option>
        <option value="light">Light</option>
        <option value="dark">Dark (AMOLED true-black)</option>
      </select>

      <h3 style={{ fontSize: 15 }}>Change passcode</h3>
      <div style={{ display: "grid", gap: 8 }}>
        <input type="password" aria-label="Current passcode" placeholder="Current passcode" value={currentPw} onChange={(e) => setCurrentPw(e.target.value)} autoComplete="current-password" />
        <input type="password" aria-label="New passcode" placeholder="New passcode (6+ characters)" value={newPw} onChange={(e) => setNewPw(e.target.value)} autoComplete="new-password" />
        {pwMsg ? <p role="status">{pwMsg}</p> : null}
        <button
          type="button"
          className="btn btn-secondary"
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

      <button
        type="button"
        className="btn btn-primary"
        style={{ marginTop: 16 }}
        onClick={async () => {
          const result = await saveFoodDefaults(
            { meatVegDefault: meatVeg, riceDefault: rice, extraRules: extra },
            localDate,
            todayKey(),
          );
          onSnapshot(result);
          setSavedMsg("Settings saved.");
        }}
      >
        Save settings
      </button>
      {savedMsg ? <p role="status">{savedMsg}</p> : null}

      <p className="muted" style={{ fontSize: 12, marginTop: 16 }}>
        AI provider keys are configured server-side via environment variables; the
        switcher above stores only non-secret provider/model overrides. Voice
        transcription runs server-side through OpenRouter when configured.
      </p>
      </div>
    </section>
  );
}
