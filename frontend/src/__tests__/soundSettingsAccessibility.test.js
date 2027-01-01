import React from "react";
import {act,render,screen} from "@testing-library/react";
import {getAllSoundPrefs,setSoundsEnabled,setSoundCategory,playClick,playNotification,playBoot,playAIProcess,playAmbientTick} from "../lib/soundEngine";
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
jest.mock("../lib/soundEngine",()=>({getAllSoundPrefs:jest.fn(),setSoundsEnabled:jest.fn(),setSoundCategory:jest.fn(),playClick:jest.fn(),playNotification:jest.fn(),playBoot:jest.fn(),playAIProcess:jest.fn(),playAmbientTick:jest.fn()}));
const Settings=require("../apps/Settings").default;
beforeEach(()=>{jest.clearAllMocks();localStorage.clear();window.matchMedia=jest.fn(()=>({matches:true,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));});
afterEach(()=>localStorage.clear());
test.each([true,false])("sound engine names master and available categories without exaggerating audio status (%s)",master=>{
 getAllSoundPrefs.mockReturnValue({master,clicks:true,notifs:false,startup:true,ai:false,ambient:true});
 render(<Settings/>);
 const toggle=screen.getByRole("switch",{name:"System Sounds"});
 expect(toggle).toHaveAttribute("aria-checked",String(master));
 expect(screen.getByText(master?"Master sound effects enabled":"Master sound effects disabled")).toBeInTheDocument();
 expect(screen.queryByText("All synthesized audio active")).not.toBeInTheDocument();expect(screen.queryByText("All audio disabled")).not.toBeInTheDocument();
 act(()=>toggle.focus());expect(toggle).toHaveFocus();
 for(const [name,value] of [["UI Sounds",true],["Notifications",false],["Startup",true],["AI Processing",false],["Ambient Ticks",true]]){
  if(master){const option=screen.getByRole("switch",{name});expect(option).toHaveAttribute("aria-checked",String(value));act(()=>option.focus());expect(option).toHaveFocus();}
  else expect(screen.queryByRole("switch",{name})).not.toBeInTheDocument();
 }
 for(const mock of [mockAction,setSoundsEnabled,setSoundCategory,playClick,playNotification,playBoot,playAIProcess,playAmbientTick])expect(mock).not.toHaveBeenCalled();
});
