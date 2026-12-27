"use client";

import { useRef, useState } from "react";
import {
  editEntry,
  saveEntryToFavorites,
  saveGroupToFavorites,
  scaleEntryByGrams,
  scaleEntryByMultiplier,
  type DayView,
  type FavoritesAndRecents,
} from "./actions";
import type { DashboardSnapshot } from "@/lib/dashboard-data";
import { r0, r1, todayKey, type OptimisticDraft } from "./dashboard-shared";

export interface PendingRow extends OptimisticDraft {
  tempId: string;
  localDate: string;
}

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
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


export default function EntriesSection({
  date,
  viewDay,
  dayLoading,
  loadingDayMissing,
  pendingForDate,
  newEntryIds,
  gamification,
  onSnapshot,
  onDelete,
  onCorrect,
  onFavoriteSaved,
}: {
  date: string;
  viewDay: DayView;
  dayLoading: boolean;
  loadingDayMissing: boolean;
  pendingForDate: PendingRow[];
  newEntryIds: Set<string>;
  gamification: DayView["gamification"];
  onSnapshot: (snapshot: DashboardSnapshot) => void;
  onDelete: (id: string) => Promise<void>;
  onCorrect: (entry: Entry) => void;
  onFavoriteSaved: (favorite: FavoritesAndRecents["favoriteMeals"][number]) => void;
}) {
  const rows: Array<
    | { type: "single"; entry: Entry }
    | { type: "group"; groupId: string; entries: Entry[] }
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
  const xpPct = gamification.xpForNextLevel > 0
    ? Math.max(0, Math.min(1, gamification.xpIntoLevel / gamification.xpForNextLevel))
    : 0;
  const weekdayLabels = gamification.weeklyDots.map((dot) =>
    new Date(`${dot.date}T12:00:00`).toLocaleDateString("en-AU", { weekday: "narrow" }),
  );
  return (
    <>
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
        ) : loadingDayMissing ? (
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
              <strong>{pending.name}…</strong>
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
              onSnapshot={onSnapshot}
              onDelete={() => onDelete(row.entry.id)}
              onCorrect={() => onCorrect(row.entry)}
              onSaveFavorite={async () => {
                const result = await saveEntryToFavorites(row.entry.id, undefined, date, todayKey());
                onSnapshot(result);
                onFavoriteSaved(result.favorite);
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
                    onSnapshot(result);
                    onFavoriteSaved(result.favorite);
                  }}
                />
              </div>
              {row.entries.map((e) => (
                <EntryRow key={e.id} entry={e} onSnapshot={onSnapshot} onDelete={() => onDelete(e.id)} onCorrect={() => onCorrect(e)} nested />
              ))}
            </div>
          )
        )}
      </section>

      {/* Lightweight gamification board (P4-T4/P4-T7, AC-32, U2, RYA-77):
          streak, weekly target-hit dots, badges, plus the Hallmark game layer
          (level chip, XP track and today's goals). */}
      <section className="card gamif-panel" aria-label="Logging streak and goals">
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
    </>
  );
}
