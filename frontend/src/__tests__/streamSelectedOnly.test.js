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
