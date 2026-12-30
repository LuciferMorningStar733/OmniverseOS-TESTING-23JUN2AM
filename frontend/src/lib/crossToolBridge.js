/**
 * crossToolBridge — P11 Cross-Tool AI Continuity
 *
 * Keeps explicitly transferred context in memory for the current account so an analysis
 * in one tool can seed the next tool with relevant conclusions.
 *
 * Schema:
 * {
 *   from:      "adversary" | "warroom" | "deadreckoning"
 *   to:        "warroom"  | "deadreckoning"
 *   label:     Human-readable description of what was transferred
 *   context:   Compact structured text (not a raw dump)
 *   ts:        ISO timestamp
 * }
 */

import { getAuthToken } from "./api";

const TTL_MS = 10 * 60 * 1000;
let pending = null;

export function writeCrossToolContext({ from, to, label, context }) {
  const scope = getAuthToken();
  if (!scope || typeof context !== "string" || context.length > 15000) return false;
  pending = { scope, from, to, label, context, ts: Date.now() };
  if (typeof window !== "undefined") window.dispatchEvent(new Event("omniverse:cross-tool-transfer"));
  return true;
}

export function readCrossToolContext(expectedTo) {
  if (!pending) return null;
  if (pending.scope !== getAuthToken() || Date.now() - pending.ts > TTL_MS) {
    pending = null;
    return null;
  }
  if (pending.to !== expectedTo) return null;
  const {from,to,label,context,ts} = pending;
  return {from,to,label,context,ts:new Date(ts).toISOString()};
}

export function clearCrossToolContext() { pending = null; }

if (typeof window !== "undefined") {
  window.addEventListener("omniverse:auth-changed", clearCrossToolContext);
  window.addEventListener("storage", () => {
    if (pending && pending.scope !== getAuthToken()) clearCrossToolContext();
  });
}

// ── Formatters — build compact structured context for each transfer ────────

export function adversaryToWarRoom({ idea, attackText, surviveText }) {
  const lines = [];
  lines.push("ADVERSARY ANALYSIS CONTEXT");
  lines.push("==========================");
  lines.push(`Original idea: ${idea.slice(0, 300)}${idea.length > 300 ? "…" : ""}`);
  if (surviveText) {
    lines.push("");
    lines.push("What survived the attack (conditional strengths, not verified facts):");
    lines.push(surviveText.slice(0, 600) + (surviveText.length > 600 ? "…" : ""));
  }
  if (attackText) {
    lines.push("");
    lines.push("Key attack points (assumptions and tradeoffs):");
    lines.push(attackText.slice(0, 600) + (attackText.length > 600 ? "…" : ""));
  }
  return lines.join("\n");
}

export function warRoomToDeadReckoning({ situation, agents }) {
  const lines = [];
  lines.push("WAR ROOM CONTEXT");
  lines.push("================");
  lines.push(`Situation analysed: ${situation.slice(0, 300)}${situation.length > 300 ? "…" : ""}`);
  lines.push("");
  lines.push("AI perspectives are unverified; missing responses are not agreement.");
  lines.push("Available role perspectives (with missing roles explicit):");
  agents.forEach((a) => {
    lines.push(`\n${a.name || a.id}:`);
    if (a.text) lines.push(a.text.slice(0, 300) + (a.text.length > 300 ? "…" : ""));
    else lines.push(`Unavailable (${a.status || "unknown"})`);
  });
  return lines.join("\n");
}
