// Phase 10: voice recorder setup/finalize/transcription pipeline. Dynamically
// imported when the Voice control is used so MediaRecorder/transcription
// orchestration stays out of the initial dashboard bundle.
import { requestTranscription } from "./transcribe-client";

export interface RetainedAudio {
  blob: Blob;
  mimeType: string;
  sizeBytes: number;
  durationSeconds: number;
}

export interface VoiceCaptureState {
  recorder: MediaRecorder | null;
  chunks: Blob[];
  stream: MediaStream | null;
  startedAt: number;
}

export interface VoiceCaptureDeps {
  endpoint: string;
  setRecording: (recording: boolean) => void;
  setError: (message: string | null) => void;
  setAudio: (audio: RetainedAudio | null) => void;
  getBusy: () => boolean;
  setBusy: (busy: boolean) => void;
  announce: (message: string) => void;
  onTranscript: (text: string) => void;
}

export async function submitVoiceRecording(audio: RetainedAudio, deps: VoiceCaptureDeps) {
  if (deps.getBusy()) return;
  deps.setBusy(true);
  deps.announce("Transcribing recording…");
  try {
    const outcome = await requestTranscription(audio, deps.endpoint);
    if (!outcome.ok) {
      deps.setError(outcome.message);
      deps.announce("Transcription failed. Your recording was kept — retry or type manually.");
      return;
    }
    deps.onTranscript(outcome.transcript);
    deps.setAudio(null);
    deps.setError(null);
    deps.announce("Transcription complete — meal description updated.");
  } finally {
    deps.setBusy(false);
  }
}

function finalizeVoiceRecording(state: VoiceCaptureState, deps: VoiceCaptureDeps) {
  deps.setRecording(false);
  if (state.stream) {
    for (const track of state.stream.getTracks()) track.stop();
    state.stream = null;
  }
  const recorder = state.recorder;
  const mimeType = recorder?.mimeType || "audio/webm";
  state.recorder = null;
  const blob = new Blob(state.chunks, { type: mimeType });
  state.chunks = [];
  const durationSeconds = Math.max(1, Math.round((Date.now() - state.startedAt) / 1000));
  if (blob.size <= 0) {
    deps.setError("No audio was captured. Please try recording again or type your meal manually.");
    return;
  }
  if (blob.size > 3_670_016) {
    deps.setError("That recording is over 3.5 MB. Please record a shorter clip or type your meal manually.");
    return;
  }
  const audio: RetainedAudio = {
    blob,
    mimeType,
    sizeBytes: blob.size,
    durationSeconds: Math.min(60, durationSeconds),
  };
  deps.setAudio(audio);
  void submitVoiceRecording(audio, deps);
}

export async function startVoiceRecording(state: VoiceCaptureState, deps: VoiceCaptureDeps) {
  if (state.recorder) return;
  deps.setError(null);
  try {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      deps.setError("Audio recording is not supported here. You can type your meal manually.");
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    state.stream = stream;
    const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
    let mimeType = "audio/webm";
    for (const candidate of candidates) {
      if (typeof MediaRecorder.isTypeSupported !== "function" || MediaRecorder.isTypeSupported(candidate)) {
        mimeType = candidate;
        break;
      }
    }
    const recorder = new MediaRecorder(stream, { mimeType });
    state.recorder = recorder;
    state.chunks = [];
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) state.chunks.push(event.data);
    };
    recorder.onstop = () => finalizeVoiceRecording(state, deps);
    recorder.start();
    state.startedAt = Date.now();
    deps.setRecording(true);
  } catch {
    deps.setError("Microphone access was denied or is unavailable. You can type your meal manually.");
  }
}
