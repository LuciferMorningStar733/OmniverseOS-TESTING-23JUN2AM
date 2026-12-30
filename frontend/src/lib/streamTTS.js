const SE_URL  = "https://api.streamelements.com/kappa/v2/speech";
const MAX_CHUNK = 200; // chars per API call (conservative for reliability)
const PREF_KEY  = "cortex_stream_voice_id";

// ── Voice catalogue ────────────────────────────────────────────────────────
// These are Amazon Polly Neural voices served free by StreamElements.
export const STREAM_VOICES = [
  { id: "Brian",    label: "Brian",    accent: "British",    gender: "M", note: "Warm, authoritative" },
  { id: "Amy",      label: "Amy",      accent: "British",    gender: "F", note: "Clear, professional" },
  { id: "Emma",     label: "Emma",     accent: "British",    gender: "F", note: "Friendly, natural" },
  { id: "Joanna",   label: "Joanna",   accent: "American",   gender: "F", note: "Confident, smooth" },
  { id: "Matthew",  label: "Matthew",  accent: "American",   gender: "M", note: "Deep, conversational" },
  { id: "Kendra",   label: "Kendra",   accent: "American",   gender: "F", note: "Bright, articulate" },
  { id: "Kimberly", label: "Kimberly", accent: "American",   gender: "F", note: "Warm, approachable" },
  { id: "Salli",    label: "Salli",    accent: "American",   gender: "F", note: "Expressive, clear" },
  { id: "Joey",     label: "Joey",     accent: "American",   gender: "M", note: "Casual, relaxed" },
  { id: "Justin",   label: "Justin",   accent: "American",   gender: "M", note: "Young, energetic" },
  { id: "Russell",  label: "Russell",  accent: "Australian", gender: "M", note: "Laid-back, friendly" },
  { id: "Nicole",   label: "Nicole",   accent: "Australian", gender: "F", note: "Soft, professional" },
];

export const DEFAULT_STREAM_VOICE = "Brian";

export function getStreamVoiceId() {
  try { return localStorage.getItem(PREF_KEY) || DEFAULT_STREAM_VOICE; } catch { return DEFAULT_STREAM_VOICE; }
}
export function saveStreamVoiceId(id) {
  try { localStorage.setItem(PREF_KEY, id); } catch {}
}

// ── Text chunking ──────────────────────────────────────────────────────────
// Split at sentence boundaries so no chunk cuts mid-word/mid-thought.
function splitIntoChunks(text, maxLen = MAX_CHUNK) {
  const clean = text
    .replace(/[*#_`~>|]/g, "")    // strip markdown
    .replace(/\s+/g, " ")
    .trim();

  if (clean.length <= maxLen) return [clean];

  const chunks = [];
  let remaining = clean;

  while (remaining.length > maxLen) {
    const sub = remaining.slice(0, maxLen);

    // Prefer splitting at: . ? ! followed by space, then \n
    let cut = Math.max(
      sub.lastIndexOf(". "),
      sub.lastIndexOf("? "),
      sub.lastIndexOf("! "),
      sub.lastIndexOf(".\n"),
    );

    // Fall back to comma / semicolon
    if (cut < maxLen * 0.35) {
      cut = Math.max(sub.lastIndexOf(", "), sub.lastIndexOf("; "));
    }

    // Hard split if no good boundary
    const splitAt = cut > maxLen * 0.25 ? cut + 1 : maxLen;
    const piece = remaining.slice(0, splitAt).trim();
    if (piece) chunks.push(piece);
    remaining = remaining.slice(splitAt).trim();
  }

  if (remaining) chunks.push(remaining);
  return chunks.filter(Boolean);
}

// ── Support check ──────────────────────────────────────────────────────────
export function isStreamTTSAvailable() {
  return !!(window.AudioContext || window.webkitAudioContext);
}

// ── Core speak function ────────────────────────────────────────────────────
// Bound each stage, not the total conversation. Once playback starts,
// each chunk has a deadline derived from its actual decoded buffer and rate.
export const STREAM_STAGE_TIMEOUT_MS=Object.freeze({resume:10000,fetch:20000,decode:10000});
const cancellationMarker=new Error("Stream speech cancelled");
function stageError(code,message){
  const error=new Error(message);error.code=code;return error;
}
function playbackDeadline(duration,rate){
  const expected=duration/rate*1000;
  const deadline=Math.ceil(expected+Math.max(5000,expected*.35));
  if(!Number.isFinite(duration)||duration<=0||!Number.isFinite(deadline)||deadline>2147000000){
    throw stageError("STREAM_INVALID_AUDIO","StreamElements returned an invalid audio duration");
  }
  return deadline;
}

export function streamSpeak(rawText, {
  voiceId  = null,
  rate     = 1.0,
  volume   = 1.0,
  onStart  = null,
  onEnd    = null,
  onError  = null,
  signal   = null,
} = {}) {
  const selectedVoice = voiceId || getStreamVoiceId();
  const chunks = splitIntoChunks(rawText).filter(Boolean);
  const speed=Number.isFinite(rate)?Math.max(.5,Math.min(2,rate)):1;
  const level=Number.isFinite(volume)?Math.max(0,Math.min(1,volume)):1;
  const controller=new AbortController();
  let outcome=null, audioCtx=null, closeCalled=false, pendingCancel=null, playback=null;
  let started=false;

  const closeContext=()=>{
    if(closeCalled||!audioCtx)return;
    closeCalled=true;
    if(audioCtx.state==="closed")return;
    try{Promise.resolve(audioCtx.close()).catch(()=>{});}catch{}
  };
  const endPlayback=(record,stop)=>{
    if(playback!==record)return;
    playback=null;
    if(record.src){
      record.src.onended=null;record.src.onerror=null;
      if(stop){try{record.src.stop();}catch{}}
      try{record.src.disconnect();}catch{}
    }
    try{record.gain?.disconnect();}catch{}
  };
  const retire=(abort)=>{
    signal?.removeEventListener("abort",cancel);
    if(abort)controller.abort();
    const release=pendingCancel;pendingCancel=null;release?.();
    if(playback)endPlayback(playback,abort);
    closeContext();
  };
  const cancel=()=>{
    if(outcome)return;
    outcome="cancel";retire(true);
  };
  const fail=error=>{
    if(outcome)return;
    outcome="error";retire(true);
    onError?.(error);
  };
  const complete=()=>{
    if(outcome)return;
    outcome="end";retire(false);
    onEnd?.();
  };
  // A timeout or explicit cancellation settles even when the underlying
  // provider/decode promise never settles or resolves much later.
  const bounded=(milliseconds,error,work)=>new Promise((resolve,reject)=>{
    if(outcome){reject(cancellationMarker);return;}
    let settled=false,timer=null;
    const finish=(failed,value)=>{
      if(settled)return;
      settled=true;clearTimeout(timer);
      if(pendingCancel===stopWaiting)pendingCancel=null;
      if(failed)reject(value);else resolve(value);
    };
    const stopWaiting=()=>finish(true,cancellationMarker);
    pendingCancel=stopWaiting;
    timer=setTimeout(()=>finish(true,error),milliseconds);
    try{Promise.resolve(work()).then(value=>finish(false,value),err=>finish(true,err));}
    catch(err){finish(true,err);}
  });
  const ensureActive=()=>{if(outcome)throw cancellationMarker;};

  if(signal?.aborted){cancel();return cancel;}
  signal?.addEventListener("abort",cancel,{once:true});
  (async()=>{
    try{
      if(!chunks.length){queueMicrotask(complete);return;}
      audioCtx=new (window.AudioContext||window.webkitAudioContext)();
      if(outcome){closeContext();return;}
      if(audioCtx.state==="suspended"||audioCtx.state==="interrupted"){
        await bounded(STREAM_STAGE_TIMEOUT_MS.resume,stageError("STREAM_RESUME_TIMEOUT","StreamElements audio context did not resume"),()=>audioCtx.resume());
      }
      ensureActive();
      for(const chunk of chunks){
        ensureActive();
        const url=`${SE_URL}?voice=${encodeURIComponent(selectedVoice)}&text=${encodeURIComponent(chunk)}`;
        const data=await bounded(STREAM_STAGE_TIMEOUT_MS.fetch,stageError("STREAM_FETCH_TIMEOUT","StreamElements audio request timed out"),async()=>{
          const response=await fetch(url,{mode:"cors",signal:controller.signal});
          ensureActive();
          if(!response.ok)throw stageError("STREAM_HTTP_ERROR",`StreamElements HTTP ${response.status}`);
          return response.arrayBuffer();
        });
        ensureActive();
        const audio=await bounded(STREAM_STAGE_TIMEOUT_MS.decode,stageError("STREAM_DECODE_TIMEOUT","StreamElements audio decoding timed out"),()=>audioCtx.decodeAudioData(data));
        ensureActive();
        const deadline=playbackDeadline(audio?.duration,speed);
        await bounded(deadline,stageError("STREAM_PLAYBACK_TIMEOUT","StreamElements chunk playback did not complete"),()=>new Promise((resolve,reject)=>{
          try{
            ensureActive();
            const record={src:null,gain:null};
            playback=record;
            const gain=record.gain=audioCtx.createGain();
            gain.gain.value=level;gain.connect(audioCtx.destination);
            const src=record.src=audioCtx.createBufferSource();
            src.buffer=audio;src.playbackRate.value=speed;src.connect(gain);
            src.onended=()=>{
              if(outcome||playback!==record)return;
              endPlayback(record,false);resolve();
            };
            src.onerror=()=>{
              if(outcome||playback!==record)return;
              endPlayback(record,true);
              reject(stageError("STREAM_PLAYBACK_ERROR","StreamElements audio playback failed"));
            };
            src.start(0);
            if(!started&&!outcome){started=true;onStart?.();}
          }catch(err){reject(err);}
        }));
      }
      ensureActive();complete();
    }catch(err){if(!outcome)fail(err);}
  })();
  return cancel;
}
