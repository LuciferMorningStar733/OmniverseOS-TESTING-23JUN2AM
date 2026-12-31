import React from "react";
import {fireEvent,render,screen} from "@testing-library/react";
import ControlCenter from "../components/ControlCenter";
import {BrightnessProvider,useBrightnessContext} from "../context/BrightnessContext";
const mockOpen=jest.fn(),mockLogout=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({openApp:mockOpen,logout:mockLogout})}));
jest.mock("../lib/soundEngine",()=>({getAllSoundPrefs:()=>({master:true}),setSoundsEnabled:jest.fn(),playClick:jest.fn()}));
jest.mock("sonner",()=>({toast:{success:jest.fn()}}));
beforeEach(()=>{localStorage.clear();localStorage.setItem("omniverse_brightness","65");mockOpen.mockClear();mockLogout.mockClear();window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});});
afterEach(()=>localStorage.clear());
function Fixture(){const {setBrightness}=useBrightnessContext();return <><button onClick={()=>setBrightness(30)}>Fixture brightness 30</button><button onClick={()=>setBrightness(80)}>Fixture brightness 80</button><ControlCenter isOpen onClose={jest.fn()}/></>;}
const show=()=>render(<BrightnessProvider><Fixture/></BrightnessProvider>);
test("brightness slider exposes its purpose and percentage",()=>{
 show();const slider=screen.getByRole("slider",{name:"Display brightness"});
 expect(slider).toHaveAttribute("aria-valuetext","65%");
 expect(slider).toHaveAttribute("min","10");expect(slider).toHaveAttribute("max","100");
 expect(slider.parentElement).toHaveTextContent("65%");
});
test("brightness control remains focusable without activating unrelated controls",()=>{
 show();const slider=screen.getByRole("slider");
 slider.focus();expect(document.activeElement).toBe(slider);
 expect(mockOpen).not.toHaveBeenCalled();expect(mockLogout).not.toHaveBeenCalled();
});
test("actual brightness context and visible value still follow shared context changes",()=>{
 show();const slider=screen.getByRole("slider");
 fireEvent.click(screen.getByRole("button",{name:"Fixture brightness 30"}));
 expect(slider.parentElement).toHaveTextContent("30%");
 expect(slider.value).toBe("30");expect(localStorage.getItem("omniverse_brightness")).toBe("30");
 expect(mockOpen).not.toHaveBeenCalled();expect(mockLogout).not.toHaveBeenCalled();
});
test("accessible percentage follows the actual brightness update",()=>{
 show();const slider=screen.getByRole("slider",{name:"Display brightness"});
 fireEvent.click(screen.getByRole("button",{name:"Fixture brightness 80"}));
 expect(slider).toHaveAttribute("aria-valuetext","80%");
 expect(slider.parentElement).toHaveTextContent("80%");
});
