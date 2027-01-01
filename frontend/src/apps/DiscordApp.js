import React,{useCallback,useEffect,useRef,useState} from "react";
import {getAuthToken,privateChannelsApi} from "../lib/api";
import {operationId} from "../lib/workspaceFiles";
import {GROUPS,PROVIDERS,validMessage,normalizeChannelPage,confirmChannelEntry,confirmChannelRemoval,channelStatus} from "../lib/privateChannelEvidence";

const transition=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const CHANNEL_LIST_ERROR="Channel storage unavailable. Stored entries were not changed.";
const btn="px-3 py-2 text-xs rounded-lg border border-white/15 hover:bg-white/10 transition disabled:opacity-40";
export default function DiscordApp(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const changed=e=>{if(transition(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="discord-app" className="p-5 text-white" role="status">Sign in to view your private channels.</div>;
 return <ChannelSession key={identity.epoch} scope={identity.scope}/>;
}
function ChannelSession({scope}){
 const [groupId,setGroup]=useState("omni"),[channelId,setChannel]=useState("omni-general"),[drafts,setDrafts]=useState({}),[pending,setPending]=useState({});
 const retired=useRef(false);
 useEffect(()=>{
  const revoke=e=>{if(transition(e))retired.current=true;};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[]);
 const group=GROUPS.find(g=>g.id===groupId),channel=group.channels.find(c=>c.id===channelId)||group.channels[0];
 const draft=drafts[channel.id]||"",request=pending[channel.id]||null;
 const setDraft=value=>setDrafts(v=>({...v,[channel.id]:value}));
 const setRequest=value=>setPending(v=>({...v,[channel.id]:value}));
 if(retired.current||scope!==getAuthToken())return <div data-testid="discord-app" className="p-5 text-white" role="status">Channel session changed.</div>;
 return <div className="flex flex-col h-full text-white" data-testid="discord-app">
  <div className="border-b border-white/10 px-4 py-2"><div className="mono-label text-cyan-300">// Private channels</div><p className="text-xs text-slate-400">Your workspace, not a connected Discord server. No other members or external messaging. Save notes privately, or explicitly ask a selected AI provider.</p></div>
  <div className="flex flex-col sm:flex-row flex-1 min-h-0 overflow-hidden">
   <aside className="sm:w-16 flex sm:flex-col items-center px-2 py-2 gap-2 border-b sm:border-b-0 sm:border-r border-white/10 bg-black/40">
    {GROUPS.map(g=><button key={g.id} aria-label={g.name} aria-pressed={groupId===g.id} onClick={()=>{setGroup(g.id);setChannel(g.channels[0].id);}} className={"w-10 h-10 rounded-2xl flex items-center justify-center font-heading font-bold transition-all "+(groupId===g.id?"bg-[#00F0FF] text-black":"bg-white/10 hover:bg-white/20")}>{g.name[0]}</button>)}
   </aside>
   <nav className="flex flex-wrap sm:flex-col sm:w-44 border-b sm:border-b-0 sm:border-r border-white/10 p-2 gap-1" aria-label="Private channels">
    <h2 className="text-sm font-heading font-bold p-1 sm:mb-2">{group.name}</h2>
    {group.channels.map(c=><button key={c.id} aria-pressed={channel.id===c.id} className={"rounded px-2 py-1 text-sm text-left "+(channel.id===c.id?"bg-white/10 text-white":"text-slate-400 hover:bg-white/5")} onClick={()=>setChannel(c.id)}># {c.name}</button>)}
   </nav>
   <ChannelPanel key={channel.id} scope={scope} channel={channel} draft={draft} setDraft={setDraft} request={request} setRequest={setRequest}/>
  </div>
 </div>;
}
function ChannelPanel({scope,channel,draft,setDraft,request,setRequest}){
 const ch=channel.id;
 const [page,setPage]=useState(null),[offset,setOffset]=useState(0),[revision,setRevision]=useState(0),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[removal,setRemoval]=useState(null),[provider,setProvider]=useState(""),[message,setMessage]=useState("");
 const live=useRef(false),read=useRef(null),write=useRef(null);
 const current=useCallback(()=>live.current&&scope===getAuthToken(),[scope]);
 useEffect(()=>{
  live.current=true;
  const revoke=e=>{if(transition(e)){live.current=false;read.current?.abort();write.current?.abort();}};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{live.current=false;read.current?.abort();write.current?.abort();window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[]);
 useEffect(()=>{
  const ctrl=new AbortController();read.current=ctrl;setPage(null);setLoading(true);
  const good=()=>current()&&read.current===ctrl&&!ctrl.signal.aborted;
  (async()=>{
   try{
    if(!good())return;
    const raw=await privateChannelsApi.list(ch,offset,scope,ctrl.signal);
    const value=normalizeChannelPage(raw,ch,offset);
    if(!value)throw Error("Invalid channel listing");
    if(good())setPage(value);
   }catch{if(good())setMessage(CHANNEL_LIST_ERROR);}
   finally{if(good())setLoading(false);}
  })();
  return()=>ctrl.abort();
 },[ch,offset,revision,scope,current]);
 const refresh=()=>{setOffset(0);setRevision(v=>v+1);};
 const startWrite=()=>{
  if(!current()||write.current)return null;
  const ctrl=new AbortController();write.current=ctrl;setBusy(true);setMessage("");return ctrl;
 };
 const active=ctrl=>current()&&write.current===ctrl&&!ctrl.signal.aborted;
 const endWrite=ctrl=>{if(write.current===ctrl){write.current=null;if(current())setBusy(false);}};
 const submit=async req=>{
  const ctrl=startWrite();if(!ctrl)return;
  setRequest(req);
  try{
   const body={operation_id:req.operation_id,text:req.text};
   const raw=req.kind==="ask"?await privateChannelsApi.ask(ch,{...body,provider:req.provider},scope,ctrl.signal):await privateChannelsApi.note(ch,body,scope,ctrl.signal);
   if(!active(ctrl))return;
   const stored=confirmChannelEntry(raw,ch,req);
   if(!stored)throw Error("Invalid receipt");
   setDraft("");setRequest(null);setMessage(req.kind==="note"?"Private note saved.":stored.state==="responded"?"Assistant response saved.":channelStatus[stored.state]||"Assistant request saved.");refresh();
  }catch{if(active(ctrl))setMessage("Save or answer not confirmed. Retry this same operation, or reload and review before sending something new.");}
  finally{endWrite(ctrl);}
 };
 const compose=kind=>{
  if(!page||loading||busy||request||!current())return;
  const body=draft.trim();if(!validMessage(body)){setMessage("Enter a readable note or question, up to 2,000 characters.");return;}
  if(kind==="ask"&&!PROVIDERS.includes(provider)){setMessage("Choose the AI provider first.");return;}
  try{const req={operation_id:operationId(),kind,text:body,provider:kind==="ask"?provider:null};submit(req);}
  catch{setMessage("Secure request identity unavailable.");}
 };
 const remove=async()=>{
  if(!removal||request||busy)return;
  const ctrl=startWrite();if(!ctrl)return;
  const id=removal.id;
  try{
   const raw=await privateChannelsApi.remove(ch,id,scope,ctrl.signal);
   if(!active(ctrl))return;
   if(!confirmChannelRemoval(raw,ch,id))throw Error("Removal unconfirmed");
   setRemoval(null);setMessage("Entry removed from active channel storage.");refresh();
  }catch{if(active(ctrl))setMessage("Removal not confirmed. Reload to review the stored list.");}
  finally{endWrite(ctrl);}
 };
 const blocked=!page||loading||busy||!!request||!!removal;
 if(scope!==getAuthToken())return <div className="p-5" role="status">Channel account changed.</div>;
 return <section className="flex-1 min-w-0 flex flex-col min-h-0">
  <h2 className="px-4 py-3 font-mono text-sm text-slate-300 border-b border-white/10"># {channel.name}</h2>
  <div className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3">
   {loading&&<p role="status" className="text-xs text-slate-400">Loading private channel…</p>}
   {message&&(message!==CHANNEL_LIST_ERROR||(!loading&&!page))&&<p role="status" className="text-xs text-amber-200">{message}</p>}
   {page&&page.invalid>0&&<p className="text-xs text-amber-200">Some stored entries could not be verified and are omitted.</p>}
   {page&&!page.items.length&&<p className="text-sm text-slate-400">No verified entries in this view. Add a note or ask Cortex.</p>}
   {page&&[...page.items].reverse().map(r=><article key={r.id} className="border-b border-white/10 pb-3">
    <div className="flex gap-3">
     <div aria-hidden="true" className="w-9 h-9 rounded-full shrink-0 flex items-center justify-center text-sm font-bold bg-cyan-400/15 text-cyan-300">Y</div>
     <div className="flex-1 min-w-0"><div className="flex flex-wrap gap-2 items-baseline"><h3 className="font-semibold text-sm text-cyan-300">You · {r.kind==="note"?"Private note":"Question"}</h3><span className="text-[10px] text-slate-500">{new Date(r.created_at).toLocaleString()}</span></div>
      <p className="text-sm text-slate-200 whitespace-pre-wrap break-words">{r.text}</p>
      {r.kind==="ask"&&<p className="text-[10px] text-slate-400">Selected provider: {r.provider} · requested model: {r.requested_model}</p>}
     </div>
     <button className="text-xs text-slate-400 hover:text-white self-start" disabled={blocked} aria-label={"Remove entry "+r.id} onClick={()=>setRemoval(r)}>Remove</button>
    </div>
    {r.kind==="ask"&&<div className="flex gap-3 mt-3 pl-4">
     <div aria-hidden="true" className="w-9 h-9 shrink-0 rounded-full bg-violet-400/15 text-violet-300 flex items-center justify-center font-bold">C</div>
     <div className="min-w-0">
      {r.answer!==null&&<><h3 className="text-sm text-violet-300 font-semibold">Cortex · assistant response</h3><p className="text-sm whitespace-pre-wrap break-words">{r.answer}</p></>}
      {channelStatus[r.state]&&<p className="text-xs text-amber-200">{channelStatus[r.state]}</p>}
     </div>
    </div>}
   </article>)}
   {removal&&<section className="border border-red-400/40 rounded-lg p-3 text-sm"><p>Remove this entry from your private channel? This does not erase information already sent to a provider.</p><div className="flex gap-2 mt-2"><button className={btn} disabled={busy} onClick={remove}>Confirm removal</button><button className={btn} disabled={busy} onClick={()=>setRemoval(null)}>Keep entry</button></div></section>}
   {request&&<section className="border border-amber-400/30 rounded-lg p-3 text-xs"><p>This operation has no confirmed receipt yet. Retrying uses its original ID, not a new AI request.</p><div className="flex flex-wrap gap-2 mt-2"><button className={btn} disabled={busy||loading} onClick={()=>submit(request)}>Retry same operation</button><button className={btn} disabled={busy} onClick={refresh}>Reload saved entries</button><button className={btn} disabled={busy||loading} onClick={()=>{setRequest(null);setDraft("");setMessage("Unconfirmed draft discarded; check saved entries before resending.");refresh();}}>Discard unconfirmed draft</button></div></section>}
  </div>
  <div className="flex gap-2 px-3 py-1 border-t border-white/10">
   <button className={btn} disabled={busy||loading||offset===0} onClick={()=>setOffset(Math.max(0,offset-50))}>Newer entries</button>
   <button className={btn} disabled={busy||loading||page?.nextOffset==null} onClick={()=>setOffset(page.nextOffset)}>Older entries</button>
   <button className={btn} disabled={busy} onClick={refresh}>Refresh</button>
  </div>
  <div className="p-3 border-t border-white/10 space-y-2">
   <textarea data-testid="discord-input" aria-label="Private channel message" rows={2} maxLength={2000} value={draft} onChange={e=>setDraft(e.target.value)} disabled={busy||!!request} placeholder={"Note or question in #"+channel.name} className="w-full bg-white/5 border border-white/10 rounded-lg p-2 text-sm"/>
   <div className="flex flex-wrap gap-2 items-center">
    <button className={btn} disabled={blocked||!draft.trim()} onClick={()=>compose("note")}>Save private note</button>
    <label className="text-xs text-slate-400">AI provider <select className="bg-[#111827] border border-white/20 text-white rounded px-2 py-2" value={provider} onChange={e=>setProvider(e.target.value)} disabled={blocked}><option value="">Choose provider</option>{PROVIDERS.map(p=><option key={p} value={p}>{p}</option>)}</select></label>
    <button className="neon-btn primary disabled:opacity-40" disabled={blocked||!draft.trim()||!provider} onClick={()=>compose("ask")}>Ask Cortex</button>
   </div>
   <p className="text-[10px] text-slate-400">Ask sends only this question and its channel topic to the selected configured provider. No channel history, automatic fallback or Discord messages.</p>
  </div>
 </section>;
}
