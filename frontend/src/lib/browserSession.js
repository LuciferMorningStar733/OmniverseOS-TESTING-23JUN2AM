import {getAuthToken} from "./api";

export const BROWSER_HISTORY_LIMIT=50;
export function authTransition(e){
 return e.type==="omniverse:auth-changed"||(e.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));
}
export function webDestination(raw){
 if(typeof raw!=="string"||raw.length>4096||/[\s\\\u0000-\u001f\u007f]/.test(raw)||!/^https?:\/\/[^/]/i.test(raw))return null;
 try{
  const u=new URL(raw);
  if(!["https:","http:"].includes(u.protocol)||!u.hostname||u.username||u.password||/^[^/]*\/\/[^/]*@/.test(raw))return null;
  return u.href.length<=4096?u.href:null;
 }catch{return null;}
}
export function addressDestination(raw){
 if(typeof raw!=="string"||raw.length>4096||/[\u0000-\u001f\u007f]/.test(raw))return null;
 const s=raw.trim();if(!s)return "";
 if(/^https?:\/\//i.test(s))return webDestination(s);
 if(/^[a-z][a-z0-9+.-]*:/i.test(s)||s.startsWith("//")||s.includes("\\")||s.includes("@"))return null;
 if(/^(?:[\w-]+\.)+[\w-]+(?:[/?#]|$)/.test(s)&&!s.includes(" "))return webDestination("https://"+s);
 try{return webDestination("https://www.google.com/search?q="+encodeURIComponent(s));}catch{return null;}
}
export function browserHistory(){return {list:[""],idx:0};}
export function selectDestination(history,url){
 if(history.list[history.idx]===url)return history;
 const list=[...history.list.slice(0,history.idx+1),url].slice(-BROWSER_HISTORY_LIMIT);
 return {list,idx:list.length-1};
}
export function moveDestination(history,direction){
 const idx=history.idx+direction;
 return (direction===-1||direction===1)&&idx>=0&&idx<history.list.length?{list:history.list,idx}:history;
}
// A single session-local review request, not navigation. Cold/lazy mounting
// consumes it once; account transitions discard even an A -> B -> A request.
let pending=null;
function revoke(e){if(authTransition(e))pending=null;}
if(typeof window!=="undefined"){
 window.addEventListener("omniverse:auth-changed",revoke);
 window.addEventListener("storage",revoke);
}
export function requestBrowserDestination(raw){
 const scope=getAuthToken(),url=webDestination(raw);
 if(!scope||!url)return false;
 pending={scope,url,expiresAt:Date.now()+30_000};
 window.dispatchEvent(new Event("cortex:browser-review"));
 return true;
}
export function takeBrowserDestination(scope){
 if(!scope||scope!==getAuthToken()||pending?.scope!==scope)return null;
 const {url,expiresAt}=pending;pending=null;return expiresAt>=Date.now()?url:null;
}
