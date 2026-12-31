import React from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import {OSProvider,useOS} from "../context/OSContext";
import MobileHomeScreen from "../components/MobileHomeScreen";
import {autoSave} from "../lib/workspaceSnapshot";
import {trackEvent} from "../lib/activityTimeline";
import {playClick,playWindowOpen,playWindowClose,playNotification} from "../lib/soundEngine";
jest.mock("../lib/api",()=>({getAuthToken:()=>null,setAuthToken:jest.fn(),setAuthenticatingState:jest.fn(),setLoggingOutState:jest.fn(),authApi:{me:jest.fn()}}));
jest.mock("../lib/useWallpaperWorkspace",()=>{const v={captureIdentity:()=>({}),identityTicketCurrent:()=>true,bindIdentity:()=>{},wallpaperRevoke:()=>{}};return {useWallpaperWorkspace:()=>v};});
jest.mock("../lib/activityTimeline",()=>({trackEvent:jest.fn()}));
jest.mock("../lib/workspaceSnapshot",()=>({autoSave:jest.fn(),autoRestore:()=>[],saveSnapshot:jest.fn(),loadSnapshot:()=>null,getAutoSnapshot:()=>({hasSnapshot:false}),deleteSnapshot:jest.fn()}));
jest.mock("../lib/memoryEngine",()=>({rememberActiveApp:jest.fn(),rememberLastUrl:jest.fn(),memClear:jest.fn()}));
jest.mock("../lib/soundEngine",()=>({playWindowOpen:jest.fn(),playWindowClose:jest.fn(),playNotification:jest.fn(),playClick:jest.fn()}));
jest.mock("../lib/cortexScheduler",()=>({cortexScheduler:{start:jest.fn(),stop:jest.fn(),subscribe:()=>()=>{},refresh:jest.fn(),valid:()=>true}}));
let onOpenApp,onOpenSearch;
const seed=[{id:"fixture-notes",app:"notes",x:10,y:10,w:300,h:300,minimized:true},{id:"fixture-calendar",app:"calendar",x:30,y:30,w:320,h:320,minimized:true}];
function Harness(){
 const os=useOS();
 return <><output data-testid="fixture-windows">{JSON.stringify(os.windows)}</output><output data-testid="fixture-active">{os.activeId}</output><MobileHomeScreen onOpenApp={onOpenApp} onOpenSearch={onOpenSearch}/></>;
}
beforeEach(()=>{
 localStorage.clear();jest.clearAllMocks();jest.useFakeTimers();
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 onOpenApp=jest.fn();onOpenSearch=jest.fn();
});
afterEach(()=>{jest.useRealTimers();localStorage.clear();});
function show(wins){
 localStorage.setItem("omniverse_windows",JSON.stringify(wins));
 render(<OSProvider><Harness/></OSProvider>);
 expect(JSON.parse(screen.getByTestId("fixture-windows").textContent)).toEqual(wins);
 const prior={windows:screen.getByTestId("fixture-windows").textContent,active:screen.getByTestId("fixture-active").textContent,saves:autoSave.mock.calls.length};
 return prior;
}
function longPressBack(){
 const back=screen.getByRole("button",{name:"Back"});
 fireEvent.pointerDown(back);act(()=>jest.advanceTimersByTime(450));fireEvent.pointerUp(back);
}
function unchanged(prior){
 expect(screen.getByTestId("fixture-windows").textContent).toBe(prior.windows);
 expect(screen.getByTestId("fixture-active").textContent).toBe(prior.active);
 expect(autoSave).toHaveBeenCalledTimes(prior.saves);
 expect(trackEvent).not.toHaveBeenCalled();expect(onOpenApp).not.toHaveBeenCalled();expect(onOpenSearch).not.toHaveBeenCalled();
 expect(playClick).not.toHaveBeenCalled();expect(playWindowOpen).not.toHaveBeenCalled();expect(playWindowClose).not.toHaveBeenCalled();expect(playNotification).not.toHaveBeenCalled();
}
test("real OSProvider home long-press renders the empty task switcher without a crash",()=>{
 const prior=show([]);longPressBack();expect(screen.getByRole("heading",{name:"multitasking"})).toBeInTheDocument();
 expect(screen.getByText("No running applications")).toBeInTheDocument();unchanged(prior);
});
test("real OSProvider task switcher displays already-known minimized windows without state changes",()=>{
 const prior=show(seed);longPressBack();expect(screen.getByRole("heading",{name:"multitasking"})).toBeInTheDocument();
 const overlay=within(screen.getByRole("heading",{name:"multitasking"}).parentElement.parentElement);
 expect(overlay.queryByText("No running applications")).not.toBeInTheDocument();
 expect(overlay.getAllByText("Tap to switch")).toHaveLength(2);
 expect(overlay.getByText("Notes",{exact:true})).toBeInTheDocument();
 expect(overlay.getByText("Calendar",{exact:true})).toBeInTheDocument();unchanged(prior);
});
test("home does not display task switcher until long press",()=>{
 const prior=show([]);expect(screen.queryByRole("heading",{name:"multitasking"})).not.toBeInTheDocument();unchanged(prior);
});
