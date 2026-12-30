import React,{useEffect,useMemo,useRef,useState} from "react";
import {motion,AnimatePresence} from "framer-motion";
import {webDestination} from "../lib/browserSession";

export function browserPromptTemplates(url){
 const safe=webDestination(url);if(!safe)return [];
 const u=new URL(safe),host=u.hostname.replace(/^www\./,""),path=u.pathname;
 const template=(label,icon,what)=>({label,icon,text:what+" Use only the material I explicitly provide below. If it is insufficient, say so; do not claim to have opened a site.\n\nSource excerpt:\n"});
 if(host==="github.com"&&path.split("/").filter(Boolean).length>=2)return [
  template("Review repository","fa-code-branch","Summarise the supplied repository excerpt, its purpose and architecture."),
  template("Explain architecture","fa-sitemap","Explain the architecture described in these supplied files."),
  template("Draft documentation","fa-file-lines","Draft documentation based on this supplied material."),
  template("Summarise commits","fa-clock-rotate-left","Summarise the supplied commit information.")
 ];
 if(host==="youtube.com"||host==="youtu.be")return [
  template("Video notes","fa-note-sticky","Create structured notes from the supplied non-musical video excerpt or summary.")
 ];
 if(host==="stackoverflow.com"||host==="developer.mozilla.org")return [
  template("Explain excerpt","fa-book-open","Explain this supplied documentation excerpt in plain language.")
 ];
 if(host==="reddit.com"||host==="news.ycombinator.com")return [
  template("Summarise discussion","fa-comments","Summarise the main points of this supplied discussion excerpt.")
 ];
 return [template("Summarise excerpt","fa-bolt","Summarise this supplied text and identify important caveats.")];
}
export default function BrowserIntelBar({url,onOpenChat,active=()=>false}){
 const templates=useMemo(()=>browserPromptTemplates(url),[url]);
 const [selected,setSelected]=useState(null),[message,setMessage]=useState("");
 const copyTicket=useRef(0);
 useEffect(()=>()=>{copyTicket.current++;},[]);
 if(!templates.length)return null;
 const choose=t=>{if(active()){copyTicket.current++;setSelected(t);setMessage("");}};
 const copy=async()=>{
  if(!active()||!selected)return;
  const id=++copyTicket.current;
  try{await navigator.clipboard.writeText(selected.text);if(active()&&id===copyTicket.current)setMessage("Template copied. Add source text yourself.");}
  catch{if(active()&&id===copyTicket.current)setMessage("Copy unavailable. Select the template manually.");}
 };
 return <AnimatePresence><motion.div initial={{opacity:0,y:-4}} animate={{opacity:1,y:0}} exit={{opacity:0,y:-4}} transition={{duration:.18}} data-testid="browser-intel-bar" className="px-3 pb-2">
  <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none">
   <span className="flex-shrink-0 text-[10px] font-mono uppercase tracking-widest text-[#CF9EFF]/70"><i className="fa-solid fa-wand-magic-sparkles mr-1"/>Cortex templates</span>
   {templates.map(t=><button key={t.label} aria-pressed={selected?.label===t.label} onClick={()=>choose(t)} className="flex items-center gap-1.5 px-2.5 py-[5px] rounded-lg bg-white/[0.04] hover:bg-white/[0.10] border border-white/[0.08] hover:border-[#CF9EFF]/35 transition-all text-[11px] font-mono whitespace-nowrap flex-shrink-0"><i className={"fa-solid "+t.icon}/>{t.label}</button>)}
  </div>
  {selected&&<div className="mt-2 p-2 rounded-lg border border-violet-500/20 text-xs text-slate-300">
   <p>No page content or URL is sent. Web extraction is not available here. Copy the template, then provide only material you choose in Cortex.</p>
   <textarea aria-label="Cortex prompt template" readOnly value={selected.text} className="w-full mt-2 bg-black/30 rounded p-2 h-20"/>
   <div className="flex flex-wrap gap-2"><button className="neon-btn" onClick={copy}>Copy template</button><button className="neon-btn" onClick={()=>{if(active())onOpenChat?.();}}>Open Cortex separately</button><button className="neon-btn" onClick={()=>{copyTicket.current++;setSelected(null);setMessage("");}}>Close template</button></div>
   {message&&<p role="status">{message}</p>}
  </div>}
 </motion.div></AnimatePresence>;
}
