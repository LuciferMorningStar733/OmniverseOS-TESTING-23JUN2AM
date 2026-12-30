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
