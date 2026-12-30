export const ROLE_IDS=["investor","customer","competitor","critic","journalist"];
const statuses=["analysis","unavailable","timeout","failed","invalid","duplicate"];
const norm=s=>s.trim().replace(/\s+/g," ").toLowerCase();
const textOk=(s,max)=>typeof s==="string"&&!!s.trim()&&s.length<=max;
function row(data,max){
 if(!data||!statuses.includes(data.status)||(data.status==="analysis"?!textOk(data.text,max):data.text!==null))throw Error("Unverified perspective");
 return {id:data.id,status:data.status,text:data.text};
}
export function normalizeWarRoom(data){
 if(data?.schema!==1||!Array.isArray(data.perspectives)||data.perspectives.length!==ROLE_IDS.length)throw Error("Unverified review");
 const seen=new Map(),texts=new Set();
 for(const r of data.perspectives){
  if(!ROLE_IDS.includes(r?.id)||seen.has(r.id))throw Error("Unverified role identity");
  const q=row(r,2400);
  if(q.status==="analysis"){
   const key=norm(q.text);if(texts.has(key))throw Error("Duplicate role response");texts.add(key);
  }
  seen.set(q.id,q);
 }
 return ROLE_IDS.map(id=>seen.get(id));
}
export function normalizeWarFollowup(data){
 if(data?.schema!==1||data.id!=="followup")throw Error("Unverified follow-up");
 return row(data,3000);
}
export function savedWarRoom(messages){
 if(!Array.isArray(messages))throw Error("Invalid history");
 const users=messages.filter(m=>m?.role==="user"),u=users[0];
 if(users.length!==1||!textOk(u?.content,5000))return null;
 const assistants=messages.filter(m=>m?.role==="assistant");
 if(assistants.length===5&&assistants.every(a=>a.meta?.schema===1)){
  const agents=normalizeWarRoom({schema:1,perspectives:assistants.map(a=>({id:a.meta.agentId,status:a.meta.status,
   text:a.meta.status==="analysis"?a.content:a.content===""?null:a.content}))});
  return {situation:u.content,agents,verified:true};
 }
 // Preserve legacy text but do not treat incomplete/historical provider results as verified.
 const agents=ROLE_IDS.map(id=>{
  const a=assistants.find(m=>(m.meta?.agentId||m.meta?.agent)===id);
  return {id,status:"legacy",text:textOk(a?.content,2400)?a.content:null};
 });
 return {situation:u.content,agents,verified:false};
}
export const availablePerspectives=agents=>agents.filter(a=>a.status==="analysis").map(a=>({id:a.id,text:a.text}));
