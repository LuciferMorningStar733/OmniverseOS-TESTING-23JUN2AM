export const SWARM_IDS=["Research","Writer","Scheduler","Planner"];
const statuses=["draft","unavailable","timeout","failed","invalid","duplicate"];
const norm=s=>s.trim().replace(/\s+/g," ").toLowerCase();
const safeElapsed=n=>Number.isSafeInteger(n)&&n>=0&&n<=120000;
function validRow(r,ids,max,summary=false){
 if(!r||!ids.includes(r.id))throw Error("Unknown Swarm role");
 if(summary&&r.status==="not_attempted"){
  if(r.text!==null||r.elapsed_ms!==null)throw Error("Invalid synthesis receipt");
 }else if(!statuses.includes(r.status)||!safeElapsed(r.elapsed_ms)||
   (r.status==="draft"?typeof r.text!=="string"||!r.text.trim()||r.text.length>max:r.text!==null)){
  throw Error("Invalid Swarm result");
 }
 return {id:r.id,status:r.status,text:r.text,elapsed_ms:r.elapsed_ms};
}
export function createSwarmProtocol(){
 const roles=new Map(),texts=new Set();let summary=null,terminal=null;
 return {
  accept(payload){
   if(terminal)throw Error("Unexpected event after terminal receipt");
   if(typeof payload!=="string"||payload.length>24000)throw Error("Invalid Swarm event");
   let evt;try{evt=JSON.parse(payload);}catch{throw Error("Malformed Swarm event");}
   if(evt?.schema!==1)throw Error("Unknown Swarm response format");
   if(evt.type==="role"){
    if(summary)throw Error("Role arrived after synthesis");
    const role=validRow(evt.role,SWARM_IDS,2400);
    if(roles.has(role.id))throw Error("Duplicate Swarm role");
    if(role.status==="draft"){
     const key=norm(role.text);if(texts.has(key))throw Error("Duplicate draft treated as distinct");
     texts.add(key);
    }
    roles.set(role.id,role);return {type:"role",role};
   }
   if(evt.type==="synthesis"){
    if(summary||roles.size!==SWARM_IDS.length)throw Error("Synthesis arrived before verified role receipts");
    summary=validRow(evt.result,["Synthesis"],3000,true);
    if((texts.size<2)!==(summary.status==="not_attempted"))throw Error("Unexpected synthesis state");
    return {type:"synthesis",result:summary};
   }
   if(evt.type==="done"){
    const expected=texts.size===4&&summary?.status==="draft"?"complete":texts.size?"partial":"unavailable";
    if(roles.size!==4||!summary||evt.settled!==4||evt.available!==texts.size||
       evt.synthesis_status!==summary.status||evt.outcome!==expected)throw Error("Unverified terminal Swarm receipt");
    terminal={settled:4,available:texts.size,synthesis_status:summary.status,outcome:expected};
    return {type:"done",receipt:terminal};
   }
   throw Error("Unknown Swarm event");
  },
  receipt(){return terminal;},
 };
}
