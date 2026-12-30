import {ordinal} from "./calendarEvidence";
export const MEMORY_CATEGORIES=["Personal","Preferences","Devices","Vehicles","Projects","Work","Contacts","Locations","Other"];
export const EDITABLE=["title","content","category","importance_score","pinned","never_forget"];
const text=(v,n)=>typeof v==="string"&&v.length<=n;
const count=v=>Number.isInteger(v)&&v>=0&&v<=1_000_000_000;
const timestamp=v=>v===null||(typeof v==="string"&&v.length<=64&&/(?:Z|[+-]\d{2}:\d{2})$/.test(v)&&Number.isFinite(Date.parse(v)));
export const memoryFields=m=>Object.fromEntries(EDITABLE.map(k=>[k,m?.[k]]));
export function validMemoryFields(m){
 return !!m&&text(m.title,500)&&text(m.content,4000)&&!!m.content.trim()&&MEMORY_CATEGORIES.includes(m.category)&&
  typeof m.importance_score==="number"&&Number.isFinite(m.importance_score)&&m.importance_score>=0&&m.importance_score<=1&&
  typeof m.pinned==="boolean"&&typeof m.never_forget==="boolean";
}
export function memoryItem(x){
 if(!x||!text(x.id,200)||!x.id.trim()||!validMemoryFields(x)||!timestamp(x.created_at)||!timestamp(x.updated_at)||!timestamp(x.last_used)||
  !(x.use_count===null||count(x.use_count))||!["keyword_only","legacy_unknown"].includes(x.indexing))return null;
 return {id:x.id,...memoryFields(x),created_at:x.created_at,updated_at:x.updated_at,last_used:x.last_used,use_count:x.use_count,indexing:x.indexing};
}
export function normalizeMemoryBoard(x){
 if(!x||x.schema!==1||x.limit!==200||typeof x.has_more!=="boolean"||!Number.isInteger(x.invalid_count)||x.invalid_count<0||
  !Array.isArray(x.items)||x.items.length+x.invalid_count>200)return null;
 const items=x.items.map(memoryItem);
 if(items.some(x=>!x)||new Set(items.map(x=>x.id)).size!==items.length)return null;
 return {items,hasMore:x.has_more,invalid:x.invalid_count};
}
export const memoryCreateReceipt=(r,fields,operation)=>!!memoryItem(r)&&r.operation_id===operation&&r.indexing==="keyword_only"&&EDITABLE.every(k=>r[k]===fields[k]);
export function memoryPatchReceipt(r,id,changes){
 const saved=memoryItem(r);return !!saved&&saved.id===id&&Object.entries(changes).every(([k,v])=>EDITABLE.includes(k)&&saved[k]===v)&&
  (!["title","content","category"].some(k=>Object.prototype.hasOwnProperty.call(changes,k))||saved.indexing==="keyword_only");
}
export function changeSet(original,form){
 const changes={},expected={};for(const k of EDITABLE)if(original[k]!==form[k]){changes[k]=form[k];expected[k]=original[k];}
 return {changes,expected};
}
export function memoryStats(snapshot){
 if(!snapshot)return null;
 const known=snapshot.items.filter(x=>x.use_count!==null), by_category={};
 for(const m of snapshot.items){
  const slot=by_category[m.category]||(by_category[m.category]={count:0,uses:0,unknown:0});slot.count++;
  if(m.use_count===null)slot.unknown++;else slot.uses+=m.use_count;
 }
 return {total:snapshot.items.length,total_uses:known.reduce((n,m)=>n+m.use_count,0),by_category,
  top_by_usage:known.filter(m=>m.use_count>0).sort((a,b)=>b.use_count-a.use_count||a.id.localeCompare(b.id)).slice(0,20),
  partial:snapshot.hasMore||snapshot.invalid>0||known.length!==snapshot.items.length};
}
export function normalizeMemoryTimeline(x){
 if(!x||x.schema!==1||x.status!=="complete"||!Array.isArray(x.days)||x.days.length!==364)return null;
 const start=ordinal(x.start_date),end=ordinal(x.end_date);
 if(start===null||end===null||end-start!==363)return null;
 if(x.days.some((d,i)=>!d||ordinal(d.date)!==start+i||!count(d.count)))return null;
 const sums={total_active_days:x.days.filter(d=>d.count>0).length,total_retrievals:x.days.reduce((n,d)=>n+d.count,0),max_count:Math.max(...x.days.map(d=>d.count))};
 if(Object.entries(sums).some(([k,v])=>x[k]!==v))return null;
 return {days:x.days.map(d=>({date:d.date,count:d.count})),...sums,start_date:x.start_date,end_date:x.end_date};
}


// Older deployments have only the existing bounded array route. Retain a
// read-only view, discarding vectors/source/owner fields immediately. Never
// send manual writes to an older endpoint that may embed text externally.
export function normalizeLegacyMemoryBoard(rows){
 if(!Array.isArray(rows)||rows.length>500)return null;
 const items=[],seen=new Set(),duplicates=new Set();let invalid=0;
 for(const row of rows.slice(0,200)){
  const x=memoryItem({...row,created_at:timestamp(row?.created_at)?row.created_at:null,
    updated_at:timestamp(row?.updated_at)?row.updated_at:null,last_used:timestamp(row?.last_used)?row.last_used:null,
    use_count:count(row?.use_count)?row.use_count:null,indexing:"legacy_unknown"});
  if(!x){invalid++;continue;}
  if(seen.has(x.id)){duplicates.add(x.id);invalid++;continue;}
  seen.add(x.id);items.push(x);
 }
 invalid+=items.filter(x=>duplicates.has(x.id)).length;
 return {items:items.filter(x=>!duplicates.has(x.id)),hasMore:rows.length>200,invalid,legacy:true};
}
