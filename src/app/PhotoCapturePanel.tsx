"use client";

import { useRef, useState } from "react";
import { preparePhotoBatch, type PreparedPhoto } from "@/lib/media/image-compress";
import type { PreviewPantryCandidate, PreviewState } from "./dashboard-shared";
import { toPreviewItem } from "./preview-shared";

function Spinner() {
  return <span className="spinner" data-spinner aria-hidden="true" />;
}

export default function PhotoCapturePanel({
  mode: photoMode,
  modeControl,
  onClose,
  onPreview,
  onAnnounce,
  onManualPrefill,
}: {
  mode: "label" | "meal";
  modeControl?: React.ReactNode;
  onClose: () => void;
  onPreview: (preview: PreviewState) => void;
  onAnnounce: (message: string) => void;
  onManualPrefill: (partial: Record<string, unknown> | null) => void;
}) {
  // Phase 3 photo capture state (P3-T6).
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoPrepared, setPhotoPrepared] = useState<PreparedPhoto[] | null>(null);
  const [photoGrams, setPhotoGrams] = useState("");
  const [photoNote, setPhotoNote] = useState("");
  const [photoBusy, setPhotoBusy] = useState(false);
  const photoBusyRef = useRef(false);
  const [photoError, setPhotoError] = useState<{ message: string; partialManual: Record<string, unknown> | null } | null>(null);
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
    onAnnounce("Analyzing photos…");
    try {
      if (photoFiles.length === 0) {
        setPhotoError({ message: "Select at least one photo first.", partialManual: null });
        onAnnounce("Photo analysis failed. Select at least one photo first.");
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
        onAnnounce("Photo analysis failed. Your photos were kept — please try again.");
        return;
      }
      onPreview({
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
      onAnnounce("Photos analyzed — preview ready.");
    } catch (err) {
      const message =
        err instanceof Error && err.message
          ? err.message
          : "Could not analyze those photos. Your photos have been kept — please retry, or enter the item manually.";
      setPhotoError({ message, partialManual: null });
      onAnnounce("Photo analysis failed. Your photos were kept — please try again.");
    } finally {
      photoBusyRef.current = false;
      setPhotoBusy(false);
    }
  }

  return (
    <section className="card" style={{ padding: 16, marginTop: 16 }}>
          <h2 style={{ marginTop: 0, fontSize: 17 }}>Photo capture</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
            {modeControl}
            <button type="button" className="btn btn-secondary" onClick={onClose}>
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
                  <button type="button" className="btn btn-secondary" onClick={() => onManualPrefill(photoError.partialManual)}>
                    Enter manually
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </section>
  );
}
