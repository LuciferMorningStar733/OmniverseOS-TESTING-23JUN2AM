import React,{useEffect,useRef,useState} from "react";
import {motion,useReducedMotion} from "framer-motion";
import {getAuthToken} from "../lib/api";
import {AUDIO_LIMIT,collectAudio,audioDuration,audioTime,formatAudioTime,chooseAdjacent} from "../lib/localAudioSession";
import {formatSize} from "../lib/workspaceFiles";

const transition=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const control="flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs border border-white/15 bg-white/[0.04] hover:bg-white/10 transition disabled:opacity-40 disabled:cursor-not-allowed";
const accent="#00F0FF";

function PlayingBars({playing}){
 const reduced=useReducedMotion();
 return <div aria-hidden="true" className="flex items-end gap-[3px] h-9">
  {[.6,1,.75,.9,.5,.8,.65].map((h,i)=><motion.div key={i} style={{height:26,width:4,backgroundColor:accent,originY:1,borderRadius:3}}
   animate={playing&&!reduced?{scaleY:[h,.25,h]}:{scaleY:.25}} transition={playing&&!reduced?{duration:.7+i*.075,repeat:Infinity,ease:"easeInOut"}:{duration:0}}/>)}
 </div>;
}
export default function Music(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const changed=e=>{if(transition(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="music-app" className="h-full p-5 text-white" role="status">Sign in to open your local music session.</div>;
 return <LocalMusic key={identity.epoch} scope={identity.scope}/>;
}
function LocalMusic({scope}){
 const [entries,setEntries]=useState([]),[selection,setSelection]=useState(null),[message,setMessage]=useState("");
 const [favorites,setFavorites]=useState([]),[filter,setFilter]=useState(false),[search,setSearch]=useState(""),[shuffle,setShuffle]=useState(false);
 const next=useRef(0),fileInput=useRef(null),rows=useRef([]),live=useRef(false),retired=useRef(false);
 useEffect(()=>{
  live.current=true;
  const revoke=e=>{if(transition(e)){retired.current=true;live.current=false;rows.current=[];}};
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  return()=>{live.current=false;window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);};
 },[]);
 const current=()=>live.current&&!retired.current&&scope===getAuthToken();
 const add=e=>{
  const files=Array.from(e.target.files||[]);e.target.value="";
  if(!current()||!files.length)return;
  const result=collectAudio(rows.current,files,()=>++next.current);
  rows.current=result.entries;setEntries(result.entries);
  const m=[];
  if(result.added)m.push(result.added+" added to session.");
  if(result.invalid)m.push(result.invalid+" unsupported, empty or oversized file(s) skipped.");
  if(result.full)m.push(result.full+" skipped: session limit reached.");
  setMessage(m.join(" "));
 };
 const choose=row=>{if(current())setSelection({id:row.id,ticket:++next.current});};
 const remove=row=>{
  if(!current())return;
  const remaining=rows.current.filter(r=>r.id!==row.id);rows.current=remaining;setEntries(remaining);
  setFavorites(v=>v.filter(id=>id!==row.id));setSelection(s=>s?.id===row.id?null:s);setMessage("Removed from session; original file unchanged.");
 };
 const fav=id=>{if(current())setFavorites(v=>v.includes(id)?v.filter(x=>x!==id):[...v,id]);};
 const selected=entries.find(r=>r.id===selection?.id);
 const move=direction=>{
  if(!current()||!selected)return;
  const row=chooseAdjacent(rows.current,selected.id,direction,shuffle);if(row)choose(row);
 };
 const visible=entries.filter(r=>(!filter||favorites.includes(r.id))&&r.file.name.toLowerCase().includes(search.trim().toLowerCase()));
 if(retired.current||scope!==getAuthToken())return <div data-testid="music-app" role="status" className="p-5 text-white">Music session changed.</div>;
 return <div className="flex flex-col h-full text-white bg-[#070912] overflow-y-auto" data-testid="music-app">
  <div className="px-4 py-3 border-b border-white/10 flex flex-wrap items-center gap-2">
   <div className="flex-1 min-w-[160px]"><div className="mono-label text-cyan-300">// Local music</div><h1 className="font-heading text-lg font-bold">Music</h1><p className="text-[11px] text-slate-400">Choose audio files you have permission to play. Nothing is uploaded or saved; your playlist is local to this session.</p></div>
   <input ref={fileInput} type="file" aria-label="Choose local audio" multiple accept=".mp3,.m4a,.aac,.wav,.ogg,.oga,.opus,.flac,.webm,audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/ogg,audio/opus,audio/flac,audio/webm" className="sr-only" onChange={add}/>
   <button className={control} disabled={entries.length>=AUDIO_LIMIT} onClick={()=>{if(current())fileInput.current?.click();}}>Add audio</button>
  </div>
  {message&&<p role="status" className="px-4 py-2 text-xs text-slate-300">{message}</p>}
  <div className="flex-1 min-h-0 grid grid-cols-1 sm:grid-cols-5">
   <aside className="sm:col-span-2 border-b sm:border-b-0 sm:border-r border-white/10 p-3 overflow-auto">
    <div className="mono-label mb-2">// Session playlist · {entries.length}/{AUDIO_LIMIT}</div>
    <div className="flex flex-wrap gap-2 mb-3">
     <input aria-label="Search audio" placeholder="Search filename" value={search} onChange={e=>setSearch(e.target.value)} className="min-w-0 flex-1 text-xs rounded-lg border border-white/10 bg-white/5 px-2 py-2"/>
     <button aria-pressed={filter} className={control} onClick={()=>setFilter(v=>!v)}>Favourites</button>
    </div>
    {!visible.length&&<p className="text-xs text-slate-400">{entries.length?"No matching audio files.":"Your session playlist is empty."}</p>}
    <div className="space-y-2">
     {visible.map(row=><article key={row.id} className="flex items-center gap-1 rounded-xl p-2 border border-white/10 hover:bg-white/5 transition">
      <button className={"min-w-0 flex flex-1 items-center gap-2 text-left rounded-lg p-1 "+(selected?.id===row.id?"bg-cyan-400/10":"")} aria-pressed={selected?.id===row.id} aria-label={"Open "+row.file.name} onClick={()=>choose(row)}>
       <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-gradient-to-br from-[#34245c] to-[#0d4257]" aria-hidden="true"><i className="fa-solid fa-music text-cyan-200"/></div>
       <div className="min-w-0"><div className="text-xs font-semibold break-words">{row.file.name}</div><p className="text-[10px] text-slate-500">{formatSize(row.file.size)}</p></div>
      </button>
      <button className="p-2 text-xs hover:text-cyan-300" aria-pressed={favorites.includes(row.id)} aria-label={"Favourite "+row.file.name} onClick={()=>fav(row.id)}><i aria-hidden="true" className={(favorites.includes(row.id)?"fa-solid":"fa-regular")+" fa-heart"}/></button>
      <button className="p-2 text-xs hover:text-red-300" aria-label={"Remove "+row.file.name} onClick={()=>remove(row)}><i aria-hidden="true" className="fa-solid fa-xmark"/></button>
     </article>)}
    </div>
   </aside>
   <section className="sm:col-span-3 min-w-0 flex flex-col p-4 gap-3">
    {selected?<AudioPlayer key={selection.ticket} row={selected} scope={scope} shuffle={shuffle} toggleShuffle={()=>setShuffle(v=>!v)} many={entries.length>1} onPrev={()=>move(-1)} onNext={()=>move(1)}/>:<div className="flex-1 min-h-[220px] flex flex-col items-center justify-center p-4 rounded-2xl border border-white/10 text-center" style={{background:"radial-gradient(circle at 65% 25%, #1f4260, #090c1b 67%)"}}>
     <div className="w-24 h-24 rounded-full flex items-center justify-center border border-cyan-300/20 mb-4"><i className="fa-solid fa-record-vinyl text-5xl text-cyan-300/60"/></div>
     <h2 className="font-heading font-bold">No track selected</h2><p className="text-xs text-slate-400 mt-2">Add audio, select a track, then press Play.</p>
    </div>}
    <p className="text-[10px] text-slate-500">Up to 20 files, 128 MiB each, 512 MiB total. Codec support depends on your browser. No automatic play or advance.</p>
   </section>
  </div>
 </div>;
}

function AudioPlayer({row,scope,shuffle,toggleShuffle,many,onPrev,onNext}){
 const ref=useRef(null),resource=useRef(null),playAttempt=useRef(0);
 const [state,setState]=useState({kind:"loading",duration:null,time:0,playing:false,buffering:false,starting:false,volume:1,repeat:false,message:""});
 const reduced=useReducedMotion();
 useEffect(()=>{
  const player=ref.current;
  if(!player||scope!==getAuthToken())return;
  let url,active=true,timer;
  const owned=()=>active&&scope===getAuthToken()&&player.getAttribute("src")===url;
  const confirmed=()=>owned()&&player.currentSrc===url;
  const handlers={};
  const release=()=>{
   if(!active)return;active=false;playAttempt.current++;
   if(resource.current?.player===player)resource.current=null;
   clearTimeout(timer);Object.entries(handlers).forEach(([name,fn])=>player.removeEventListener(name,fn));
   window.removeEventListener("omniverse:auth-changed",revoked);window.removeEventListener("storage",revoked);
   if(url){
    try{player.pause();}catch{/* detached */}
    player.removeAttribute("src");try{player.load();}catch{/* decoder unavailable */}
    try{URL.revokeObjectURL(url);}catch{/* already released */}
   }
  };
  const fail=message=>{if(!owned())return;release();setState(s=>({...s,kind:"error",message,playing:false,starting:false,buffering:false}));};
  const updateMeta=()=>{
   if(!confirmed())return;
   const duration=audioDuration(player);
   if(duration===null){fail("A finite audio duration could not be verified.");return;}
   clearTimeout(timer);
   setState(s=>({...s,kind:"ready",duration,time:audioTime(player,duration),volume:player.volume,repeat:player.loop}));
  };
  const updateTime=()=>{if(confirmed()){const duration=audioDuration(player);if(duration!==null)setState(s=>({...s,duration,time:audioTime(player,duration)}));}};
  handlers.loadedmetadata=updateMeta;
  handlers.durationchange=()=>{if(confirmed()&&player.readyState>=1)updateMeta();};
  handlers.timeupdate=updateTime;handlers.seeked=updateTime;
  handlers.play=()=>{if(confirmed()&&!player.paused)setState(s=>({...s,starting:true,message:""}));};
  handlers.playing=()=>{if(confirmed()&&!player.paused)setState(s=>({...s,playing:true,starting:false,buffering:false,message:""}));};
  handlers.pause=()=>{if(confirmed()&&player.paused){playAttempt.current++;setState(s=>({...s,playing:false,starting:false,buffering:false}));}};
  handlers.waiting=()=>{if(confirmed()&&!player.paused)setState(s=>({...s,playing:false,buffering:true}));};
  handlers.ended=()=>{if(confirmed()&&player.ended){playAttempt.current++;setState(s=>({...s,playing:false,starting:false,buffering:false,time:audioTime(player,audioDuration(player))}));}};
  handlers.volumechange=()=>{if(confirmed())setState(s=>({...s,volume:player.volume}));};
  handlers.error=()=>{if(owned()&&(!player.currentSrc||player.currentSrc===url))fail("This audio file could not be decoded by your browser.");};
  const revoked=e=>{if(transition(e))release();};
  setState({kind:"loading",duration:null,time:0,playing:false,buffering:false,starting:false,volume:1,repeat:false,message:""});
  try{
   url=URL.createObjectURL(row.file);
   if(typeof url!=="string"||!url.startsWith("blob:"))throw Error("Local URL unavailable");
   Object.entries(handlers).forEach(([name,fn])=>player.addEventListener(name,fn));
   window.addEventListener("omniverse:auth-changed",revoked);window.addEventListener("storage",revoked);
   resource.current={player,confirmed};
   timer=setTimeout(()=>fail("Audio metadata timed out. Reopen the file to retry."),15000);
   player.setAttribute("src",url);
  }catch{release();if(scope===getAuthToken())setState(s=>({...s,kind:"error",message:"Local audio playback is unavailable in this browser."}));}
  return release;
 },[row,scope]);
 const usable=()=>state.kind==="ready"&&scope===getAuthToken()&&resource.current?.confirmed()?resource.current:null;
 const toggle=async()=>{
  const r=usable();if(!r)return;
  if(state.playing||state.starting||state.buffering){
   playAttempt.current++;
   try{
    r.player.pause();
    // Browsers need not dispatch pause if a requested play was still
    // pending and the element was already paused. Read the actual state.
    if(resource.current===r&&r.confirmed()&&r.player.paused)setState(s=>({...s,playing:false,starting:false,buffering:false}));
   }catch{setState(s=>({...s,message:"Pause was not confirmed."}));}
   return;
  }
  const ticket=++playAttempt.current;
  setState(s=>({...s,starting:true,message:""}));
  try{await r.player.play();}
  catch{if(resource.current===r&&r.confirmed()&&ticket===playAttempt.current)setState(s=>({...s,starting:false,playing:false,buffering:false,message:"Playback did not start. Press Play to retry."}));}
 };
 const seek=e=>{
  const r=usable(),n=Number(e.target.value);if(!r||!Number.isFinite(n))return;
  const duration=audioDuration(r.player);if(duration===null)return;
  try{r.player.currentTime=Math.max(0,Math.min(duration,n));setState(s=>({...s,time:audioTime(r.player,duration)}));}catch{setState(s=>({...s,message:"Seek unavailable for this file."}));}
 };
 const volume=e=>{
  const r=usable(),n=Number(e.target.value);if(!r||!Number.isFinite(n))return;
  try{const wanted=Math.max(0,Math.min(1,n/100));r.player.volume=wanted;setState(s=>({...s,volume:r.player.volume,message:Math.abs(wanted-r.player.volume)>.005?"Browser volume unchanged; use your device controls.":""}));}
  catch{setState(s=>({...s,message:"Use your device volume controls."}));}
 };
 const repeat=()=>{
  const r=usable();if(!r)return;
  try{r.player.loop=!r.player.loop;setState(s=>({...s,repeat:r.player.loop}));}catch{setState(s=>({...s,message:"Repeat unavailable in this browser."}));}
 };
 const ready=state.kind==="ready",active=state.playing||state.starting||state.buffering;
 return <div className="flex-1 flex flex-col items-center gap-4 min-w-0">
  <audio ref={ref} data-testid="music-player" preload="metadata" aria-label={"Local audio: "+row.file.name}/>
  <motion.div className="relative w-full max-w-[210px] aspect-square rounded-2xl overflow-hidden flex flex-col items-center justify-center border border-white/15" style={{background:"radial-gradient(circle at 65% 25%, #253879, #101c37 54%, #060914 90%)"}}
   animate={state.playing&&!reduced?{boxShadow:["0 0 0px #00f0ff00","0 0 28px #00f0ff55","0 0 0px #00f0ff00"]}:{boxShadow:"0 0 0px #00f0ff00"}}
   transition={state.playing&&!reduced?{duration:2.5,repeat:Infinity,ease:"easeInOut"}:{duration:0}}>
   <i aria-hidden="true" className="fa-solid fa-record-vinyl text-6xl text-cyan-300/65 mb-4"/>
   <PlayingBars playing={state.playing}/><span className="text-[9px] text-slate-400">Decorative playing indicator</span>
  </motion.div>
  <div className="w-full text-center"><h2 className="font-heading font-bold text-sm break-words">{row.file.name}</h2><p className="text-xs text-slate-400">{formatSize(row.file.size)} · Local file</p></div>
  {state.kind==="loading"&&<p role="status" className="text-xs text-slate-400">Checking local audio metadata…</p>}
  {state.kind==="error"&&<p role="alert" className="text-xs text-amber-200">{state.message}</p>}
  {ready&&state.message&&<p role="status" className="text-xs text-amber-200">{state.message}</p>}
  {ready&&state.buffering&&<p role="status" className="text-xs text-slate-400">Buffering local audio…</p>}
  <div className="w-full glass rounded-xl border border-white/10 p-3">
   <div className="flex items-center gap-2"><input type="range" aria-label="Seek audio" aria-valuetext={ready?formatAudioTime(state.time)+" elapsed of "+formatAudioTime(state.duration):"Audio duration unavailable"} min="0" max={state.duration||1} step=".1" value={state.time} disabled={!ready} onChange={seek} className="w-full h-1 accent-cyan-300"/><span className="text-[10px] font-mono tabular-nums shrink-0">{formatAudioTime(ready?state.time:null)} / {formatAudioTime(state.duration)}</span></div>
   <div className="flex justify-center items-center gap-4 mt-4">
    <motion.button whileTap={reduced?{}:{scale:.85}} className={control} disabled={!many} aria-label="Previous track" onClick={onPrev}><i aria-hidden="true" className="fa-solid fa-backward-step"/></motion.button>
    <motion.button whileTap={reduced?{}:{scale:.88}} className="w-11 h-11 bg-cyan-300 text-black rounded-full shadow-lg hover:brightness-110 disabled:opacity-40" data-testid="play-toggle" disabled={!ready} aria-label={active?"Pause audio":"Play audio"} onClick={toggle}>
     <i aria-hidden="true" className={"fa-solid "+(active?"fa-pause":"fa-play")}/>
    </motion.button>
    <motion.button whileTap={reduced?{}:{scale:.85}} className={control} disabled={!many} aria-label="Next track" onClick={onNext}><i aria-hidden="true" className="fa-solid fa-forward-step"/></motion.button>
   </div>
   <div className="flex items-center gap-2 mt-3"><i aria-hidden="true" className="fa-solid fa-volume-low text-slate-500 text-xs"/><input type="range" aria-label="Audio volume" aria-valuetext={ready?Math.round(state.volume*100)+" percent":"Audio volume unavailable"} min="0" max="100" value={Math.round(state.volume*100)} disabled={!ready} onChange={volume} className="flex-1 h-1 accent-cyan-300"/><span className="text-xs text-slate-400">{Math.round(state.volume*100)}%</span></div>
   <div className="flex justify-center gap-2 mt-3"><button className={control} aria-pressed={shuffle} onClick={toggleShuffle} disabled={!many}><i aria-hidden="true" className="fa-solid fa-shuffle"/>Shuffle next</button><button className={control} aria-pressed={state.repeat} onClick={repeat} disabled={!ready}><i aria-hidden="true" className="fa-solid fa-repeat"/>Repeat track</button></div>
   <p className="text-center text-[10px] text-slate-500 mt-2">Previous/next opens a track paused. Repeat plays this track again only if enabled.</p>
  </div>
 </div>;
}
