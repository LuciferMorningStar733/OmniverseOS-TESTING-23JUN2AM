import React from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import Settings from "../apps/Settings";
import Voice from "../apps/Voice";
import {api,aiApi,setAuthToken} from "../lib/api";
import {VOICE_SETTINGS_KEY,DEFAULT_VOICE_SETTINGS,normalizeVoiceSettings,loadVoiceSettings,commitVoiceSettings,subscribeVoiceSettings,sharedSpeechPreferences,voiceRouteDescription} from "../lib/voiceSettings";
import {getKokoroVoiceId,saveKokoroVoiceId,subscribeKokoroVoice} from "../lib/kokoroTTS";
import {streamSpeak} from "../lib/streamTTS";
import {browserSpeak,loadVoices,getAvailableVoices,getBestVoice,getPreferredVoiceName,isBrowserTTSSupported} from "../lib/browserTTS";
import {speakCortex} from "../lib/cortexTTSManager";
const mockOpen=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({user:{name:"Fixture",email:"fixture@example.test"},openApp:mockOpen,windows:[],activeId:null,logout:jest.fn()})}));
jest.mock("../context/BrightnessContext",()=>({useBrightnessContext:()=>({brightness:100,setBrightness:jest.fn()})}));
jest.mock("../components/WallpaperStudio",()=>()=>null);
jest.mock("../components/ExportManager",()=>()=>null);
jest.mock("../components/ReminderPanel",()=>()=>null);
jest.mock("../components/LocationSetup",()=>({__esModule:true,default:()=>null,getStoredCity:()=>""}));
jest.mock("../components/BootScreen",()=>({resetBootFlag:jest.fn()}));
jest.mock("../components/OnboardingExperience",()=>({resetOnboarding:jest.fn()}));
jest.mock("../components/VoiceWaveform",()=>()=>null);
jest.mock("../components/CyberOrb",()=>({onClick})=><button onClick={onClick}>Fixture microphone</button>);
jest.mock("../lib/browserTTS",()=>({...jest.requireActual("../lib/browserTTS"),loadVoices:jest.fn().mockResolvedValue([]),getAvailableVoices:jest.fn().mockReturnValue([]),getBestVoice:jest.fn().mockReturnValue(null),getPreferredVoiceName:jest.fn().mockReturnValue(null),browserSpeak:jest.fn(()=>jest.fn()),cancelSpeech:jest.fn(),isBrowserTTSSupported:jest.fn().mockReturnValue(false)}));
jest.mock("../lib/streamTTS",()=>({...jest.requireActual("../lib/streamTTS"),streamSpeak:jest.fn(()=>jest.fn())}));
jest.mock("../lib/cortexTTSManager",()=>({...jest.requireActual("../lib/cortexTTSManager"),speakCortex:jest.fn(()=>({cancel:jest.fn()}))}));
let oldAdapter,adapter;
beforeEach(()=>{
 localStorage.clear();setAuthToken("voice-fixture");
 Object.defineProperty(window,"crypto",{configurable:true,value:require("crypto").webcrypto});
 Element.prototype.scrollTo=jest.fn();
 window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
 oldAdapter=api.defaults.adapter;adapter=jest.fn(async c=>({config:c,status:200,statusText:"OK",headers:{},data:[]}));api.defaults.adapter=adapter;
 mockOpen.mockClear();loadVoices.mockResolvedValue([]);getAvailableVoices.mockReturnValue([]);getBestVoice.mockReturnValue(null);getPreferredVoiceName.mockReturnValue(null);isBrowserTTSSupported.mockReturnValue(false);streamSpeak.mockImplementation(()=>jest.fn());browserSpeak.mockImplementation(()=>jest.fn());speakCortex.mockImplementation(()=>({cancel:jest.fn()}));
});
afterEach(()=>{api.defaults.adapter=oldAdapter;setAuthToken(null);localStorage.clear();jest.useRealTimers();});
test("canonical store normalizes malformed fields and does not import or erase legacy disconnected settings",()=>{
 localStorage.setItem("omniverse_voice_prefs",JSON.stringify({provider:"stream",volume:.5}));
 expect(loadVoiceSettings()).toEqual(DEFAULT_VOICE_SETTINGS);
 const bad=normalizeVoiceSettings({voiceEngine:"nonsense",rate:99,pitch:"1",volume:null,wakeWordEnabled:"true",streamVoiceId:"unknown",secret:"not a setting",preferredVoiceName:"\n"});
 expect(bad).toEqual(DEFAULT_VOICE_SETTINGS);
 expect(commitVoiceSettings({voiceEngine:"edge",rate:1.15,volume:.7})).toMatchObject({voiceEngine:"edge",rate:1.15,volume:.7});
 expect(loadVoiceSettings().voiceEngine).toBe("edge");
 expect(localStorage.getItem("omniverse_voice_prefs")).toBe('{"provider":"stream","volume":0.5}');
 expect(commitVoiceSettings({voiceEngine:"other",rate:.9})).toBeNull();expect(loadVoiceSettings().rate).toBe(1.15);
});
test("same-tab updates and matching storage events are read back; unrelated events and unsubscribe ignored",()=>{
 const listener=jest.fn();const stop=subscribeVoiceSettings(listener);
 expect(commitVoiceSettings({voiceEngine:"stream"}).voiceEngine).toBe("stream");expect(listener).toHaveBeenCalledTimes(1);expect(listener.mock.calls[0][0].voiceEngine).toBe("stream");
 window.dispatchEvent(new StorageEvent("storage",{key:"other"}));expect(listener).toHaveBeenCalledTimes(1);
 localStorage.setItem(VOICE_SETTINGS_KEY,JSON.stringify({volume:.85}));window.dispatchEvent(new StorageEvent("storage",{key:VOICE_SETTINGS_KEY}));expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({volume:.85}));
 stop();commitVoiceSettings({volume:1});expect(listener).toHaveBeenCalledTimes(2);
});
test("failed write does not claim success or emit a settings update",()=>{
 const listener=jest.fn(),stop=subscribeVoiceSettings(listener);
 const set=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("disabled");});
 try{expect(commitVoiceSettings({rate:1.3})).toBeNull();expect(listener).not.toHaveBeenCalled();}finally{set.mockRestore();stop();}
 expect(loadVoiceSettings().rate).toBe(1);
});
test("voice preference synchronization exposes only speech parameters, no remote microphone activation",()=>{
 const full={...DEFAULT_VOICE_SETTINGS,wakeWordEnabled:true,bargeIn:true,voiceEngine:"stream"};
 expect(sharedSpeechPreferences(full)).toMatchObject({voiceEngine:"stream"});expect(sharedSpeechPreferences(full)).not.toHaveProperty("wakeWordEnabled");expect(sharedSpeechPreferences(full)).not.toHaveProperty("bargeIn");
 expect(voiceRouteDescription("kokoro")).toMatch(/Only the server-routed Kokoro/);
 expect(voiceRouteDescription("browser")).toMatch(/network services/);
});
test("Kokoro voice choice is bounded, exact local readback and invalid legacy choice defaults without modifying",()=>{
 localStorage.setItem("cortex_kokoro_voice_id","unknown");expect(getKokoroVoiceId()).toBe("af_heart");expect(localStorage.getItem("cortex_kokoro_voice_id")).toBe("unknown");
 expect(saveKokoroVoiceId("unknown")).toBe(false);expect(saveKokoroVoiceId("bm_george")).toBe(true);expect(getKokoroVoiceId()).toBe("bm_george");
});
test("Settings actual controls update the canonical runtime store without playing speech",()=>{
 render(<Settings/>);const panel=within(screen.getByTestId("settings-app"));
 fireEvent.click(panel.getByRole("button",{name:/Edge Neural/}));fireEvent.click(panel.getByRole("button",{name:"1.15×"}));fireEvent.click(panel.getByRole("button",{name:"70%"}));
 expect(loadVoiceSettings()).toMatchObject({voiceEngine:"edge",rate:1.15,volume:.7});
 expect(panel.getByRole("button",{name:/Edge Neural/})).toHaveAttribute("aria-pressed","true");
 expect(speakCortex).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();expect(streamSpeak).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
});
test("Voice actual Neural Engine receives Settings updates, selection and speed changes do not speak",async()=>{
 await act(async()=>{render(<><Settings/><Voice/></>);});
 const voice=within(screen.getByTestId("voice-app")),settings=within(screen.getByTestId("settings-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(settings.getByRole("button",{name:/Edge Neural/}));expect(voice.getByRole("button",{name:/Edge Neural/})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(settings.getByRole("button",{name:"85%"}));expect(voice.getByRole("button",{name:"85%"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(voice.getByRole("button",{name:"1.3×"}));expect(settings.getByRole("button",{name:"1.3×"})).toHaveAttribute("aria-pressed","true");
 expect(speakCortex).not.toHaveBeenCalled();expect(streamSpeak).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();
 expect(adapter).not.toHaveBeenCalled();
});
test("explicit stream gallery names match route; only a preview click invokes the selected manager with chosen stream voice",async()=>{
 commitVoiceSettings({voiceEngine:"stream",rate:.9,volume:.7});
 await act(async()=>{render(<Voice/>);});const voice=within(screen.getByTestId("voice-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));expect(voice.getByText("StreamElements Voice Selection")).toBeInTheDocument();
 expect(voice.queryByText("Fish Audio Human Voice")).not.toBeInTheDocument();const tryButtons=voice.getAllByRole("button",{name:"Try"});
 expect(speakCortex).not.toHaveBeenCalled();fireEvent.click(tryButtons[0]);expect(speakCortex).toHaveBeenCalledTimes(1);expect(speakCortex.mock.calls[0][1]).toMatchObject({voiceEngine:"stream",streamVoiceId:"Brian",rate:.9,volume:.7});expect(streamSpeak).not.toHaveBeenCalled();
});
test("Voice actual preview separate button uses explicitly selected engine, mock only",async()=>{
 jest.useFakeTimers();
 commitVoiceSettings({voiceEngine:"edge",rate:1.15,volume:.85});
 await act(async()=>{render(<Voice/>);});const voice=within(screen.getByTestId("voice-app"));fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(voice.getByRole("button",{name:"Preview selected speech preference"}));
 act(()=>jest.advanceTimersByTime(250));expect(speakCortex).toHaveBeenCalledTimes(1);expect(speakCortex.mock.calls[0][1]).toMatchObject({voiceEngine:"edge",rate:1.15,volume:.85});
});
test("malformed canonical JSON recovers only after valid explicit update; silent write failure has no event",()=>{
 localStorage.setItem(VOICE_SETTINGS_KEY,"{broken");
 expect(loadVoiceSettings()).toEqual(DEFAULT_VOICE_SETTINGS);
 expect(localStorage.getItem(VOICE_SETTINGS_KEY)).toBe("{broken");
 expect(commitVoiceSettings({voiceEngine:"browser"})).toMatchObject({voiceEngine:"browser"});
 const listener=jest.fn(),stop=subscribeVoiceSettings(listener),spy=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{});
 try{expect(commitVoiceSettings({voiceEngine:"edge"})).toBeNull();expect(listener).not.toHaveBeenCalled();expect(loadVoiceSettings().voiceEngine).toBe("browser");}finally{spy.mockRestore();stop();}
});
test("mounted Voice does not enable microphone because another surface writes a wake preference",async()=>{
 const original=window.SpeechRecognition,recognition=jest.fn();window.SpeechRecognition=recognition;
 try{
  await act(async()=>{render(<Voice/>);});const voice=within(screen.getByTestId("voice-app"));
  fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
  act(()=>{commitVoiceSettings({wakeWordEnabled:true,bargeIn:true,voiceEngine:"edge"});});
  fireEvent.click(voice.getByRole("button",{name:"85%"}));
  expect(voice.getByRole("button",{name:/Edge Neural/})).toHaveAttribute("aria-pressed","true");
  expect(recognition).not.toHaveBeenCalled();
 }finally{window.SpeechRecognition=original;}
});

function installRecognition(){
 const old=window.SpeechRecognition,instances=[];
 window.SpeechRecognition=jest.fn(function(){this.start=jest.fn();this.stop=jest.fn();this.abort=jest.fn();instances.push(this);});
 return {instances,restore:()=>{window.SpeechRecognition=old;}};
}
function utter(r,text){const result=[{transcript:text,confidence:1}];result.isFinal=true;r.onresult({resultIndex:0,results:[result]});}
test("voice session ignores legacy history, greeting and persisted microphone activation; logout leaves records untouched",async()=>{
 const fake=installRecognition();
 const legacy=JSON.stringify([{role:"user",content:"Fixture old log"}]);
 localStorage.setItem("cortex_voice_history",legacy);localStorage.setItem("cortex_user",JSON.stringify({name:"Fixture old name"}));commitVoiceSettings({wakeWordEnabled:true,bargeIn:true});
 try{
  await act(async()=>render(<Voice/>));
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  expect(screen.queryByText("Fixture old log")).not.toBeInTheDocument();
  expect(screen.queryByText(/Fixture old name/)).not.toBeInTheDocument();
  expect(adapter).not.toHaveBeenCalled();expect(fake.instances).toHaveLength(0);
  act(()=>setAuthToken(null));expect(screen.getByText("Sign in to open a voice session.")).toBeInTheDocument();
  expect(localStorage.getItem("cortex_voice_history")).toBe(legacy);
 }finally{fake.restore();}
});
test("unique session history is local to active voice window and cleared on identity change",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async (data,delta)=>{delta("Fixture response");});
 localStorage.setItem("cortex_user_location",JSON.stringify({city:"Fixture legacy city"}));
 commitVoiceSettings({voiceFeedback:false,autoResumeListen:false});
 try{
  await act(async()=>render(<Voice/>));
  fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));expect(fake.instances).toHaveLength(1);
  act(()=>utter(fake.instances[0],"tell me a story"));
  await act(async()=>{await fake.instances[0].onend();});
  expect(stream).toHaveBeenCalledTimes(1);
  const [data,,,,,,,scope]=stream.mock.calls[0];expect(data.session_id).toMatch(/^voice-[0-9a-f]{32}$/);expect(data.history).toEqual([]);expect(data.system).not.toContain("Fixture legacy city");expect(scope).toBe("voice-fixture");
  fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));expect(screen.getByText("Fixture response")).toBeInTheDocument();
  expect(localStorage.getItem("cortex_voice_history")).toBeNull();expect(adapter).not.toHaveBeenCalled();
  act(()=>setAuthToken("fixture-B"));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));expect(screen.queryByText("Fixture response")).not.toBeInTheDocument();
  act(()=>setAuthToken("voice-fixture"));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));expect(screen.queryByText("Fixture response")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"CORTEX"}));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  act(()=>utter(fake.instances[1],"tell me a story"));
  await act(async()=>{await fake.instances[1].onend();});
  expect(stream.mock.calls[1][0].session_id).not.toBe(data.session_id);
 }finally{stream.mockRestore();fake.restore();}
});
test("pending recognition and stream are retired, late callbacks do not revive the old session",async()=>{
 const fake=installRecognition();let finish;
 const stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation((data,delta)=>new Promise(resolve=>{finish=()=>{delta("Fixture delayed response");resolve();};}));
 commitVoiceSettings({voiceFeedback:false});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0],oldResult=r.onresult,oldEnd=r.onend;
  act(()=>utter(r,"tell me a story"));
  let pending;await act(async()=>{pending=oldEnd();await Promise.resolve();});
  expect(stream).toHaveBeenCalledTimes(1);const signal=stream.mock.calls[0][3];
  await act(async()=>{setAuthToken("fixture-B");setAuthToken("voice-fixture");});expect(signal.aborted).toBe(true);
  await act(async()=>{finish();await pending;await oldEnd();oldResult({resultIndex:0,results:[]});});
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  expect(screen.queryByText("Fixture delayed response")).not.toBeInTheDocument();expect(stream).toHaveBeenCalledTimes(1);
  expect(speakCortex).not.toHaveBeenCalled();
 }finally{stream.mockRestore();fake.restore();}
});
test("active microphone is aborted on account change and cannot submit a retired recording",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient");
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0],oldEnd=r.onend;
  act(()=>utter(r,"tell me a story"));
  act(()=>setAuthToken("fixture-B"));
  expect(r.abort).toHaveBeenCalled();await act(async()=>{await oldEnd();});expect(stream).not.toHaveBeenCalled();
 }finally{stream.mockRestore();fake.restore();}
});
test("scoped streaming refuses a changed session before any transport attempt",async()=>{
 const old=global.fetch;global.fetch=jest.fn();
 try{
  await expect(aiApi.chatStreamResilient({message:"fixture"},jest.fn(),null,new AbortController().signal,undefined,undefined,undefined,"old-fixture")).rejects.toMatchObject({name:"AbortError"});
  expect(global.fetch).not.toHaveBeenCalled();
 }finally{global.fetch=old;}
});
test("scoped streaming uses the original session and aborts before fallback after cancellation",async()=>{
 const old=global.fetch,ctrl=new AbortController();
 global.fetch=jest.fn(async()=>{ctrl.abort();return {ok:false,status:503};});
 try{
  await expect(aiApi.chatStreamResilient({message:"fixture",model:"gemini-2.5-flash"},jest.fn(),null,ctrl.signal,undefined,undefined,undefined,"voice-fixture")).rejects.toMatchObject({name:"AbortError"});
  expect(global.fetch).toHaveBeenCalledTimes(1);expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer voice-fixture");
 }finally{global.fetch=old;}
});

test("Fish Audio credit permission is session-only, never inferred from a saved provider",async()=>{
 jest.useFakeTimers();
 commitVoiceSettings({voiceEngine:"fish"});
 await act(async()=>render(<Voice/>));
 fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 const preview=()=>screen.getByRole("button",{name:"Preview selected speech preference"});
 // The manager blocks actual dispatch even if a Fish preference is saved.
 speakCortex.mockImplementation((text,opts)=>{opts.onError(new Error("Fixture unavailable"));return {cancel:jest.fn()};});
 fireEvent.click(preview());act(()=>jest.advanceTimersByTime(250));
 expect(speakCortex.mock.calls[0][1]).toMatchObject({voiceEngine:"fish",allowFish:false});
 expect(browserSpeak).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:/Enable Fish Audio for this session/}));
 fireEvent.click(preview());act(()=>jest.advanceTimersByTime(250));
 expect(speakCortex.mock.calls[1][1]).toMatchObject({voiceEngine:"fish",allowFish:true});
 await act(async()=>{setAuthToken("fixture-B");setAuthToken("voice-fixture");});
 fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 expect(screen.getByRole("button",{name:/Enable Fish Audio for this session/})).toHaveAttribute("aria-pressed","false");
 fireEvent.click(preview());act(()=>jest.advanceTimersByTime(250));
 expect(speakCortex.mock.calls[2][1]).toMatchObject({voiceEngine:"fish",allowFish:false});
});
test("failed selected engine preview does not invoke browser fallback",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"edge"});
 isBrowserTTSSupported.mockReturnValue(true);
 speakCortex.mockImplementation((text,opts)=>{opts.onError(new Error("Fixture unavailable"));return {cancel:jest.fn()};});
 await act(async()=>render(<Voice/>));
 fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));fireEvent.click(screen.getByRole("button",{name:"Preview selected speech preference"}));act(()=>jest.advanceTimersByTime(250));
 expect(speakCortex).toHaveBeenCalledTimes(1);expect(browserSpeak).not.toHaveBeenCalled();expect(streamSpeak).not.toHaveBeenCalled();
});

test("Stop retains recognizer ownership until final onend; repeated stop cannot submit twice",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async (data,delta)=>delta("Fixture answer"));
 commitVoiceSettings({voiceFeedback:false,autoResumeListen:false});
 try{
  await act(async()=>render(<Voice/>));const mic=screen.getByRole("button",{name:"Fixture microphone"});
  fireEvent.click(mic);const r=fake.instances[0],end=r.onend;
  act(()=>utter(r,"tell me a story"));fireEvent.click(mic);fireEvent.click(mic);
  expect(r.stop).toHaveBeenCalledTimes(1);expect(fake.instances).toHaveLength(1);
  await act(async()=>{await end();await end();});
  expect(stream).toHaveBeenCalledTimes(1);expect(stream.mock.calls[0][0].message).toBe("tell me a story");
 }finally{stream.mockRestore();fake.restore();}
});

test("Clear while listening discards stale final result and pending retry",async()=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0],end=r.onend,result=r.onresult;
  act(()=>utter(r,"tell me a story"));
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  fireEvent.click(screen.getByRole("button",{name:"Clear"}));
  expect(r.abort).toHaveBeenCalledTimes(1);
  await act(async()=>{result({resultIndex:0,results:[]});await end();jest.advanceTimersByTime(2000);});
  expect(stream).not.toHaveBeenCalled();expect(fake.instances).toHaveLength(1);
 }finally{stream.mockRestore();fake.restore();}
});

test("Cancel during pending OS action prevents an AI follow-up after action resolves",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 const actions=require("../lib/cortexActions");
 let finish;const parse=jest.spyOn(actions,"parseActions").mockReturnValue([{type:"open_app",appId:"notes"}]);
 const exec=jest.spyOn(actions,"executeActions").mockImplementation(()=>new Promise(resolve=>{finish=resolve;}));
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0];act(()=>utter(r,"open notes"));
  let pending;await act(async()=>{pending=r.onend();await Promise.resolve();});
  expect(exec).toHaveBeenCalledTimes(1);fireEvent.click(screen.getByRole("button",{name:"CANCEL"}));
  await act(async()=>{finish([]);await pending;});
  expect(stream).not.toHaveBeenCalled();
 }finally{exec.mockRestore();parse.mockRestore();stream.mockRestore();fake.restore();}
});

test("Clearing after speech completion prevents scheduled auto-resume recognition",async()=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture answer"));
 let speech;
 speakCortex.mockImplementation((text,opts)=>{speech=opts;return {cancel:jest.fn()};});
 commitVoiceSettings({voiceFeedback:true,autoResumeListen:true,continuousConversation:true});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0];act(()=>utter(r,"tell me a story"));await act(async()=>{await r.onend();});
  act(()=>{speech.onStart();speech.onEnd();});
  fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));
  fireEvent.click(screen.getByRole("button",{name:"Clear"}));
  act(()=>jest.advanceTimersByTime(1600));
  expect(fake.instances).toHaveLength(1);
 }finally{stream.mockRestore();fake.restore();}
});

test("STT debug diagnostic contains no raw or corrected utterance",()=>{
 const log=jest.spyOn(console,"debug").mockImplementation(()=>{});
 try{
  const {normalizeTranscript}=require("../lib/speechCorrection");
  normalizeTranscript("fixture private mike volume test");
  expect(log).toHaveBeenCalledWith(expect.stringContaining("confidence="));
  expect(log.mock.calls.flat().join(" ")).not.toMatch(/fixture private|mike volume|mic volume/i);
 }finally{log.mockRestore();}
});

test("Clear invalidates a pending recognition language retry and ignores stale end",async()=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0],end=r.onend;act(()=>utter(r,"tell me a story"));
  act(()=>r.onerror({error:"language-not-supported"}));
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  fireEvent.click(screen.getByRole("button",{name:"Clear"}));
  await act(async()=>{await end();jest.advanceTimersByTime(1000);});
  expect(fake.instances).toHaveLength(1);expect(stream).not.toHaveBeenCalled();
 }finally{stream.mockRestore();fake.restore();}
});
test("Cancel during response stream aborts current signal; old completion cannot overwrite next turn",async()=>{
 const fake=installRecognition();let resolveOld;
 const stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementationOnce((data,delta)=>new Promise(resolve=>{resolveOld=()=>{delta("Fixture obsolete");resolve();};})).mockImplementationOnce(async(data,delta)=>{delta("Fixture current");});
 commitVoiceSettings({voiceFeedback:false});
 try{
  await act(async()=>render(<Voice/>));const mic=screen.getByRole("button",{name:"Fixture microphone"});fireEvent.click(mic);
  const r=fake.instances[0];act(()=>utter(r,"tell me a story"));
  let pending;await act(async()=>{pending=r.onend();await Promise.resolve();});
  const signal=stream.mock.calls[0][3];fireEvent.click(screen.getByRole("button",{name:"CANCEL"}));expect(signal.aborted).toBe(true);
  fireEvent.click(mic);act(()=>utter(fake.instances[1],"tell me a different story"));await act(async()=>{await fake.instances[1].onend();});
  await act(async()=>{resolveOld();await pending;});
  fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));
  expect(screen.getByText("Fixture current")).toBeInTheDocument();expect(screen.queryByText("Fixture obsolete")).not.toBeInTheDocument();
  expect(stream).toHaveBeenCalledTimes(2);
 }finally{stream.mockRestore();fake.restore();}
});

function savedVoiceMemory(config,overrides={}){
 const fields=JSON.parse(config.data);
 return {config,status:200,statusText:"OK",headers:{},data:{...fields,id:"fixture-memory",created_at:null,updated_at:null,last_used:null,use_count:0,indexing:"keyword_only",...overrides}};
}
async function openFixtureVoiceLog(fake,text="tell me a story"){
 await act(async()=>render(<Voice/>));
 fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
 const r=fake.instances[0];act(()=>utter(r,text));await act(async()=>{await r.onend();});
 fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));
}
test("Voice never automatically reads or saves memories; manual edited draft creates exactly one scoped keyword-only record",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture response"));
 commitVoiceSettings({voiceFeedback:false});
 try{
  await openFixtureVoiceLog(fake);
  expect(adapter).not.toHaveBeenCalled();expect(screen.getAllByRole("button",{name:"Prepare memory"})).toHaveLength(1);
  fireEvent.click(screen.getByRole("button",{name:"Prepare memory"}));
  expect(adapter).not.toHaveBeenCalled();expect(screen.getByRole("textbox",{name:"Memory text"})).toHaveValue("tell me a story");
  fireEvent.change(screen.getByRole("textbox",{name:"Memory text"}),{target:{value:"Fixture selected preference"}});
  fireEvent.change(screen.getByRole("textbox",{name:"Memory title"}),{target:{value:"Fixture title"}});
  fireEvent.change(screen.getByRole("combobox",{name:"Memory category"}),{target:{value:"Preferences"}});
  let finish;adapter.mockImplementation(config=>new Promise(resolve=>{finish=()=>resolve(savedVoiceMemory(config));}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Save memory"}));await Promise.resolve();});
  expect(screen.getByRole("button",{name:"Saving…"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Saving…"}));
  expect(adapter).toHaveBeenCalledTimes(1);
  const c=adapter.mock.calls[0][0],fields=JSON.parse(c.data);
  expect(c.url).toBe("/memories/board");expect(c.method).toBe("post");expect(c.headers.Authorization).toBe("Bearer voice-fixture");
  expect(fields).toEqual({title:"Fixture title",content:"Fixture selected preference",category:"Preferences",importance_score:.5,pinned:false,never_forget:false,operation_id:expect.any(String)});
  await act(async()=>{finish();});expect(screen.getByText(/Memory saved and confirmed/)).toBeInTheDocument();
  expect(screen.queryByRole("region",{name:"Review voice memory"})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Clear"}));expect(adapter).toHaveBeenCalledTimes(1);
 }finally{stream.mockRestore();fake.restore();}
});
test("Voice draft cancel sends nothing; retries an unconfirmed receipt with unchanged operation and fields",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture response"));
 commitVoiceSettings({voiceFeedback:false});
 try{
  await openFixtureVoiceLog(fake);
  fireEvent.click(screen.getByRole("button",{name:"Prepare memory"}));fireEvent.click(screen.getByRole("button",{name:"Discard memory draft"}));
  expect(adapter).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Prepare memory"}));
  adapter.mockImplementationOnce(async c=>savedVoiceMemory(c,{operation_id:"wrong-fixture"})).mockImplementationOnce(async c=>savedVoiceMemory(c));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Save memory"}));});
  expect(screen.getByText(/Save not confirmed/)).toBeInTheDocument();expect(screen.getByRole("textbox",{name:"Memory text"})).toBeDisabled();
  expect(screen.getByRole("button",{name:"Discard memory draft"})).toBeDisabled();
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Retry exact memory save"}));});
  expect(adapter).toHaveBeenCalledTimes(2);expect(adapter.mock.calls[0][0].data).toBe(adapter.mock.calls[1][0].data);
  expect(screen.getByText(/Memory saved and confirmed/)).toBeInTheDocument();
 }finally{stream.mockRestore();fake.restore();}
});
test("Voice memory save account retirement aborts request, destroys draft and ignores late receipt",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture response"));
 commitVoiceSettings({voiceFeedback:false});
 try{
  await openFixtureVoiceLog(fake);fireEvent.click(screen.getByRole("button",{name:"Prepare memory"}));
  let finish;adapter.mockImplementation(c=>new Promise(resolve=>{finish=()=>resolve(savedVoiceMemory(c));}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Save memory"}));await Promise.resolve();});
  const c=adapter.mock.calls[0][0];expect(c.signal.aborted).toBe(false);
  await act(async()=>{setAuthToken("fixture-B");setAuthToken("voice-fixture");});
  expect(c.signal.aborted).toBe(true);
  await act(async()=>{finish();});
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  expect(screen.queryByText(/Memory saved and confirmed/)).not.toBeInTheDocument();expect(screen.queryByRole("textbox",{name:"Memory text"})).not.toBeInTheDocument();expect(adapter).toHaveBeenCalledTimes(1);
 }finally{stream.mockRestore();fake.restore();}
});
test("Voice memory oversize content is not silently truncated or persisted",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture response"));
 commitVoiceSettings({voiceFeedback:false});
 try{
  await openFixtureVoiceLog(fake,"fixture ".repeat(580));
  fireEvent.click(screen.getByRole("button",{name:"Prepare memory"}));
  expect(screen.getByText(/exceeds the 4,000-character memory limit/)).toBeInTheDocument();
  expect(screen.queryByRole("textbox",{name:"Memory text"})).not.toBeInTheDocument();expect(adapter).not.toHaveBeenCalled();
 }finally{stream.mockRestore();fake.restore();}
});

const contextMemory=(id,title,content,extra={})=>({id,title,content,category:"Other",importance_score:.5,pinned:false,never_forget:false,created_at:null,updated_at:null,last_used:null,use_count:0,indexing:"keyword_only",...extra});
const contextBoard=items=>({schema:1,limit:200,has_more:false,invalid_count:0,items});

test("Voice reads memory only on explicit picker and sends only selected visible fields in one proven capture",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture answer"));
 commitVoiceSettings({voiceFeedback:false,autoResumeListen:false});
 const a=contextMemory("fixture-1","Fixture selection","Fixture context alpha",{secret:"not selected",vector:[1,2],user_id:"not sent"});
 const b=contextMemory("fixture-2","Fixture not selected","Fixture context beta");
 adapter.mockImplementation(async c=>({config:c,status:200,statusText:"OK",headers:{},data:contextBoard([a,b])}));
 try{
  await act(async()=>render(<Voice/>));
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));expect(adapter).not.toHaveBeenCalled();
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));});
  expect(adapter).toHaveBeenCalledTimes(1);expect(adapter.mock.calls[0][0].url).toBe("/memories/board");expect(adapter.mock.calls[0][0].headers.Authorization).toBe("Bearer voice-fixture");
  expect(fake.instances).toHaveLength(0);expect(stream).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("checkbox",{name:"Select memory: Fixture selection"}));
  expect(stream).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"Start voice turn with selected memory"}));
  expect(fake.instances).toHaveLength(1);expect(screen.getAllByRole("status").some(x=>x.textContent.includes("1 explicitly selected memory for this voice turn only"))).toBe(true);
  const recog=fake.instances[0];act(()=>utter(recog,"tell me a story"));await act(async()=>{await recog.onend();});
  expect(stream).toHaveBeenCalledTimes(1);
  const req=stream.mock.calls[0][0];expect(req.message).toBe("tell me a story");expect(req.system).toContain('USER-APPROVED MEMORY CONTEXT FOR THIS TURN ONLY');
  expect(req.system).toContain(JSON.stringify([{title:a.title,content:a.content,category:a.category}]));
  expect(req.system).not.toMatch(/Fixture context beta|not selected|not sent|fixture-1|"vector"/);
  expect(screen.queryAllByRole("status").some(x=>x.textContent.includes("explicitly selected memory for this voice turn"))).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const next=fake.instances[1];act(()=>utter(next,"tell me another story"));await act(async()=>{await next.onend();});
  expect(stream).toHaveBeenCalledTimes(2);expect(stream.mock.calls[1][0].system).not.toContain("Fixture context alpha");expect(JSON.stringify(stream.mock.calls[1][0].history)).not.toContain("Fixture context alpha");
  expect(adapter).toHaveBeenCalledTimes(1);
 }finally{stream.mockRestore();fake.restore();}
});

test("Voice memory selection rejects oversized data, never falls back to legacy provider or sends on review only",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 const a=contextMemory("large","Fixture large","x".repeat(3100));
 adapter.mockImplementation(async c=>({config:c,status:200,statusText:"OK",headers:{},data:contextBoard([a])}));
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));});
  fireEvent.click(screen.getByRole("checkbox",{name:"Select memory: Fixture large"}));
  expect(screen.getByText(/at most 3,000 characters/)).toBeInTheDocument();expect(screen.getByRole("checkbox",{name:"Select memory: Fixture large"})).not.toBeChecked();
  expect(screen.getByRole("button",{name:"Start voice turn with selected memory"})).toBeDisabled();
  fireEvent.click(screen.getByRole("button",{name:"Close memory selection"}));expect(adapter).toHaveBeenCalledTimes(1);expect(stream).not.toHaveBeenCalled();expect(fake.instances).toHaveLength(0);
  adapter.mockImplementation(async c=>({config:c,status:200,statusText:"OK",headers:{},data:[a]}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));});
  expect(screen.getByText(/Memory Board unavailable/)).toBeInTheDocument();
  expect(adapter.mock.calls.map(([c])=>c.url)).toEqual(["/memories/board","/memories/board"]);
 }finally{stream.mockRestore();fake.restore();}
});

test("Clear aborts a pending explicit memory list and prevents late data from appearing",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 let finish;adapter.mockImplementation(c=>new Promise(resolve=>{finish=()=>resolve({config:c,status:200,statusText:"OK",headers:{},data:contextBoard([contextMemory("a","Fixture late","Fixture context")])});}));
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));await Promise.resolve();});
  const signal=adapter.mock.calls[0][0].signal;expect(signal.aborted).toBe(false);
  fireEvent.click(screen.getByRole("button",{name:"Clear"}));expect(signal.aborted).toBe(true);
  await act(async()=>{finish();});expect(screen.queryByText("Fixture late")).not.toBeInTheDocument();expect(stream).not.toHaveBeenCalled();expect(fake.instances).toHaveLength(0);
 }finally{stream.mockRestore();fake.restore();}
});

test("Account retirement invalidates selected-memory capture before a transcript can be sent",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 const a=contextMemory("a","Fixture selection","Fixture selected");
 adapter.mockImplementation(async c=>({config:c,status:200,statusText:"OK",headers:{},data:contextBoard([a])}));
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));});
  fireEvent.click(screen.getByRole("checkbox",{name:"Select memory: Fixture selection"}));fireEvent.click(screen.getByRole("button",{name:"Start voice turn with selected memory"}));
  const r=fake.instances[0],end=r.onend;act(()=>utter(r,"tell me a story"));
  await act(async()=>{setAuthToken("fixture-B");setAuthToken("voice-fixture");});expect(r.abort).toHaveBeenCalled();
  await act(async()=>{await end();});expect(stream).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));expect(screen.queryByText("Fixture selected")).not.toBeInTheDocument();
 }finally{stream.mockRestore();fake.restore();}
});

test("Discard selected voice turn aborts its capture and sends no selected context",async()=>{
 const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockResolvedValue();
 adapter.mockImplementation(async c=>({config:c,status:200,statusText:"OK",headers:{},data:contextBoard([contextMemory("a","Fixture selection","Fixture discarded")])}));
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"MISSION LOG"}));
  await act(async()=>{fireEvent.click(screen.getByRole("button",{name:"Choose memory for one voice turn"}));});
  fireEvent.click(screen.getByRole("checkbox",{name:"Select memory: Fixture selection"}));fireEvent.click(screen.getByRole("button",{name:"Start voice turn with selected memory"}));
  const r=fake.instances[0],end=r.onend;act(()=>utter(r,"tell me a story"));
  fireEvent.click(screen.getByRole("button",{name:"Discard selected voice turn"}));expect(r.abort).toHaveBeenCalledTimes(1);
  await act(async()=>{await end();});expect(stream).not.toHaveBeenCalled();expect(screen.queryByRole("button",{name:"Discard selected voice turn"})).not.toBeInTheDocument();
 }finally{stream.mockRestore();fake.restore();}
});

test("Voice gallery timeout restores the Try control, shows selected error and cannot invoke fallback",async()=>{
 commitVoiceSettings({voiceEngine:"stream"});let callbacks;
 speakCortex.mockImplementation((_,opts)=>{callbacks=opts;return {cancel:jest.fn()};});
 await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(screen.getAllByRole("button",{name:"Try"})[0]);
 expect(screen.getByRole("button",{name:"Stop"})).toBeInTheDocument();
 act(()=>callbacks.onError(new Error("StreamElements did not start within 30 seconds. Speech stopped; no other speech engine was attempted.")));
 expect(screen.queryByRole("button",{name:"Stop"})).not.toBeInTheDocument();
 expect(screen.getAllByRole("button",{name:"Try"}).length).toBeGreaterThan(1);
 expect(speakCortex).toHaveBeenCalledTimes(1);expect(browserSpeak).not.toHaveBeenCalled();expect(streamSpeak).not.toHaveBeenCalled();
});

test("Voice ongoing selected speech error preserves actual displayed response and never restarts microphone",async()=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture answer preserved"));
 let speech;speakCortex.mockImplementation((_,opts)=>{speech=opts;return {cancel:jest.fn()};});
 commitVoiceSettings({voiceFeedback:true,autoResumeListen:true,continuousConversation:true,voiceEngine:"edge"});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0];act(()=>utter(r,"tell me a story"));await act(async()=>{await r.onend();});
  expect(speech.voiceEngine).toBe("edge");
  act(()=>speech.onError(new Error("Edge Neural did not start within 25 seconds. Speech stopped; no other speech engine was attempted.")));
  act(()=>jest.advanceTimersByTime(4000));expect(fake.instances).toHaveLength(1);expect(browserSpeak).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));expect(screen.getByText("Fixture answer preserved")).toBeInTheDocument();
 }finally{stream.mockRestore();fake.restore();}
});

test("Edge voice is accessible and shared between actual Settings and Voice, without speech or requests",async()=>{
 commitVoiceSettings({voiceEngine:"edge"});
 await act(async()=>render(<><Settings/><Voice/></>));const settings=within(screen.getByTestId("settings-app")),voice=within(screen.getByTestId("voice-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
 const a=settings.getByRole("combobox",{name:"Edge Neural voice"}),b=voice.getByRole("combobox",{name:"Edge Neural voice"});
 expect(within(a).getAllByRole("option")).toHaveLength(7);expect(a.querySelector("option span")).toBeNull();expect(within(a).getByRole("option",{name:"Ryan (British)"})).toBeInTheDocument();
 fireEvent.change(a,{target:{value:"en-GB-RyanNeural"}});expect(b.value).toBe("en-GB-RyanNeural");expect(localStorage.getItem("cortex_edge_voice_id")).toBe("en-GB-RyanNeural");
 fireEvent.change(b,{target:{value:"en-AU-NatashaNeural"}});expect(a.value).toBe("en-AU-NatashaNeural");
 expect(speakCortex).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
});
test("Edge preference failed storage cannot claim saved or change selection",()=>{
 commitVoiceSettings({voiceEngine:"edge"});render(<Settings/>);const control=screen.getByRole("combobox",{name:"Edge Neural voice"});
 const set=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("disabled");});
 try{fireEvent.change(control,{target:{value:"en-GB-RyanNeural"}});expect(screen.getByRole("alert")).toHaveTextContent("Edge voice preference could not be saved");expect(control.value).toBe("en-US-AvaNeural");}finally{set.mockRestore();}
});

test("A/B/A route changes cancel queued explicit preview without provider dispatch",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"edge"});
 await act(async()=>render(<><Settings/><Voice/></>));const voice=within(screen.getByTestId("voice-app")),settings=within(screen.getByTestId("settings-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(voice.getByRole("button",{name:"Preview selected speech preference"}));
 fireEvent.click(settings.getByRole("button",{name:/Kokoro/}));fireEvent.click(settings.getByRole("button",{name:/Edge Neural/}));
 act(()=>jest.advanceTimersByTime(1000));expect(speakCortex).not.toHaveBeenCalled();
 fireEvent.click(voice.getByRole("button",{name:"Preview selected speech preference"}));act(()=>jest.advanceTimersByTime(250));expect(speakCortex).toHaveBeenCalledTimes(1);expect(speakCortex.mock.calls[0][1].voiceEngine).toBe("edge");
});
test("route switch cancels active preview once; late callbacks cannot clear a new preview or surface stale error",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"edge"});
 const calls=[];speakCortex.mockImplementation((_,opts)=>{const cancel=jest.fn(()=>opts.onError(Error("Cancelled old preview")));calls.push({opts,cancel});return {cancel};});
 await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 const preview=()=>screen.getByRole("button",{name:"Preview selected speech preference"});
 fireEvent.click(preview());act(()=>jest.advanceTimersByTime(250));expect(preview()).toBeDisabled();
 act(()=>commitVoiceSettings({voiceEngine:"kokoro"}));expect(calls[0].cancel).toHaveBeenCalledTimes(1);expect(preview()).toBeEnabled();
 fireEvent.click(preview());act(()=>jest.advanceTimersByTime(250));expect(calls[1].opts.voiceEngine).toBe("kokoro");
 act(()=>{calls[0].opts.onEnd();calls[0].opts.onError(Error("Old preview late failure"));});expect(preview()).toBeDisabled();
 act(()=>calls[1].opts.onEnd());expect(preview()).toBeEnabled();expect(calls[1].cancel).not.toHaveBeenCalled();
});
test("Fish explicit enablement retires when leaving selected route, even A/B/A in one act",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"fish"});
 await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(screen.getByRole("button",{name:/Enable Fish Audio for this session/}));
 act(()=>{commitVoiceSettings({voiceEngine:"edge"});commitVoiceSettings({voiceEngine:"fish"});});
 expect(screen.getByRole("button",{name:/Enable Fish Audio for this session/})).toHaveAttribute("aria-pressed","false");
 fireEvent.click(screen.getByRole("button",{name:"Preview selected speech preference"}));act(()=>jest.advanceTimersByTime(250));
 expect(speakCortex.mock.calls[0][1]).toMatchObject({voiceEngine:"fish",allowFish:false});
});
test.each(["startup","playback"])("route switch retires response %s without automatic replay or microphone restart",async(stage)=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture completed response"));
 let opts;const cancel=jest.fn(()=>opts.onEnd());speakCortex.mockImplementation((_,o)=>{opts=o;return {cancel};});
 commitVoiceSettings({voiceEngine:"edge",voiceFeedback:true,autoResumeListen:true,continuousConversation:true});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));
  const r=fake.instances[0];act(()=>utter(r,"tell me a story"));await act(async()=>{await r.onend();});
  if(stage==="playback")act(()=>opts.onStart());
  act(()=>commitVoiceSettings({voiceEngine:"kokoro"}));expect(cancel).toHaveBeenCalledTimes(1);
  act(()=>{opts.onStart();opts.onEnd();opts.onError(Error("late fixture failure"));jest.advanceTimersByTime(2000);});expect(fake.instances).toHaveLength(1);expect(speakCortex).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("button",{name:/MISSION LOG/}));expect(screen.getByText("Fixture completed response")).toBeInTheDocument();
 }finally{stream.mockRestore();fake.restore();}
});
test("completed response route switch invalidates queued speech-owned resume but does not recancel completed handle",async()=>{
 jest.useFakeTimers();const fake=installRecognition(),stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation(async(data,delta)=>delta("Fixture answer"));
 let opts;const cancel=jest.fn();speakCortex.mockImplementation((_,o)=>{opts=o;return {cancel};});
 commitVoiceSettings({voiceEngine:"edge",voiceFeedback:true,autoResumeListen:true,continuousConversation:true});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));const r=fake.instances[0];act(()=>utter(r,"tell me a story"));await act(async()=>{await r.onend();});
  act(()=>{opts.onStart();opts.onEnd();});act(()=>commitVoiceSettings({voiceEngine:"kokoro"}));act(()=>jest.advanceTimersByTime(2000));
  expect(fake.instances).toHaveLength(1);expect(cancel).not.toHaveBeenCalled();
 }finally{stream.mockRestore();fake.restore();}
});
test("route switch during recognition and unrelated AI generation preserves both and speaks only current route",async()=>{
 const fake=installRecognition();let finish,signal;const stream=jest.spyOn(aiApi,"chatStreamResilient").mockImplementation((data,delta,status,s)=>{signal=s;return new Promise(resolve=>{finish=()=>{delta("Fixture response after selection");resolve();};});});
 commitVoiceSettings({voiceEngine:"edge",voiceFeedback:true,autoResumeListen:false});
 try{
  await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"Fixture microphone"}));const r=fake.instances[0];
  act(()=>commitVoiceSettings({voiceEngine:"kokoro"}));expect(r.abort).not.toHaveBeenCalled();expect(r.stop).not.toHaveBeenCalled();
  act(()=>utter(r,"tell me a story"));await act(async()=>{r.onend();});expect(stream).toHaveBeenCalledTimes(1);
  act(()=>commitVoiceSettings({voiceEngine:"edge"}));expect(signal.aborted).toBe(false);expect(speakCortex).not.toHaveBeenCalled();
  await act(async()=>finish());expect(speakCortex).toHaveBeenCalledTimes(1);expect(speakCortex.mock.calls[0][1].voiceEngine).toBe("edge");
 }finally{stream.mockRestore();fake.restore();}
});
test("route switch during synchronous manager startup cancels returned obsolete handle, no stale callback effects",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"edge"});let opts;const cancel=jest.fn();
 speakCortex.mockImplementation((_,o)=>{opts=o;commitVoiceSettings({voiceEngine:"kokoro"});return {cancel};});
 await act(async()=>render(<Voice/>));fireEvent.click(screen.getByRole("button",{name:"NEURAL ENGINE"}));
 fireEvent.click(screen.getByRole("button",{name:"Preview selected speech preference"}));act(()=>jest.advanceTimersByTime(250));expect(cancel).toHaveBeenCalledTimes(1);
 act(()=>opts.onError(Error("late fixture")));expect(screen.getByRole("button",{name:"Preview selected speech preference"})).toBeEnabled();
});

test("Kokoro voices share existing preference in actual Settings and Voice, grouped with accessible state",async()=>{
 commitVoiceSettings({voiceEngine:"kokoro"});await act(async()=>render(<><Settings/><Voice/></>));
 const settings=within(screen.getByTestId("settings-app")),voice=within(screen.getByTestId("voice-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));
 const sg=within(settings.getByRole("group",{name:"Kokoro Voice"})),vg=within(voice.getByRole("group",{name:"Kokoro Voice"}));
 expect(sg.getAllByRole("button")).toHaveLength(14);expect(vg.getAllByRole("button")).toHaveLength(14);
 expect(within(sg.getByRole("group",{name:"British voices"})).getAllByRole("button")).toHaveLength(4);
 expect(vg.getByRole("button",{name:"Heart (American)"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(sg.getByRole("button",{name:"George (British)"}));expect(getKokoroVoiceId()).toBe("bm_george");expect(vg.getByRole("button",{name:"George (British)"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(vg.getByRole("button",{name:"Lewis (British)"}));expect(sg.getByRole("button",{name:"Lewis (British)"})).toHaveAttribute("aria-pressed","true");
 expect(speakCortex).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();expect(browserSpeak).not.toHaveBeenCalled();
 fireEvent.click(settings.getByRole("button",{name:/Edge Neural/}));expect(voice.queryByRole("group",{name:"Kokoro Voice"})).not.toBeInTheDocument();
 fireEvent.click(voice.getByRole("button",{name:/Kokoro 82M/}));expect(within(settings.getByRole("group",{name:"Kokoro Voice"})).getByRole("button",{name:"Lewis (British)"})).toHaveAttribute("aria-pressed","true");
});
test("Kokoro external preference changes synchronize; malformed value remains untouched until explicit choice",async()=>{
 localStorage.setItem("cortex_kokoro_voice_id","unknown");commitVoiceSettings({voiceEngine:"kokoro"});render(<Settings/>);
 expect(screen.getByRole("button",{name:"Heart (American)"})).toHaveAttribute("aria-pressed","true");expect(localStorage.getItem("cortex_kokoro_voice_id")).toBe("unknown");
 localStorage.setItem("cortex_kokoro_voice_id","bf_emma");act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"cortex_kokoro_voice_id"})));
 expect(screen.getByRole("button",{name:"Emma (British)"})).toHaveAttribute("aria-pressed","true");
 expect(speakCortex).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
});
test("Kokoro rejected/failed and silent writes emit no event; unsubscribe stops updates",()=>{
 const listener=jest.fn(),stop=subscribeKokoroVoice(listener);
 expect(saveKokoroVoiceId("invalid")).toBe(false);expect(listener).not.toHaveBeenCalled();
 const noWrite=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{});
 try{expect(saveKokoroVoiceId("bm_george")).toBe(false);expect(listener).not.toHaveBeenCalled();}finally{noWrite.mockRestore();}
 expect(saveKokoroVoiceId("bm_george")).toBe(true);expect(listener).toHaveBeenLastCalledWith("bm_george");
 window.dispatchEvent(new StorageEvent("storage",{key:"unrelated"}));expect(listener).toHaveBeenCalledTimes(1);
 stop();expect(saveKokoroVoiceId("bm_lewis")).toBe(true);expect(listener).toHaveBeenCalledTimes(1);
});
test("Kokoro UI does not claim a failed preference write",()=>{
 commitVoiceSettings({voiceEngine:"kokoro"});render(<Settings/>);const set=jest.spyOn(Storage.prototype,"setItem").mockImplementation(()=>{throw Error("disabled");});
 try{fireEvent.click(screen.getByRole("button",{name:"George (British)"}));expect(screen.getByRole("alert")).toHaveTextContent("Kokoro voice could not be saved");expect(screen.getByRole("button",{name:"Heart (American)"})).toHaveAttribute("aria-pressed","true");}finally{set.mockRestore();}
 expect(getKokoroVoiceId()).toBe("af_heart");expect(speakCortex).not.toHaveBeenCalled();
});
