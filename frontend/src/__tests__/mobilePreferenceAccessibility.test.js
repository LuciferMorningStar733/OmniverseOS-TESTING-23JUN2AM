import React from "react";
import {act,render,screen} from "@testing-library/react";
import {setSoundsEnabled,setSoundCategory,playClick} from "../lib/soundEngine";
const mockAction=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({user:{name:"Fixture",email:"fixture@example.test",created_at:null},logout:mockAction,openApp:mockAction})}));
jest.mock("../context/BrightnessContext",()=>({useBrightnessContext:()=>({brightness:65,setBrightness:mockAction})}));
jest.mock("../components/WallpaperStudio",()=>()=>null);
jest.mock("../components/ExportManager",()=>()=>null);
jest.mock("../components/ReminderPanel",()=>()=>null);
jest.mock("../components/LocationSetup",()=>({__esModule:true,default:()=>null,getStoredCity:()=>""}));
jest.mock("../components/BootScreen",()=>({resetBootFlag:mockAction}));
jest.mock("../components/OnboardingExperience",()=>({resetOnboarding:mockAction}));
jest.mock("../components/SpeechEngineControls",()=>({__esModule:true,default:()=>null,KokoroVoicePicker:()=>null}));
jest.mock("../lib/api",()=>({getPreferredProvider:()=>"auto",setPreferredProvider:mockAction,authApi:{changePassword:mockAction}}));
jest.mock("../lib/soundEngine",()=>({getAllSoundPrefs:()=>({master:false}),setSoundsEnabled:jest.fn(),setSoundCategory:jest.fn(),playClick:jest.fn(),playNotification:jest.fn(),playBoot:jest.fn(),playAIProcess:jest.fn(),playAmbientTick:jest.fn()}));
const Settings=require("../apps/Settings").default;
beforeEach(()=>{jest.clearAllMocks();localStorage.clear();window.matchMedia=jest.fn(()=>({matches:true,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));});
afterEach(()=>localStorage.clear());
test.each([{lockEnabled:true,swipeNav:false,reduceMotion:true,lockTimeout:60},{lockEnabled:false,swipeNav:true,reduceMotion:false,lockTimeout:60}])("mobile preferences announce their existing on/off state without changing settings (%j)",prefs=>{
 const json=JSON.stringify(prefs);localStorage.setItem("omniverse_mobile_prefs",json);render(<Settings/>);
 for(const [name,current] of [["Lock screen",prefs.lockEnabled],["Swipe navigation",prefs.swipeNav],["Reduce motion",prefs.reduceMotion]]){
  const toggle=screen.getByRole("switch",{name});expect(toggle).toHaveAttribute("aria-checked",String(current));
  act(()=>toggle.focus());expect(toggle).toHaveFocus();
 }
 expect(localStorage.getItem("omniverse_mobile_prefs")).toBe(json);
 expect(mockAction).not.toHaveBeenCalled();expect(setSoundsEnabled).not.toHaveBeenCalled();expect(setSoundCategory).not.toHaveBeenCalled();expect(playClick).not.toHaveBeenCalled();
});
