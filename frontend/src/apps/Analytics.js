import React, { useEffect, useCallback, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { analyticsActivity, workspaceHealth } from "../lib/api";
import { useScopedWorkspaceRead } from "../lib/useScopedWorkspaceRead";
import { normalizeActivity, normalizeHealth, activityTrend, activityShares, activityHeatmap, sumAvailable } from "../lib/workspaceTelemetry";
import {
  AreaChart, Area, BarChart, Bar, LineChart, Line,
  XAxis, YAxis, Tooltip, ResponsiveContainer, CartesianGrid, Cell,
  RadarChart, Radar, PolarGrid, PolarAngleAxis,
} from "recharts";

const C = { cyan:"#00F0FF", green:"#39FF14", red:"#FF003C", yellow:"#FCEE09", purple:"#C778DD", orange:"#FF6B35", blue:"#60A5FA" };

function MetricCard({ label, value, sub, color, icon, delay=0, trend }) {
  return (
    <motion.div
      initial={{ opacity:0, y:12, scale:0.96 }} animate={{ opacity:1, y:0, scale:1 }}
      transition={{ delay, duration:0.38, ease:[0.22,1,0.36,1] }}
      className="relative overflow-hidden rounded-2xl p-4"
      style={{ background:"rgba(6,8,16,0.6)", border:`1px solid ${color}22`, boxShadow:`0 0 24px ${color}0A` }}
      whileHover={{ scale:1.02, transition:{ duration:0.15 } }}
    >
      <div className="absolute -top-6 -right-6 w-20 h-20 rounded-full pointer-events-none"
        style={{ background:`radial-gradient(circle, ${color}20, transparent 70%)` }} />
      <div className="flex items-center justify-between mb-1">
        <span className="font-mono text-[9px] uppercase tracking-[0.15em] text-slate-500">{label}</span>
        <div className="w-6 h-6 rounded-lg flex items-center justify-center" style={{ background:`${color}18` }}>
          <i className={`fa-solid ${icon} text-[10px]`} style={{ color }} />
        </div>
      </div>
      <div className="font-heading text-2xl font-black tabular-nums" style={{ color }}>{value}</div>
      {sub && <div className="text-[10px] font-mono text-slate-500 mt-0.5">{sub}</div>}
      {trend !== undefined && (
        <div className="flex items-center gap-1 mt-1">
          <i className={`fa-solid fa-arrow-trend-${trend>=0?"up":"down"} text-[9px]`} style={{ color: trend>=0?C.green:C.red }} />
          <span className="text-[9px] font-mono" style={{ color: trend>=0?C.green:C.red }}>{trend>=0?"+":""}{trend}% vs prior complete UTC week</span>
        </div>
      )}
    </motion.div>
  );
}

function GlassPanel({ children, className="", style={} }) {
  return (
    <div className={`rounded-2xl p-4 ${className}`}
      style={{ background:"rgba(6,8,16,0.55)", border:"1px solid rgba(255,255,255,0.06)", backdropFilter:"blur(20px)", WebkitBackdropFilter:"blur(20px)", ...style }}>
      {children}
    </div>
  );
}

function SectionHeader({ label, title }) {
  return (
    <div className="mb-3">
      <div className="font-mono text-[9px] uppercase tracking-[0.18em] text-slate-600 mb-0.5">{label}</div>
      <h3 className="font-heading text-lg font-bold tracking-tight">{title}</h3>
    </div>
  );
}

function CyberTooltip({ active, payload, label }) {
  if (!active||!payload?.length) return null;
  return (
    <div style={{ background:"rgba(4,6,14,0.97)", border:"1px solid rgba(0,240,255,0.2)", borderRadius:10, padding:"8px 12px", fontFamily:"'JetBrains Mono',monospace", fontSize:10.5, boxShadow:"0 16px 40px rgba(0,0,0,0.7)" }}>
      <div style={{ color:"rgba(255,255,255,0.35)", marginBottom:4, textTransform:"uppercase", letterSpacing:"0.1em" }}>{label}</div>
      {payload.map((p,i) => (
        <div key={i} style={{ color:p.color||"#fff", display:"flex", gap:8, alignItems:"center" }}>
          <span style={{ width:6, height:6, borderRadius:"50%", background:p.color, display:"inline-block", flexShrink:0 }} />
          {p.name}: <strong>{p.value}</strong>
        </div>
      ))}
    </div>
  );
}

function ActivityHeatmap({data}) {
  const cells = activityHeatmap(data), days=7, weeks=cells.length/7;
  const maxV = Math.max(...cells.map(c=>c.value ?? 0),1);
  const col = (v) => v===null ? "rgba(148,163,184,0.13)" : v===0 ? "rgba(255,255,255,0.04)" : `rgba(0,240,255,${0.15+v/maxV*0.75})`;
  return (
    <div>
      <div className="flex gap-0.5" role="group" aria-label="Daily retained record activity, UTC">
        <div className="flex flex-col gap-0.5 mr-1">
          {["Su","Mo","Tu","We","Th","Fr","Sa"].map(d=>(
            <div key={d} style={{ height:10, fontSize:8, fontFamily:"monospace", color:"rgba(255,255,255,0.2)", lineHeight:"10px" }}>{d}</div>
          ))}
        </div>
        {Array.from({ length:weeks }).map((_,w)=>(
          <div key={w} className="flex flex-col gap-0.5">
            {Array.from({ length:days }).map((_,d)=>(
              <div key={d} role={cells[w*days+d].date ? "img" : undefined} aria-label={cells[w*days+d].date ? cells[w*days+d].date+": "+(cells[w*days+d].value===null ? "activity unavailable" : cells[w*days+d].value+" retained records") : undefined} aria-hidden={cells[w*days+d].date ? undefined : true} title={cells[w*days+d].date ? cells[w*days+d].date+": "+(cells[w*days+d].value ?? "Unavailable") : "Outside snapshot"} style={{ width:10, height:10, borderRadius:2, background:col(cells[w*days+d].value) }} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex items-center gap-1.5 mt-2">
        <span className="font-mono text-[8px] text-slate-600">Less</span>
        {[0,.2,.4,.7,1].map((v,i)=><div key={i} style={{ width:9, height:9, borderRadius:2, background:col(v*maxV) }} />)}
        <span className="font-mono text-[8px] text-slate-600">More · grey: unknown</span>
      </div>
    </div>
  );
}

function Gauge({ value, max=100, color=C.cyan, label, size=80 }) {
  const known=typeof value==="number" && Number.isFinite(value) && value>=0;
  const pct=known?Math.min(value/max,1):0, r=(size-10)/2, circ=2*Math.PI*r;
  const dash=circ*pct*0.75, rot=-225;
  return (
    <div className="flex flex-col items-center gap-1.5">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size/2} cy={size/2} r={r} fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth={8}
          strokeDasharray={`${circ*0.75} ${circ*0.25}`} strokeLinecap="round"
          style={{ transform:`rotate(${rot}deg)`, transformOrigin:"center" }} />
        <motion.circle cx={size/2} cy={size/2} r={r} fill="none" stroke={color} strokeWidth={8}
          strokeLinecap="round"
          initial={{ strokeDasharray:`0 ${circ}` }}
          animate={{ strokeDasharray:`${dash} ${circ-dash+circ*0.25}` }}
          transition={{ duration:1.2, ease:[0.22,1,0.36,1], delay:0.3 }}
          style={{ transform:`rotate(${rot}deg)`, transformOrigin:"center", filter:`drop-shadow(0 0 4px ${color}80)` }} />
        <text x="50%" y="52%" textAnchor="middle" dominantBaseline="middle"
          fill={color} fontSize={size*0.22} fontWeight={800} fontFamily="'JetBrains Mono',monospace">
          {known ? Math.round(pct*100)+"%" : "—"}
        </text>
      </svg>
      <div className="font-mono text-[9px] uppercase tracking-widest text-slate-500">{label}</div>
    </div>
  );
}

function Counter({ target, duration=1200 }) {
  const [val, setVal] = useState(target ?? null);
  useEffect(() => {
    if (target===null || target===undefined) { setVal(null); return; }
    const start=Date.now(); let frame;
    const tick=()=>{ const p=Math.min((Date.now()-start)/duration,1), e=1-Math.pow(1-p,3); setVal(Math.round(e*target)); if(p<1) frame=requestAnimationFrame(tick); };
    frame=requestAnimationFrame(tick);
    return ()=>cancelAnimationFrame(frame);
  }, [target, duration]);
  return <>{target==null ? "—" : (val ?? 0).toLocaleString()}</>;
}

function PulseDot({ color=C.cyan }) {
  return (
    <motion.span className="inline-block w-1.5 h-1.5 rounded-full" style={{ background:color }}
      animate={{ boxShadow:[`0 0 3px ${color}80`,`0 0 10px ${color}`,`0 0 3px ${color}80`] }}
      transition={{ duration:1.6, repeat:Infinity, ease:"easeInOut" }} />
  );
}

const TABS = [
  { id:"overview",    label:"Overview",    icon:"fa-chart-line"     },
  { id:"activity",    label:"Activity",    icon:"fa-bolt"           },
  { id:"performance", label:"Performance", icon:"fa-gauge-high"     },
  { id:"telemetry",   label:"Telemetry",   icon:"fa-satellite-dish" },
];

export default function Analytics() {
  const [tab, setTab] = useState("overview");
  const read=useCallback(async(scope,signal)=>{
    const [activityRes,healthRes]=await Promise.allSettled([analyticsActivity(scope,signal),workspaceHealth(scope,signal)]);
    return {snapshot:activityRes.status==="fulfilled"?normalizeActivity(activityRes.value):null,
      health:healthRes.status==="fulfilled"?normalizeHealth(healthRes.value):null};
  },[]);
  const {value,status,refresh,scopeVersion}=useScopedWorkspaceRead(read);
  const snapshot=value?.snapshot??null,health=value?.health??null,loading=status==="loading";

  const totals=snapshot?.totals || {};
  const timeline=snapshot?.days.slice(-14) || [];
  const radarData=activityShares(snapshot);
  const barData=[
    {name:"Notes",v:totals.notes??null,fill:C.yellow},
    {name:"Tasks",v:totals.tasks??null,fill:C.cyan},
    {name:"Events",v:totals.events??null,fill:C.orange},
    {name:"Memories",v:totals.memories??null,fill:C.purple},
    {name:"Chat messages",v:totals.messages??null,fill:C.green},
  ];
  const partial=snapshot && (Object.values(snapshot.sources).some(state=>state!=="complete") || Object.values(totals).some(v=>v===null));
  const dataStatus=loading?"LOADING":!snapshot?"UNAVAILABLE":partial?"PARTIAL":"RECORDED";
  const activityTotal=snapshot?sumAvailable(timeline.flatMap(row=>[row.notes,row.tasks,row.events,row.memories,row.messages])):null;

  return (
    <div key={scopeVersion} className="flex flex-col h-full text-white overflow-hidden" data-testid="analytics-app"
      style={{ background:"linear-gradient(135deg, rgba(0,240,255,0.02) 0%, transparent 60%)" }}>

      {/* Header */}
      <div className="flex-shrink-0 px-5 pt-4 pb-3" style={{ borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
        <div className="flex items-center justify-between">
          <div>
            <div className="flex items-center gap-2 mb-0.5">
              <PulseDot />
              <span className="font-mono text-[9px] uppercase tracking-[0.18em] text-slate-500">// Workspace records · UTC</span>
            </div>
            <h2 className="font-heading text-2xl font-black tracking-tight">Analytics</h2>
          </div>
          <div className="flex items-center gap-2 text-[10px] font-mono"
            style={{ color:C.green, background:"rgba(57,255,20,0.08)", border:"1px solid rgba(57,255,20,0.15)", borderRadius:8, padding:"4px 10px" }}>
            <i className="fa-solid fa-circle text-[7px]" /> <span role="status">{dataStatus}</span>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-1 text-[10px] font-mono text-slate-400">
          <span>{snapshot ? "As of "+snapshot.asOf.slice(0,16).replace("T"," ")+" UTC · retained records by creation date" : "No verified activity snapshot"}</span>
          <button onClick={refresh} disabled={loading} className="text-cyan-300 px-2 py-1 rounded border border-cyan-500/30">Refresh</button>
          {partial && <span>Unavailable or capped history shown as unknown, not zero.</span>}
        </div>
        <div className="flex gap-1 mt-3 overflow-x-auto">
          {TABS.map(t=>(
            <button key={t.id} onClick={()=>setTab(t.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-mono transition-all flex-shrink-0"
              style={{ background:tab===t.id?"rgba(0,240,255,0.12)":"rgba(255,255,255,0.04)", border:tab===t.id?"1px solid rgba(0,240,255,0.28)":"1px solid rgba(255,255,255,0.06)", color:tab===t.id?C.cyan:"rgba(255,255,255,0.45)", cursor:"pointer" }}>
              <i className={`fa-solid ${t.icon} text-[10px]`} />{t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5 scrollbar-none">
        <AnimatePresence mode="wait">

          {tab==="overview" && (
            <motion.div key="overview" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}} transition={{duration:0.3}} className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
                <MetricCard label="Notes"    value={<Counter target={totals.notes ?? null}/>} icon="fa-note-sticky" color={C.yellow} delay={0.0}  trend={activityTrend(snapshot,"notes")}  />
                <MetricCard label="Tasks"    value={<Counter target={totals.tasks ?? null}/>} icon="fa-list-check"  color={C.cyan}   delay={0.05} trend={activityTrend(snapshot,"tasks")}   />
                <MetricCard label="Events"   value={<Counter target={totals.events ?? null}/>} icon="fa-calendar"    color={C.orange} delay={0.1}  trend={activityTrend(snapshot,"events")}  />
                <MetricCard label="Memories" value={<Counter target={totals.memories ?? null}/>} icon="fa-brain"       color={C.purple} delay={0.15} trend={activityTrend(snapshot,"memories")}  />
                <MetricCard label="Chat messages"  value={<Counter target={totals.messages ?? null}/>} icon="fa-message"     color={C.green}  delay={0.2}  trend={activityTrend(snapshot,"messages")}  />
              </div>

              <GlassPanel>
                <SectionHeader label="// 14 calendar days · UTC" title="Recorded Creation Timeline" />
                <div className="h-48">
                  <ResponsiveContainer>
                    <AreaChart data={timeline} margin={{top:4,right:4,bottom:0,left:-22}}>
                      <defs>
                        {[["msgs",C.cyan],["tasks",C.green],["notes",C.yellow]].map(([id,c])=>(
                          <linearGradient key={id} id={`g${id}`} x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor={c} stopOpacity={0.4}/>
                            <stop offset="100%" stopColor={c} stopOpacity={0}/>
                          </linearGradient>
                        ))}
                      </defs>
                      <CartesianGrid stroke="rgba(255,255,255,0.03)" vertical={false}/>
                      <XAxis dataKey="day" tick={{fill:"#475569",fontSize:8.5,fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false}/>
                      <YAxis tick={{fill:"#475569",fontSize:8.5,fontFamily:"'JetBrains Mono',monospace"}} axisLine={false} tickLine={false}/>
                      <Tooltip content={<CyberTooltip/>}/>
                      <Area dataKey="messages" name="Chat messages" stroke={C.cyan}   fill="url(#gmsgs)"  strokeWidth={2} dot={false}/>
                      <Area dataKey="tasks"    name="Tasks"   stroke={C.green}  fill="url(#gtasks)" strokeWidth={1.5} dot={false}/>
                      <Area dataKey="notes"    name="Notes"   stroke={C.yellow} fill="url(#gnotes)" strokeWidth={1.5} dot={false}/>
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </GlassPanel>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <GlassPanel>
                  <SectionHeader label="// Distribution" title="Data Footprint" />
                  <div className="h-44">
                    <ResponsiveContainer>
                      <BarChart data={barData} margin={{top:4,right:4,bottom:0,left:-18}}>
                        <CartesianGrid stroke="rgba(255,255,255,0.03)" vertical={false}/>
                        <XAxis dataKey="name" tick={{fill:"#475569",fontSize:8.5,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                        <YAxis tick={{fill:"#475569",fontSize:8,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                        <Tooltip content={<CyberTooltip/>} cursor={{fill:"rgba(255,255,255,0.03)"}}/>
                        <Bar dataKey="v" radius={[5,5,0,0]} maxBarSize={28}>
                          {barData.map((d,i)=><Cell key={i} fill={d.fill} fillOpacity={0.85}/>)}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </GlassPanel>
                <GlassPanel>
                  <SectionHeader label="// Spatial Map" title="Activity Heatmap" />
                  <ActivityHeatmap data={snapshot}/>
                </GlassPanel>
              </div>
            </motion.div>
          )}

          {tab==="activity" && (
            <motion.div key="activity" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}} transition={{duration:0.3}} className="space-y-4">
              <GlassPanel>
                <SectionHeader label="// Retained records · UTC" title="Activity Timeline" />
                <div className="h-56">
                  <ResponsiveContainer>
                    <LineChart data={timeline} margin={{top:4,right:4,bottom:0,left:-22}}>
                      <CartesianGrid stroke="rgba(255,255,255,0.03)" vertical={false}/>
                      <XAxis dataKey="day" tick={{fill:"#475569",fontSize:8.5,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                      <YAxis tick={{fill:"#475569",fontSize:8.5,fontFamily:"monospace"}} axisLine={false} tickLine={false}/>
                      <Tooltip content={<CyberTooltip/>}/>
                      <Line dataKey="messages" name="Chat messages" stroke={C.cyan}   strokeWidth={2} dot={false}/>
                      <Line dataKey="tasks"    name="Tasks"   stroke={C.green}  strokeWidth={2} dot={false} strokeDasharray="4 2"/>
                      <Line dataKey="notes"    name="Notes"   stroke={C.yellow} strokeWidth={2} dot={false} strokeDasharray="2 3"/>
                      <Line dataKey="memories" name="Memories" stroke={C.purple} strokeWidth={1.5} dot={false}/>
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </GlassPanel>

              <GlassPanel>
                <SectionHeader label="// Daily Detail · UTC" title="Last 7 Calendar Days" />
                <div className="space-y-2">
                  {timeline.slice(-7).map((d,i)=>(
                    <motion.div key={i} initial={{opacity:0,x:-10}} animate={{opacity:1,x:0}} transition={{delay:i*0.05}} className="flex items-center gap-3">
                      <div className="w-8 text-[10px] font-mono text-slate-500 flex-shrink-0">{d.day}</div>
                      <div className="flex-1 flex gap-1 h-2">
                        {[{v:d.messages,max:60,c:C.cyan},{v:d.tasks,max:20,c:C.green},{v:d.notes,max:12,c:C.yellow}].map((bar,j)=>(
                          <motion.div key={j} className="h-2 rounded-sm"
                            style={{ background:bar.c, opacity:bar.v==null?0:0.75, flexGrow:bar.v??0, flexBasis:0 }}
                            initial={{scaleX:0}} animate={{scaleX:1}} transition={{delay:0.1+i*0.05+j*0.03, duration:0.6}}/>
                        ))}
                      </div>
                      <div className="text-[10px] font-mono text-slate-600 w-12 text-right">{sumAvailable([d.messages,d.tasks,d.notes]) ?? "—"} ev</div>
                    </motion.div>
                  ))}
                </div>
                <div className="flex gap-4 mt-3 pt-3" style={{ borderTop:"1px solid rgba(255,255,255,0.05)" }}>
                  {[["Chat messages",C.cyan],["Tasks",C.green],["Notes",C.yellow]].map(([l,c])=>(
                    <div key={l} className="flex items-center gap-1.5">
                      <div className="w-2 h-2 rounded-sm" style={{ background:c }}/>
                      <span className="text-[9px] font-mono text-slate-500">{l}</span>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            </motion.div>
          )}

          {tab==="performance" && (
            <motion.div key="performance" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}} transition={{duration:0.3}} className="space-y-4">
              <GlassPanel>
                <SectionHeader label="// Measured record mix · 14 UTC days" title="Activity Distribution" />
                <div className="flex flex-col sm:flex-row items-center gap-6">
                  <div className="h-56 flex-1 w-full">
                    <ResponsiveContainer>
                      <RadarChart data={radarData}>
                        <PolarGrid stroke="rgba(255,255,255,0.06)"/>
                        <PolarAngleAxis dataKey="subject" tick={{fill:"#64748B",fontSize:10,fontFamily:"monospace"}}/>
                        <Radar name="Share of recorded creations (%)" dataKey="score" stroke={C.cyan} fill={C.cyan} fillOpacity={0.15} strokeWidth={2}/>
                        <Tooltip contentStyle={{ background:"rgba(4,6,14,0.96)", border:"1px solid rgba(0,240,255,0.2)", borderRadius:8, fontFamily:"monospace", fontSize:11 }}/>
                      </RadarChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="flex gap-4 flex-wrap justify-center">
                    {radarData.map(d=><Gauge key={d.subject} value={d.score} label={d.subject} color={C.cyan} size={72}/>)}
                  </div>
                </div>
              </GlassPanel>

              <GlassPanel>
                <SectionHeader label="// Descriptive mix, not capability or productivity scores" title="Recorded Activity Shares" />
                <div className="space-y-3">
                  {radarData.map((d,i)=>(
                    <div key={d.subject}>
                      <div className="flex items-center justify-between mb-1">
                        <span className="text-sm font-medium">{d.subject}</span>
                        <span className="font-mono text-sm" style={{ color:d.score>=80?C.green:d.score>=60?C.cyan:C.yellow }}>{d.score==null?"—":d.score+"%"}</span>
                      </div>
                      <div className="h-1.5 rounded-full overflow-hidden" style={{ background:"rgba(255,255,255,0.05)" }}>
                        <motion.div className="h-full rounded-full"
                          initial={{width:0}} animate={{width:`${d.score??0}%`}}
                          transition={{ delay:0.1+i*0.07, duration:0.9, ease:[0.22,1,0.36,1] }}
                          style={{ background:`linear-gradient(90deg, ${C.cyan}, ${C.green})` }}/>
                      </div>
                    </div>
                  ))}
                </div>
              </GlassPanel>
            </motion.div>
          )}

          {tab==="telemetry" && (
            <motion.div key="telemetry" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}} transition={{duration:0.3}} className="space-y-4">
              <GlassPanel>
                <div className="flex items-center justify-between mb-4">
                  <SectionHeader label="// System" title="Device Telemetry"/>
                  <div className="flex items-center gap-1.5 text-[9px] font-mono" style={{ color:C.green }}>
                    <PulseDot color={C.green}/> {health ? "BACKEND SNAPSHOT" : "UNAVAILABLE"}
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-4">
                  {[{label:"CPU",value:null,color:C.cyan,icon:"fa-microchip"},{label:"RAM",value:null,color:C.purple,icon:"fa-memory"},{label:"NET",value:null,color:C.green,icon:"fa-wifi"}].map(m=>(
                    <div key={m.label} className="flex flex-col items-center gap-2">
                      <Gauge value={m.value} color={m.color} label={m.label} size={80}/>
                      <span className="font-mono text-[10px]" style={{ color:m.color }}>Not measured</span>
                    </div>
                  ))}
                </div>
              </GlassPanel>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  {label:"Backend status",value:health?.status??"Unavailable",icon:"fa-server",color:C.cyan},
                  {label:"Database",value:health?.db??"Unavailable",sub:health?.isMock===true?"In-memory mock":health?.isMock===false?"Configured MongoDB; restart durability not checked":undefined,icon:"fa-database",color:C.green},
                  {label:"DB ping",value:health?.latency==null?"Unavailable":health.latency+" ms",icon:"fa-gauge-high",color:C.yellow},
                  {label:"Rate limiter",value:health?.limiter??"Unavailable",sub:"Configuration only",icon:"fa-bolt",color:C.orange},
                ].map((s,i)=><MetricCard key={s.label} {...s} delay={i*0.05}/>)}
              </div>

              <motion.div initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} transition={{delay:0.3}}
                className="rounded-2xl p-4"
                style={{ background:"linear-gradient(135deg, rgba(0,240,255,0.06), rgba(0,240,255,0.02))", border:"1px solid rgba(0,240,255,0.15)" }}>
                <div className="flex items-center gap-2 mb-2">
                  <i className="fa-solid fa-wand-magic-sparkles text-[11px]" style={{ color:C.cyan }}/>
                  <span className="font-mono text-[9px] uppercase tracking-widest" style={{ color:C.cyan }}>Cortex Insight</span>
                </div>
                <p className="text-sm text-slate-300 leading-relaxed">
                  {activityTotal===null ? "Recorded creation totals are incomplete; no productivity inference is available." :
                    activityTotal+" retained record creations are listed over the last 14 UTC calendar days. This does not measure productivity, time spent or skills."}
                  {" "}Device CPU, RAM, network utilisation, uptime and process counts are not measured by this web app.
                  {health?.time && " Backend sample: "+health.time.slice(0,16).replace("T"," ")+" UTC."}
                </p>
              </motion.div>
            </motion.div>
          )}

        </AnimatePresence>
      </div>
    </div>
  );
}
