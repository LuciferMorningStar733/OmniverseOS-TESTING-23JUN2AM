import React,{useCallback,useLayoutEffect,useRef,useState} from "react";
import {API,getAuthToken} from "../lib/api";
import {authTransition} from "../lib/browserSession";
import {subscribeVoiceSettings,loadVoiceSettings} from "../lib/voiceSettings";
import {EDGE_VOICES,getEdgeVoiceId,saveEdgeVoiceId,subscribeEdgeVoice} from "../lib/edgeTTS";

import {KOKORO_VOICES,getKokoroVoiceId,saveKokoroVoiceId,subscribeKokoroVoice} from "../lib/kokoroTTS";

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
export function KokoroVoicePicker(){
 const [kokoroVoice,setKokoroVoiceState]=useState(getKokoroVoiceId),[error,setError]=useState(false);
 useLayoutEffect(()=>{setKokoroVoiceState(getKokoroVoiceId());return subscribeKokoroVoice(setKokoroVoiceState);},[]);
 return (
  <div className="mb-4" role="group" aria-label="Kokoro Voice">
    <div className="text-xs text-slate-400 font-mono uppercase tracking-widest mb-2">Kokoro Voice</div>
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      {/* Group by accent */}
      {["American", "British"].map((accent) => {
        const group = KOKORO_VOICES.filter((v) => v.accent === accent);
        return (
          <div key={accent} role="group" aria-label={accent+" voices"}>
            <div style={{
              fontSize: 9, fontFamily: "monospace", color: "rgba(255,255,255,0.25)",
              letterSpacing: "0.1em", textTransform: "uppercase", marginBottom: 4,
            }}>{accent}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
              {group.map((v) => {
                const active = kokoroVoice === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    aria-pressed={active}
                    aria-label={v.label+" ("+v.accent+")"}
                    onClick={() => {
                      if(saveKokoroVoiceId(v.id)){setKokoroVoiceState(getKokoroVoiceId());setError(false);}
                      else setError(true);
                    }}
                    title={v.note}
                    style={{
                      padding: "5px 10px",
                      borderRadius: 7,
                      fontSize: 11.5,
                      fontFamily: "'JetBrains Mono', monospace",
                      border: active
                        ? "1px solid rgba(57,255,20,0.6)"
                        : "1px solid rgba(255,255,255,0.09)",
                      background: active
                        ? "rgba(57,255,20,0.10)"
                        : "rgba(255,255,255,0.04)",
                      color: active ? "#39FF14" : "rgba(255,255,255,0.55)",
                      cursor: "pointer",
                      transition: "all 0.15s ease",
                      display: "flex", alignItems: "center", gap: 5,
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    <span aria-hidden="true" style={{ fontSize: 10, opacity: 0.6 }}>{v.gender === "F" ? "♀" : "♂"}</span>
                    {v.label}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
    <div style={{ fontSize: 10, fontFamily: "monospace", color: "rgba(255,255,255,0.25)", marginTop: 8 }}>
      Browser-local preference. Changing voice does not play audio. Playback requires a configured server model; availability and performance are not verified.
    </div>
    {error&&<p role="alert">Kokoro voice could not be saved.</p>}
  </div>
 );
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
