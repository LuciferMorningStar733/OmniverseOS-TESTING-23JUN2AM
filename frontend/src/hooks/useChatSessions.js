/** Account-owned chat inventory. Never read or overwrite the old global active ID. */
import { useCallback, useEffect, useRef, useState } from "react";
import { getAuthToken } from "../lib/api";
import { sessionApi } from "../lib/sessionApi";

const MAX_ITEMS = 200;
const READ_TIMEOUT = 12000;
const TITLE_DELAY = 1200;
const TITLE_TIMEOUT = 30000;
const validId = id => typeof id === "string" && id.length > 0 && id.length <= 256 && /^[a-zA-Z0-9_.:-]+$/.test(id);
const validText = (s,n) => typeof s === "string" && s.length <= n;
const validTime = s => typeof s === "string" && s.length <= 64 && Number.isFinite(Date.parse(s));
function sessionRow(s) {
  if (!s || !validId(s.session_id) || !validText(s.title, 2000) ||
      !validTime(s.updated_at) || (s.pinned !== undefined && typeof s.pinned !== "boolean") ||
      (s.preview !== undefined && !validText(s.preview, 120)) ||
      (s.message_count !== undefined && (!Number.isSafeInteger(s.message_count) || s.message_count < 0))) return null;
  return { session_id:s.session_id, title:s.title, updated_at:s.updated_at,
    pinned:s.pinned === true, preview:s.preview || "", message_count:s.message_count ?? 0,
    ...(s.title_source==null?{}:{title_source:validText(s.title_source,32)?s.title_source:"unknown"}) };
}
function validateList(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  const rows = raw.map(sessionRow);
  if (rows.some(r=>!r) || new Set(rows.map(r=>r.session_id)).size !== rows.length) return null;
  return rows;
}
const sortRows = rows => [...rows].sort((a,b)=>(Number(b.pinned)-Number(a.pinned)) || Date.parse(b.updated_at)-Date.parse(a.updated_at));
const blank = (status,selectionVersion=0) => ({sessions:[],activeSessionId:null,searchQuery:"",status,selectionVersion});
const retired = () => new Error("Chat session changed");

export function useChatSessions() {
  const owner = useRef(null);
  const selectionVersion = useRef(0);
  const stateRef = useRef(blank("loading"));
  const [view,setView] = useState(stateRef.current);
  const current = useCallback(o=>!!o && owner.current===o && !!o.scope && o.scope===getAuthToken(),[]);
  const cancelTitle=useCallback(o=>{
    const job=o?.titleJob;
    if(!job)return;
    o.titleJob=null;
    clearTimeout(job.timer);clearTimeout(job.deadline);
    job.ctrl.abort();job.finish?.(null);
  },[]);
  const blockTitle=useCallback((o,id)=>{
    if(o.titleJob?.id===id)cancelTitle(o);
    o.titleBlocked.add(id);
    if(o.titleBlocked.size>400)o.titleBlocked.delete(o.titleBlocked.values().next().value);
  },[cancelTitle]);
  const publish = useCallback((o,change)=>{
    if (!current(o)) return false;
    const changed=Object.prototype.hasOwnProperty.call(change,"activeSessionId")&&change.activeSessionId!==stateRef.current.activeSessionId;
    if(changed)cancelTitle(o);
    stateRef.current = {...stateRef.current,...change,selectionVersion:changed?++selectionVersion.current:stateRef.current.selectionVersion};
    setView(stateRef.current);
    return true;
  },[current,cancelTitle]);
  const cancelRead = useCallback(o=>{
    if (!o?.read) return;
    const read=o.read;
    o.read=null;
    clearTimeout(read.timer);
    read.ctrl.abort();
    read.finish?.(null);
  },[]);
  const cancelSelection = useCallback(o=>{
    const req=o?.selection;
    if(!req)return;
    o.selection=null;
    req.ctrl.abort();
    req.finish?.(null);
  },[]);
  const refresh = useCallback(async (query)=>{
    const o=owner.current;
    if (!current(o)) return;
    const q=typeof query==="string" ? query.slice(0,500) : stateRef.current.searchQuery;
    cancelRead(o);
    const req={ctrl:new AbortController(),timer:null,finish:null};
    const cancelled=new Promise(resolve=>{req.finish=resolve;});
    o.read=req;
    publish(o,{searchQuery:q,sessions:[],status:"loading"});
    const live=()=>current(o)&&o.read===req&&!req.ctrl.signal.aborted;
    req.timer=setTimeout(()=>{
      if (!live()) return;
      cancelRead(o);
      publish(o,{status:"unavailable"});
    },READ_TIMEOUT);
    try {
      const rows=validateList(await Promise.race([sessionApi.list(q,o.scope,req.ctrl.signal),cancelled]));
      if (!live()) return;
      if (!rows) { publish(o,{status:"unavailable"}); return; }
      // A filtered or capped list cannot disprove a selected session's existence.
      if (!q.trim()) {
        if (rows.length<MAX_ITEMS) o.known.clear();
        let active=stateRef.current.activeSessionId;
        if (!active || (rows.length<MAX_ITEMS && !rows.some(r=>r.session_id===active))) active=rows[0]?.session_id ?? null;
        publish(o,{activeSessionId:active});
      }
      for (const row of rows) o.known.set(row.session_id,row);
      // Keep only bounded verified metadata; the visible rows are independently current.
      if (o.known.size>400) {
        const keep=new Map(rows.map(r=>[r.session_id,r]));
        const active=stateRef.current.activeSessionId;
        if (o.known.has(active)) keep.set(active,o.known.get(active));
        o.known=keep;
      }
      const active=stateRef.current.activeSessionId;
      const selected=!q.trim()&&rows.length===MAX_ITEMS&&!rows.some(r=>r.session_id===active)&&o.known.get(active);
      const visibleRows=selected?sortRows([...rows.slice(0,MAX_ITEMS-1),selected]):rows;
      publish(o,{sessions:visibleRows,status:"ready"});
      return rows;
    } catch {
      if (live()) publish(o,{status:"unavailable"});
    } finally {
      clearTimeout(req.timer);
      if (o.read===req) o.read=null;
    }
  },[cancelRead,current,publish]);

  useEffect(()=>{
    function retire(){
      const old=owner.current;owner.current=null;
      cancelRead(old);
      cancelSelection(old);
      cancelTitle(old);
      old?.ctrl.abort();
    }
    function reset(expired=false){
      retire();
      const scope=expired?null:getAuthToken();
      const o={scope,read:null,selection:null,titleJob:null,titleBlocked:new Set(),titleAttempted:new Set(),ctrl:new AbortController(),known:new Map()};
      owner.current=o;
      stateRef.current=blank(scope?"loading":"signed-out",++selectionVersion.current);
      setView(stateRef.current);
      if (scope) refresh("");
    }
    const changed=()=>{if(owner.current?.scope!==getAuthToken()) reset();};
    const expired=()=>reset(true);
    const storage=e=>{if(e.key==="omniverse_token"||e.key===null) reset();};
    window.addEventListener("omniverse:auth-changed",changed);
    window.addEventListener("omniverse:auth-expired",expired);
    window.addEventListener("storage",storage);
    reset();
    return ()=>{
      retire();
      window.removeEventListener("omniverse:auth-changed",changed);
      window.removeEventListener("omniverse:auth-expired",expired);
      window.removeEventListener("storage",storage);
    };
  },[cancelRead,cancelSelection,cancelTitle,refresh]);

  const search=useCallback(q=>refresh(q),[refresh]);
  const setSearchQuery=search;
  const switchSession=useCallback(id=>{
    const o=owner.current;
    if(!current(o)||!o.known.has(id)) return false;
    cancelSelection(o);
    publish(o,{activeSessionId:id});
    return true;
  },[cancelSelection,current,publish]);
  // Deep results can pre-date the capped inventory. Resolve the exact current
  // canonical record before selection, even when it was previously known.
  const selectDeepSession=useCallback(async(id,scope,signal)=>{
    const o=owner.current;
    if(!current(o)||o.scope!==scope||signal?.aborted||!validId(id))return null;
    cancelSelection(o);
    const req={ctrl:new AbortController(),finish:null};
    const cancelled=new Promise(resolve=>{req.finish=resolve;});
    o.selection=req;
    const live=()=>current(o)&&o.selection===req&&!signal?.aborted&&!req.ctrl.signal.aborted;
    const retire=()=>{if(o.selection===req)cancelSelection(o);};
    signal?.addEventListener("abort",retire,{once:true});
    let timedOut=false;
    const timer=setTimeout(()=>{if(live()){timedOut=true;retire();}},READ_TIMEOUT);
    try{
      const raw=await Promise.race([sessionApi.get(id,o.scope,req.ctrl.signal),cancelled]);
      if(!live())return timedOut&&current(o)&&!signal?.aborted?false:null;
      const row=sessionRow(raw);
      if(!row||row.session_id!==id||raw.app_type!=="chat")return false;
      o.known.set(id,row);
      if(o.known.size>400){
        const keep=new Map(stateRef.current.sessions.map(r=>[r.session_id,r]));
        keep.set(id,row);o.known=keep;
      }
      // A full-list response started before this exact receipt cannot decide
      // the newly selected record is absent. Restart that read after selection.
      const restart=!!o.read&&!stateRef.current.searchQuery.trim();
      if(restart)cancelRead(o);
      publish(o,{activeSessionId:id});
      if(restart)void refresh("");
      return true;
    }catch{return live()||(timedOut&&current(o)&&!signal?.aborted)?false:null;}
    finally{
      clearTimeout(timer);
      signal?.removeEventListener("abort",retire);
      if(o.selection===req)o.selection=null;
    }
  },[cancelRead,cancelSelection,current,publish,refresh]);
  const isCurrentSelection=useCallback((id,scope)=>{
    const o=owner.current;
    return current(o)&&o.scope===scope&&stateRef.current.activeSessionId===id;
  },[current]);
  const getHistorySelection=useCallback(()=>{
    const o=owner.current;
    if(!current(o))return null;
    return {scope:o.scope,id:stateRef.current.activeSessionId,version:stateRef.current.selectionVersion};
  },[current]);
  // All existing mutations capture the same owner and signal. A retired
  // completion must never update the next workspace's list or selection.
  const own=useCallback(id=>{
    const o=owner.current;
    if(!current(o)||(id!==undefined&&!o.known.has(id))) throw retired();
    return o;
  },[current]);
  const acceptNew=useCallback((o,raw)=>{
    if(!current(o)) throw retired();
    const row=sessionRow(raw);
    if(!row) throw new Error("Chat creation not verified");
    cancelRead(o);
    o.known.set(row.session_id,row);
    publish(o,{sessions:sortRows([row,...stateRef.current.sessions.filter(s=>s.session_id!==row.session_id)]),activeSessionId:row.session_id,status:"ready"});
    return raw;
  },[cancelRead,current,publish]);
  const createSession=useCallback(async(opts={})=>{
    const o=own();
    cancelSelection(o);
    return acceptNew(o,await sessionApi.create(opts,o.scope,o.ctrl.signal));
  },[acceptNew,cancelSelection,own]);
  const duplicateSession=useCallback(async id=>{
    const o=own(id);
    cancelSelection(o);
    return acceptNew(o,await sessionApi.duplicate(id,o.scope,o.ctrl.signal));
  },[acceptNew,cancelSelection,own]);
  const renameSession=useCallback(async(id,title)=>{
    const o=own(id);
    blockTitle(o,id);
    try { await sessionApi.update(id,{title},o.scope,o.ctrl.signal); }
    finally { if(current(o)) await refresh(); }
  },[blockTitle,current,own,refresh]);
  const deleteSession=useCallback(async id=>{
    const o=own(id);
    blockTitle(o,id);
    cancelSelection(o);
    const result=await sessionApi.delete(id,o.scope,o.ctrl.signal);
    if(!current(o)) throw retired();
    if(result?.ok!==true) throw new Error("Chat deletion not verified");
    o.known.delete(id);
    if(stateRef.current.activeSessionId===id) publish(o,{activeSessionId:null});
    await refresh();
    return true;
  },[blockTitle,cancelSelection,current,own,publish,refresh]);
  const togglePin=useCallback(async id=>{
    const o=own(id), pinned=!o.known.get(id).pinned;
    try { await sessionApi.update(id,{pinned},o.scope,o.ctrl.signal); }
    finally { if(current(o)) await refresh(); }
  },[current,own,refresh]);
  // The owner of the existing first-message title also owns its delay,
  // cancellation and receipt. A skipped timer is not counted as completed.
  const scheduleAutoTitle=useCallback(selection=>{
    const o=owner.current;
    const id=selection?.id;
    const ownsSelection=()=>current(o)&&selection?.scope===o.scope&&stateRef.current.activeSessionId===id&&
      stateRef.current.selectionVersion===selection.version;
    const eligible=()=>{
      const row=o?.known.get(id);
      return !!row&&row.title==="New Chat"&&(row.title_source==null||row.title_source==="default")&&!o.titleBlocked.has(id);
    };
    if(!validId(id)||!ownsSelection()||!eligible()||o.titleAttempted.has(id)||o.titleAttempted.size>=400)return;
    if(o.titleJob)return; // There is at most one job for the current selection.
    const job={id,ctrl:new AbortController(),timer:null,deadline:null,finish:null};
    const cancelled=new Promise(resolve=>{job.finish=resolve;});
    o.titleJob=job;
    const live=()=>ownsSelection()&&o.titleJob===job&&!job.ctrl.signal.aborted;
    job.timer=setTimeout(async()=>{
      if(!live()||!eligible()||o.titleAttempted.has(id)||o.titleAttempted.size>=400){if(o.titleJob===job)cancelTitle(o);return;}
      o.titleAttempted.add(id);
      job.deadline=setTimeout(()=>{if(o.titleJob===job)cancelTitle(o);},TITLE_TIMEOUT);
      try{
        const raw=await Promise.race([sessionApi.autoTitle(id,o.scope,job.ctrl.signal),cancelled]);
        if(!live()||!eligible()||raw?.session_id!==id)return;
        if(raw.applied===false){void refresh();return;}
        if(raw.applied!==true||raw.title_source!=="auto"||!validText(raw.title,2000)||!raw.title.trim()||!validTime(raw.updated_at))return;
        const old=o.known.get(id);
        const row={...old,title:raw.title,title_source:"auto",updated_at:Date.parse(raw.updated_at)>=Date.parse(old.updated_at)?raw.updated_at:old.updated_at};
        const restart=!!o.read||!!stateRef.current.searchQuery.trim();
        if(o.read)cancelRead(o);
        o.known.set(id,row);
        publish(o,{sessions:sortRows(stateRef.current.sessions.map(s=>s.session_id===id?row:s))});
        if(restart)void refresh();
      }catch{/* the existing title remains unchanged */}
      finally{
        clearTimeout(job.deadline);
        if(o.titleJob===job)o.titleJob=null;
      }
    },TITLE_DELAY);
  },[cancelRead,cancelTitle,current,publish,refresh]);
  const touchSession=useCallback((id,preview="")=>{
    const o=owner.current;
    if(!current(o)||!o.known.has(id))return;
    const row={...o.known.get(id),updated_at:new Date().toISOString(),preview:String(preview).slice(0,120)};
    o.known.set(id,row);
    publish(o,{sessions:sortRows(stateRef.current.sessions.map(s=>s.session_id===id?row:s))});
  },[current,publish]);

  // Render-time masking also covers an account token changed without a UI event.
  const visible=current(owner.current)?view:blank(owner.current?.scope===null?"signed-out":getAuthToken()?"loading":"signed-out",selectionVersion.current);
  return {...visible,loading:visible.status==="loading",setSearchQuery,refresh,createSession,switchSession,selectDeepSession,isCurrentSelection,getHistorySelection,
    renameSession,deleteSession,togglePin,duplicateSession,scheduleAutoTitle,touchSession,search};
}
