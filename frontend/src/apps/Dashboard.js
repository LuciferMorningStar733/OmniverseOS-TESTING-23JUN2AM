import React, { useEffect, useState, useRef, useCallback } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { useOS } from "../context/OSContext";
import { dashboardSnapshot, getAuthToken } from "../lib/api";
import { localDateKey, normalizeDashboard, completionPercent } from "../lib/dashboardEvidence";
import { APP_META } from "../lib/appMeta";
import { AreaChart, Area, ResponsiveContainer, Tooltip } from "recharts";

// Session-only custom launch choices: never persist an account's preferences in a shared key.
const QUICK_APP_LIMIT=10;
const QUICK_APP_IDS_DEFAULT=["chat","image","notes","tasks","calendar","music","code","finance","analytics","memory"];
let quickSession=null;
function normalizeQuick(ids){
 const allowed=new Set(APP_META.filter(a=>a.id!=="settings").map(a=>a.id));
 return Array.isArray(ids)?[...new Set(ids.filter(x=>allowed.has(x)))].slice(0,QUICK_APP_LIMIT):QUICK_APP_IDS_DEFAULT;
}
function clearQuickApps(){quickSession=null;}
function getQuickApps(scope){
 if(scope&&quickSession?.scope===scope)return [...quickSession.ids];
 clearQuickApps();return normalizeQuick(QUICK_APP_IDS_DEFAULT);
}
// Animated count-up is visual only; unknown or zero is always explicit.
function useCountUp(target,duration=700,delay=0){
 const [val,setVal]=useState(target??null);
 useEffect(()=>{
  if(target===null||target===0||window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches){setVal(target);return;}
  setVal(0);let start=null,frame=0,stopped=false;
  const tick=ts=>{
   if(stopped)return;if(start===null)start=ts;
   const progress=Math.min((ts-start)/duration,1);
   setVal(Math.round((1-Math.pow(1-progress,3))*target));
   if(progress<1)frame=requestAnimationFrame(tick);
  };
  const timer=setTimeout(()=>{frame=requestAnimationFrame(tick);},delay);
  return()=>{stopped=true;clearTimeout(timer);cancelAnimationFrame(frame);};
 },[target,duration,delay]);
 return target===null?null:target===0?0:val;
}

// ── NeuralHeartbeat — animated grid lines in hero ─────────────────────────
function NeuralHeartbeat() {
  const canvasRef = useRef(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if(!ctx)return;
    const reduced=window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    let animId;
    let t = 0;
    const draw = () => {
      const { width: W, height: H } = canvas;
      if(!W||!H){if(!reduced)animId=requestAnimationFrame(draw);return;}
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = "rgba(0,240,255,0.06)";
      ctx.lineWidth = 1;
      // vertical grid lines
      for (let x = 0; x < W; x += 32) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke();
      }
      // horizontal grid lines
      for (let y = 0; y < H; y += 24) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke();
      }
      // neural pulse wave
      ctx.beginPath();
      ctx.strokeStyle = "rgba(0,240,255,0.25)";
      ctx.lineWidth = 1.5;
      for (let x = 0; x <= W; x++) {
        const norm = x / W;
        const wave = Math.sin(norm * Math.PI * 6 + t) * 8 + H / 2;
        x === 0 ? ctx.moveTo(x, wave) : ctx.lineTo(x, wave);
      }
      ctx.stroke();
      t += 0.04;
      if(!reduced)animId = requestAnimationFrame(draw);
    };
    const resize = () => {
      canvas.width = canvas.offsetWidth;
      canvas.height = canvas.offsetHeight;
      if(reduced)draw();
    };
    resize();
    if(!reduced)draw();
    window.addEventListener("resize", resize);
    return () => { cancelAnimationFrame(animId); window.removeEventListener("resize", resize); };
  }, []);
  return <canvas aria-hidden="true" ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />;
}

// ── CortexBanner ──────────────────────────────────────────────────────────
function CortexBanner({now,status,partial}) {
  const hour=now.getHours();
  const greeting=hour<5?"Working late":hour<12?"Good morning":hour<17?"Good afternoon":"Good evening";
  const briefing=status==="loaded"?(partial?"Some record sources are incomplete; unavailable values are labelled.":"Retained workspace records loaded. No service uptime or provider performance measured."):status==="loading"?"Loading retained workspace records…":"Workspace record snapshot unavailable.";
  return (
    <motion.div
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="rounded-2xl p-5 mb-5 relative overflow-hidden"
      style={{
        background: "linear-gradient(135deg, rgba(0,240,255,0.07), rgba(0,240,255,0.02) 60%, rgba(207,158,255,0.04))",
        border: "1px solid rgba(0,240,255,0.16)",
        minHeight: 108,
      }}
    >
      <NeuralHeartbeat />
      <div className="relative z-10">
        {/* Top strip */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <motion.span
              className="w-1.5 h-1.5 rounded-full inline-block"
              style={{ background: "#00F0FF" }}
              animate={{ boxShadow: ["0 0 3px #00F0FF", "0 0 9px #00F0FF", "0 0 3px #00F0FF"] }}
              transition={{ duration: 1.8, repeat: Infinity }}
            />
            <span className="font-mono text-[9px] tracking-[0.2em] text-slate-500 uppercase">
              Cortex · Workspace records
            </span>
          </div>
          <div className="font-mono text-[10px] tabular-nums" style={{ color: "rgba(0,240,255,0.45)" }}>
            {now.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" })}
            {" · "}
            {now.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
          </div>
        </div>

        <div className="flex items-start justify-between gap-4">
          <div className="flex-1 min-w-0">
            <h1 className="font-heading text-2xl sm:text-3xl font-black tracking-tight mb-1">
              {greeting}.
            </h1>
            <p className="text-sm text-slate-400 leading-relaxed max-w-md">
              <i className="fa-solid fa-wand-magic-sparkles text-[10px] mr-1.5" style={{ color: "#00F0FF" }} />
              {briefing}
            </p>
          </div>
          <div
            className="flex-shrink-0 w-11 h-11 rounded-2xl flex items-center justify-center"
            style={{ background: "rgba(0,240,255,0.1)", border: "1px solid rgba(0,240,255,0.22)" }}
          >
            <i className="fa-solid fa-infinity text-lg" style={{ color: "#00F0FF" }} />
          </div>
        </div>
      </div>
    </motion.div>
  );
}

// ── StatCard with count-up ────────────────────────────────────────────────
function StatCard({label,numericValue,total,color,icon,delay=0,sub,onClick}){
  const counted=useCountUp(numericValue,700,delay*1000+100);
  const known=numericValue!==null&&(total===undefined||total!==null);
  const display=known?(total===undefined?counted??numericValue:`${counted??numericValue}/${total}`):"—";
  const actual=known?(total===undefined?String(numericValue):`${numericValue}/${total}`):"Unavailable";
  return (
    <motion.button type="button" aria-label={label+": "+ actual}
      initial={{ opacity: 0, y: 12, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ delay, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
      className="glass-light rounded-2xl p-4 relative overflow-hidden cursor-pointer select-none text-left"
      style={{ border: `1px solid ${color}18` }}
      whileHover={{ scale: 1.03, borderColor: `${color}35`, transition: { duration: 0.14 } }}
      whileTap={{ scale: 0.97 }}
      onClick={onClick}
    >
      <div
        className="absolute -top-5 -right-5 w-20 h-20 rounded-full pointer-events-none"
        style={{ background: `radial-gradient(circle, ${color}1E, transparent 70%)` }}
      />
      <div className="flex items-center justify-between mb-2 relative">
        <span className="mono-label text-[9px] tracking-widest">{label}</span>
        <div className="w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0" style={{ background: `${color}15` }}>
          <i className={`fa-solid ${icon} text-[11px]`} style={{ color }} />
        </div>
      </div>
      <div className="font-heading text-2xl font-bold relative tabular-nums" style={{ color }}>{display}</div>
      {sub && <div className="text-[9px] font-mono text-slate-600 mt-0.5">{sub}</div>}
    </motion.button>
  );
}

// ── Quick app icon ────────────────────────────────────────────────────────
function QuickApp({ app, onClick, delay, onRemove, editing }) {
  return (
    <motion.div className="relative" initial={{ opacity: 0, scale: 0.7 }} animate={{ opacity: 1, scale: 1 }}
      transition={{ delay, duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
      <motion.button
        data-testid={`quick-${app.id}`} aria-label={"Open "+app.name}
        onClick={onClick}
        whileHover={{ scale: 1.08, y: -2 }}
        whileTap={{ scale: 0.88 }}
        className="w-full aspect-square rounded-xl flex flex-col items-center justify-center gap-1.5 transition-colors"
        style={{ background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.07)", minHeight: 52 }}
      >
        <i className={`fa-solid ${app.icon} text-base`} style={{ color: app.color }} />
        <span className="text-[9px] font-mono text-slate-400 uppercase tracking-wide leading-none truncate w-full text-center px-1">{app.name}</span>
      </motion.button>
      {editing && (
        <motion.button
          initial={{ scale: 0 }} animate={{ scale: 1 }}
          aria-label={"Remove "+app.name} onClick={(e) => { e.stopPropagation(); onRemove(app.id); }}
          className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full flex items-center justify-center"
          style={{ background: "#FF003C", border: "1px solid rgba(255,0,60,0.4)", zIndex: 10 }}
        >
          <i className="fa-solid fa-xmark text-[8px] text-white" />
        </motion.button>
      )}
    </motion.div>
  );
}

// ── Activity tooltip ──────────────────────────────────────────────────────
function ActivityTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;
  return (
    <div style={{ background: "rgba(6,8,18,0.97)", border: "1px solid rgba(0,240,255,0.2)", borderRadius: 10, padding: "6px 12px", fontFamily: "'JetBrains Mono',monospace", fontSize: 11, color: "#00F0FF" }}>
      {payload[0].payload?.date}: {Number.isSafeInteger(payload[0].value)?payload[0].value:"—"} retained records created
    </div>
  );
}

// ── ProgressBar ───────────────────────────────────────────────────────────
function ProgressBar({ pct, color = "#00F0FF" }) {
  return (
    <div className="mt-3 h-1.5 rounded-full overflow-hidden" style={{ background: "rgba(255,255,255,0.05)" }}>
      <motion.div className="h-full rounded-full" initial={{ width: 0 }} animate={{ width: `${pct??0}%` }}
        transition={{ duration: 0.9, ease: [0.22, 1, 0.36, 1], delay: 0.3 }}
        style={{ background: `linear-gradient(90deg, ${color}, #39FF14)` }} />
    </div>
  );
}

// ── StatusRow ─────────────────────────────────────────────────────────────
function StatusRow({name,status,delay}){
  const color=status==="complete"?"#39FF14":status==="capped"?"#FCEE09":"#94A3B8";
  const label=status==="complete"?"Records read":status==="capped"?"History capped":"Unavailable";
  return <motion.div initial={{opacity:0,x:-6}} animate={{opacity:1,x:0}} transition={{delay,duration:0.2}} className="flex items-center justify-between py-1.5" style={{borderBottom:"1px solid rgba(255,255,255,0.04)"}}>
    <span className="text-sm text-slate-300">{name}</span><div className="flex items-center gap-2">
      <motion.span aria-hidden="true" className="w-1.5 h-1.5 rounded-full" style={{background:color}} animate={{boxShadow:[`0 0 4px ${color}aa`,`0 0 10px ${color}`,`0 0 4px ${color}aa`]}} transition={{duration:2,repeat:Infinity}}/>
      <span className="font-mono text-xs" style={{color}}>{label}</span>
    </div>
  </motion.div>;
}

// ── Focus item ────────────────────────────────────────────────────────────
function FocusItem({ text, tag, color, icon, delay }) {
  return (
    <motion.div initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay, duration: 0.22 }}
      className="flex items-center gap-3 py-2 px-3 rounded-xl"
      style={{ background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.04)" }}
      whileHover={{ borderColor: "rgba(255,255,255,0.1)", background: "rgba(255,255,255,0.04)", transition: { duration: 0.12 } }}>
      <div className="w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0" style={{ background: `${color}13` }}>
        <i className={`fa-solid ${icon} text-[11px]`} style={{ color }} />
      </div>
      <span className="text-sm flex-1 text-slate-300 leading-snug">{text}</span>
      <span className="font-mono text-[9px] px-2 py-0.5 rounded-md flex-shrink-0"
        style={{ background: `${color}10`, color, border: `1px solid ${color}22` }}>{tag}</span>
    </motion.div>
  );
}

// ── AI Intelligence panel ─────────────────────────────────────────────────
function AIIntelligencePanel({totals,delay=0.44}){
 const measured=[{name:"Chat messages",value:totals.messages??null,color:"#00F0FF"},{name:"Cortex memories",value:totals.memories??null,color:"#CF9EFF"}];
 const sum=measured.every(p=>p.value!==null)?measured.reduce((n,p)=>n+p.value,0):null;
 return <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay,duration:0.32,ease:[0.22,1,0.36,1]}} className="glass-light rounded-2xl p-5" style={{border:"1px solid rgba(0,240,255,0.07)"}}>
   <div className="mono-label text-[10px] mb-0.5">// AI workspace</div><h3 className="font-heading text-lg font-bold mb-3">Retained records</h3>
   {measured.map((p,i)=><motion.div key={p.name} initial={{opacity:0,x:-4}} animate={{opacity:1,x:0}} transition={{delay:delay+0.06+i*0.05,duration:0.2}} className="mb-3">
     <div className="flex items-center justify-between mb-1"><span className="text-xs text-slate-300">{p.name}</span><span className="font-mono text-xs" style={{color:p.color}}>{p.value??"—"}</span></div>
     <div className="h-1 rounded-full overflow-hidden" style={{background:"rgba(255,255,255,0.05)"}}><motion.div className="h-full rounded-full" initial={{width:0}} animate={{width:`${sum>0?p.value/sum*100:0}%`}} transition={{duration:0.7}} style={{background:p.color}}/></div>
   </motion.div>)}
   <p className="text-[10px] font-mono text-slate-500">Record mix only. Provider usage and model health are not measured.</p>
 </motion.div>;
}

// ── App picker modal ──────────────────────────────────────────────────────
function AppPickerModal({ current, onSave, onClose }) {
  const [selected, setSelected] = useState(current);
  const allApps = APP_META.filter(a => a.id !== "settings");
  const atLimit = selected.length >= QUICK_APP_LIMIT;
  const toggle = (id) => setSelected(s => s.includes(id) ? s.filter(x => x !== id) : s.length < QUICK_APP_LIMIT ? [...s, id] : s);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background: "rgba(0,0,0,0.72)", backdropFilter: "blur(8px)" }} onClick={onClose}>
      <motion.div initial={{ opacity: 0, scale: 0.88 }} animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 380, damping: 28 }}
        className="w-full max-w-sm rounded-2xl overflow-hidden"
        style={{ background: "rgba(6,8,16,0.98)", border: "1px solid rgba(0,240,255,0.18)", boxShadow: "0 32px 80px rgba(0,0,0,0.85)" }}
        onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between p-4" style={{ borderBottom: "1px solid rgba(255,255,255,0.07)" }}>
          <div>
            <div className="mono-label text-[9px]">// Quick Launch</div>
            <h3 className="font-heading text-lg font-bold">Customize Apps</h3><p className="text-[10px] text-slate-400">Current account session only.</p>
            <p aria-live="polite" className="text-[10px] text-slate-400">{selected.length} of {QUICK_APP_LIMIT} selected.{atLimit ? " Remove one to add another." : ""}</p>
          </div>
          <button onClick={onClose} className="neon-btn !py-1 !px-2.5"><i className="fa-solid fa-xmark text-xs" /></button>
        </div>
        <div className="p-4 grid grid-cols-4 gap-2 max-h-64 overflow-y-auto scrollbar-none">
          {allApps.map(app => (
            <motion.button key={app.id} onClick={() => toggle(app.id)} whileTap={{ scale: 0.9 }}
              aria-pressed={selected.includes(app.id)} disabled={atLimit && !selected.includes(app.id)}
              className="aspect-square rounded-xl flex flex-col items-center justify-center gap-1 relative disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ background: selected.includes(app.id) ? `${app.color}13` : "rgba(255,255,255,0.03)", border: selected.includes(app.id) ? `1px solid ${app.color}40` : "1px solid rgba(255,255,255,0.06)" }}>
              <i className={`fa-solid ${app.icon} text-sm`} style={{ color: app.color }} />
              <span className="text-[8px] font-mono text-slate-400 leading-none text-center px-1 truncate w-full">{app.name}</span>
              {selected.includes(app.id) && (
                <div className="absolute top-1 right-1 w-3.5 h-3.5 rounded-full flex items-center justify-center" style={{ background: app.color }}>
                  <i className="fa-solid fa-check text-[7px] text-black" />
                </div>
              )}
            </motion.button>
          ))}
        </div>
        <div className="p-4 flex gap-2" style={{ borderTop: "1px solid rgba(255,255,255,0.07)" }}>
          <button onClick={onClose} className="neon-btn flex-1 justify-center">Cancel</button>
          <button onClick={() => { onSave(selected); onClose(); }} className="neon-btn primary flex-1 justify-center">Save</button>
        </div>
      </motion.div>
    </div>
  );
}

// ── Dashboard ─────────────────────────────────────────────────────────────
export default function Dashboard() {
  const {openApp}=useOS();
  const [recordSnapshot,setSnapshot]=useState(null),[requestStatus,setStatus]=useState("loading");
  const [now,setNow]=useState(()=>new Date());
  const [quickIds,setQuickIds]=useState(()=>getQuickApps(getAuthToken()));
  const [editingQuick,setEditingQuick]=useState(false),[showPicker,setShowPicker]=useState(false);
  const mounted=useRef(false),scope=useRef(getAuthToken()),request=useRef(null);
  const requestedDate=localDateKey(now);
  const snapshot=recordSnapshot?.focus.date===requestedDate&&scope.current===getAuthToken()?recordSnapshot:null;
  const status=requestStatus==="loaded"&&!snapshot?"loading":requestStatus;
  const dateRef=useRef(requestedDate);
  const load=useCallback(async(dateKey)=>{
    request.current?.abort();
    const token=scope.current;
    setSnapshot(null);
    if(!token||getAuthToken()!==token){setStatus("unavailable");return;}
    const ctrl=new AbortController();request.current=ctrl;setStatus("loading");
    const current=()=>mounted.current&&request.current===ctrl&&!ctrl.signal.aborted&&scope.current===token&&getAuthToken()===token;
    try{
      const result=normalizeDashboard(await dashboardSnapshot(dateKey,token,ctrl.signal),dateKey);
      if(current()){setSnapshot(result);setStatus("loaded");}
    }catch{if(current()){setSnapshot(null);setStatus("unavailable");}}
  },[]);
  useEffect(()=>{
    mounted.current=true;scope.current=getAuthToken();load(dateRef.current);
    const timer=setInterval(()=>setNow(new Date()),1000);
    const auth=()=>{
      const next=getAuthToken();if(scope.current===next)return;
      request.current?.abort();scope.current=next;clearQuickApps();
      setQuickIds(getQuickApps(next));setEditingQuick(false);setShowPicker(false);
      setSnapshot(null);load(dateRef.current);
    };
    window.addEventListener("omniverse:auth-changed",auth);window.addEventListener("storage",auth);
    return()=>{mounted.current=false;request.current?.abort();clearInterval(timer);window.removeEventListener("omniverse:auth-changed",auth);window.removeEventListener("storage",auth);};
  },[load]);
  useEffect(()=>{if(dateRef.current!==requestedDate){dateRef.current=requestedDate;load(requestedDate);}},[requestedDate,load]);

  const saveQuick=ids=>{
    const token=scope.current;if(!token||token!==getAuthToken())return;
    const valid=normalizeQuick(ids);quickSession={scope:token,ids:valid};setQuickIds(valid);
  };
  const removeQuickApp=id=>saveQuick(quickIds.filter(x=>x!==id));
  const totals=snapshot?.totals??{};
  const tasks=snapshot?.tasks;
  const completionPct=completionPercent(tasks);
  const quickApps=quickIds.map(id=>APP_META.find(a=>a.id===id)).filter(Boolean);
  const pctColor=completionPct===null?"#64748B":completionPct>=80?"#39FF14":completionPct>=40?"#FCEE09":"#FF003C";
  const STATS=[
    {label:"Notes",numericValue:totals.notes??null,color:"#FCEE09",icon:"fa-note-sticky",sub:"retained",onClick:()=>openApp("notes")},
    {label:"Tasks",numericValue:tasks?.done??null,total:tasks?.total??null,color:"#00F0FF",icon:"fa-list-check",sub:"completed / retained",onClick:()=>openApp("tasks")},
    {label:"Events",numericValue:totals.events??null,color:"#FF003C",icon:"fa-calendar",sub:"retained",onClick:()=>openApp("calendar")},
    {label:"Memories",numericValue:totals.memories??null,color:"#C778DD",icon:"fa-brain",sub:"stored",onClick:()=>openApp("memory")},
  ];
  const sourceStatus=metric=>snapshot?.sources[metric]??"unavailable";
  const partial=!!snapshot&&(Object.values(snapshot.totals).some(v=>v===null)||snapshot.period===null||snapshot.tasks===null||
    [snapshot.focus.tasks.status,snapshot.focus.events.status].some(v=>v!=="complete"));

  return (
    <div className="w-full h-full overflow-y-auto p-4 sm:p-6 text-white scrollbar-none" data-testid="dashboard-app">

      {/* Cinematic Cortex Banner */}
      <CortexBanner now={now} status={status} partial={partial} />
      <div className="flex flex-wrap gap-3 items-center mb-4 text-xs text-slate-400">
        <button type="button" onClick={()=>load(requestedDate)} className="neon-btn">Refresh</button>
        <span role="status">{status==="loading"?"Loading workspace records":status==="unavailable"?"Workspace snapshot unavailable":partial?"Partial retained-record snapshot":"Retained-record snapshot loaded"}</span>
        {snapshot&&<span>Snapshot {snapshot.asOf} (UTC)</span>}
      </div>

      {/* Stat cards — clickable, with count-up animation */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {STATS.map((s, i) => <StatCard key={s.label} {...s} delay={i * 0.07} />)}
      </div>

      {/* Row 2: Open work and dated events + Activity Chart */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
        {/* Open work and dated events */}
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.28, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="glass-light rounded-2xl p-5 md:col-span-2" style={{ border: "1px solid rgba(255,255,255,0.05)" }}>
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="mono-label text-[10px]">// Cortex</div>
              <h3 className="font-heading text-lg font-bold">Open work and dated events</h3>
            </div>
            <span className="text-[9px] font-mono px-2 py-1 rounded-lg"
              style={{ background: "rgba(0,240,255,0.08)", color: "#00F0FF" }}>
              {requestedDate}
            </span>
          </div>
          <div className="space-y-1.5">
            <div className="font-mono text-[10px] text-slate-500">Open tasks (up to four; not due-date ranked)</div>
            {snapshot?.focus.tasks.items.map((f,i)=><FocusItem key={f.id} text={f.title} tag={f.state==="doing"?"Doing":"Todo"} color="#39FF14" icon="fa-list-check" delay={0.32+i*0.04}/>)}
            {snapshot?.focus.tasks.status==="complete"&&snapshot.focus.tasks.items.length===0?<p className="text-xs text-slate-400">No open tasks returned.</p>:snapshot?.focus.tasks.status!=="complete"&&<p data-testid="dashboard-task-focus-status" className="text-xs text-slate-400">Open task list {snapshot?.focus.tasks.status??"unavailable"}.</p>}
            <div className="font-mono text-[10px] text-slate-500 mt-3">Events dated {requestedDate} (time as recorded)</div>
            {snapshot?.focus.events.items.map((f,i)=><FocusItem key={f.id} text={f.title} tag={f.time??"No time"} color="#FF003C" icon="fa-calendar" delay={0.32+i*0.04}/>)}
            {snapshot?.focus.events.status==="complete"&&snapshot.focus.events.items.length===0?<p className="text-xs text-slate-400">No events recorded for this date.</p>:snapshot?.focus.events.status!=="complete"&&<p data-testid="dashboard-event-focus-status" className="text-xs text-slate-400">Event list {snapshot?.focus.events.status??"unavailable"}.</p>}
          </div>
        </motion.div>

        {/* Activity sparkline */}
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.33, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="glass-light rounded-2xl p-5" style={{ border: "1px solid rgba(255,255,255,0.05)" }}>
          <div className="mono-label text-[10px] mb-0.5">// Activity</div>
          <h3 className="font-heading text-lg font-bold mb-2">14-day trend</h3>
          <div className="h-28">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={snapshot?.days??[]} margin={{ top: 2, right: 2, bottom: 0, left: -24 }}>
                <defs>
                  <linearGradient id="actGrad3" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#00F0FF" stopOpacity={0.45} />
                    <stop offset="100%" stopColor="#00F0FF" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <Tooltip content={<ActivityTooltip />} cursor={{ stroke: "rgba(0,240,255,0.18)", strokeWidth: 1 }} />
                <Area dataKey="y" stroke="#00F0FF" fill="url(#actGrad3)" strokeWidth={1.8} dot={false}
                  isAnimationActive={!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches} animationDuration={1200} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-2 text-[10px] font-mono text-slate-500">
            {snapshot?.period==null?"14-day total unavailable":snapshot.period+" retained records created · UTC"}
          </div>
        </motion.div>
      </div>

      {/* Row 3: Quick Launch + System Status + AI Intelligence */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">

        {/* Quick launch */}
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.36, duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
          className="glass-light rounded-2xl p-5" style={{ border: "1px solid rgba(255,255,255,0.05)" }}>
          <div className="flex items-center justify-between mb-3">
            <div>
              <div className="mono-label text-[10px]">// Quick Launch</div>
              <h3 className="font-heading text-lg font-bold">Apps</h3>
            </div>
            <div className="flex gap-1.5">
              {editingQuick && (
                <button aria-label="Add quick launch apps" onClick={() => setShowPicker(true)} className="neon-btn !py-1 !px-2 text-[10px]">
                  <i className="fa-solid fa-plus" />
                </button>
              )}
              <button aria-label={editingQuick?"Finish quick launch editing":"Edit quick launch"} onClick={() => setEditingQuick(e => !e)} className="neon-btn !py-1 !px-2 text-[10px]"
                style={editingQuick ? { borderColor: "rgba(0,240,255,0.4)", color: "#00F0FF" } : {}}>
                <i className={`fa-solid ${editingQuick ? "fa-check" : "fa-pen"} text-[9px]`} />
              </button>
            </div>
          </div>
          <div className="grid grid-cols-5 gap-2">
            {quickApps.map((app, i) => (
              <QuickApp key={app.id} app={app} onClick={() => { if (!editingQuick) openApp(app.id); }}
                delay={0.38 + i * 0.03} editing={editingQuick} onRemove={removeQuickApp} />
            ))}
          </div>
        </motion.div>

        {/* System status */}
        <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.4, duration: 0.3 }}
          className="glass-light rounded-2xl p-5" style={{ border: "1px solid rgba(255,255,255,0.05)" }}>
          <div className="mono-label text-[10px] mb-0.5">// System Status</div>
          <h3 className="font-heading text-lg font-bold mb-3">Record sources</h3>
          {[["notes","Notes"],["tasks","Tasks"],["events","Events"],["memories","Cortex memories"],["messages","Chat messages"]].map(([key,name],i)=><StatusRow key={key} name={name} status={sourceStatus(key)} delay={0.42+i*0.06}/>)}
          <p className="text-[10px] font-mono text-slate-500 mt-2">Service uptime is not measured here.</p>
        </motion.div>

        {/* AI Intelligence */}
        <AIIntelligencePanel totals={totals} delay={0.44} />
      </div>

      {/* Row 4: Productivity score */}
      <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5, duration: 0.3 }}
        className="glass-light rounded-2xl p-5 mb-4" style={{ border: "1px solid rgba(255,255,255,0.05)" }}>
        <div className="flex items-start justify-between gap-4">
          <div className="flex-1">
            <div className="mono-label text-[10px] mb-0.5">// Workspace Analytics</div>
            <h3 className="font-heading text-lg font-bold mb-2">Recorded task completion</h3>
            <div className="flex items-end gap-3">
              <div className="font-mono text-4xl font-bold tabular-nums" style={{ color: pctColor }}>
                {completionPct===null?"—":completionPct+"%"}
              </div>
              <div className="mb-1">
                <div className="text-xs text-slate-400">task completion</div>
                <div className="text-[10px] font-mono text-slate-500">{tasks?tasks.done+" of "+tasks.total+" done":"Task counts unavailable"}</div>
              </div>
            </div>
            <ProgressBar pct={completionPct} color={pctColor} />
          </div>
          <div className="flex-shrink-0 text-right">
            <div className="flex items-center gap-1.5 mb-1 justify-end">
              <i className="fa-solid fa-wand-magic-sparkles text-[10px]" style={{ color: "#00F0FF" }} />
              <span className="font-mono text-[9px] text-slate-500 uppercase tracking-widest">Cortex</span>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed max-w-xs text-right">
              {tasks?(tasks.total===0?"No retained tasks; completion percentage is undefined.":tasks.open+" open tasks"+(tasks.other?"; "+tasks.other+" with other or unknown status":"")+". Not a productivity rating."):"Completion unavailable; no rating inferred."}
            </p>
          </div>
        </div>
      </motion.div>

      {/* App picker modal */}
      <AnimatePresence>
        {showPicker && (
          <AppPickerModal current={quickIds} onSave={saveQuick} onClose={() => setShowPicker(false)} />
        )}
      </AnimatePresence>
    </div>
  );
}
