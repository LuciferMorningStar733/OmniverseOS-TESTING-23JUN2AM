import React from "react";
import {render,screen,fireEvent} from "@testing-library/react";
import Settings from "../apps/Settings";
import {getPreferredProvider,setPreferredProvider} from "../lib/api";
const mockOpen=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({user:{name:"Fixture",email:"fixture@example.test",created_at:null},logout:jest.fn(),openApp:mockOpen})}));
jest.mock("../context/BrightnessContext",()=>({useBrightnessContext:()=>({brightness:100,setBrightness:jest.fn()})}));
jest.mock("../components/WallpaperStudio",()=>()=>null);
jest.mock("../components/ExportManager",()=>()=>null);
jest.mock("../components/ReminderPanel",()=>()=>null);
jest.mock("../components/LocationSetup",()=>({__esModule:true,default:()=>null,getStoredCity:()=>""}));
jest.mock("../components/BootScreen",()=>({resetBootFlag:jest.fn()}));
jest.mock("../components/OnboardingExperience",()=>({resetOnboarding:jest.fn()}));
beforeEach(()=>{localStorage.clear();setPreferredProvider("auto");mockOpen.mockClear();window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));});
test("Settings no longer asserts active AI model, actual database or fabricated version",()=>{
 render(<Settings/>);
 expect(screen.getByText("Join date unavailable")).toBeInTheDocument();
 expect(screen.queryByText("Gemini 2.5 Flash")).not.toBeInTheDocument();
 expect(screen.queryByText("MongoDB")).not.toBeInTheDocument();
 expect(screen.queryByText("OmniverseOS v1.0.0")).not.toBeInTheDocument();
 expect(screen.getByText(/not a connected-provider or active-model guarantee/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Open System Health"}));expect(mockOpen).toHaveBeenCalledWith("systemhealth");
});
test("DeepSeek is a real configured routing preference, not a claim of connection",()=>{
 render(<Settings/>);
 fireEvent.click(screen.getByRole("button",{name:/DeepSeek/}));expect(getPreferredProvider()).toBe("deepseek");
 expect(screen.getByText(/Prefer configured DeepSeek routing/)).toBeInTheDocument();
 expect(screen.getByText(/not a full account backup/)).toBeInTheDocument();
});
