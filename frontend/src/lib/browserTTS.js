// browserTTS.js — Free browser-based TTS engine using Web Speech API
// No paid APIs. No Google Cloud TTS. No ElevenLabs. Pure SpeechSynthesis.

// ── Voice quality scoring ─────────────────────────────────────────────────
// Higher score = better quality voice
function scoreVoice(voice) {
  const name = voice.name.toLowerCase();
  const lang = (voice.lang || "").toLowerCase();
  const isEnglish = lang.startsWith("en");
  const base = isEnglish ? 0 : -30;

  // Microsoft Edge Neural voices — best quality (Chromium Edge)
  const edgeNeural = [
    "aria", "jenny", "guy", "andrew", "ava", "emma", "brian",
    "michelle", "ryan", "roger", "steffan", "ana", "christopher",
    "eric", "jacob", "jane", "jason", "jenny", "julia", "liam",
    "libby", "luna", "maisie", "neerja", "sara", "tony",
  ];
  if (name.includes("microsoft") && edgeNeural.some((n) => name.includes(n))) {
    return base + 100;
  }
  if (name.includes("microsoft") && (name.includes("neural") || name.includes("natural"))) {
    return base + 95;
  }
  if (name.includes("microsoft") && isEnglish) return base + 75;
  if (name.includes("microsoft")) return base + 55;

  // Google Chrome voices
  if (name.startsWith("google") && isEnglish) {
    if (name.includes("uk")) return base + 85;
    if (name.includes("us")) return base + 83;
    return base + 80;
  }

  // Apple SpeechSynthesis voices (Safari / macOS / iOS)
  const appleHighQuality = ["samantha", "daniel", "karen", "moira", "alex", "siri", "fiona", "tessa", "veena", "nicky", "ava"];
  if (appleHighQuality.some((n) => name === n || name.startsWith(n + " "))) {
    return base + 78;
  }

  // Other English voices with "Enhanced" / "Premium" in name
  if (isEnglish && (name.includes("enhanced") || name.includes("premium"))) {
    return base + 72;
  }

  // Compact / offline / low-quality indicators
  if (name.includes("compact") || name.includes("lite") || name.includes("basic")) {
    return base + 15;
  }

  if (isEnglish) return base + 40;
  return base + 10;
}

function detectEngine(voice) {
  const name = voice.name.toLowerCase();
  if (name.includes("microsoft")) return "Microsoft Edge";
  if (name.startsWith("google")) return "Google Chrome";

  const ua = navigator.userAgent || "";
  const isSafariBased = ua.includes("Safari") && !ua.includes("Chrome");
  const appleNames = ["samantha", "alex", "daniel", "karen", "moira", "siri", "fiona", "tessa", "veena", "nicky", "ava"];
  if (isSafariBased || appleNames.some((n) => name.includes(n))) return "Apple";

  return "System";
}

function detectQuality(voice) {
  const name = voice.name.toLowerCase();
  const score = scoreVoice(voice);
  if (name.includes("neural") || name.includes("natural")) return "Neural";
  if (score >= 90) return "Neural";
  if (score >= 70) return "Enhanced";
  if (score >= 35) return "Standard";
  return "Basic";
}

// ── Voice list helpers ────────────────────────────────────────────────────

export function getRawVoices() {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  return window.speechSynthesis.getVoices();
}

export function getAvailableVoices() {
  return getRawVoices()
    .map((v) => ({
      voice: v,
      name: v.name,
      lang: v.lang,
      local: v.localService,
      default: v.default,
      score: scoreVoice(v),
      engine: detectEngine(v),
      quality: detectQuality(v),
    }))
    .sort((a, b) => b.score - a.score);
}

export function getBestVoice() {
  const list = getAvailableVoices();
  return list.length > 0 ? list[0] : null;
}

// ── Preferences ───────────────────────────────────────────────────────────

const PREF_KEY = "cortex_browser_voice_name";

export function getPreferredVoiceName() {
  try { return localStorage.getItem(PREF_KEY) || null; } catch { return null; }
}

export function savePreferredVoiceName(name) {
  try { localStorage.setItem(PREF_KEY, name); } catch {}
}

export function getPreferredVoiceObject() {
  const saved = getPreferredVoiceName();
  if (!saved) return null;
  return getRawVoices().find((v) => v.name === saved) || null;
}

// ── Support detection ─────────────────────────────────────────────────────

export function isBrowserTTSSupported() {
  return !!(
    typeof window !== "undefined" &&
    window.speechSynthesis &&
    window.SpeechSynthesisUtterance
  );
}

// ── Async voice loader ────────────────────────────────────────────────────
// Browsers (especially Chrome) load voices asynchronously. This Promise
// resolves once the voice list is populated (or times out after 3 s).

export function loadVoices() {
  return new Promise((resolve) => {
    if (typeof window === "undefined" || !window.speechSynthesis) {
      resolve([]);
      return;
    }

    const immediate = window.speechSynthesis.getVoices();
    if (immediate.length > 0) {
      resolve(immediate);
      return;
    }

    let settled = false;
    const finish = (voices) => {
      if (settled) return;
      settled = true;
      window.speechSynthesis.removeEventListener("voiceschanged", onChanged);
      resolve(voices);
    };

    const onChanged = () => finish(window.speechSynthesis.getVoices());
    window.speechSynthesis.addEventListener("voiceschanged", onChanged);

    // Fallback timeout
    setTimeout(() => finish(window.speechSynthesis.getVoices()), 3000);
  });
}

// ── Core speak function ───────────────────────────────────────────────────
// Returns a cancel() function. Handles:
//   - Chrome's ~15 s stall bug (keepAlive interval)
//   - utterance error classification
//   - explicit cancellation is silent; unexpected interruption is an error
let activeBrowserSpeech = null;

export function browserSpeak(text, {
  voice       = null,   // SpeechSynthesisVoice | null
  rate        = 1.0,
  pitch       = 1.0,
  volume      = 1.0,
  onStart     = null,
  onEnd       = null,
  onError     = null,
  onBoundary  = null,
  signal      = null,
} = {}) {
  if (!isBrowserTTSSupported()) {
    onError?.(new Error("SpeechSynthesis is not supported in this browser"));
    return () => {};
  }

  if (signal?.aborted) return () => {};

  const utterance = new window.SpeechSynthesisUtterance(text);
  utterance.rate   = Math.min(2.0, Math.max(0.1, rate));
  utterance.pitch  = Math.min(2.0, Math.max(0.0, pitch));
  utterance.volume = Math.min(1.0, Math.max(0.0, volume));

  // Voice selection: explicit object > explicit string match > preferred > auto-best
  let targetVoice = null;
  if (typeof voice === "object" && voice !== null) {
    targetVoice = voice;
  } else if (typeof voice === "string" && voice.trim()) {
    const term = voice.toLowerCase();
    const raw = getRawVoices();
    targetVoice =
      raw.find((v) => v.name.toLowerCase() === term) ||
      raw.find((v) => v.name.toLowerCase().includes(term)) ||
      null;
  }
  if (!targetVoice) {
    targetVoice = getPreferredVoiceObject() || getBestVoice()?.voice || null;
  }
  if (targetVoice) utterance.voice = targetVoice;

  let keepAliveTimer = null;
  let completionTimer = null;
  let inactiveSince = null;
  let started = false;
  let settled = false;
  const engine = window.speechSynthesis;
  const owns = () => !settled && activeBrowserSpeech === session;
  const release = () => {
    settled = true;
    clearInterval(keepAliveTimer);
    clearInterval(completionTimer);
    keepAliveTimer = null;
    completionTimer = null;
    signal?.removeEventListener("abort", cancel);
    utterance.onstart = null;
    utterance.onend = null;
    utterance.onerror = null;
    utterance.onboundary = null;
    if (activeBrowserSpeech === session) activeBrowserSpeech = null;
  };
  const cancel = () => {
    if (settled) return;
    const owned = owns();
    release();
    // Browser cancel() is global. An old handle must never cancel a
    // newer utterance which has already replaced this one.
    if (owned) engine.cancel();
  };
  const session = {
    cancel,
    interrupt: () => {
      if (settled) return;
      release();
      onError?.(new Error("Browser speech was replaced before it completed"));
    },
  };
  const previous = activeBrowserSpeech;
  activeBrowserSpeech = session;
  previous?.interrupt();
  if (!owns()) return cancel;
  signal?.addEventListener("abort", cancel, { once: true });
  if (signal?.aborted) { cancel(); return cancel; }

  // Web Speech supplies no trustworthy duration, and some native voices
  // never emit boundaries. Only sustained, explicitly idle engine state
  // after a real start can prove a missing terminal event.
  const failOwned = (code, message) => {
    if (!owns()) return;
    release();
    try { engine.cancel(); } catch {}
    const error = new Error(message);
    error.code = code;
    onError?.(error);
  };
  const watchCompletion = () => {
    if (!owns()) return;
    if (engine.speaking === false && engine.pending === false && engine.paused !== true) {
      const now = performance.now();
      if (inactiveSince === null) inactiveSince = now;
      else if (now - inactiveSince >= 4000) {
        failOwned("BROWSER_SPEECH_INACTIVE", "Browser speech stopped without a completion event");
      }
    } else {
      inactiveSince = null;
    }
  };
  utterance.onstart = () => {
    if (!owns() || started) return;
    started = true;
    completionTimer = setInterval(watchCompletion, 1000);
    const ua = navigator.userAgent || "";
    if (ua.includes("Chrome") && !ua.includes("Edg")) {
      keepAliveTimer = setInterval(() => {
        if (!owns() || engine.speaking !== true || engine.paused === true) return;
        try {
          engine.pause();
          // pause() can synchronously retire this utterance or start another.
          if (owns()) engine.resume();
        } catch {
          failOwned("BROWSER_SPEECH_KEEPALIVE", "Browser speech could not continue");
        }
      }, 10000);
    }
    onStart?.();
  };
  utterance.onend = () => {
    if (!owns()) return;
    release();
    onEnd?.();
  };
  utterance.onerror = event => {
    if (!owns()) return;
    release();
    onError?.(new Error(`SpeechSynthesis error: ${event?.error || "unknown"}`));
  };
  utterance.onboundary = event => {
    if (!owns()) return;
    inactiveSince = null;
    onBoundary?.(event);
  };

  try {
    engine.cancel();
    if (!owns()) return cancel;
    engine.speak(utterance);
  } catch {
    if (owns()) failOwned("BROWSER_SPEECH_START", "Browser speech could not start");
  }

  return cancel;
}

// ── Convenience: is TTS currently speaking? ───────────────────────────────
export function isSpeaking() {
  return !!(window.speechSynthesis?.speaking);
}

export function cancelSpeech() {
  if (activeBrowserSpeech) activeBrowserSpeech.cancel();
  else window.speechSynthesis?.cancel();
}
