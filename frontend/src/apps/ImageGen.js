import React,{useEffect,useRef,useState} from "react";
import {getAuthToken,imageWorkspaceApi} from "../lib/api";
import {useScopedWorkspaceRead} from "../lib/useScopedWorkspaceRead";
import {operationId} from "../lib/taskBoardEvidence";
import {activeImageState,imageSrc,imageJobReceipt,normalizeImageStatus,normalizeImageHistory,normalizePending} from "../lib/imageWorkspaceEvidence";

const STORAGE_TRANSITION=e=>e?.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue));
const progressLabels={queued:"Queued on server…",loading_model:"Loading cached local model…",generating:"Loading cached model and generating on server…",validating:"Validating output pixels…"};
const POLLS=25,INTERVAL=1200;
async function readWorkspace(scope,signal){
 const [a,b,c]=await Promise.allSettled([imageWorkspaceApi.status(scope,signal),imageWorkspaceApi.history(scope,signal),imageWorkspaceApi.pending(scope,signal)]);
 let history=b.status==="fulfilled"?normalizeImageHistory(b.value):null;
 if(b.status==="rejected"&&[404,405].includes(b.reason?.response?.status)&&!signal?.aborted&&scope===getAuthToken()){
  try{history=normalizeImageHistory(await imageWorkspaceApi.legacyHistory(scope,signal),true);}catch{/* explicit unavailable */}
 }
 return {config:a.status==="fulfilled"?normalizeImageStatus(a.value):null,history,pending:c.status==="fulfilled"?normalizePending(c.value):null};
}
function delay(signal){
 return new Promise((resolve,reject)=>{
  if(signal.aborted){reject(Error("Stopped checking"));return;}
  let timer;
  const abort=()=>{clearTimeout(timer);signal.removeEventListener("abort",abort);reject(Error("Stopped checking"));};
  timer=setTimeout(()=>{signal.removeEventListener("abort",abort);resolve();},INTERVAL);
  signal.addEventListener("abort",abort,{once:true});
 });
}
export default function ImageGen(){
 const [revision,setRevision]=useState(0);
 useEffect(()=>{const changed=e=>{if(STORAGE_TRANSITION(e))setRevision(x=>x+1);};window.addEventListener("storage",changed);return()=>window.removeEventListener("storage",changed);},[]);
 return <ImageSession key={revision}/>;
}
function ImageSession(){
 const state=useScopedWorkspaceRead(readWorkspace);
 return <ImageWorkspace key={state.scopeVersion} state={state}/>;
}
function ImageWorkspace({state}){
 const {scope,value,status,refresh}=state;
 const [prompt,setPrompt]=useState(""),[pending,setPending]=useState(null),[ignored,setIgnored]=useState([]),[busy,setBusy]=useState(false),[progress,setProgress]=useState(""),[message,setMessage]=useState(""),
  [selected,setSelected]=useState(null),[sessionImages,setSessionImages]=useState([]),[broken,setBroken]=useState([]),[clearable,setClearable]=useState(false);
 const inFlight=useRef(null),alive=useRef(true),promptRef=useRef(null);
 useEffect(()=>{
  alive.current=true;
  const auth=e=>{if(STORAGE_TRANSITION(e)||getAuthToken()!==scope){inFlight.current?.abort();inFlight.current=null;}};
  window.addEventListener("omniverse:auth-changed",auth);window.addEventListener("storage",auth);
  return()=>{alive.current=false;inFlight.current?.abort();inFlight.current=null;window.removeEventListener("omniverse:auth-changed",auth);window.removeEventListener("storage",auth);};
 },[scope]);
 const history=value?.history,config=value?.config,remotePending=value?.pending;
 const gallery=[...sessionImages,...(history?.items||[])].filter((x,i,all)=>all.findIndex(y=>y.id===x.id)===i).slice(0,12);
 const shown=selected||gallery[0]||null;
 const remoteItems=(remotePending?.items||[]).filter(x=>!ignored.includes(x.operation_id)&&x.operation_id!==pending?.operation_id);
 const canGenerate=status==="loaded"&&config?.localAvailable&&remotePending&&!remotePending.hasMore&&!remoteItems.length&&!pending&&!busy&&!!scope&&prompt.trim().length>0&&prompt.trim().length<=2000;
 const current=ctrl=>alive.current&&inFlight.current===ctrl&&!ctrl.signal.aborted&&getAuthToken()===scope;
 const selectImage=asset=>{setSelected(asset);setMessage("");};
 function terminal(j){
  if(j.status==="completed"){
   const image={...j.image,confirmedInHistory:j.persisted};
   setSessionImages(rows=>[image,...rows.filter(x=>x.id!==image.id)].slice(0,8));
   setSelected(image);setPending(null);setIgnored(rows=>[...rows.filter(x=>x!==j.operation_id),j.operation_id].slice(-20));
   setClearable(false);setMessage(j.persisted?"Image generated and history confirmed.":"Image generated; history save not confirmed. Keep this result open if needed.");refresh(true);
   return true;
  }
  if(j.status==="failed"){
   setPending(null);setIgnored(rows=>[...rows.filter(x=>x!==j.operation_id),j.operation_id].slice(-20));setClearable(false);setMessage("Generation failed. No completed image was returned.");refresh(true);return true;
  }
  if(j.status==="unconfirmed"){
   setClearable(true);setMessage("Worker progress unconfirmed. Check the same operation or review history before starting another.");return true;
  }
  setProgress(progressLabels[j.status]);return false;
 }
 async function run(command,submit){
  if(inFlight.current||!alive.current||!scope||scope!==getAuthToken())return;
  const ctrl=new AbortController();inFlight.current=ctrl;setBusy(true);setClearable(false);setPending(command);setProgress(submit?"Submitting one generation request…":"Checking existing operation…");setMessage("");
  let expected=command;
  try{
   let raw=submit?await imageWorkspaceApi.generate({
    operation_id:command.operation_id,prompt:command.prompt,engine:command.engine,width:command.width,height:command.height,steps:command.steps
   },scope,ctrl.signal):await imageWorkspaceApi.operation(command.operation_id,scope,ctrl.signal);
   if(!current(ctrl))return;
   let j=imageJobReceipt(raw,expected);if(!j)throw Error("Unconfirmed job receipt");
   expected={...expected,generation_id:j.generation_id};setPending(expected);
   if(terminal(j))return;
   for(let i=0;i<POLLS;i++){
    await delay(ctrl.signal);if(!current(ctrl))return;
    raw=await imageWorkspaceApi.job(expected.generation_id,scope,ctrl.signal);
    if(!current(ctrl))return;
    j=imageJobReceipt(raw,expected);if(!j)throw Error("Unconfirmed job receipt");
    if(terminal(j))return;
   }
   setMessage("Generation is not finished. Resume checking the same job; no duplicate was submitted.");
  }catch(e){
   if(current(ctrl)){
    setClearable(true);
    const code=e?.response?.status;
    setMessage(code===429?"Worker busy or quota reached. Check the same operation before another request.":"Job receipt unconfirmed. Resume checking the original operation or review history; no automatic retry.");
   }
  }finally{
   if(inFlight.current===ctrl){inFlight.current=null;if(alive.current&&scope===getAuthToken()){setBusy(false);setProgress("");}}
  }
 }
 const generate=()=>{
  if(!canGenerate||inFlight.current)return;
  let id;try{id=operationId();}catch{setMessage("Secure operation identity unavailable. No request sent.");return;}
  run({operation_id:id,generation_id:null,prompt:prompt.trim(),engine:"local",width:1024,height:1024,steps:4},true);
 };
 const stopChecking=()=>{
  if(!inFlight.current)return;
  inFlight.current.abort();inFlight.current=null;setBusy(false);setProgress("");setClearable(false);
  setMessage("Stopped checking. The server job may still be running; resume the same operation.");
 };
 const clearMarker=()=>{
  if(!pending||busy||!clearable)return;
  setIgnored(rows=>[...rows.filter(x=>x!==pending.operation_id),pending.operation_id].slice(-20));setPending(null);setClearable(false);
  setMessage("Local pending marker cleared after review. No server job was cancelled or deleted.");refresh(true);
 };
 const src=shown&&!broken.includes(shown.id)?imageSrc(shown):null;

 return (
  <div className="flex flex-col sm:grid sm:grid-cols-3 h-full text-white" data-testid="imagegen-app">
   <div className="sm:col-span-2 flex flex-col p-4 sm:p-5 border-b sm:border-b-0 sm:border-r border-white/10" style={{flex:"1 1 auto",minHeight:"55%"}}>
    <div className="mono-label">// Visual Synthesis</div>
    <h2 className="font-heading text-xl sm:text-2xl font-bold mb-1">Image Generation</h2>
    <div className="text-[10px] text-slate-400 font-mono mb-2">
     {shown?.provider ? `Recorded provider: ${shown.provider}`:"Server-local image runtime"} · No silent cloud fallback
    </div>
    <div className="flex flex-wrap gap-2 items-center text-xs mb-3">
     <span className="neon-btn !py-1 !px-2 border-cyan-400/50">Server-local</span>
     <span className="text-slate-500">Cloud generation unavailable</span>
     <button className="neon-btn !py-1 ml-auto" disabled={busy} onClick={()=>refresh(true)}>Refresh</button>
    </div>
    <p className="text-[11px] text-slate-400 mb-2">{status==="loading"?"Checking workspace…":config?.message||"Engine availability unconfirmed."}</p>
    <div className="flex-1 flex items-center justify-center glass-light rounded-xl overflow-hidden mb-3 relative" style={{minHeight:160}}>
     {busy?<div className="text-center p-4">
       <div className="inline-block w-12 h-12 rounded-full border-2 border-[#00F0FF] border-t-transparent animate-spin"/>
       <div className="mono-label mt-3 text-[#00F0FF]">// IMAGE JOB</div><p role="status" className="text-xs font-mono text-cyan-300 mt-2">{progress}</p>
       <button className="neon-btn mt-3" onClick={stopChecking}>Stop checking</button>
      </div>:src?<><img key={shown.id} src={src} alt={shown.prompt} className="w-full h-full object-contain" onError={()=>{setBroken(x=>[...x,shown.id]);setMessage("This image could not be displayed.");}}/>
       <div className="absolute bottom-0 left-0 right-0 px-3 pb-2 pt-6 bg-gradient-to-t from-black/80 to-transparent pointer-events-none">
        <div className="text-xs font-mono text-slate-200 line-clamp-2">{shown.prompt}</div>
        <div className="text-[10px] text-slate-300">{shown.width}×{shown.height} · {shown.provider||"Provider unknown"}{shown.confirmedInHistory===false?" · History unconfirmed":""}</div>
       </div></>:<div className="text-center text-slate-500 p-4">
        <i className="fa-solid fa-image text-5xl opacity-30"/><div className="mt-3 text-sm">{shown?"Image unavailable":"Describe what you want to see"}</div>
        <p className="text-[11px] mt-1">Only verified image bytes are displayed.</p>
       </div>}
    </div>
    {message&&<p role="status" className="text-xs text-amber-200 mb-2">{message}</p>}
    {pending&&!busy&&<div className="flex flex-wrap gap-2 mb-2 text-xs">
      <button className="neon-btn" onClick={()=>run(pending,false)}>Resume checking</button>
      {clearable&&<button className="neon-btn" onClick={clearMarker}>Clear marker after checking history</button>}
     </div>}
    {!pending&&remoteItems.length>0&&<div className="text-xs text-slate-400 mb-2">
      <div>Existing pending operations; choose one to check.</div>
      {remoteItems.map(job=><button key={job.operation_id} className="neon-btn mt-1 mr-1" disabled={busy} onClick={()=>run(job,false)}>Resume {job.prompt.slice(0,40)}</button>)}
     </div>}
    {remotePending?.hasMore&&<p role="alert" className="text-xs text-amber-300">Additional pending jobs exist. Resolve them before starting another.</p>}
    {status==="loaded"&&!remotePending&&<p className="text-xs text-amber-300">Pending operations cannot be confirmed; new generation is disabled.</p>}
    <div className="flex gap-2 flex-shrink-0">
      <input ref={promptRef} data-testid="image-prompt" aria-label="Image prompt" maxLength={2000} value={prompt}
       onChange={e=>setPrompt(e.target.value)} onKeyDown={e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();generate();}}}
       placeholder="A detailed scene, lighting and viewpoint…" className="input-cyber flex-1 min-w-0"/>
      <button data-testid="image-generate" disabled={!canGenerate} onClick={generate} className="neon-btn primary flex-shrink-0">Generate</button>
    </div>
    <p className="text-[10px] text-slate-400 mt-2">Runs on the configured server, not this device. Uses cached weights only; no automatic model download or external prompt forwarding from this tool.</p>
   </div>
   <div className="p-3 sm:p-4 overflow-y-auto flex-shrink-0">
     <div className="mono-label mb-2">// History</div>
     {history?.legacy&&<p className="text-xs text-amber-300 mb-2">Older server: read-only stored PNG history. Updated backend required for verified jobs.</p>}
     {history&&(history.hasMore||history.invalid>0)&&<p className="text-xs text-amber-300 mb-2">Partial history. {history.invalid>0?`${history.invalid} unavailable or invalid images omitted.`:""}</p>}
     {status==="loading"&&!history?<p className="text-xs text-slate-500">Loading history…</p>:!history?<p role="alert" className="text-xs text-amber-300">History unavailable. Refresh to retry.</p>:gallery.length===0?<p className="text-xs text-slate-500">{history.hasMore||history.invalid?"No verified images in this partial snapshot.":"No recorded images yet."}</p>:null}
     <div className="grid grid-cols-3 sm:grid-cols-2 gap-2">
      {gallery.map(img=><button key={img.id} onClick={()=>selectImage(img)} title={img.prompt} aria-label={`View ${img.prompt}${broken.includes(img.id)?" (preview unavailable)":""}`} aria-pressed={shown?.id===img.id}
       className={`rounded-lg overflow-hidden aspect-square border transition relative ${shown?.id===img.id?"border-[#00F0FF]":"border-white/10 hover:border-white/30"}`}>
       {broken.includes(img.id)?<div className="flex items-center justify-center h-full text-slate-500"><i className="fa-solid fa-image-slash"/></div>:<img src={imageSrc(img)} alt={img.prompt} className="w-full h-full object-cover" onError={()=>setBroken(x=>[...x,img.id])}/>}
      </button>)}
     </div>
   </div>
  </div>
 );
}
