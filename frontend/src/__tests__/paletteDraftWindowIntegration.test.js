import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import {OSProvider,useOS} from "../context/OSContext";
import {stagePaletteDraft,getPaletteDraft,clearPaletteDraft} from "../lib/paletteDraft";
const mockScope="scope-fixture";
jest.mock("../lib/api",()=>({getAuthToken:()=>mockScope,setAuthToken:jest.fn(),setAuthenticatingState:jest.fn(),setLoggingOutState:jest.fn(),authApi:{me:jest.fn(async()=>({id:"fixture"}))}}));
jest.mock("../lib/useWallpaperWorkspace",()=>{const v={captureIdentity:()=>({}),identityTicketCurrent:()=>true,bindIdentity:()=>{},wallpaperRevoke:()=>{}};return {useWallpaperWorkspace:()=>v};});
jest.mock("../lib/activityTimeline",()=>({trackEvent:jest.fn()}));
jest.mock("../lib/workspaceSnapshot",()=>({autoSave:jest.fn(),autoRestore:()=>[],saveSnapshot:jest.fn(),loadSnapshot:()=>null,getAutoSnapshot:()=>({hasSnapshot:false}),deleteSnapshot:jest.fn()}));
jest.mock("../lib/memoryEngine",()=>({rememberActiveApp:jest.fn(),rememberLastUrl:jest.fn(),memClear:jest.fn()}));
jest.mock("../lib/soundEngine",()=>({playWindowOpen:jest.fn(),playWindowClose:jest.fn(),playNotification:jest.fn()}));
jest.mock("../lib/cortexScheduler",()=>({cortexScheduler:{start:jest.fn(),stop:jest.fn(),subscribe:()=>()=>{},refresh:jest.fn(),valid:()=>true}}));
const prompt="Synthetic review plan";
function Harness(){
 const os=useOS();
 const open=()=>{const d=stagePaletteDraft(prompt,mockScope,os.windows);os.openApp("chat",d.targetId);};
 return <><button onClick={open}>Stage and open chat</button><button onClick={()=>os.closeWindow(os.activeId)}>Close window</button>
 <button onClick={()=>os.minimize(os.activeId)}>Minimise window</button><button onClick={()=>os.openApp("notes")}>Open notes</button>
 <output data-testid="active">{os.activeId}</output><output data-testid="windows">{JSON.stringify(os.windows)}</output></>;
}
beforeEach(()=>{localStorage.clear();localStorage.setItem("omniverse_windows","[]");clearPaletteDraft();});
afterEach(()=>{clearPaletteDraft();localStorage.clear();});
test("actual OSContext preserves exact staged new window ID and retires it on close, minimise and other app",async()=>{
 await act(async()=>render(<OSProvider><Harness/></OSProvider>));
 const stage=()=>fireEvent.click(screen.getByRole("button",{name:"Stage and open chat"}));
 stage();const id=getPaletteDraft().targetId;
 expect(screen.getByTestId("active")).toHaveTextContent(id);
 expect(JSON.parse(screen.getByTestId("windows").textContent)).toEqual([expect.objectContaining({id,app:"chat"})]);
 fireEvent.click(screen.getByRole("button",{name:"Close window"}));expect(getPaletteDraft()).toBeNull();
 stage();const next=getPaletteDraft().targetId;expect(next).not.toBe(id);
 fireEvent.click(screen.getByRole("button",{name:"Minimise window"}));expect(getPaletteDraft()).toBeNull();
 stage();expect(getPaletteDraft().targetId).toBe(next);expect(screen.getByTestId("active")).toHaveTextContent(next);
 fireEvent.click(screen.getByRole("button",{name:"Open notes"}));expect(getPaletteDraft()).toBeNull();
});
