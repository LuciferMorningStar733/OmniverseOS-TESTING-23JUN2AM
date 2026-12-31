import {STREAM_VOICES,DEFAULT_STREAM_VOICE} from "./streamTTS";

// Non-secret browser-local preferences. Deliberately do not import the old
// disconnected omniverse_voice_prefs key or the private conversation history.
export const VOICE_SETTINGS_KEY="cortex_voice_settings_v2";
export const VOICE_SETTINGS_EVENT="omniverse:voice-settings-changed";
export const VOICE_ENGINES=["kokoro","edge","fish","stream","browser"];
export const VOICE_RATE_OPTIONS=[.75,.9,1,1.15,1.3];
export const VOICE_VOLUME_OPTIONS=[.5,.7,.85,1];
export const VOICE_PITCH_OPTIONS=[.8,1,1.2];
const TIMEOUTS=["never","5","15","30","60"];
const isBool=v=>typeof v==="boolean";
const enums=values=>v=>values.includes(v);
const validName=v=>v===null||(typeof v==="string"&&v.trim().length>0&&v.length<=200&&!/[\u0000-\u001f\u007f]/.test(v));
const validVoice=enums(STREAM_VOICES.map(v=>v.id));
export const DEFAULT_VOICE_SETTINGS=Object.freeze({
 continuousConversation:true,conversationTimeout:"never",autoResumeListen:true,wakeWordEnabled:false,bargeIn:false,
 voiceFeedback:true,preferredVoiceName:null,rate:1,pitch:1,volume:1,autoSelectBestVoice:true,voiceEngine:"kokoro",streamVoiceId:DEFAULT_STREAM_VOICE,
});
const validators={
 continuousConversation:isBool,conversationTimeout:enums(TIMEOUTS),autoResumeListen:isBool,wakeWordEnabled:isBool,bargeIn:isBool,
 voiceFeedback:isBool,preferredVoiceName:validName,rate:enums(VOICE_RATE_OPTIONS),pitch:enums(VOICE_PITCH_OPTIONS),
 volume:enums(VOICE_VOLUME_OPTIONS),autoSelectBestVoice:isBool,voiceEngine:enums(VOICE_ENGINES),streamVoiceId:validVoice,
};
export function normalizeVoiceSettings(raw){
 const result={...DEFAULT_VOICE_SETTINGS};
 if(!raw||typeof raw!=="object"||Array.isArray(raw))return result;
 for(const key of Object.keys(validators))if(Object.hasOwn(raw,key)&&validators[key](raw[key]))result[key]=raw[key];
 return result;
}
export function loadVoiceSettings(){
 try{return normalizeVoiceSettings(JSON.parse(localStorage.getItem(VOICE_SETTINGS_KEY)||"null"));}
 catch{return {...DEFAULT_VOICE_SETTINGS};}
}
export function commitVoiceSettings(patch){
 if(!patch||typeof patch!=="object"||Array.isArray(patch)||!Object.keys(patch).length||
    Object.keys(patch).some(k=>!Object.hasOwn(validators,k)||!validators[k](patch[k])))return null;
 try{
  const raw=localStorage.getItem(VOICE_SETTINGS_KEY);let decoded=null;
  try{decoded=JSON.parse(raw||"null");}catch{/* explicit valid write can recover malformed preferences */}
  const current=normalizeVoiceSettings(decoded);
  const next={...current,...patch},serialized=JSON.stringify(next);
  localStorage.setItem(VOICE_SETTINGS_KEY,serialized);
  if(localStorage.getItem(VOICE_SETTINGS_KEY)!==serialized)return null;
  // The event carries no private text or user details; consumers read back.
  window.dispatchEvent(new Event(VOICE_SETTINGS_EVENT));return next;
 }catch{return null;}
}
export function subscribeVoiceSettings(listener){
 const sync=e=>{
  if(e.type===VOICE_SETTINGS_EVENT||(e.type==="storage"&&(e.key===VOICE_SETTINGS_KEY||e.key===null)))listener(loadVoiceSettings());
 };
 window.addEventListener(VOICE_SETTINGS_EVENT,sync);window.addEventListener("storage",sync);
 return()=>{window.removeEventListener(VOICE_SETTINGS_EVENT,sync);window.removeEventListener("storage",sync);};
}
export function sharedSpeechPreferences(settings){
 return Object.fromEntries(["voiceEngine","preferredVoiceName","streamVoiceId","rate","pitch","volume","autoSelectBestVoice"].map(key=>[key,settings[key]]));
}
export function voiceRouteDescription(engine){
 if(engine==="browser")return "Only browser speech synthesis; your browser controls voice availability and whether voices use network services.";
 if(engine==="stream")return "Only StreamElements receives spoken text in its speech request; service availability and terms are unverified.";
 if(engine==="fish")return "Only Fish Audio via the backend. This may consume provider credits and requires explicit enablement in this voice session.";
 if(engine==="edge")return "Only Microsoft Edge Neural via the backend; this uses an online speech service. Speed is sent to the provider; pitch stays at its default. Availability and terms are unverified.";
 return "Only the server-routed Kokoro model. Model installation and server availability are not verified.";
}
