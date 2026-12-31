import axios from "axios";

const BASE = process.env.REACT_APP_BACKEND_URL || "";
export const API = `${BASE}/api`;

export const api = axios.create({ baseURL: API, timeout: 60_000 });

let _isAuthenticating = false;
let _isLoggingOut = false;

export function setAuthenticatingState(val) {
  _isAuthenticating = Boolean(val);
}

export function setLoggingOutState(val) {
  _isLoggingOut = Boolean(val);
}

export function getAuthToken() {
  try {
    return localStorage.getItem("omniverse_token") || null;
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  const previous = getAuthToken();
  try {
    if (token) {
      localStorage.setItem("omniverse_token", token);
      api.defaults.headers.common["Authorization"] = `Bearer ${token}`;
    } else {
      localStorage.removeItem("omniverse_token");
      delete api.defaults.headers.common["Authorization"];
    }
    if (previous !== getAuthToken() && typeof window !== "undefined") window.dispatchEvent(new Event("omniverse:auth-changed"));
  } catch (err) {
    console.warn("[Auth] Failed to update localStorage token:", err);
  }
}

// Synchronously prime default authorization header on module initialization
const initialToken = getAuthToken();
if (initialToken) {
  api.defaults.headers.common["Authorization"] = `Bearer ${initialToken}`;
}

api.interceptors.request.use((cfg) => {
  const token = getAuthToken();
  if (Object.prototype.hasOwnProperty.call(cfg,"expectedAuthScope")) {
    const expected=cfg.expectedAuthScope;
    delete cfg.expectedAuthScope;
    if(!expected||expected!==token)throw new Error("Editor session changed before save");
  }
  if (token) {
    cfg.headers.Authorization = `Bearer ${token}`;
  } else {
    delete cfg.headers.Authorization;
  }
  return cfg;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error?.response?.status;
    const url = error?.config?.url || "";

    // If 401 on an authenticated request
    if (status === 401) {
      // Do not trigger session invalidation during login/signup attempts or explicit logout
      const isAuthEndpoint = url.includes("/auth/login") || url.includes("/auth/signup");
      if (!isAuthEndpoint && !_isAuthenticating && !_isLoggingOut) {
        const currentToken = getAuthToken();
        const sent=error?.config?.headers?.get?.("Authorization") ?? error?.config?.headers?.Authorization;
        // A response for an earlier account must not log out its successor.
        if (currentToken && sent===`Bearer ${currentToken}`) {
          console.warn("[Auth] 401 Unauthorized detected on protected endpoint:", url);
          // Broadcast event for OSContext to cleanly transition to login without racing
          window.dispatchEvent(new CustomEvent("omniverse:auth-expired"));
        }
      }
    }
    return Promise.reject(error);
  }
);

/**
 * Incremental SSE parser.
 *
 * Network reads are arbitrary byte boundaries, not SSE event boundaries. This
 * parser also implements the SSE data-field rule: consecutive `data:` lines
 * are joined with a newline, which keeps multiline model output intact.
 */
export function createSSEParser(onEvent) {
  let buffer = "";
  let dataLines = [];

  const dispatch = () => {
    if (!dataLines.length) return;
    const payload = dataLines.join("\n");
    dataLines = [];
    onEvent(payload);
  };

  const processLine = (line) => {
    if (line === "") {
      dispatch();
      return;
    }
    if (line.startsWith(":")) return;

    const separator = line.indexOf(":");
    const field = separator === -1 ? line : line.slice(0, separator);
    if (field !== "data") return;

    let value = separator === -1 ? "" : line.slice(separator + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    dataLines.push(value);
  };

  return {
    push(text) {
      buffer += String(text);
      while (true) {
        const lf = buffer.indexOf("\n");
        const cr = buffer.indexOf("\r");
        let lineEnd = -1;
        if (lf !== -1 && cr !== -1) lineEnd = Math.min(lf, cr);
        else lineEnd = Math.max(lf, cr);
        if (lineEnd === -1) return;

        // A CR at the end of a network read may be the first half of CRLF.
        if (buffer[lineEnd] === "\r" && lineEnd === buffer.length - 1) return;

        const isCrLf = buffer[lineEnd] === "\r" && buffer[lineEnd + 1] === "\n";
        processLine(buffer.slice(0, lineEnd));
        buffer = buffer.slice(lineEnd + (isCrLf ? 2 : 1));
      }
    },
    flush() {
      if (buffer) {
        processLine(buffer.endsWith("\r") ? buffer.slice(0, -1) : buffer);
        buffer = "";
      }
      dispatch();
    },
  };
}

/**
 * Consume a fetch Response as SSE. Returning false from onEvent stops
 * consumption after the current event (used for the [DONE] sentinel).
 */
export async function consumeSSE(response, onEvent) {
  if (!response.body) return;
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let shouldStop = false;
  const parser = createSSEParser((payload) => {
    if (shouldStop) return;
    if (onEvent(payload) === false) shouldStop = true;
  });
  let stopped = false;

  try {
    while (!stopped) {
      const { done, value } = await reader.read();
      if (done) {
        parser.push(decoder.decode());
        parser.flush();
        break;
      }
      const decoded = decoder.decode(value, { stream: true });
      parser.push(decoded);
      // A callback can request early termination without dropping the current
      // event or reading another network chunk.
      stopped = shouldStop;
    }
  } finally {
    try { reader.releaseLock(); } catch { /* ignore */ }
  }
}

/**
 * Lightweight SSE helper for the three destination apps (Adversary, War Room, Dead Reckoning).
 * Streams from a backend POST endpoint, calling onChunk for each text chunk.
 * Throws on HTTP errors or backend [error:*] signals.
 *
 * timeoutMs covers the FULL lifecycle (connect + stream) so a backend that
 * responds with HTTP 200 but then hangs mid-stream will still be aborted.
 * Default 90 s — longer than the main chat timeout because Adversary/War Room
 * responses are intentionally large.
 */
export async function streamSSE(endpoint, body, onChunk, signal, timeoutMs = 90_000) {
  const token = localStorage.getItem("omniverse_token");

  // Merge caller signal with an internal timeout so hung streams don't block forever.
  const ctrl = new AbortController();
  const timer = setTimeout(
    () => ctrl.abort(new DOMException(`streamSSE timed out after ${timeoutMs}ms`, "TimeoutError")),
    timeoutMs,
  );
  const onOuter = signal ? () => ctrl.abort(signal.reason) : null;
  if (onOuter) signal.addEventListener("abort", onOuter, { once: true });

  try {
    const res = await fetch(`${API}${endpoint}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      signal: ctrl.signal,
    });
    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    if (!res.body) return;
    await consumeSSE(res, (payload) => {
      if (payload === "[DONE]") return false;
      if (payload.startsWith("[error:")) {
        const err = new Error(payload.slice(7, -1) || "Stream error");
        err.status = 500;
        throw err;
      }
      onChunk(payload);
      return true;
    });
  } finally {
    clearTimeout(timer);
    if (onOuter) signal?.removeEventListener("abort", onOuter);
  }
}

export const authApi = {
  signup: (data) => api.post("/auth/signup", data).then((r) => r.data),
  login: (data) => api.post("/auth/login", data).then((r) => r.data),
  me: (scope) => api.get("/auth/me", scope===undefined?undefined:{expectedAuthScope:scope}).then((r) => r.data),
  forgotPassword: (email) => api.post("/auth/forgot-password", { email }).then((r) => r.data),
  resetPassword: (token, new_password) => api.post("/auth/reset-password", { token, new_password }).then((r) => r.data),
  changePassword: (current_password, new_password) => api.put("/auth/change-password", { current_password, new_password }).then((r) => r.data),
};

// ── AI resilience config ───────────────────────────────────────────────────
const REQUEST_TIMEOUT_MS = 45_000;
const RETRY_DELAYS_MS = [1_200, 2_500];
const RETRIABLE_STATUSES = new Set([429, 500, 502, 503]);

// Human-readable labels for model IDs (Gemini variants)
export const MODEL_LABELS = {
  "gemini-2.5-flash": "Flash",
  "gemini-2.5-flash-lite": "Flash Lite",
  "gemini-2.5-pro": "Pro",
};

// Human-readable labels for provider IDs
export const PROVIDER_LABELS = {
  "auto":       "Auto",
  "gemini":     "Gemini",
  "groq":       "Groq",
  "cerebras":   "Cerebras",
  "openrouter": "OpenRouter",
};

// Preferred provider — stored in localStorage
export const getPreferredProvider = () =>
  localStorage.getItem("omniverse_preferred_provider") || "auto";

export const setPreferredProvider = (p) =>
  localStorage.setItem("omniverse_preferred_provider", p);

// Fallback pool — Flash then Flash Lite only. Pro is never used as an automatic fallback.
const FALLBACK_MODEL_POOL = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
];

// Build the sequence of models to try: [selected, ...fallbacks (excluding selected)]
function buildModelSequence(selectedModel) {
  const seq = [selectedModel];
  for (const m of FALLBACK_MODEL_POOL) {
    if (m !== selectedModel) seq.push(m);
  }
  return seq; // max 3 entries (Pro → Flash → Flash Lite), 2 for Flash/Flash Lite selections
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Combines an outer AbortSignal with an internal timeout signal
function makeTimedSignal(outerSignal, timeoutMs) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => {
    ctrl.abort(new DOMException("Request timed out after " + timeoutMs + "ms", "TimeoutError"));
  }, timeoutMs);

  function onOuterAbort() {
    clearTimeout(timer);
    ctrl.abort(outerSignal.reason);
  }

  if (outerSignal.aborted) {
    clearTimeout(timer);
    ctrl.abort(outerSignal.reason);
  } else {
    outerSignal.addEventListener("abort", onOuterAbort, { once: true });
  }

  return {
    signal: ctrl.signal,
    cleanup: () => {
      clearTimeout(timer);
      outerSignal.removeEventListener("abort", onOuterAbort);
    },
  };
}

// Classifies an error string from the SSE stream body into an HTTP-like status code
function classifyStreamError(msg) {
  const s = msg.toLowerCase();
  if (s === "503" || s.includes("unavailable") || s.includes("overload") || s.includes("503")) return 503;
  if (s === "429" || s.includes("quota") || s.includes("resource_exhausted") || s.includes("429")) return 429;
  if (s === "502" || s.includes("502")) return 502;
  if (s === "timeout") return 408;
  return 500;
}

/**
 * Single attempt at the streaming endpoint.
 * Throws a classified Error on HTTP errors or backend-signalled stream errors.
 * Calls onFirstToken() the moment the first real content token arrives.
 * Calls onProvider(name) when the backend signals which provider is active.
 */
async function _singleStreamAttempt(data, onDelta, onFirstToken, outerSignal, onProvider, onSources, onConfidence, expectedAuthScope) {
  const token = getAuthToken();
  if(outerSignal?.aborted||(expectedAuthScope!==undefined&&(!expectedAuthScope||token!==expectedAuthScope)))throw new DOMException("Cancelled", "AbortError");
  const { signal, cleanup } = makeTimedSignal(outerSignal, REQUEST_TIMEOUT_MS);

  // cleanup() is intentionally deferred to the outer finally so the timeout
  // fires over the FULL lifecycle: connect + stream body consumption.
  // Previously cleanup() ran right after fetch() resolved (headers received),
  // leaving hung mid-stream bodies with no timeout protection.
  try {
    const res = await fetch(`${API}/ai/chat/stream`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(data),
      signal,
    });

    if (!res.ok) {
      const err = new Error(`HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }

    if (!res.body) return;
    let firstToken = false;

    await consumeSSE(res, (payload) => {
      if (payload === "[DONE]") return false;

      // Structured error signals from the backend
      if (payload === "[quota_exceeded]") {
        const err = new Error("Gemini quota exceeded for this model.");
        err.status = 429;
        throw err;
      }
      if (payload.startsWith("[error:")) {
        const code = payload.slice(7, -1).trim();
        const status = classifyStreamError(code);
        const err = new Error(`Stream error: ${code}`);
        err.status = status;
        throw err;
      }
      // Legacy unstructured backend error — classify and throw for retry
      if (payload.startsWith("[error ")) {
        const inner = payload.slice(7, -1).trim();
        const status = classifyStreamError(inner);
        const err = new Error(inner);
        err.status = status;
        throw err;
      }

      // Source cards metadata (research mode) — parse and pass to caller, not content
      if (payload.startsWith("[sources:")) {
        try {
          const sources = JSON.parse(payload.slice(9, -1));
          onSources?.(sources);
        } catch { /* malformed sources — ignore */ }
        return true;
      }

      // Answer Confidence metadata — parse and pass to caller, not content
      if (payload.startsWith("[confidence:")) {
        try {
          const confidence = JSON.parse(payload.slice(12, -1));
          onConfidence?.(confidence);
        } catch { /* malformed confidence — ignore */ }
        return true;
      }

      // Active provider signal — pass to caller, do not emit as content
      if (payload.startsWith("[provider:")) {
        const providerName = payload.slice(10, -1).trim();
        onProvider?.(providerName);
        return true;
      }

      // Real content — notify on first token
      if (!firstToken) {
        firstToken = true;
        onFirstToken?.();
      }
      onDelta(payload);
      return true;
    });
  } finally {
    // Always release the timeout/abort-listener, whether we succeeded,
    // threw, or were aborted. This deferred placement (vs. the previous
    // "after fetch()" placement) keeps the timer active across the full
    // SSE body consumption so hung mid-stream reads are also timed out.
    cleanup();
  }
}

export const aiApi = {
  chat: (data) => api.post("/ai/chat", data).then((r) => r.data),
  history: (sid,scope,signal) => api.get(`/ai/chat/history/${encodeURIComponent(sid)}`, {expectedAuthScope:scope,signal}).then((r) => r.data),
  image: (prompt) => api.post("/ai/image", { prompt }).then((r) => r.data),
  imageHistory: () => api.get("/ai/image/history").then((r) => r.data),
  providerStatus: () => api.get("/ai/providers/status").then((r) => r.data),
  providerHistory: () => api.get("/ai/providers/history").then((r) => r.data),
  localImageStatus: () => api.get("/ai/image/engine/status").then((r) => r.data),
  generateLocalImage: (data) => api.post("/ai/image/generate", data).then((r) => r.data),
  getImageJobStatus: (id) => api.get(`/ai/image/generation/${id}`).then((r) => r.data),
  /** Generate a wallpaper image — same endpoint, semantic alias for clarity */
  generateWallpaper: (prompt) => api.post("/ai/image", { prompt }).then((r) => r.data),

  // Legacy wrapper — kept for backward compatibility with Voice.js and others
  chatStream: async (data, onDelta, signal) => {
    await aiApi.chatStreamResilient(data, onDelta, null, signal);
  },

  /**
   * Resilient streaming with automatic retry + model fallback.
   *
   * Fallback order: user-selected → Flash → Flash Lite → friendly error.
   * Pro is NEVER used as an automatic fallback.
   *
   * @param {object}      data          - { session_id, message, provider, model, preferred_provider, ... }
   * @param {function}    onDelta       - Called with each streamed text chunk
   * @param {function}    onStatus      - Called with { stage, text, model } objects (null = clear)
   * @param {AbortSignal} outerSignal   - Caller-owned AbortSignal for cancellation
   * @param {function}    onProvider    - Called with the active provider name once it's known
   * @returns {{ modelUsed: string }}   - Which model actually produced the response
   */
  chatStreamResilient: async (data, onDelta, onStatus, outerSignal, onProvider, onSources, onConfidence, expectedAuthScope) => {
    const current=()=>!outerSignal?.aborted&&(expectedAuthScope===undefined||(!!expectedAuthScope&&expectedAuthScope===getAuthToken()));
    if (!navigator.onLine) {
      const err = new Error("No internet connection. Please check your network and try again.");
      err.code = "OFFLINE";
      throw err;
    }

    const models = buildModelSequence(data.model || "gemini-2.5-flash");
    const maxAttempts = models.length;
    let lastError = null;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      const modelName = models[attempt];
      const modelLabel = MODEL_LABELS[modelName] || modelName;
      const attemptData = { ...data, model: modelName };

      if (!current()) {
        throw new DOMException("Cancelled", "AbortError");
      }

      if (attempt === 0) {
        onStatus?.({ stage: "connecting", text: "Connecting...", model: modelLabel });
      } else {
        const delay = RETRY_DELAYS_MS[attempt - 1] ?? 2500;
        const prevLabel = MODEL_LABELS[models[attempt - 1]] || models[attempt - 1];
        onStatus?.({ stage: "unavailable", text: `${prevLabel} unavailable`, model: null });
        await sleep(400);
        onStatus?.({ stage: "switching", text: `Switching to ${modelLabel}...`, model: modelLabel });
        await sleep(delay - 400);

        if (!current()) {
          throw new DOMException("Cancelled", "AbortError");
        }
      }

      try {
        await _singleStreamAttempt(
          attemptData,
          onDelta,
          // onFirstToken — fires when first real content arrives
          () => onStatus?.({ stage: "generating", text: "Generating response...", model: modelLabel }),
          outerSignal ?? new AbortController().signal,
          onProvider,
          onSources,
          onConfidence,
          expectedAuthScope,
        );

        if(!current())throw new DOMException("Cancelled", "AbortError");
        onStatus?.(null);
        return { modelUsed: modelName };
      } catch (err) {
        // Only propagate AbortErrors that the CALLER initiated (outerSignal aborted).
        // AbortErrors from our internal timeout signal should retry with the next model.
        if (!current()) throw new DOMException("Cancelled", "AbortError");

        lastError = err;
        const status = err.status;
        const isOffline = !navigator.onLine;
        // Treat internal-timeout AbortErrors (outerSignal not aborted) as retriable
        const isTimeout =
          err?.name === "TimeoutError" ||
          err?.message?.includes("timed out") ||
          (err?.name === "AbortError" && !outerSignal?.aborted);
        const isRetriable =
          isOffline || isTimeout || !status || RETRIABLE_STATUSES.has(status);

        console.warn(
          `[AI] Attempt ${attempt + 1}/${maxAttempts} FAILED | model: "${modelName}" | status: ${status ?? "network"} | message: ${err.message} | retriable: ${isRetriable}`
        );

        if (!isRetriable) {
          // Non-retriable errors (400, 401, 403, 404) — fail immediately, no more attempts
          throw err;
        }

        if (attempt === maxAttempts - 1) {
          console.error(`[AI] All ${maxAttempts} attempts failed. Giving up.`);
          throw err;
        }
        // Continue loop → next model
      }
    }

    throw lastError || new Error("All retry attempts failed");
  },
};

export const crud = (resource) => ({
  list: () => api.get(`/${resource}`).then((r) => r.data),
  create: (data) => api.post(`/${resource}`, data).then((r) => r.data),
  update: (id, data) => api.put(`/${resource}/${id}`, data).then((r) => r.data),
  remove: (id) => api.delete(`/${resource}/${id}`).then((r) => r.data),
});

export const privateChannelsApi = {
  list:(channel,offset,scope,signal)=>api.get("/private/channels/"+encodeURIComponent(channel),{params:{offset},expectedAuthScope:scope,signal}).then(r=>r.data),
  note:(channel,data,scope,signal)=>api.post("/private/channels/"+encodeURIComponent(channel)+"/notes",data,{expectedAuthScope:scope,signal,timeout:45000}).then(r=>r.data),
  ask:(channel,data,scope,signal)=>api.post("/private/channels/"+encodeURIComponent(channel)+"/ask",data,{expectedAuthScope:scope,signal,timeout:45000}).then(r=>r.data),
  remove:(channel,id,scope,signal)=>api.delete("/private/channels/"+encodeURIComponent(channel)+"/"+encodeURIComponent(id),{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const watchlistApi = {
  list:(scope,signal)=>api.get("/watchlist/board",{expectedAuthScope:scope,signal}).then(r=>r.data),
  save:(data,scope,signal)=>api.put("/watchlist/board",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const photoLibraryApi = {
  list:(params,scope,signal)=>api.get("/photos/library",{params,expectedAuthScope:scope,signal}).then(r=>r.data),
  upload:(data,scope,signal)=>api.post("/photos/library",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  asset:(id,scope,signal)=>api.get("/photos/library/"+encodeURIComponent(id),{expectedAuthScope:scope,signal}).then(r=>r.data),
  favorite:(id,data,scope,signal)=>api.patch("/photos/library/"+encodeURIComponent(id)+"/favorite",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  remove:(id,data,scope,signal)=>api.delete("/photos/library/"+encodeURIComponent(id),{data,expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const imageWorkspaceApi = {
  status:(scope,signal)=>api.get("/ai/image/workspace/status",{expectedAuthScope:scope,signal}).then(r=>r.data),
  history:(scope,signal)=>api.get("/ai/image/workspace/history",{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyHistory:(scope,signal)=>api.get("/ai/image/history",{expectedAuthScope:scope,signal}).then(r=>r.data),
  pending:(scope,signal)=>api.get("/ai/image/workspace/pending",{expectedAuthScope:scope,signal}).then(r=>r.data),
  generate:(data,scope,signal)=>api.post("/ai/image/workspace/generate",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  job:(id,scope,signal)=>api.get(`/ai/image/workspace/jobs/${encodeURIComponent(id)}`,{expectedAuthScope:scope,signal}).then(r=>r.data),
  operation:(id,scope,signal)=>api.get(`/ai/image/workspace/operation/${encodeURIComponent(id)}`,{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const memoryBoardApi = {
  list: (scope,signal) => api.get("/memories/board",{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyList: (scope,signal) => api.get("/memories",{expectedAuthScope:scope,signal}).then(r=>r.data),
  create: (data,scope,signal) => api.post("/memories/board",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  patch: (id,data,scope,signal) => api.patch(`/memories/${encodeURIComponent(id)}/board`,data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  remove: (id,data,scope,signal) => api.delete(`/memories/${encodeURIComponent(id)}/board`,{data,expectedAuthScope:scope,signal}).then(r=>r.data),
  timeline: (scope,signal) => api.get("/memories/board/timeline",{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const clipboardBoardApi = {
  list: (scope,signal) => api.get("/clipboard/board",{expectedAuthScope:scope,signal}).then(r=>r.data),
  create: (data,scope,signal) => api.post("/clipboard/board",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  remove: (id,scope,signal) => api.delete(`/clipboard/${encodeURIComponent(id)}/board`,{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyList: (scope,signal) => api.get("/clipboard",{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyCreate: (data,scope,signal) => api.post("/clipboard",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyRemove: (id,scope,signal) => api.delete(`/clipboard/${encodeURIComponent(id)}`,{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const calendarBoardApi = {
  list: (scope,signal) => api.get("/events/calendar",{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyList: (scope,signal) => api.get("/events",{expectedAuthScope:scope,signal}).then(r=>r.data),
  legacyCreate: (data,scope,signal) => api.post("/events",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  create: (data,scope,signal) => api.post("/events/calendar",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  remove: (id,scope,signal) => api.delete(`/events/${encodeURIComponent(id)}/calendar`,{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const taskBoardApi = {
  list: (scope,signal) => api.get("/tasks/board",{expectedAuthScope:scope,signal}).then(r=>r.data),
  create: (data,scope,signal) => api.post("/tasks",data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  move: (id,data,scope,signal) => api.patch(`/tasks/${encodeURIComponent(id)}/status`,data,{expectedAuthScope:scope,signal}).then(r=>r.data),
  remove: (id,scope,signal) => api.delete(`/tasks/${encodeURIComponent(id)}/board`,{expectedAuthScope:scope,signal}).then(r=>r.data),
};
export const analytics = () => api.get("/analytics/summary").then((r) => r.data);
export const analyticsActivity = (scope,signal) => api.get("/analytics/activity", scope===undefined?{}:{expectedAuthScope:scope,signal}).then(r => r.data);
export const dashboardSnapshot = (dateKey,scope,signal) => api.get("/analytics/dashboard", {params:{date_key:dateKey},expectedAuthScope:scope,signal}).then(r=>r.data);
export const workspaceHealth = (scope,signal) => api.get("/system/workspace-health",{expectedAuthScope:scope,signal}).then(r => r.data);
export const codeStudioApi = {
  propose: (payload, scope, signal) => api.post("/ai/code-proposal",payload,{expectedAuthScope:scope,signal}).then(r=>r.data),
  saveSnapshot: (payload, scope) => api.post("/workspace-files",payload,{expectedAuthScope:scope}).then(r=>r.data),
};
export const workspaceFiles = {
  list: (parent="root", offset=0) => api.get("/workspace-files",{params:{parent,offset}}).then(r=>r.data),
  create: (payload) => api.post("/workspace-files",payload).then(r=>r.data),
  download: (id) => api.get("/workspace-files/"+encodeURIComponent(id)+"/download").then(r=>r.data),
};

// ── Voice preferences (localStorage) ──────────────────────────────────────
const VOICE_PREFS_KEY = "omniverse_voice_prefs";
const DEFAULT_VOICE_PREFS = { provider: "stream", volume: 1.0 };

export function getVoicePrefs() {
  try {
    const stored = localStorage.getItem(VOICE_PREFS_KEY);
    return stored ? { ...DEFAULT_VOICE_PREFS, ...JSON.parse(stored) } : { ...DEFAULT_VOICE_PREFS };
  } catch {
    return { ...DEFAULT_VOICE_PREFS };
  }
}

export function setVoicePrefs(prefs) {
  localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
}

// ── Gemini TTS voice catalogue ─────────────────────────────────────────────
// All voices available via gemini-2.5-flash-preview-tts with standard API key.
// No Google Cloud credentials required.
export const GEMINI_VOICES = {
  female: [
    { name: "Kore",    label: "Kore",    desc: "Warm · expressive" },
    { name: "Aoede",   label: "Aoede",   desc: "Bright · clear"    },
    { name: "Zephyr",  label: "Zephyr",  desc: "Airy · soft"       },
    { name: "Leda",    label: "Leda",    desc: "Smooth · refined"  },
    { name: "Schedar", label: "Schedar", desc: "Bold · confident"  },
  ],
  male: [
    { name: "Puck",   label: "Puck",   desc: "Lively · playful" },
    { name: "Charon", label: "Charon", desc: "Deep · resonant"  },
    { name: "Fenrir", label: "Fenrir", desc: "Strong · bold"    },
    { name: "Orus",   label: "Orus",   desc: "Clear · steady"  },
  ],
};

export const GEMINI_VOICE_FEMALE = "Kore";
export const GEMINI_VOICE_MALE   = "Puck";

// ── TTS blob cache + in-flight deduplication ──────────────────────────────
// _ttsBlobCache:  voice+text → Blob
//   Re-creates an ObjectURL from the cached Blob on every replay/re-preview
//   so playAudioUrl can revoke each URL after use while keeping the Blob alive.
// _ttsInflight:   voice+text → Promise<Blob>
//   If a fetch is already in progress for the same key, new callers await the
//   same Promise instead of firing a duplicate request to the backend.
const _ttsBlobCache = new Map();
const _ttsInflight  = new Map();
const _TTS_CACHE_MAX = 50; // max distinct text+voice combos kept in memory

function _ttsEvictOldest() {
  if (_ttsBlobCache.size > _TTS_CACHE_MAX) {
    const oldest = _ttsBlobCache.keys().next().value;
    _ttsBlobCache.delete(oldest);
  }
}

// ── TTS API ────────────────────────────────────────────────────────────────
export const ttsApi = {
  /**
   * Synthesize text via Gemini TTS backend proxy.
   * Returns a Blob Object URL for direct use in HTMLAudioElement.
   * Caller (playAudioUrl) revokes the URL after playback — the underlying
   * Blob stays cached so replays never hit the backend again.
   *
   * Quota-saving optimisations:
   *  1. Frontend blob cache  — cache hit returns immediately, zero network
   *  2. In-flight dedup      — concurrent identical requests share one fetch
   *  3. Backend LRU cache    — server-side cache for cross-session hits
   *
   * @param {string}       text   - Plain text (max 5000 chars)
   * @param {string}       voice  - Gemini voice name (see GEMINI_VOICES above)
   * @param {AbortSignal}  signal - Optional cancellation signal
   * @returns {Promise<string>}   - Object URL pointing to audio blob
   */
  synthesizeGemini: async ({ text, voice = "Kore", signal }) => {
    const cacheKey = `${voice}:${text}`;

    // ── 1. Frontend blob cache hit — zero network ─────────────────────────
    if (_ttsBlobCache.has(cacheKey)) {
      // Refresh to most-recently-used position (true LRU — Map preserves insertion order)
      const blob = _ttsBlobCache.get(cacheKey);
      _ttsBlobCache.delete(cacheKey);
      _ttsBlobCache.set(cacheKey, blob);
      return URL.createObjectURL(blob);
    }

    // ── 2. In-flight dedup — share an existing fetch ──────────────────────
    if (_ttsInflight.has(cacheKey)) {
      try {
        const blob = await _ttsInflight.get(cacheKey);
        // The in-flight promise completed — blob is now in _ttsBlobCache.
        // Create a fresh URL (the first caller's URL may already be revoked).
        return URL.createObjectURL(blob);
      } catch (err) {
        throw err; // propagate the original failure
      }
    }

    // ── 3. New fetch ──────────────────────────────────────────────────────
    const token = localStorage.getItem("omniverse_token");

    // 20 s timeout — avoids hanging indefinitely on slow cold starts
    const ctrl  = new AbortController();
    const timer = setTimeout(
      () => ctrl.abort(new DOMException("TTS timeout", "TimeoutError")),
      20_000,
    );
    const onOuter = () => ctrl.abort();
    signal?.addEventListener("abort", onOuter, { once: true });

    // The blob promise is registered BEFORE the await so any concurrent
    // caller that arrives mid-fetch is deduplicated immediately.
    const blobPromise = (async () => {
      let res;
      try {
        res = await fetch(`${API}/ai/tts-gemini`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ text, voice }),
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(timer);
        signal?.removeEventListener("abort", onOuter);
      }

      if (!res.ok) {
        const err = new Error(`Gemini TTS HTTP ${res.status}`);
        err.status = res.status;
        throw err;
      }

      return res.blob();
    })();

    _ttsInflight.set(cacheKey, blobPromise);

    try {
      const blob = await blobPromise;
      // Store blob — future replays create new URLs from this without fetching
      _ttsBlobCache.set(cacheKey, blob);
      _ttsEvictOldest();
      return URL.createObjectURL(blob);
    } finally {
      // Always clean up the in-flight entry, success or failure
      _ttsInflight.delete(cacheKey);
    }
  },
};

// Account-bound, read-only decision analysis and existing private history.
export const adversaryApi = {
  analyse: (body, scope, signal) => api.post("/ai/decision-critique", body,
    { expectedAuthScope: scope, signal, timeout: 60_000 }).then(r => r.data),
  list: (scope, signal) => api.get("/ai/sessions", { params: { app_type: "adversary" },
    expectedAuthScope: scope, signal }).then(r => r.data),
  create: (title, scope, signal) => api.post("/ai/sessions", { app_type: "adversary", title },
    { expectedAuthScope: scope, signal }).then(r => r.data),
  save: (id, messages, scope, signal) => api.post(`/ai/sessions/${encodeURIComponent(id)}/messages`,
    { messages }, { expectedAuthScope: scope, signal }).then(r => r.data),
  load: (id, scope, signal) => api.get(`/ai/chat/history/${encodeURIComponent(id)}`,
    { expectedAuthScope: scope, signal }).then(r => r.data),
  rename: (id, title, scope) => api.patch(`/ai/sessions/${encodeURIComponent(id)}`, { title },
    { expectedAuthScope: scope }).then(r => r.data),
  remove: (id, scope) => api.delete(`/ai/sessions/${encodeURIComponent(id)}`,
    { expectedAuthScope: scope }).then(r => r.data),
};

// Scoped review, follow-up and existing private history for War Room.
export const warRoomApi = {
  review: (situation, scope, signal) => api.post("/ai/war-room-review", { situation },
    { expectedAuthScope: scope, signal, timeout: 60_000 }).then(r => r.data),
  followup: (body, scope, signal) => api.post("/ai/war-room-followup", body,
    { expectedAuthScope: scope, signal, timeout: 60_000 }).then(r => r.data),
  list: (scope, signal) => api.get("/ai/sessions", { params: { app_type: "warroom" },
    expectedAuthScope: scope, signal }).then(r => r.data),
  create: (title, scope, signal) => api.post("/ai/sessions", { app_type: "warroom", title },
    { expectedAuthScope: scope, signal }).then(r => r.data),
  save: adversaryApi.save, load: adversaryApi.load, rename: adversaryApi.rename, remove: adversaryApi.remove,
};

// Conditional trajectory analysis, scoped follow-up and private history.
export const trajectoryApi = {
  review: (input, scope, signal) => api.post("/ai/trajectory-review", {input},
    { expectedAuthScope: scope, signal, timeout: 60_000 }).then(r => r.data),
  followup: (body, scope, signal) => api.post("/ai/trajectory-followup", body,
    { expectedAuthScope: scope, signal, timeout: 60_000 }).then(r => r.data),
  list: (scope, signal) => api.get("/ai/sessions", {params:{app_type:"deadreckoning"},
    expectedAuthScope:scope,signal}).then(r=>r.data),
  create: (title, scope, signal) => api.post("/ai/sessions",{app_type:"deadreckoning",title},
    {expectedAuthScope:scope,signal}).then(r=>r.data),
  save: adversaryApi.save, load: adversaryApi.load, rename: adversaryApi.rename, remove: adversaryApi.remove,
};

// ── Model Face-Off API ─────────────────────────────────────────────────────
export const faceOffApi = {
  run: (prompt, scope, signal) =>
    api.post("/ai/faceoff", { prompt }, { timeout: 60_000, expectedAuthScope: scope, signal }).then((r) => r.data),
};

// ── Cortex Persistent Memory API ──────────────────────────────────────────
export const memoryApi = {
  list: (scope,signal) => api.get('/memories',scope===undefined?{}:{expectedAuthScope:scope,signal}).then(r => r.data),
  create: (data) => api.post('/memories', data).then(r => r.data),
  update: (id, data) => api.put('/memories/' + id, data).then(r => r.data),
  remove: (id) => api.delete('/memories/' + id).then(r => r.data),

  /** Get memories most relevant to a user query (keyword-scored server-side) */
  relevant: (query, limit = 6, scope, signal) =>
    api.post('/memories/relevant', { query, limit }, scope===undefined?undefined:{expectedAuthScope:scope,signal}).then(r => r.data).catch(() => []),

  /** Alias for backward compatibility */
  getRelevant: (query, limit = 6) =>
    api.post('/memories/relevant', { query, limit }).then(r => r.data).catch(() => []),

  /** Fire-and-forget: extract and auto-save memorable facts after an AI response */
  extract: (user_message, assistant_response, scope) =>
    api.post('/memories/extract', { user_message, assistant_response }, scope===undefined?undefined:{expectedAuthScope:scope})
      .then(r => r.data)
      .catch(() => ({ extracted: [] })),
};

// ── Omniverse Cognitive Engines API (Mirror, Zero, Black Box) ─────────────
export const cognitiveApi = {
  simulateMirror: (data) => api.post("/ai/mirror", data).then((r) => r.data),
  collideZero: (data) => api.post("/ai/zero", data).then((r) => r.data),
  analyzeBlackBox: (data) => api.post("/ai/blackbox", data).then((r) => r.data),
  toolFollowup: (data) => api.post("/ai/tool/followup", data).then((r) => r.data),
};

