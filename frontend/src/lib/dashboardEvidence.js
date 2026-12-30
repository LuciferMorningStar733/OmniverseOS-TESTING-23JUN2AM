const METRICS=["notes","tasks","events","memories","messages"];
const SOURCE=["complete","capped","unavailable"];
const FOCUS=["complete","partial","capped","unavailable"];
export const count=value=>Number.isSafeInteger(value)&&value>=0?value:null;
export function localDateKey(d=new Date()){
 return [String(d.getFullYear()).padStart(4,"0"),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function dateKey(s){
 if(typeof s!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
 const ms=Date.parse(s+"T00:00:00Z");
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===s;
}
function knownCount(value){
 if(value===null)return null;
 if(count(value)===null)throw Error("Invalid count");
 return value;
}
function focusRows(value,kind){
 if(!value||!FOCUS.includes(value.status)||!Array.isArray(value.items)||value.items.length>4||
    (value.status==="unavailable"&&value.items.length))throw Error("Invalid focus");
 const seen=new Set();
 const items=value.items.map(item=>{
  if(typeof item?.id!=="string"||!item.id||[...item.id].length>200||seen.has(item.id)||typeof item.title!=="string"||!item.title.trim()||[...item.title].length>200)throw Error("Invalid focus record");
  seen.add(item.id);
  if(kind==="task"){
   if(!["todo","doing"].includes(item.state))throw Error("Invalid task status");
   return {id:item.id,title:item.title,state:item.state};
  }
  if(item.time!==null&&(typeof item.time!=="string"||!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(item.time)))throw Error("Invalid event time");
  return {id:item.id,title:item.title,time:item.time};
 });
 return {status:value.status,items};
}
export function normalizeDashboard(data,requestedDate){
 const a=data?.activity;
 if(data?.schema!==1||a?.schema!==1||a.timezone!=="UTC"||a.basis!=="retained records by creation date"||
    typeof a.as_of!=="string"||!Number.isFinite(Date.parse(a.as_of))||!Array.isArray(a.days)||a.days.length!==14||
    !a.totals||!a.sources||!dateKey(requestedDate)||data.focus?.date!==requestedDate)throw Error("Invalid dashboard snapshot");
 const totals={},sources={};
 for(const metric of METRICS){
  totals[metric]=knownCount(a.totals[metric]);
  if(!SOURCE.includes(a.sources[metric]))throw Error("Invalid source status");
  sources[metric]=a.sources[metric];
 }
 const asOfDay=new Date(a.as_of).toISOString().slice(0,10);
 const days=a.days.map((row,index)=>{
  const d=new Date(asOfDay+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+index-13);
  if(row?.date!==d.toISOString().slice(0,10))throw Error("Invalid day sequence");
  const values=METRICS.map(metric=>{
   const v=knownCount(row[metric]);
   if((sources[metric]==="complete")!==(v!==null))throw Error("Inconsistent source completeness");
   return v;
  });
  const y=values.every(v=>v!==null)?values.reduce((sum,v)=>sum+v,0):null;
  if(y!==null&&count(y)===null)throw Error("Unsafe sum");
  return {date:row.date,y};
 });
 let tasks=null;
 if(data.tasks!==null){
  if(!data.tasks||!["total","done","open","other"].every(k=>count(data.tasks[k])!==null))throw Error("Invalid task summary");
  const {total,done,open,other}=data.tasks;
  if(done+open+other!==total||totals.tasks!==total)throw Error("Inconsistent task counts");
  tasks={total,done,open,other};
 }else if(totals.tasks!==null)throw Error("Missing task summary");
 const complete=days.every(row=>row.y!==null);
 const period=complete?days.reduce((sum,r)=>sum+r.y,0):null;
 if(period!==null&&count(period)===null)throw Error("Unsafe period sum");
 return {asOf:a.as_of,totals,sources,days,period,tasks,focus:{date:requestedDate,tasks:focusRows(data.focus.tasks,"task"),events:focusRows(data.focus.events,"event")}};
}
export const completionPercent=tasks=>tasks&&tasks.total>0?Math.round(tasks.done/tasks.total*100):null;
