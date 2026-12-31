import {speakCortex} from "../lib/cortexTTSManager";
import {kokoroSpeak} from "../lib/kokoroTTS";
import {edgeSpeak} from "../lib/edgeTTS";
import {fishSpeak} from "../lib/fishTTS";
import {puterSpeak} from "../lib/puterTTS";
import {streamSpeak,isStreamTTSAvailable} from "../lib/streamTTS";
import {browserSpeak,isBrowserTTSSupported} from "../lib/browserTTS";
jest.mock("../lib/kokoroTTS",()=>({kokoroSpeak:jest.fn()}));
jest.mock("../lib/edgeTTS",()=>({edgeSpeak:jest.fn()}));
jest.mock("../lib/fishTTS",()=>({fishSpeak:jest.fn()}));
jest.mock("../lib/puterTTS",()=>({puterSpeak:jest.fn()}));
jest.mock("../lib/streamTTS",()=>({streamSpeak:jest.fn(),isStreamTTSAvailable:jest.fn(),getStreamVoiceId:()=>"Brian"}));
jest.mock("../lib/browserTTS",()=>({browserSpeak:jest.fn(),isBrowserTTSSupported:jest.fn(),getPreferredVoiceObject:()=>null}));
const adapters={kokoro:kokoroSpeak,edge:edgeSpeak,fish:fishSpeak,stream:streamSpeak,browser:browserSpeak};
beforeEach(()=>{
 for(const f of Object.values(adapters))f.mockImplementation(()=>jest.fn());
 isStreamTTSAvailable.mockReturnValue(true);isBrowserTTSSupported.mockReturnValue(true);
});
test.each(["kokoro","edge","fish","stream","browser"])("%s only dispatches selected adapter; failure never cascades",engine=>{
 const onError=jest.fn(),onStart=jest.fn(),onEnd=jest.fn(),onProviderUsed=jest.fn();
 speakCortex("Fixture speech",{voiceEngine:engine,allowFish:engine==="fish",rate:1.15,volume:.7,pitch:1.2,streamVoiceId:"Amy",preferredVoiceName:"Fixture voice",onError,onStart,onEnd,onProviderUsed});
 const selected=adapters[engine];
 expect(selected).toHaveBeenCalledTimes(1);
 for(const [name,fn] of Object.entries(adapters))if(name!==engine)expect(fn).not.toHaveBeenCalled();
 const opts=selected.mock.calls[0][1];
 expect(opts.volume).toBe(.7);
 if(engine==="kokoro")expect(opts.speed).toBe(1.15);
 if(engine==="edge"){expect(opts.rate).toBe(1.15);expect(opts).not.toHaveProperty("pitch");}
 if(engine==="stream")expect(opts).toMatchObject({voiceId:"Amy",rate:1.15});
 if(engine==="browser")expect(opts).toMatchObject({voice:"Fixture voice",rate:1.15,pitch:1.2});
 expect(onProviderUsed).not.toHaveBeenCalled();
 opts.onError(new Error("fixture"));opts.onError(new Error("late"));opts.onStart();opts.onEnd();
 expect(onError).toHaveBeenCalledTimes(1);expect(onStart).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();
 for(const [name,fn] of Object.entries(adapters))if(name!==engine)expect(fn).not.toHaveBeenCalled();
 expect(puterSpeak).not.toHaveBeenCalled();
});
test("unknown engine, disabled paid route and missing support stop before contacting any service",()=>{
 const onError=jest.fn();
 speakCortex("Fixture",{voiceEngine:"bogus",onError});
 speakCortex("Fixture",{voiceEngine:"fish",onError});
 isBrowserTTSSupported.mockReturnValue(false);speakCortex("Fixture",{voiceEngine:"browser",onError});
 isStreamTTSAvailable.mockReturnValue(false);speakCortex("Fixture",{voiceEngine:"stream",onError});
 expect(onError).toHaveBeenCalledTimes(4);
 for(const fn of Object.values(adapters))expect(fn).not.toHaveBeenCalled();
 expect(puterSpeak).not.toHaveBeenCalled();
});
test("actual start and natural end report once; cancellation and stale generation suppress late events",()=>{
 const onProviderUsed=jest.fn(),onStart=jest.fn(),onEnd=jest.fn(),onError=jest.fn(),generationRef={current:1};
 const r=speakCortex("fixture",{voiceEngine:"edge",generationRef,speechGeneration:1,onProviderUsed,onStart,onEnd,onError});
 const opts=edgeSpeak.mock.calls[0][1],handle=edgeSpeak.mock.results[0].value;
 opts.onStart();opts.onStart();expect(onProviderUsed).toHaveBeenCalledTimes(1);expect(onProviderUsed).toHaveBeenCalledWith("edge");expect(onStart).toHaveBeenCalledTimes(1);
 generationRef.current=2;r.cancel();r.cancel();
 expect(opts.signal.aborted).toBe(true);expect(handle).toHaveBeenCalledTimes(1);
 opts.onEnd();opts.onError();expect(onEnd).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();
 speakCortex("fixture",{voiceEngine:"kokoro",onEnd,onStart});
 const k=kokoroSpeak.mock.calls[0][1];k.onStart();k.onEnd();k.onEnd();expect(onEnd).toHaveBeenCalledTimes(1);
});
test("synchronous adapter failure and throw do not dispatch other routes",()=>{
 const onError=jest.fn();edgeSpeak.mockImplementation((text,opts)=>{opts.onError(Error("failure"));return jest.fn();});
 speakCortex("fixture",{voiceEngine:"edge",onError});kokoroSpeak.mockImplementation(()=>{throw Error("fixture");});
 speakCortex("fixture",{voiceEngine:"kokoro",onError});
 expect(onError).toHaveBeenCalledTimes(2);expect(browserSpeak).not.toHaveBeenCalled();expect(puterSpeak).not.toHaveBeenCalled();expect(fishSpeak).not.toHaveBeenCalled();
});

describe("bounded selected speech startup",()=>{
 beforeEach(()=>jest.useFakeTimers());
 afterEach(()=>{jest.clearAllTimers();jest.useRealTimers();});
 test.each(["kokoro","edge","fish","stream","browser"])("%s startup timeout aborts owned adapter once, suppresses late callbacks",engine=>{
  const onError=jest.fn(),onEnd=jest.fn(),onStart=jest.fn(),onProviderUsed=jest.fn();
  const r=speakCortex("Fixture",{voiceEngine:engine,allowFish:engine==="fish",startupTimeoutMs:1000,onError,onEnd,onStart,onProviderUsed});
  const adapter=adapters[engine],opts=adapter.mock.calls[0][1],handle=adapter.mock.results[0].value;
  jest.advanceTimersByTime(999);expect(onError).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);expect(onError).toHaveBeenCalledTimes(1);expect(onError.mock.calls[0][0].message).toMatch(/did not start within 1 seconds.*no other speech engine/i);
  expect(opts.signal.aborted).toBe(true);expect(handle).toHaveBeenCalledTimes(1);
  opts.onStart();opts.onEnd();opts.onError();r.cancel();jest.advanceTimersByTime(90000);
  expect(onEnd).not.toHaveBeenCalled();expect(onStart).not.toHaveBeenCalled();expect(onProviderUsed).not.toHaveBeenCalled();expect(handle).toHaveBeenCalledTimes(1);
  expect(jest.getTimerCount()).toBe(0);
  for(const [name,fn] of Object.entries(adapters))if(name!==engine)expect(fn).not.toHaveBeenCalled();
 });
 test("real start clears deadline without clipping a long utterance; successful handle is retired",()=>{
  const onError=jest.fn(),onStart=jest.fn(),onEnd=jest.fn();
  const r=speakCortex("Long fixture ".repeat(200),{voiceEngine:"edge",startupTimeoutMs:1000,onError,onStart,onEnd});
  const opts=edgeSpeak.mock.calls[0][1],handle=edgeSpeak.mock.results[0].value;
  jest.advanceTimersByTime(999);opts.onStart();opts.onStart();expect(jest.getTimerCount()).toBe(0);
  jest.advanceTimersByTime(300000);expect(onError).not.toHaveBeenCalled();expect(handle).not.toHaveBeenCalled();
  opts.onEnd();r.cancel();opts.onError();expect(onStart).toHaveBeenCalledTimes(1);expect(onEnd).toHaveBeenCalledTimes(1);expect(handle).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();
 });
 test("stale generation deadline silently retires old request and preserves later owner",()=>{
  const gen={current:1},oldError=jest.fn(),newError=jest.fn(),newEnd=jest.fn();
  speakCortex("Old",{voiceEngine:"browser",generationRef:gen,speechGeneration:1,startupTimeoutMs:1000,onError:oldError});
  const old=browserSpeak.mock.calls[0][1],oldCancel=browserSpeak.mock.results[0].value;
  gen.current=2;speakCortex("New",{voiceEngine:"browser",generationRef:gen,speechGeneration:2,startupTimeoutMs:1000,onError:newError,onEnd:newEnd});
  const newer=browserSpeak.mock.calls[1][1],newCancel=browserSpeak.mock.results[1].value;newer.onStart();
  jest.advanceTimersByTime(1000);expect(old.signal.aborted).toBe(true);expect(oldCancel).toHaveBeenCalledTimes(1);expect(oldError).not.toHaveBeenCalled();
  expect(newer.signal.aborted).toBe(false);expect(newCancel).not.toHaveBeenCalled();newer.onEnd();expect(newEnd).toHaveBeenCalledTimes(1);expect(newError).not.toHaveBeenCalled();
 });
 test("explicit cancellation clears timeout and never reports error or end",()=>{
  const onError=jest.fn(),onEnd=jest.fn(),r=speakCortex("Fixture",{startupTimeoutMs:1000,onError,onEnd});
  const opts=kokoroSpeak.mock.calls[0][1];r.cancel();r.cancel();jest.advanceTimersByTime(90000);opts.onEnd();opts.onError();
  expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
 });
 test("nonempty speech cannot report successful completion before playback begins",()=>{
  const onError=jest.fn(),onEnd=jest.fn();
  speakCortex("Fixture",{voiceEngine:"stream",startupTimeoutMs:1000,onError,onEnd});
  streamSpeak.mock.calls[0][1].onEnd();expect(onError.mock.calls[0][0].message).toMatch(/ended before playback began/);
  expect(onEnd).not.toHaveBeenCalled();expect(streamSpeak.mock.results[0].value).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("synchronous error retires returned handle and synchronous natural end never cancels later",()=>{
  const h=jest.fn(),okHandle=jest.fn(),err=jest.fn(),end=jest.fn();
  edgeSpeak.mockImplementation((_,o)=>{o.onError();return h;});speakCortex("Fixture",{voiceEngine:"edge",onError:err});
  expect(err).toHaveBeenCalledTimes(1);expect(h).toHaveBeenCalledTimes(1);
  browserSpeak.mockImplementation((_,o)=>{o.onStart();o.onEnd();return okHandle;});
  const r=speakCortex("Fixture",{voiceEngine:"browser",onEnd:end});r.cancel();
  expect(end).toHaveBeenCalledTimes(1);expect(okHandle).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
 });
 test("invalid configurable deadline falls back to finite selected default; stripped blank is a no-op",()=>{
  const onError=jest.fn(),onEnd=jest.fn();
  speakCortex("Fixture",{voiceEngine:"browser",startupTimeoutMs:Infinity,onError});
  jest.advanceTimersByTime(14999);expect(onError).not.toHaveBeenCalled();jest.advanceTimersByTime(1);expect(onError.mock.calls[0][0].message).toMatch(/15 seconds/);
  speakCortex("[CMD:fixture]",{onEnd});jest.runAllTicks();expect(onEnd).toHaveBeenCalledTimes(1);expect(kokoroSpeak).not.toHaveBeenCalled();expect(jest.getTimerCount()).toBe(0);
 });
});

test("Stream later stage timeout is reported as incomplete, fixed-message only, never fallback",()=>{
 const onError=jest.fn(),onEnd=jest.fn();
 speakCortex("Fixture",{voiceEngine:"stream",onError,onEnd});
 const opts=streamSpeak.mock.calls[0][1];opts.onStart();opts.onError(Object.assign(new Error("Fixture private raw provider error"),{code:"STREAM_FETCH_TIMEOUT"}));opts.onEnd();
 expect(onError).toHaveBeenCalledTimes(1);expect(onError.mock.calls[0][0].message).toBe("StreamElements audio request timed out. Speech is incomplete. No other speech engine was attempted.");
 expect(onEnd).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();
});
