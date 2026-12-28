"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  calculateCardioKcal,
  resolveCardioPresets,
  type CardioInput,
  type CardioMachine,
  type CardioSession,
  type CardioSessionInput,
} from "@/lib/cardio";
import type { DashboardSnapshot, DayView } from "@/lib/dashboard-data";
import { todayKey } from "./dashboard-shared";

function formatTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "";
  return `${String(parsed.getHours()).padStart(2, "0")}:${String(parsed.getMinutes()).padStart(2, "0")}`;
}

function parseRequired(raw: string, label: string): number {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error(`${label} is required.`);
  const value = Number(trimmed);
  if (!Number.isFinite(value)) throw new Error(`${label} must be a number.`);
  return value;
}

function parseOptional(raw: string, label: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) throw new Error(`${label} must be a number.`);
  return value;
}

export default function GymCardioBody({
  date,
  d: day,
  onSnapshot,
  onAnnounce,
}: {
  date: string;
  d: DayView;
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onAnnounce: (message: string) => void;
}) {
  const sessions = day.cardioSessions;
  const cardioKcalTotal = day.cardioKcalTotal;
  const tdeeProfile = day.settings.tdeeProfile;
  const presets = useMemo(
    () => resolveCardioPresets(tdeeProfile ?? null),
    [tdeeProfile],
  );
  const [open, setOpen] = useState(false);
  const [machine, setMachine] = useState<CardioMachine>("bike");
  const [age, setAge] = useState(() => String(presets.ageYears));
  const [weight, setWeight] = useState(() => String(presets.weightKg));
  const [duration, setDuration] = useState("");
  const [level, setLevel] = useState("");
  const [cadence, setCadence] = useState("");
  const [incline, setIncline] = useState("");
  const [speed, setSpeed] = useState("");
  const [distance, setDistance] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deletingRef = useRef<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const prevPresetsRef = useRef(presets);

  // Keep untouched age/weight fields in sync when the saved TDEE profile loads
  // or changes on the viewed day; never overwrite edits or an active edit form.
  useEffect(() => {
    const previous = prevPresetsRef.current;
    prevPresetsRef.current = presets;
    if (editingId !== null) return;
    setAge((current) =>
      current === String(previous.ageYears) ? String(presets.ageYears) : current,
    );
    setWeight((current) =>
      current === String(previous.weightKg) ? String(presets.weightKg) : current,
    );
  }, [presets, editingId]);

  // Re-seed the whole form from the day's presets and leave edit mode when
  // the viewed date changes (P11-AC-4).
  const prevDateRef = useRef(date);
  useEffect(() => {
    if (prevDateRef.current === date) return;
    prevDateRef.current = date;
    const next = resolveCardioPresets(tdeeProfile ?? null);
    setMachine("bike");
    setAge(String(next.ageYears));
    setWeight(String(next.weightKg));
    setDuration("");
    setLevel("");
    setCadence("");
    setIncline("");
    setSpeed("");
    setDistance("");
    setEditingId(null);
    setActionError(null);
  }, [date, tdeeProfile]);

  function resetForm() {
    const next = resolveCardioPresets(tdeeProfile ?? null);
    setMachine("bike");
    setAge(String(next.ageYears));
    setWeight(String(next.weightKg));
    setDuration("");
    setLevel("");
    setCadence("");
    setIncline("");
    setSpeed("");
    setDistance("");
    setEditingId(null);
    setActionError(null);
  }

  let liveKcal: number | null = null;
  let validationMessage: string | null = null;
  let validInput: CardioSessionInput | null = null;
  try {
    const ageYears = parseRequired(age, "Cardio age");
    const weightKg = parseRequired(weight, "Cardio weight");
    const durationMin = parseRequired(duration, "Duration");
    if (machine === "bike") {
      const resistanceLevel = parseRequired(level, "Resistance level");
      const cadenceRpm = parseOptional(cadence, "Cadence");
      const input: CardioInput = {
        machine: "bike",
        durationMin,
        ageYears,
        weightKg,
        resistanceLevel,
        cadenceRpm,
      };
      liveKcal = calculateCardioKcal(input);
      validInput = {
        ...input,
        localDate: date,
        resistanceLevel,
        cadenceRpm,
        inclineDeg: null,
        speedKmh: null,
        distanceKm: null,
      };
    } else {
      const inclineDeg = parseRequired(incline, "Incline");
      const speedKmh = parseRequired(speed, "Speed");
      const distanceKm = parseOptional(distance, "Distance");
      const input: CardioInput = {
        machine: "treadmill",
        durationMin,
        ageYears,
        weightKg,
        inclineDeg,
        speedKmh,
        distanceKm,
      };
      liveKcal = calculateCardioKcal(input);
      validInput = {
        ...input,
        localDate: date,
        resistanceLevel: null,
        cadenceRpm: null,
        inclineDeg,
        speedKmh,
        distanceKm,
      };
    }
  } catch (err) {
    validationMessage =
      err instanceof Error ? err.message : "Enter valid cardio inputs.";
  }

  const displayError = actionError ?? validationMessage;
  const sessionCount = sessions.length;
  const summaryText = `${sessionCount} ${sessionCount === 1 ? "session" : "sessions"} · ${cardioKcalTotal} kcal`;

  function selectMachine(next: CardioMachine) {
    setMachine(next);
    setActionError(null);
  }

  function startEdit(session: CardioSession) {
    setEditingId(session.id);
    setMachine(session.machine);
    setAge(String(session.ageYears));
    setWeight(String(session.weightKg));
    setDuration(String(session.durationMin));
    if (session.machine === "bike") {
      setLevel(session.resistanceLevel !== null ? String(session.resistanceLevel) : "");
      setCadence(session.cadenceRpm !== null ? String(session.cadenceRpm) : "");
      setIncline("");
      setSpeed("");
      setDistance("");
    } else {
      setIncline(session.inclineDeg !== null ? String(session.inclineDeg) : "");
      setSpeed(session.speedKmh !== null ? String(session.speedKmh) : "");
      setDistance(session.distanceKm !== null ? String(session.distanceKm) : "");
      setLevel("");
      setCadence("");
    }
    setActionError(null);
  }

  function cancelEdit() {
    if (busyRef.current) return;
    resetForm();
  }

  async function submit() {
    if (busyRef.current || !validInput) return;
    busyRef.current = true;
    setBusy(true);
    setActionError(null);
    const editing = editingId;
    try {
      const actions = await import("./actions");
      const snapshot = editing
        ? await actions.editCardioSession(editing, validInput, todayKey())
        : await actions.logCardioSession(validInput, todayKey());
      onSnapshot(snapshot);
      onAnnounce(
        editing ? "Gym cardio session updated." : "Gym cardio session logged.",
      );
      resetForm();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not save cardio session.";
      setActionError(message);
      onAnnounce(message);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function remove(session: CardioSession) {
    if (deletingRef.current) return;
    deletingRef.current = session.id;
    setDeletingId(session.id);
    setActionError(null);
    try {
      const { deleteCardioSessionAction } = await import("./actions");
      const snapshot = await deleteCardioSessionAction(session.id, date, todayKey());
      onSnapshot(snapshot);
      onAnnounce("Gym cardio session deleted.");
      if (editingId === session.id) resetForm();
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Could not delete cardio session.";
      setActionError(message);
      onAnnounce(message);
    } finally {
      deletingRef.current = null;
      setDeletingId(null);
    }
  }

  return (
    <section className="card section-panel gym-cardio-card">
      <h2 className="section-heading gym-cardio-heading">
        <button
          type="button"
          className="btn btn-ghost disclosure-toggle"
          aria-expanded={open}
          aria-controls="gym-cardio-panel"
          onClick={() => setOpen((value) => !value)}
        >
          Gym cardio
        </button>
        <span className="gym-cardio-summary muted">{summaryText}</span>
      </h2>
      <div id="gym-cardio-panel" className="gym-cardio-panel" hidden={!open}>
        {open ? (
          <>
            <div className="segmented-group" role="group" aria-label="Cardio machine">
              <button
                type="button"
                className="btn btn-segmented"
                aria-pressed={machine === "bike"}
                onClick={() => selectMachine("bike")}
              >
                Technogym bike
              </button>
              <button
                type="button"
                className="btn btn-segmented"
                aria-pressed={machine === "treadmill"}
                onClick={() => selectMachine("treadmill")}
              >
                Treadmill
              </button>
            </div>

            <div className="gym-cardio-fields">
              <label className="field-label">
                Cardio age (years)
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={age}
                  onChange={(e) => {
                    setAge(e.target.value);
                    setActionError(null);
                  }}
                />
              </label>
              <label className="field-label">
                Cardio weight (kg)
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={weight}
                  onChange={(e) => {
                    setWeight(e.target.value);
                    setActionError(null);
                  }}
                />
              </label>
              <label className="field-label">
                Duration (minutes)
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  value={duration}
                  onChange={(e) => {
                    setDuration(e.target.value);
                    setActionError(null);
                  }}
                />
              </label>
              {machine === "bike" ? (
                <>
                  <label className="field-label">
                    Resistance level (1–25)
                    <input
                      type="number"
                      inputMode="numeric"
                      step="1"
                      value={level}
                      onChange={(e) => {
                        setLevel(e.target.value);
                        setActionError(null);
                      }}
                    />
                  </label>
                  <label className="field-label">
                    Cadence (RPM, optional)
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={cadence}
                      onChange={(e) => {
                        setCadence(e.target.value);
                        setActionError(null);
                      }}
                    />
                  </label>
                </>
              ) : (
                <>
                  <label className="field-label">
                    Incline (degrees)
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={incline}
                      onChange={(e) => {
                        setIncline(e.target.value);
                        setActionError(null);
                      }}
                    />
                  </label>
                  <label className="field-label">
                    Speed (km/h)
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={speed}
                      onChange={(e) => {
                        setSpeed(e.target.value);
                        setActionError(null);
                      }}
                    />
                  </label>
                  <label className="field-label">
                    Distance (km, optional)
                    <input
                      type="number"
                      inputMode="decimal"
                      step="any"
                      value={distance}
                      onChange={(e) => {
                        setDistance(e.target.value);
                        setActionError(null);
                      }}
                    />
                  </label>
                </>
              )}
            </div>

            {liveKcal !== null ? (
              <p className="gym-cardio-estimate" aria-live="polite">
                Estimated burn: {liveKcal} kcal
              </p>
            ) : null}
            {displayError ? (
              <p role="alert" className="danger-alert">
                {displayError}
              </p>
            ) : null}

            <div className="gym-cardio-actions">
              {editingId ? (
                <>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || liveKcal === null}
                    aria-busy={busy ? "true" : undefined}
                    onClick={() => void submit()}
                  >
                    {busy ? "Saving…" : "Save changes"}
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    disabled={busy}
                    onClick={cancelEdit}
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy || liveKcal === null}
                  aria-busy={busy ? "true" : undefined}
                  onClick={() => void submit()}
                >
                  {busy ? "Logging…" : "Log session"}
                </button>
              )}
            </div>

            <ul className="gym-cardio-list">
              {sessions.map((session) => (
                <li key={session.id} className="gym-cardio-row">
                  <div className="gym-cardio-row-main">
                    <strong>
                      {session.machine === "bike" ? "Technogym bike" : "Treadmill"}
                    </strong>{" "}
                    <span>{session.durationMin} min</span>{" "}
                    {session.machine === "bike" ? (
                      <>
                        <span>Level {session.resistanceLevel}</span>{" "}
                        {session.cadenceRpm !== null ? (
                          <>
                            <span>{session.cadenceRpm} RPM</span>{" "}
                          </>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span>{session.inclineDeg}°</span>{" "}
                        <span>{session.speedKmh} km/h</span>{" "}
                        {session.distanceKm !== null ? (
                          <>
                            <span>{session.distanceKm} km</span>{" "}
                          </>
                        ) : null}
                      </>
                    )}
                    <span>Age {session.ageYears}</span>{" "}
                    <span>{session.weightKg} kg</span>{" "}
                    <span>{session.kcal} kcal</span>{" "}
                    <span>{formatTime(session.createdAt)}</span>
                  </div>
                  <div className="gym-cardio-row-actions">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => startEdit(session)}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-danger-text"
                      disabled={deletingId === session.id}
                      aria-busy={deletingId === session.id ? "true" : undefined}
                      onClick={() => void remove(session)}
                    >
                      Delete
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    </section>
  );
}
