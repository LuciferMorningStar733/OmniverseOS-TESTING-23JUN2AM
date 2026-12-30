import React, { useEffect, useRef, useState } from "react";
import { faceOffApi, getAuthToken } from "../lib/api";
import {normalizeFaceoff,summarizeFaceoff} from "../lib/faceoffEvidence";
import { toast } from "sonner";

const PROVIDERS = [
  { id: "gemini", label: "Gemini", color: "#00F0FF", icon: "fa-bolt" },
  { id: "deepseek", label: "DeepSeek", color: "#CF9EFF", icon: "fa-water" },
  { id: "groq", label: "Groq", color: "#39FF14", icon: "fa-microchip" },
  { id: "cerebras", label: "Cerebras", color: "#FFA000", icon: "fa-brain" },
];
const STATUS_TEXT={
  not_configured:"No provider configured",
  cooldown:"Provider temporarily unavailable",
  timeout:"Request timed out",
  failed:"Provider request failed",
  empty:"No usable answer returned",
  unverified:"No verified comparison response",
};

const EXAMPLE_PROMPTS = [
  { label: "⚡ Speed test", text: "In one sentence: what is the speed of light?" },
  { label: "🧠 Logic trap", text: "A rooster lays an egg on the peak of a roof. Which way does it roll?" },
  { label: "💻 Debug this", text: "Why does `0.1 + 0.2 !== 0.3` in JavaScript? How do you fix it?" },
  { label: "🔥 Controversial", text: "Is Python or JavaScript the better first programming language to learn? Give a direct verdict." },
  { label: "🌍 Factual", text: "How many bones does a human adult have, and which bone is the longest?" },
  { label: "🤯 Trick Q", text: "If you have a 3-gallon jug and a 5-gallon jug, how do you measure exactly 4 gallons?" },
];

function OverlapBadge({ score }) {
  if (score == null) return null;
  return (
    <span title="Shared vocabulary only, not factual or semantic agreement" style={{fontSize:9,fontFamily:"monospace",fontWeight:700,padding:"2px 5px",borderRadius:4,background:"#00F0FF18",border:"1px solid #00F0FF55",color:"#00F0FF"}}>
      WORD OVERLAP {Math.round(score*100)}%
    </span>
  );
}

function ProviderPanel({ info, result, loading, overlap, isFastest }) {
  const isEmpty = !result && !loading;
  const hasText = result?.status==="responded"||result?.status==="partial";
  const hasError = result && !hasText;
  const elapsed=result?.elapsed_ms;

  return (
    <div style={{
      flex: 1, minWidth: 0,
      background: "rgba(255,255,255,0.025)",
      border: `1px solid ${isFastest && hasText ? "#39FF14" : loading ? info.color + "66" : hasError ? "#FF003C44" : hasText ? info.color + "33" : "rgba(255,255,255,0.07)"}`,
      borderRadius: 12, display: "flex", flexDirection: "column", overflow: "hidden",
      transition: "border-color 0.3s",
      boxShadow: isFastest && hasText ? "0 0 18px rgba(57,255,20,0.15)" : loading ? `0 0 20px ${info.color}18` : "none",
    }}>
      <div style={{ padding: "9px 13px", borderBottom: "1px solid rgba(255,255,255,0.06)", display: "flex", alignItems: "center", gap: 7, background: `${info.color}08`, flexWrap: "wrap", rowGap: 4 }}>
        <i className={`fa-solid ${info.icon}`} style={{ color: info.color, fontSize: 11 }} />
        <span style={{ color: info.color, fontSize: 11, fontFamily: "monospace", fontWeight: 700 }}>{info.label}</span>
        <span style={{ fontSize: 9, color: "rgba(255,255,255,0.28)", fontFamily: "monospace" }}>{result?.requested_model ? "Requested: "+result.requested_model : "Configured provider"}</span>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 5, flexWrap: "wrap" }}>
          {isFastest && hasText && (
            <span style={{ fontSize: 9, fontFamily: "monospace", fontWeight: 700, padding: "2px 5px", borderRadius: 4, letterSpacing: 1, background: "rgba(57,255,20,0.15)", border: "1px solid rgba(57,255,20,0.5)", color: "#39FF14" }}>
              ⚡ QUICKEST RESPONSE
            </span>
          )}
          {elapsed != null && hasText && (
            <span style={{ fontSize: 9, fontFamily: "monospace", color: "rgba(255,255,255,0.35)", padding: "2px 5px", borderRadius: 4, background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.08)" }}>
              {(elapsed / 1000).toFixed(2)}s
            </span>
          )}
          {overlap != null && hasText && <OverlapBadge score={overlap} />}
          {loading && <span style={{ display: "flex", alignItems: "center", gap: 4, color: info.color, fontSize: 9, fontFamily: "monospace" }}><span className="animate-pulse">●</span> THINKING</span>}
          {hasError && <span style={{color:"#FF003C",fontSize:9,fontFamily:"monospace"}}>UNAVAILABLE</span>}
          {result?.status==="partial" && <span style={{color:"#FFA000",fontSize:9,fontFamily:"monospace"}}>PARTIAL ANSWER</span>}
        </div>
      </div>

      {hasText && (
        <div className="px-3 pt-2 text-[10px] text-slate-400 font-mono break-all">
          <div>Reported model: {result.reported_model||"Not supplied by provider"}</div>
          {result.reported_model&&result.reported_model!==result.requested_model&&<div>Provider returned a different model identifier.</div>}
          <div>Provider token counts: input {result.prompt_tokens??"unknown"} · output {result.output_tokens??"unknown"}</div>
          {result.status==="partial"&&<div>Non-standard stop: {result.finish_reason||"unknown"}; excluded from overlap and quickest response.</div>}
        </div>
      )}

      <div style={{ flex: 1, padding: 13, overflowY: "auto", minHeight: 100 }}>
        {isEmpty && (
          <div style={{ color: "rgba(255,255,255,0.18)", fontSize: 12, fontFamily: "monospace", textAlign: "center", marginTop: 28 }}>
            <i className="fa-solid fa-robot" style={{ fontSize: 22, marginBottom: 8, display: "block" }} />
            waiting for prompt…
          </div>
        )}
        {loading && !hasText && (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 8 }}>
            {[78, 58, 68, 42].map((w, i) => (
              <div key={i} style={{ height: 11, borderRadius: 6, width: `${w}%`, background: `linear-gradient(90deg,${info.color}22,${info.color}44,${info.color}22)`, backgroundSize: "200% 100%", animation: "shimmer 1.5s infinite" }} />
            ))}
          </div>
        )}
        {hasError && (
          <div style={{ color: "#FF003C", fontSize: 12, fontFamily: "monospace", padding: "8px 0" }}>
            <i className="fa-solid fa-triangle-exclamation" style={{ marginRight: 6 }} />
            {STATUS_TEXT[result.status]||"Response not verified"}
          </div>
        )}
        {hasText && <div style={{ fontSize: 13, color: "rgba(255,255,255,0.85)", lineHeight: 1.65 }}><pre style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",fontFamily:"inherit",margin:0}}>{result.text}</pre></div>}
      </div>
    </div>
  );
}

export default function ModelFaceOff() {
  const [prompt, setPrompt] = useState("");
  const [results, setResults] = useState({});
  const [loading, setLoading] = useState(false);
  const [ran, setRan] = useState(false);
  const [requestError,setRequestError]=useState("");
  const active=useRef(null),mounted=useRef(false),scope=useRef(getAuthToken());
  const cancel=()=>{
    active.current?.abort();
    active.current=null;setLoading(false);setRan(false);setResults({});
    setRequestError("Comparison cancelled locally; providers may still finish their requests.");
  };
  useEffect(()=>{
    mounted.current=true;
    const auth=()=>{
      const current=getAuthToken();
      if(scope.current!==current){
        active.current?.abort();active.current=null;scope.current=current;
        setPrompt("");setResults({});setLoading(false);setRan(false);setRequestError("");
      }
    };
    window.addEventListener("omniverse:auth-changed",auth);
    window.addEventListener("storage",auth);
    return ()=>{
      mounted.current=false;active.current?.abort();active.current=null;
      window.removeEventListener("omniverse:auth-changed",auth);
      window.removeEventListener("storage",auth);
    };
  },[]);
  async function runFaceOff(overridePrompt) {
    const p=(overridePrompt||prompt).trim();
    if(!p||p.length>4000){toast.error("Enter a prompt of up to 4000 characters");return;}
    if(active.current||!mounted.current||!scope.current||scope.current!==getAuthToken())return;
    const token=scope.current,controller=new AbortController();
    active.current=controller;
    const current=()=>mounted.current&&active.current===controller&&scope.current===token&&getAuthToken()===token&&!controller.signal.aborted;
    if(overridePrompt)setPrompt(overridePrompt);
    setLoading(true);setRan(true);setResults({});setRequestError("");
    try {
      const data=await faceOffApi.run(p,token,controller.signal);
      if(!current())return;
      const normalized=normalizeFaceoff(data);
      setResults(normalized);
      const counts=summarizeFaceoff(normalized);
      if(!counts.responded&&!counts.partial)toast.error("No provider returned a usable answer");
      else if(counts.unavailable||counts.partial)toast.warning("Some providers did not return a complete comparison");
      else toast.success("All four providers responded");
    }catch{
      if(current()){
        setResults(Object.fromEntries(PROVIDERS.map(p=>[p.id,{status:"unverified"}])));
        setRequestError("Comparison response could not be verified. Try again.");
      }
    }finally{
      if(current()){active.current=null;setLoading(false);}
    }
  }
  function handleKey(e){if(e.key==="Enter"&&(e.metaKey||e.ctrlKey)){e.preventDefault();runFaceOff();}}
  const summary=summarizeFaceoff(results);
  const fastestProvider=summary.fastest;

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", background: "radial-gradient(ellipse at 10% 0%, rgba(0,240,255,0.04) 0%, transparent 60%)", padding: "14px 16px", gap: 11, fontFamily: "sans-serif" }}>
      <style>{`@keyframes shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}} @media(max-width:540px){.faceoff-grid{grid-template-columns:1fr !important;grid-template-rows:none !important;overflow-y:auto}.faceoff-grid > div{min-height:220px}}`}</style>

      {/* Header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexShrink: 0 }}>
        <div style={{ width: 30, height: 30, borderRadius: 8, background: "rgba(0,240,255,0.12)", border: "1px solid rgba(0,240,255,0.3)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <i className="fa-solid fa-bolt-lightning" style={{ color: "#00F0FF", fontSize: 13 }} />
        </div>
        <div>
          <div style={{ color: "#E2E8F0", fontWeight: 700, fontSize: 14, letterSpacing: 0.5 }}>Model Face-Off</div>
          <div style={{ color: "rgba(255,255,255,0.4)", fontSize: 10 }}>One prompt · Four configured providers · Side by side</div>
        </div>
      </div>

      {/* Prompt input */}
      <div style={{ borderRadius: 10, border: "1px solid rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.03)", overflow: "hidden", flexShrink: 0 }}>
        <textarea
          aria-label="Comparison prompt" maxLength={4000} value={prompt}
          onChange={e => setPrompt(e.target.value)}
          onKeyDown={handleKey}
          disabled={loading}
          placeholder={"Compare a question across four configured providers…\nDo not include confidential information."}
          rows={2}
          style={{ width: "100%", boxSizing: "border-box", background: "transparent", border: "none", outline: "none", color: "#E2E8F0", fontSize: 13, lineHeight: 1.6, padding: "10px 13px", resize: "none", fontFamily: "inherit" }}
        />
        <div style={{ padding: "6px 10px", borderTop: "1px solid rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span style={{ color: "rgba(255,255,255,0.22)", fontSize: 10, fontFamily: "monospace" }}>⌘↵ · {prompt.length}/4000</span>
          <button onClick={() => runFaceOff()} disabled={loading || !prompt.trim() || !scope.current} style={{ background: loading ? "rgba(0,240,255,0.06)" : "rgba(0,240,255,0.14)", border: "1px solid rgba(0,240,255,0.35)", color: loading ? "rgba(0,240,255,0.45)" : "#00F0FF", borderRadius: 7, padding: "5px 14px", fontSize: 11, fontFamily: "monospace", fontWeight: 700, cursor: loading ? "not-allowed" : "pointer", display: "flex", alignItems: "center", gap: 5, transition: "all 0.2s", letterSpacing: 0.5 }}>
            {loading ? <><i className="fa-solid fa-circle-notch fa-spin" style={{ fontSize: 10 }} /> RUNNING…</> : <><i className="fa-solid fa-bolt-lightning" style={{ fontSize: 10 }} /> RUN FACE-OFF</>}
          </button>
        </div>
      </div>

      <div className="text-[10px] text-slate-400 font-mono">Your prompt is sent once to each available configured provider, without fallback. Their answers and timing are not independent proof of correctness.</div>
      {loading&&<button onClick={cancel} className="self-start text-xs text-cyan-400 underline">Cancel comparison</button>}
      {requestError&&<div role="alert" className="text-xs text-amber-300">{requestError}</div>}
      {/* Example prompt chips */}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, flexShrink: 0 }}>
        {EXAMPLE_PROMPTS.map(ex => (
          <button
            key={ex.label}
            onClick={() => runFaceOff(ex.text)}
            disabled={loading || !scope.current}
            style={{ fontSize: 10, fontFamily: "monospace", padding: "4px 10px", borderRadius: 20, border: "1px solid rgba(255,255,255,0.12)", background: "rgba(255,255,255,0.04)", color: "rgba(255,255,255,0.6)", cursor: loading ? "not-allowed" : "pointer", transition: "all 0.15s", whiteSpace: "nowrap", opacity: loading ? 0.4 : 1 }}
            onMouseEnter={e => { if (!loading) { e.target.style.background = "rgba(0,240,255,0.08)"; e.target.style.borderColor = "rgba(0,240,255,0.3)"; e.target.style.color = "#00F0FF"; }}}
            onMouseLeave={e => { e.target.style.background = "rgba(255,255,255,0.04)"; e.target.style.borderColor = "rgba(255,255,255,0.12)"; e.target.style.color = "rgba(255,255,255,0.6)"; }}
          >
            {ex.label}
          </button>
        ))}
      </div>

      {/* Panel grid */}
      <div className="faceoff-grid" style={{ flex: 1, display: "grid", gridTemplateColumns: "1fr 1fr", gridTemplateRows: "1fr 1fr", gap: 9, minHeight: 0 }}>
        {PROVIDERS.map(info => (
          <ProviderPanel
            key={info.id}
            info={info}
            result={results[info.id] || null}
            loading={loading}
            overlap={summary.overlap[info.id]}
            isFastest={fastestProvider === info.id}
          />
        ))}
      </div>

      {/* Legend: evidence, not a leaderboard of correctness */}
      {ran && !loading && (
        <div role="status" style={{flexShrink:0,display:"flex",flexWrap:"wrap",gap:7,alignItems:"center",padding:"5px 11px",borderRadius:6,background:"rgba(255,255,255,0.02)",border:"1px solid rgba(255,255,255,0.05)",fontSize:10,fontFamily:"monospace",color:"rgba(255,255,255,0.55)"}}>
          <span>{summary.responded}/4 full responses · {summary.partial} partial · {4-summary.responded-summary.partial} unavailable</span>
          <span>Word overlap measures shared vocabulary, not factual agreement.</span>
          {fastestProvider&&<span>⚡ {PROVIDERS.find(p=>p.id===fastestProvider)?.label} quickest observed response ({(results[fastestProvider].elapsed_ms/1000).toFixed(2)}s, includes network)</span>}
        </div>
      )}
    </div>
  );
}
