import React,{useCallback,useEffect,useRef,useState} from "react";
import {motion,AnimatePresence} from "framer-motion";
import {getAuthToken} from "../lib/api";
import {EXPORT_SOURCES,exportIdentity,collectExport,buildExportArtifact} from "../lib/workspaceExport";

function ProgressBar({progress}){
 return <div className="h-1 bg-white/[0.07] rounded-full overflow-hidden mt-2"><motion.div animate={{width:progress+"%"}} transition={{ease:"easeOut"}} className="h-full bg-[#00F0FF] rounded-full" style={{boxShadow:"0 0 8px #00F0FF80"}}/></div>;
}
const statusLabel={loading:"Reading…",snapshot:"Snapshot",partial:"Partial",unavailable:"Unavailable"};
function SourceRow({src,checked,onChange,status,disabled}){
 const color=status==="snapshot"?"#39FF14":status==="partial"?"#F59E0B":status==="unavailable"?"#FF003C":"#00F0FF";
 return <label className="flex items-center gap-2.5 px-3 py-2.5 rounded-xl transition-all focus-within:ring-2 focus-within:ring-cyan-300"
  style={{background:checked?src.color+"08":"rgba(255,255,255,0.02)",border:"1px solid "+(checked?src.color+"25":"rgba(255,255,255,0.06)"),cursor:disabled?"default":"pointer"}}>
  <input className="sr-only" type="checkbox" aria-label={src.label} checked={checked} disabled={disabled} onChange={e=>onChange(src.id,e.target.checked)}/>
  <span aria-hidden="true" className="w-4 h-4 rounded flex items-center justify-center shrink-0" style={{border:"2px solid "+(checked?src.color:"rgba(255,255,255,0.2)"),background:checked?src.color:"transparent",color:"black"}}>{checked&&<i className="fa-solid fa-check text-[8px]"/>}</span>
  <i aria-hidden="true" className={"fa-solid "+src.icon} style={{color:src.color,width:16}}/>
  <span className="text-xs font-semibold flex-1" style={{color:checked?"#fff":"#94a3b8"}}>{src.label}</span>
  {!!status&&<span className="text-[10px] font-mono" style={{color}}>{statusLabel[status]}</span>}
 </label>;
}
export default function ExportManager(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const change=e=>{if(exportIdentity(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",change);window.addEventListener("storage",change);
  return()=>{window.removeEventListener("omniverse:auth-changed",change);window.removeEventListener("storage",change);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <p role="status">Sign in to prepare your workspace snapshot.</p>;
 return <ExportSession key={identity.epoch} scope={identity.scope}/>;
}
function ExportSession({scope}){
 const [selected,setSelected]=useState([]),[format,setFormat]=useState("zip"),[busy,setBusy]=useState(false),[progress,setProgress]=useState(0);
 const [statuses,setStatuses]=useState({}),[message,setMessage]=useState(""),[ready,setReady]=useState(null);
 const live=useRef(false),retired=useRef(false),request=useRef(null),download=useRef(null);
 const active=useCallback(()=>live.current&&!retired.current&&getAuthToken()===scope,[scope]);
 const clearDownload=useCallback(()=>{
  if(download.current){clearTimeout(download.current.timer);URL.revokeObjectURL(download.current.url);download.current=null;}
 },[]);
 const abort=useCallback(()=>{request.current?.abort();request.current=null;clearDownload();},[clearDownload]);
 useEffect(()=>{
  live.current=true;
  const revoke=e=>{if(exportIdentity(e)){live.current=false;retired.current=true;abort();}};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{live.current=false;abort();window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[abort]);
 const discard=()=>{setReady(null);setStatuses({});setMessage("");setProgress(0);clearDownload();};
 const toggle=(id,checked)=>{if(!active()||busy)return;discard();setSelected(old=>checked?[...old.filter(x=>x!==id),id]:old.filter(x=>x!==id));};
 const toggleAll=()=>{if(!active()||busy)return;discard();setSelected(old=>old.length===EXPORT_SOURCES.length?[]:EXPORT_SOURCES.map(s=>s.id));};
 const prepare=async()=>{
  if(!active()||!selected.length||request.current)return;
  discard();const ctrl=new AbortController();request.current=ctrl;setBusy(true);
  const valid=()=>active()&&request.current===ctrl&&!ctrl.signal.aborted;
  try{
   const rows=await collectExport(selected,scope,ctrl.signal,valid,(id,status,done,total)=>{
    if(valid()){setStatuses(old=>({...old,[id]:status}));setProgress(Math.round(done/total*100));}
   });
   if(!valid())return;
   const artifact=await buildExportArtifact(rows,format);
   if(!valid())return;
   setStatuses(Object.fromEntries(artifact.manifest.sources.map(s=>[s.id,s.status])));
   setReady(artifact);setMessage("Snapshot prepared. Review the source results, then choose Download.");
  }catch{
   if(valid())setMessage("Snapshot not prepared. Identity, response or selected sources could not be verified. No download was started.");
  }finally{if(request.current===ctrl){request.current=null;if(active())setBusy(false);}}
 };
 const cancel=()=>{if(!active())return;abort();setBusy(false);discard();setMessage("Preparation cancelled. No download was started.");};
 const save=()=>{
  if(!active()||!ready||busy)return;
  clearDownload();
  try{
   const url=URL.createObjectURL(new Blob([ready.bytes],{type:ready.mime}));
   const entry={url,timer:null};download.current=entry;
   const a=document.createElement("a");a.href=url;a.download=ready.filename;a.rel="noopener";
   if(!active()){clearDownload();return;}
   a.click();
   if(download.current===entry)entry.timer=setTimeout(()=>{if(download.current===entry)clearDownload();},5000);
   if(active())setMessage("Browser download requested. Confirm the file in your Downloads folder.");
  }catch{clearDownload();if(active())setMessage("Download request could not be started.");}
 };
 if(retired.current||getAuthToken()!==scope)return <p role="status">Export session changed.</p>;
 return <section data-testid="workspace-export" className="flex flex-col gap-4">
  <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-heading font-bold text-sm">Workspace snapshot</h3><p className="text-xs text-slate-400">Choose sources explicitly. Reads use your signed-in workspace; packaging runs locally.</p></div><button className="neon-btn" disabled={busy} onClick={toggleAll}>{selected.length===EXPORT_SOURCES.length?"Deselect all":"Select all listed sources"}</button></div>
  <p className="text-[11px] text-slate-400">Exports contain private material and are not encrypted. Keep downloaded files safe. Files, photo library, private channels, chat history and local-only settings are not included.</p>
  <div className="flex flex-col gap-1.5">{EXPORT_SOURCES.map(src=><SourceRow key={src.id} src={src} checked={selected.includes(src.id)} onChange={toggle} status={statuses[src.id]} disabled={busy}/>)}</div>
  <div><div className="mono-label mb-2">Export format</div><div className="flex gap-2">{[{id:"zip",label:"ZIP Archive",desc:"JSON per source + manifest"},{id:"json",label:"JSON Bundle",desc:"One file with manifest"}].map(f=><button key={f.id} aria-label={f.label} aria-pressed={format===f.id} disabled={busy} onClick={()=>{if(active()){discard();setFormat(f.id);}}} className="flex-1 text-left p-3 rounded-xl border transition-colors" style={{borderColor:format===f.id?"#00F0FF66":"#ffffff14",background:format===f.id?"#00F0FF14":"#ffffff08",color:format===f.id?"#00F0FF":"#94a3b8"}}><strong className="text-xs">{f.label}</strong><p className="text-[10px]">{f.desc}</p></button>)}</div></div>
  <AnimatePresence>{busy&&<motion.div initial={{opacity:0,y:6}} animate={{opacity:1,y:0}} exit={{opacity:0}}><div className="text-xs text-cyan-300" role="status">Reading selected snapshots… {progress}%</div><ProgressBar progress={progress}/><button className="neon-btn mt-2" onClick={cancel}>Cancel preparation</button></motion.div>}</AnimatePresence>
  {!busy&&<motion.button whileTap={{scale:.97}} aria-label={"Prepare "+selected.length+" selected source"+(selected.length!==1?"s":"")} className="neon-btn primary w-full justify-center" disabled={!selected.length} onClick={prepare}>Prepare {selected.length} selected source{selected.length!==1?"s":""}</motion.button>}
  {message&&<p role="status" className="text-xs text-slate-300">{message}</p>}
  {ready&&<div className="p-3 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.04]">
   <div className="mono-label mb-2">Review prepared snapshot</div>
   <ul className="space-y-1 text-xs text-slate-300">{ready.manifest.sources.map(s=><li key={s.id}>{s.label}: {s.status==="unavailable"?"Unavailable — not included":s.count+" records"+(s.status==="partial"?" (partial, bounded or invalid records omitted)":" (bounded snapshot)")}</li>)}</ul>
   <p className="text-[10px] text-slate-500 mt-2">Source snapshots were fetched separately. This is not an atomic or full account backup.</p>
   <button className="neon-btn primary mt-3 w-full justify-center" onClick={save}>Download prepared {format.toUpperCase()}</button>
   <button className="neon-btn mt-2 w-full justify-center" onClick={discard}>Discard prepared snapshot</button>
  </div>}
 </section>;
}
