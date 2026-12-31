import React,{useEffect,useRef,useState} from "react";
import {cortexScheduler,reminderDraft} from "../lib/cortexScheduler";

export default function ReminderPanel(){
  const [snapshot,setSnapshot]=useState(()=>cortexScheduler.snapshot());
  const [title,setTitle]=useState(""),[minutes,setMinutes]=useState("15"),[recur,setRecur]=useState("none");
  const [pending,setPending]=useState(null),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
  const lock=useRef(false),alive=useRef(false);
  useEffect(()=>{alive.current=true;const unsub=cortexScheduler.subscribe(setSnapshot);return()=>{alive.current=false;unsub();};},[]);
  useEffect(()=>{if(snapshot.status==="signed-out"){setPending(null);setTitle("");setMessage("");}},[snapshot.status]);
  const submit=async request=>{
    if(lock.current)return;
    const scope=cortexScheduler.scope,epoch=cortexScheduler.epoch;
    lock.current=true;setBusy(true);setMessage("");
    try{
      const entry=await cortexScheduler.schedule(request);
      if(!alive.current||!cortexScheduler.valid(scope,epoch))return;
      setPending(null);setTitle("");setMessage(entry.status==="cancelled"||entry.status==="acknowledged"?"That reminder no longer needs action.":"Saved by server. Delivery requires the workspace to reconnect.");
    }catch{if(alive.current&&cortexScheduler.valid(scope,epoch)){setPending(request);setMessage("Save unconfirmed. Retry the same request or refresh the server list before starting another.");}}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  const create=()=>{
    const draft=reminderDraft({title,delay_ms:Number(minutes)*60000,recur});
    if(!draft){setMessage("Enter a title and a delay of 1 second to 30 days.");return;}
    try{const request={...draft,operation_id:crypto.randomUUID()};setPending(request);void submit(request);}
    catch{setMessage("Cannot create a safe operation ID in this browser.");}
  };
  const change=async(job,ack)=>{
    if(lock.current)return;const scope=cortexScheduler.scope,epoch=cortexScheduler.epoch;lock.current=true;setBusy(true);setMessage("");
    try{if(ack)await cortexScheduler.acknowledge(job);else await cortexScheduler.cancel(job.id);
      if(alive.current&&cortexScheduler.valid(scope,epoch))setMessage(ack?"Acknowledged by server.":"Cancellation confirmed by server.");
    }catch{if(alive.current&&cortexScheduler.valid(scope,epoch))setMessage("Change unconfirmed. Refresh or retry.");}
    finally{lock.current=false;if(alive.current)setBusy(false);}
  };
  return <div className="glass-light rounded-xl p-4 sm:p-5 mb-3" data-testid="reminder-panel">
    <div className="mono-label">// Cortex Scheduler</div>
    <h3 className="font-heading text-base font-bold mb-1">Server reminders</h3>
    <button onClick={()=>window.dispatchEvent(new Event("cortex:open-return-brief"))} className="text-xs text-cyan-300 mb-2">Check workspace summary now</button>
    <p className="text-xs text-slate-400 mb-3">Reminders are stored on the server and checked while connected. No offline push or background task execution. Older browser-only reminders are not migrated automatically.</p>
    <div className="flex justify-between gap-2 text-xs mb-3"><span role="status">{snapshot.status==="available"?(snapshot.capped?"Showing first 100 server records":"Server list verified"):snapshot.status==="loading"?"Checking server…":"Server reminders unavailable"}</span>
      <button onClick={()=>void cortexScheduler.refresh()} className="text-cyan-300">Refresh</button></div>
    <div className="space-y-2 mb-3">
      <label className="block text-xs">Reminder title<input className="w-full rounded p-2 bg-black/30" maxLength={180} value={title} onChange={e=>setTitle(e.target.value)} disabled={Boolean(pending)||busy}/></label>
      <label className="block text-xs">Delay in minutes<input className="w-full rounded p-2 bg-black/30" type="number" min="0.017" max="43200" step="any" value={minutes} onChange={e=>setMinutes(e.target.value)} disabled={Boolean(pending)||busy}/></label>
      <label className="block text-xs">Repeat<select className="w-full rounded p-2 bg-black/30" value={recur} onChange={e=>setRecur(e.target.value)} disabled={Boolean(pending)||busy}><option value="none">Once</option><option value="daily">Every 24 hours</option><option value="weekly">Every 7 days</option></select></label>
      {pending?<div className="flex gap-3"><button disabled={busy} onClick={()=>void submit(pending)} className="text-cyan-300">Retry same reminder</button><button disabled={busy} onClick={()=>{setPending(null);setMessage("Draft discarded. Check server list for any already saved reminder.");}} className="text-slate-400">Discard draft</button></div>:
        <button disabled={busy} onClick={create} className="neon-btn primary">Save reminder</button>}
    </div>
    {snapshot.proposals.map(p=><div key={p.operation_id} className="rounded-lg p-2 bg-cyan-900/20 mb-2">
      <div className="text-xs text-cyan-300">Unconfirmed Cortex proposal</div><div>{p.title}</div><div className="text-xs">{Math.round(p.delay_ms/1000)} seconds from confirmation · {p.recur}</div>
      <button disabled={busy||Boolean(pending)} aria-label={"Confirm reminder "+p.title} onClick={()=>{setPending(p);void submit(p);}} className="text-cyan-300 mr-3">Confirm reminder</button>
      <button disabled={busy} aria-label={"Discard proposal "+p.title} onClick={()=>cortexScheduler.discardProposal(p.operation_id)} className="text-slate-400">Discard proposal</button>
    </div>)}
    {snapshot.status==="available"&&!snapshot.jobs.length&&<p className="text-xs text-slate-400">No active server reminders.</p>}
    {snapshot.jobs.map(job=><div key={job.id} className="rounded-lg p-2 bg-cyan-900/20 mb-2 flex gap-2 items-center">
      <i className="fa-solid fa-clock text-cyan-300"/><div className="flex-1 min-w-0"><div className="truncate">{job.title}</div><div className="text-xs text-slate-400">{job.status==="due"?"Due — awaiting acknowledgement":"Scheduled: "+new Date(job.due_ms).toLocaleString()} · {job.recur}</div></div>
      {job.status==="due"&&<button disabled={busy} aria-label={"Acknowledge reminder "+job.title} onClick={()=>void change(job,true)} className="text-cyan-300">Acknowledge</button>}
      <button disabled={busy} onClick={()=>void change(job,false)} className="text-red-300" aria-label={"Cancel reminder "+job.title}>Cancel</button>
    </div>)}
    {message&&<p role="status" className="text-xs text-slate-300 mt-2">{message}</p>}
  </div>;
}
