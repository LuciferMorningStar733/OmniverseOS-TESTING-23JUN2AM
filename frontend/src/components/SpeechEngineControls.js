import React,{useCallback,useLayoutEffect,useRef,useState} from "react";
import {API,getAuthToken} from "../lib/api";
import {authTransition} from "../lib/browserSession";
import {subscribeVoiceSettings,loadVoiceSettings} from "../lib/voiceSettings";
import {EDGE_VOICES,getEdgeVoiceId,saveEdgeVoiceId,subscribeEdgeVoice} from "../lib/edgeTTS";

const ENDPOINTS=Object.freeze({kokoro:"tts-kokoro",edge:"tts-edge",fish:"tts-fish"});
const supported=engine=>Object.hasOwn(ENDPOINTS,engine);
const UNKNOWN="Configuration status unavailable; speech service has not been verified.";
const UNAVAILABLE="Server reports configuration unavailable. Speech service has not been verified.";
const CONFIGURED="Server reports configuration present; speech and provider availability are unverified.";
const LOADED="Server reports local model loaded; speech playback has not been verified.";
const BUSY="Server reports speech engine busy; speech playback has not been verified.";
const LOAD_FAILED="Server reports a local model load failure.";
export function speechConfigurationLabel(engine,data){
 if(!supported(engine)||!data||typeof data!=="object"||Array.isArray(data)||typeof data.configured!=="boolean")return UNKNOWN;
 const {configured,status}=data;
 if(status==="unavailable"&&(!configured||engine==="fish"))return UNAVAILABLE;
 if(!configured)return UNKNOWN;
 if(engine==="fish")return status==="ready"?CONFIGURED:UNKNOWN;
 if(status==="configured")return CONFIGURED;
 if(status==="busy")return BUSY;
 if(engine==="kokoro"&&status==="loaded")return LOADED;
 if(engine==="kokoro"&&status==="load_failed")return LOAD_FAILED;
 return UNKNOWN;
}
function EdgeVoicePicker(){
 const [voice,setVoice]=useState(getEdgeVoiceId),[error,setError]=useState(false);
 useLayoutEffect(()=>{setVoice(getEdgeVoiceId());return subscribeEdgeVoice(setVoice);},[]);
 return <div className="mb-3 text-xs text-slate-300">
  <label className="flex flex-col gap-1">Edge Neural voice
   <select className="bg-slate-900 border border-slate-600 rounded-lg p-2 text-white" value={voice} onChange={e=>{
    if(saveEdgeVoiceId(e.target.value)){setVoice(getEdgeVoiceId());setError(false);}
    else setError(true);
   }}>{EDGE_VOICES.map(v=>React.createElement("option",{key:v.id,value:v.id},`${v.label} (${v.accent})`))}</select>
  </label>
  <p>Browser-local preference; changing voice does not play audio.</p>
  {error&&<p role="alert">Edge voice preference could not be saved.</p>}
 </div>;
}
export default function SpeechEngineControls({engine}){
 const [status,setStatus]=useState(""),[checking,setChecking]=useState(false),[signedIn,setSignedIn]=useState(()=>!!getAuthToken());
 const pending=useRef(null),mounted=useRef(false);
 const cancel=useCallback(()=>{const owner=pending.current;pending.current=null;if(owner){clearTimeout(owner.timer);owner.ctrl.abort();}},[]);
 useLayoutEffect(()=>{
  mounted.current=true;
  const clear=()=>{cancel();setStatus("");setChecking(false);setSignedIn(!!getAuthToken());};
  const authChanged=e=>{if(authTransition(e))clear();};
  const unsubscribe=subscribeVoiceSettings(next=>{if(next.voiceEngine!==engine)clear();});
  window.addEventListener("omniverse:auth-changed",authChanged);window.addEventListener("storage",authChanged);
  return()=>{mounted.current=false;cancel();unsubscribe();window.removeEventListener("omniverse:auth-changed",authChanged);window.removeEventListener("storage",authChanged);};
 },[engine,cancel]);
 const check=async()=>{
  const token=getAuthToken(),route=supported(engine)?ENDPOINTS[engine]:null;
  if(!mounted.current||!token||!route||pending.current||loadVoiceSettings().voiceEngine!==engine)return;
  const owner={ctrl:new AbortController(),timer:null};
  const current=()=>mounted.current&&pending.current===owner&&getAuthToken()===token&&loadVoiceSettings().voiceEngine===engine;
  const finish=label=>{
   if(!current())return;
   pending.current=null;clearTimeout(owner.timer);owner.ctrl.abort();setStatus(label);setChecking(false);
  };
  pending.current=owner;setChecking(true);setStatus("");
  owner.timer=setTimeout(()=>finish(UNKNOWN),8000);
  try{
   const response=await fetch(`${API}/ai/${route}/status`,{method:"GET",headers:{Authorization:`Bearer ${token}`},signal:owner.ctrl.signal,cache:"no-store",redirect:"error"});
   if(!current())return;
   if(!response.ok){finish(UNKNOWN);return;}
   const data=await response.json();
   finish(speechConfigurationLabel(engine,data));
  }catch{finish(UNKNOWN);}
 };
 return <div className="mb-4 text-xs text-slate-300">
  {engine==="edge"&&<EdgeVoicePicker/>}
  {supported(engine)?<>
   <button type="button" className="neon-btn" disabled={checking||!signedIn} onClick={check}>{checking?"Checking configuration…":"Check selected speech engine"}</button>
   <p className="mt-1">Reads server configuration only. Does not synthesise speech or contact a speech provider.</p>
   {!signedIn&&<p>Sign in to check server configuration.</p>}
   {status&&<p role="status" className="mt-1">{status}</p>}
  </>:<p>No verified server configuration check for this speech engine.</p>}
 </div>;
}
