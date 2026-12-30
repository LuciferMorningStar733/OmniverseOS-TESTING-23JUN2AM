import {useCallback,useEffect,useRef,useState} from "react";
import {getAuthToken} from "./api";
import {DEFAULT_WALLPAPER,WALLPAPERS} from "./wallpapers";
import {changeWallpaperState,defaultCurated,emptyWallpaperState,readWallpaperState,resolveWallpaper,wallpaperOwnerValid,wallpaperStorageKey} from "./wallpaperWorkspace";

const authTransition=e=>e?.type==="omniverse:auth-changed"||
 (e?.type==="storage"&&(e.key===null||(e.key==="omniverse_token"&&e.oldValue!==e.newValue)));

// The verified owner is supplied only by the normal authenticated user
// response. A cross-tab auth change revokes the binding, even A→B→A.
// Until another authenticated response, only built-in art is available.
export function useWallpaperWorkspace(){
 const identity=useRef(null),serial=useRef(0),alive=useRef(true);
 const [view,setView]=useState(()=>({identity:null,read:{status:"unavailable",state:emptyWallpaperState(defaultCurated())},version:0}));
 const invalidateBinding=useCallback(()=>{serial.current++;identity.current=null;},[]);
 const revoke=useCallback(()=>{
  invalidateBinding();
  setView({identity:null,read:{status:"unavailable",state:emptyWallpaperState(defaultCurated())},version:serial.current});
 },[invalidateBinding]);
 useEffect(()=>{
  alive.current=true;
  // React development StrictMode replays effect setup after cleanup.
  // A revoked binding stays revoked, but curated art remains selectable.
  if(!identity.current)setView(v=>v.version===serial.current?v:{identity:null,read:{status:"unavailable",state:emptyWallpaperState(defaultCurated())},version:serial.current});
  const listener=e=>{
   if(authTransition(e)){revoke();return;}
   const current=identity.current;
   if(current&&e.type==="storage"&&e.key===wallpaperStorageKey(current.owner)&&current.token===getAuthToken()){
    const read=readWallpaperState(current.owner);
    setView(v=>v.identity===current?{...v,read}:v);
   }
  };
  window.addEventListener("omniverse:auth-changed",listener);window.addEventListener("storage",listener);
  return()=>{alive.current=false;invalidateBinding();window.removeEventListener("omniverse:auth-changed",listener);window.removeEventListener("storage",listener);};
 },[revoke,invalidateBinding]);
 const captureIdentity=useCallback(()=>({token:getAuthToken(),version:serial.current}),[]);
 const identityTicketCurrent=useCallback(ticket=>alive.current&&!!ticket?.token&&ticket.token===getAuthToken()&&ticket.version===serial.current,[]);
 const bindIdentity=useCallback((me,ticket)=>{
  if(!identityTicketCurrent(ticket)||!wallpaperOwnerValid(me?.id))return false;
  const next={owner:me.id,token:ticket.token,version:++serial.current};
  identity.current=next;setView({identity:next,read:readWallpaperState(next.owner),version:next.version});return true;
 },[identityTicketCurrent]);
 const binding=view.identity;
 const isCurrent=useCallback(()=>alive.current&&binding===identity.current&&view.version===serial.current&&(!binding||binding.token===getAuthToken()),[binding,view.version]);
 const current=isCurrent(),valid=current&&!!binding;
 const snapshot=current?view.read:{status:"unavailable",state:emptyWallpaperState(DEFAULT_WALLPAPER)};
 const state=snapshot.state;
 const mutate=useCallback(action=>{
  if(!isCurrent())return {ok:false,message:"Account changed. Select the wallpaper again."};
  if(binding){
   const result=changeWallpaperState(binding.owner,action);
   if(result.ok){
    if(!isCurrent())return {ok:false,message:"Account changed; wallpaper change was not confirmed in this session."};
    setView(v=>v.identity===binding?{...v,read:{status:"ready",state:result.state}}:v);return result;
   }
   // Built-in art must still work if browser storage is full/unavailable.
   if(action.kind!=="select"||!WALLPAPERS.some(w=>w.id===action.id))return result;
  }else if(action.kind!=="select"||!WALLPAPERS.some(w=>w.id===action.id)){
   return {ok:false,message:"Account wallpaper storage unavailable. Sign in again to use custom images."};
  }
  if(!isCurrent())return {ok:false,message:"Account changed. Select the wallpaper again."};
  setView(v=>({...v,read:{...v.read,state:{...v.read.state,activeId:action.id}}}));
  return {ok:true,sessionOnly:true,message:"Applied for this session only; storage not confirmed."};
 },[binding,isCurrent]);
 const setWallpaper=useCallback(id=>mutate({kind:"select",id}),[mutate]);
 return {captureIdentity,identityTicketCurrent,bindIdentity,wallpaperRevoke:revoke,wallpaper:state.activeId,wallpaperAsset:resolveWallpaper(state,state.activeId)||WALLPAPERS[0],
  wallpaperState:state,wallpaperStorageReady:valid&&snapshot.status==="ready",wallpaperOwnerReady:valid,wallpaperScopeVersion:`${view.version}:${current?"current":"revoked"}`,
  isWallpaperScopeCurrent:isCurrent,mutateWallpaper:mutate,setWallpaper};
}
