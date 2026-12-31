/** Account-owned chat inventory. Never read or overwrite the old global active ID. */
import { useCallback, useEffect, useRef, useState } from "react";
import { getAuthToken } from "../lib/api";
import { sessionApi } from "../lib/sessionApi";

const MAX_ITEMS = 200;
const READ_TIMEOUT = 12000;
const validId = id => typeof id === "string" && id.length > 0 && id.length <= 256 && /^[a-zA-Z0-9_.:-]+$/.test(id);
const validText = (s,n) => typeof s === "string" && s.length <= n;
const validTime = s => typeof s === "string" && s.length <= 64 && Number.isFinite(Date.parse(s));
function sessionRow(s) {
  if (!s || !validId(s.session_id) || !validText(s.title, 2000) ||
      !validTime(s.updated_at) || (s.pinned !== undefined && typeof s.pinned !== "boolean") ||
      (s.preview !== undefined && !validText(s.preview, 120)) ||
      (s.message_count !== undefined && (!Number.isSafeInteger(s.message_count) || s.message_count < 0))) return null;
  return { session_id:s.session_id, title:s.title, updated_at:s.updated_at,
    pinned:s.pinned === true, preview:s.preview || "", message_count:s.message_count ?? 0 };
}
function validateList(raw) {
  if (!Array.isArray(raw) || raw.length > MAX_ITEMS) return null;
  const rows = raw.map(sessionRow);
  if (rows.some(r=>!r) || new Set(rows.map(r=>r.session_id)).size !== rows.length) return null;
  return rows;
}
const sortRows = rows => [...rows].sort((a,b)=>(Number(b.pinned)-Number(a.pinned)) || Date.parse(b.updated_at)-Date.parse(a.updated_at));
const blank = status => ({sessions:[],activeSessionId:null,searchQuery:"",status});
const retired = () => new Error("Chat session changed");

export function useChatSessions() {
  const owner = useRef(null);
  const stateRef = useRef(blank("loading"));
  const [view,setView] = useState(stateRef.current);
  const current = useCallback(o=>!!o && owner.current===o && !!o.scope && o.scope===getAuthToken(),[]);
  const publish = useCallback((o,change)=>{
    if (!current(o)) return false;
    stateRef.current = {...stateRef.current,...change};
    setView(stateRef.current);
    return true;
  },[current]);
  const cancelRead = useCallback(o=>{
    if (!o?.read) return;
    const read=o.read;
    o.read=null;
    clearTimeout(read.timer);
    read.ctrl.abort();
    read.finish?.(null);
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
      publish(o,{sessions:rows,status:"ready"});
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
      old?.ctrl.abort();
    }
    function reset(expired=false){
      retire();
      const scope=expired?null:getAuthToken();
      const o={scope,read:null,ctrl:new AbortController(),known:new Map()};
      owner.current=o;
      stateRef.current=blank(scope?"loading":"signed-out");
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
  },[cancelRead,refresh]);

  const search=useCallback(q=>refresh(q),[refresh]);
  const setSearchQuery=search;
  const switchSession=useCallback(id=>{
    const o=owner.current;
    if(!current(o)||!o.known.has(id)) return false;
    publish(o,{activeSessionId:id});
    return true;
  },[current,publish]);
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
    return acceptNew(o,await sessionApi.create(opts,o.scope,o.ctrl.signal));
  },[acceptNew,own]);
  const duplicateSession=useCallback(async id=>{
    const o=own(id);
    return acceptNew(o,await sessionApi.duplicate(id,o.scope,o.ctrl.signal));
  },[acceptNew,own]);
  const renameSession=useCallback(async(id,title)=>{
    const o=own(id);
    try { await sessionApi.update(id,{title},o.scope,o.ctrl.signal); }
    finally { if(current(o)) await refresh(); }
  },[current,own,refresh]);
  const deleteSession=useCallback(async id=>{
    const o=own(id);
    const result=await sessionApi.delete(id,o.scope,o.ctrl.signal);
    if(!current(o)) throw retired();
    if(result?.ok!==true) throw new Error("Chat deletion not verified");
    o.known.delete(id);
    if(stateRef.current.activeSessionId===id) publish(o,{activeSessionId:null});
    await refresh();
    return true;
  },[current,own,publish,refresh]);
  const togglePin=useCallback(async id=>{
    const o=own(id), pinned=!o.known.get(id).pinned;
    try { await sessionApi.update(id,{pinned},o.scope,o.ctrl.signal); }
    finally { if(current(o)) await refresh(); }
  },[current,own,refresh]);
  const autoTitle=useCallback(async id=>{
    try{
      const o=own(id);
      const raw=await sessionApi.autoTitle(id,o.scope,o.ctrl.signal);
      if(!current(o)||raw?.session_id!==id||!validText(raw.title,2000)) return;
      const row={...o.known.get(id),title:raw.title};
      o.known.set(id,row);
      publish(o,{sessions:stateRef.current.sessions.map(s=>s.session_id===id?row:s)});
      return raw.title;
    }catch{return;}
  },[current,own,publish]);
  const touchSession=useCallback((id,preview="")=>{
    const o=owner.current;
    if(!current(o)||!o.known.has(id))return;
    const row={...o.known.get(id),updated_at:new Date().toISOString(),preview:String(preview).slice(0,120)};
    o.known.set(id,row);
    publish(o,{sessions:sortRows(stateRef.current.sessions.map(s=>s.session_id===id?row:s))});
  },[current,publish]);

  // Render-time masking also covers an account token changed without a UI event.
  const visible=current(owner.current)?view:blank(owner.current?.scope===null?"signed-out":getAuthToken()?"loading":"signed-out");
  return {...visible,loading:visible.status==="loading",setSearchQuery,refresh,createSession,switchSession,
    renameSession,deleteSession,togglePin,duplicateSession,autoTitle,touchSession,search};
}
