import React,{useCallback,useEffect,useRef,useState} from "react";
import {motion,AnimatePresence,useReducedMotion} from "framer-motion";
import {useOS} from "../context/OSContext";
import {getAuthToken} from "../lib/api";
import {webDestination,addressDestination,browserHistory,selectDestination,moveDestination,authTransition,takeBrowserDestination} from "../lib/browserSession";
import BrowserIntelBar from "../components/BrowserIntelBar";

const QUICK_LINKS = [
  { name: "YouTube",    url: "https://www.youtube.com",           icon: "fa-brands fa-youtube",     color: "#FF003C" },
  { name: "GitHub",     url: "https://github.com",                icon: "fa-brands fa-github",      color: "#E2E8F0" },
  { name: "Reddit",     url: "https://www.reddit.com",            icon: "fa-brands fa-reddit",      color: "#FF6314" },
  { name: "Google",     url: "https://www.google.com",            icon: "fa-brands fa-google",      color: "#00F0FF" },
  { name: "Wikipedia",  url: "https://en.wikipedia.org",          icon: "fa-solid fa-book-open",    color: "#FCEE09" },
  { name: "MDN",        url: "https://developer.mozilla.org",     icon: "fa-solid fa-code",         color: "#39FF14" },
  { name: "Telegram",   url: "https://web.telegram.org",          icon: "fa-brands fa-telegram",    color: "#00B0D8" },
  { name: "X / Twitter",url: "https://www.x.com",                icon: "fa-brands fa-x-twitter",   color: "#E2E8F0" },
  { name: "News",       url: "https://news.google.com",           icon: "fa-solid fa-newspaper",    color: "#94A3B8" },
];


const button="w-8 h-8 flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-white/10 disabled:opacity-20 disabled:cursor-not-allowed transition-all shrink-0";
const action="neon-btn flex items-center gap-2 justify-center text-xs";
function hostname(url){try{return new URL(url).hostname;}catch{return "";}}
export default function Browser(){
 const [identity,setIdentity]=useState(()=>({scope:getAuthToken(),epoch:0}));
 useEffect(()=>{
  const changed=e=>{if(authTransition(e))setIdentity(v=>({scope:getAuthToken(),epoch:v.epoch+1}));};
  window.addEventListener("omniverse:auth-changed",changed);window.addEventListener("storage",changed);
  return()=>{window.removeEventListener("omniverse:auth-changed",changed);window.removeEventListener("storage",changed);};
 },[]);
 if(!identity.scope||identity.scope!==getAuthToken())return <div data-testid="browser-app" role="status" className="p-5 text-white">Sign in to open your private browser session.</div>;
 return <BrowserSession key={identity.epoch} scope={identity.scope}/>;
}
function RestrictedFrame({url,onLoad,onError}){
 const ref=useRef(null);
 useEffect(()=>{
  const node=ref.current;if(!node)return;
  node.addEventListener("error",onError);
  return()=>node.removeEventListener("error",onError);
 },[onError]);
 return <iframe ref={ref} src={url} title={"Restricted preview: "+hostname(url)} sandbox="" referrerPolicy="no-referrer" allow="autoplay 'none'; camera 'none'; microphone 'none'; geolocation 'none'; clipboard-read 'none'; clipboard-write 'none'" onLoad={onLoad} className="flex-1 w-full border-0 bg-white"/>;
}
function BrowserSession({scope}){
 const {openApp}=useOS();const reduce=useReducedMotion();
 const [history,setHistory]=useState(browserHistory),[draft,setDraft]=useState(""),[error,setError]=useState(""),[proposal,setProposal]=useState(false);
 const [frame,setFrame]=useState(null),[frameStatus,setFrameStatus]=useState(""),[copied,setCopied]=useState("");
 const live=useRef(false),retired=useRef(false),frameId=useRef(0),copyId=useRef(0);
 const active=useCallback(()=>live.current&&!retired.current&&scope===getAuthToken(),[scope]);
 const invalidatePreview=useCallback(()=>{frameId.current++;copyId.current++;},[]);
 const clearPreview=useCallback(()=>{invalidatePreview();setFrame(null);setFrameStatus("");setCopied("");},[invalidatePreview]);
 useEffect(()=>{
  live.current=true;
  const revoke=e=>{if(authTransition(e)){retired.current=true;live.current=false;invalidatePreview();}};
  const review=()=>{
   if(!active())return;
   const url=takeBrowserDestination(scope);if(url){clearPreview();setDraft(url);setProposal(true);setError("");}
  };
  const legacy=e=>{
   if(!active())return;
   const url=webDestination(e.detail?.url);
   if(url){clearPreview();setDraft(url);setProposal(true);setError("");}
  };
  window.addEventListener("omniverse:auth-changed",revoke);window.addEventListener("storage",revoke);
  window.addEventListener("cortex:browser-review",review);window.addEventListener("cortex:navigate",legacy);
  review();
  return()=>{live.current=false;invalidatePreview();window.removeEventListener("omniverse:auth-changed",revoke);window.removeEventListener("storage",revoke);window.removeEventListener("cortex:browser-review",review);window.removeEventListener("cortex:navigate",legacy);};
 },[scope,active,clearPreview,invalidatePreview]);
 const url=history.list[history.idx];
 const select=raw=>{
  if(!active())return;
  const next=addressDestination(raw);
  if(next===null){setError("Enter a valid HTTP(S) address without credentials, or plain search terms.");return;}
  clearPreview();setHistory(h=>selectDestination(h,next));setDraft(next);setProposal(false);setError("");
 };
 const move=direction=>{
  if(!active())return;
  const next=moveDestination(history,direction);
  if(next===history)return;
  clearPreview();setHistory(next);setDraft(next.list[next.idx]);setProposal(false);setError("");
 };
 const openExternal=()=>{
  if(!active()||proposal||!url||webDestination(url)!==url)return;
  window.open(url,"_blank","noopener,noreferrer");
 };
 const preview=()=>{
  if(!active()||proposal||!url||!url.startsWith("https://")||webDestination(url)!==url)return;
  setFrame({url,id:++frameId.current});setFrameStatus("loading");
 };
 useEffect(()=>{
  if(!frame)return;
  const id=frame.id;
  const timer=setTimeout(()=>{if(active()&&frameId.current===id)setFrameStatus(s=>s==="loading"?"uncertain":s);},6000);
  return()=>clearTimeout(timer);
 },[frame,active]);
 const frameEvent=status=>{if(active()&&frame&&frameId.current===frame.id)setFrameStatus(status);};
 const copy=async()=>{
  if(!active()||!url||proposal)return;
  const id=++copyId.current;
  try{await navigator.clipboard.writeText(url);if(active()&&id===copyId.current)setCopied("Address copied.");}
  catch{if(active()&&id===copyId.current)setCopied("Copy unavailable. Select the address manually.");}
 };
 if(retired.current||scope!==getAuthToken())return <div data-testid="browser-app" role="status">Browser session changed.</div>;
 return <div className="flex flex-col h-full text-white bg-[#05050A]" data-testid="browser-app">
  <style>{`
   @keyframes browserLoadBar {0%{transform:scaleX(.08);opacity:1}60%{transform:scaleX(.72);opacity:1}100%{transform:scaleX(.08);opacity:.4}}
   .browser-load-bar{transform-origin:left center;animation:browserLoadBar 1.6s ease-in-out infinite}
   @media(prefers-reduced-motion:reduce){.browser-load-bar{animation:none}}
  `}</style>
  <header className="flex-shrink-0 bg-black/70 backdrop-blur-md border-b border-white/[0.07]">
   <div className="flex items-center gap-1 px-3 py-2">
    <button className={button} title="Back" disabled={history.idx===0} onClick={()=>move(-1)}><i className="fa-solid fa-chevron-left text-[11px]"/></button>
    <button className={button} title="Forward" disabled={history.idx>=history.list.length-1} onClick={()=>move(1)}><i className="fa-solid fa-chevron-right text-[11px]"/></button>
    <button className={button} title="Refresh preview" disabled={!frame||proposal} onClick={preview}><i className="fa-solid fa-rotate-right text-[11px]"/></button>
    <button className={button} title="Home" onClick={()=>select("")}><i className="fa-solid fa-house text-[11px]"/></button>
    <form onSubmit={e=>{e.preventDefault();select(draft);}} className="flex flex-1 min-w-0 items-center gap-1">
     <div className="flex flex-1 min-w-0 items-center h-8 gap-2 rounded-xl px-3 bg-white/[0.05] border border-white/[0.09] focus-within:border-[#00F0FF]/50 transition-all">
      <i aria-hidden="true" className="fa-solid fa-globe text-[10px] text-[#00F0FF]/60"/>
      <input aria-label="Address or search" data-testid="browser-url-input" value={draft} onChange={e=>setDraft(e.target.value)} onFocus={e=>e.target.select()} placeholder="Search or enter URL…" className="flex-1 min-w-0 bg-transparent text-xs font-mono outline-none" spellCheck={false} autoComplete="off"/>
      {draft&&<button type="button" title="Clear address" className="text-slate-500 hover:text-white" onClick={()=>setDraft("")}><i className="fa-solid fa-xmark text-[10px]"/></button>}
     </div>
     <button className={button} type="submit" title="Select destination"><i className="fa-solid fa-arrow-right text-xs"/></button>
    </form>
    {url&&!proposal&&<button className={button} title="Open in new tab" onClick={openExternal}><i className="fa-solid fa-arrow-up-right-from-square text-[11px]"/></button>}
   </div>
   {frameStatus==="loading"&&<div className="h-[2px] bg-[#00F0FF]/10 mx-3 mb-1"><div className="h-full bg-[#00F0FF] browser-load-bar"/></div>}
   <div className="flex items-center gap-1 px-3 pb-2 overflow-x-auto scrollbar-none">{QUICK_LINKS.map(b=><button key={b.name} onClick={()=>select(b.url)} className="flex items-center gap-1.5 px-2.5 py-[5px] rounded-lg bg-white/[0.03] hover:bg-white/[0.08] border border-white/[0.06] hover:border-white/[0.14] transition-all text-[11px] font-mono whitespace-nowrap flex-shrink-0"><i className={b.icon} style={{color:b.color}}/><span>{b.name}</span></button>)}</div>
   {error&&<p role="alert" className="px-3 pb-2 text-xs text-red-300">{error}</p>}
   {url&&!proposal&&<BrowserIntelBar key={url} url={url} active={active} onOpenChat={()=>{if(active())openApp?.("chat");}}/>}
  </header>
  <main className="flex-1 min-h-0 relative overflow-auto">
   <AnimatePresence mode="wait">
    {proposal?<motion.div key="proposal" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} className="p-8 text-center grid place-items-center gap-3">
     <h2 className="text-lg font-heading">Review proposed destination</h2><p className="text-xs text-slate-400 break-all">{draft}</p><p className="text-xs text-slate-400">Nothing opened. Check the address before selecting it.</p><button className={action} onClick={()=>select(draft)}>Select suggested address</button><button className={action} onClick={()=>{setProposal(false);setDraft(url);}}>Dismiss suggestion</button>
    </motion.div>:!url?<motion.div key="home" initial={{opacity:0,y:10}} animate={{opacity:1,y:0}} className="absolute inset-0 flex flex-col items-center justify-center gap-5 text-center p-8">
      <div className="w-14 h-14 rounded-2xl bg-[#00F0FF]/10 border border-[#00F0FF]/20 flex items-center justify-center"><i className="fa-solid fa-globe text-2xl text-[#00F0FF]"/></div><div className="mono-label">// OmniverseOS Browser</div><h2 className="font-heading text-2xl font-bold">New Tab</h2><p className="text-xs text-slate-400 font-mono max-w-xs">Select an address, search or quick link. No site is loaded until you choose to open it. History stays in this browser session.</p>
    </motion.div>:!frame?<motion.div key={url} initial={{opacity:0,scale:.96,y:12}} animate={{opacity:1,scale:1,y:0}} transition={{type:"spring",damping:26,stiffness:320,mass:.4}} className="min-h-full flex flex-col items-center justify-center gap-4 text-center p-6">
      <motion.div animate={reduce?{opacity:1}:{opacity:[.5,1,.5]}} transition={reduce?{duration:0}:{duration:3,repeat:Infinity,ease:"easeInOut"}} className="w-20 h-20 rounded-2xl bg-[#FCEE09]/10 border border-[#FCEE09]/20 flex items-center justify-center"><i className="fa-solid fa-shield-halved text-3xl text-[#FCEE09]"/></motion.div>
      <div className="mono-label text-[#FCEE09]">// DESTINATION REVIEW</div><h3 className="font-heading text-xl font-bold break-all">{hostname(url)}</h3>
      <p className="text-xs text-slate-400 font-mono max-w-md break-all">{url}</p><p className="text-xs text-slate-400 max-w-md">No page has been loaded. Open a normal browser tab for full site functionality. A restricted preview is optional; sites may block frames.</p>
      <div className="flex flex-wrap gap-2 justify-center"><button className={action+" primary"} onClick={openExternal}><i className="fa-solid fa-arrow-up-right-from-square"/>Open in New Tab</button><button className={action} disabled={!url.startsWith("https://")} onClick={preview}>Preview (restricted)</button><button className={action} onClick={copy}>Copy address</button><button className={action} onClick={()=>select("")}>Home</button></div>
      {copied&&<p role="status" className="text-xs text-slate-300">{copied}</p>}
    </motion.div>:<motion.div key={"frame-"+frame.id} initial={{opacity:0}} animate={{opacity:1}} className="h-full flex flex-col min-h-[230px]">
     <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-white/10 text-xs text-slate-300"><p role="status" className="flex-1">{frameStatus==="loading"?"Requesting restricted preview…":frameStatus==="error"?"Preview request reported an error.":frameStatus==="uncertain"?"Preview visibility not confirmed.":"Frame load event received; page visibility and contents are not verified."} Site policies may prevent embedding.</p><button className={action} onClick={openExternal}>Open in New Tab</button><button className={action} onClick={clearPreview}>Close preview</button></div>
     <RestrictedFrame key={frame.id} url={frame.url} onLoad={()=>frameEvent("event")} onError={()=>frameEvent("error")}/>
    </motion.div>}
   </AnimatePresence>
  </main>
 </div>;
}
