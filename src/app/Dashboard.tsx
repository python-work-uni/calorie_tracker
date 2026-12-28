"use client";

import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DayView } from "./actions";
import type { DashboardSnapshot, TrendsData } from "@/lib/dashboard-data";
import type { DailyGoal, GoalSelection, TdeeProfile } from "@/lib/tdee";
import { HistoryTrendsSection } from "./HistoryTrendsSection";
import { MealComposer, type MealComposerHandle } from "./MealComposer";
import { EntriesSectionLazy } from "./EntriesSectionLazy";
import { DashboardTopLazy } from "./DashboardTopLazy";
import { SettingsPanel } from "./SettingsPanel";
import { TdeeCalculator } from "./TdeeCalculator";
import {
  applyThemeSetting,
  todayKey,
  type AiErrorState,
  type OptimisticDraft,
  type PreviewState,
} from "./dashboard-shared";
import { VoiceRecordingPanel } from "./VoiceRecordingPanel";
import { FavoritesSection } from "./FavoritesSection";
import { GymCardioSection } from "./GymCardioSection";
import { ManualEntryForm } from "./ManualEntryForm";

const PhotoCapturePanel = lazy(() =>
  import("./PhotoCapturePanel"),
);
const PreviewSection = lazy(() =>
  import("./PreviewSection"),
);
const CorrectionPanel = lazy(() =>
  import("./CorrectionPanel"),
);
const BarcodeLookupPanel = lazy(() =>
  import("./BarcodeLookupPanel"),
);

// Phase 10 (P10-AC-1): the barcode decoder library is loaded on demand
// through a dynamic import so it stays out of the initial dashboard bundle.
// Only the Barcode panel or an image decode triggers it.
const CAMERA_UNAVAILABLE =
  "Camera unavailable. Enter the barcode or upload an image.";
type BarcodeDecoderModule = typeof import("@/lib/barcode/decoder");
let barcodeDecoderPromise: Promise<BarcodeDecoderModule> | null = null;
function loadBarcodeDecoder(): Promise<BarcodeDecoderModule> {
  if (!barcodeDecoderPromise) barcodeDecoderPromise = import("@/lib/barcode/decoder");
  return barcodeDecoderPromise;
}

function BarcodeScannerPanel({
  date,
  onClose,
  onPreview,
  onSnapshot,
  onAnnounce,
  onManualPrefill,
  onOpenLabelPhoto,
  onFavoritesChanged,
}: {
  date: string;
  onClose: () => void;
  onPreview: (preview: PreviewState) => void;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onAnnounce: (message: string) => void;
  onManualPrefill: (partial: Record<string, unknown> | null) => void;
  onOpenLabelPhoto: () => void;
  onFavoritesChanged: () => void;
}) {
  const [barcodeInput, setBarcodeInput] = useState("");
  const [barcodeError, setBarcodeError] = useState<string | null>(null);
  const [lookupRequest, setLookupRequest] = useState<{ barcode: string; nonce: number } | null>(null);
  const [barcodeCameraActive, setBarcodeCameraActive] = useState(false);
  const barcodeVideoRef = useRef<HTMLVideoElement | null>(null);
  const barcodeStreamRef = useRef<MediaStream | null>(null);
  const barcodeScanTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const barcodeScanBusyRef = useRef(false);

  useEffect(() => {
    void loadBarcodeDecoder().catch(() => undefined);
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
          const { detectFirstBarcodeFromImage } = await loadBarcodeDecoder();
          const raw = await detectFirstBarcodeFromImage(video);
          if (raw && !cancelled) {
            setBarcodeInput(raw);
            stopBarcodeCamera();
            setLookupRequest((prev) => ({ barcode: raw, nonce: (prev?.nonce ?? 0) + 1 }));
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
  }, [barcodeCameraActive]);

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
    if (!navigator.mediaDevices?.getUserMedia) {
      setBarcodeError(CAMERA_UNAVAILABLE);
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
      setBarcodeError(CAMERA_UNAVAILABLE);
    }
  }

  async function onBarcodeImageSelected(file: File | null) {
    if (!file) return;
    setBarcodeError(null);
    try {
      const { detectFirstBarcodeFromImage } = await loadBarcodeDecoder();
      const raw = await detectFirstBarcodeFromImage(file);
      if (!raw) {
        setBarcodeError("No barcode found. Try a clearer image or type the digits.");
        return;
      }
      setBarcodeInput(raw);
      stopBarcodeCamera();
      setLookupRequest((prev) => ({ barcode: raw, nonce: (prev?.nonce ?? 0) + 1 }));
    } catch {
      setBarcodeError("Could not decode image. Enter digits or photograph the label.");
    }
  }

  return (
    <section className="card panel-card">
      <h2 className="section-heading">Barcode scanner</h2>
      <div className="stack-8">
        <div className="row-wrap-8">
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
            className="barcode-video"
          />
        ) : null}
        <label className="field-label">
          Barcode number
          <input
            inputMode="numeric"
            value={barcodeInput}
            onChange={(e) => setBarcodeInput(e.target.value)}
            placeholder="e.g. 9300652011005"
          />
        </label>
        <label className="field-label">
          Upload barcode image
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void onBarcodeImageSelected(e.target.files?.[0] ?? null)}
          />
        </label>
        {barcodeError ? (
          <p role="alert" className="danger-alert">{barcodeError}</p>
        ) : null}
        <Suspense fallback={null}>
        <BarcodeLookupPanel
          barcodeInput={barcodeInput}
          request={lookupRequest}
          date={date}
          onPreview={onPreview}
          onSnapshot={onSnapshot}
          onAnnounce={onAnnounce}
          onManualPrefill={onManualPrefill}
          onOpenLabelPhoto={onOpenLabelPhoto}
          onFavoritesChanged={onFavoritesChanged}
        />
        </Suspense>
        <div className="row-wrap-8">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              stopBarcodeCamera();
              onClose();
            }}
          >
            Close barcode panel
          </button>
        </div>
      </div>
    </section>
  );
}

const DAY_LOAD_ERROR_MESSAGE =
  "Could not load this day. Your entries were not changed — please reload.";

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

import type { RetainedAudio, VoiceCaptureState } from "./voice-capture";

interface PendingEntry extends OptimisticDraft {
  tempId: string;
  localDate: string;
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
  useEffect(() => {
    dayRef.current = day;
  }, [day]);
  // Phase 9 (P9-AC-4): briefly mark newly added/re-logged entries. The clear
  // timer updates the DOM marker in place (no Dashboard rerender 2.8s after an
  // add) and empties the set so later renders do not re-mark the entry.
  const [newEntryIds, setNewEntryIds] = useState<Set<string>>(() => new Set());
  const newEntryIdsRef = useRef<Set<string>>(newEntryIds);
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
  const [cache] = useState<Map<string, DashboardSnapshot>>(() => {
    const seed = new Map<string, DashboardSnapshot>();
    if (initialDay && initialTrends) {
      seed.set(initialDay.date, { day: initialDay, trends: initialTrends });
    }
    return seed;
  });
  const [undoId, setUndoId] = useState<string | null>(null);
  const [undoBusy, setUndoBusy] = useState(false);
  const undoBusyRef = useRef(false);
  const undoTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composerApiRef = useRef<MealComposerHandle | null>(null);
  const estimateInputRef = useRef<{ text: string; force: boolean }>({ text: "", force: false });
  const [statusMessage, setStatusMessage] = useState("");
  const [estimateBusy, setEstimateBusy] = useState(false);
  const estimateBusyRef = useRef(false);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const confirmBusyRef = useRef(false);

  function announce(message: string) {
    setStatusMessage(message);
  }

  // Phase 10: Favorites & Recent owns its data state; this version counter
  // asks the (lazy) section to refresh when a favorite/pantry item is saved.
  const [favoritesVersion, setFavoritesVersion] = useState(0);
  const bumpFavorites = useCallback(() => setFavoritesVersion((v) => v + 1), []);
  // Phase 4 History & Trends state (P4-T6/T7).
  const [trends, setTrends] = useState<TrendsData | null>(() => initialTrends ?? null);
  const [trendsError, setTrendsError] = useState<string | null>(null);

  // Phase 2 AI text logging/correction state (P2-T6, P2-T7). Meal text and the
  // Force web search toggle live inside MealComposer (Phase 10 render isolation).
  const [preview, setPreview] = useState<PreviewState | null>(null);
  const [estimateError, setEstimateError] = useState<AiErrorState | null>(null);
  const [correctingEntry, setCorrectingEntry] = useState<DayView["entries"][number] | null>(null);
  const [manualPrefill, setManualPrefill] = useState<{
    nonce: number;
    values: Record<string, unknown>;
  } | null>(null);

  // Phase 10: photo panel open state stays in Dashboard for cross-panel jumps.
  const [photoOpen, setPhotoOpen] = useState(false);
  const [photoMode, setPhotoMode] = useState<"label" | "meal">("label");

  // Phase 3 barcode scanner panel open state (panel is lazy-loaded).
  const [barcodeOpen, setBarcodeOpen] = useState(false);

  // Phase 3 in-app voice capture state (P3-T8). The recorder pipeline lives in
  // voice-capture.ts (dynamically imported on use); this ref holds its state.
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);
  const voiceBusyRef = useRef(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [voiceAudio, setVoiceAudio] = useState<RetainedAudio | null>(null);
  const voiceStateRef = useRef<VoiceCaptureState>({
    recorder: null,
    chunks: [],
    stream: null,
    startedAt: 0,
  });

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
          newEntryIdsRef.current = next;
          return next;
        });
        if (newEntryTimerRef.current) clearTimeout(newEntryTimerRef.current);
        newEntryTimerRef.current = setTimeout(() => {
          const active = newEntryIdsRef.current;
          active.clear();
          for (const el of document.querySelectorAll('[data-entry-new="true"]')) {
            el.removeAttribute("data-entry-new");
            el.classList.remove("entry-new");
          }
          newEntryTimerRef.current = null;
        }, 2800);
      }
    }
    snapshotVersionRef.current.set(
      targetDate,
      (snapshotVersionRef.current.get(targetDate) ?? 0) + 1,
    );
    const previous =
      cache.get(targetDate) ?? (cache.size > 0 ? [...cache.values()][0] : undefined);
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
    if (dateRef.current === targetDate) {
      // A write snapshot for the visible date supersedes any in-flight read.
      loadSeqRef.current += 1;
      setDayLoading(false);
      dayRef.current = snapshot.day;
      setDay(snapshot.day);
      setTrends(snapshot.trends);
      setTrendsError(null);
      setError(null);
    }
  }, [cache]);

  // Stable callbacks for the memoized History & Trends / TDEE sections; the
  // flow bodies load on demand (dynamic import) so prop identity stays stable
  // and unrelated dashboard state never rerenders those sections.
  const handleLogWeight = useCallback(
    async (input: {
      localDate: string;
      weightKg: number;
      note: string | null;
      snapshotDate: string;
    }) => {
      const deviceToday = todayKey();
      const { logWeightCheckIn } = await import("./actions");
      applySnapshot(
        await logWeightCheckIn({
          localDate: input.localDate,
          weightKg: input.weightKg,
          note: input.note,
          todayLocalDate: deviceToday,
          snapshotDate: input.snapshotDate,
        }),
      );
    },
    [applySnapshot],
  );

  const handleSetGoal = useCallback(
    async (
      goal: DailyGoal,
      meta: { profile: TdeeProfile; selection: GoalSelection },
    ) => {
      const { setGoalFlow } = await import("./section-flows");
      applySnapshot(await setGoalFlow(dateRef.current, goal, meta));
    },
    [applySnapshot],
  );

  const handleOverrideGoal = useCallback(
    async (goal: { kcal: number; proteinG: number; carbsG: number; fatG: number }) => {
      const { overrideGoalFlow } = await import("./section-flows");
      applySnapshot(await overrideGoalFlow(dateRef.current, goal));
    },
    [applySnapshot],
  );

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
      const { getDay, getTrendsView } = await import("./actions");
      const [dayView, trendsView] = await Promise.all([getDay(d, deviceToday), getTrendsView(d)]);
      if (loadSeqRef.current !== seq || dateRef.current !== d) return;
      // If a write landed for this date while the read was in flight, keep the
      // newer write snapshot instead of overwriting it with the stale read.
      if ((snapshotVersionRef.current.get(d) ?? 0) !== startVersion) return;
      const snapshot: DashboardSnapshot = { day: dayView, trends: trendsView };
      cache.set(d, snapshot);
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
      setError(DAY_LOAD_ERROR_MESSAGE);
      setStatusMessage("Could not load this day.");
    }
  }, [cache]);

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
    void import("./estimate-client");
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
    void import("./actions").then(({ getDay, getTrendsView }) =>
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
                cache.set(initialToday, { day: d, trends: view });
              }
            })
            .catch(() => {
              if (!cancelled) setTrendsError("Could not load History & Trends right now.");
            });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setError(DAY_LOAD_ERROR_MESSAGE);
        }
      })
    );
    return () => {
      cancelled = true;
    };
  }, [initialDay, initialTrends, load, cache]);

  useEffect(() => {
    return () => {
      if (newEntryTimerRef.current) {
        clearTimeout(newEntryTimerRef.current);
        newEntryTimerRef.current = null;
      }
    };
  }, []);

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
    const cached = cache.get(d);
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

  async function onDelete(id: string) {
    const { deleteEntryFlow } = await import("./entry-flows");
    if (!(await deleteEntryFlow(id, { announce, setError, applySnapshot }))) return;
    setUndoId(id);
    if (undoTimer.current) clearTimeout(undoTimer.current);
    undoTimer.current = setTimeout(() => setUndoId(null), 10000);
  }

  async function onUndo(id: string) {
    if (undoBusyRef.current) return;
    undoBusyRef.current = true;
    setUndoBusy(true);
    try {
      const { undoDeleteFlow } = await import("./entry-flows");
      if (await undoDeleteFlow(id, date, { announce, setError, applySnapshot })) {
        setUndoId(null);
      }
    } finally {
      undoBusyRef.current = false;
      setUndoBusy(false);
    }
  }

  async function callEstimate(textInput?: string, forceInput?: boolean) {
    if (estimateBusyRef.current) return;
    const text = textInput ?? estimateInputRef.current.text;
    const force = forceInput ?? estimateInputRef.current.force;
    if (!text.trim()) return;
    estimateInputRef.current = { text, force };
    estimateBusyRef.current = true;
    setEstimateBusy(true);
    try {
      const { runEstimateFlow } = await import("./estimate-client");
      await runEstimateFlow(text, force, {
        onError: setEstimateError,
        announce,
        onPreview: setPreview,
      });
    } finally {
      estimateBusyRef.current = false;
      setEstimateBusy(false);
    }
  }

  function startCorrection(entry: DayView["entries"][number]) {
    setCorrectingEntry(entry);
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

  function voiceDeps() {
    return {
      endpoint: "/api/ai/transcribe",
      setRecording: setVoiceRecording,
      setError: setVoiceError,
      setAudio: setVoiceAudio,
      getBusy: () => voiceBusyRef.current,
      setBusy: (busy: boolean) => {
        voiceBusyRef.current = busy;
        setVoiceBusy(busy);
      },
      announce,
      onTranscript: (text: string) => composerApiRef.current?.setMealText(text),
    };
  }

  async function submitVoiceAudio(audio: RetainedAudio) {
    const { submitVoiceRecording } = await import("./voice-capture");
    await submitVoiceRecording(audio, voiceDeps());
  }

  async function startVoiceRecording() {
    if (voiceRecording) return;
    const { startVoiceRecording: start } = await import("./voice-capture");
    await start(voiceStateRef.current, voiceDeps());
  }

  function stopVoiceRecording() {
    const recorder = voiceStateRef.current.recorder;
    if (recorder && recorder.state === "recording") recorder.stop();
  }

  async function confirmPreview() {
    if (confirmBusyRef.current || !preview) return;
    confirmBusyRef.current = true;
    setConfirmBusy(true);
    try {
      const { runConfirmPreview } = await import("./preview-save");
      await runConfirmPreview(preview, date, {
        setError,
        announce,
        onSaved: (result) => {
          setPreview(null);
          composerApiRef.current?.clear();
          setCorrectingEntry(null);
          applySnapshot(result);
        },
      });
    } finally {
      confirmBusyRef.current = false;
      setConfirmBusy(false);
    }
  }

  if (!day) {
    return <main className="loading-main">{error ?? "Loading…"}</main>;
  }

  const viewDay: DayView =
    visibleDay ?? { ...day, entries: [], cardioSessions: [], cardioKcalTotal: 0 };
  const target = viewDay.target;

  return (
    <main className="dashboard-main composer-offset">
      <div
        aria-live="polite"
        aria-atomic="true"
        className="sr-only"
      >
        {statusMessage}
      </div>
      <DashboardTopLazy
        date={date}
        target={target}
        totals={totals}
        cardioKcalTotal={viewDay.cardioKcalTotal}
        onNavigate={navigateToDate}
      />

      {error ? (
        <p role="alert" className="danger-text">{error}</p>
      ) : null}

      <EntriesSectionLazy
        date={date}
        viewDay={viewDay}
        dayLoading={dayLoading}
        loadingDayMissing={visibleDay === null && pendingForDate.length === 0}
        pendingForDate={pendingForDate}
        newEntryIds={newEntryIds}
        gamification={day.gamification}
        onSnapshot={applySnapshot}
        onDelete={onDelete}
        onCorrect={startCorrection}
        onFavoriteSaved={bumpFavorites}
      />

      {/* Phase 11 collapsible Gym cardio card directly below the day's entries */}
      <Suspense>
        <GymCardioSection
          date={date}
          d={viewDay}
          onSnapshot={applySnapshot}
          onAnnounce={announce}
        />
      </Suspense>

      {/* Collapsible Favorites & Recent panel (P4-T6, AC-11/AC-17/AC-19/AC-22) */}
      <FavoritesSection
        date={date}
        version={favoritesVersion}
        onSnapshot={applySnapshot}
        onBeginOptimistic={(drafts) => beginOptimistic(date, drafts)}
        onCommitOptimistic={commitOptimistic}
        onRollbackOptimistic={rollbackOptimistic}
        onAnnounce={announce}
      />

      {/* AI failure banner (AC-34): input/toggle preserved, Retry/manual options */}
      {estimateError ? (
        <section className="card panel-card">
          <p role="alert" className="danger-alert-tight">{estimateError.message}</p>
          <div className="row-wrap-8">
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
            <a href="#manual-entry" className="btn btn-secondary">Go to manual entry</a>
          </div>
        </section>
      ) : null}

      {/* Photo capture panel (P3-T6, AC-8/AC-11/AC-14/AC-22/AC-23/AC-34) */}
      {photoOpen ? (
        <Suspense fallback={null}>
        <PhotoCapturePanel
          mode={photoMode}
          modeControl={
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
          }
          onClose={() => setPhotoOpen(false)}
          onPreview={(next) => setPreview(next)}
          onAnnounce={announce}
          onManualPrefill={(partial) => enterManuallyFrom(partial)}
        />
        </Suspense>
      ) : null}

      {/* Barcode scanner panel (P3-T7, AC-8/AC-12/AC-14/AC-22/AC-33/AC-34) */}
      {barcodeOpen ? (
        <BarcodeScannerPanel
          date={date}
          onClose={() => setBarcodeOpen(false)}
          onPreview={(next) => setPreview(next)}
          onSnapshot={applySnapshot}
          onAnnounce={announce}
          onManualPrefill={(partial) => enterManuallyFrom(partial)}
          onOpenLabelPhoto={() => {
            setPhotoMode("label");
            setPhotoOpen(true);
            setBarcodeOpen(false);
          }}
          onFavoritesChanged={bumpFavorites}
        />
      ) : null}

      {/* Voice recording panel (P3-T8, AC-8/AC-13/AC-34) */}
      <VoiceRecordingPanel
        key={voiceRecording ? "recording" : "idle"}
        recording={voiceRecording}
        busy={voiceBusy}
        error={voiceError}
        hasAudio={voiceAudio !== null}
        onStop={stopVoiceRecording}
        onRetry={() => {
          if (voiceAudio) void submitVoiceAudio(voiceAudio);
        }}
        onLimit={() => {
          const recorder = voiceStateRef.current.recorder;
          if (recorder && recorder.state === "recording") recorder.stop();
        }}
      />

      {/* Preview & Confirm (AC-14): nothing is saved until Confirm */}
      {preview ? (
        <Suspense fallback={null}>
          <PreviewSection
            preview={preview}
            confirming={confirmBusy}
            date={date}
            onPreviewChange={setPreview}
            onCancel={() => { setPreview(null); setCorrectingEntry(null); }}
            onConfirm={() => void confirmPreview()}
            onSnapshot={applySnapshot}
            onFavoritesChanged={bumpFavorites}
            onRetake={() => {
              setPreview(null);
              setPhotoOpen(true);
              setBarcodeOpen(false);
            }}
          />
        </Suspense>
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
        <Suspense fallback={null}>
        <CorrectionPanel
          key={correctingEntry.id}
          entry={correctingEntry}
          onAnnounce={announce}
          onCancel={() => setCorrectingEntry(null)}
          onCorrected={(next) => {
            setPreview(next);
            setCorrectingEntry(null);
          }}
        />
        </Suspense>
      ) : null}

      <HistoryTrendsSection
        trends={trends}
        error={trendsError}
        localDate={date}
        onSnapshot={applySnapshot}
        onLogWeight={handleLogWeight}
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
        onSetGoal={handleSetGoal}
        onOverride={handleOverrideGoal}
      />
      <SettingsPanel day={day} localDate={date} onSnapshot={applySnapshot} />

      {/* Bottom thumb-zone input bar (AC-8): the composer owns its text and
          Force web search state in MealComposer (Phase 10 render isolation)
          and measures --composer-height for the Undo toast offset. */}
      <MealComposer
        apiRef={composerApiRef}
        estimateBusy={estimateBusy}
        onEstimate={(text, force) => void callEstimate(text, force)}
        onOpenPhoto={() => {
          setPhotoOpen(true);
          setBarcodeOpen(false);
        }}
        onOpenBarcode={() => {
          setBarcodeOpen(true);
          setPhotoOpen(false);
        }}
        onVoice={() => void startVoiceRecording()}
      />
    </main>
  );
}
