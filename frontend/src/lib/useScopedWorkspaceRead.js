import {useCallback,useEffect,useRef,useState} from "react";
import {getAuthToken} from "./api";

// A single request slot, never carried across accounts. The signal is also
// passed to the API; identity checks protect against late responses even if
// an adapter ignores abort. The token stays in memory, never in a storage key.
export function useScopedWorkspaceRead(read,pollMs=0){
 const [state,setState]=useState(()=>({scope:getAuthToken(),value:null,status:"loading"}));
 const alive=useRef(false),scope=useRef(getAuthToken()),request=useRef(null),scopeSerial=useRef(0);
 const refresh=useCallback(async(force=false)=>{
  const token=getAuthToken();
  if(scope.current!==token){request.current?.abort();request.current=null;scope.current=token;scopeSerial.current++;setState({scope:token,value:null,status:token?"loading":"unavailable"});}
  if(!alive.current)return;
  if(request.current){if(force!==true)return;request.current.abort();request.current=null;}
  if(!token){setState({scope:null,value:null,status:"unavailable"});return;}
  const ctrl=new AbortController();request.current=ctrl;
  setState(old=>({scope:token,value:old.scope===token?old.value:null,status:"loading"}));
  const current=()=>alive.current&&request.current===ctrl&&!ctrl.signal.aborted&&scope.current===token&&getAuthToken()===token;
  try{
   const value=await read(token,ctrl.signal);
   if(current())setState({scope:token,value,status:value==null?"unavailable":"loaded"});
  }catch{if(current())setState({scope:token,value:null,status:"unavailable"});}
  finally{if(request.current===ctrl)request.current=null;}
 },[read]);
 useEffect(()=>{
  alive.current=true;scope.current=getAuthToken();setState({scope:scope.current,value:null,status:"loading"});refresh();
  const auth=()=>{if(scope.current!==getAuthToken())refresh();};
  const timer=pollMs>0?setInterval(refresh,pollMs):null;
  window.addEventListener("omniverse:auth-changed",auth);window.addEventListener("storage",auth);
  return()=>{alive.current=false;request.current?.abort();request.current=null;if(timer!==null)clearInterval(timer);
   window.removeEventListener("omniverse:auth-changed",auth);window.removeEventListener("storage",auth);};
 },[refresh,pollMs]);
 const token=getAuthToken();
 return {...(state.scope===token?state:{scope:token,value:null,status:token?"loading":"unavailable"}),refresh,scopeVersion:scopeSerial.current};
}
