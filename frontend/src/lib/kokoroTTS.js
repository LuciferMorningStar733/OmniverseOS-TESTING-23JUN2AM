// Kokoro speech uses the selected server-local model at /api/ai/tts-kokoro.
// Requires operator-provisioned model and voice files plus installed packages.
// No model download or alternate speech provider is attempted by this client.
// Returns a cancel() function and plays the resulting WAV via HTMLAudioElement.

import { API } from "./api";
import { watchAudioCompletion } from "./audioCompletion";

const KOKORO_FETCH_TIMEOUT_MS = 30_000; // 30s — generous for first cold-start
const PREF_KEY = "cortex_kokoro_voice_id";
const PREF_EVENT = "omniverse:kokoro-voice-changed";

// ── Voice catalogue ───────────────────────────────────────────────────────
export const KOKORO_VOICES = [
  // American Female
  { id: "af_heart",   label: "Heart",    accent: "American", gender: "F", note: "Warm, expressive — default" },
  { id: "af_bella",   label: "Bella",    accent: "American", gender: "F", note: "Bright, friendly" },
  { id: "af_nicole",  label: "Nicole",   accent: "American", gender: "F", note: "Soft, professional" },
  { id: "af_sarah",   label: "Sarah",    accent: "American", gender: "F", note: "Clear, articulate" },
  { id: "af_sky",     label: "Sky",      accent: "American", gender: "F", note: "Airy, youthful" },
  // American Male
  { id: "am_michael", label: "Michael",  accent: "American", gender: "M", note: "Deep, conversational" },
  { id: "am_adam",    label: "Adam",     accent: "American", gender: "M", note: "Natural, smooth" },
  { id: "am_puck",    label: "Puck",     accent: "American", gender: "M", note: "Energetic, lively" },
  { id: "am_liam",    label: "Liam",     accent: "American", gender: "M", note: "Warm, casual" },
  { id: "am_eric",    label: "Eric",     accent: "American", gender: "M", note: "Steady, clear" },
  // British Female
  { id: "bf_emma",    label: "Emma",     accent: "British",  gender: "F", note: "Refined, warm" },
  { id: "bf_isabella",label: "Isabella", accent: "British",  gender: "F", note: "Elegant, precise" },
  // British Male
  { id: "bm_george",  label: "George",   accent: "British",  gender: "M", note: "Authoritative, clear" },
  { id: "bm_lewis",   label: "Lewis",    accent: "British",  gender: "M", note: "Smooth, confident" },
];

export const DEFAULT_KOKORO_VOICE = "af_heart";

export function getKokoroVoiceId() {
  try { const id=localStorage.getItem(PREF_KEY);return KOKORO_VOICES.some(v=>v.id===id)?id:DEFAULT_KOKORO_VOICE; } catch { return DEFAULT_KOKORO_VOICE; }
}

export function saveKokoroVoiceId(id) {
  if(!KOKORO_VOICES.some(v=>v.id===id))return false;
  try {
    localStorage.setItem(PREF_KEY,id);
    if(localStorage.getItem(PREF_KEY)!==id)return false;
    window.dispatchEvent(new Event(PREF_EVENT));return true;
  } catch {return false;}
}

export function subscribeKokoroVoice(listener){
  const sync=e=>{if(e.type===PREF_EVENT||(e.type==="storage"&&(e.key===PREF_KEY||e.key===null)))listener(getKokoroVoiceId());};
  window.addEventListener(PREF_EVENT,sync);window.addEventListener("storage",sync);
  return()=>{window.removeEventListener(PREF_EVENT,sync);window.removeEventListener("storage",sync);};
}

// ── Core speak function ───────────────────────────────────────────────────
/**
 * Speak rawText via Kokoro TTS (through the backend proxy).
 *
 * @param {string} rawText      — Already preprocessed speech-safe text
 * @param {object} options
 *   @param {function}      onStart  — Called when audio playback begins
 *   @param {function}      onEnd    — Called when playback completes (not on cancel)
 *   @param {function}      onError  — Called with Error on any failure
 *   @param {AbortSignal}   signal   — Optional outer cancellation signal
 *   @param {number}        volume   — 0.0–1.0
 *   @param {number}        speed    — 0.5–2.0 (Kokoro native speed parameter)
 * @returns {function} cancel() — Stop and discard audio immediately
 */
export function kokoroSpeak(rawText, {
  onStart  = null,
  onEnd    = null,
  onError  = null,
  signal   = null,
  volume   = 1.0,
  speed    = 1.0,
} = {}) {
  const voiceId = getKokoroVoiceId();
  let cancelled  = false;
  let audioEl    = null;
  let objectUrl  = null;

  let stopCompletion = null;
  const cleanup = () => {
    stopCompletion?.();
    stopCompletion = null;
    signal?.removeEventListener("abort", cancel);
    if (audioEl) {
      audioEl.onended = null;
      audioEl.onerror = null;
      try { audioEl.pause(); } catch {}
      try { audioEl.src = ""; } catch {}
      audioEl = null;
    }
    if (objectUrl) {
      try { URL.revokeObjectURL(objectUrl); } catch {}
      objectUrl = null;
    }
  };

  const ctrl = new AbortController();
  let timer = null;
  const releaseDeadline = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const cancel = () => {
    if (cancelled) return;
    cancelled = true;
    releaseDeadline();
    ctrl.abort();
    cleanup();
  };

  if (signal?.aborted) { cancel(); return cancel; }
  (async () => {
    try {
      const token = localStorage.getItem("omniverse_token");

      // ── Timeout + outer abort signal ───────────────────────────────────
      timer = setTimeout(
        () => ctrl.abort(new DOMException("Kokoro TTS fetch timeout", "TimeoutError")),
        KOKORO_FETCH_TIMEOUT_MS,
      );
      signal?.addEventListener("abort", cancel, { once: true });

      let blob;
      try {
        const res = await fetch(`${API}/ai/tts-kokoro`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            text:  rawText,
            voice: voiceId,
            speed: Math.max(0.5, Math.min(2.0, speed)),
          }),
          signal: ctrl.signal,
        });

        if (cancelled) return;

        if (!res.ok) {
          let errMsg = `Kokoro TTS HTTP ${res.status}`;
          if (res.status === 503) errMsg = "Kokoro TTS: local model unavailable or worker busy";
          if (res.status === 502) errMsg = "Kokoro TTS synthesis failed — check backend logs";
          const err = new Error(errMsg);
          err.status = res.status;
          console.error("[KokoroTTS]", errMsg);
          throw err;
        }

        blob = await res.blob();
      } finally {
        releaseDeadline();
      }
      if (cancelled) return;
      if (ctrl.signal.aborted) throw new Error("Speech request expired or was cancelled");

      if (!blob || blob.size === 0) {
        throw new Error("Kokoro TTS returned empty audio");
      }

      objectUrl = URL.createObjectURL(blob);
      if (cancelled) { cleanup(); return; }
      const audio = new Audio(objectUrl);
      audioEl = audio;
      audio.volume = Math.max(0, Math.min(1, volume));

      const finish = (error) => {
        if (cancelled) return;
        cancelled = true;
        cleanup();
        if (error) onError?.(error);
        else onEnd?.();
      };
      audio.onended = () => finish();
      audio.onerror = () => finish(new Error("Audio playback failed"));

      await audio.play();
      if (cancelled) return;
      stopCompletion = watchAudioCompletion(audio, finish);
      onStart?.();
    } catch (err) {
      if (cancelled) return;
      cancelled = true;
      cleanup();
      onError?.(err);
    }
  })();

  return cancel;
}
