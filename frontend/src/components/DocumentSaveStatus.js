import React from "react";
import {motion} from "framer-motion";
export default function DocumentSaveStatus({status,onRetry}){
  if(status==="idle")return null;
  const failed=status==="failed"||status==="unavailable";
  const label=({pending:"Unsaved changes",saving:"Saving…",saved:"Saved",failed:"Save unconfirmed",unavailable:"Sign in again to save"})[status]||"Unsaved";
  return <motion.span initial={{opacity:0,scale:0.85}} animate={{opacity:1,scale:1}} role="status" className="flex items-center gap-2 text-[10px] font-mono" style={{color:failed?"#FF8098":status==="saved"?"#39FF14":"#94a3b8"}}>
    {status==="saving"&&<i className="fa-solid fa-spinner fa-spin" aria-hidden="true"/>}{label}
    {(status==="pending"||status==="failed")&&<button type="button" onClick={onRetry} className="text-cyan-300 underline">{failed?"Retry save":"Save now"}</button>}
  </motion.span>;
}

// Explicit user-initiated escape hatch for unconfirmed edits; no automatic
// external sharing or persistent browser storage. The download is a local handoff.
export function DraftRecovery({queue,resource}){
  const drafts=queue.recovery();
  if(!drafts.length)return null;
  const saveCopy=()=>{
    const url=URL.createObjectURL(new Blob([JSON.stringify({resource,unconfirmed:drafts},null,2)],{type:"application/json"}));
    const a=document.createElement("a");a.href=url;a.download=resource+"-unsaved-drafts.json";
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  };
  return <div className="px-3 py-1 text-[10px] text-amber-300">{drafts.length} unsaved record{drafts.length===1?"":"s"} · <button onClick={saveCopy} className="underline">Download recovery copy</button></div>;
}
