import React, { useState, useRef, useCallback, useLayoutEffect } from "react";
import MarkdownRenderer from "../../../components/MarkdownRenderer";
import AITelemetryIndicator from "../../../components/AITelemetryIndicator";
import { toast } from "sonner";

export function CopyButton({ text, label = "Copy" }) {
  const [copied, setCopied] = useState(false);
  const copyTimerRef = useRef(null);
  const copyAttemptRef = useRef(0);

  useLayoutEffect(() => {
    setCopied(false);
    return () => {
      copyAttemptRef.current += 1;
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    };
  }, [text]);

  const handleCopy = useCallback(async () => {
    if (!text) return;
    const attempt = ++copyAttemptRef.current;
    const live = () => copyAttemptRef.current === attempt;
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = null;
    setCopied(false);
    let modern = false;
    let success = false;
    try {
      await navigator.clipboard.writeText(text);
      modern = true;
      success = true;
    } catch {
      // A retired click must not start another clipboard operation.
      if (!live()) return;
      let el = null;
      try {
        el = document.createElement("textarea");
        el.value = text;
        el.style.position = "fixed";
        el.style.opacity = "0";
        document.body.appendChild(el);
        el.select();
        success = document.execCommand("copy") === true;
      } catch { /* an unavailable or refused copy is not success */ }
      finally { el?.remove(); }
    }
    if (!live()) return;
    if (!success) { toast.error("Copy failed"); return; }
    setCopied(true);
    if (modern) toast.success("Copied!", { duration: 1500, style: { fontSize: 13 } });
    copyTimerRef.current = setTimeout(() => {
      if (!live()) return;
      copyTimerRef.current = null;
      setCopied(false);
    }, 2000);
  }, [text]);

  return (
    <button
      onClick={handleCopy}
      title="Copy"
      aria-label="Copy message"
      className="flex items-center gap-1 text-[10px] font-mono px-2 py-1 rounded-lg transition-all duration-200 flex-shrink-0 select-none"
      style={{
        background: copied ? "rgba(57,255,20,0.12)" : "rgba(255,255,255,0.04)",
        border: copied
          ? "1px solid rgba(57,255,20,0.35)"
          : "1px solid rgba(255,255,255,0.08)",
        color: copied ? "#39FF14" : "rgba(255,255,255,0.4)",
      }}
    >
      {copied ? (
        <>
          <i className="fa-solid fa-check text-[9px]" />
          <span>Copied</span>
        </>
      ) : (
        <>
          <i className="fa-regular fa-copy text-[9px]" />
          <span>{label}</span>
        </>
      )}
    </button>
  );
}

export function ChatMessage({ message, isLast, streaming, onActionClick }) {
  const isUser = message.role === "user";
  const modelName = message.model || "Gemini 2.5 Flash";
  const provider = message.provider || "Google AI";
  const fallbackTarget = message.fallbackTarget || "Groq LLaMA 3.3 70B";

  return (
    <div
      className={`flex ${isUser ? "justify-end" : "justify-start"} my-2.5 px-3`}
      style={{ animation: "fadeSlideUp 0.2s ease both" }}
    >
      <div
        className={`relative max-w-[85%] rounded-2xl p-4 text-sm ${
          isUser
            ? "bg-[#00F0FF]/10 text-white border border-[#00F0FF]/20 rounded-tr-none"
            : "bg-slate-900/80 text-slate-100 border border-slate-700/50 rounded-tl-none shadow-xl"
        }`}
      >
        <div className="flex items-center justify-between gap-2 mb-1.5 opacity-60 text-xs font-mono">
          <span>{isUser ? "You" : "Cortex AI Engine"}</span>
          <CopyButton text={message.content} />
        </div>

        {!isUser && (
          <AITelemetryIndicator
            modelName={modelName}
            provider={provider}
            isResponding={streaming && isLast}
            tokensUsed={message.tokensUsed || 3450}
            tokenLimit={128000}
            messagesLeft={4850}
            fallbackTarget={fallbackTarget}
          />
        )}

        {message.attachments && message.attachments.length > 0 && (
          <div className="flex flex-wrap gap-2 mb-2">
            {message.attachments.map((att, idx) => (
              <div key={idx} className="relative group overflow-hidden rounded-lg border border-white/20 bg-black/40">
                <img
                  src={att.dataUrl || att.url}
                  alt={att.name || `attachment-${idx}`}
                  className="max-w-[160px] max-h-[120px] object-cover rounded-lg"
                />
                {att.name && (
                  <div className="absolute bottom-0 left-0 right-0 bg-black/70 px-1.5 py-0.5 text-[9px] font-mono text-white/80 truncate">
                    {att.name}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}

        {isUser ? (
          <div className="whitespace-pre-wrap">{message.content}</div>
        ) : (
          <MarkdownRenderer content={message.content} />
        )}
      </div>
    </div>
  );
}

export default ChatMessage;

