import {useEffect,useMemo,useRef,useState} from "react";
import {getAuthToken} from "../lib/api";
import {createDocumentSaveQueue} from "../lib/documentSaveQueue";

const queues=new Map();
function getQueue(resource,scope,write,delay){
  const existing=queues.get(resource);
  if(existing?.valid())return existing;
  existing?.abandon();
  const queue=createDocumentSaveQueue({scope,currentScope:getAuthToken,write,delay});
  queues.set(resource,queue);
  return queue;
}
function invalidate(){
  for(const [key,queue] of queues)if(!queue.valid()){queue.abandon();queues.delete(key);}
}
if(typeof window!=="undefined"){
  window.addEventListener("omniverse:auth-changed",invalidate);
  window.addEventListener("omniverse:auth-expired",invalidate);
  window.addEventListener("storage",invalidate);
  window.addEventListener("beforeunload",event=>{
    if([...queues.values()].some(q=>q.hasPending())){event.preventDefault();event.returnValue="";}
  });
}
export default function useDocumentSaves(resource,write,onReceipt,delay){
  const receiptRef=useRef(onReceipt);receiptRef.current=onReceipt;
  const scope=getAuthToken();
  const queue=useMemo(()=>getQueue(resource,scope,write,delay),[resource,scope,write,delay]);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    const unsubscribe=queue.subscribe(receipt=>{
      if(receipt)receiptRef.current(receipt);
      setRevision(v=>v+1);
    });
    return()=>{unsubscribe();queue.flushAll();};
  },[queue]);
  return {queue,revision};
}
