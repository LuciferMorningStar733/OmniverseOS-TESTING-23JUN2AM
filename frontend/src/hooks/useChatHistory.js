/** Verified selection-owned history. Local conversation updates are never replaced by a late read. */
import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {aiApi,getAuthToken} from "../lib/api";

const LIMIT=500;
const DEADLINE=12000;
const EMPTY=[];
const same=(a,b)=>!!a&&!!b&&a.scope===b.scope&&a.id===b.id&&a.version===b.version;
const object=value=>value!==null&&typeof value==="object"&&!Array.isArray(value);
const text=value=>typeof value==="string";
const optText=value=>value==null||text(value);
const validHistory=(rows,id)=>{
  if(!Array.isArray(rows)||rows.length>LIMIT)return false;
  const seen=new Set();
  return rows.every(r=>{
    if(!object(r)||!text(r.id)||!r.id||r.id.length>256||seen.has(r.id)||r.session_id!==id||
       !["user","assistant","system","tool"].includes(r.role)||!text(r.content)||
       !text(r.created_at)||!Number.isFinite(Date.parse(r.created_at)))return false;
    if(!optText(r.modelUsed)||!optText(r.provider)||!optText(r.mode)||
       (r.actions!=null&&(!Array.isArray(r.actions)||!r.actions.every(a=>object(a)&&optText(a.label))))||
       (r.sources!=null&&(!object(r.sources)||(r.sources.items!=null&&(!Array.isArray(r.sources.items)||!r.sources.items.every(s=>object(s)&&optText(s.type)&&optText(s.url)&&optText(s.site_name)&&optText(s.snippet)&&optText(s.title))))))||
       (r.confidence!=null&&(!object(r.confidence)||!Number.isFinite(r.confidence.score))))return false;
    seen.add(r.id);
    return true;
  });
};

export function useChatHistory({activeSessionId,selectionVersion,inventoryStatus,getHistorySelection}){
  const scope=getAuthToken();
  const viewRef=useRef(null);
  const requestRef=useRef(null);
  const [view,setView]=useState(null);
  const [retryVersion,setRetryVersion]=useState(0);
  const publish=useCallback(next=>{viewRef.current=next;setView(next);},[]);
  const current=useCallback(key=>!!key?.scope&&key.scope===getAuthToken()&&same(key,getHistorySelection()),[getHistorySelection]);
  const retire=useCallback(req=>{
    if(requestRef.current!==req||!req)return;
    requestRef.current=null;
    clearTimeout(req.timer);
    req.ctrl.abort();
    req.finish();
  },[]);

  // Original app setters still work during bootstrap, before the selection
  // render commits. Resolve the owner synchronously, never from a stale render.
  const setMessages=useCallback(update=>{
    const key=getHistorySelection();
    if(!current(key))return;
    const old=same(viewRef.current,key)?viewRef.current:{...key,messages:EMPTY,status:"local"};
    retire(requestRef.current);
    const messages=typeof update==="function"?update(old.messages):update;
    publish({...old,messages,status:["ready","limited"].includes(old.status)?old.status:"local"});
  },[current,getHistorySelection,publish,retire]);

  useLayoutEffect(()=>{
    const key={scope,id:activeSessionId,version:selectionVersion};
    retire(requestRef.current);
    if(!current(key)){publish(null);return;}
    // A send may append to a freshly created session before this layout
    // effect runs. Preserve that local transcript; never replay saved history
    // over it, including on an explicit retry.
    if(same(viewRef.current,key)&&viewRef.current.status==="local")return;
    if(!key.id){
      publish({...key,messages:EMPTY,status:"idle"});
      return;
    }
    const req={ctrl:new AbortController(),timer:null,finish:null};
    const cancelled=new Promise(resolve=>{req.finish=()=>resolve(null);});
    requestRef.current=req;
    publish({...key,messages:EMPTY,status:"loading"});
    const live=()=>requestRef.current===req&&!req.ctrl.signal.aborted&&current(key);
    req.timer=setTimeout(()=>{
      if(!live())return;
      retire(req);
      publish({...key,messages:EMPTY,status:"unavailable"});
    },DEADLINE);
    (async()=>{
      try{
        const rows=await Promise.race([aiApi.history(key.id,key.scope,req.ctrl.signal),cancelled]);
        if(!live())return;
        if(!validHistory(rows,key.id)){publish({...key,messages:EMPTY,status:"unavailable"});return;}
        publish({...key,messages:rows,status:rows.length===LIMIT?"limited":"ready"});
      }catch{
        if(live())publish({...key,messages:EMPTY,status:"unavailable"});
      }finally{
        clearTimeout(req.timer);
        if(requestRef.current===req)requestRef.current=null;
      }
    })();
    return()=>retire(req);
  },[scope,activeSessionId,selectionVersion,retryVersion,current,publish,retire]);

  const getMessagesForSelection=useCallback(key=>current(key)&&same(viewRef.current,key)?viewRef.current.messages:EMPTY,[current]);

  const retryHistory=useCallback(()=>{
    const v=viewRef.current;
    if(v?.id&&v.status==="unavailable"&&!v.messages.length&&current(v))setRetryVersion(n=>n+1);
  },[current]);

  const key={scope,id:activeSessionId,version:selectionVersion};
  const visible=current(key)&&same(view,key)?view:null;
  const historyStatus=visible&&visible.status!=="idle"?visible.status:
    activeSessionId?"loading":inventoryStatus==="ready"?"ready":inventoryStatus;
  return {messages:visible?.messages||EMPTY,historyStatus,setMessages,getMessagesForSelection,retryHistory};
}
