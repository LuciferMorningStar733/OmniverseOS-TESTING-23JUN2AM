import {getAuthToken} from "./api";

// One ephemeral user-selected draft. Prompt and token never enter a global
// event or persistent store. The token and receiver identity remain private.
const TTL=12000, REVIEW_TTL=90000;
let pending=null,timer=null,sequence=0;
const listeners=new Set();
const emit=()=>{for(const listener of [...listeners])listener();};
export const subscribePaletteDraft=listener=>{listeners.add(listener);return()=>listeners.delete(listener);};
function current(){
 return !!pending&&pending.scope===getAuthToken()&&Date.now()<pending.view.expiresAt;
}
export function getPaletteDraft(){return current()?pending.view:null;}
export function clearPaletteDraft(targetId){
 if(!pending||targetId!==undefined&&pending.view.targetId!==targetId)return;
 clearTimeout(timer);timer=null;pending=null;emit();
}
export function clearPaletteDraftExcept(targetId){
 if(pending&&pending.view.targetId!==targetId)clearPaletteDraft();
}
export function stagePaletteDraft(text,expectedScope,windows){
 const scope=getAuthToken();
 if(!scope||scope!==expectedScope||typeof text!=="string"||!text.trim()||text.length>5000||!Array.isArray(windows))return null;
 const chats=windows.filter(w=>w?.app==="chat");
 if(chats.length>1||chats.length===1&&(!chats[0].id||typeof chats[0].id!=="string"))return null;
 clearPaletteDraft();
 const id=++sequence;
 const targetId=chats[0]?.id||`chat-palette-${Date.now()}-${id}`;
 pending={scope,owner:null,session:null,view:{id,targetId,text:text.trim(),expiresAt:Date.now()+TTL,bound:false}};
 timer=setTimeout(()=>{if(pending?.view.id===id)clearPaletteDraft();},TTL);
 emit();
 return {id,targetId};
}
export function isPaletteDraftOwned(id,owner){
 return current()&&pending.view.id===id&&pending.owner===owner;
}
export function bindPaletteDraft(id,owner,targetId,sessionId){
 if(!current()||pending.view.id!==id||pending.view.targetId!==targetId||!owner||!sessionId)return false;
 if(pending.owner)return pending.owner===owner&&pending.session===sessionId;
 pending.owner=owner;pending.session=sessionId;
 pending.view={...pending.view,bound:true,expiresAt:Date.now()+REVIEW_TTL};
 clearTimeout(timer);timer=setTimeout(()=>{if(pending?.view.id===id)clearPaletteDraft();},REVIEW_TTL);
 emit();return true;
}
export function discardOwnedPaletteDraft(id,owner){
 if(pending?.view.id===id&&pending.owner===owner)clearPaletteDraft();
}
export function takePaletteDraft(id,owner,targetId,sessionId){
 if(!isPaletteDraftOwned(id,owner)||pending.view.targetId!==targetId||pending.session!==sessionId)return null;
 const text=pending.view.text;clearPaletteDraft();return text;
}
if(typeof window!=="undefined"){
 window.addEventListener("omniverse:auth-changed",()=>clearPaletteDraft());
 window.addEventListener("storage",e=>{if(e.key===null||e.key==="omniverse_token")clearPaletteDraft();});
}
