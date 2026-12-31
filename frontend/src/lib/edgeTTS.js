// Edge neural speech via the selected online backend route; availability unverified.
//
// Calls the OmniverseOS backend proxy at /api/ai/tts-edge.
// Uses the selected voice and provider-relative speed; pitch remains provider default.
//
// Returns a cancel() function. Audio plays via HTMLAudioElement (MP3 blob URL).

import { API } from "./api";
import { watchAudioCompletion } from "./audioCompletion";

const EDGE_FETCH_TIMEOUT_MS = 15_000;
const PREF_KEY = "cortex_edge_voice_id";
const PREF_EVENT = "omniverse:edge-voice-changed";

export const EDGE_VOICES = [
  { id: "en-US-AvaNeural",    label: "Ava",     accent: "American", gender: "F", note: "Expressive, smooth — default" },
  { id: "en-US-AndrewNeural", label: "Andrew",  accent: "American", gender: "M", note: "Warm, natural" },
  { id: "en-US-EmmaNeural",   label: "Emma",    accent: "American", gender: "F", note: "Clear, cheerful" },
  { id: "en-US-BrianNeural",  label: "Brian",   accent: "American", gender: "M", note: "Professional, steady" },
  { id: "en-GB-SoniaNeural",  label: "Sonia",   accent: "British",  gender: "F", note: "Refined, articulate" },
  { id: "en-GB-RyanNeural",   label: "Ryan",    accent: "British",  gender: "M", note: "Confident, crisp" },
  { id: "en-AU-NatashaNeural",label: "Natasha", accent: "Australian",gender: "F", note: "Friendly, casual" },
];

export const DEFAULT_EDGE_VOICE = "en-US-AvaNeural";

export function getEdgeVoiceId() {
  try { const id=localStorage.getItem(PREF_KEY);return EDGE_VOICES.some(v=>v.id===id)?id:DEFAULT_EDGE_VOICE; } catch { return DEFAULT_EDGE_VOICE; }
}

export function saveEdgeVoiceId(id) {
  if(!EDGE_VOICES.some(v=>v.id===id))return false;
  try {
    localStorage.setItem(PREF_KEY, id);
    if(localStorage.getItem(PREF_KEY)!==id)return false;
    window.dispatchEvent(new Event(PREF_EVENT));return true;
  } catch {return false;}
}

export function subscribeEdgeVoice(listener) {
  const sync=e=>{if(e.type===PREF_EVENT||(e.type==="storage"&&(e.key===PREF_KEY||e.key===null)))listener(getEdgeVoiceId());};
  window.addEventListener(PREF_EVENT,sync);window.addEventListener("storage",sync);
  return()=>{window.removeEventListener(PREF_EVENT,sync);window.removeEventListener("storage",sync);};
}

/**
 * Speak rawText via Microsoft Edge Neural TTS.
 *
 * @param {string} rawText      — Preprocessed speech-safe text
 * @param {object} options
 *   @param {function}      onStart  — Called when audio playback begins
 *   @param {function}      onEnd    — Called when playback completes
 *   @param {function}      onError  — Called on failure
 *   @param {AbortSignal}   signal   — Optional outer cancellation signal
 *   @param {number}        volume   — Playback volume 0.0–1.0
 *   @param {string}        voiceId  — Specific Edge voice ID
 * @returns {function} cancel()
 */
export function edgeSpeak(rawText, {
  onStart  = null,
  onEnd    = null,
  onError  = null,
  signal   = null,
  volume   = 1.0,
  voiceId  = null,
  rate     = 1,
} = {}) {
  const voice = voiceId ?? getEdgeVoiceId();
  if(signal?.aborted)return ()=>{};
  if(!EDGE_VOICES.some(v=>v.id===voice)||!Number.isFinite(rate)||rate<.5||rate>2){
    onError?.(new Error("Invalid Edge voice or speed"));return ()=>{};
  }
  const delta=Math.round((rate-1)*100);
  const providerRate=`${delta>=0?"+":""}${delta}%`;
  let cancelled = false;
  let audioEl   = null;
  let objectUrl = null;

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

      timer = setTimeout(
        () => ctrl.abort(new DOMException("Edge TTS fetch timeout", "TimeoutError")),
        EDGE_FETCH_TIMEOUT_MS,
      );
      signal?.addEventListener("abort", cancel, { once: true });

      let blob;
      try {
        const res = await fetch(`${API}/ai/tts-edge`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({ text: rawText, voice, rate: providerRate }),
          signal: ctrl.signal,
        });

        if (cancelled) return;

        if (!res.ok) {
          const errMsg = `Edge TTS HTTP ${res.status}`;
          console.error("[EdgeTTS]", errMsg);
          throw new Error(errMsg);
        }

        blob = await res.blob();
      } finally {
        releaseDeadline();
      }
      if (cancelled) return;
      if (ctrl.signal.aborted) throw new Error("Speech request expired or was cancelled");

      if (blob.size < 100) {
        throw new Error("Edge TTS returned empty or invalid audio payload");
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
