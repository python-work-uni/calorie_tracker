"use client";

import { useEffect, useRef, useState } from "react";

// Phase 10 (P10-AC-3): the voice recording panel owns the elapsed timer state
// and the ~4Hz interval so timer ticks rerender only this panel. The interval
// is cleared on stop and unmount via the effect cleanup.
export function VoiceRecordingPanel({
  recording,
  busy,
  error,
  hasAudio,
  onStop,
  onRetry,
  onLimit,
}: {
  recording: boolean;
  busy: boolean;
  error: string | null;
  hasAudio: boolean;
  onStop: () => void;
  onRetry: () => void;
  onLimit: () => void;
}) {
  const [voiceElapsed, setVoiceElapsed] = useState(0);
  const onLimitRef = useRef(onLimit);
  const limitReachedRef = useRef(false);

  useEffect(() => {
    onLimitRef.current = onLimit;
  }, [onLimit]);

  useEffect(() => {
    if (!recording) return;
    const startedAt = Date.now();
    limitReachedRef.current = false;
    const timer = setInterval(() => {
      const seconds = (Date.now() - startedAt) / 1000;
      setVoiceElapsed(Math.floor(seconds));
      if (seconds >= 60 && !limitReachedRef.current) {
        limitReachedRef.current = true;
        onLimitRef.current();
      }
    }, 250);
    return () => clearInterval(timer);
  }, [recording]);

  if (!recording && !busy && !error && !hasAudio) return null;

  return (
    <section
      className="card voice-panel"
      aria-label="Voice recording"
      aria-busy={busy ? "true" : undefined}
    >
      <h2>Voice recording</h2>
      {recording ? (
        <div className="voice-stack">
          <p className="muted voice-status" role="status">
            Recording… {voiceElapsed}s / 60s
          </p>
          <button type="button" className="btn btn-destructive" onClick={onStop}>
            Stop recording
          </button>
        </div>
      ) : null}
      {busy ? (
        <p className="muted voice-status with-spinner" role="status">
          <span className="spinner" data-spinner aria-hidden="true" />
          {error ? "Retrying transcription…" : "Transcribing recording…"}
        </p>
      ) : null}
      {error || (hasAudio && !busy) ? (
        <div className="voice-actions">
          {error ? (
            <p role="alert" className="voice-alert">{error}</p>
          ) : null}
          {hasAudio ? (
            <button
              type="button"
              className="btn btn-primary"
              disabled={busy}
              aria-busy={busy ? "true" : undefined}
              onClick={onRetry}
            >
              {busy ? <><span className="spinner" data-spinner aria-hidden="true" />Retrying…</> : "Retry transcription"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
