import React,{useLayoutEffect,useRef,useSyncExternalStore} from "react";
import {bindPaletteDraft,discardOwnedPaletteDraft,getPaletteDraft,isPaletteDraftOwned,subscribePaletteDraft,takePaletteDraft} from "../../../lib/paletteDraft";

// The actual chat window owns this review, not a browser-wide listener.
// A second deliberate click is required; normal typed input is untouched.
export default function PaletteDraftReview({windowId,activeId,windows,sessionId,sessionLoading,busy,hasComposerText,onSend}){
 const owner=useRef(Symbol("palette-review"));
 const draft=useSyncExternalStore(subscribePaletteDraft,getPaletteDraft,getPaletteDraft);
 const owned=useRef(null);
 const chats=Array.isArray(windows)?windows.filter(w=>w?.app==="chat"):[];
 const eligible=!!windowId&&activeId===windowId&&chats.length===1&&chats[0].id===windowId&&!chats[0].minimized&&!sessionLoading&&!!sessionId;
 useLayoutEffect(()=>{
  if(owned.current&&(!draft||draft.id!==owned.current.id||!eligible||sessionId!==owned.current.session)){
   discardOwnedPaletteDraft(owned.current.id,owner.current);owned.current=null;
  }
  if(draft?.targetId===windowId&&eligible&&bindPaletteDraft(draft.id,owner.current,windowId,sessionId)){
   owned.current={id:draft.id,session:sessionId};
  }
 },[draft,eligible,sessionId,windowId]);
 useLayoutEffect(()=>()=>{if(owned.current)discardOwnedPaletteDraft(owned.current.id,owner.current);owned.current=null;},[]);
 if(!draft||draft.targetId!==windowId||!eligible||!isPaletteDraftOwned(draft.id,owner.current)||owned.current?.session!==sessionId)return null;
 const blocked=busy||hasComposerText||typeof onSend!=="function";
 return <div aria-label="Review command palette prompt" style={{margin:'8px 12px 0',padding:'10px 12px',border:'1px solid rgba(207,158,255,0.25)',borderRadius:12,background:'rgba(207,158,255,0.06)',color:'#eee'}}>
  <div style={{fontSize:11,color:'#CF9EFF'}}>From Command Palette · review before sending</div>
  <div style={{fontSize:13,whiteSpace:'pre-wrap',overflowWrap:'anywhere',maxHeight:84,overflow:'auto',margin:'6px 0'}}>{draft.text}</div>
  <div style={{display:'flex',gap:8,alignItems:'center',flexWrap:'wrap'}}>
   <button className="neon-btn primary !py-1" disabled={blocked} onClick={()=>{
    if(blocked||!eligible)return;
    const text=takePaletteDraft(draft.id,owner.current,windowId,sessionId);
    if(text!==null)onSend(text);
   }}>Send reviewed prompt</button>
   <button className="neon-btn !py-1" onClick={()=>discardOwnedPaletteDraft(draft.id,owner.current)}>Dismiss</button>
   {hasComposerText&&<span style={{fontSize:11,color:'#aaa'}}>Finish or clear your existing message first.</span>}
   {!hasComposerText&&busy&&<span style={{fontSize:11,color:'#aaa'}}>Wait for the current activity to finish.</span>}
  </div>
 </div>;
}
