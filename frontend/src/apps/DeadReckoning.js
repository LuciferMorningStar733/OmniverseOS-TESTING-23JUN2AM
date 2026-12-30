import React, { useState, useRef, useCallback, useEffect } from "react";
import { trajectoryApi, getAuthToken } from "../lib/api";
import { normalizeTrajectory, normalizeTrajectoryFollowup, savedTrajectory, availableSections } from "../lib/trajectoryEvidence";
import { toast } from "sonner";
import ToolHistorySidebar from "../components/ToolHistorySidebar";
import { readCrossToolContext, clearCrossToolContext } from "../lib/crossToolBridge";

const ACCENT = "#7B2FFF";

// ── Section config ──────────────────────────────────────────────────────────
const SECTION_CONFIG = {
  HEADING: {
    color: "#5BB8FF", dimColor: "rgba(91,184,255,0.12)", borderColor: "rgba(91,184,255,0.22)",
    label: "WHERE YOU'RE HEADING", icon: "fa-compass", description: "Conditional scenario based on reported behaviour",
  },
  GAP: {
    color: "#F59E0B", dimColor: "rgba(245,158,11,0.10)", borderColor: "rgba(245,158,11,0.22)",
    label: "THE GAP", icon: "fa-triangle-exclamation", description: "Potential gap between reported habits and stated goal",
  },
  DELTA: {
    color: "#7B2FFF", dimColor: "rgba(123,47,255,0.10)", borderColor: "rgba(123,47,255,0.22)",
    label: "THE DELTA", icon: "fa-sliders", description: "Small reversible experiments; outcomes are uncertain",
  },
};

function identifySection(headerText) {
  const upper = headerText.toUpperCase();
  if (upper.includes("HEADING") || upper.includes("WHERE")) return "HEADING";
  if (upper.includes("GAP"))   return "GAP";
  if (upper.includes("DELTA")) return "DELTA";
  return null;
}

function parseYearLine(line) {
  const clean = line.replace(/\*\*/g, "").trim();
  const m =
    clean.match(/^(1[\s-]?year[s]?)[:\s]+(.+)/i) ||
    clean.match(/^(3[\s-]?year[s]?)[:\s]+(.+)/i) ||
    clean.match(/^(5[\s-]?year[s]?)[:\s]+(.+)/i);
  if (m) return { badge: m[1].replace(/\s+/g, " ").toUpperCase(), text: m[2].trim() };
  return null;
}

function InlineText({ text, baseColor = "rgba(255,255,255,0.85)" }) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("**") && part.endsWith("**") ? (
          <strong key={i} style={{ color: "#fff", fontWeight: 600 }}>{part.slice(2, -2)}</strong>
        ) : (
          <span key={i} style={{ color: baseColor }}>{part}</span>
        )
      )}
    </>
  );
}

function YearCard({ badge, text, sectionColor }) {
  return (
    <div style={{
      display: "flex", gap: 14, alignItems: "flex-start",
      padding: "12px 16px", borderRadius: 10,
      background: "rgba(91,184,255,0.04)", border: "1px solid rgba(91,184,255,0.12)", marginBottom: 8,
    }}>
      <div style={{
        flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
        width: 38, height: 38, borderRadius: 8,
        background: `${sectionColor}12`, border: `1px solid ${sectionColor}28`,
      }}>
        <span style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: 9.5,
          color: sectionColor, letterSpacing: "0.06em", fontWeight: 700, textAlign: "center", lineHeight: 1.2,
        }}>
          {badge.replace(" YEARS", "Y").replace(" YEAR", "Y")}
        </span>
      </div>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, flex: 1 }}>
        <InlineText text={text} />
      </p>
    </div>
  );
}

function DeltaItem({ index, text, sectionColor }) {
  return (
    <div style={{
      display: "flex", gap: 14, alignItems: "flex-start",
      padding: "10px 14px", borderRadius: 8,
      background: `${sectionColor}08`, border: `1px solid ${sectionColor}18`, marginBottom: 7,
    }}>
      <span style={{
        flexShrink: 0, fontFamily: "'JetBrains Mono', monospace",
        fontSize: 9, fontWeight: 700, color: `${sectionColor}99`,
        width: 22, paddingTop: 2, letterSpacing: "0.04em",
      }}>
        {String(index).padStart(2, "0")}
      </span>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, flex: 1 }}>
        <InlineText text={text} />
      </p>
    </div>
  );
}

function SectionHeader({ config, isFirst }) {
  return (
    <div style={{
      marginTop: isFirst ? 0 : 28, marginBottom: 14,
      padding: "10px 16px", borderRadius: 8,
      background: config.dimColor, border: `1px solid ${config.borderColor}`,
      display: "flex", alignItems: "center", gap: 10,
    }}>
      <i className={`fa-solid ${config.icon}`} style={{ fontSize: 13, color: config.color, flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <div style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
          color: config.color, letterSpacing: "0.18em", textTransform: "uppercase", fontWeight: 700,
        }}>{config.label}</div>
        <div style={{ fontSize: 11, color: "rgba(255,255,255,0.35)", marginTop: 2, fontFamily: "'Inter', sans-serif" }}>
          {config.description}
        </div>
      </div>
    </div>
  );
}

const EPISTEMIC_PATTERNS = [
  { re: /^(assumption[s]?)[:\s]/i, label: "ASSUMPTION", color: "#F59E0B" },
  { re: /^(projection)[:\s]/i,     label: "PROJECTION", color: "#5BB8FF" },
  { re: /^(confidence)[:\s]/i,     label: "CONFIDENCE", color: "#39FF14" },
  { re: /^(uncertainty)[:\s]/i,    label: "UNCERTAIN",  color: "#FF7090" },
];

function EpistemicLine({ label, color, text }) {
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginBottom: 6 }}>
      <span style={{
        flexShrink: 0, fontFamily: "'JetBrains Mono', monospace", fontSize: 9,
        fontWeight: 700, color, letterSpacing: "0.1em",
        padding: "2px 6px", borderRadius: 4,
        background: `${color}12`, border: `1px solid ${color}28`, marginTop: 2,
      }}>{label}</span>
      <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.75, color: "rgba(255,255,255,0.75)" }}>
        <InlineText text={text} />
      </p>
    </div>
  );
}

function RenderOutput({ text }) {
  if (!text) return null;
  const sectionChunks = text.split(/(?=^## )/m);
  const rendered = [];

  sectionChunks.forEach((chunk, chunkIdx) => {
    const lines = chunk.split("\n");
    const firstLine = lines[0].trim();

    if (firstLine.startsWith("## ")) {
      const headerText = firstLine.slice(3).trim();
      const sectionKey = identifySection(headerText);
      const config = sectionKey ? SECTION_CONFIG[sectionKey] : null;
      const bodyLines = lines.slice(1);

      rendered.push(
        <SectionHeader
          key={`hdr-${chunkIdx}`}
          config={config || { label: headerText, color: ACCENT, dimColor: `${ACCENT}0a`, borderColor: `${ACCENT}20`, icon: "fa-circle", description: "" }}
          isFirst={chunkIdx === 0}
        />
      );

      const bodyElements = [];
      let deltaCount = 0;

      bodyLines.forEach((line, li) => {
        const trimmed = line.trim();
        if (!trimmed) {
          bodyElements.push(<div key={`sp-${chunkIdx}-${li}`} style={{ height: 4 }} />);
          return;
        }

        if (sectionKey === "HEADING") {
          const yearMatch = parseYearLine(trimmed);
          if (yearMatch) {
            bodyElements.push(
              <YearCard key={`yr-${chunkIdx}-${li}`} badge={yearMatch.badge} text={yearMatch.text} sectionColor={config.color} />
            );
            return;
          }
        }

        if (sectionKey === "DELTA") {
          const isBullet = /^[-*•]\s+/.test(trimmed);
          const isNumbered = /^\d+[.)]\s+/.test(trimmed);
          if (isBullet || isNumbered) {
            const itemText = trimmed.replace(/^[-*•]\s+/, "").replace(/^\d+[.)]\s+/, "");
            deltaCount++;
            bodyElements.push(
              <DeltaItem key={`di-${chunkIdx}-${li}`} index={deltaCount} text={itemText} sectionColor={config.color} />
            );
            return;
          }
        }

        let epistemicMatch = null;
        for (const ep of EPISTEMIC_PATTERNS) {
          const m = trimmed.match(ep.re);
          if (m) { epistemicMatch = { label: ep.label, color: ep.color, text: trimmed.slice(m[0].length).trim() }; break; }
        }
        if (epistemicMatch) {
          bodyElements.push(
            <EpistemicLine key={`ep-${chunkIdx}-${li}`} label={epistemicMatch.label} color={epistemicMatch.color} text={epistemicMatch.text} />
          );
          return;
        }

        bodyElements.push(
          <p key={`p-${chunkIdx}-${li}`} style={{ margin: "0 0 8px 0", fontSize: 13.5, lineHeight: 1.8 }}>
            <InlineText text={trimmed} baseColor={sectionKey === "GAP" ? "rgba(255,230,180,0.82)" : "rgba(255,255,255,0.82)"} />
          </p>
        );
      });

      rendered.push(<div key={`body-${chunkIdx}`} style={{ marginBottom: 4 }}>{bodyElements}</div>);
    } else if (chunk.trim()) {
      rendered.push(
        <p key={`pre-${chunkIdx}`} style={{ fontSize: 13.5, lineHeight: 1.8, color: "rgba(255,255,255,0.75)", marginBottom: 8 }}>
          <InlineText text={chunk.trim()} />
        </p>
      );
    }
  });

  return <>{rendered}</>;
}

const STATUS_LABELS={unavailable:"No response supplied",timeout:"Provider timed out",failed:"Provider request failed",invalid:"Response format unverified",duplicate:"Duplicate section, not distinct evidence"};
function VerifiedOutput({sections}){
 const rows=Object.fromEntries(sections.map(row=>[row.id,row]));
 const show=(id,label,color)=>rows[id]?.status==="analysis"?
   <EpistemicLine key={id} label={label} color={color} text={rows[id].text}/>:
   <p key={id} style={{fontSize:12,color:"#e7b879"}}>{label}: {STATUS_LABELS[rows[id]?.status]||"Unavailable"}</p>;
 return <div style={{animation:"drFadeUp 0.25s ease"}} data-testid="trajectory-structured">
   <SectionHeader config={{...SECTION_CONFIG.HEADING,label:"CONDITIONAL TRAJECTORIES",description:"Scenarios if reported behaviour continues, not forecasts"}} isFirst/>
   {show("reported","AI SUMMARY OF REPORT","#5BB8FF")}
   {show("assumptions","ASSUMPTIONS","#F59E0B")}
   {[["year1","1 YEAR"],["year3","3 YEARS"],["year5","5 YEARS"]].map(([id,badge])=>
     rows[id]?.status==="analysis"?<YearCard key={id} badge={badge} text={rows[id].text} sectionColor={SECTION_CONFIG.HEADING.color}/>:
     <p key={id} style={{fontSize:12,color:"#e7b879"}}>{badge}: {STATUS_LABELS[rows[id]?.status]||"Unavailable"}</p>)}
   <SectionHeader config={SECTION_CONFIG.GAP}/>
   {show("gap","CONDITIONAL GAP","#F59E0B")}
   <SectionHeader config={SECTION_CONFIG.DELTA}/>
   {rows.delta?.status==="analysis"?rows.delta.text.split(/\r?\n/).filter(line=>line.trim()).map((line,index)=>
     <DeltaItem key={index} index={index+1} text={line.replace(/^[-*•]\s+|^\d+[.)]\s+/,"")} sectionColor={SECTION_CONFIG.DELTA.color}/>):
     show("delta","REVERSIBLE EXPERIMENTS","#7B2FFF")}
   {show("unknowns","UNCERTAINTY","#FF7090")}
 </div>;
}

// ── Main component ─────────────────────────────────────────────────────────
export default function DeadReckoning() {
  const [input,setInput]=useState("");
  const [loading,setLoading]=useState(false);
  const [sections,setSections]=useState([]);
  const [legacyOutput,setLegacyOutput]=useState("");
  const [sidebarOpen,setSidebarOpen]=useState(false);
  const [crossImport,setCrossImport]=useState(null);
  const [sessions,setSessions]=useState([]);
  const [activeSessionId,setActiveSessionId]=useState(null);
  const [sessionsLoading,setSessionsLoading]=useState(false);
  const [historyError,setHistoryError]=useState("");
  const [notice,setNotice]=useState("");
  const [saveStatus,setSaveStatus]=useState("");
  const [question,setQuestion]=useState("");
  const [thread,setThread]=useState([]);
  const [following,setFollowing]=useState(false);
  const mounted=useRef(false),scopeRef=useRef(getAuthToken()),active=useRef(null),bottomRef=useRef(null);
  const output=legacyOutput||sections.length>0;
  const usable=availableSections(sections);
  const invalidate=()=>{active.current?.abort();active.current=null;};
  const clearResult=()=>{
    setSections([]);setLegacyOutput("");setActiveSessionId(null);setNotice("");setSaveStatus("");
    setThread([]);setQuestion("");setFollowing(false);
  };
  const reset=()=>{invalidate();clearResult();setLoading(false);setInput("");};
  const begin=()=>{
    const scope=scopeRef.current;
    if(active.current||!mounted.current||!scope||scope!==getAuthToken())return null;
    const ctrl=new AbortController();active.current=ctrl;
    return {scope,ctrl,current:()=>mounted.current&&active.current===ctrl&&!ctrl.signal.aborted&&scope===scopeRef.current&&scope===getAuthToken()};
  };
  const refreshHistory=useCallback(async(scope,signal)=>{
    const valid=()=>mounted.current&&scope===scopeRef.current&&scope===getAuthToken()&&!signal?.aborted;
    if(!scope||!valid())return;
    setSessionsLoading(true);setHistoryError("");
    try{
      const rows=await trajectoryApi.list(scope,signal);
      if(!Array.isArray(rows))throw Error("History unavailable");
      if(valid())setSessions(rows.filter(r=>r?.app_type==="deadreckoning"&&typeof r.session_id==="string"));
    }catch{if(valid()){setSessions([]);setHistoryError("History unavailable; not confirmed empty.");}}
    finally{if(valid())setSessionsLoading(false);}
  },[]);
  useEffect(()=>{
    mounted.current=true;
    let listCtrl=new AbortController();
    refreshHistory(scopeRef.current,listCtrl.signal);
    setCrossImport(readCrossToolContext("deadreckoning"));
    const auth=()=>{
      const scope=getAuthToken();if(scope===scopeRef.current)return;
      listCtrl.abort();invalidate();scopeRef.current=scope;
      clearResult();setInput("");setLoading(false);setSessions([]);setSessionsLoading(false);setHistoryError("");setSidebarOpen(false);setCrossImport(null);
      listCtrl=new AbortController();refreshHistory(scope,listCtrl.signal);
    };
    const transfer=()=>{if(scopeRef.current===getAuthToken())setCrossImport(readCrossToolContext("deadreckoning"));};
    window.addEventListener("omniverse:auth-changed",auth);
    window.addEventListener("storage",auth);
    window.addEventListener("omniverse:cross-tool-transfer",transfer);
    return()=>{mounted.current=false;invalidate();listCtrl.abort();window.removeEventListener("omniverse:auth-changed",auth);window.removeEventListener("storage",auth);window.removeEventListener("omniverse:cross-tool-transfer",transfer);};
  },[refreshHistory]);
  useEffect(()=>{
    if(output&&bottomRef.current?.scrollIntoView){
      const reduce=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
      bottomRef.current.scrollIntoView({behavior:reduce?"auto":"smooth",block:"nearest"});
    }
  },[output]);

  async function switchSession(id){
    if(!sessions.some(s=>s.session_id===id))return;
    invalidate();clearResult();setInput("");setActiveSessionId(id);setLoading(true);
    const op=begin();if(!op){setLoading(false);return;}
    try{
      const saved=savedTrajectory(await trajectoryApi.load(id,op.scope,op.ctrl.signal));
      if(!op.current())return;
      if(!saved){setNotice("No saved analysis verified for this run.");return;}
      setInput(saved.input);setSections(saved.sections);setLegacyOutput(saved.legacy);
      setNotice(saved.verified?"Saved conditional AI analysis; not independently verified.":"Legacy output; response format unverified. Start a new review for follow-up.");
    }catch{if(op.current())setNotice("Saved analysis could not be verified.");}
    finally{if(op.current()){active.current=null;setLoading(false);}}
  }
  async function renameSession(id,title){
    const scope=scopeRef.current;
    if(!scope||scope!==getAuthToken()||!sessions.some(s=>s.session_id===id))return;
    try{await trajectoryApi.rename(id,title,scope);await refreshHistory(scope);}
    catch{if(mounted.current&&scope===scopeRef.current)toast.error("Rename not confirmed");}
  }
  async function deleteSession(id){
    const scope=scopeRef.current;
    if(!scope||scope!==getAuthToken()||!sessions.some(s=>s.session_id===id))return;
    try{
      const result=await trajectoryApi.remove(id,scope);
      if(!mounted.current||scope!==scopeRef.current||scope!==getAuthToken())return;
      if(result?.ok!==true)throw Error("Deletion not confirmed");
      if(activeSessionId===id)reset();
      await refreshHistory(scope);
    }catch{if(mounted.current&&scope===scopeRef.current)toast.error("Deletion not confirmed");}
  }
  function cancel(){
    invalidate();setLoading(false);setFollowing(false);
    setNotice("Cancelled locally; a provider request may still finish.");
    setSaveStatus(s=>s==="Saving analysis…"? "History save unconfirmed; review remains visible.":s);
  }
  async function calculate(){
    const trimmed=input.trim();
    if(!trimmed||trimmed.length>5000||loading||output)return;
    const op=begin();if(!op){setNotice("Sign in to start a review.");return;}
    clearResult();setLoading(true);setCrossImport(null);
    const {scope,ctrl,current}=op;
    try{
      const rows=normalizeTrajectory(await trajectoryApi.review(trimmed,scope,ctrl.signal));
      if(!current())return;
      setInput(trimmed);setSections(rows);
      const n=availableSections(rows).length;
      setNotice(n===8?"Conditional AI scenarios based on your report, not verified predictions.":n===0?"No section available; no analysis saved.":"Partial review; unreturned sections remain unknown.");
      if(!n)return;
      setSaveStatus("Saving analysis…");
      try{
        const session=await trajectoryApi.create(trimmed.slice(0,55),scope,ctrl.signal);
        if(!current())return;
        if(typeof session?.session_id!=="string"||session.app_type!=="deadreckoning")throw Error("Unverified session");
        const id=session.session_id;setActiveSessionId(id);
        const ts=new Date().toISOString();
        const receipt=await trajectoryApi.save(id,[
          {role:"user",content:trimmed,meta:{},created_at:ts},
          {role:"assistant",content:JSON.stringify({schema:1,sections:rows}),meta:{schema:1},created_at:ts}
        ],scope,ctrl.signal);
        if(!current())return;
        if(receipt?.saved!==2)throw Error("Receipt missing");
        const saved=savedTrajectory(await trajectoryApi.load(id,scope,ctrl.signal));
        if(!current())return;
        if(!saved?.verified||saved.input!==trimmed||JSON.stringify(saved.sections)!==JSON.stringify(rows))throw Error("Readback mismatch");
        setSaveStatus("History saved and read back.");await refreshHistory(scope,ctrl.signal);
      }catch{if(current())setSaveStatus("History save unconfirmed; review remains visible.");}
    }catch{if(current())setNotice("Analysis unavailable or response format not verified.");}
    finally{if(current()){active.current=null;setLoading(false);}}
  }
  function loadTransfer(){
    const item=readCrossToolContext("deadreckoning");
    if(!item||item.context!==crossImport?.context||item.context.length>5000){setCrossImport(null);setNotice("Transferred context expired or is unavailable.");return;}
    setInput(item.context);clearCrossToolContext();setCrossImport(null);
    setNotice("Review the transferred AI assumptions before requesting a scenario.");
  }
  async function followup(){
    const q=question.trim();
    if(!usable.length||!q||q.length>2000||following||loading)return;
    const op=begin();if(!op)return;setFollowing(true);
    try{
      const result=normalizeTrajectoryFollowup(await trajectoryApi.followup({input,question:q,sections:usable,previous:thread.slice(-2)},op.scope,op.ctrl.signal));
      if(!op.current())return;
      if(result.status==="analysis"){setThread(t=>[...t,{question:q,answer:result.text}]);setQuestion("");}
      else setNotice("Follow-up unavailable; original analysis remains visible.");
    }catch{if(op.current())setNotice("Follow-up response not verified.");}
    finally{if(op.current()){active.current=null;setFollowing(false);}}
  }

  return (
    <div data-testid="deadreckoning-app" style={{ height: "100%", display: "flex", flexDirection: "row", overflow: "hidden" }}>
      {/* ── History sidebar ─────────────────────────────────────────────── */}
      {sidebarOpen && (
        <ToolHistorySidebar
          sessions={sessions}
          activeSessionId={activeSessionId}
          onSelect={(id) => { switchSession(id); setSidebarOpen(false); }}
          onNewRun={() => { reset(); setSidebarOpen(false); }}
          onRename={renameSession}
          onDelete={deleteSession}
          accentColor={ACCENT}
          loading={sessionsLoading}
          label="Dead Reckoning Runs"
        />
      )}

      {/* ── Main area ───────────────────────────────────────────────────── */}
      <div style={{
        flex: 1, minWidth: 0, display: "flex", flexDirection: "column",
        background: "radial-gradient(ellipse at bottom left, rgba(123,47,255,0.07) 0%, transparent 65%)",
        padding: "20px 24px", gap: 16, color: "#fff", overflowY: "auto",
      }}>
        <style>{`
          @keyframes pulse { 0%, 100% { opacity: 0.4; } 50% { opacity: 0.9; } }
          @keyframes drFadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
          .dr-textarea:focus { outline: none; }
          .dr-textarea::-webkit-scrollbar { width: 4px; }
          .dr-textarea::-webkit-scrollbar-track { background: transparent; }
          .dr-textarea::-webkit-scrollbar-thumb { background: ${ACCENT}33; border-radius: 4px; }
        `}</style>

        {/* ── Header ──────────────────────────────────────────────────────── */}
        <div style={{ flexShrink: 0, display: "flex", alignItems: "flex-start", gap: 10 }}>
          <button
            onClick={() => setSidebarOpen(v => !v)}
            title={sidebarOpen ? "Hide history" : "Show history"}
            style={{
              marginTop: 2, flexShrink: 0,
              width: 28, height: 28, borderRadius: 7, border: "none", cursor: "pointer",
              background: sidebarOpen ? `${ACCENT}20` : "rgba(255,255,255,0.06)",
              color: sidebarOpen ? ACCENT : "rgba(255,255,255,0.4)",
              display: "flex", alignItems: "center", justifyContent: "center",
              transition: "background 0.15s, color 0.15s",
            }}
          >
            <i className="fa-solid fa-clock-rotate-left" style={{ fontSize: 12 }} />
          </button>
          <div style={{ flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 4 }}>
              <i className="fa-solid fa-compass-drafting" style={{ color: ACCENT, fontSize: 18 }} />
              <span style={{
                fontFamily: "'JetBrains Mono', monospace", fontSize: 13, fontWeight: 700,
                color: "#fff", letterSpacing: "0.08em",
              }}>DEAD RECKONING</span>
            </div>
            <div style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
              color: "rgba(255,255,255,0.3)", letterSpacing: "0.08em",
            }}>
              Conditional scenarios. Stated habits, assumptions and unknowns.
            </div>
          </div>
        </div>

        {/* P11: Cross-tool import banner from War Room */}
        {crossImport && !output && !loading && (
          <div style={{
            flexShrink: 0, padding: "10px 14px", borderRadius: 10,
            background: `${ACCENT}0a`, border: `1px solid ${ACCENT}25`,
            display: "flex", alignItems: "center", gap: 10, animation: "drFadeUp 0.3s ease",
          }}>
            <i className="fa-solid fa-arrow-right-to-bracket" style={{ color: ACCENT, fontSize: 11 }} />
            <span style={{ flex: 1, fontSize: 12, color: "rgba(255,255,255,0.65)", fontFamily: "'Inter', sans-serif" }}>
              Context from <strong style={{ color: ACCENT }}>War Room</strong>: {crossImport.label}
            </span>
            <button
              onClick={loadTransfer}
              style={{
                padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                background: `${ACCENT}18`, border: `1px solid ${ACCENT}30`,
                color: ACCENT, fontFamily: "'JetBrains Mono', monospace", fontSize: 10,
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
        {!loading && !output && (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, animation: "drFadeUp 0.25s ease" }}>
            <div style={{
              marginBottom: 10, padding: "10px 14px", borderRadius: 10,
              background: `${ACCENT}0a`, border: `1px solid ${ACCENT}20`,
              fontFamily: "'JetBrains Mono', monospace", fontSize: 10.5,
              color: "rgba(255,255,255,0.4)", lineHeight: 1.7,
            }}>
              <i className="fa-solid fa-circle-info" style={{ marginRight: 6, color: `${ACCENT}aa` }} />
              Be honest about what you <em>actually</em> do — not what you intend to do.
              Include: your current habits, the decisions you keep making, things you keep avoiding, and what you say you want.
              This sends your text to the configured AI provider for conditional, unverified analysis. Avoid sensitive personal information.
            </div>

            <textarea
              className="dr-textarea"
              aria-label="Self-assessment" maxLength={5000}
              value={input}
              onChange={e => setInput(e.target.value)}
              placeholder={`Example:\n"I want to read a novel in Spanish. I practise vocabulary twice a week, but rarely read a full paragraph. My goal is to read for twenty minutes without a dictionary."`}
              rows={8}
              style={{
                width: "100%", background: `${ACCENT}05`,
                border: `1px solid ${ACCENT}22`, borderRadius: 12,
                color: "rgba(255,255,255,0.9)", fontFamily: "'Inter', sans-serif",
                fontSize: 13.5, lineHeight: 1.8, padding: "14px 18px",
                resize: "none", outline: "none", boxSizing: "border-box",
                transition: "border-color 0.2s",
              }}
              onFocus={e => { e.target.style.borderColor = `${ACCENT}55`; }}
              onBlur={e => { e.target.style.borderColor = `${ACCENT}22`; }}
            />

            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 10 }}>
              <button
                onClick={calculate}
                disabled={!input.trim()||input.trim().length>5000}
                style={{
                  padding: "11px 28px", borderRadius: 10,
                  cursor: input.trim() ? "pointer" : "not-allowed",
                  background: input.trim() ? `linear-gradient(135deg, ${ACCENT}, #5b21b6)` : `${ACCENT}0a`,
                  border: `1px solid ${ACCENT}44`,
                  color: input.trim() ? "#fff" : `${ACCENT}44`,
                  fontFamily: "'JetBrains Mono', monospace", fontSize: 12,
                  fontWeight: 700, letterSpacing: "0.12em", textTransform: "uppercase",
                  boxShadow: input.trim() ? `0 0 28px ${ACCENT}30` : "none",
                  transition: "all 0.2s",
                }}
              >
                <i className="fa-solid fa-compass-drafting" style={{ marginRight: 8 }} />
                Review Trajectory
              </button>
            </div>
          </div>
        )}

        {sidebarOpen&&historyError&&<p style={{color:"#e7b879",fontSize:12}}>{historyError}</p>}
        {notice&&<div role="status" style={{fontSize:12,color:"#e7b879"}}>{notice}</div>}
        {saveStatus&&<div style={{fontSize:11,color:"#9ca3af"}}>{saveStatus}</div>}
        {sections.length>0&&<div data-testid="trajectory-count" style={{fontSize:11,color:ACCENT,fontFamily:"monospace"}}>{usable.length}/8 sections returned · {8-usable.length} unavailable</div>}
        {/* ── Loading / streaming output ────────────────────────────────────── */}
        {(loading || output) && (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 12, minHeight: 0, animation: "drFadeUp 0.25s ease" }}>
            {/* Input recap + controls */}
            <div style={{
              display: "flex", alignItems: "center", gap: 10, flexShrink: 0,
              padding: "8px 14px", borderRadius: 10,
              background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)",
            }}>
              <i className="fa-solid fa-compass-drafting" style={{ color: ACCENT, fontSize: 11 }} />
              <span style={{
                flex: 1, fontFamily: "'Inter', sans-serif", fontSize: 12,
                color: "rgba(255,255,255,0.45)", overflow: "hidden",
                textOverflow: "ellipsis", whiteSpace: "nowrap",
              }}>
                {input.length > 110 ? input.slice(0, 110) + "…" : input}
              </span>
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
                  new run
                </button>
              )}
              {loading && (
                <button
                  onClick={cancel}
                  style={{
                    padding: "4px 12px", borderRadius: 6, cursor: "pointer",
                    background: "rgba(255,0,60,0.07)", border: "1px solid rgba(255,0,60,0.25)",
                    color: "rgba(255,100,120,0.8)", fontFamily: "'JetBrains Mono', monospace",
                    fontSize: 10, letterSpacing: "0.05em",
                  }}
                >
                  <i className="fa-solid fa-stop" style={{ marginRight: 4, fontSize: 8 }} />
                  Cancel review
                </button>
              )}
            </div>

            {/* Output panel */}
            <div style={{
              flex: 1, overflowY: "auto", borderRadius: 12,
              padding: "20px 22px",
              background: "rgba(255,255,255,0.02)",
              border: "1px solid rgba(255,255,255,0.06)",
            }}>
              {loading && !output && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  {[75, 90, 65, 82, 55, 78, 88, 60].map((w, i) => (
                    <div key={i} style={{
                      height: 13, borderRadius: 4, width: `${w}%`,
                      background: `${ACCENT}10`,
                      animation: `pulse 1.5s ease-in-out ${i * 0.12}s infinite`,
                    }} />
                  ))}
                </div>
              )}

              {legacyOutput&&<RenderOutput text={legacyOutput}/> }
              {sections.length>0&&<VerifiedOutput sections={sections}/>}

              {loading && output && (
                <span style={{
                  display: "inline-block", width: 2, height: "1.1em",
                  background: ACCENT, verticalAlign: "text-bottom", marginLeft: 3,
                  borderRadius: 2, animation: "pulse 0.75s ease-in-out infinite", opacity: 0.8,
                }} />
              )}

              {usable.length>0&&!loading&&<div style={{marginTop:24,borderTop:"1px solid "+ACCENT+"22",paddingTop:14}}>
                <div style={{fontSize:11,color:"#9ca3af"}}>Follow-up questions · this session only</div>
                {thread.map((turn,i)=><div key={i} style={{marginTop:12,fontSize:13,whiteSpace:"pre-wrap"}}><strong>{turn.question}</strong><p><InlineText text={turn.answer}/></p></div>)}
                <textarea aria-label="Trajectory follow-up" maxLength={2000} rows={3} value={question} onChange={e=>setQuestion(e.target.value)}
                    className="dr-textarea" style={{width:"100%",background:ACCENT+"09",color:"#fff",border:"1px solid "+ACCENT+"33",borderRadius:8,padding:10}}/>
                {following?<button onClick={cancel} style={{color:"#e7b879"}}>Cancel follow-up</button>:
                  <button onClick={followup} disabled={!question.trim()||question.length>2000} style={{color:"#fff",background:ACCENT,padding:"6px 12px",borderRadius:7}}>Ask</button>}
              </div>}

              <div ref={bottomRef} />
            </div>
          </div>
        )}

        {/* ── Empty state ────────────────────────────────────────────────────── */}
        {!loading && !output && !input && (
          <div style={{
            flex: 1, display: "flex", flexDirection: "column",
            alignItems: "center", justifyContent: "center", gap: 14, opacity: 0.3,
            pointerEvents: "none",
          }}>
            <i className="fa-solid fa-compass-drafting" style={{ fontSize: 40, color: ACCENT }} />
            <div style={{
              fontFamily: "'JetBrains Mono', monospace", fontSize: 11,
              color: "rgba(255,255,255,0.5)", textAlign: "center", lineHeight: 1.8,
            }}>
              Conditional scenarios, not predictions.<br />
              Behaviour and circumstances may change.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
