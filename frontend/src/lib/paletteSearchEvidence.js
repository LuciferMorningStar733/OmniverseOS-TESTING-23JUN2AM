import {api,taskBoardApi,memoryBoardApi,clipboardBoardApi} from "./api";
import {normalizeTaskBoard} from "./taskBoardEvidence";
import {normalizeMemoryBoard} from "./memoryBoardEvidence";
import {normalizeClipboard} from "./clipboardEvidence";

const bounded=(v,max)=>typeof v==="string"&&v.length<=max;
const LIMIT=200;

// Notes' existing authenticated list is bounded by its server route; discard
// unrelated fields and invalid/duplicate entries rather than search them.
function notesBoard(value){
 if(!Array.isArray(value)||value.length>LIMIT)return null;
 const items=[],seen=new Set(),duplicates=new Set();let invalid=0;
 for(const n of value){
  if(!n||!bounded(n.id,200)||!n.id.trim()||!bounded(n.title,500)||!bounded(n.content,100000)){invalid++;continue;}
  if(seen.has(n.id)){duplicates.add(n.id);invalid++;continue;}
  seen.add(n.id);items.push({id:n.id,title:n.title,content:n.content});
 }
 invalid+=duplicates.size;
 return {items:items.filter(n=>!duplicates.has(n.id)),invalid,hasMore:value.length===LIMIT};
}

const sources=[
 ["notes",(scope,signal)=>api.get("/notes",{expectedAuthScope:scope,signal}).then(r=>r.data),notesBoard],
 ["tasks",(scope,signal)=>taskBoardApi.list(scope,signal),normalizeTaskBoard],
 ["memories",(scope,signal)=>memoryBoardApi.list(scope,signal),normalizeMemoryBoard],
 ["clipboard",(scope,signal)=>clipboardBoardApi.list(scope,signal),normalizeClipboard],
];

export async function readPaletteSearch(scope,signal){
 if(!scope||signal.aborted)return null;
 const settled=await Promise.all(sources.map(async ([name,read,normalize])=>{
  try{
   const normalized=normalize(await read(scope,signal));
   return [name,normalized];
  }catch{return [name,null];}
 }));
 if(signal.aborted)return null;
 return Object.fromEntries(settled);
}
