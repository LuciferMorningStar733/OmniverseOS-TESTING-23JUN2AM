export const TASK_STATES=["todo","doing","done"];
const text=(v,n)=>typeof v==="string"&&v.length<=n;
export function taskItem(x){
 if(!x||!text(x.id,200)||!x.id||!text(x.title,500)||!x.title.trim()||!text(x.description,8000)||
  !(x.status===null||text(x.status,80))||typeof x.status_editable!=="boolean"||!(x.priority===null||text(x.priority,32)))return null;
 return {id:x.id,title:x.title,description:x.description,status:x.status,status_editable:x.status_editable,priority:x.priority};
}
export function normalizeTaskBoard(x){
 if(!x||x.schema!==1||x.limit!==200||typeof x.has_more!=="boolean"||!Number.isInteger(x.invalid_count)||x.invalid_count<0||
   !Array.isArray(x.items)||x.items.length>200||x.items.length+x.invalid_count>200)return null;
 const items=x.items.map(taskItem);
 if(items.some(x=>!x)||new Set(items.map(x=>x.id)).size!==items.length)return null;
 return {items,hasMore:x.has_more,invalid:x.invalid_count};
}
export function createReceipt(x,data){return !!x&&text(x.id,200)&&!!x.id&&["title","description","status","priority"].every(k=>x[k]===data[k]);}
export function moveReceipt(x,id,status){const item=taskItem(x);return !!item&&item.id===id&&item.status===status;}
export function operationId(){
 if(globalThis.crypto?.randomUUID)return globalThis.crypto.randomUUID();
 if(!globalThis.crypto?.getRandomValues)throw Error("Secure operation identity unavailable");
 const bytes=globalThis.crypto.getRandomValues(new Uint8Array(16));bytes[6]=(bytes[6]&15)|64;bytes[8]=(bytes[8]&63)|128;
 const h=Array.from(bytes,x=>x.toString(16).padStart(2,"0")).join("");return `${h.slice(0,8)}-${h.slice(8,12)}-${h.slice(12,16)}-${h.slice(16,20)}-${h.slice(20)}`;
}
