import React, { useEffect, useState, useRef } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {calendarBoardApi,getAuthToken} from "../lib/api";
import {useScopedWorkspaceRead} from "../lib/useScopedWorkspaceRead";
import {operationId} from "../lib/taskBoardEvidence";
import {localDateKey,civilDate,civilDistance,upcomingEvents,weekStart,navigate,normalizeCalendar,normalizeLegacyCalendar,createReceipt,validTime} from "../lib/calendarEvidence";
const EVENT_COLORS = ["#00F0FF","#FF003C","#FCEE09","#39FF14","#C778DD","#FF6B35","#F472B6"];
const VIEWS = [
  { id:"month",  label:"Month",  icon:"fa-calendar" },
  { id:"week",   label:"Week",   icon:"fa-calendar-week" },
  { id:"agenda", label:"Agenda", icon:"fa-list" },
];

function glassStyle(border="rgba(255,255,255,0.06)") {
  return { background:"rgba(6,8,16,0.55)", border:`1px solid ${border}`, backdropFilter:"blur(20px)", WebkitBackdropFilter:"blur(20px)" };
}

/* ── Event chip ───────────────────────────────────────────────────────── */
function EventChip({ event, compact=false }) {
  return (
    <motion.div
      layout
      initial={{ opacity:0, scale:0.9 }} animate={{ opacity:1, scale:1 }}
      className={`group flex items-center gap-1.5 rounded-lg overflow-hidden ${compact?"px-1 py-0.5":"px-2 py-1"}`}
      style={{ background:`${event.color}18`, border:`1px solid ${event.color}30` }}
      title={`${event.time||"Time unknown"} ${event.title}`}
    >
      <div className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ background:event.color }}/>
      {!compact && <span className="text-[9px] font-mono truncate" style={{ color:event.color }}>{event.time||"Time unknown"}</span>}
      <span className={`${compact?"text-[8px]":"text-[10px]"} font-medium truncate text-slate-200`}>{event.title}</span>
    </motion.div>
  );
}

/* ── Countdown badge ─────────────────────────────────────────────────── */
function CountdownBadge({ date, now }) {
  const diff = civilDistance(date,now);
  if (diff===null || diff < 0) return null;
  const color = diff===0?"#39FF14":diff<=3?"#FCEE09":"#00F0FF";
  return (
    <span className="font-mono text-[9px] px-1.5 py-0.5 rounded-md" style={{ background:`${color}14`, color, border:`1px solid ${color}25` }}>
      {diff===0?"Today":diff===1?"Tomorrow":`${diff}d`}
    </span>
  );
}

/* ── Month grid ─────────────────────────────────────────────────────── */
function dayDescription(count, incomplete, status) {
  const events = `${count} event${count===1?"":"s"}`;
  if(status==="loading")return `Refreshing calendar; ${events} in last loaded records`;
  if(status!=="loaded")return "Calendar events unavailable";
  return incomplete?`${count} loaded event${count===1?"":"s"}; calendar may be incomplete`:events;
}
function MonthView({ events, month, onDayClick, now, incomplete, status }) {
  const y=month.getFullYear(), m=month.getMonth();
  const first=new Date(y,m,1).getDay(), days=new Date(y,m+1,0).getDate();
  const cells = Array.from({ length:42 }, (_,i)=>{ const d=i-first+1; return (d<1||d>days)?null:new Date(y,m,d); });
  const today = localDateKey(now);

  return (
    <div className="flex-1 overflow-hidden flex flex-col">
      <div className="grid grid-cols-7 text-[10px] font-mono uppercase tracking-widest text-slate-500 mb-1 px-1">
        {["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].map(d=>(
          <div key={d} className="text-center py-1.5">{d.slice(0,1)}<span className="hidden sm:inline">{d.slice(1)}</span></div>
        ))}
      </div>
      <div className="grid grid-cols-7 gap-1 flex-1 px-1 pb-1">
        {cells.map((d,i)=>{
          const dStr=d?localDateKey(d):null;
          const evs=d?events.filter(e=>e.date===dStr):[];
          const isToday=d&&dStr===today;
          const isPast=d&&dStr<today;
          return (
            <motion.button key={i} onClick={()=>d&&onDayClick(d)} disabled={!d} aria-label={d?`Open ${dStr}`:undefined}
              aria-description={d?dayDescription(evs.length,incomplete,status):undefined} aria-current={isToday?"date":undefined}
              whileHover={d?{scale:1.02}:{}}
              className="relative rounded-xl p-1.5 sm:p-2 text-left transition-all"
              style={{
                visibility:d?"visible":"hidden",
                background:isToday?"rgba(0,240,255,0.08)":"rgba(255,255,255,0.02)",
                border:isToday?"1px solid rgba(0,240,255,0.35)":"1px solid rgba(255,255,255,0.04)",
                opacity:isPast?0.5:1,
                minHeight:56,
              }}>
              <div className={`text-[10px] sm:text-xs font-mono mb-1 ${isToday?"text-[#00F0FF] font-bold":"text-slate-400"}`}>
                {d?.getDate()}
              </div>
              <div className="space-y-0.5 hidden sm:block">
                {evs.slice(0,2).map(e=><EventChip key={e.id} event={e} compact/>)}
                {evs.length>2 && <div className="text-[8px] font-mono text-slate-600 pl-1">+{evs.length-2}</div>}
              </div>
              {evs.length>0 && (
                <div className="sm:hidden flex gap-0.5 flex-wrap mt-0.5">
                  {evs.slice(0,3).map(e=><span key={e.id} className="w-1.5 h-1.5 rounded-full" style={{ background:e.color }}/>)}
                </div>
              )}
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Week view ─────────────────────────────────────────────────────── */
function WeekView({ events, anchor, onDayClick, now, incomplete, status }) {
  const mon = weekStart(anchor);
  const days = Array.from({ length:7 }, (_,i)=>{ const d=new Date(mon); d.setDate(mon.getDate()+i); return d; });
  const today = localDateKey(now);

  return (
    <div className="flex-1 overflow-y-auto overflow-x-auto px-1 pb-1" style={{ WebkitOverflowScrolling: "touch" }}>
      <div className="grid grid-cols-7 gap-1" style={{ minWidth: "calc(7 * 44px)" }}>
        {days.map((d,i)=>{
          const dStr=localDateKey(d);
          const evs=events.filter(e=>e.date===dStr);
          const isToday=dStr===today;
          return (
            <motion.button key={i} onClick={()=>onDayClick(d)} aria-label={`Open ${dStr}`} aria-description={dayDescription(evs.length,incomplete,status)} aria-current={isToday?"date":undefined} className="rounded-xl overflow-hidden text-left self-start" style={{ border:isToday?"1px solid rgba(0,240,255,0.3)":"1px solid rgba(255,255,255,0.04)", minHeight:120 }}>
              <div className={`px-2 py-1.5 text-center text-[10px] font-mono ${isToday?"bg-[rgba(0,240,255,0.1)] text-[#00F0FF] font-bold":"text-slate-500"}`}
                style={{ borderBottom:"1px solid rgba(255,255,255,0.04)" }}>
                <div>{["M","T","W","T","F","S","S"][i]}</div>
                <div className="text-sm font-bold">{d.getDate()}</div>
              </div>
              <div className="p-1 space-y-0.5">
                {evs.map(e=><EventChip key={e.id} event={e}/>)}
              </div>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Agenda view ─────────────────────────────────────────────────────── */
function AgendaView({ events, now, incomplete, onDayClick }) {
  const upcoming = upcomingEvents(events,now).slice(0,20);

  if (!upcoming.length) return (
    <div className="flex-1 flex flex-col items-center justify-center gap-3 text-slate-500">
      <i className="fa-solid fa-calendar-xmark text-2xl opacity-30"/>
      <div className="text-sm">{incomplete?"No upcoming events in loaded records":"No upcoming events"}</div>
      <div className="text-xs text-slate-600">Use Add to create an event</div>
    </div>
  );

  return (
    <div className="flex-1 overflow-y-auto px-1 pb-1 space-y-2">
      {upcoming.map((e,i)=>{
        const d=civilDate(e.date);
        return (
          <motion.div key={e.id} initial={{opacity:0,x:-8}} animate={{opacity:1,x:0}} transition={{delay:i*0.04}}
            className="flex gap-3 items-start p-3 rounded-xl"
            style={{ background:"rgba(255,255,255,0.025)", border:`1px solid ${e.color}20` }}>
            <div className="flex-shrink-0 text-center w-12">
              <div className="font-mono text-[9px] uppercase text-slate-500">{d.toLocaleDateString("en",{month:"short"})}</div>
              <div className="font-heading text-2xl font-black leading-none" style={{ color:e.color }}>{d.getDate()}</div>
              <div className="font-mono text-[9px] text-slate-600">{d.toLocaleDateString("en",{weekday:"short"})}</div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 mb-0.5">
                <span className="text-sm font-semibold text-white">{e.title}</span>
                <CountdownBadge date={e.date} now={now}/>
              </div>
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500">
                <i className="fa-solid fa-clock text-[8px]"/>
                {e.time||"Time unknown"}
              </div>
              {e.description && <p className="text-xs text-slate-400 mt-1 leading-relaxed">{e.description}</p>}
              <button className="neon-btn !py-1 mt-1" onClick={()=>onDayClick(d)}>Open day</button>
            </div>
            <div className="flex-shrink-0 w-2 h-full">
              <div className="w-1 h-full rounded-full" style={{ background:e.color, minHeight:32 }}/>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
}

/* ── Add Event Modal ─────────────────────────────────────────────────── */
function AddEventModal({ date, events, onSave, onClose, onDelete, busy, locked, message, initialForm, legacy }) {
  const [form, setForm] = useState(()=>initialForm||{ title:"", time:"09:00", color:"#00F0FF", description:"" });
  const submit=()=>{if(form.title.trim()&&validTime(form.time)&&!locked)onSave({...form,title:form.title.trim(),date:localDateKey(date)});};
  return (
    <motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ background:"rgba(0,0,0,0.7)", backdropFilter:"blur(8px)" }}
      initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}} onClick={()=>!busy&&onClose()}>
      <motion.div initial={{opacity:0,scale:0.88,y:16}} animate={{opacity:1,scale:1,y:0}} exit={{opacity:0,scale:0.88}}
        transition={{type:"spring",stiffness:380,damping:28}}
        role="dialog" aria-modal="true" aria-label="Calendar day" className="w-full max-w-sm rounded-2xl overflow-y-auto max-h-[90vh]"
        style={glassStyle("rgba(0,240,255,0.2)")}
        onClick={e=>e.stopPropagation()}>
        <div className="px-5 py-4" style={{ borderBottom:"1px solid rgba(255,255,255,0.07)" }}>
          <div className="mono-label text-[9px] mb-0.5">// Calendar day</div>
          <h3 className="font-heading text-lg font-bold">{date?.toLocaleDateString(undefined,{weekday:"long",month:"long",day:"numeric"})}</h3>
        </div>
        <div className="p-5 space-y-3">
          {events.length>0&&<div className="space-y-2 max-h-40 overflow-y-auto" aria-label="Events on this day">
            {events.map(event=><div key={event.id} className="flex items-start gap-2">
              <div className="flex-1 min-w-0"><EventChip event={event}/>{event.description&&<p className="text-xs text-slate-400 break-words">{event.description}</p>}</div>
              {!legacy&&<button disabled={locked} className="neon-btn" aria-label={`Delete event: ${event.title}`} onClick={()=>onDelete(event)}>Delete</button>}
            </div>)}
          </div>}
          {message&&<p role="alert" className="text-xs text-amber-300">{message}</p>}
          <div className="text-xs text-slate-400">New event · local date and time</div>
          <input value={form.title} onChange={e=>setForm({...form,title:e.target.value})}
            placeholder="Event title" aria-label="Event title" maxLength={500} disabled={locked} className="input-cyber" autoFocus
            onKeyDown={e=>e.key==="Enter"&&submit()}/>
          <input type="time" aria-label="Event time" disabled={locked} value={form.time} onChange={e=>setForm({...form,time:e.target.value})} className="input-cyber"/>
          <textarea value={form.description} onChange={e=>setForm({...form,description:e.target.value})}
            placeholder="Description (optional)" maxLength={8000} disabled={locked} className="input-cyber resize-none h-16" style={{ lineHeight:1.5 }}/>
          <div>
            <div className="text-[10px] font-mono text-slate-500 uppercase tracking-widest mb-2">Color</div>
            <div className="flex gap-2 flex-wrap">
              {EVENT_COLORS.map(col=>(
                <button key={col} disabled={locked} aria-label={`Colour ${col}`} aria-pressed={form.color===col} onClick={()=>setForm({...form,color:col})}
                  className="w-7 h-7 rounded-full transition-transform"
                  style={{ background:col, transform:form.color===col?"scale(1.2)":"scale(1)", outline:form.color===col?"2px solid white":"none", outlineOffset:2 }}/>
              ))}
            </div>
          </div>
        </div>
        <div className="flex gap-2 px-5 pb-5">
          <button onClick={onClose} disabled={busy} className="neon-btn flex-1 justify-center">Cancel</button>
          <button onClick={submit} disabled={locked||!form.title.trim()||!validTime(form.time)}
            className="neon-btn primary flex-1 justify-center">
            <i className="fa-solid fa-plus text-[10px]"/> Create Event
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/* ── Main ────────────────────────────────────────────────────────────── */
const readCalendar=async(scope,signal)=>{
 try{return normalizeCalendar(await calendarBoardApi.list(scope,signal));}
 catch(error){
  if(signal.aborted||scope!==getAuthToken()||![404,405].includes(error?.response?.status))throw error;
  return normalizeLegacyCalendar(await calendarBoardApi.legacyList(scope,signal));
 }
};
export default function CalendarApp(){
  const state=useScopedWorkspaceRead(readCalendar);
  const {refresh}=state;
  useEffect(()=>{const changed=()=>refresh(true);window.addEventListener("cortex:calendar-changed",changed);return()=>window.removeEventListener("cortex:calendar-changed",changed);},[refresh]);
  return <CalendarWorkspace key={state.scopeVersion} state={state}/>;
}
function CalendarWorkspace({state}) {
  const {value,status,refresh,scope}=state;
  const events=value?.items||[], incomplete=!value||value.hasMore||value.invalid>0;
  const [month,setMonth]=useState(new Date());
  const [now,setNow]=useState(new Date());
  const [view,setView]=useState("month");
  const [addDate,setAddDate]=useState(null);
  const [confirm,setConfirm]=useState(null);
  const [busy,setBusy]=useState(false);
  const [message,setMessage]=useState("");
  const [notice,setNotice]=useState("");
  const [draft,setDraft]=useState(null);
  const request=useRef(null),pending=useRef(null),alive=useRef(false);
  useEffect(()=>{
    alive.current=true;
    const timer=setInterval(()=>setNow(new Date()),15000);
    return()=>{alive.current=false;request.current?.abort();clearInterval(timer);};
  },[]);
  const handleDayClick=d=>{if(busy||status!=="loaded")return;setAddDate(d);setMessage(pending.current?"An earlier save is unconfirmed. Retry its exact details to avoid duplicates.":"");setConfirm(null);};
  const mutate=async(work,validate,onSuccess)=>{
    if(!scope||scope!==getAuthToken()||request.current||status!=="loaded")return;
    const ctrl=new AbortController();request.current=ctrl;setBusy(true);setMessage("");setNotice("");
    const current=()=>alive.current&&request.current===ctrl&&!ctrl.signal.aborted&&scope===getAuthToken();
    try{
      const receipt=await work(ctrl.signal);
      if(!current())return;
      if(!validate(receipt))throw Error("Unconfirmed receipt");
      onSuccess();setNotice("Calendar change confirmed");await refresh(true);
    }catch{
      if(current()){setMessage("Change not confirmed. Refresh and check the calendar before retrying.");await refresh(true);}
    }finally{if(request.current===ctrl){request.current=null;if(alive.current&&scope===getAuthToken())setBusy(false);}}
  };
  const addEvent=form=>{
    if(!form.title||request.current||status!=="loaded")return;
    const signature=JSON.stringify(form);
    if(pending.current&&pending.current.signature!==signature){setMessage("A previous event save is unconfirmed. Check the calendar and retry the original event first.");return;}
    if(pending.current?.legacy){setMessage("The older calendar server cannot safely retry an uncertain save. Check your records before creating another event.");return;}
    try{if(!pending.current)pending.current={signature,id:value.legacy?null:operationId(),form,legacy:!!value.legacy};setDraft(pending.current.form);}
    catch{setMessage("Secure event identity unavailable.");return;}
    const legacy=pending.current.legacy;
    const data=legacy?form:{...form,operation_id:pending.current.id};
    return mutate(signal=>legacy?calendarBoardApi.legacyCreate(data,scope,signal):calendarBoardApi.create(data,scope,signal),r=>createReceipt(r,data),()=>{pending.current=null;setDraft(null);setAddDate(null);});
  };
  const del=()=>{
    const target=confirm;
    if(value?.legacy||!target||!events.some(e=>e.id===target.id))return;
    return mutate(signal=>calendarBoardApi.remove(target.id,scope,signal),r=>r?.ok===true&&r.id===target.id,()=>setConfirm(null));
  };
  const dismissLegacy=()=>{
    if(!pending.current?.legacy||busy)return;
    pending.current=null;setDraft(null);setMessage("");setAddDate(null);
  };
  const upcoming=upcomingEvents(events,now).slice(0,3);
  const wk=weekStart(month), last=new Date(wk);last.setDate(wk.getDate()+6);
  const weekLabel=` ${localDateKey(wk)} – ${localDateKey(last)}`;
  const startMonth=wk.toLocaleString("default",{month:"short"});
  const endMonth=last.toLocaleString("default",{month:"short"});
  const sameWeekYear=wk.getFullYear()===last.getFullYear();
  const wrapCompactWeek=view==="week"&&(!sameWeekYear||wk.getMonth()!==last.getMonth());
  const compactWeekLabel=sameWeekYear&&wk.getMonth()===last.getMonth()
    ?`${wk.getDate()}–${last.getDate()} ${endMonth}`
    :sameWeekYear
      ?`${wk.getDate()} ${startMonth}–${last.getDate()} ${endMonth}`
      :`${wk.getDate()} ${startMonth} ’${String(wk.getFullYear()).slice(-2)}–${last.getDate()} ${endMonth} ’${String(last.getFullYear()).slice(-2)}`;

  return (
    <div className="flex flex-col h-full text-white" data-testid="calendar-app"
      style={{ background:"linear-gradient(135deg, rgba(251,146,60,0.02) 0%, transparent 60%)" }}>

      {/* Header */}
      <div className="flex-shrink-0 px-3 sm:px-5 pt-3 pb-2.5" style={{ borderBottom:"1px solid rgba(255,255,255,0.06)" }}>
        <div className="flex items-center justify-between gap-2 flex-wrap">
          {/* Month Navigation Cluster */}
          <div className={`flex items-center gap-1.5 sm:gap-2 flex-1 ${wrapCompactWeek?"min-w-[min(190px,100%)] md:min-w-0":"min-w-0"}`}>
            <button
              onClick={()=>setMonth(navigate(month,view,-1))} disabled={view==="agenda"}
              aria-label={view==="week"?"Previous week":"Previous month"}
              className="neon-btn !py-1 !px-2 flex-shrink-0 flex items-center justify-center"
              style={{ minWidth: 32, minHeight: 32 }}
            >
              <i className="fa-solid fa-chevron-left text-xs"/>
            </button>
            <h2
              aria-label={view==="week"?weekLabel:month.toLocaleString("default", { month: "long", year: "numeric" })}
              className={`font-heading font-black min-w-0 flex-1 text-center overflow-hidden text-ellipsis px-1 ${wrapCompactWeek?"whitespace-normal break-words md:whitespace-nowrap md:break-normal":"whitespace-nowrap"}`}
              style={{ fontSize: "clamp(13px, 3.8vw, 20px)", lineHeight: 1.2 }}
            >
              <span className="inline md:hidden">
                {view==="week"?compactWeekLabel:month.toLocaleString("default", { month: "short", year: "numeric" })}
              </span>
              <span className="hidden md:inline">
                {view==="week"?weekLabel:month.toLocaleString("default", { month: "long", year: "numeric" })}
              </span>
            </h2>
            <button
              onClick={()=>setMonth(navigate(month,view,1))} disabled={view==="agenda"}
              aria-label={view==="week"?"Next week":"Next month"}
              className="neon-btn !py-1 !px-2 flex-shrink-0 flex items-center justify-center"
              style={{ minWidth: 32, minHeight: 32 }}
            >
              <i className="fa-solid fa-chevron-right text-xs"/>
            </button>
          </div>

          {/* Actions: Today & Add */}
          <div className="flex items-center gap-1.5 flex-shrink-0">
            <button
              onClick={()=>setMonth(new Date())}
              aria-label="Today"
              className="neon-btn !py-1 !px-2 text-xs"
              style={{ minHeight: 32 }}
            >
              Today
            </button>
            <button
              onClick={()=>handleDayClick(new Date())} disabled={status!=="loaded"}
              aria-label="Add Event"
              className="neon-btn primary !py-1 !px-2.5 text-xs flex items-center gap-1"
              style={{ minHeight: 32 }}
            >
              <i className="fa-solid fa-plus text-[10px]"/>
              <span>Add</span>
            </button>
          </div>
        </div>

        {/* View tabs */}
        <div className="flex gap-1 mt-3 overflow-x-auto" style={{ WebkitOverflowScrolling:"touch", scrollbarWidth:"none" }}>
          {VIEWS.map(v=>(
            <button key={v.id} onClick={()=>setView(v.id)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[11px] font-mono transition-all flex-shrink-0 whitespace-nowrap"
              style={{ background:view===v.id?"rgba(251,146,60,0.12)":"rgba(255,255,255,0.04)", border:view===v.id?"1px solid rgba(251,146,60,0.3)":"1px solid rgba(255,255,255,0.06)", color:view===v.id?"#FB923C":"rgba(255,255,255,0.45)", cursor:"pointer" }}>
              <i className={`fa-solid ${v.icon} text-[10px]`}/>{v.label}
            </button>
          ))}
        </div>
      </div>

      <div className="px-4 py-1 text-[10px] text-slate-400" role="status">
        {status==="loading"?"Loading calendar…":status==="unavailable"?"Calendar unavailable.":value?.hasMore?"Showing latest 200 events. Older records not loaded.": "Calendar loaded."}
        {value?.legacy&&" Older calendar server: event creation has no safe automatic retry; deletion unavailable."}
        {value?.invalid>0&&` ${value.invalid} records could not be displayed.`}
        {value?.items.some(e=>e.time===null)&&" Some event times are unknown."}
        {" Local date and time; no automatic reminders."}
        <button className="neon-btn !py-0.5 ml-2" onClick={()=>refresh(true)} disabled={busy}>Refresh</button>
        {notice&&<span className="ml-2 text-emerald-400">{notice}</span>}
        {draft&&!addDate&&<button onClick={()=>handleDayClick(civilDate(draft.date))} disabled={busy||status!=="loaded"} className="neon-btn ml-2">Resume unconfirmed event</button>}
        {draft&&!addDate&&pending.current?.legacy&&<button className="neon-btn ml-2" disabled={busy} onClick={dismissLegacy}>I checked the calendar; clear unconfirmed draft</button>}
      </div>
      {/* Upcoming ribbon */}
      {upcoming.length>0 && (
        <div className="flex-shrink-0 px-4 sm:px-5 py-2 flex gap-2 overflow-x-auto" style={{ borderBottom:"1px solid rgba(255,255,255,0.04)" }}>
          {upcoming.map(e=>(
            <motion.div key={e.id} initial={{opacity:0,y:-4}} animate={{opacity:1,y:0}}
              className="flex items-center gap-2 px-3 py-1.5 rounded-xl flex-shrink-0"
              style={{ background:`${e.color}10`, border:`1px solid ${e.color}25` }}>
              <div className="w-1.5 h-1.5 rounded-full" style={{ background:e.color }}/>
              <span className="text-[10px] font-medium text-slate-200 whitespace-nowrap">{e.title}</span>
              <CountdownBadge date={e.date} now={now}/>
            </motion.div>
          ))}
        </div>
      )}

      {/* Calendar body */}
      <div className="flex-1 overflow-hidden flex flex-col p-2 sm:p-3">
        <AnimatePresence mode="wait">
          <motion.div key={view} initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-6}}
            transition={{duration:0.22}} className="flex flex-col flex-1 overflow-hidden">
            {value&&view==="month" && <MonthView events={events} month={month} now={now} incomplete={incomplete} status={status} onDayClick={handleDayClick}/>} 
            {value&&view==="week" && <WeekView events={events} anchor={month} now={now} incomplete={incomplete} status={status} onDayClick={handleDayClick}/>} 
            {value&&view==="agenda" && <AgendaView events={events} now={now} incomplete={incomplete} onDayClick={handleDayClick}/>} 
          </motion.div>
        </AnimatePresence>
      </div>

      {/* Add modal */}
      <AnimatePresence>
        {addDate&&!confirm&&(
          <AddEventModal key={localDateKey(addDate)} date={addDate} events={events.filter(e=>e.date===localDateKey(addDate))} onSave={addEvent} onClose={()=>setAddDate(null)} onDelete={setConfirm} legacy={value?.legacy} busy={busy} locked={busy||status!=="loaded"} initialForm={draft?.date===localDateKey(addDate)?draft:undefined} message={message}/>
        )}
        {confirm&&<motion.div className="fixed inset-0 z-50 flex items-center justify-center p-4" style={{background:"rgba(0,0,0,0.7)"}} initial={{opacity:0}} animate={{opacity:1}} exit={{opacity:0}}>
          <motion.div role="alertdialog" aria-modal="true" aria-label="Confirm event deletion" className="rounded-2xl p-5 max-w-sm" style={glassStyle("rgba(255,0,60,0.2)")}>
            <p>Delete {confirm.title} from {confirm.date}?</p>
            {message&&<p role="alert">{message}</p>}
            <div className="flex gap-2 mt-3"><button className="neon-btn" disabled={busy} onClick={()=>{setConfirm(null);setMessage("");}}>Cancel</button><button className="neon-btn" disabled={busy||status!=="loaded"||value?.legacy||!events.some(e=>e.id===confirm.id)} onClick={del}>Delete event</button></div>
          </motion.div>
        </motion.div>}
      </AnimatePresence>
    </div>
  );
}
