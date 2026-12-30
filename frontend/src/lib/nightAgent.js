/** Return-time workspace check, not an overnight autonomous agent.
 * No cached briefing contents, no automatic third-party provider calls. */
import {api,getAuthToken} from "./api";
const KEY="omniverse_last_seen_user_v2:";
const THRESHOLD=3*60*60*1000;
export function stampLastSeen(userId){
  if(!userId)return;try{localStorage.setItem(KEY+userId,String(Date.now()));}catch{}
}
export function shouldRunNightAgent(userId){
  if(!userId)return false;
  try{
    const stamp=Number(localStorage.getItem(KEY+userId));
    return Number.isFinite(stamp)&&stamp>0&&Date.now()-stamp>=THRESHOLD;
  }catch{return false;}
}
const TYPES={warning:"fa-solid fa-triangle-exclamation",prep:"fa-solid fa-calendar-check",insight:"fa-solid fa-note-sticky",action:"fa-solid fa-list-check"};
export function validateReturnBrief(data){
  if(data?.schema!==1||data.mode!=="on-return-read-only"||!Number.isSafeInteger(data.generatedAt)||typeof data.greeting!=="string"||typeof data.partial!=="boolean"||typeof data.timezone!=="string"||!Array.isArray(data.items)||data.items.length>4||!data.sources||["notes","tasks","events"].some(k=>!["available","capped","unavailable"].includes(data.sources[k])))throw Error("Unconfirmed return-time summary");
  if(data.items.some(x=>!x||!Object.prototype.hasOwnProperty.call(TYPES,x.type)||typeof x.title!=="string"||typeof x.body!=="string"||!["high","normal","low"].includes(x.urgency)))throw Error("Invalid summary item");
  return {...data,items:data.items.map(x=>({...x,icon:TYPES[x.type]}))};
}
export async function runNightAgent({onStatus}={}){
  const scope=getAuthToken();if(!scope)throw Error("Sign in to check your workspace");
  onStatus?.("Checking server records now…");
  let tz="UTC";try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||"UTC";}catch{}
  const {data}=await api.get("/workspace-return-brief",{params:{tz},expectedAuthScope:scope});
  if(scope!==getAuthToken())throw Error("Session changed");
  return validateReturnBrief(data);
}
