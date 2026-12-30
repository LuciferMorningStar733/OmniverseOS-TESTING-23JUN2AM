import React, { useState, useRef, useCallback, useEffect } from "react";
import { warRoomApi, getAuthToken } from "../lib/api";
import { ROLE_IDS as AGENT_ORDER, normalizeWarRoom, normalizeWarFollowup, savedWarRoom, availablePerspectives } from "../lib/warRoomEvidence";
import { toast } from "sonner";
import ToolHistorySidebar from "../components/ToolHistorySidebar";
import { readCrossToolContext, clearCrossToolContext, writeCrossToolContext, warRoomToDeadReckoning } from "../lib/crossToolBridge";

// ── Agent colour palette ───────────────────────────────────────────────────
const AGENT_META = {
  investor:   { icon: "fa-chart-line",           accent: "#F59E0B", name: "The Investor",        role: "Capital & returns" },
  customer:   { icon: "fa-user",                 accent: "#39FF14", name: "The Customer",         role: "Real-world use"    },
  competitor: { icon: "fa-flag",                 accent: "#FF003C", name: "The Competitor",       role: "Alternatives & tradeoffs"    },
  critic:     { icon: "fa-triangle-exclamation", accent: "#A855F7", name: "The Internal Critic",  role: "Internal flaws"    },
  journalist: { icon: "fa-newspaper",            accent: "#60A5FA", name: "The Journalist",       role: "Public narrative"  },
};

const STATUS_LABELS={unavailable:"Perspective unavailable",timeout:"Perspective timed out",failed:"Provider request failed",invalid:"Response format unverified",duplicate:"Duplicate response, not an independent perspective",legacy:"Legacy response; not verified"};

// ── Typing animation — reveals text char-by-char when it first appears ─────
// P16: skip char-by-char for long texts (>300 chars) to prevent UI lag on
//      large agent responses. Render instantly; no perceptible quality loss.
const ANIM_THRESHOLD = 300;

function AnimatedText({ text, color }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    let frame=0, count=0, stopped=false;
    const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    if (text.length > ANIM_THRESHOLD || reduce || typeof requestAnimationFrame!=="function") {
      setShown(text.length);
      return;
    }
    setShown(0);
    const tick=()=>{
      if(stopped)return;
      count=Math.min(text.length,count+5);
      setShown(count);
      if(count<text.length)frame=requestAnimationFrame(tick);
    };
    if(text.length)frame=requestAnimationFrame(tick);
    return ()=>{stopped=true;if(frame)cancelAnimationFrame(frame);};
  }, [text]);

  const displayText = text.slice(0, shown);
  const cursor = shown < text.length;

  return (
    <span style={{ color: "rgba(255,255,255,0.88)", lineHeight: 1.7, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
      {displayText}
      {cursor && (
        <span style={{
          display: "inline-block", width: 2, height: "1em",
          background: color, marginLeft: 1, verticalAlign: "middle",
          animation: "blink 0.7s step-end infinite",
        }} />
      )}
    </span>
  );
}

// ── Individual agent card ──────────────────────────────────────────────────
function AgentCard({ agent, loading, revealed }) {
  const meta  = AGENT_META[agent.id] || { icon: "fa-robot", accent: "#00F0FF", name: agent.id, role: "" };
  const color = meta.accent;

  return (
    <div style={{
      background: loading
        ? `radial-gradient(ellipse at top, ${color}12 0%, rgba(0,0,0,0.5) 100%)`
        : agent.text
        ? `radial-gradient(ellipse at top, ${color}09 0%, rgba(0,0,0,0.5) 100%)`
        : "rgba(0,0,0,0.35)",
      border: `1px solid ${loading ? color + "44" : color + "1a"}`,
      borderRadius: 14,
      padding: "16px 18px",
      display: "flex",
      flexDirection: "column",
      gap: 10,
      transition: "border-color 0.4s, background 0.4s",
      animation: revealed ? "popIn 0.4s cubic-bezier(0.34,1.56,0.64,1) both" : "none",
    }}>
      {/* Agent header */}
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        <div style={{
          width: 32, height: 32, borderRadius: 8,
          background: `${color}18`, border: `1px solid ${color}30`,
          display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0,
        }}>
          <i className={`fa-solid ${meta.icon}`} style={{ color, fontSize: 13 }} />
        </div>
        <div>
          <div style={{ fontWeight: 700, fontSize: 13, color: "#fff" }}>{meta.name || agent.name}</div>
          <div style={{ fontSize: 10, fontFamily: "'JetBrains Mono', monospace", color: `${color}99`, marginTop: 1 }}>
            {meta.role || agent.role}
          </div>
        </div>
        {loading && (
          <div style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            {[0,1,2].map(i => (
              <div key={i} style={{
                width: 5, height: 5, borderRadius: "50%", background: color,
                animation: `pulse 1.2s ease-in-out ${i * 0.2}s infinite`,
              }} />
            ))}
          </div>
        )}
      </div>

      {/* Response — P16: max-height cap prevents massive cards on long responses */}
      <div style={{
        fontSize: 13, lineHeight: 1.7,
        color: agent.text ? "rgba(255,255,255,0.88)" : "rgba(255,255,255,0.2)",
        minHeight: 60,
        maxHeight: 320,
        overflowY: agent.text && agent.text.length > 400 ? "auto" : "visible",
        borderTop: `1px solid ${color}12`, paddingTop: 10,
        fontStyle: !agent.text&&!loading ? "italic" : "normal",
      }}>
        {agent.status==="legacy" && <div style={{fontSize:10,color:"#F59E0B",marginBottom:5}}>{STATUS_LABELS.legacy}</div>}
        {agent.text ? (
          <AnimatedText text={agent.text} color={color} />
        ) : loading ? (
          <span style={{ color: `${color}55`, fontFamily: "'JetBrains Mono', monospace", fontSize: 11 }}>
            Formulating response…
          </span>
        ) : <span style={{color:"#FF003C99"}}>{STATUS_LABELS[agent.status]||"No response verified"}</span>}
      </div>
    </div>
  );
}

// ── Main component ─────────────────────────────────────────────────────────
export default function WarRoom() {
  const [situation,   setSituation]   = useState("");
  const [loading,     setLoading]     = useState(false);
  const [agents,      setAgents]      = useState([]);
  const [revealed,    setRevealed]    = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [crossImport, setCrossImport] = useState(null); // P11
  const [sessions,setSessions]=useState([]);
  const [activeSessionId,setActiveSessionId]=useState(null);
  const [sessionsLoading,setSessionsLoading]=useState(false);
  const [historyError,setHistoryError]=useState("");
  const [notice,setNotice]=useState("");
  const [saveStatus,setSaveStatus]=useState("");
  const [verified,setVerified]=useState(false);
  const [question,setQuestion]=useState("");
  const [thread,setThread]=useState([]);
  const [following,setFollowing]=useState(false);
  const mounted=useRef(false),scopeRef=useRef(getAuthToken()),active=useRef(null);
  const invalidate=()=>{active.current?.abort();active.current=null;};
  const clearResult=()=>{
    setAgents([]);setRevealed(false);setVerified(false);setActiveSessionId(null);
    setNotice("");setSaveStatus("");setThread([]);setQuestion("");setFollowing(false);
  };
  const reset=()=>{invalidate();clearResult();setLoading(false);setSituation("");};
  const begin=()=>{
    const scope=scopeRef.current;
    if(active.current||!mounted.current||!scope||scope!==getAuthToken())return null;
    const ctrl=new AbortController();active.current=ctrl;
    const current=()=>mounted.current&&active.current===ctrl&&!ctrl.signal.aborted&&scope===scopeRef.current&&scope===getAuthToken();
    return {scope,ctrl,current};
  };
  const refreshHistory=useCallback(async(scope,signal)=>{
    const valid=()=>mounted.current&&scope===scopeRef.current&&scope===getAuthToken()&&!signal?.aborted;
    if(!scope||!valid())return;
    setSessionsLoading(true);setHistoryError("");
    try{
      const rows=await warRoomApi.list(scope,signal);
      if(!Array.isArray(rows))throw Error("History unavailable");
      if(valid())setSessions(rows.filter(r=>r?.app_type==="warroom"&&typeof r.session_id==="string"));
    }catch{if(valid()){setSessions([]);setHistoryError("History unavailable; not confirmed empty.");}}
    finally{if(valid())setSessionsLoading(false);}
  },[]);
  useEffect(()=>{
    mounted.current=true;
    let listCtrl=new AbortController();
    refreshHistory(scopeRef.current,listCtrl.signal);
    setCrossImport(readCrossToolContext("warroom"));
    const auth=()=>{
      const scope=getAuthToken();
      if(scopeRef.current===scope)return;
      listCtrl.abort();invalidate();scopeRef.current=scope;
      clearResult();setSituation("");setLoading(false);setSessions([]);setSessionsLoading(false);
      setHistoryError("");setSidebarOpen(false);setCrossImport(null);
      listCtrl=new AbortController();refreshHistory(scope,listCtrl.signal);
    };
    window.addEventListener("omniverse:auth-changed",auth);
    window.addEventListener("storage",auth);
    return ()=>{
      mounted.current=false;invalidate();listCtrl.abort();
      window.removeEventListener("omniverse:auth-changed",auth);
      window.removeEventListener("storage",auth);
    };
  },[refreshHistory]);

  async function switchSession(id){
    if(!sessions.some(s=>s.session_id===id))return;
    invalidate();clearResult();setSituation("");setActiveSessionId(id);setLoading(true);
    const op=begin();if(!op){setLoading(false);return;}
    try{
      const result=savedWarRoom(await warRoomApi.load(id,op.scope,op.ctrl.signal));
      if(!op.current())return;
      if(!result){setNotice("No review available in this saved run.");return;}
      setSituation(result.situation);setAgents(result.agents);setVerified(result.verified);setRevealed(true);
      setNotice(result.verified?"Saved AI review; not independently verified.":"Legacy review; rerun to verify the response format.");
    }catch{if(op.current())setNotice("Saved review could not be verified.");}
    finally{if(op.current()){active.current=null;setLoading(false);}}
  }
  async function renameSession(id,title){
    const scope=scopeRef.current;
    if(!scope||scope!==getAuthToken()||!sessions.some(s=>s.session_id===id))return;
    try{await warRoomApi.rename(id,title,scope);await refreshHistory(scope);}
    catch{if(mounted.current&&scope===scopeRef.current)toast.error("Rename not confirmed");}
  }
  async function deleteSession(id){
    const scope=scopeRef.current;
    if(!scope||scope!==getAuthToken()||!sessions.some(s=>s.session_id===id))return;
    try{
      const result=await warRoomApi.remove(id,scope);
      if(!mounted.current||scope!==scopeRef.current||scope!==getAuthToken())return;
      if(result?.ok!==true)throw Error("Deletion not confirmed");
      if(activeSessionId===id)reset();
      await refreshHistory(scope);
    }catch{if(mounted.current&&scope===scopeRef.current)toast.error("Deletion not confirmed");}
  }
  function cancel(){invalidate();setLoading(false);setFollowing(false);setNotice("Cancelled locally; provider requests may still finish.");}
  async function convene(){
    const trimmed=situation.trim();
    if(!trimmed||trimmed.length>5000||loading||agents.length)return;
    const op=begin();if(!op)return;
    clearResult();setLoading(true);setCrossImport(null);
    const {scope,ctrl,current}=op;
    try{
      const data=await warRoomApi.review(trimmed,scope,ctrl.signal);
      if(!current())return;
      const rows=normalizeWarRoom(data);
      setAgents(rows);setRevealed(true);setVerified(true);setLoading(false);
      const n=availablePerspectives(rows).length;
      setNotice(n===5?"AI perspectives, not independent evidence or consensus.":n===0?"No perspective returned; no review saved.":"Partial review; missing perspectives are not evidence of agreement.");
      if(!n)return;
      setSaveStatus("Saving review…");
      try{
        const sess=await warRoomApi.create(trimmed.slice(0,55),scope,ctrl.signal);
        if(!current())return;
        if(typeof sess?.session_id!=="string"||sess.app_type!=="warroom")throw Error("History unavailable");
        const id=sess.session_id;setActiveSessionId(id);
        const ts=new Date().toISOString();
        const messages=[{role:"user",content:trimmed,meta:{},created_at:ts},...rows.map(a=>({
          role:"assistant",content:a.text??"",meta:{agentId:a.id,name:AGENT_META[a.id].name,agentRole:AGENT_META[a.id].role,schema:1,status:a.status},created_at:ts,
        }))];
        const receipt=await warRoomApi.save(id,messages,scope,ctrl.signal);
        if(!current())return;
        if(receipt?.saved!==6)throw Error("Receipt missing");
        const saved=savedWarRoom(await warRoomApi.load(id,scope,ctrl.signal));
        if(!current())return;
        if(!saved?.verified||saved.situation!==trimmed||JSON.stringify(saved.agents)!==JSON.stringify(rows))throw Error("Readback mismatch");
        setSaveStatus("History saved and read back.");await refreshHistory(scope,ctrl.signal);
      }catch{if(current())setSaveStatus("History save unconfirmed; review remains visible.");}
    }catch{if(current())setNotice("Review unavailable or response format could not be verified.");}
    finally{if(current()){active.current=null;setLoading(false);}}
  }
  function loadTransfer(){
    const item=readCrossToolContext("warroom");
    if(!item||item.context!==crossImport?.context||item.context.length>5000){setCrossImport(null);setNotice("Transferred context expired or is unavailable.");return;}
    setSituation(item.context);clearCrossToolContext();setCrossImport(null);
  }
  const perspectives=availablePerspectives(agents);
  async function followup(){
    const q=question.trim();
    if(!verified||!perspectives.length||!q||q.length>2000||following)return;
    const op=begin();if(!op)return;
    setFollowing(true);
    try{
      const result=normalizeWarFollowup(await warRoomApi.followup({situation,question:q,perspectives,previous:thread.slice(-2)},op.scope,op.ctrl.signal));
      if(!op.current())return;
      if(result.status==="analysis"){setThread(t=>[...t,{question:q,answer:result.text}]);setQuestion("");}
      else{setQuestion(q);setNotice("Follow-up unavailable; the original perspectives remain visible.");}
    }catch{if(op.current()){setQuestion(q);setNotice("Follow-up response could not be verified.");}}
    finally{if(op.current()){active.current=null;setFollowing(false);}}
  }

  return (
    <div data-testid="warroom-app" style={{ height: "100%", display: "flex", flexDirection: "row", overflow: "hidden" }}>
      {/* ── History sidebar ─────────────────────────────────────────────── */}
      {sidebarOpen && (
        <ToolHistorySidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelect={(id) => { switchSession(id); setSidebarOpen(false); }}
          onNewRun={() => { reset(); setSidebarOpen(false); }}
          onRename={renameSession}
          onDelete={deleteSession}
          accentColor="#F59E0B"
          loading={sessionsLoading}
          label="War Room Runs"
        />
      )}

      {/* ── Main area ───────────────────────────────────────────────────── */}
      <div style={{
        flex: 1, minWidth: 0, display: "flex", flexDirection: "column",
        background: "radial-gradient(ellipse at top right, rgba(245,158,11,0.05) 0%, transparent 60%)",
        /* P16: clamp padding on small screens */
        padding: "clamp(12px, 3vw, 24px) clamp(12px, 3vw, 24px)",
        gap: 16, color: "#fff", overflowY: "auto",
      }}>
        <style>{`
          @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }
          @keyframes pulse { 0%,100%{transform:scale(1);opacity:0.6} 50%{transform:scale(1.5);opacity:1} }
          @keyframes popIn { from{opacity:0;transform:scale(0.92) translateY(8px)} to{opacity:1;transform:scale(1) translateY(0)} }
          @keyframes fadeSlideUp { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
          .warroom-textarea::-webkit-scrollbar{width:4px}
          .warroom-textarea::-webkit-scrollbar-thumb{background:rgba(245,158,11,0.3);border-radius:4px}
        `}</style>

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-start", gap: 10 }}>
          <button
            onClick={() => setSidebarOpen(v => !v)}
            title={sidebarOpen ? "Hide history" : "Show history"}
            style={{
              marginTop: 2, flexShrink: 0,
              width: 28, height: 28, borderRadius: 7, border: "none", cursor: "pointer",
              background: sidebarOpen ? "rgba(245,158,11,0.14)" : "rgba(255,255,255,0.06)",
              color: sidebarOpen ? "#F59E0B" : "rgba(255,255,255,0.4)",
              display: "flex", alignItems: "center", justifyContent: "center",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            <i className="fa-solid fa-clock-rotate-left" style={{ fontSize: 12 }} />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
              color: "#F59E0B99", letterSpacing: "0.2em", textTransform: "uppercase", marginBottom: 4,
            }}>
              // situational war room
            </div>
            <div style={{ display: "flex", alignItems: "baseline", gap: 12 }}>
              <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0, letterSpacing: "-0.02em" }}>
                The War Room
              </h1>
              <span style={{
                fontSize: 11, fontFamily: "'JetBrains Mono', monospace",
                color: "rgba(255,255,255,0.3)", flexShrink: 0,
              }}>
                five analytical perspectives
              </span>
            </div>
          </div>
        </div>

        {/* P11: Cross-tool import banner from Adversary */}
        {crossImport && agents.length === 0 && !loading && (
          <div style={{
            flexShrink: 0, padding: "10px 14px", borderRadius: 10,
            background: "rgba(245,158,11,0.07)", border: "1px solid rgba(245,158,11,0.25)",
            display: "flex", alignItems: "center", gap: 10, animation: "fadeSlideUp 0.3s ease",
          }}>
            <i className="fa-solid fa-arrow-right-to-bracket" style={{ color: "#F59E0B", fontSize: 11 }} />
            <span style={{ flex: 1, fontSize: 12, color: "rgba(255,255,255,0.65)", fontFamily: "'Inter', sans-serif" }}>
              Context available from <strong style={{ color: "#F59E0B" }}>The Adversary</strong>: {crossImport.label}
            </span>
            <button
              onClick={loadTransfer}
              style={{
                padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                background: "rgba(245,158,11,0.14)", border: "1px solid rgba(245,158,11,0.3)",
                color: "#F59E0B", fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
              }}
            >Load</button>
            <button
              onClick={() => { clearCrossToolContext(); setCrossImport(null); }}
              style={{
                width: 22, height: 22, borderRadius: 5, cursor: "pointer",
                background: "transparent", border: "none",
                color: "rgba(255,255,255,0.25)", fontSize: 12, display: "flex", alignItems: "center", justifyContent: "center",
              }}
            >×</button>
          </div>
        )}

        {/* ── Input form ───────────────────────────────────────────────────── */}
        {!loading && agents.length === 0 && (
          <div style={{ flexShrink: 0, animation: "fadeSlideUp 0.25s ease" }}>
            <textarea
              className="warroom-textarea"
              value={situation}
              onChange={e => setSituation(e.target.value)}
              placeholder="Describe the situation, idea, decision, or plan you want the War Room to react to. The more specific you are, the more useful each perspective becomes."
              rows={5}
              maxLength={5000}
              aria-label="Situation to review"
              style={{
                width: "100%", background: "rgba(245,158,11,0.04)",
                border: "1px solid rgba(245,158,11,0.2)", borderRadius: 12,
                color: "rgba(255,255,255,0.9)", fontFamily: "'Inter', sans-serif",
                fontSize: 14, lineHeight: 1.7, padding: "14px 18px",
                resize: "none", outline: "none", boxSizing: "border-box",
                transition: "border-color 0.2s",
              }}
              onFocus={e => { e.target.style.borderColor = "rgba(245,158,11,0.5)"; }}
              onBlur={e => { e.target.style.borderColor = "rgba(245,158,11,0.2)"; }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
              <button
                onClick={convene}
                disabled={!situation.trim() || situation.trim().length>5000}
                style={{
                  padding: "11px 28px", borderRadius: 10,
                  cursor: situation.trim() ? "pointer" : "not-allowed",
                  background: situation.trim()
                    ? "linear-gradient(135deg, #F59E0B, #d97706)"
                    : "rgba(245,158,11,0.08)",
                  border: "1px solid rgba(245,158,11,0.4)",
                  color: situation.trim() ? "#fff" : "rgba(245,158,11,0.3)",
                  fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
                  fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
                  boxShadow: situation.trim() ? "0 0 24px rgba(245,158,11,0.3)" : "none",
                  transition: "all 0.2s",
                }}
              >
                <i className="fa-solid fa-chess-king" style={{ marginRight: 8 }} />
                Convene
              </button>
            </div>
          </div>
        )}

        {sidebarOpen && historyError && <div style={{fontSize:12,color:"#F59E0B"}}>{historyError}</div>}
        {notice && <div role="status" style={{fontSize:12,color:"#e7b879"}}>{notice}</div>}
        {saveStatus && <div style={{fontSize:11,color:"#9ca3af"}}>{saveStatus}</div>}
        {verified && agents.length>0 && <div data-testid="warroom-response-count" style={{fontFamily:"monospace",fontSize:11,color:"#F59E0B"}}>{`${perspectives.length}/5 role responses · ${5-perspectives.length} unavailable`}</div>}
        {/* ── Situation recap + reset ─────────────────────────────────────── */}
        {(loading || agents.length > 0) && (
          <div style={{
            display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
            padding: "8px 14px", borderRadius: 10,
            background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
          }}>
            <i className="fa-solid fa-chess-king" style={{ color: "#F59E0B", fontSize: 11 }} />
            <span style={{
              flex: 1, fontFamily: "'Inter', sans-serif", fontSize: 12,
              color: "rgba(255,255,255,0.45)", overflow: "hidden",
              textOverflow: "ellipsis", whiteSpace: "nowrap",
            }}>
              {situation.length > 110 ? situation.slice(0, 110) + "…" : situation}
            </span>
            {loading && <button onClick={cancel} style={{color:"#F59E0B",padding:"5px 10px",border:"1px solid #F59E0B55",borderRadius:6}}>Cancel review</button>}
            {!loading && (
              <button
                onClick={reset}
                style={{
                  padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                  background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.10)",
                  color: "rgba(255,255,255,0.45)", fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 10, letterSpacing: "0.05em", transition: "all 0.15s",
                }}
                onMouseEnter={e => { e.currentTarget.style.color = "#fff"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.25)"; }}
                onMouseLeave={e => { e.currentTarget.style.color = "rgba(255,255,255,0.45)"; e.currentTarget.style.borderColor = "rgba(255,255,255,0.10)"; }}
              >
                new situation
              </button>
            )}
          </div>
        )}

        {/* ── Skeleton grid while loading ─────────────────────────────────── */}
        {loading && agents.length === 0 && (
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(260px,100%), 1fr))",
            gap: 14, animation: "fadeSlideUp 0.3s ease",
          }}>
            {AGENT_ORDER.map(id => (
              <AgentCard
                key={id}
                agent={{ id, name: AGENT_META[id].name, role: AGENT_META[id].role, text: "", error: false }}
                loading={true}
                revealed={false}
              />
            ))}
          </div>
        )}

        {/* ── Results grid ─────────────────────────────────────────────────── */}
        {agents.length > 0 && (
          <div style={{
            display: "grid",
            gridTemplateColumns: "repeat(auto-fill, minmax(min(260px,100%), 1fr))",
            gap: 14,
          }}>
            {agents.map((agent, i) => (
              <div key={agent.id || i} style={{ animationDelay: `${i * 0.08}s` }}>
                <AgentCard agent={agent} loading={false} revealed={revealed} />
              </div>
            ))}
          </div>
        )}

        {/* P9: Multi-turn follow-up thread */}
        {verified && perspectives.length > 0 && !loading && (
          <>
            <section style={{fontSize:12,borderTop:"1px solid #F59E0B22",padding:10,animation:"fadeSlideUp 0.3s ease"}}>
              <div style={{fontFamily:"monospace",fontSize:10,color:"#F59E0B"}}>FOLLOW-UP · session only</div>
              {thread.map((t,i)=><div key={i} style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere",padding:6}}><b>{t.question}</b><div>{t.answer}</div></div>)}
              <div style={{display:"flex",gap:8,marginTop:8}}>
                <input aria-label="War Room follow-up" value={question} disabled={following} maxLength={2000}
                  onChange={e=>setQuestion(e.target.value)} style={{flex:1,minWidth:0,background:"#ffffff09",color:"#fff",border:"1px solid #F59E0B44",padding:8,borderRadius:6}}/>
                <button disabled={following||saveStatus==="Saving review…"||!question.trim()} onClick={followup} style={{color:"#F59E0B",padding:6}}>{following?"Analysing…":"Ask"}</button>
                {following&&<button onClick={cancel} style={{color:"#F59E0B"}}>Cancel follow-up</button>}
              </div>
            </section>
            {/* P11: Send to Dead Reckoning */}
            <div style={{ display: "flex", justifyContent: "flex-end" }}>
              <button
                title="Send War Room context to Dead Reckoning"
                onClick={() => {
                  const ready=writeCrossToolContext({
                    from:    "warroom",
                    to:      "deadreckoning",
                    label:   `War Room: "${situation.slice(0, 55)}${situation.length > 55 ? "…" : ""}"`,
                    context: warRoomToDeadReckoning({ situation, agents }),
                  });
                  if(ready)toast.success("Context ready in this session — open Dead Reckoning to review it.", { duration: 3000 });
                  else toast.error("Context not transferred.");
                }}
                style={{
                  padding: "6px 14px", borderRadius: 7, cursor: "pointer",
                  background: "rgba(123,47,255,0.08)", border: "1px solid rgba(123,47,255,0.22)",
                  color: "rgba(123,47,255,0.7)", fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 10, letterSpacing: "0.08em", transition: "all 0.15s",
                }}
                onMouseEnter={(e) => { e.currentTarget.style.color = "#7B2FFF"; e.currentTarget.style.background = "rgba(123,47,255,0.14)"; }}
                onMouseLeave={(e) => { e.currentTarget.style.color = "rgba(123,47,255,0.7)"; e.currentTarget.style.background = "rgba(123,47,255,0.08)"; }}
              >
                <i className="fa-solid fa-arrow-right" style={{ marginRight: 5, fontSize: 8 }} />
                Send to Dead Reckoning
              </button>
            </div>
          </>
        )}

        {/* ── Empty state ──────────────────────────────────────────────────── */}
        {!loading && agents.length === 0 && (
          <div style={{
            flex: 1, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center", gap: 12, opacity: 0.35,
          }}>
            <i className="fa-solid fa-chess-king" style={{ fontSize: 36, color: "#F59E0B" }} />
            <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: "rgba(255,255,255,0.5)", textAlign: "center" }}>
              Five minds are waiting.<br />Give them something to react to.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
