import React, { useState, useRef, useCallback, useEffect } from "react";
import { adversaryApi, getAuthToken } from "../lib/api";
import { critiqueText, historyResult } from "../lib/adversaryEvidence";
import { toast } from "sonner";
import ToolHistorySidebar from "../components/ToolHistorySidebar";
import { writeCrossToolContext, adversaryToWarRoom } from "../lib/crossToolBridge";

// ── Phase constants ────────────────────────────────────────────────────────
const PHASE = { IDLE: "idle", ATTACKING: "attacking", SURVIVING: "surviving", DONE: "done", PARTIAL: "partial", LOADING: "loading" };

// ── Streaming text display with blinking cursor ────────────────────────────
function StreamPanel({ text, color, label, icon, loading, placeholder }) {
  const bottomRef = useRef(null);
  useEffect(() => {
    if (text) bottomRef.current?.scrollIntoView?.({ behavior: "smooth", block: "nearest" });
  }, [text]);

  return (
    <div style={{
      flex: 1, minHeight: 0, display: "flex", flexDirection: "column",
      border: `1px solid ${loading ? color+"55" : color+"22"}`,
      borderRadius: 16,
      background: `linear-gradient(160deg, ${color}08 0%, rgba(0,0,0,0.4) 100%)`,
      overflow: "hidden",
      transition: "border-color 0.4s",
    }}>
      {/* Header */}
      <div style={{
        padding: "12px 18px", display: "flex", alignItems: "center", gap: 10,
        borderBottom: `1px solid ${color}18`,
        background: `${color}08`,
      }}>
        <i className={`fa-solid ${icon}`} style={{ color, fontSize: 13 }} />
        <span style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
          color: `${color}cc`, letterSpacing: "0.15em", textTransform: "uppercase",
        }}>
          {label}
        </span>
        {loading && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            {[0,1,2].map(i => (
              <div key={i} style={{
                width: 5, height: 5, borderRadius: "50%", background: color,
                animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
                opacity: 0.7,
              }} />
            ))}
          </div>
        )}
      </div>

      {/* Content */}
      <div style={{
        flex: 1, overflowY: "auto", padding: "18px 20px",
        fontFamily: "'Inter', sans-serif", fontSize: 13.5, lineHeight: 1.75,
        color: text ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.2)",
        whiteSpace: "pre-wrap", wordBreak: "word-wrap",
      }}>
        {text || (!loading && placeholder)}
        {loading && !text && (
          <span style={{ color: `${color}99`, fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
            Initialising...
          </span>
        )}
        {text && loading && (
          <span style={{
            display: "inline-block", width: 2, height: "1em",
            background: color, marginLeft: 2, verticalAlign: "middle",
            animation: "blink 0.8s step-end infinite",
          }} />
        )}
        <div ref={bottomRef} />
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────
export default function Adversary() {
  const [idea,        setIdea]        = useState("");
  const [phase,       setPhase]       = useState(PHASE.IDLE);
  const [attackText,  setAttackText]  = useState("");
  const [surviveText, setSurviveText] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [sessions,setSessions] = useState([]);
  const [activeSessionId,setActiveSessionId] = useState(null);
  const [sessionsLoading,setSessionsLoading] = useState(false);
  const [historyError,setHistoryError] = useState("");
  const [notice,setNotice] = useState("");
  const [saveStatus,setSaveStatus] = useState("");
  const [question,setQuestion] = useState("");
  const [thread,setThread] = useState([]);
  const [following,setFollowing] = useState(false);
  const [verified,setVerified] = useState(false);
  const mountedRef = useRef(false), scopeRef = useRef(getAuthToken()), active = useRef(null);
  const invalidate = () => { active.current?.abort(); active.current = null; };
  const begin = () => {
    if (active.current || !mountedRef.current || !scopeRef.current || scopeRef.current !== getAuthToken()) return null;
    const ctrl = new AbortController(), scope = scopeRef.current;
    active.current = ctrl;
    const current = () => mountedRef.current && scopeRef.current === scope && getAuthToken() === scope &&
      active.current === ctrl && !ctrl.signal.aborted;
    return {ctrl, scope, current};
  };
  const clearResult = () => {
    setAttackText(""); setSurviveText(""); setVerified(false); setThread([]); setQuestion("");
    setFollowing(false); setNotice(""); setSaveStatus(""); setActiveSessionId(null);
  };
  const reset = () => { invalidate(); clearResult(); setIdea(""); setPhase(PHASE.IDLE); };
  const loadSessions = useCallback(async (scope, signal) => {
    const valid = () => mountedRef.current && scopeRef.current === scope && getAuthToken() === scope && !signal?.aborted;
    if (!scope || !valid()) return;
    setSessionsLoading(true);setHistoryError("");
    try {
      const rows = await adversaryApi.list(scope,signal);
      if (!Array.isArray(rows)) throw Error("History unavailable");
      if (valid()) setSessions(rows.filter(r => r?.app_type === "adversary" && typeof r.session_id === "string"));
    } catch {
      if (valid()) {setSessions([]);setHistoryError("History unavailable; not confirmed empty.");}
    } finally { if (valid()) setSessionsLoading(false); }
  }, []);
  useEffect(() => {
    mountedRef.current = true;
    let listCtrl = new AbortController();
    loadSessions(scopeRef.current,listCtrl.signal);
    const auth = () => {
      const next = getAuthToken();
      if (scopeRef.current === next) return;
      listCtrl.abort(); invalidate(); scopeRef.current = next;
      clearResult(); setIdea(""); setPhase(PHASE.IDLE); setSessions([]); setSessionsLoading(false);setHistoryError(""); setSidebarOpen(false);
      listCtrl = new AbortController(); loadSessions(next,listCtrl.signal);
    };
    window.addEventListener("omniverse:auth-changed",auth);
    window.addEventListener("storage",auth);
    return () => {
      mountedRef.current=false; invalidate(); listCtrl.abort();
      window.removeEventListener("omniverse:auth-changed",auth);
      window.removeEventListener("storage",auth);
    };
  }, [loadSessions]);

  async function switchSession(id) {
    if (!sessions.some(s => s.session_id === id)) return;
    invalidate(); clearResult(); setIdea(""); setPhase(PHASE.LOADING); setActiveSessionId(id);
    const op = begin();
    if (!op) { setPhase(PHASE.IDLE); return; }
    try {
      const raw = await adversaryApi.load(id,op.scope,op.ctrl.signal);
      if (!op.current()) return;
      const row = historyResult(raw);
      if (!row) {setPhase(PHASE.IDLE);setNotice("No complete history available.");return;}
      setIdea(row.idea);setAttackText(row.attack);setSurviveText(row.survive);setVerified(row.verified);
      setPhase(row.verified ? PHASE.DONE : PHASE.PARTIAL);
      setNotice(row.verified ? "Saved AI analysis; not independently verified." : "Legacy or incomplete analysis; run again for a verified response format.");
    } catch { if(op.current()){setPhase(PHASE.IDLE);setNotice("Could not load history.");} }
    finally { if(op.current())active.current=null; }
  }
  async function renameSession(id,title) {
    const scope = scopeRef.current;
    if (!scope || scope !== getAuthToken() || !sessions.some(s=>s.session_id===id)) return;
    try { await adversaryApi.rename(id,title,scope); if (scopeRef.current===scope) await loadSessions(scope); }
    catch { if (mountedRef.current&&scopeRef.current===scope) toast.error("Rename not confirmed"); }
  }
  async function deleteSession(id) {
    const scope=scopeRef.current;
    if(!scope || scope!==getAuthToken() || !sessions.some(s=>s.session_id===id))return;
    try {
      const result=await adversaryApi.remove(id,scope);
      if(mountedRef.current&&scopeRef.current===scope&&getAuthToken()===scope){
        if(result?.ok!==true)throw Error("Deletion not confirmed");
        if(activeSessionId===id)reset();
        await loadSessions(scope);
      }
    }catch{if(mountedRef.current&&scopeRef.current===scope)toast.error("Deletion not confirmed");}
  }
  function cancel() {
    invalidate(); setPhase(PHASE.PARTIAL); setVerified(false);
    setNotice(phase===PHASE.LOADING?"History loading cancelled.":"Analysis cancelled locally; a provider may still finish its request.");
    setSaveStatus("");
  }
  async function run() {
    const trimmed=idea.trim();
    if(!trimmed || trimmed.length>5000 || phase!==PHASE.IDLE)return;
    const op=begin();if(!op)return;
    const {scope,ctrl,current}=op;
    clearResult();setPhase(PHASE.ATTACKING);
    let attack="",survival="";
    try {
      attack=critiqueText(await adversaryApi.analyse({idea:trimmed,phase:"critique"},scope,ctrl.signal),"critique");
      if(!current())return;
      if(!attack){setPhase(PHASE.PARTIAL);setNotice("Critique unavailable. No second phase requested.");return;}
      setAttackText(attack);setPhase(PHASE.SURVIVING);
      survival=critiqueText(await adversaryApi.analyse({idea:trimmed,phase:"survive",critique:attack},scope,ctrl.signal),"survive");
      if(!current())return;
      if(!survival){setPhase(PHASE.PARTIAL);setNotice("Critique received. Survival review unavailable; analysis incomplete.");return;}
      setSurviveText(survival);setVerified(true);setPhase(PHASE.DONE);
      setNotice("AI decision analysis, not verified evidence. Test the assumptions before acting.");
      setSaveStatus("Saving analysis…");
      try {
        const s=await adversaryApi.create(trimmed.slice(0,55),scope,ctrl.signal);
        if(!current())return;
        if(typeof s?.session_id!=="string"||s.app_type!=="adversary")throw Error("History unavailable");
        const id=s.session_id;setActiveSessionId(id);
        const messages=[
          {role:"user",content:trimmed,meta:{},created_at:new Date().toISOString()},
          {role:"assistant",content:attack,meta:{section:"attack",schema:1},created_at:new Date().toISOString()},
          {role:"assistant",content:survival,meta:{section:"survive",schema:1},created_at:new Date().toISOString()}
        ];
        const receipt=await adversaryApi.save(id,messages,scope,ctrl.signal);
        if(!current())return;
        if(receipt?.saved!==3)throw Error("Save receipt missing");
        const stored=historyResult(await adversaryApi.load(id,scope,ctrl.signal));
        if(!current())return;
        if(!stored?.verified||stored.idea!==trimmed||stored.attack!==attack||stored.survive!==survival)throw Error("Readback mismatch");
        setSaveStatus("History saved and read back.");await loadSessions(scope,ctrl.signal);
      } catch {if(current())setSaveStatus("History save unconfirmed; results remain visible.");}
    } catch {if(current()){setPhase(PHASE.PARTIAL);setNotice("Analysis unavailable or response could not be verified.");}}
    finally{if(current())active.current=null;}
  }
  async function followup() {
    const q=question.trim();if(!verified||!q||q.length>5000||following)return;
    const op=begin();if(!op)return;
    setFollowing(true);setQuestion("");
    const base=`Idea: ${idea}\nCritique: ${attackText}\nConditional strengths: ${surviveText}`;
    const prior=base.slice(0,8000)+thread.slice(-2).map(t=>`\n${t.q}: ${t.a}`).join("").slice(0,2000);
    try {
      const answer=critiqueText(await adversaryApi.analyse({idea:q,phase:"followup",critique:prior},op.scope,op.ctrl.signal),"followup");
      if(op.current()){
        if(answer)setThread(t=>[...t,{q,a:answer}]);
        else {setQuestion(q);setNotice("Follow-up unavailable; the original analysis remains visible.");}
      }
    }catch{if(op.current()){setQuestion(q);setNotice("Follow-up response could not be verified.");}}
    finally{if(op.current()){active.current=null;setFollowing(false);}}
  }
  const isRunning = [PHASE.ATTACKING,PHASE.SURVIVING,PHASE.LOADING].includes(phase);

  return (
    <div data-testid="adversary-app" style={{ height: "100%", display: "flex", flexDirection: "row", overflow: "hidden" }}>
      {/* ── History sidebar ───────────────────────────────────────────────── */}
      {sidebarOpen && (
        <ToolHistorySidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelect={(id) => { switchSession(id); setSidebarOpen(false); }}
          onNewRun={() => { reset(); setSidebarOpen(false); }}
          onRename={renameSession}
          onDelete={deleteSession}
          accentColor="#FF003C"
          loading={sessionsLoading}
          label="Adversary Runs"
        />
      )}

      {/* ── Main area ────────────────────────────────────────────────────── */}
      <div style={{
        flex: 1, minWidth: 0, display: "flex", flexDirection: "column",
        background: "radial-gradient(ellipse at top left, rgba(255,0,60,0.05) 0%, transparent 60%)",
        /* P17: clamp padding on small screens */
        padding: "clamp(12px, 3vw, 24px) clamp(12px, 3vw, 24px)",
        gap: 16, color: "#fff", overflow: "hidden",
      }}>
        <style>{`
          @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }
          @keyframes pulse { 0%,100%{transform:scale(1);opacity:0.7} 50%{transform:scale(1.4);opacity:1} }
          @keyframes fadeSlideUp { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
          .adversary-textarea::-webkit-scrollbar{width:4px}
          .adversary-textarea::-webkit-scrollbar-thumb{background:rgba(255,0,60,0.3);border-radius:4px}
        `}</style>

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-start", gap: 10 }}>
          {/* History toggle */}
          <button
            onClick={() => setSidebarOpen(v => !v)}
            title={sidebarOpen ? "Hide history" : "Show history"}
            style={{
              marginTop: 2, flexShrink: 0,
              width: 28, height: 28, borderRadius: 7, border: "none", cursor: "pointer",
              background: sidebarOpen ? "rgba(255,0,60,0.14)" : "rgba(255,255,255,0.06)",
              color: sidebarOpen ? "#FF003C" : "rgba(255,255,255,0.4)",
              display: "flex", alignItems: "center", justifyContent: "center",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            <i className="fa-solid fa-clock-rotate-left" style={{ fontSize: 12 }} />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
              color: "#FF003C99", letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 4,
            }}>
              // adversary protocol
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, letterSpacing: "-0.02em" }}>
                The Adversary
              </h1>
              <span style={{
                fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
                color: "rgba(255,255,255,0.3)", flexShrink: 0,
              }}>
                challenge assumptions, not facts
              </span>
            </div>
          </div>
        </div>

        {/* ── Input area — visible only when idle ───────────────────────────── */}
        {phase === PHASE.IDLE && (
          <div style={{ flexShrink: 0, animation: "fadeSlideUp 0.25s ease" }}>
            <textarea
              className="adversary-textarea"
              value={idea}
              onChange={e => setIdea(e.target.value)}
              placeholder="Describe your idea, startup, strategy, or plan. Be as specific as possible — the more detail you give, the more precise the attack."
              rows={5}
              maxLength={5000}
              aria-label="Idea to critique"
              style={{
                width: "100%", background: "rgba(255,0,60,0.04)",
                border: "1px solid rgba(255,0,60,0.2)", borderRadius: 12,
                color: "rgba(255,255,255,0.9)", fontFamily: "'Inter', sans-serif",
                fontSize: 14, lineHeight: 1.7, padding: "14px 18px",
                resize: "none", outline: "none", boxSizing: "border-box",
                transition: "border-color 0.2s",
              }}
              onFocus={e => { e.target.style.borderColor = "rgba(255,0,60,0.5)"; }}
              onBlur={e => { e.target.style.borderColor = "rgba(255,0,60,0.2)"; }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
              <button
                onClick={run}
                disabled={!idea.trim() || idea.trim().length>5000}
                style={{
                  padding: "11px 28px", borderRadius: 10, cursor: idea.trim() ? "pointer" : "not-allowed",
                  background: idea.trim()
                    ? "linear-gradient(135deg, #FF003C, #cc0030)"
                    : "rgba(255,0,60,0.08)",
                  border: "1px solid rgba(255,0,60,0.4)",
                  color: idea.trim() ? "#fff" : "rgba(255,0,60,0.3)",
                  fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
                  fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
                  boxShadow: idea.trim() ? "0 0 24px rgba(255,0,60,0.3)" : "none",
                  transition: "all 0.2s",
                }}
              >
                <i className="fa-solid fa-crosshairs" style={{ marginRight: 8 }} />
                Initiate Critique
              </button>
            </div>
          </div>
        )}

        {sidebarOpen && historyError && <div style={{fontSize:12,color:"#e7b879"}}>{historyError}</div>}
        {notice && <div role="status" style={{fontSize:12,color:"#e7b879"}}>{notice}</div>}
        {saveStatus && <div style={{fontSize:11,color:"#9ca3af"}}>{saveStatus}</div>}
        {/* ── Running / done — two panels ───────────────────────────────────── */}
        {phase !== PHASE.IDLE && (
          <div style={{
            flex: 1, minHeight: 0, display: "flex", flexDirection: "column", gap: 12,
            animation: "fadeSlideUp 0.3s ease",
          }}>
            {/* Idea recap + controls */}
            <div style={{
              display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
              padding: "8px 14px", borderRadius: 10,
              background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
            }}>
              <i className="fa-solid fa-bullseye" style={{ color: "#FF003C", fontSize: 11 }} />
              <span style={{
                flex: 1, fontFamily: "'Inter', sans-serif", fontSize: 12,
                color: "rgba(255,255,255,0.55)", overflow: "hidden",
                textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>
                {idea.length > 100 ? idea.slice(0, 100) + "…" : idea}
              </span>
              {isRunning ? (
                <button
                  onClick={cancel}
                  style={{
                    padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                    background: "rgba(255,0,60,0.1)", border: "1px solid rgba(255,0,60,0.3)",
                    color: "#FF003C", fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  Abort
                </button>
              ) : (
                <button
                  onClick={phase===PHASE.PARTIAL ? () => { invalidate(); clearResult();setPhase(PHASE.IDLE); } : reset}
                  style={{
                    padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                    background: "rgba(255,255,255,0.05)", border: "1px solid rgba(255,255,255,0.12)",
                    color: "rgba(255,255,255,0.5)", fontSize: 11,
                    fontFamily: "'JetBrains Mono', monospace",
                  }}
                >
                  New Idea
                </button>
              )}
            </div>

            {/* Phase status bar */}
            {isRunning && (
              <div style={{
                flexShrink: 0, padding: "6px 14px", borderRadius: 8,
                background: phase === PHASE.ATTACKING
                  ? "rgba(255,0,60,0.08)"
                  : "rgba(0,240,255,0.06)",
                border: `1px solid ${phase === PHASE.ATTACKING ? "rgba(255,0,60,0.2)" : "rgba(0,240,255,0.15)"}`,
                fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
                color: phase === PHASE.ATTACKING ? "#FF003C99" : "#00F0FFaa",
                letterSpacing: "0.12em",
              }}>
                {phase === PHASE.ATTACKING
                  ? "▶ CRITIQUE IN PROGRESS — examining assumptions…"
                  : phase===PHASE.LOADING ? "▶ LOADING SAVED ANALYSIS…" : "▶ REVIEWING CONDITIONAL STRENGTHS — checking remaining uncertainty…"}
              </div>
            )}

            {/* Attack panel */}
            <StreamPanel
              text={attackText}
              color="#FF003C"
              label="Critique"
              icon="fa-burst"
              loading={phase === PHASE.ATTACKING}
              placeholder="No completed critique available."
            />

            {/* Survive panel — only once attack has started */}
            {(phase === PHASE.SURVIVING || phase === PHASE.DONE || phase === PHASE.PARTIAL) && (
              <StreamPanel
                text={surviveText}
                color="#00F0FF"
                label="What Might Survive"
                icon="fa-shield-halved"
                loading={phase === PHASE.SURVIVING}
                placeholder="No completed survival review available."
              />
            )}

            {phase === PHASE.DONE && verified && (
              <section style={{flexShrink:0,maxHeight:"30%",overflowY:"auto",animation:"fadeSlideUp 0.3s ease"}}>
                <div style={{fontFamily:"monospace",fontSize:10,color:"#FF003C"}}>FOLLOW-UP · session only</div>
                {thread.map((t,i)=><div key={i} style={{fontSize:12,whiteSpace:"pre-wrap",padding:6}}><b>{t.q}</b><div>{t.a}</div></div>)}
                <div style={{display:"flex",gap:6}}>
                  <input aria-label="Follow-up question" value={question} disabled={following} maxLength={5000}
                    onChange={e=>setQuestion(e.target.value)} style={{flex:1,minWidth:0,background:"#ffffff09",color:"#fff",border:"1px solid #FF003C44",padding:8,borderRadius:6}}/>
                  <button disabled={following||saveStatus==="Saving analysis…"||!question.trim()} onClick={followup} style={{color:"#FF003C",padding:6}}>{following?"Analysing…":"Ask"}</button>
                </div>
              </section>
            )}

            {/* P11: Cross-tool — send to War Room */}
            {phase === PHASE.DONE && verified && surviveText && (
              <div style={{ display: "flex", justifyContent: "flex-end", flexShrink: 0 }}>
                <button
                  title="Send this analysis to War Room as context"
                  onClick={() => {
                    const ready=writeCrossToolContext({
                      from:    "adversary",
                      to:      "warroom",
                      label:   `Adversary: "${idea.slice(0, 60)}${idea.length > 60 ? "…" : ""}"`,
                      context: adversaryToWarRoom({ idea, attackText, surviveText }),
                    });
                    if(ready)toast.success("Context ready in this session — open War Room to review it.", { duration: 3000 });
                    else toast.error("Context not transferred.");
                  }}
                  style={{
                    padding: "6px 14px", borderRadius: 7, cursor: "pointer",
                    background: "rgba(245,158,11,0.08)", border: "1px solid rgba(245,158,11,0.22)",
                    color: "rgba(245,158,11,0.7)", fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 10, letterSpacing: "0.08em", transition: "all 0.15s",
                  }}
                  onMouseEnter={(e) => { e.currentTarget.style.color = "#F59E0B"; e.currentTarget.style.background = "rgba(245,158,11,0.14)"; }}
                  onMouseLeave={(e) => { e.currentTarget.style.color = "rgba(245,158,11,0.7)"; e.currentTarget.style.background = "rgba(245,158,11,0.08)"; }}
                >
                  <i className="fa-solid fa-arrow-right" style={{ marginRight: 5, fontSize: 8 }} />
                  Send to War Room
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
