import {streamSpeak} from "../lib/streamTTS";
import {browserSpeak} from "../lib/browserTTS";
jest.mock("../lib/browserTTS",()=>({browserSpeak:jest.fn()}));
const oldFetch=global.fetch,oldContext=window.AudioContext;
beforeEach(()=>{window.AudioContext=jest.fn(function(){this.state="running";this.close=jest.fn();});global.fetch=jest.fn();});
afterEach(()=>{global.fetch=oldFetch;window.AudioContext=oldContext;});
test("actual stream adapter reports HTTP failure without browser speech",async()=>{
 const onError=jest.fn(),onEnd=jest.fn();global.fetch.mockResolvedValue({ok:false,status:503});streamSpeak("Fixture",{voiceId:"Amy",onError,onEnd});
 await new Promise(resolve=>setTimeout(resolve,0));
 expect(global.fetch).toHaveBeenCalledTimes(1);expect(onError).toHaveBeenCalledTimes(1);expect(onEnd).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();
});
test("actual stream cancellation aborts outstanding fetch and suppresses any late callback",async()=>{
 let finish;global.fetch.mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 const onError=jest.fn(),onEnd=jest.fn(),onStart=jest.fn();
 const cancel=streamSpeak("Fixture",{onEnd,onError,onStart});
 const {signal}=global.fetch.mock.calls[0][1];cancel();expect(signal.aborted).toBe(true);finish({ok:false,status:503});
 await new Promise(resolve=>setTimeout(resolve,0));
 expect(onStart).not.toHaveBeenCalled();expect(onError).not.toHaveBeenCalled();expect(onEnd).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();
});

describe("real StreamElements adapter: bounded chunk stages with synthetic media only",()=>{
 const first="a".repeat(200),second="b".repeat(40),multi=first+" "+second;
 let sources,gains,contexts;
 const mediaResponse=()=>({ok:true,arrayBuffer:()=>Promise.resolve(new ArrayBuffer(16))});
 const flush=async()=>{for(let i=0;i<30;i++)await Promise.resolve();};
 beforeEach(()=>{
  jest.useFakeTimers();sources=[];gains=[];contexts=[];
  window.AudioContext=jest.fn(function(){
   this.state="running";this.close=jest.fn(()=>Promise.resolve());this.resume=jest.fn(()=>Promise.resolve());
   this.destination={};this.decodeAudioData=jest.fn(()=>Promise.resolve({duration:2}));
   this.createGain=jest.fn(()=>{const gain={gain:{value:0},connect:jest.fn(),disconnect:jest.fn()};gains.push(gain);return gain;});
   this.createBufferSource=jest.fn(()=>{const src={playbackRate:{value:1},connect:jest.fn(),start:jest.fn(),stop:jest.fn(),disconnect:jest.fn()};sources.push(src);return src;});contexts.push(this);
  });
  global.fetch.mockResolvedValue(mediaResponse());
 });
 afterEach(()=>{jest.clearAllTimers();jest.useRealTimers();});
 const callbacks=()=>({onStart:jest.fn(),onEnd:jest.fn(),onError:jest.fn()});
 const errorCode=(cb,code)=>{expect(cb.onError).toHaveBeenCalledTimes(1);expect(cb.onError.mock.calls[0][0].code).toBe(code);expect(cb.onEnd).not.toHaveBeenCalled();};
 test("two chunks complete in order with one start/end, exact voice and no cancellation after success",async()=>{
  const cb=callbacks(),stop=streamSpeak(multi,{voiceId:"Amy",rate:.5,volume:.7,...cb});await flush();
  expect(sources).toHaveLength(1);expect(cb.onStart).toHaveBeenCalledTimes(1);expect(sources[0].playbackRate.value).toBe(.5);expect(gains[0].gain.value).toBe(.7);
  expect(new URL(global.fetch.mock.calls[0][0]).searchParams.get("voice")).toBe("Amy");
  expect(new URL(global.fetch.mock.calls[0][0]).searchParams.get("text")).toBe(first);
  sources[0].onended();await flush();expect(sources).toHaveLength(2);
  expect(new URL(global.fetch.mock.calls[1][0]).searchParams.get("text")).toBe(second);
  sources[1].onended();await flush();stop();expect(cb.onEnd).toHaveBeenCalledTimes(1);expect(cb.onStart).toHaveBeenCalledTimes(1);expect(cb.onError).not.toHaveBeenCalled();
  expect(contexts[0].close).toHaveBeenCalledTimes(1);for(let i=0;i<2;i++){expect(sources[i].stop).not.toHaveBeenCalled();expect(sources[i].disconnect).toHaveBeenCalledTimes(1);expect(gains[i].disconnect).toHaveBeenCalledTimes(1);}
  expect(jest.getTimerCount()).toBe(0);expect(browserSpeak).not.toHaveBeenCalled();
 });
 test("later stalled fetch is bounded; earlier spoken chunk is not falsely reported complete",async()=>{
  let release;global.fetch.mockResolvedValueOnce(mediaResponse()).mockImplementationOnce(()=>new Promise(r=>{release=r;}));
  const cb=callbacks();streamSpeak(multi,cb);await flush();sources[0].onended();await flush();
  expect(global.fetch).toHaveBeenCalledTimes(2);const signal=global.fetch.mock.calls[1][1].signal;
  jest.advanceTimersByTime(19999);await flush();expect(cb.onError).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);await flush();errorCode(cb,"STREAM_FETCH_TIMEOUT");expect(signal.aborted).toBe(true);expect(contexts[0].close).toHaveBeenCalledTimes(1);
  const lateBody=jest.fn();release({ok:true,arrayBuffer:lateBody});await flush();expect(lateBody).not.toHaveBeenCalled();expect(sources).toHaveLength(1);expect(cb.onStart).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("first request body stall is included in fetch deadline and late data cannot decode",async()=>{
  let release;global.fetch.mockResolvedValue({ok:true,arrayBuffer:()=>new Promise(r=>{release=r;})});
  const cb=callbacks();streamSpeak("Fixture",cb);await flush();
  jest.advanceTimersByTime(20000);await flush();errorCode(cb,"STREAM_FETCH_TIMEOUT");expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
  release(new ArrayBuffer(16));await flush();expect(contexts[0].decodeAudioData).not.toHaveBeenCalled();expect(sources).toHaveLength(0);expect(cb.onStart).not.toHaveBeenCalled();expect(contexts[0].close).toHaveBeenCalledTimes(1);
 });
 test("later decode timeout stops processing subsequent chunks, suppresses late result",async()=>{
  const cb=callbacks();let release;streamSpeak(multi,cb);contexts[0].decodeAudioData.mockImplementationOnce(()=>Promise.resolve({duration:2})).mockImplementationOnce(()=>new Promise(r=>{release=r;}));
  await flush();sources[0].onended();await flush();expect(contexts[0].decodeAudioData).toHaveBeenCalledTimes(2);
  jest.advanceTimersByTime(10000);await flush();errorCode(cb,"STREAM_DECODE_TIMEOUT");
  release({duration:2});await flush();expect(sources).toHaveLength(1);expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("duration-aware deadline permits 60-second actual chunk at half speed, without total cutoff",async()=>{
  const cb=callbacks();streamSpeak("Fixture",{rate:.5,...cb});contexts[0].decodeAudioData.mockResolvedValue({duration:30});await flush();
  jest.advanceTimersByTime(80999);await flush();expect(cb.onError).not.toHaveBeenCalled();expect(sources[0].stop).not.toHaveBeenCalled();sources[0].onended();await flush();
  expect(cb.onEnd).toHaveBeenCalledTimes(1);expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("missing ended at double speed retires exactly the current source and gain",async()=>{
  const cb=callbacks(),stop=streamSpeak("Fixture",{rate:2,...cb});await flush();
  const late=sources[0].onended;expect(sources[0].playbackRate.value).toBe(2);
  jest.advanceTimersByTime(5999);await flush();expect(cb.onError).not.toHaveBeenCalled();
  jest.advanceTimersByTime(1);await flush();errorCode(cb,"STREAM_PLAYBACK_TIMEOUT");
  expect(sources[0].stop).toHaveBeenCalledTimes(1);expect(sources[0].disconnect).toHaveBeenCalledTimes(1);expect(gains[0].disconnect).toHaveBeenCalledTimes(1);expect(sources[0].onended).toBeNull();expect(contexts[0].close).toHaveBeenCalledTimes(1);
  late();stop();jest.advanceTimersByTime(60000);await flush();expect(cb.onEnd).not.toHaveBeenCalled();expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("explicit abort while playing is silent and stale old callbacks do not affect newer request",async()=>{
  const ctrl=new AbortController(),oldCB=callbacks(),nextCB=callbacks();
  const old=streamSpeak(multi,{signal:ctrl.signal,...oldCB});await flush();const late=sources[0].onended;
  ctrl.abort();await flush();expect(sources[0].stop).toHaveBeenCalledTimes(1);expect(contexts[0].close).toHaveBeenCalledTimes(1);
  streamSpeak("Next fixture",nextCB);await flush();old();late();expect(sources[1].stop).not.toHaveBeenCalled();expect(contexts[1].close).not.toHaveBeenCalled();sources[1].onended();await flush();
  expect(oldCB.onError).not.toHaveBeenCalled();expect(oldCB.onEnd).not.toHaveBeenCalled();expect(nextCB.onEnd).toHaveBeenCalledTimes(1);expect(global.fetch).toHaveBeenCalledTimes(2);expect(jest.getTimerCount()).toBe(0);
 });
 test("resume stall is bounded without dispatching provider request",async()=>{
  const original=window.AudioContext;window.AudioContext=jest.fn(function(){this.state="suspended";this.resume=jest.fn(()=>new Promise(()=>{}));this.close=jest.fn(()=>Promise.resolve());});
  const cb=callbacks();streamSpeak("Fixture",cb);expect(global.fetch).not.toHaveBeenCalled();
  jest.advanceTimersByTime(10000);await flush();errorCode(cb,"STREAM_RESUME_TIMEOUT");expect(window.AudioContext.mock.instances[0].close).toHaveBeenCalledTimes(1);expect(global.fetch).not.toHaveBeenCalled();window.AudioContext=original;
 });
 test("close rejection is handled once even on success; subsequent cancellation no-ops",async()=>{
  const cb=callbacks(),stop=streamSpeak("Fixture",cb);contexts[0].close.mockRejectedValueOnce(new Error("Fixture close rejection"));
  await flush();sources[0].onended();await flush();stop();await flush();
  expect(cb.onEnd).toHaveBeenCalledTimes(1);expect(cb.onError).not.toHaveBeenCalled();expect(contexts[0].close).toHaveBeenCalledTimes(1);
 });
 test("source error rejects rather than calling end; late ended is retired",async()=>{
  const cb=callbacks();streamSpeak("Fixture",cb);await flush();const late=sources[0].onended;sources[0].onerror();await flush();errorCode(cb,"STREAM_PLAYBACK_ERROR");late();
  expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(sources[0].stop).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test.each([0,NaN,Infinity,-1,100000000])("invalid decoded duration %s fails without starting audio",async duration=>{
  const cb=callbacks();streamSpeak("Fixture",cb);contexts[0].decodeAudioData.mockResolvedValue({duration});await flush();
  errorCode(cb,"STREAM_INVALID_AUDIO");expect(sources).toHaveLength(0);expect(cb.onStart).not.toHaveBeenCalled();expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("source start throw closes exactly once, disconnects nodes and never reports successful start",async()=>{
  const cb=callbacks();streamSpeak("Fixture",cb);
  const create=contexts[0].createBufferSource.getMockImplementation();
  contexts[0].createBufferSource.mockImplementation(()=>{const src=create();src.start.mockImplementation(()=>{throw Error("Fixture source start failed");});return src;});
  await flush();expect(cb.onError).toHaveBeenCalledTimes(1);expect(cb.onStart).not.toHaveBeenCalled();expect(cb.onEnd).not.toHaveBeenCalled();
  expect(sources[0].stop).toHaveBeenCalledTimes(1);expect(sources[0].disconnect).toHaveBeenCalledTimes(1);expect(gains[0].disconnect).toHaveBeenCalledTimes(1);expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("cancel stalled decode settles independently of late rejection and swallowed close rejection",async()=>{
  const cb=callbacks();let reject;const stop=streamSpeak("Fixture",cb);
  contexts[0].decodeAudioData.mockImplementation(()=>new Promise((_,r)=>{reject=r;}));contexts[0].close.mockRejectedValueOnce(new Error("Fixture close"));
  await flush();stop();await flush();reject(Error("Fixture late decode"));await flush();
  expect(cb.onStart).not.toHaveBeenCalled();expect(cb.onEnd).not.toHaveBeenCalled();expect(cb.onError).not.toHaveBeenCalled();expect(contexts[0].close).toHaveBeenCalledTimes(1);expect(jest.getTimerCount()).toBe(0);
 });
 test("already aborted or blank input causes no provider call or context allocation",async()=>{
  const ctrl=new AbortController();ctrl.abort();const old=callbacks(),blank=callbacks();
  streamSpeak("Fixture",{signal:ctrl.signal,...old});streamSpeak("   ",blank);jest.runAllTicks();await flush();
  expect(global.fetch).not.toHaveBeenCalled();expect(contexts).toHaveLength(0);expect(old.onEnd).not.toHaveBeenCalled();expect(blank.onEnd).toHaveBeenCalledTimes(1);expect(blank.onStart).not.toHaveBeenCalled();
 });
});
