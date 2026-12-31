import React, { useEffect, useState, useCallback, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import * as SelectPrimitive from "@radix-ui/react-select";
import { api, getAuthToken } from "../lib/api";
import { ledgerSummary, parsePaise, formatPaise, utcDate, validateEntry, matchingReceipt } from "../lib/financeLedger";
import { toast } from "sonner";
import {
  BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell,
  AreaChart, Area, PieChart, Pie,
} from "recharts";

/* ── Data ─────────────────────────────────────────────────────────────────── */


const CATEGORIES = [
  { value:"food",          label:"Food",          icon:"🍜", color:"#00F0FF" },
  { value:"transport",     label:"Transport",      icon:"🚌", color:"#FCEE09" },
  { value:"shopping",      label:"Shopping",       icon:"🛍️", color:"#FF003C" },
  { value:"rent",          label:"Rent",           icon:"🏠", color:"#C778DD" },
  { value:"salary",        label:"Salary",         icon:"💼", color:"#39FF14" },
  { value:"freelance",     label:"Freelance",      icon:"💻", color:"#FF6B35" },
  { value:"entertainment", label:"Entertainment",  icon:"🎮", color:"#00F0FF" },
  { value:"health",        label:"Health",         icon:"💊", color:"#F472B6" },
  { value:"utilities",     label:"Utilities",      icon:"⚡", color:"#60A5FA" },
  { value:"savings",       label:"Savings",        icon:"🏦", color:"#39FF14" },
];

const TYPES = [
  { value:"expense", label:"Expense", color:"#FF003C", icon:"fa-arrow-trend-down" },
  { value:"income",  label:"Income",  color:"#39FF14", icon:"fa-arrow-trend-up"   },
];

/* ── CyberSelect (fixed Radix UI render) ─────────────────────────────────── */
function CyberSelect({ value, onValueChange, options, placeholder }) {
  return (
    <SelectPrimitive.Root value={value} onValueChange={onValueChange}>
      <SelectPrimitive.Trigger
        className="input-cyber flex items-center justify-between gap-2 cursor-pointer"
        style={{ userSelect:"none" }}>
        <SelectPrimitive.Value placeholder={placeholder}>
          {(() => {
            const opt = options.find(o=>o.value===value);
            if (!opt) return placeholder;
            return (
              <span className="flex items-center gap-2">
                {opt.emoji && <span>{opt.emoji}</span>}
                {opt.icon && !opt.emoji && <i className={`fa-solid ${opt.icon} text-[11px]`} style={{ color:opt.color }}/>}
                {opt.label}
              </span>
            );
          })()}
        </SelectPrimitive.Value>
        <SelectPrimitive.Icon>
          <i className="fa-solid fa-chevron-down text-[9px] opacity-40 flex-shrink-0"/>
        </SelectPrimitive.Icon>
      </SelectPrimitive.Trigger>
      <SelectPrimitive.Portal>
        <SelectPrimitive.Content position="popper" sideOffset={6} style={{
          background:"rgba(8,10,18,0.97)", backdropFilter:"blur(28px)",
          border:"1px solid rgba(0,240,255,0.18)", borderRadius:14, padding:"6px",
          boxShadow:"0 20px 60px rgba(0,0,0,0.75)", zIndex:9999, minWidth:200,
        }}>
          <SelectPrimitive.Viewport>
            {options.map(opt=>(
              <SelectPrimitive.Item key={opt.value} value={opt.value}
                style={{ outline:"none", listStyle:"none" }}>
                <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between",
                  gap:10, padding:"8px 12px", borderRadius:9, cursor:"pointer",
                  fontFamily:"'Outfit',sans-serif", fontSize:13, color:"rgba(255,255,255,0.85)" }}
                  onMouseEnter={e=>{ e.currentTarget.style.background="rgba(255,255,255,0.05)"; }}
                  onMouseLeave={e=>{ e.currentTarget.style.background="transparent"; }}>
                  <span style={{ display:"flex", alignItems:"center", gap:10 }}>
                    {opt.emoji && <span style={{ fontSize:15 }}>{opt.emoji}</span>}
                    {opt.icon && !opt.emoji && <i className={`fa-solid ${opt.icon} text-[11px]`} style={{ color:opt.color, width:14 }}/>}
                    <SelectPrimitive.ItemText>{opt.label}</SelectPrimitive.ItemText>
                  </span>
                  <SelectPrimitive.ItemIndicator>
                    <i className="fa-solid fa-check text-[10px]" style={{ color:opt.color||"#00F0FF" }}/>
                  </SelectPrimitive.ItemIndicator>
                </div>
              </SelectPrimitive.Item>
            ))}
          </SelectPrimitive.Viewport>
        </SelectPrimitive.Content>
      </SelectPrimitive.Portal>
    </SelectPrimitive.Root>
  );
}

/* ── Helpers ─────────────────────────────────────────────────────────────── */
function WealthCard({ label, value, color, icon, sub }) {
  return (
    <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}}
      className="rounded-2xl p-4 relative overflow-hidden"
      style={{ background:`linear-gradient(135deg, ${color}0A, rgba(6,8,16,0.6))`, border:`1px solid ${color}22` }}
      whileHover={{ scale:1.02, transition:{ duration:0.15 } }}>
      <div className="absolute -top-4 -right-4 w-14 h-14 rounded-full pointer-events-none"
        style={{ background:`radial-gradient(circle, ${color}20, transparent 70%)` }}/>
      <div className="flex items-center justify-between mb-2">
        <span className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">{label}</span>
        <div className="w-7 h-7 rounded-xl flex items-center justify-center" style={{ background:`${color}18` }}>
          <i className={`fa-solid ${icon} text-[11px]`} style={{ color }}/>
        </div>
      </div>
      <div className="font-heading text-2xl font-bold tracking-tight" style={{ color }}>
        {formatPaise(value)}
      </div>
      {sub && <div className="text-[9px] font-mono text-slate-500 mt-0.5">{sub}</div>}
    </motion.div>
  );
}

function ChartTooltip({ active, payload }) {
  if (!active||!payload?.length) return null;
  return (
    <div style={{ background:"rgba(8,10,18,0.95)", border:"1px solid rgba(0,240,255,0.2)", borderRadius:10, padding:"8px 12px", fontFamily:"'JetBrains Mono',monospace", fontSize:11 }}>
      <div style={{ color:"#94A3B8", textTransform:"uppercase", letterSpacing:"0.08em", marginBottom:2 }}>{payload[0]?.payload?.name}</div>
      <div style={{ color:"#00F0FF", fontWeight:700 }}>{formatPaise(Math.round(payload[0]?.value*100))}</div>
    </div>
  );
}

function AIInsight({ text, type="info" }) {
  const colors = { info:"#00F0FF", warn:"#FCEE09", good:"#39FF14", bad:"#FF003C" };
  const icons  = { info:"fa-wand-magic-sparkles", warn:"fa-triangle-exclamation", good:"fa-circle-check", bad:"fa-circle-xmark" };
  const col = colors[type]||colors.info;
  return (
    <motion.div initial={{opacity:0,x:-6}} animate={{opacity:1,x:0}}
      className="flex items-start gap-2.5 p-3 rounded-xl"
      style={{ background:`${col}08`, border:`1px solid ${col}18` }}>
      <i className={`fa-solid ${icons[type]} text-[11px] mt-0.5 flex-shrink-0`} style={{ color:col }}/>
      <p className="text-[11px] text-slate-300 leading-relaxed">{text}</p>
    </motion.div>
  );
}

function GoalBar({ label, current, target, color }) {
  const pct = Math.max(0, Math.min((current/target)*100, 100));
  const rounded = pct.toFixed(0);
  const actualRounded = ((current/target)*100).toFixed(0);
  const progressLabel = current>target
    ? `${actualRounded==="100"?"Over 100":actualRounded}% of goal · exceeded by ${formatPaise(current-target)}`
    : current<target&&rounded==="100" ? "Under 100% of goal" : `${rounded}% of goal`;
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-300">{label}</span>
        <span className="font-mono text-xs" style={{ color }}>{formatPaise(current)} / {formatPaise(target)}</span>
      </div>
      <div className="h-2 rounded-full overflow-hidden" style={{ background:"rgba(255,255,255,0.05)" }}>
        <motion.div className="h-full rounded-full"
          initial={{width:0}} animate={{width:`${pct}%`}}
          transition={{ duration:0.9, ease:[0.22,1,0.36,1], delay:0.2 }}
          style={{ background:`linear-gradient(90deg, ${color}, ${color}80)`, boxShadow:`0 0 8px ${color}40` }}/>
      </div>
      <div data-testid="finance-goal-progress" className="text-[10px] font-mono text-slate-600">{progressLabel}</div>
    </div>
  );
}

/* ── Finance ─────────────────────────────────────────────────────────────── */
const TABS = [
  { id:"overview",  label:"Overview",  icon:"fa-chart-pie"    },
  { id:"cashflow",  label:"Cashflow",  icon:"fa-chart-line"   },
  { id:"goals",     label:"Goals",     icon:"fa-bullseye"     },
  { id:"add",       label:"Add",       icon:"fa-plus"         },
];

export default function Finance() {
  const [rows,setRows]=useState(null);
  const [tab,setTab]=useState("overview");
  const [form,setForm]=useState(()=>({title:"",amount:"",category:"food",type:"expense",date:utcDate()}));
  const [adding,setAdding]=useState(false);
  const [status,setStatus]=useState("Loading recorded transactions…");
  const [target,setTarget]=useState("");
  const [uncertain,setUncertain]=useState(false);
  const mounted=useRef(false),scope=useRef(getAuthToken()),request=useRef(null),mutation=useRef(null);
  const current=useCallback((token)=>mounted.current&&token&&scope.current===token&&getAuthToken()===token,[]);
  const load=useCallback(async()=>{
    request.current?.abort();
    const token=scope.current;
    if(!current(token)){setRows(null);setStatus("Sign in to view transactions.");return;}
    const ctrl=new AbortController();request.current=ctrl;
    setRows(null);setStatus("Loading recorded transactions…");
    try {
      const response=await api.get("/transactions",{expectedAuthScope:token,signal:ctrl.signal});
      if(!current(token)||ctrl.signal.aborted||request.current!==ctrl)return;
      if(!Array.isArray(response.data))throw Error("Invalid ledger");
      setRows(response.data);setStatus("");
    } catch {
      if(current(token)&&!ctrl.signal.aborted&&request.current===ctrl){setRows(null);setStatus("Transactions unavailable. Refresh to retry.");}
    }
  },[current]);
  useEffect(()=>{
    mounted.current=true;scope.current=getAuthToken();load();
    const auth=()=>{
      if(scope.current===getAuthToken())return;
      request.current?.abort();mutation.current?.abort();mutation.current=null;
      scope.current=getAuthToken();setRows(null);setTarget("");setAdding(false);setUncertain(false);
      setForm({title:"",amount:"",category:"food",type:"expense",date:utcDate()});setTab("overview");load();
    };
    window.addEventListener("omniverse:auth-changed",auth);
    return()=>{mounted.current=false;request.current?.abort();mutation.current?.abort();mutation.current=null;window.removeEventListener("omniverse:auth-changed",auth);};
  },[load]);
  const add=async()=>{
    const entry=validateEntry(form),token=scope.current;
    if(!entry||!current(token)||mutation.current||uncertain)return;
    const ctrl=new AbortController();mutation.current=ctrl;setAdding(true);
    try {
      const result=await api.post("/transactions",entry,{expectedAuthScope:token,signal:ctrl.signal});
      if(!current(token)||ctrl.signal.aborted)return;
      if(!matchingReceipt(result.data,entry))throw Error("Unconfirmed receipt");
      setForm(f=>({...f,title:"",amount:""}));setTab("overview");toast.success("Transaction acknowledged. Refreshing records.");await load();
    }catch{
      if(current(token)&&!ctrl.signal.aborted){
        setUncertain(true);toast.error("Add not confirmed. Refresh and check recent records before attempting another entry.");
      }
    }finally{if(mutation.current===ctrl){mutation.current=null;if(current(token))setAdding(false);}}
  };
  const del=async(id)=>{
    const token=scope.current;
    if(!current(token)||mutation.current||!window.confirm("Delete this recorded transaction?"))return;
    const ctrl=new AbortController();mutation.current=ctrl;setAdding(true);
    try{
      const result=await api.delete("/transactions/"+encodeURIComponent(id),{expectedAuthScope:token,signal:ctrl.signal});
      if(!current(token)||ctrl.signal.aborted)return;
      if(result.data?.ok!==true)throw Error("Unconfirmed deletion");
      await load();
    }catch{
      if(current(token)&&!ctrl.signal.aborted){toast.error("Deletion not confirmed. Refresh to check records.");await load();}
    }finally{if(mutation.current===ctrl){mutation.current=null;if(current(token))setAdding(false);}}
  };
  const summary=rows===null?null:ledgerSummary(rows,utcDate(),CATEGORIES);
  const complete=summary&&!summary.partial;
  const income=complete?summary.income:null,expense=complete?summary.expense:null,net=complete?summary.net:null;
  const burnRate=complete?summary.burnRate:null,savingsRate=complete?summary.savingsRate:null;
  const byCat=complete?summary.byCat:[],pieCat=byCat,sparklineData=complete?summary.sparkline:[];
  const txns=summary?.recent??[];
  const catInfo=v=>CATEGORIES.find(c=>c.value===v);
  const typeInfo=v=>TYPES.find(t=>t.value===v);
  const catOpts=CATEGORIES.map(c=>({...c,emoji:c.icon})),typeOpts=TYPES.map(t=>({...t}));
  const share=income>0?expense/income*100:null;
  const wsColor=share!==null&&expense<=income?"#39FF14":"#FCEE09";
  const insights=complete?(summary.monthCount?[
    {text:"Recorded income minus recorded expenses: "+formatPaise(net)+". This excludes unrecorded finances and is not a bank balance.",type:net>=0?"good":"warn"},
    {text:"Daily recorded spending: "+formatPaise(burnRate)+" per elapsed UTC calendar day.",type:"info"}
  ]:[{text:"No recorded transactions for this month to date.",type:"info"}]):[];
  return (
    <div className="flex flex-col h-full text-white" data-testid="finance-app"
      style={{ background:"linear-gradient(135deg, rgba(57,255,20,0.02) 0%, transparent 60%)" }}>

      {/* Header */}
      <div className="flex-shrink-0 px-5 pt-4 pb-3 flex items-center justify-between"
        style={{ borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
        <div>
          <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-slate-500 mb-0.5">// Recorded ledger · INR</div>
          <h2 className="font-heading text-2xl font-black tracking-tight" style={{ color:"#39FF14" }}>Finance</h2>
        </div>
        {/* Wealth score ring */}
        <div className="flex flex-col items-center">
          <div className="relative w-14 h-14">
            <svg width={56} height={56} viewBox="0 0 56 56">
              <circle cx={28} cy={28} r={23} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={5}/>
              <motion.circle cx={28} cy={28} r={23} fill="none" stroke={wsColor} strokeWidth={5}
                strokeLinecap="round"
                initial={{ strokeDasharray:"0 145" }}
                animate={{ strokeDasharray:`${(Math.min(100,share??0)/100)*144.5} 145` }}
                transition={{ duration:1.2, delay:0.3, ease:[0.22,1,0.36,1] }}
                style={{ transform:"rotate(-90deg)", transformOrigin:"center", filter:`drop-shadow(0 0 4px ${wsColor}80)` }}/>
              <text x="50%" y="52%" textAnchor="middle" dominantBaseline="middle"
                fill={wsColor} fontSize={share>100?10:13} fontWeight={800} fontFamily="'JetBrains Mono',monospace">
                {share===null?"—":share>100?"100%+":Math.round(share)+"%"}
              </text>
            </svg>
          </div>
          <div className="font-mono text-[8px] uppercase tracking-widest text-slate-500 mt-0.5">Spend / income{share!==null&&share>100?" · "+share.toFixed(1)+"%":""}</div>
        </div>
      </div>

      {/* Tab bar */}
      <div className="flex gap-1 px-5 py-2.5 overflow-x-auto" style={{ borderBottom:"1px solid rgba(255,255,255,0.05)" }}>
        {TABS.map(t=>(
          <button key={t.id} onClick={()=>setTab(t.id)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-mono transition-all flex-shrink-0"
            style={{ background:tab===t.id?"rgba(57,255,20,0.12)":"rgba(255,255,255,0.04)", border:tab===t.id?"1px solid rgba(57,255,20,0.28)":"1px solid rgba(255,255,255,0.06)", color:tab===t.id?"#39FF14":"rgba(255,255,255,0.45)", cursor:"pointer" }}>
            <i className={`fa-solid ${t.icon} text-[10px]`}/>{t.label}
          </button>
        ))}
      </div>

      <div className="px-5 py-2 flex flex-wrap items-center gap-2 text-xs text-slate-400">
        <span>{summary?.month||utcDate().slice(0,7)} · month to date (UTC)</span>
        <button type="button" onClick={load} disabled={adding} className="neon-btn">Refresh</button>
        {status&&<span role="status">{status}</span>}
        {summary?.partial&&<span role="status">Incomplete ledger: totals and charts unavailable ({summary.invalid} invalid or duplicate entries; 200-record retrieval limit).</span>}
        {summary?.futureCount>0&&<span>{summary.futureCount} future-dated entries excluded from totals.</span>}
      </div>
      {/* Body */}
      <div className="flex-1 overflow-y-auto scrollbar-none">
        <AnimatePresence mode="wait">

          {tab==="overview" && (
            <motion.div key="overview" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:0.25}} className="p-4 sm:p-5 space-y-4">

              {/* KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <WealthCard label="Total Income"  value={income}   color="#39FF14" icon="fa-arrow-trend-up"   sub="Recorded month to date"/>
                <WealthCard label="Total Expense" value={expense}  color="#FF003C" icon="fa-arrow-trend-down" sub="Recorded month to date"/>
                <WealthCard label="Recorded Surplus"   value={net}      color={net>=0?"#00F0FF":"#FF003C"} icon="fa-coins" sub="Income less expense"
                  className="col-span-2 sm:col-span-1"/>
              </div>

              {/* Burn rate + savings */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl p-3" style={{ background:"rgba(255,255,255,0.025)", border:"1px solid rgba(255,255,255,0.06)" }}>
                  <div className="font-mono text-[9px] uppercase tracking-widest text-slate-500 mb-1">Daily Burn</div>
                  <div className="font-heading text-xl font-bold" style={{ color:"#FCEE09" }}>{formatPaise(burnRate)}<span className="text-sm font-normal text-slate-500">/day</span></div>
                </div>
                <div className="rounded-xl p-3" style={{ background:"rgba(255,255,255,0.025)", border:"1px solid rgba(255,255,255,0.06)" }}>
                  <div className="font-mono text-[9px] uppercase tracking-widest text-slate-500 mb-1">Recorded Surplus Rate</div>
                  <div className="font-heading text-xl font-bold" style={{ color:savingsRate>=0?"#39FF14":"#FF003C" }}>{savingsRate===null?"—":savingsRate.toFixed(1)+"%"}</div>
                </div>
              </div>

              {/* Category bar chart */}
              <div className="rounded-2xl p-4" style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)" }}>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-3">// Spending by Category</div>
                {!complete&&<p className="text-xs text-slate-400">Category totals unavailable.</p>}
                <div className="h-40">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={byCat} margin={{top:2,right:4,bottom:0,left:-18}}>
                      <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false}/>
                      <XAxis dataKey="name" tick={{fill:"#64748B",fontSize:9,fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false}/>
                      <YAxis tick={{fill:"#64748B",fontSize:9,fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false}/>
                      <Tooltip content={<ChartTooltip/>} cursor={{fill:"rgba(255,255,255,0.03)"}}/>
                      <Bar dataKey="amount" radius={[6,6,0,0]} maxBarSize={28}>
                        {byCat.map((_,i)=><Cell key={i} fill={byCat[i].color} fillOpacity={0.85}/>)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* AI Insights */}
              <div className="space-y-2">
                <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-slate-600">// Ledger observations</div>
                {insights.map((ins,i)=><AIInsight key={i} {...ins}/>)}
              </div>

              {/* Transaction list */}
              <div>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-2">// Recent Transactions</div>
                <div className="space-y-1.5">
                  <AnimatePresence initial={false}>
                    {txns.slice(0,8).map(t=>{
                      const ci=catInfo(t.category); const ti=typeInfo(t.type);
                      return (
                        <motion.div key={t.id}
                          initial={{opacity:0,y:-6,scale:0.98}} animate={{opacity:1,y:0,scale:1}} exit={{opacity:0,x:20,scale:0.96}}
                          transition={{duration:0.2,ease:[0.22,1,0.36,1]}}
                          className="group flex items-center gap-3 rounded-xl px-3 py-2.5"
                          style={{ background:"rgba(255,255,255,0.025)", border:"1px solid rgba(255,255,255,0.05)" }}
                          onMouseEnter={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.10)";}}
                          onMouseLeave={e=>{e.currentTarget.style.borderColor="rgba(255,255,255,0.05)";}}>
                          <div className="w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 text-sm"
                            style={{ background:`${ci?.color??"#00F0FF"}14` }}>
                            {ci?.icon??"💸"}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="text-sm font-medium truncate">{t.title}</div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] font-mono text-slate-500 uppercase">{t.category}</span>
                              <span className="text-slate-700 text-[10px]">·</span>
                              <span className="text-[10px] font-mono text-slate-600">{t.date}</span>
                            </div>
                          </div>
                          <div className="flex items-center gap-2 flex-shrink-0">
                            <span className="font-mono font-bold text-sm" style={{ color:ti?.color??"#fff" }}>
                              {t.type==="income"?"+":"−"}{formatPaise(t.paise)}
                            </span>
                            <motion.button whileTap={{scale:0.85}} aria-label={"Delete "+t.title} disabled={adding} onClick={()=>del(t.id)}
                              className="w-6 h-6 rounded-lg flex items-center justify-center opacity-70 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity"
                              style={{ color:"#FF003C" }}>
                              <i className="fa-solid fa-xmark text-[11px]"/>
                            </motion.button>
                          </div>
                        </motion.div>
                      );
                    })}
                  </AnimatePresence>
                  {summary&&!summary.partial&&txns.length===0 && (
                    <div className="flex flex-col items-center justify-center py-10 gap-3">
                      <div className="w-12 h-12 rounded-2xl flex items-center justify-center"
                        style={{ background:"rgba(57,255,20,0.07)", border:"1px solid rgba(57,255,20,0.12)" }}>
                        <i className="fa-solid fa-coins text-[#39FF14]"/>
                      </div>
                      <div className="text-slate-500 text-sm text-center">
                        No transactions yet.<br/>
                        <span className="text-slate-600 text-xs">Use the Add tab to track your first transaction.</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          )}

          {tab==="cashflow" && (
            <motion.div key="cashflow" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:0.25}} className="p-4 sm:p-5 space-y-4">
              <div className="rounded-2xl p-4" style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)" }}>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-1">// 7-Day Expense Trend</div>
                <h3 className="font-heading text-lg font-bold mb-3">Cashflow Timeline</h3>
                {!complete&&<p className="text-xs text-slate-400">Daily series unavailable.</p>}
                <div className="h-48">
                  <ResponsiveContainer>
                    <AreaChart data={sparklineData} margin={{top:4,right:4,bottom:0,left:-18}}>
                      <defs>
                        <linearGradient id="cashGrad" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="#FF003C" stopOpacity={0.4}/>
                          <stop offset="100%" stopColor="#FF003C" stopOpacity={0}/>
                        </linearGradient>
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.04)" vertical={false}/>
                      <XAxis dataKey="day" tick={{fill:"#64748B",fontSize:9,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                      <YAxis tick={{fill:"#64748B",fontSize:9,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                      <Tooltip contentStyle={{ background:"rgba(8,10,18,0.95)", border:"1px solid rgba(255,0,60,0.2)", borderRadius:8, fontFamily:"monospace", fontSize:11 }}/>
                      <Area dataKey="value" name="Spend" stroke="#FF003C" fill="url(#cashGrad)" strokeWidth={2} dot={false}/>
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Category pie */}
              {pieCat.length>0 && (
                <div className="rounded-2xl p-4" style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)" }}>
                  <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-1">// Category Breakdown</div>
                  <h3 className="font-heading text-lg font-bold mb-3">Expense Distribution</h3>
                  <div className="flex items-center gap-4">
                    <div className="h-44 flex-1">
                      <ResponsiveContainer>
                        <PieChart>
                          <Pie data={pieCat} dataKey="amount" cx="50%" cy="50%" innerRadius={36} outerRadius={72} paddingAngle={2}>
                            {pieCat.map((d,i)=><Cell key={i} fill={d.color}/>)}
                          </Pie>
                          <Tooltip contentStyle={{ background:"rgba(8,10,18,0.95)", border:"1px solid rgba(0,240,255,0.2)", borderRadius:8, fontFamily:"monospace", fontSize:11 }}/>
                        </PieChart>
                      </ResponsiveContainer>
                    </div>
                    <div className="space-y-2 flex-shrink-0">
                      {pieCat.map((d,i)=>(
                        <div key={d.name} className="flex items-center gap-2">
                          <div className="w-2.5 h-2.5 rounded-sm flex-shrink-0" style={{ background:d.color }}/>
                          <span className="text-xs text-slate-300 flex-1">{d.name}</span>
                          <span className="font-mono text-[10px] text-slate-400">{formatPaise(d.paise)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Monthly forecast */}
              <div className="rounded-2xl p-4" style={{ background:"linear-gradient(135deg, rgba(0,240,255,0.06), rgba(0,240,255,0.01))", border:"1px solid rgba(0,240,255,0.15)" }}>
                <div className="flex items-center gap-2 mb-2">
                  <i className="fa-solid fa-wand-magic-sparkles text-[11px]" style={{ color:"#00F0FF" }}/>
                  <span className="font-mono text-[9px] uppercase tracking-widest" style={{ color:"#00F0FF" }}>Period note</span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {complete? "Recorded month-to-date spending only. Future income, costs and balances are not known." : "Forecast unavailable: complete records are required."}
                </p>
              </div>
            </motion.div>
          )}

          {tab==="goals" && (
            <motion.div key="goals" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:0.25}} className="p-4 sm:p-5 space-y-4">
              <div className="rounded-2xl p-5" style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)" }}>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-1">// Financial Goals</div>
                <h3 className="font-heading text-lg font-bold mb-4">Progress Tracker</h3>
                <div className="space-y-5">
                  <label className="block text-sm">Monthly recorded surplus target (₹, this session only)
                    <input type="text" inputMode="decimal" data-testid="finance-target" value={target} onChange={e=>setTarget(e.target.value)} className="input-cyber mt-2"/>
                  </label>
                  {complete&&parsePaise(target)!==null ? <GoalBar label="Recorded surplus" current={net} target={parsePaise(target)} color="#39FF14"/> :
                    <p className="text-xs text-slate-400">{complete?"Enter a positive target to compare recorded surplus.":"Progress unavailable without complete records."}</p>}
                  <p className="text-xs text-slate-400">No actual emergency, investment or vacation fund balances are connected. Income alone cannot establish those balances.</p>
                </div>
              </div>
              <div className="rounded-2xl p-4" style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)" }}>
                <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-3">// Recorded progress, not a financial health rating</div>
                <p className="text-sm text-slate-300">Targets are illustrative and are not saved across sessions.</p>
              </div>
            </motion.div>
          )}

          {tab==="add" && (
            <motion.div key="add" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0}} transition={{duration:0.25}} className="p-4 sm:p-5 max-w-sm mx-auto space-y-3">
              <div className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500 mb-1">// New Transaction</div>
              <h3 className="font-heading text-lg font-bold mb-3">Add Entry</h3>

              <div>
                <label className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-1.5">Title</label>
                <input data-testid="txn-title" value={form.title} onChange={e=>setForm({...form,title:e.target.value})}
                  onKeyDown={e=>e.key==="Enter"&&add()} placeholder="e.g. Grocery run" className="input-cyber"/>
              </div>
              <div>
                <label className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-1.5">Amount (₹)</label>
                <input data-testid="txn-amount" type="text" inputMode="decimal" value={form.amount}
                  onChange={e=>setForm({...form,amount:e.target.value})} placeholder="0.00" className="input-cyber"/>
              </div>
              <div>
                <label className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-1.5">Category</label>
                <CyberSelect value={form.category} onValueChange={v=>setForm({...form,category:v})} options={catOpts} placeholder="Select category"/>
              </div>
              <div>
                <label className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-1.5">Type</label>
                <CyberSelect value={form.type} onValueChange={v=>setForm({...form,type:v})} options={typeOpts} placeholder="Select type"/>
              </div>
              <div>
                <label className="text-[10px] font-mono text-slate-500 uppercase tracking-widest block mb-1.5">Date</label>
                <input type="date" value={form.date} onChange={e=>setForm({...form,date:e.target.value})} className="input-cyber"/>
              </div>
              {uncertain&&<div role="alert" className="text-xs text-amber-300">Previous submission unconfirmed. Refresh and check the ledger first.
                <button type="button" className="neon-btn" onClick={()=>{setUncertain(false);setTab("overview");load();}}>Review records</button>
              </div>}
              {!validateEntry(form)&&<p className="text-xs text-slate-400">Enter a valid title, date and positive INR amount with at most two decimal places.</p>}
              <motion.button data-testid="txn-add" onClick={add} whileTap={{scale:0.96}}
                disabled={adding||uncertain||!validateEntry(form)}
                className="neon-btn primary w-full justify-center mt-2">
                {adding ? <><i className="fa-solid fa-spinner fa-spin text-[11px]"/> Adding…</> : <><i className="fa-solid fa-plus text-[11px]"/> Add Transaction</>}
              </motion.button>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
