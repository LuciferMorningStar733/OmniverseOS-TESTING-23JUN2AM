import JSZip from "jszip";
import {api,getAuthToken} from "./api";
import {normalizeTaskBoard} from "./taskBoardEvidence";
import {normalizeCalendar} from "./calendarEvidence";
import {normalizeMemoryBoard} from "./memoryBoardEvidence";
import {normalizeClipboard} from "./clipboardEvidence";
import {normalizeImageHistory} from "./imageWorkspaceEvidence";
import {normalizeWatchlist} from "./watchlistEvidence";
import {validateEntry} from "./financeLedger";

export const EXPORT_SOURCES=[
 {id:"notes",label:"Notes",icon:"fa-sticky-note",color:"#FCEE09",path:"/notes",limit:200},
 {id:"tasks",label:"Tasks",icon:"fa-list-check",color:"#39FF14",path:"/tasks/board",limit:200},
 {id:"events",label:"Calendar",icon:"fa-calendar",color:"#00F0FF",path:"/events/calendar",limit:200},
 {id:"transactions",label:"Finance",icon:"fa-dollar-sign",color:"#FF003C",path:"/transactions",limit:200},
 {id:"memories",label:"Cortex Memory",icon:"fa-brain",color:"#A855F7",path:"/memories/board",limit:200},
 {id:"clipboard",label:"Saved Clipboard Snippets",icon:"fa-clipboard",color:"#94A3B8",path:"/clipboard/board",limit:200},
 {id:"images",label:"Saved Generated Images",icon:"fa-image",color:"#FF003C",path:"/ai/image/workspace/history",limit:12},
 {id:"watchlist",label:"Watchlist",icon:"fa-film",color:"#CF9EFF",path:"/watchlist/board",limit:200},
];
const MAX_SOURCE=12*1024*1024, MAX_BUNDLE=24*1024*1024, MAX_ARTIFACT=32*1024*1024;
const text=(v,max)=>typeof v==="string"&&v.length<=max;
const stamp=v=>text(v,64)&&Number.isFinite(Date.parse(v))?v:null;
const id=v=>text(v,200)&&v.trim().length>0;
export const exportIdentity=e=>e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
const unavailable=(source,reason)=>({id:source.id,label:source.label,status:"unavailable",count:null,invalid:null,has_more:null,reason,records:null});
function legacyRows(rows,owner,kind){
 if(!Array.isArray(rows)||rows.length>200||!id(owner))return null;
 if(rows.some(row=>row&&row.user_id!==owner))return null;
 const good=[],seen=new Set(),duplicates=new Set();let invalid=0;
 for(const row of rows){
  if(!row||!id(row.id)){invalid++;continue;}
  let item;
  if(kind==="notes"){
   if(text(row.title,2000)&&text(row.content,1048576)&&text(row.color,32))item={id:row.id,title:row.title,content:row.content,color:row.color,created_at:stamp(row.created_at),updated_at:stamp(row.updated_at)};
  }else{
   const entry=validateEntry(row);if(entry)item={id:row.id,...entry,created_at:stamp(row.created_at),updated_at:stamp(row.updated_at)};
  }
  if(!item){invalid++;continue;}
  if(seen.has(item.id)){duplicates.add(item.id);invalid++;continue;}seen.add(item.id);good.push(item);
 }
 invalid+=good.filter(row=>duplicates.has(row.id)).length;
 return {items:good.filter(row=>!duplicates.has(row.id)),invalid,hasMore:rows.length===200};
}
export function normalizeExportSource(source,raw,owner){
 // Current routes are owner scoped. Refuse a returned explicit foreign owner
 // instead of filtering away evidence of a mixed-account receipt.
 const rows=Array.isArray(raw)?raw:raw?.items;
 if(Array.isArray(rows)&&rows.some(r=>r&&Object.hasOwn(r,"user_id")&&r.user_id!==owner))return unavailable(source,"owner_mismatch");
 let result=null;
 switch(source.id){
  case "notes":case "transactions":result=legacyRows(raw,owner,source.id);break;
  case "tasks":result=normalizeTaskBoard(raw);break;
  case "events":result=normalizeCalendar(raw);break;
  case "memories":result=normalizeMemoryBoard(raw);break;
  case "clipboard":result=normalizeClipboard(raw);break;
  case "images":result=normalizeImageHistory(raw);break;
  case "watchlist":{const w=normalizeWatchlist(raw);if(w)result={items:w.items,invalid:0,hasMore:false};break;}
  default:return unavailable(source,"unsupported");
 }
 if(!result)return unavailable(source,"unverified_response");
 return {id:source.id,label:source.label,status:result.hasMore||result.invalid?"partial":"snapshot",count:result.items.length,has_more:!!result.hasMore,invalid:result.invalid,reason:result.hasMore||result.invalid?"bounded_or_invalid_records":null,records:result.items};
}
export async function collectExport(selected,scope,signal,current,onProgress){
 const sources=EXPORT_SOURCES.filter(s=>selected.includes(s.id));
 if(!sources.length||!scope||scope!==getAuthToken()||!current())throw Error("Export not authorised for this session");
 const cfg={expectedAuthScope:scope,signal};
 const valid=()=>!signal.aborted&&scope===getAuthToken()&&current();
 const ensure=()=>{if(!valid())throw Error("Export session changed");};
 const me=(await api.get("/auth/me",cfg)).data;ensure();if(!id(me?.id))throw Error("Export identity not confirmed");
 const result=[];
 for(const source of sources){
  ensure();onProgress(source.id,"loading",result.length,sources.length);
  let row;
  try{const raw=(await api.get(source.path,cfg)).data;ensure();row=normalizeExportSource(source,raw,me.id);}
  catch(err){ensure();row=unavailable(source,"request_failed");}
  result.push(row);onProgress(source.id,row.status,result.length,sources.length);
 }
 ensure();return result;
}
const utf8=v=>new TextEncoder().encode(v);
const json=v=>JSON.stringify(v,null,2);
export async function buildExportArtifact(rows,format,now=new Date()){
 if(!Array.isArray(rows)||!rows.length||!["json","zip"].includes(format))throw Error("Invalid export selection");
 const results=[],files={};let used=0;
 for(const row of rows){
  const {records,...meta}=row;
  if(!EXPORT_SOURCES.some(s=>s.id===meta.id)||results.some(r=>r.id===meta.id))throw Error("Invalid export source");
  if(records===null){results.push(meta);continue;}
  const string=json(records),bytes=utf8(string).length;
  if(bytes>MAX_SOURCE||used+bytes>MAX_BUNDLE){results.push({...meta,status:"unavailable",count:null,invalid:null,has_more:null,reason:"export_size_limit"});continue;}
  used+=bytes;files[meta.id]=records;results.push(meta);
 }
 if(!Object.keys(files).length)throw Error("No selected records could be verified for export");
 const timestamp=now.toISOString(),date=timestamp.slice(0,10);
 const manifest={schema:1,generated_at:timestamp,kind:"bounded_workspace_snapshot",scope:"selected_sources",complete_account_backup:false,
   sources:results,limitations:"Bounded source snapshots, fetched separately; not an atomic or complete account backup. Files, photo library, private channels, chat history, account secrets and local-only settings are not included. Unavailable sources are not represented as empty data."};
 if(format==="json"){
  const bytes=utf8(json({manifest,records:files}));if(bytes.length>MAX_ARTIFACT)throw Error("Snapshot exceeds artifact limit");return {bytes,filename:"omniverse-snapshot-"+date+".json",mime:"application/json",manifest};
 }
 const zip=new JSZip();zip.file("manifest.json",json(manifest));
 for(const [key,records] of Object.entries(files))zip.file(key+".json",json(records));
 const bytes=await zip.generateAsync({type:"uint8array",compression:"STORE"});if(bytes.length>MAX_ARTIFACT)throw Error("Snapshot exceeds artifact limit");
 return {bytes,filename:"omniverse-snapshot-"+date+".zip",mime:"application/zip",manifest};
}
