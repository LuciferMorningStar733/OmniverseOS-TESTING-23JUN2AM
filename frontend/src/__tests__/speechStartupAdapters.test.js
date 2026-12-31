import React from "react";
import {render,fireEvent,screen} from "@testing-library/react";
import {KokoroVoicePicker} from "../components/SpeechEngineControls";
import {speakCortex} from "../lib/cortexTTSManager";
import {browserSpeak,cancelSpeech} from "../lib/browserTTS";
import {kokoroSpeak} from "../lib/kokoroTTS";
import {edgeSpeak} from "../lib/edgeTTS";
import {fishSpeak} from "../lib/fishTTS";

const saved={fetch:global.fetch,Audio:global.Audio,speech:window.speechSynthesis,utterance:window.SpeechSynthesisUtterance,context:window.AudioContext,create:URL.createObjectURL,revoke:URL.revokeObjectURL};
const tick=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
let synth,utterances,players;
beforeEach(()=>{
 jest.useFakeTimers();localStorage.clear();global.fetch=jest.fn();players=[];utterances=[];
 URL.createObjectURL=jest.fn(()=>"blob:fixture");URL.revokeObjectURL=jest.fn();
 global.Audio=jest.fn(function(){this.play=jest.fn(()=>Promise.resolve());this.pause=jest.fn();players.push(this);});
 synth={cancel:jest.fn(),speak:jest.fn(u=>utterances.push(u)),getVoices:jest.fn(()=>[]),speaking:true,pause:jest.fn(),resume:jest.fn()};
 window.speechSynthesis=synth;window.SpeechSynthesisUtterance=jest.fn(function(text){this.text=text;});
 window.AudioContext=jest.fn(function(){this.state="running";this.close=jest.fn(()=>Promise.resolve());});
});
afterEach(()=>{
 cancelSpeech();jest.clearAllTimers();jest.useRealTimers();global.fetch=saved.fetch;global.Audio=saved.Audio;window.speechSynthesis=saved.speech;window.SpeechSynthesisUtterance=saved.utterance;window.AudioContext=saved.context;URL.createObjectURL=saved.create;URL.revokeObjectURL=saved.revoke;localStorage.clear();
});

test.each(["kokoro","edge","fish"])("%s actual adapter aborts stalled body on startup deadline, no late audio or fallback",async engine=>{
 let resolveBody;const blob=jest.fn(()=>new Promise(r=>{resolveBody=r;}));
 global.fetch.mockResolvedValue({ok:true,blob});const onError=jest.fn(),onStart=jest.fn(),onEnd=jest.fn();
 const r=speakCortex("Synthetic fixture",{voiceEngine:engine,allowFish:engine==="fish",startupTimeoutMs:1000,onError,onStart,onEnd});
 await tick();expect(blob).toHaveBeenCalledTimes(1);
 const signal=global.fetch.mock.calls[0][1].signal;expect(signal.aborted).toBe(false);
 jest.advanceTimersByTime(1000);expect(signal.aborted).toBe(true);expect(onError).toHaveBeenCalledTimes(1);
 expect(jest.getTimerCount()).toBe(0);resolveBody({size:250});await tick();
 expect(global.Audio).not.toHaveBeenCalled();expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();expect(global.fetch).toHaveBeenCalledTimes(1);
 r.cancel();expect(onError).toHaveBeenCalledTimes(1);
});

test.each([["kokoro",kokoroSpeak],["edge",edgeSpeak],["fish",fishSpeak]])("%s direct cancel aborts own fetch, clears deadline",async(_,adapter)=>{
 let finish;global.fetch.mockImplementation(()=>new Promise(r=>{finish=r;}));
 const error=jest.fn(),start=jest.fn(),end=jest.fn();const cancel=adapter("Fixture",{onError:error,onStart:start,onEnd:end});
 const signal=global.fetch.mock.calls[0][1].signal;cancel();cancel();expect(signal.aborted).toBe(true);expect(jest.getTimerCount()).toBe(0);
 finish({ok:true,blob:jest.fn()});await tick();expect(global.Audio).not.toHaveBeenCalled();expect(error).not.toHaveBeenCalled();expect(start).not.toHaveBeenCalled();expect(end).not.toHaveBeenCalled();
});

test.each(["kokoro","edge","fish"])("%s actual adapter pending play is stopped and URL revoked exactly once on deadline",async engine=>{
 let playDone;global.Audio.mockImplementation(function(){this.play=jest.fn(()=>new Promise(r=>{playDone=r;}));this.pause=jest.fn();players.push(this);});
 global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
 const onError=jest.fn(),onStart=jest.fn(),onEnd=jest.fn();
 speakCortex("Fixture",{voiceEngine:engine,allowFish:engine==="fish",startupTimeoutMs:1000,onError,onStart,onEnd});await tick();
 expect(players).toHaveLength(1);expect(players[0].play).toHaveBeenCalledTimes(1);
 jest.advanceTimersByTime(1000);expect(players[0].pause).toHaveBeenCalledTimes(1);expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
 expect(players[0].src).toBe("");expect(players[0].onended).toBeNull();expect(onError).toHaveBeenCalledTimes(1);playDone();await tick();
 expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
});

test("actual stream stalled first fetch is aborted; stale result does not play",async()=>{
 let finish;global.fetch.mockImplementation(()=>new Promise(r=>{finish=r;}));const onError=jest.fn(),onStart=jest.fn(),onEnd=jest.fn();
 speakCortex("Fixture",{voiceEngine:"stream",startupTimeoutMs:1000,onError,onStart,onEnd});
 const signal=global.fetch.mock.calls[0][1].signal;const context=window.AudioContext.mock.instances[0];
 jest.advanceTimersByTime(1000);expect(signal.aborted).toBe(true);expect(context.close).toHaveBeenCalledTimes(1);
 finish({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(0))});await tick();
 expect(onError).toHaveBeenCalledTimes(1);expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
});

test("actual browser no start times out and detaches old callbacks; later speech untouched",()=>{
 const onError=jest.fn(),onEnd=jest.fn(),onStart=jest.fn();
 const old=speakCortex("Old",{voiceEngine:"browser",startupTimeoutMs:1000,onError,onEnd,onStart});
 const u=utterances[0],lateStart=u.onstart,lateEnd=u.onend;
 jest.advanceTimersByTime(1000);expect(onError).toHaveBeenCalledTimes(1);expect(u.onstart).toBeNull();expect(u.onend).toBeNull();
 const nextStart=jest.fn(),nextEnd=jest.fn();speakCortex("New",{voiceEngine:"browser",startupTimeoutMs:1000,onStart:nextStart,onEnd:nextEnd});
 const count=synth.cancel.mock.calls.length;
 old.cancel();lateStart();lateEnd();expect(synth.cancel).toHaveBeenCalledTimes(count);expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
 utterances[1].onstart();jest.advanceTimersByTime(120000);utterances[1].onend();
 expect(nextStart).toHaveBeenCalledTimes(1);expect(nextEnd).toHaveBeenCalledTimes(1);
});

test("direct browser replacement owns global cancellation; previous callback cannot end new speech",()=>{
 const onError=jest.fn(),onEnd=jest.fn(),nextEnd=jest.fn();
 const old=browserSpeak("Old",{onError,onEnd});const stale=utterances[0].onend;
 browserSpeak("New",{onEnd:nextEnd});const count=synth.cancel.mock.calls.length;
 expect(onError).toHaveBeenCalledTimes(1);old();stale();expect(synth.cancel).toHaveBeenCalledTimes(count);expect(onEnd).not.toHaveBeenCalled();
 utterances[1].onend();expect(nextEnd).toHaveBeenCalledTimes(1);
});

test("unexpected native interruption is an error, explicit owner cancel is silent",()=>{
 const onError=jest.fn(),onEnd=jest.fn();
 browserSpeak("Fixture",{onError,onEnd});utterances[0].onerror({error:"interrupted"});expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
 const stopped=browserSpeak("Fixture",{onError,onEnd});const stale=utterances[1].onerror;stopped();stale({error:"cancelled"});expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
});

const audioEngines = ["kokoro","edge","fish"];
async function beginHtmlSpeech(engine, duration=240, playbackRate=1) {
  global.Audio.mockImplementation(function(){
    this.currentTime=0;this.duration=duration;this.playbackRate=playbackRate;
    this.play=jest.fn(()=>Promise.resolve());this.pause=jest.fn();players.push(this);
  });
  global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
  const onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn();
  const result=speakCortex("Synthetic response",{voiceEngine:engine,allowFish:engine==="fish",onStart,onEnd,onError});
  await tick();
  expect(onStart).toHaveBeenCalledTimes(1);
  return {audio:players[0],onStart,onEnd,onError,cancel:result.cancel};
}

test.each(audioEngines)("%s supports multi-minute progressing playback and ends only on ended",async engine=>{
  const {audio,onEnd,onError,cancel}=await beginHtmlSpeech(engine,240);
  for(let position=1;position<=240;position++){
    audio.currentTime=position;jest.advanceTimersByTime(1000);
  }
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  const stale=audio.onended;audio.onended();stale();cancel();
  expect(onEnd).toHaveBeenCalledTimes(1);expect(audio.pause).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test.each(audioEngines)("%s stalled audio without end event fails once, no fallback",async engine=>{
  const {audio,onEnd,onError,cancel}=await beginHtmlSpeech(engine);
  audio.currentTime=6;jest.advanceTimersByTime(1000);
  const lateEnd=audio.onended,lateError=audio.onerror;
  jest.advanceTimersByTime(11999);expect(onError).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].message).toMatch(/Speech is incomplete/);
  expect(onEnd).not.toHaveBeenCalled();expect(audio.onended).toBeNull();
  lateEnd();lateError();cancel();
  expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
  expect(global.fetch).toHaveBeenCalledTimes(1);expect(audio.pause).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test.each(audioEngines)("%s unknown duration is not success; real progress and later metadata are supported",async engine=>{
  const {audio,onEnd,onError}=await beginHtmlSpeech(engine,NaN);
  for(let position=1;position<=25;position++){
    audio.currentTime=position;jest.advanceTimersByTime(1000);
  }
  expect(onError).not.toHaveBeenCalled();
  audio.duration=30;audio.playbackRate=2;
  for(let position=27;position<=29;position+=2){
    audio.currentTime=position;jest.advanceTimersByTime(1000);
  }
  audio.currentTime=30;jest.advanceTimersByTime(1000);
  jest.advanceTimersByTime(4999);expect(onEnd).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
});

test.each(audioEngines)("%s infinite duration with no progress terminates without success",async engine=>{
  const {onEnd,onError}=await beginHtmlSpeech(engine,Infinity);
  jest.advanceTimersByTime(12000);expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
  expect(jest.getTimerCount()).toBe(0);
});

test.each([[ "kokoro",kokoroSpeak],["edge",edgeSpeak],["fish",fishSpeak]])("%s direct outer abort after start stops playback and detaches once",async (_,adapter)=>{
  const ctrl=new AbortController(),onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn();
  global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
  const cancel=adapter("Fixture",{signal:ctrl.signal,onStart,onEnd,onError});
  await tick();expect(onStart).toHaveBeenCalledTimes(1);
  const audio=players[0],stale=audio.onended;
  ctrl.abort();cancel();stale();jest.advanceTimersByTime(30000);
  expect(onEnd).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();
  expect(audio.pause).toHaveBeenCalledTimes(1);expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

test.each(audioEngines)("%s playback error before pending play resolution cannot subsequently start",async engine=>{
  let resolvePlay;global.Audio.mockImplementation(function(){
    this.play=jest.fn(()=>new Promise(r=>{resolvePlay=r;}));this.pause=jest.fn();players.push(this);
  });
  global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
  const onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn();
  speakCortex("Fixture",{voiceEngine:engine,allowFish:engine==="fish",onStart,onEnd,onError});await tick();
  const stale=players[0].onerror;stale();resolvePlay();await tick();stale();
  expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();expect(onError).toHaveBeenCalledTimes(1);
  expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test.each(audioEngines)("%s metadata changes alone cannot masquerade as progress",async engine=>{
  const {audio,onError,onEnd}=await beginHtmlSpeech(engine,NaN);
  for(let i=1;i<=12;i++){
    audio.duration=i%2?Infinity:300+i;
    jest.advanceTimersByTime(1000);
  }
  expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();
});

test.each(audioEngines)("%s slow playback remains active while its media clock advances",async engine=>{
  const {audio,onEnd,onError}=await beginHtmlSpeech(engine,10,0.25);
  for(let i=1;i<=40;i++){
    audio.currentTime=i/4;
    jest.advanceTimersByTime(1000);
  }
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  audio.onended();expect(onEnd).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test.each(audioEngines)("%s reentrant cancellation during startup clears completion watcher",async engine=>{
  global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
  const onError=jest.fn(),onEnd=jest.fn();
  let owner;
  owner=speakCortex("Fixture",{voiceEngine:engine,allowFish:engine==="fish",
    onStart:()=>owner.cancel(),onError,onEnd});
  await tick();
  jest.advanceTimersByTime(60000);expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  expect(players[0].pause).toHaveBeenCalledTimes(1);expect(URL.revokeObjectURL).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
});

test("browser objectively inactive after actual start reports incomplete once, never ended",()=>{
  synth.pending=false;synth.paused=false;
  const onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn();
  const owner=speakCortex("Fixture",{voiceEngine:"browser",onStart,onEnd,onError});
  const u=utterances[0],lateEnd=u.onend,lateError=u.onerror;
  u.onstart();u.onstart();expect(onStart).toHaveBeenCalledTimes(1);
  synth.speaking=false;jest.advanceTimersByTime(4999);
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(onError.mock.calls[0][0].message).toMatch(/Speech is incomplete/);
  expect(u.onend).toBeNull();expect(u.onboundary).toBeNull();
  const count=synth.cancel.mock.calls.length;lateEnd();lateError({error:"interrupted"});owner.cancel();
  expect(synth.cancel).toHaveBeenCalledTimes(count);expect(onError).toHaveBeenCalledTimes(1);
  expect(onEnd).not.toHaveBeenCalled();expect(global.fetch).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
});

test("browser delayed genuine end wins within inactive grace",()=>{
  synth.pending=false;synth.paused=false;
  const onError=jest.fn(),onEnd=jest.fn();
  speakCortex("Fixture",{voiceEngine:"browser",onError,onEnd});
  const u=utterances[0];u.onstart();synth.speaking=false;jest.advanceTimersByTime(4000);
  u.onend();jest.advanceTimersByTime(20000);
  expect(onEnd).toHaveBeenCalledTimes(1);expect(onError).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
});

test("browser transient idle, pending, paused and boundary progress do not misreport completion",()=>{
  synth.pending=false;synth.paused=false;
  const onError=jest.fn(),onEnd=jest.fn(),onBoundary=jest.fn();
  browserSpeak("Fixture",{onError,onEnd,onBoundary});const u=utterances[0];u.onstart();
  synth.speaking=false;jest.advanceTimersByTime(3000);
  synth.speaking=true;jest.advanceTimersByTime(1000);
  synth.speaking=false;synth.pending=true;jest.advanceTimersByTime(20000);
  synth.pending=false;synth.paused=true;jest.advanceTimersByTime(20000);
  synth.paused=false;jest.advanceTimersByTime(3000);u.onboundary({charIndex:4});
  jest.advanceTimersByTime(3000);expect(onBoundary).toHaveBeenCalledTimes(1);
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  u.onend();expect(onEnd).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test("browser boundaryless active voice has no artificial duration limit",()=>{
  synth.pending=false;synth.paused=false;
  const onError=jest.fn(),onEnd=jest.fn();speakCortex("Fixture",{voiceEngine:"browser",onError,onEnd});
  utterances[0].onstart();jest.advanceTimersByTime(600000);
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  utterances[0].onend();expect(onEnd).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
});

test("browser missing native pending property is unknown, not evidence of idle",()=>{
  synth.speaking=false;delete synth.pending;
  const onError=jest.fn(),onEnd=jest.fn();const owner=speakCortex("Fixture",{voiceEngine:"browser",onError,onEnd});
  utterances[0].onstart();jest.advanceTimersByTime(60000);
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
  owner.cancel();expect(jest.getTimerCount()).toBe(0);
});

test("browser own abort after start silently retires completion and keepalive",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try {
    synth.pending=false;synth.paused=false;
    const ctrl=new AbortController(),onError=jest.fn(),onEnd=jest.fn();
    const cancel=browserSpeak("Fixture",{signal:ctrl.signal,onError,onEnd});
    utterances[0].onstart();jest.advanceTimersByTime(10000);
    expect(synth.pause).toHaveBeenCalledTimes(1);expect(synth.resume).toHaveBeenCalledTimes(1);
    const stale=utterances[0].onend;ctrl.abort();cancel();stale();
    jest.advanceTimersByTime(60000);
    expect(synth.pause).toHaveBeenCalledTimes(1);expect(onError).not.toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
  } finally {ua.mockRestore();}
});

test("Chrome pause reentrancy cannot resume or cancel a newer utterance",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try {
    synth.pending=false;synth.paused=false;
    const oldError=jest.fn(),nextEnd=jest.fn();
    const old=browserSpeak("Old",{onError:oldError});utterances[0].onstart();
    synth.pause.mockImplementationOnce(()=>{browserSpeak("New",{onEnd:nextEnd});utterances[1].onstart();});
    jest.advanceTimersByTime(10000);
    expect(oldError).toHaveBeenCalledTimes(1);expect(synth.resume).not.toHaveBeenCalled();
    const count=synth.cancel.mock.calls.length;old();
    expect(synth.cancel).toHaveBeenCalledTimes(count);
    utterances[1].onend();expect(nextEnd).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
  } finally {ua.mockRestore();}
});

test("Chrome keepalive skips paused state, retries only when native speaking",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try{
    synth.pending=false;synth.paused=true;
    const onError=jest.fn(),onEnd=jest.fn();
    browserSpeak("Fixture",{onError,onEnd});utterances[0].onstart();jest.advanceTimersByTime(10000);
    expect(synth.pause).not.toHaveBeenCalled();
    synth.paused=false;synth.speaking=false;synth.pending=true;jest.advanceTimersByTime(10000);
    expect(synth.resume).not.toHaveBeenCalled();
    synth.speaking=true;synth.pending=false;jest.advanceTimersByTime(10000);
    expect(synth.pause).toHaveBeenCalledTimes(1);expect(synth.resume).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();utterances[0].onend();
    expect(onEnd).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
  }finally{ua.mockRestore();}
});

test("browser reentrant manager cancel on start clears newly started timers",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try{
    let owner;const onEnd=jest.fn(),onError=jest.fn();
    owner=speakCortex("Fixture",{voiceEngine:"browser",onStart:()=>owner.cancel(),onEnd,onError});
    const u=utterances[0],late=u.onend;u.onstart();late();jest.advanceTimersByTime(60000);
    expect(onEnd).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();
    expect(synth.pause).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
  }finally{ua.mockRestore();}
});

test("Chrome keepalive failure is terminal and does not trigger another engine",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try{
    synth.pending=false;synth.paused=false;synth.pause.mockImplementation(()=>{throw new Error("fixture private error");});
    const onError=jest.fn(),onEnd=jest.fn();
    speakCortex("Fixture",{voiceEngine:"browser",onError,onEnd});utterances[0].onstart();
    jest.advanceTimersByTime(10000);expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0].message).toMatch(/Speech is incomplete/);
    expect(onError.mock.calls[0][0].message).not.toMatch(/private/);
    expect(onEnd).not.toHaveBeenCalled();expect(synth.resume).not.toHaveBeenCalled();
    expect(global.fetch).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
  }finally{ua.mockRestore();}
});

test("actual synchronous browser start/end leaves no delayed watcher",()=>{
  const ua=jest.spyOn(window.navigator,"userAgent","get").mockReturnValue("Chrome");
  try{
    const onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn();
    synth.speak.mockImplementationOnce(u=>{utterances.push(u);u.onstart();u.onend();});
    const owner=speakCortex("Fixture",{voiceEngine:"browser",onStart,onEnd,onError});
    owner.cancel();jest.advanceTimersByTime(60000);
    expect(onStart).toHaveBeenCalledTimes(1);expect(onEnd).toHaveBeenCalledTimes(1);expect(onError).not.toHaveBeenCalled();
    expect(synth.pause).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
  }finally{ua.mockRestore();}
});

test.each([[.75,"-25%"],[.9,"-10%"],[1,"+0%"],[1.15,"+15%"],[1.3,"+30%"]])("selected Edge speed %s forwards provider rate %s; no invented pitch",async(rate,providerRate)=>{
  global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
  localStorage.setItem("cortex_edge_voice_id","en-GB-RyanNeural");
  const owner=speakCortex("Fixture",{voiceEngine:"edge",rate,pitch:1.2});
  await tick();const body=JSON.parse(global.fetch.mock.calls[0][1].body);
  expect(body).toMatchObject({voice:"en-GB-RyanNeural",rate:providerRate});
  expect(body).not.toHaveProperty("pitch");owner.cancel();
  expect(jest.getTimerCount()).toBe(0);
});

test.each([{rate:0},{rate:NaN},{rate:3},{voiceId:"invalid"}])("invalid explicit Edge selection fails without contacting provider: %o",async options=>{
  const onError=jest.fn();edgeSpeak("Fixture",{...options,onError});await tick();
  expect(onError).toHaveBeenCalledTimes(1);expect(global.fetch).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
});

test("Actual shared Kokoro choice remains silent until deliberate selected speech, then forwards exact voice",async()=>{
 global.fetch.mockResolvedValue({ok:true,blob:()=>Promise.resolve({size:250})});
 render(<KokoroVoicePicker/>);fireEvent.click(screen.getByRole("button",{name:"George (British)"}));
 expect(global.fetch).not.toHaveBeenCalled();expect(global.Audio).not.toHaveBeenCalled();
 const owner=speakCortex("Synthetic fixture",{voiceEngine:"kokoro",rate:1.15});
 await tick();expect(global.fetch).toHaveBeenCalledTimes(1);expect(global.fetch.mock.calls[0][0]).toMatch(/\/ai\/tts-kokoro$/);
 expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toMatchObject({text:"Synthetic fixture",voice:"bm_george",speed:1.15});
 owner.cancel();expect(jest.getTimerCount()).toBe(0);
});
