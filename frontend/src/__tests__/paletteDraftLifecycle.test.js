import React,{useState} from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import CommandPalette from "../components/CommandPalette";
import PaletteDraftReview from "../apps/AIChat/components/PaletteDraftReview";
import {clearPaletteDraft,getPaletteDraft,stagePaletteDraft,bindPaletteDraft,takePaletteDraft} from "../lib/paletteDraft";
import {getAuthToken} from "../lib/api";

let mockOS;
const mockSend=jest.fn(),mockOpen=jest.fn(),mockBroadcast=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),api:{get:jest.fn(async()=>({data:[]}))},taskBoardApi:{list:jest.fn(async()=>null)},memoryBoardApi:{list:jest.fn(async()=>null)},clipboardBoardApi:{list:jest.fn(async()=>null)}}));
jest.mock("../lib/cortexActions",()=>({parseActions:()=>[],executeActions:jest.fn(),buildActionSummary:()=>""}));
jest.mock("../lib/soundEngine",()=>({playKeyTick:jest.fn(),playWindowOpen:jest.fn()}));
jest.mock("../lib/apps",()=>({APPS:[{id:"chat",name:"AI Chat",group:"AI"}]}));

const prompt="Review the synthetic garden plan";
const chat={id:"chat-existing",app:"chat",minimized:false};
function Fixture({initial=[],startReady=true}){
 const [windows,setWindows]=useState(initial),[activeId,setActiveId]=useState(initial[0]?.id||null),[paletteOpen,setPaletteOpen]=useState(false);
 const [ready,setReady]=useState(startReady),[composer,setComposer]=useState(""),[session,setSession]=useState("session-one"),[busy,setBusy]=useState(false);
 const openApp=(app,target)=>{mockOpen(app,target);const existing=windows.find(w=>w.app===app);const id=existing?.id||target;setWindows(prev=>existing?prev.map(w=>w.id===id?{...w,minimized:false}:w):[...prev,{id,app,minimized:false}]);setActiveId(id);};
 mockOS={windows,activeId,paletteOpen,setPaletteOpen,openApp};
 return <><button onClick={()=>setPaletteOpen(true)}>Open search</button><button onClick={()=>setReady(true)}>Mount chat</button>
  <button onClick={()=>{setReady(false);setWindows([]);setActiveId(null);}}>Unmount chat</button>
  <button onClick={()=>setActiveId("other")}>Focus elsewhere</button><button onClick={()=>setActiveId(windows[0]?.id)}>Focus chat</button>
  <button onClick={()=>setSession("session-two")}>Change session</button><button onClick={()=>setBusy(v=>!v)}>Toggle busy</button>
  <input aria-label="Existing composer" value={composer} onChange={e=>setComposer(e.target.value)}/>
  {ready&&windows.filter(w=>w.app==="chat").map(w=><PaletteDraftReview key={w.id} windowId={w.id} activeId={activeId} windows={windows} sessionId={session} sessionLoading={false} busy={busy} hasComposerText={composer.length>0} onSend={mockSend}/>)}
  <CommandPalette/>
 </>;
}
const button=name=>screen.getByRole("button",{name});
const send=()=>button("Send reviewed prompt");
const review=()=>screen.queryByLabelText("Review command palette prompt");
async function stage(text=prompt){
 await act(async()=>fireEvent.click(button("Open search")));
 fireEvent.change(screen.getByRole("combobox"),{target:{value:text}});
 fireEvent.click(within(screen.getByRole("listbox")).getByRole("option",{name:/ask cortex/i}));
}
beforeEach(()=>{
 jest.useFakeTimers();clearPaletteDraft();getAuthToken.mockReturnValue("scope-A");
 mockSend.mockClear();mockOpen.mockClear();mockBroadcast.mockClear();window.addEventListener("cortex:prompt",mockBroadcast);
 Element.prototype.scrollIntoView=jest.fn();window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
});
afterEach(()=>{act(()=>clearPaletteDraft());window.removeEventListener("cortex:prompt",mockBroadcast);jest.useRealTimers();});
test("actual palette and review hand off only to the active existing chat; click consumes exactly once",async()=>{
 render(<Fixture initial={[chat]}/>);await stage();expect(mockOpen).toHaveBeenCalledWith("chat",chat.id);
 expect(review()).toHaveTextContent(prompt);expect(mockSend).not.toHaveBeenCalled();expect(mockBroadcast).not.toHaveBeenCalled();
 const control=send();fireEvent.click(control);fireEvent.click(control);expect(mockSend).toHaveBeenCalledTimes(1);expect(mockSend).toHaveBeenCalledWith(prompt);expect(review()).not.toBeInTheDocument();
 act(()=>jest.advanceTimersByTime(12000));expect(mockBroadcast).not.toHaveBeenCalled();
});
test("new chat receives its own exact window ID after lazy mount, never auto-sends",async()=>{
 render(<Fixture startReady={false}/>);await stage();const target=mockOpen.mock.calls[0][1];expect(target).toMatch(/^chat-palette-\d+-\d+$/);
 expect(getPaletteDraft().targetId).toBe(target);expect(review()).not.toBeInTheDocument();fireEvent.click(button("Mount chat"));
 expect(review()).toHaveTextContent(prompt);expect(mockSend).not.toHaveBeenCalled();fireEvent.click(send());expect(mockSend).toHaveBeenCalledWith(prompt);
});
test("leaves existing composer untouched and blocks during recording/sending",async()=>{
 render(<Fixture initial={[chat]}/>);fireEvent.change(screen.getByLabelText("Existing composer"),{target:{value:"Existing text"}});
 await stage();expect(send()).toBeDisabled();expect(screen.getByLabelText("Existing composer")).toHaveValue("Existing text");
 fireEvent.change(screen.getByLabelText("Existing composer"),{target:{value:""}});fireEvent.click(button("Toggle busy"));expect(send()).toBeDisabled();
 fireEvent.click(button("Toggle busy"));expect(send()).not.toBeDisabled();fireEvent.click(button("Dismiss"));expect(review()).not.toBeInTheDocument();expect(mockSend).not.toHaveBeenCalled();
});
test("auth A/B/A transition retires review before stale click; no prompt event",async()=>{
 render(<Fixture initial={[chat]}/>);await stage();const control=send();
 act(()=>{getAuthToken.mockReturnValue("scope-B");window.dispatchEvent(new Event("omniverse:auth-changed"));getAuthToken.mockReturnValue("scope-A");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 expect(review()).not.toBeInTheDocument();fireEvent.click(control);expect(mockSend).not.toHaveBeenCalled();expect(mockBroadcast).not.toHaveBeenCalled();
});
test("expiry retires a draft before a delayed receiver, reopening supersedes earlier draft",async()=>{
 render(<Fixture startReady={false}/>);await stage();act(()=>jest.advanceTimersByTime(12001));fireEvent.click(button("Mount chat"));expect(review()).not.toBeInTheDocument();
 await stage("First fixture");expect(review()).toHaveTextContent("First fixture");await stage("Second fixture");expect(review()).toHaveTextContent("Second fixture");expect(review()).not.toHaveTextContent("First fixture");
 fireEvent.click(send());expect(mockSend).toHaveBeenCalledTimes(1);expect(mockSend).toHaveBeenCalledWith("Second fixture");
});
test("session, focus and unmount retire bound review; no automatic replay",async()=>{
 render(<Fixture initial={[chat]}/>);await stage();fireEvent.click(button("Change session"));expect(review()).not.toBeInTheDocument();
 await stage();fireEvent.click(button("Focus elsewhere"));fireEvent.click(button("Focus chat"));expect(review()).not.toBeInTheDocument();
 await stage();fireEvent.click(button("Unmount chat"));fireEvent.click(button("Mount chat"));expect(getPaletteDraft()).toBeNull();expect(mockSend).not.toHaveBeenCalled();
});
test("ambiguous windows and stale/foreign receiver cannot claim or consume; no token in public snapshot",()=>{
 expect(stagePaletteDraft(prompt,"scope-A",[chat,{...chat,id:"two"}])).toBeNull();
 expect(stagePaletteDraft(prompt,"bad-scope",[chat])).toBeNull();
 act(()=>stagePaletteDraft(prompt,"scope-A",[chat]));const v=getPaletteDraft();expect(JSON.stringify(v)).not.toContain("scope-A");
 const owner=Symbol();expect(bindPaletteDraft(v.id,owner,"other","session-one")).toBe(false);
 expect(bindPaletteDraft(v.id,owner,chat.id,"session-one")).toBe(true);
 expect(takePaletteDraft(v.id,Symbol(),chat.id,"session-one")).toBeNull();
 expect(takePaletteDraft(v.id,owner,chat.id,"session-two")).toBeNull();
 expect(takePaletteDraft(v.id,owner,chat.id,"session-one")).toBe(prompt);
 expect(takePaletteDraft(v.id,owner,chat.id,"session-one")).toBeNull();
});
