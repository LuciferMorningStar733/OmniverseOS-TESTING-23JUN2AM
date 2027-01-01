import React,{useCallback,useEffect,useRef,useState} from "react";
import {getAuthToken,watchlistApi} from "../lib/api";
import {LIMIT,emptyEntry,normalizeEntry,normalizeWatchlist,confirmWatchlist} from "../lib/watchlistEvidence";

const labels={planned:"To watch",watching:"Watching",watched:"Watched",film:"Film",series:"Series",other:"Other"};
const transition=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const field="w-full bg-white/5 border border-white/20 rounded-lg px-3 py-2 text-white text-sm";
const control="px-3 py-2 rounded-lg border border-white/20 hover:bg-white/10 disabled:opacity-40 text-xs";
const shades=["#43308d","#0e7490","#a21caf","#9f1239"];

export default function Watchlist(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const changed=e=>{if(transition(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="watchlist-app" role="status" className="p-5 text-white">Sign in to view your watchlist.</div>;
 return <WatchlistSession key={identity.epoch} scope={identity.scope}/>;
}
function WatchlistSession({scope}){
 const [snapshot,setSnapshot]=useState(null),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const [filter,setFilter]=useState("all"),[search,setSearch]=useState(""),[draft,setDraft]=useState(null),[removal,setRemoval]=useState(null),[pending,setPending]=useState(null),[revision,setRevision]=useState(0);
 const alive=useRef(false),read=useRef(null),write=useRef(null);
 const current=useCallback(()=>alive.current&&scope===getAuthToken(),[scope]);
 useEffect(()=>{
  alive.current=true;
  const revoke=e=>{if(transition(e)){alive.current=false;read.current?.abort();write.current?.abort();}};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{alive.current=false;read.current?.abort();write.current?.abort();window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[]);
 useEffect(()=>{
  const ctrl=new AbortController();read.current=ctrl;setLoading(true);setSnapshot(null);
  watchlistApi.list(scope,ctrl.signal).then(raw=>{
   if(!current()||ctrl.signal.aborted)return;
   const value=normalizeWatchlist(raw);
   if(!value)throw Error("Watchlist unavailable");
   setSnapshot(value);
  }).catch(()=>{if(current()&&!ctrl.signal.aborted)setMessage("Watchlist storage unavailable. Existing entries were not changed.");})
   .finally(()=>{if(current()&&!ctrl.signal.aborted)setLoading(false);});
  return()=>ctrl.abort();
 },[scope,current,revision]);
 const reload=()=>{if(!current()||busy)return;setDraft(null);setRemoval(null);setPending(null);setMessage("");setRevision(n=>n+1);};
 const save=async request=>{
  if(!current()||write.current||!snapshot)return;
  const ctrl=new AbortController();write.current=ctrl;setBusy(true);setPending(request);setMessage("");
  try{
   const raw=await watchlistApi.save(request,scope,ctrl.signal);
   if(!current()||ctrl.signal.aborted)return;
   const verified=confirmWatchlist(raw,request);
   if(!verified)throw Error("Save not confirmed");
   setSnapshot(verified);setDraft(null);setRemoval(null);setPending(null);setMessage("Watchlist saved.");
  }catch{if(current()&&!ctrl.signal.aborted)setMessage("Save not confirmed. Retry the same change or reload the saved list before editing again.");}
  finally{if(write.current===ctrl){write.current=null;if(current())setBusy(false);}}
 };
 const submit=e=>{
  e.preventDefault();
  if(!snapshot||!draft||pending||busy||!current())return;
  const entry=normalizeEntry({...draft,id:draft.id||globalThis.crypto.randomUUID(),title:draft.title.trim(),service:draft.service.trim(),notes:draft.notes.trim()});
  if(!entry){setMessage("Enter a valid title and optional four-digit year.");return;}
  const exists=snapshot.items.some(r=>r.id===entry.id);
  if(!exists&&snapshot.items.length>=LIMIT){setMessage("Watchlist is full. Remove an entry first.");return;}
  save({operation_id:globalThis.crypto.randomUUID(),revision:snapshot.revision,items:exists?snapshot.items.map(r=>r.id===entry.id?entry:r):[entry,...snapshot.items]});
 };
 const remove=()=>{
  if(!snapshot||!removal||pending||busy||!current())return;
  save({operation_id:globalThis.crypto.randomUUID(),revision:snapshot.revision,items:snapshot.items.filter(r=>r.id!==removal.id)});
 };
 const rows=snapshot?.items||[],visible=rows.filter(r=>(filter==="all"||r.status===filter)&&[r.title,r.notes,r.service,r.year].some(t=>t.toLowerCase().includes(search.trim().toLowerCase())));
 const describeTitle=r=>{
  const same=rows.filter(x=>x.title.toLowerCase()===r.title.toLowerCase());
  const index=same.findIndex(x=>x.id===r.id);
  return same.length>1&&index>=0?`${r.title} (${labels[r.kind]}, ${r.year||"year not recorded"}; same-title entry ${index+1} of ${same.length})`:r.title;
 };
 const locked=!snapshot||loading||busy||!!pending;
 if(scope!==getAuthToken())return <div data-testid="watchlist-app" role="status" className="p-5 text-white">Watchlist session changed.</div>;
 return <div className="h-full overflow-y-auto text-white bg-[#05050A]" data-testid="watchlist-app">
  <div className="relative h-48 sm:h-60 overflow-hidden" style={{background:"radial-gradient(ellipse at 75% 30%, #512a71 0%, transparent 50%), linear-gradient(135deg,#10233a,#090b18)"}}>
   <div aria-hidden="true" className="absolute right-8 top-5 text-[100px] opacity-20"><i className="fa-solid fa-film"/></div>
   <div className="absolute inset-0 bg-gradient-to-t from-[#05050A] to-transparent"/>
   <div className="absolute bottom-4 left-4 sm:left-6"><div className="mono-label text-[#FF003C]">// Your collection</div><h1 className="font-heading text-3xl font-black">Watchlist</h1>
    <p className="text-xs text-slate-300 mt-1">Your own films and shows. Status and services are recorded manually, not tracked from streaming providers.</p>
    <button disabled={locked||!!draft||!!removal||rows.length>=LIMIT} className="neon-btn primary mt-3 disabled:opacity-40" onClick={()=>{setDraft(emptyEntry());setMessage("");}}>+ Add title</button>
   </div>
  </div>
  <div className="p-4 sm:p-5 space-y-4">
   <p className="text-xs text-slate-400">Saved to your account when storage is confirmed. Previous unassigned browser demo selections are not imported or deleted.</p>
   <div className="flex flex-wrap gap-2"><input aria-label="Search watchlist" className={field+" sm:w-64"} placeholder="Search saved titles" value={search} onChange={e=>setSearch(e.target.value)}/><button className={control} disabled={busy} onClick={reload}>{draft||removal||pending?"Reload saved list (discard unsaved edit)":"Reload saved list"}</button></div>
   <div className="flex flex-wrap gap-2">{["all","planned","watching","watched"].map(v=><button key={v} className={control} aria-pressed={filter===v} onClick={()=>setFilter(v)}>{v==="all"?"All titles":labels[v]}</button>)}</div>
   {loading&&<p role="status">Loading saved watchlist…</p>}
   {message&&<p role="status" className="text-sm text-amber-200">{message}</p>}
   {pending&&<button className={control} disabled={busy} onClick={()=>save(pending)}>Retry same change</button>}
   {draft&&<form className="space-y-3 border border-white/20 rounded-xl p-4 bg-white/5" onSubmit={submit}>
    <h2 className="font-bold">{draft.id?"Edit title":"Add a title"}</h2>
    <label className="block text-xs">Title<input required maxLength={160} className={field} value={draft.title} disabled={locked} onChange={e=>setDraft({...draft,title:e.target.value})}/></label>
    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
     {[["kind","Type",["film","series","other"]],["status","Status",["planned","watching","watched"]]].map(([k,label,options])=><label key={k} className="block text-xs">{label}<select className={field+" bg-[#111827]"} value={draft[k]} disabled={locked} onChange={e=>setDraft({...draft,[k]:e.target.value})}>{options.map(v=><option key={v} value={v}>{labels[v]}</option>)}</select></label>)}
     <label className="block text-xs">Year (optional)<input className={field} maxLength={4} value={draft.year} disabled={locked} onChange={e=>setDraft({...draft,year:e.target.value})}/></label>
    </div>
    <label className="block text-xs">Service (your own note)<input className={field} maxLength={100} value={draft.service} disabled={locked} onChange={e=>setDraft({...draft,service:e.target.value})}/></label>
    <label className="block text-xs">Notes<textarea className={field} maxLength={500} value={draft.notes} disabled={locked} onChange={e=>setDraft({...draft,notes:e.target.value})}/></label>
    <button className={control} type="submit" disabled={locked}>Save title</button>{" "}<button className={control} type="button" disabled={busy||!!pending} onClick={()=>setDraft(null)}>Cancel</button>
   </form>}
   {removal&&<section className="border border-red-400/50 rounded-xl p-3"><p>Remove “{describeTitle(removal)}” from your watchlist?</p><button className={control} disabled={locked} onClick={remove}>Confirm removal</button>{" "}<button className={control} disabled={busy||!!pending} onClick={()=>setRemoval(null)}>Keep title</button></section>}
   {snapshot&&<><h3 className="font-heading font-bold text-lg">{filter==="all"?"Saved titles":labels[filter]} · {visible.length}</h3>
    {!visible.length&&<p className="text-slate-400 text-sm">{rows.length?"No titles match these filters.":"Your watchlist is empty. Add a film or series to get started."}</p>}
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
     {visible.map((r,i)=><article key={r.id} className="relative group rounded-xl overflow-hidden border border-white/10">
      <div aria-hidden="true" className="aspect-[2/3] flex items-center justify-center transition-transform group-hover:scale-105" style={{background:"radial-gradient(circle at 65% 20%, "+shades[i%shades.length]+", #090b17 85%)"}}><i className="fa-solid fa-clapperboard text-4xl opacity-50"/></div>
      <div className="relative p-3 bg-[#0a0c16]"><h4 className="font-bold text-sm break-words">{r.title}</h4><p className="text-xs text-slate-400">{labels[r.kind]}{r.year?" · "+r.year:""} · {labels[r.status]}</p>{r.service&&<p className="text-xs break-words">Service note: {r.service}</p>}{r.notes&&<p className="text-xs text-slate-300 whitespace-pre-wrap break-words">{r.notes}</p>}
       <div className="flex flex-wrap gap-1 mt-2"><button className={control} disabled={locked||!!draft||!!removal} aria-label={"Edit "+describeTitle(r)} onClick={()=>setDraft({...r})}>Edit</button><button className={control} disabled={locked||!!draft||!!removal} aria-label={"Remove "+describeTitle(r)} onClick={()=>setRemoval(r)}>Remove</button></div>
      </div></article>)}
    </div></>}
  </div>
 </div>;
}
