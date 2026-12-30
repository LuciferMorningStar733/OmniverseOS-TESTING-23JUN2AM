export const TRAJECTORY_IDS=["reported","assumptions","year1","year3","year5","gap","delta","unknowns"];
const statuses=["analysis","unavailable","timeout","failed","invalid","duplicate"];
const textOk=(text,max)=>typeof text==="string"&&text.trim().length>0&&text.length<=max;
const fingerprint=text=>text.trim().replace(/\s+/g," ").toLowerCase();
export function normalizeTrajectory(data){
 if(data?.schema!==1||!Array.isArray(data.sections)||data.sections.length!==TRAJECTORY_IDS.length)throw Error("Unverified trajectory");
 const rows=new Map(),texts=new Set();
 for(const row of data.sections){
  if(!TRAJECTORY_IDS.includes(row?.id)||rows.has(row.id)||!statuses.includes(row.status))throw Error("Unverified section");
  if(row.status==="analysis"){
   if(!textOk(row.text,1200)||(row.id==="delta"&&row.text.split(/\r?\n/).filter(s=>s.trim()).length>5))throw Error("Unverified body");
   const key=fingerprint(row.text);if(texts.has(key))throw Error("Duplicate section");texts.add(key);
  }else if(row.text!==null)throw Error("Unverified unavailable body");
  rows.set(row.id,{id:row.id,status:row.status,text:row.text});
 }
 return TRAJECTORY_IDS.map(id=>rows.get(id));
}
export const availableSections=rows=>rows.filter(row=>row.status==="analysis").map(({id,text})=>({id,text}));
export function normalizeTrajectoryFollowup(data){
 if(data?.schema!==1||data.id!=="followup"||!statuses.includes(data.status)||
    (data.status==="analysis"?!textOk(data.text,3000):data.text!==null))throw Error("Unverified follow-up");
 return {status:data.status,text:data.text};
}
export function savedTrajectory(messages){
 if(!Array.isArray(messages))throw Error("Invalid history");
 const users=messages.filter(m=>m?.role==="user"),answers=messages.filter(m=>m?.role==="assistant");
 if(users.length!==1||!textOk(users[0].content,5000))return null;
 if(answers.length!==1||!textOk(answers[0].content,20000))return null;
 const answer=answers[0];
 if(answer.meta?.schema===1){
  return {input:users[0].content,sections:normalizeTrajectory(JSON.parse(answer.content)),verified:true,legacy:""};
 }
 return {input:users[0].content,sections:[],verified:false,legacy:answer.content};
}
