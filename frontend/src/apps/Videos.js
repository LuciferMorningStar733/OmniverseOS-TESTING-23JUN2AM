import React,{useEffect,useRef,useState} from "react";
import {getAuthToken} from "../lib/api";
import {collectLocalVideos,VIDEO_LIMIT,videoMetadata,videoTime} from "../lib/localVideoSession";
import {formatSize} from "../lib/workspaceFiles";

const transition=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const control="text-xs bg-white/5 hover:bg-white/10 border border-white/15 rounded-lg px-3 py-2 transition disabled:opacity-40";

export default function Videos(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const changed=e=>{if(transition(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="videos-app" className="h-full p-5 text-white" role="status">Sign in to open your local video session.</div>;
 return <LocalVideos key={identity.epoch} scope={identity.scope}/>;
}
function LocalVideos({scope}){
 const [entries,setEntries]=useState([]),[selection,setSelection]=useState(null),[message,setMessage]=useState("");
 const next=useRef(0),files=useRef(null),live=useRef(false),retired=useRef(false),rows=useRef([]);
 useEffect(()=>{
  live.current=true;
  const revoke=e=>{if(transition(e)){live.current=false;retired.current=true;rows.current=[];}};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{live.current=false;window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[]);
 const current=()=>live.current&&!retired.current&&getAuthToken()===scope;
 const add=e=>{
  const selected=Array.from(e.target.files||[]);e.target.value="";
  if(!current()||!selected.length)return;
  const result=collectLocalVideos(rows.current,selected,()=>++next.current);
  rows.current=result.entries;setEntries(result.entries);
  const notices=[];
  if(result.added)notices.push(result.added+" added to this session.");
  if(result.invalid)notices.push(result.invalid+" unsupported, empty or oversized file(s) skipped.");
  if(result.full)notices.push(result.full+" skipped: session limit reached.");
  setMessage(notices.join(" "));
 };
 const choose=row=>{if(current())setSelection({id:row.id,ticket:++next.current});};
 const remove=row=>{
  if(!current())return;
  const updated=rows.current.filter(v=>v.id!==row.id);rows.current=updated;setEntries(updated);
  setSelection(s=>s?.id===row.id?null:s);
  setMessage("Removed from this session; original file unchanged.");
 };
 const selected=entries.find(row=>row.id===selection?.id);
 // A local session can contain different files sharing a name and size.
 // Reuse the existing opaque session ID only to distinguish ambiguous labels;
 // it never enters selection, file handling, persistence or a provider call.
 const nameCounts=new Map();
 for(const row of entries)nameCounts.set(row.file.name,(nameCounts.get(row.file.name)||0)+1);
 const duplicate=row=>nameCounts.get(row.file.name)>1;
 const sessionLabel=row=>row.file.name+(duplicate(row)?" (session item "+row.id+")":"");
 if(retired.current||scope!==getAuthToken())return <div data-testid="videos-app" role="status" className="p-5 text-white">Video session changed.</div>;
 return <div className="flex flex-col h-full text-white overflow-y-auto" data-testid="videos-app">
  <div className="p-3 sm:px-5 sm:pt-4 border-b border-white/10 flex flex-wrap items-center gap-2">
   <div className="flex-1 min-w-[160px]"><div className="mono-label">// Local media</div><p className="text-xs text-slate-400">Choose videos you have permission to play. Files stay in this browser session; nothing is uploaded or saved to your account.</p></div>
   <input ref={files} type="file" aria-label="Choose local videos" accept=".mp4,.m4v,.webm,.mov,video/mp4,video/webm,video/quicktime,video/x-m4v" multiple className="sr-only" onChange={add}/>
   <button className={control} disabled={entries.length>=VIDEO_LIMIT} onClick={()=>{if(current())files.current?.click();}}>Add videos</button>
  </div>
  {message&&<p role="status" className="text-xs text-slate-300 px-4 py-2">{message}</p>}
  <div className="flex-1 flex flex-col sm:grid sm:grid-cols-3 overflow-hidden min-h-0">
   <div className="sm:col-span-2 p-3 sm:p-5 flex flex-col min-h-0" style={{flex:"1 1 auto",minHeight:240}}>
    <div className="mono-label">// Player</div>
    <h2 className="font-heading text-base sm:text-xl font-bold mb-2 truncate">{selected?sessionLabel(selected):"Your video player"}</h2>
    {selected?<VideoPreview key={selection.ticket} row={selected} scope={scope} label={sessionLabel(selected)}/>:<div className="flex-1 rounded-xl border border-white/10 flex flex-col items-center justify-center p-5 text-center" style={{minHeight:180,background:"radial-gradient(ellipse at 75% 20%, #243353 0%, #080b15 65%)"}}>
     <i aria-hidden="true" className="fa-solid fa-circle-play text-4xl text-cyan-300/70 mb-4"/><p className="font-heading font-semibold">No video selected</p><p className="text-xs text-slate-400 mt-1">Add a local file, then select it to open the player.</p>
    </div>}
    <p className="mt-2 text-xs text-slate-400">MP4, M4V, WebM or MOV, up to 512 MiB each. Browser codec support varies. No autoplay.</p>
   </div>
   <aside className="border-t sm:border-t-0 sm:border-l border-white/10 p-3 sm:p-4 flex-shrink-0 overflow-auto">
    <div className="mono-label mb-2">// Session playlist · {entries.length}/{VIDEO_LIMIT}</div>
    {!entries.length&&<p className="text-xs text-slate-400">Your session playlist is empty.</p>}
    <div className="flex sm:flex-col gap-2 overflow-x-auto sm:overflow-x-visible pb-1">
     {entries.map(row=><div key={row.id} className="flex-shrink-0 sm:flex-shrink rounded-lg border border-white/10 p-2 transition hover:bg-white/5" style={{minWidth:170}}>
      <button aria-label={"Open "+sessionLabel(row)} aria-pressed={selected?.id===row.id} onClick={()=>choose(row)} className={"w-full text-left flex gap-2 rounded-lg p-1 "+(selected?.id===row.id?"bg-cyan-400/10":"hover:bg-white/5")}>
       <div aria-hidden="true" className="w-14 h-10 rounded flex items-center justify-center bg-gradient-to-br from-[#243353] to-[#090b17]"><i className="fa-solid fa-film text-cyan-300/70"/></div>
       <div className="flex-1 min-w-0"><div className="text-xs font-semibold break-words">{row.file.name}</div>{duplicate(row)&&<div className="text-[10px] text-cyan-300">{"Session item "+row.id}</div>}<div className="text-[10px] text-slate-400">{formatSize(row.file.size)}</div></div>
      </button>
      <button aria-label={"Remove "+sessionLabel(row)} className="text-[10px] text-slate-400 px-1 py-1 hover:text-white" onClick={()=>remove(row)}>Remove from session</button>
     </div>)}
    </div>
   </aside>
  </div>
 </div>;
}

function VideoPreview({row,scope,label}){
 const ref=useRef(null),[state,setState]=useState({kind:"loading"});
 useEffect(()=>{
  const player=ref.current;
  if(!player||scope!==getAuthToken())return;
  let url,active=true,timer;
  const owned=()=>active&&scope===getAuthToken()&&player.getAttribute("src")===url;
  const release=()=>{
   if(!active)return;active=false;
   clearTimeout(timer);player.removeEventListener("loadedmetadata",metadata);player.removeEventListener("error",failed);
   window.removeEventListener("omniverse:auth-changed",revoked);window.removeEventListener("storage",revoked);
   if(url){
    try{player.pause();}catch{/* media may already be detached */}
    player.removeAttribute("src");
    try{player.load();}catch{/* decoder may be unavailable */}
    try{URL.revokeObjectURL(url);}catch{/* already unavailable */}
   }
  };
  const fail=message=>{if(!owned())return;release();setState({kind:"error",message});};
  const metadata=()=>{
   // An old media event cannot activate a subsequent selection.
   if(!owned()||player.currentSrc!==url)return;
   const result=videoMetadata(player);
   if(!result){fail("A playable video track or finite duration could not be verified.");return;}
   clearTimeout(timer);setState({kind:"ready",...result});
  };
  const failed=()=>{if(owned()&&(!player.currentSrc||player.currentSrc===url))fail("This file could not be decoded by your browser.");};
  const revoked=e=>{if(transition(e))release();};
  setState({kind:"loading"});
  try{
   url=URL.createObjectURL(row.file);
   if(typeof url!=="string"||!url.startsWith("blob:"))throw Error("Local media URL unavailable");
   player.addEventListener("loadedmetadata",metadata);player.addEventListener("error",failed);
   window.addEventListener("omniverse:auth-changed",revoked);window.addEventListener("storage",revoked);
   timer=setTimeout(()=>fail("Video metadata could not be loaded. Select the file again to retry."),15000);
   player.setAttribute("src",url);
  }catch{release();if(scope===getAuthToken())setState({kind:"error",message:"Local video playback is unavailable in this browser."});}
  return release;
 },[row,scope]);
 return <div className="flex-1 rounded-xl overflow-hidden bg-black border border-white/10 min-h-0 flex flex-col" style={{minHeight:180}}>
  <video ref={ref} data-testid="video-player" aria-label={"Local video: "+label} controls={state.kind==="ready"} playsInline preload="metadata" className="w-full flex-1 object-contain min-h-0" />
  {state.kind==="loading"&&<p role="status" className="text-xs p-2 text-slate-400">Checking local video metadata…</p>}
  {state.kind==="error"&&<p role="alert" className="text-xs p-3 text-amber-200">{state.message}</p>}
  {state.kind==="ready"&&<p className="text-xs p-2 text-slate-400">{state.width} × {state.height} · {videoTime(state.duration)} · {formatSize(row.file.size)}</p>}
 </div>;
}
