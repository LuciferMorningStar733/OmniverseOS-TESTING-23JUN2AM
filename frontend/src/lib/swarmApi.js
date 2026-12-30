import { API, consumeSSE, getAuthToken } from "./api";
import { createSwarmProtocol } from "./swarmEvidence";

/** Explicitly requested bounded drafts; requires all role/synthesis receipts and one terminal receipt. */
export async function runSwarm(goal, { onAgent, onSynthesis } = {}, signal, scope) {
 if(typeof goal!=="string"||!goal.trim()||goal.length>5000||!scope||scope!==getAuthToken())throw Error("Goal or account session unavailable");
 const ctrl=new AbortController(),protocol=createSwarmProtocol();
 const onAbort=()=>ctrl.abort(signal?.reason);
 if(signal?.aborted)onAbort();else signal?.addEventListener("abort",onAbort,{once:true});
 const timer=setTimeout(()=>ctrl.abort(new DOMException("Swarm timed out","TimeoutError")),65000);
 const current=()=>!ctrl.signal.aborted&&scope===getAuthToken();
 try{
  if(!current())throw Error("Swarm account session changed");
  const res=await fetch(`${API}/ai/swarm-plan`,{method:"POST",headers:{"Content-Type":"application/json","Authorization":`Bearer ${scope}`},body:JSON.stringify({goal:goal.trim()}),signal:ctrl.signal});
  if(!res.ok)throw Error(`Swarm request failed (HTTP ${res.status})`);
  if(!res.body)throw Error("Swarm stream unavailable");
  await consumeSSE(res,payload=>{
   if(!current())throw Error("Swarm request no longer current");
   const event=protocol.accept(payload);
   if(event.type==="role")onAgent?.(event.role);
   if(event.type==="synthesis")onSynthesis?.(event.result);
   return true; // require EOF; reject events after the terminal receipt.
  });
  if(!current())throw Error("Swarm request no longer current");
  const receipt=protocol.receipt();if(!receipt)throw Error("Swarm stream ended without a verified terminal receipt");
  return receipt;
 }finally{
  clearTimeout(timer);signal?.removeEventListener("abort",onAbort);ctrl.abort();
 }
}
