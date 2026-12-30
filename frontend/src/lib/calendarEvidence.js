import {localDateKey} from "./dashboardEvidence";
export {localDateKey};
export function ordinal(day){
 if(typeof day!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(day)||day.startsWith("0000-"))return null;
 const ms=Date.parse(day+"T00:00:00Z");
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===day?ms/86400000:null;
}
export const validTime=s=>typeof s==="string"&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(s);
export function civilDate(day){
 if(ordinal(day)===null)return null;
 const [y,m,d]=day.split("-").map(Number);const local=new Date(0);local.setFullYear(y,m-1,d);local.setHours(12,0,0,0);return local;
}
export function civilDistance(day,now=new Date()){
 const a=ordinal(day),b=ordinal(localDateKey(now));return a===null||b===null?null:a-b;
}
export function upcomingEvents(events,now=new Date()){
 const today=localDateKey(now),time=String(now.getHours()).padStart(2,"0")+":"+String(now.getMinutes()).padStart(2,"0");
 return events.filter(e=>ordinal(e.date)!==null&&(e.date>today||(e.date===today&&(!validTime(e.time)||e.time>=time)))).sort(compareEvents);
}
export function compareEvents(a,b){
 return a.date.localeCompare(b.date)||(a.time||"99:99").localeCompare(b.time||"99:99")||a.id.localeCompare(b.id);
}
export function weekStart(anchor){
 const day=new Date(anchor);day.setHours(0,0,0,0);day.setDate(day.getDate()-(day.getDay()||7)+1);return day;
}
export function navigate(anchor,view,dir){
 if(view==="week"){const d=new Date(anchor);d.setDate(d.getDate()+dir*7);return d;}
 return new Date(anchor.getFullYear(),anchor.getMonth()+dir,1);
}
const text=(v,n)=>typeof v==="string"&&v.length<=n;
export function calendarEvent(e){
 if(!e||!text(e.id,200)||!e.id||!text(e.title,500)||!e.title.trim()||ordinal(e.date)===null||
    !(e.time===null||validTime(e.time))||typeof e.color!=="string"||!/^#[0-9a-f]{6}$/i.test(e.color)||!text(e.description,8000))return null;
 return {id:e.id,title:e.title,date:e.date,time:e.time,color:e.color,description:e.description};
}
export function normalizeCalendar(x){
 if(!x||x.schema!==1||x.limit!==200||typeof x.has_more!=="boolean"||!Number.isInteger(x.invalid_count)||x.invalid_count<0||
   !Array.isArray(x.items)||x.items.length+x.invalid_count>200)return null;
 const items=x.items.map(calendarEvent);
 if(items.some(e=>!e)||new Set(items.map(e=>e.id)).size!==items.length)return null;
 return {items:items.sort(compareEvents),hasMore:x.has_more,invalid:x.invalid_count};
}
export const createReceipt=(r,data)=>!!calendarEvent(r)&&["title","date","time","color","description"].every(k=>r[k]===data[k]);


// Read-only shape adapter for deployments where the new calendar endpoint
// has not yet arrived. The old endpoint returns at most 200 records.
export function normalizeLegacyCalendar(rows){
 if(!Array.isArray(rows)||rows.length>200)return null;
 const candidates=[],seen=new Set(),duplicates=new Set();let invalid=0;
 for(const row of rows){
  const item=calendarEvent({...row,time:validTime(row?.time)?row.time:null,color:typeof row?.color==="string"&&/^#[0-9a-f]{6}$/i.test(row.color)?row.color:"#00F0FF",description:row?.description??""});
  if(!item){invalid++;continue;}
  if(seen.has(item.id)){duplicates.add(item.id);invalid++;continue;}
  seen.add(item.id);candidates.push(item);
 }
 invalid+=candidates.filter(item=>duplicates.has(item.id)).length;
 return {items:candidates.filter(item=>!duplicates.has(item.id)).sort(compareEvents),hasMore:rows.length===200,invalid,legacy:true};
}
