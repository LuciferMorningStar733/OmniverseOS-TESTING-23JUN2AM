/** Swarm Goal: explicit user-reviewed, bounded advisory drafts, streamed by role. */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { runSwarm } from "../lib/swarmApi";
import { getAuthToken } from "../lib/api";
import { takeSwarmGoal } from "../lib/swarmDraft";

// ── Agent definitions (display only — backend owns the actual prompts) ─────
const AGENT_DEFS = [
  {
    id:    "Research",
    icon:  "fa-magnifying-glass",
    color: "#00F0FF",
    label: "Research",
    desc:  "Research questions and sources to verify",
  },
  {
    id:    "Writer",
    icon:  "fa-pen-nib",
    color: "#A855F7",
    label: "Writer",
    desc:  "Draft content for manual review",
  },
  {
    id:    "Scheduler",
    icon:  "fa-calendar-days",
    color: "#FB923C",
    label: "Scheduler",
    desc:  "Proposed timeline, not booked calendar events",
  },
  {
    id:    "Planner",
    icon:  "fa-diagram-project",
    color: "#39FF14",
    label: "Planner",
    desc:  "Proposed steps, dependencies, and decisions",
  },
];

// ── Agent status card ──────────────────────────────────────────────────────
function AgentCard({ def, status, result, expanded, onToggle }) {
  const isDone    = status === "draft";
  const isRunning = status === "running";
  const isIdle    = status === "idle";
  const statusLabel={unavailable:"No draft available",timeout:"Provider timed out",failed:"Provider request failed",invalid:"Response format unverified",duplicate:"Duplicate draft, not a distinct role",unconfirmed:"No verified response",cancelled:"Cancelled locally"};

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3 }}
      style={{
        borderRadius: 12,
        background: isDone
          ? "rgba(255,255,255,0.04)"
          : "rgba(255,255,255,0.02)",
        border: `1px solid ${isDone ? `${def.color}30` : "rgba(255,255,255,0.07)"}`,
        overflow: "hidden",
        transition: "border-color 0.3s",
      }}
    >
      {/* Header */}
      <button
        onClick={isDone ? onToggle : undefined}
        aria-expanded={isDone ? expanded : undefined}
        disabled={!isDone}
        style={{
          width: "100%", display: "flex", alignItems: "center",
          gap: 12, padding: "12px 16px",
          background: "none", border: "none",
          cursor: isDone ? "pointer" : "default",
          textAlign: "left",
        }}
      >
        {/* Icon */}
        <div style={{
          width: 36, height: 36, borderRadius: 10, flexShrink: 0,
          background: `${def.color}15`,
          border: `1px solid ${def.color}25`,
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          {isRunning ? (
            <div style={{
              width: 14, height: 14, borderRadius: "50%",
              border: `2px solid ${def.color}40`,
              borderTopColor: def.color,
              animation: "spin 0.8s linear infinite",
            }} />
          ) : (
            <i
              className={`fa-solid ${isDone ? "fa-check" : def.icon}`}
              style={{
                color: isDone ? def.color : "rgba(255,255,255,0.2)",
                fontSize: 14,
              }}
            />
          )}
        </div>

        {/* Label + desc */}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{
            fontSize: 13, fontWeight: 600,
            fontFamily: "'Outfit', sans-serif",
            color: isIdle ? "rgba(255,255,255,0.3)" : "#fff",
          }}>
            {def.label}
            {result?.elapsed_ms != null && (
              <span style={{ fontSize: 10, color: "rgba(255,255,255,0.25)", marginLeft: 8, fontWeight: 400 }}>
                {(result.elapsed_ms / 1000).toFixed(1)}s
              </span>
            )}
          </div>
          <div style={{
            fontSize: 11, color: "rgba(255,255,255,0.3)",
            fontFamily: "'Outfit', sans-serif", marginTop: 1,
          }}>
            {isRunning ? "Requesting draft…" : isDone ? "Draft ready" : statusLabel[status] || def.desc}
          </div>
        </div>

        {/* Expand chevron */}
        {isDone && (
          <i
            className={`fa-solid fa-chevron-${expanded ? "up" : "down"}`}
            style={{ color: "rgba(255,255,255,0.2)", fontSize: 11 }}
          />
        )}
      </button>

      {/* Output (expandable) */}
      <AnimatePresence>
        {isDone && expanded && result?.text && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25 }}
            style={{ overflow: "hidden" }}
          >
            <div style={{
              borderTop: "1px solid rgba(255,255,255,0.06)",
              padding: "12px 16px 14px",
              fontSize: 12,
              color: "rgba(255,255,255,0.7)",
              fontFamily: "'Outfit', sans-serif",
              lineHeight: 1.65,
              maxHeight: 260,
              overflowY: "auto",
            }}>
              <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{result.text}</div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

// ── Main app ───────────────────────────────────────────────────────────────
export default function SwarmGoal() {
  const [goal,setGoal]=useState("");
  const [running,setRunning]=useState(false);
  const [agentStatus,setAgentStatus]=useState({});
  const [agentResults,setAgentResults]=useState({});
  const [synthesis,setSynthesis]=useState(null);
  const [done,setDone]=useState(false);
  const [receipt,setReceipt]=useState(null);
  const [error,setError]=useState("");
  const [expanded,setExpanded]=useState({});
  const mounted=useRef(false),active=useRef(null),scopeRef=useRef(getAuthToken());
  const invalidate=()=>{active.current?.abort();active.current=null;};
  const clear=()=>{
    setRunning(false);setDone(false);setReceipt(null);setSynthesis(null);setError("");
    setAgentStatus({});setAgentResults({});setExpanded({});
  };
  useEffect(()=>{
    mounted.current=true;
    const transfer=()=>{
      if(active.current)return;
      const draft=takeSwarmGoal();if(draft!==null){clear();setGoal(draft);}
    };
    transfer();
    const auth=()=>{
      const scope=getAuthToken();if(scope===scopeRef.current)return;
      invalidate();scopeRef.current=scope;clear();setGoal("");
    };
    window.addEventListener("omniverse:auth-changed",auth);
    window.addEventListener("storage",auth);
    window.addEventListener("omniverse:swarm-draft",transfer);
    return ()=>{
      mounted.current=false;invalidate();
      window.removeEventListener("omniverse:auth-changed",auth);
      window.removeEventListener("storage",auth);
      window.removeEventListener("omniverse:swarm-draft",transfer);
    };
  },[]);
  const startSwarm=useCallback(async goalText=>{
    const trimmed=goalText?.trim(),scope=scopeRef.current;
    if(!trimmed||trimmed.length>5000||active.current||!mounted.current||!scope||scope!==getAuthToken())return;
    const ctrl=new AbortController();active.current=ctrl;
    const current=()=>mounted.current&&active.current===ctrl&&!ctrl.signal.aborted&&scope===scopeRef.current&&scope===getAuthToken();
    clear();setRunning(true);setGoal(trimmed);
    setAgentStatus(Object.fromEntries(AGENT_DEFS.map(a=>[a.id,"running"])));
    try{
      const terminal=await runSwarm(trimmed,{
        onAgent(row){
          if(!current())return;
          setAgentStatus(prev=>({...prev,[row.id]:row.status}));
          setAgentResults(prev=>({...prev,[row.id]:row}));
          if(row.status==="draft")setExpanded(prev=>Object.values(prev).some(Boolean)?prev:{...prev,[row.id]:true});
        },
        onSynthesis(result){if(current())setSynthesis(result);},
      },ctrl.signal,scope);
      if(!current())return;
      setReceipt(terminal);setDone(true);
    }catch{
      if(current()){
        setError("Review interrupted or result receipt could not be verified. Received drafts remain visible; no work is marked executed.");
        setAgentStatus(prev=>Object.fromEntries(AGENT_DEFS.map(a=>[a.id,prev[a.id]==="running"?"unconfirmed":prev[a.id]])));
        setDone(true);
      }
    }finally{if(current()){active.current=null;setRunning(false);}}
  },[]);
  const handleSubmit=e=>{e.preventDefault();startSwarm(goal);};
  const cancel=()=>{
    invalidate();setRunning(false);setDone(true);setReceipt(null);
    setError("Cancelled locally. Provider requests may still finish; received drafts are not executed tasks.");
    setAgentStatus(prev=>Object.fromEntries(AGENT_DEFS.map(a=>[a.id,prev[a.id]==="running"?"cancelled":prev[a.id]])));
  };
  const handleReset=()=>{
    invalidate();clear();setGoal(takeSwarmGoal()??"");
  };
  const retry=()=>{invalidate();clear();};
  const draftCount=Object.values(agentStatus).filter(s=>s==="draft").length;
  const settledCount=Object.values(agentStatus).filter(s=>!["running","idle","unconfirmed","cancelled"].includes(s)).length;

  return (
    <div style={{
      height: "100%", overflowY: "auto",
      background: "linear-gradient(160deg, rgba(7,7,18,0.97) 0%, rgba(12,5,28,0.97) 100%)",
      padding: "24px 20px",
      fontFamily: "'Outfit', sans-serif",
      display: "flex", flexDirection: "column", gap: 20,
    }}>
      {/* spin keyframe */}
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        @keyframes swarmPulse {
          0%,100% { opacity: 0.5; transform: scale(1); }
          50% { opacity: 1; transform: scale(1.15); }
        }
      `}</style>

      {/* ── Header ────────────────────────────────────────────────────── */}
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <div style={{
          width: 44, height: 44, borderRadius: 14,
          background: "linear-gradient(135deg, rgba(0,240,255,0.15), rgba(123,47,255,0.15))",
          border: "1px solid rgba(0,240,255,0.2)",
          display: "flex", alignItems: "center", justifyContent: "center",
        }}>
          <i className="fa-solid fa-share-nodes" style={{ color: "#00F0FF", fontSize: 18 }} />
        </div>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: "#fff", letterSpacing: "-0.01em" }}>
            Swarm Goal
          </div>
          <div style={{ fontSize: 12, color: "rgba(255,255,255,0.35)" }}>
            4 advisory drafts · no tasks executed
          </div>
        </div>
        {(running || done) && (
          <button
            onClick={running?cancel:handleReset}
            style={{
              marginLeft: "auto",
              padding: "6px 14px", borderRadius: 8,
              background: "rgba(255,255,255,0.05)",
              border: "1px solid rgba(255,255,255,0.1)",
              color: "rgba(255,255,255,0.4)", fontSize: 11,
              cursor: "pointer",
            }}
          >
            {running?"Cancel":"New Goal"}
          </button>
        )}
      </div>

      {/* ── Goal input ────────────────────────────────────────────────── */}
      {!running && !done && (
        <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div style={{fontSize:12,color:"rgba(255,255,255,0.55)"}}>Review the goal before launching. Drafts do not browse, send messages, book events or execute tasks.</div>
          <textarea
            value={goal}
            onChange={(e) => setGoal(e.target.value)}
            placeholder="Describe a big goal… e.g. 'Prepare me for my product launch next Friday' or 'Research and plan a content strategy for Q3'"
            rows={4}
            maxLength={5000}
            aria-label="Swarm goal"
            style={{
              width: "100%", padding: "14px 16px",
              borderRadius: 12, resize: "vertical",
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.1)",
              color: "#fff", fontSize: 13,
              fontFamily: "'Outfit', sans-serif",
              lineHeight: 1.6,
              outline: "none",
              boxSizing: "border-box",
            }}
          />
          <button
            type="submit"
            disabled={!goal.trim() || goal.trim().length>5000}
            style={{
              padding: "12px 0", borderRadius: 10,
              background: goal.trim()
                ? "linear-gradient(135deg, rgba(0,240,255,0.15), rgba(123,47,255,0.15))"
                : "rgba(255,255,255,0.03)",
              border: `1px solid ${goal.trim() ? "rgba(0,240,255,0.3)" : "rgba(255,255,255,0.07)"}`,
              color: goal.trim() ? "#00F0FF" : "rgba(255,255,255,0.2)",
              fontSize: 13, fontWeight: 600,
              cursor: goal.trim() ? "pointer" : "not-allowed",
              transition: "all 0.2s",
            }}
          >
            <i className="fa-solid fa-share-nodes" style={{ marginRight: 8 }} />
            Launch Swarm
          </button>
        </form>
      )}

      {/* ── Running: goal echo + progress ─────────────────────────────── */}
      {(running || done) && (
        <>
          <div style={{
            padding: "12px 16px", borderRadius: 10,
            background: "rgba(0,240,255,0.04)",
            border: "1px solid rgba(0,240,255,0.12)",
          }}>
            <div style={{ fontSize: 10, color: "rgba(0,240,255,0.5)", marginBottom: 4, letterSpacing: "0.08em", textTransform: "uppercase" }}>
              Goal
            </div>
            <div style={{ fontSize: 13, color: "rgba(255,255,255,0.75)", lineHeight: 1.5 }}>{goal}</div>
          </div>

          {/* Progress bar */}
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <div style={{
              flex: 1, height: 3, borderRadius: 2,
              background: "rgba(255,255,255,0.07)", overflow: "hidden",
            }}>
              <motion.div
                animate={{ width: `${(settledCount / AGENT_DEFS.length) * 100}%` }}
                transition={{ duration: 0.5 }}
                style={{
                  height: "100%",
                  background: "linear-gradient(90deg, #00F0FF, #7B2FFF)",
                  borderRadius: 2,
                }}
              />
            </div>
            <span style={{ fontSize: 11, color: "rgba(255,255,255,0.35)", whiteSpace: "nowrap" }}>
              {`${settledCount}/4 role responses · ${draftCount} drafts`}
            </span>
          </div>

          {/* Agent cards */}
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {AGENT_DEFS.map((def) => (
              <AgentCard
                key={def.id}
                def={def}
                status={agentStatus[def.id] || "idle"}
                result={agentResults[def.id]}
                expanded={!!expanded[def.id]}
                onToggle={() => setExpanded((prev) => ({ ...prev, [def.id]: !prev[def.id] }))}
              />
            ))}
          </div>

          {receipt && <div data-testid="swarm-receipt" role="status" style={{fontSize:12,color:"rgba(255,255,255,0.65)"}}>{receipt.outcome==="complete"?"All four drafts and synthesis received.":receipt.outcome==="partial"?"Partial draft review. Missing results are not completed work.":"No usable drafts returned."}</div>}
          {/* Error */}
          {error && (
            <div role="alert" style={{
              padding: "10px 14px", borderRadius: 10,
              background: "rgba(255,0,60,0.07)",
              border: "1px solid rgba(255,0,60,0.2)",
              fontSize: 12, color: "#FF6B8A",
            }}>
              {error}
            </div>
          )}

          {/* Synthesis */}
          <AnimatePresence>
            {synthesis?.status==="draft" && (
              <motion.div
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4 }}
                style={{
                  padding: "18px 18px",
                  borderRadius: 14,
                  background: "rgba(123,47,255,0.07)",
                  border: "1px solid rgba(123,47,255,0.2)",
                }}
              >
                <div style={{
                  display: "flex", alignItems: "center", gap: 8, marginBottom: 14,
                }}>
                  <i className="fa-solid fa-wand-magic-sparkles" style={{ color: "#A855F7", fontSize: 14 }} />
                  <span style={{
                    fontSize: 12, fontWeight: 700,
                    color: "#A855F7", letterSpacing: "0.06em",
                    textTransform: "uppercase",
                  }}>
                    Proposed synthesis
                  </span>
                </div>
                <div style={{
                  fontSize: 13, color: "rgba(255,255,255,0.8)",
                  lineHeight: 1.7,
                }}>
                  <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{synthesis.text}</div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>
          {synthesis && synthesis.status!=="draft" && <div style={{fontSize:12,color:"#e7b879"}}>{synthesis.status==="not_attempted"?"Synthesis not requested: at least two drafts required.":"Synthesis unavailable; review the individual drafts."}</div>}
          {done && receipt?.outcome!=="complete" && <button onClick={retry} style={{padding:8,color:"#00F0FF",border:"1px solid #00F0FF44",borderRadius:8}}>Edit and retry goal</button>}
        </>
      )}
    </div>
  );
}
