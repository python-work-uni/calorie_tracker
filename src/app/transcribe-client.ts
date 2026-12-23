// Phase 10: voice transcription request handling is loaded on demand after a
// recording finishes, keeping base64/blob + response parsing out of the
// initial dashboard bundle.
export interface RetainedAudioInput {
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

export type TranscriptionOutcome =
  | { ok: true; transcript: string }
  | { ok: false; message: string };

export async function requestTranscription(
  audio: RetainedAudioInput,
  endpoint: string,
): Promise<TranscriptionOutcome> {
  try {
    const audioBase64 = await blobToBase64(audio.blob);
    const res = await fetch(endpoint, {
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
      return { ok: false, message };
    }
    return { ok: true, transcript: data.transcript };
  } catch {
    return {
      ok: false,
      message:
        "Could not reach transcription. Your recording was kept — retry or type your meal manually.",
    };
  }
}
