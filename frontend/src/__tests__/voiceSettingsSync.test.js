import React from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import Settings from "../apps/Settings";
import Voice from "../apps/Voice";
import {api,setAuthToken} from "../lib/api";
import {VOICE_SETTINGS_KEY,DEFAULT_VOICE_SETTINGS,normalizeVoiceSettings,loadVoiceSettings,commitVoiceSettings,subscribeVoiceSettings,sharedSpeechPreferences,voiceRouteDescription} from "../lib/voiceSettings";
import {getKokoroVoiceId,saveKokoroVoiceId} from "../lib/kokoroTTS";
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
jest.mock("../components/CyberOrb",()=>()=>null);
jest.mock("../lib/browserTTS",()=>({...jest.requireActual("../lib/browserTTS"),loadVoices:jest.fn().mockResolvedValue([]),getAvailableVoices:jest.fn().mockReturnValue([]),getBestVoice:jest.fn().mockReturnValue(null),getPreferredVoiceName:jest.fn().mockReturnValue(null),browserSpeak:jest.fn(()=>jest.fn()),cancelSpeech:jest.fn(),isBrowserTTSSupported:jest.fn().mockReturnValue(false)}));
jest.mock("../lib/streamTTS",()=>({...jest.requireActual("../lib/streamTTS"),streamSpeak:jest.fn(()=>jest.fn())}));
jest.mock("../lib/cortexTTSManager",()=>({...jest.requireActual("../lib/cortexTTSManager"),speakCortex:jest.fn(()=>({cancel:jest.fn()}))}));
let oldAdapter,adapter;
beforeEach(()=>{
 localStorage.clear();setAuthToken("voice-fixture");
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
 expect(voiceRouteDescription("kokoro")).toMatch(/fallbacks may use Edge, Fish Audio, Puter/);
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
 expect(adapter.mock.calls.every(([c])=>c.method==="get"&&c.url==="/ai/chat/history/main")).toBe(true);
});
test("explicit stream gallery names match route; only a preview click invokes mocked stream with chosen voice",async()=>{
 commitVoiceSettings({voiceEngine:"stream",rate:.9,volume:.7});
 await act(async()=>{render(<Voice/>);});const voice=within(screen.getByTestId("voice-app"));
 fireEvent.click(voice.getByRole("button",{name:"NEURAL ENGINE"}));expect(voice.getByText("StreamElements Voice Selection")).toBeInTheDocument();
 expect(voice.queryByText("Fish Audio Human Voice")).not.toBeInTheDocument();const tryButtons=voice.getAllByRole("button",{name:"Try"});
 expect(streamSpeak).not.toHaveBeenCalled();fireEvent.click(tryButtons[0]);expect(streamSpeak).toHaveBeenCalledTimes(1);expect(streamSpeak.mock.calls[0][1]).toMatchObject({voiceId:"Brian",rate:.9,volume:.7});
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
