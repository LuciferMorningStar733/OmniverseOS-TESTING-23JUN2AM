const str=(value,max)=>typeof value==="string"&&value.length<=max*2&&[...value].length<=max;
export const validContent=value=>str(value,20000)&&value.length>0;
export const validLabel=value=>str(value,120);
export const validStamp=value=>typeof value==="string"&&value.length<=64&&/(?:Z|[+-]\d{2}:\d{2})$/i.test(value)&&Number.isFinite(Date.parse(value));
export function snippet(x){
 if(!x||!str(x.id,200)||!x.id||!validContent(x.content)||!validLabel(x.label)||!(x.created_at===null||validStamp(x.created_at)))return null;
 return {id:x.id,content:x.content,label:x.label,created_at:x.created_at};
}
export function normalizeClipboard(x){
 if(!x||x.schema!==1||x.limit!==200||typeof x.has_more!=="boolean"||!Number.isInteger(x.invalid_count)||x.invalid_count<0||
   !Array.isArray(x.items)||x.items.length+x.invalid_count>200)return null;
 const items=x.items.map(snippet);
 if(items.some(item=>!item)||new Set(items.map(item=>item.id)).size!==items.length)return null;
 return {items,hasMore:x.has_more,invalid:x.invalid_count,legacy:false};
}
export function normalizeLegacyClipboard(rows){
 if(!Array.isArray(rows)||rows.length>200)return null;
 const items=[],seen=new Set(),duplicates=new Set();let invalid=0;
 for(const row of rows){
  const item=snippet({...row,label:row?.label??"",created_at:validStamp(row?.created_at)?row.created_at:null});
  if(!item){invalid++;continue;}
  if(seen.has(item.id)){duplicates.add(item.id);invalid++;continue;}
  seen.add(item.id);items.push(item);
 }
 invalid+=items.filter(x=>duplicates.has(x.id)).length;
 return {items:items.filter(x=>!duplicates.has(x.id)),hasMore:rows.length===200,invalid,legacy:true};
}
export function saveReceipt(receipt,data){
 const item=snippet({...receipt,created_at:validStamp(receipt?.created_at)?receipt.created_at:null});
 return !!item&&item.content===data.content&&item.label===data.label;
}
export function formatAge(stamp,now=Date.now()){
 if(!validStamp(stamp))return "Time unknown";
 const age=Math.floor((now-Date.parse(stamp))/1000);
 if(!Number.isFinite(age)||age<0)return "Time unknown";
 if(age<60)return `${age}s ago`;
 if(age<3600)return `${Math.floor(age/60)}m ago`;
 if(age<86400)return `${Math.floor(age/3600)}h ago`;
 return `${Math.floor(age/86400)}d ago`;
}
