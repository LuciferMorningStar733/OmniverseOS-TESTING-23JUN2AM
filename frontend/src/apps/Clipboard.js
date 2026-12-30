import React,{useEffect,useState,useRef} from "react";
import {clipboardBoardApi,getAuthToken} from "../lib/api";
import {useScopedWorkspaceRead} from "../lib/useScopedWorkspaceRead";
import {operationId} from "../lib/taskBoardEvidence";
import {normalizeClipboard,normalizeLegacyClipboard,saveReceipt,validContent,validLabel,formatAge} from "../lib/clipboardEvidence";

const POLL_MS=5000;
const read=async(scope,signal)=>{
 try{return normalizeClipboard(await clipboardBoardApi.list(scope,signal));}
 catch(error){
  if(signal.aborted||scope!==getAuthToken()||![404,405].includes(error?.response?.status))throw error;
  return normalizeLegacyClipboard(await clipboardBoardApi.legacyList(scope,signal));
 }
};
export default function Clipboard(){
 const state=useScopedWorkspaceRead(read,POLL_MS);
 return <ClipboardWorkspace key={state.scopeVersion} state={state}/>;
}
function ClipboardWorkspace({state}){
 const {scope,value,status,refresh}=state;
 const items=value?.items||[];
 const [input,setInput]=useState("");
 const [label,setLabel]=useState("");
 const [busy,setBusy]=useState(false);
 const [notice,setNotice]=useState("");
 const [error,setError]=useState("");
 const [confirm,setConfirm]=useState(null);
 const [pendingSave,setPendingSave]=useState(false);
 const alive=useRef(false),request=useRef(null),pending=useRef(null),draftSerial=useRef(0),pasteSerial=useRef(0);
 useEffect(()=>{
  alive.current=true;
  // The ref holds a numeric request fence, not a DOM node; deliberately
  // invalidate the latest ticket on cleanup (including a StrictMode replay).
  const invalidatePaste=()=>{pasteSerial.current++;};
  return()=>{alive.current=false;request.current?.abort();invalidatePaste();};
 },[]);
 const current=()=>alive.current&&!!scope&&scope===getAuthToken();
 const ready=!!value&&status!=="unavailable"&&!!scope;
 const canDelete=ready&&(!value.legacy||(!value.hasMore&&!value.invalid));
 const changeInput=text=>{draftSerial.current++;setInput(text);};
 const changeLabel=text=>{draftSerial.current++;setLabel(text);};
 const mutate=async(work,validate,success)=>{
  if(!current()||!ready||request.current)return;
  const ctrl=new AbortController();request.current=ctrl;pasteSerial.current++;setBusy(true);setError("");setNotice("");
  const live=()=>current()&&request.current===ctrl&&!ctrl.signal.aborted;
  try{
   const receipt=await work(ctrl.signal);
   if(!live())return;
   if(!validate(receipt))throw Error("Receipt not confirmed");
   success();await refresh(true);
  }catch{
   if(live()){setError("Change not confirmed. Refresh and check your saved snippets before retrying.");await refresh(true);}
  }finally{if(request.current===ctrl){request.current=null;if(current())setBusy(false);}}
 };
 const push=()=>{
  if(!ready||!current()||request.current||!validContent(input)||!validLabel(label))return;
  const data={content:input,label};
  const signature=JSON.stringify(data);
  if(pending.current?.legacy){setError("The older server cannot safely retry this uncertain save. Check saved snippets, then clear the pending save if needed.");return;}
  if(pending.current&&pending.current.signature!==signature){setError("An earlier save is unconfirmed. Restore its exact text to retry, or check the saved list and explicitly clear the pending save.");return;}
  try{
   if(!pending.current)pending.current={signature,id:value.legacy?null:operationId(),legacy:value.legacy,data};
   setPendingSave(true);
  }catch{setError("Secure save identity unavailable.");return;}
  const saved=pending.current;
  const payload=saved.legacy?data:{...data,operation_id:saved.id};
  return mutate(signal=>saved.legacy?clipboardBoardApi.legacyCreate(payload,scope,signal):clipboardBoardApi.create(payload,scope,signal),
    receipt=>saveReceipt(receipt,data),()=>{pending.current=null;setPendingSave(false);changeInput("");changeLabel("");setNotice("Snippet save confirmed.");});
 };
 const pasteFromBrowser=async()=>{
  if(!current()||request.current)return;
  const ticket=++pasteSerial.current,revision=draftSerial.current;
  setError("");
  try{
   const text=await navigator.clipboard.readText();
   if(!current()||ticket!==pasteSerial.current||revision!==draftSerial.current||request.current)return;
   if(!validContent(text)){setError("Device clipboard is empty or exceeds the text limit.");return;}
   changeInput(text);
  }catch{
   if(current()&&ticket===pasteSerial.current)setError("Device clipboard read unavailable. Paste manually.");
  }
 };
 const copyItem=async(item)=>{
  if(!current()||!items.some(x=>x.id===item.id&&x.content===item.content))return;
  setError("");setNotice("");
  try{
   await navigator.clipboard.writeText(item.content);
   if(current())setNotice("Copied to this device.");
  }catch{if(current())setError("Device clipboard write unavailable. Select and copy the full text manually.");}
 };
 const del=()=>{
  const target=confirm;
  if(!target||!canDelete||!items.some(x=>x.id===target.id&&x.content===target.content&&x.label===target.label))return;
  if(value.legacy){
   return mutate(async signal=>{
    const receipt=await clipboardBoardApi.legacyRemove(target.id,scope,signal);
    if(receipt?.ok!==true||!current()||signal.aborted)return null;
    const snapshot=normalizeLegacyClipboard(await clipboardBoardApi.legacyList(scope,signal));
    return snapshot&&!snapshot.hasMore&&!snapshot.invalid&&!snapshot.items.some(x=>x.id===target.id)?{ok:true,id:target.id}:null;
   },r=>r?.ok===true&&r.id===target.id,()=>{setConfirm(null);setNotice("Snippet deletion confirmed by refresh.");});
  }
  return mutate(signal=>clipboardBoardApi.remove(target.id,scope,signal),r=>r?.ok===true&&r.id===target.id,
   ()=>{setConfirm(null);setNotice("Snippet deletion confirmed.");});
 };
 const clearPending=()=>{
  if(request.current||!pending.current||status!=="loaded"||!value||value.hasMore||value.invalid)return;
  pending.current=null;setPendingSave(false);setError("");setNotice("Pending identity cleared. No server action was taken.");
 };
  return (
    <div className="flex flex-col h-full text-white" data-testid="clipboard-app">
      <div className="p-4 border-b border-white/10">
        <div className="mono-label">// Universal Clipboard</div>
        <h2 className="font-heading text-xl font-bold">Save snippets, copy on demand</h2>
        <p className="text-xs text-slate-500 mt-1 font-mono">
          Private workspace snippets · checks for updates every {POLL_MS / 1000}s
        </p>
        <p className="text-xs text-amber-300 mt-1">Saving sends text to the workspace service. Do not save passwords, recovery codes, access tokens or other secrets. Device clipboard access is only on your explicit action.</p>
      </div>

      <div className="p-4 border-b border-white/10 space-y-2">
        <input
          data-testid="clipboard-label"
          value={label}
          onChange={(e) => changeLabel(e.target.value)} disabled={busy}
          placeholder="Optional label (e.g. product description)" aria-label="Snippet label"
          className="input-cyber"
          maxLength={120}
        />
        <textarea
          data-testid="clipboard-input"
          value={input}
          onChange={(e) => changeInput(e.target.value)} disabled={busy}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); push(); } }}
          placeholder="Paste or type text… (Cmd/Ctrl+Enter to save)" aria-label="Snippet text"
          className="input-cyber min-h-20 resize-y font-mono text-sm"
          maxLength={20000}
        />
        <div className="flex gap-2">
          <button data-testid="clipboard-paste" onClick={pasteFromBrowser} disabled={busy||!scope} className="neon-btn !py-1.5 text-xs">
            <i className="fa-solid fa-paste mr-1"></i>From device clipboard
          </button>
          <button data-testid="clipboard-save" onClick={push} disabled={busy||!ready||!validContent(input)||!validLabel(label)} className="neon-btn primary !py-1.5 text-xs ml-auto">
            <i className="fa-solid fa-cloud-arrow-up mr-1"></i>Save to cloud
          </button>
        </div>
      </div>

      <div className="px-4 py-2 text-xs text-slate-400 border-b border-white/10">
        <div role="status">
         {status==="loading"?(value?"Refreshing saved snippets…":"Loading saved snippets…"):status==="unavailable"?"Clipboard unavailable. Saved state unknown.":"Saved snippets loaded."}
         {value?.hasMore&&" Latest 200 snippets; older items not loaded."}
         {value?.invalid>0&&` ${value.invalid} records could not be displayed.`}
         {value?.legacy&&" Older clipboard server: uncertain saves cannot be retried automatically. Deletion requires a complete list."}
        </div>
        <button className="neon-btn !py-0.5 mt-1" disabled={busy} onClick={()=>refresh(true)}>Refresh</button>
        {notice&&<p role="status" className="text-emerald-400">{notice}</p>}
        {error&&<p role="alert" className="text-amber-300">{error}</p>}
        {pendingSave&&!busy&&<div className="flex flex-wrap gap-1 mt-1">
          <button className="neon-btn" onClick={()=>{if(pending.current){changeInput(pending.current.data.content);changeLabel(pending.current.data.label);}}}>Restore pending draft</button>
          <button className="neon-btn" disabled={status!=="loaded"||!value||value.hasMore||value.invalid>0} onClick={clearPending}>I checked saved snippets; clear pending identity</button>
        </div>}
      </div>
      <div className="flex-1 overflow-y-auto p-3">
        {value&&items.length === 0 && (
          <div className="text-center text-slate-500 pt-10">
            <i className="fa-solid fa-clipboard text-4xl opacity-30"></i>
            <div className="mt-3 text-sm">{value.hasMore||value.invalid?"No displayable snippets among loaded records.":status==="loading"?"No snippets in last loaded list.":"No saved snippets yet."}</div>
            <div className="text-xs mt-1 font-mono opacity-60">Paste something above to start.</div>
          </div>
        )}
        <div className="space-y-2">
          {items.map((it) => (
            <div key={it.id} data-testid={`clipboard-item-${it.id}`} className="glass-light rounded-lg p-3 group">
              <div className="flex items-center justify-between mb-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  {it.label && (
                    <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-[#00F0FF]/15 text-[#00F0FF] truncate max-w-40">
                      {it.label}
                    </span>
                  )}
                  <span className="text-[10px] text-slate-500 font-mono">{formatAge(it.created_at)}</span>
                </div>
                <div className="flex gap-1 transition">
                  <button onClick={() => copyItem(it)} aria-label={`Copy snippet ${it.label||it.id}`} title="Copy to this device" className="w-7 h-7 rounded hover:bg-white/10 text-[#00F0FF]">
                    <i className="fa-solid fa-copy text-xs"></i>
                  </button>
                  <button onClick={()=>{setConfirm(it);setError("");}} disabled={busy||!canDelete} aria-label={`Delete snippet ${it.label||it.id}`} title="Delete" className="w-7 h-7 rounded hover:bg-white/10 text-slate-500 hover:text-[#FF003C]">
                    <i className="fa-solid fa-trash text-xs"></i>
                  </button>
                </div>
              </div>
              <details className="group text-sm font-mono text-slate-200">
                <summary className="cursor-pointer">
                 <span className="whitespace-pre-wrap break-words line-clamp-4 group-open:hidden">{it.content}</span>
                 <span className="text-xs text-slate-400">View full text</span>
                </summary>
                <pre className="whitespace-pre-wrap break-words select-text">{it.content}</pre>
              </details>
            </div>
          ))}
        </div>
      </div>
      {confirm&&<div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70">
       <div role="alertdialog" aria-modal="true" aria-label="Confirm snippet deletion" className="glass-light rounded-2xl p-5 max-w-sm">
        <p>Delete {confirm.label||"this snippet"} from the workspace?</p>
        <p className="text-xs text-slate-400">This does not clear your device clipboard.</p>
        {error&&<p className="text-xs text-amber-300">{error}</p>}
        <div className="flex gap-2 mt-3">
         <button className="neon-btn" disabled={busy} onClick={()=>setConfirm(null)}>Cancel</button>
         <button className="neon-btn" disabled={busy||!canDelete||!items.some(x=>x.id===confirm.id&&x.content===confirm.content&&x.label===confirm.label)} onClick={del}>Delete snippet</button>
        </div>
       </div>
      </div>}
    </div>
  );
}
