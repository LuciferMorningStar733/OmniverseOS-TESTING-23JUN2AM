import React,{useState,useEffect} from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import CommandPalette from "../components/CommandPalette";
import SpotlightSearch from "../components/SpotlightSearch";
import {useDesktopKeyboard,isTypingTarget} from "../hooks/useDesktopKeyboard";
const mockOpen=jest.fn(),mockList=jest.fn(async()=>[]),mockExecute=jest.fn(async()=>[]);
let mockOS;
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../lib/api",()=>({api:{get:async()=>({data:await mockList()})},taskBoardApi:{list:(...args)=>mockList(...args)},memoryBoardApi:{list:(...args)=>mockList(...args)},clipboardBoardApi:{list:(...args)=>mockList(...args)},getAuthToken:()=> "fixture"}));
jest.mock("../lib/activityTimeline",()=>({getRecentUrls:()=>[],getTimeline:()=>[]}));
jest.mock("../lib/workspaceSnapshot",()=>({listSnapshots:()=>[],getAutoSnapshot:()=>({hasSnapshot:false})}));
jest.mock("../lib/cortexActions",()=>({parseActions:()=>[],executeActions:(...args)=>mockExecute(...args),buildActionSummary:()=>""}));
jest.mock("../lib/soundEngine",()=>({playKeyTick:jest.fn(),playWindowOpen:jest.fn()}));
jest.mock("../lib/apps",()=>({APPS:[{id:"notes",name:"Notes",group:"Work"},{id:"settings",name:"Settings",group:"System"},{id:"tasks",name:"Tasks",group:"Work"}],getApp:()=>null}));
jest.mock("../lib/browserSession",()=>({requestBrowserDestination:jest.fn(()=>true)}));
const mockBrightness=jest.fn();
const EMPTY=[];
function Fixture({withPalette=true,isDesktop=true}){
 const [paletteOpen,setPaletteOpen]=useState(false),[missionOpen,setMissionOpen]=useState(false),[showWelcome,setShowWelcome]=useState(false),[focusActive,setFocusActive]=useState(false),[spotlightOpen,setSpotlightOpen]=useState(false);
 mockOS={paletteOpen,setPaletteOpen,openApp:mockOpen,windows:EMPTY};
 useEffect(()=>{const toggle=()=>setSpotlightOpen(v=>!v);window.addEventListener("cortex:open-spotlight",toggle);return()=>window.removeEventListener("cortex:open-spotlight",toggle);},[]);
 useDesktopKeyboard({isDesktop,paletteOpen,spotlightOpen,missionOpen,showWelcome,windows:EMPTY,openApp:mockOpen,setPaletteOpen,setSpotlightOpen,setMissionOpen,setShowWelcome,toggleBrightness:mockBrightness,setFocusActive});
 return <><button onClick={()=>setPaletteOpen(true)}>Open search</button><button>Outside focus</button><button onClick={()=>window.dispatchEvent(new CustomEvent("cortex:open-spotlight"))}>Open Spotlight</button>
  <input aria-label="App text"/><div contentEditable suppressContentEditableWarning><span data-testid="nested-editor">Edit text</span></div>
  <div role="textbox" tabIndex={0} data-testid="app-textbox"/>
  <button onKeyDown={e=>e.preventDefault()}>App-owned keyboard</button>
  <output data-testid="mission">{String(missionOpen)}</output><output data-testid="focus">{String(focusActive)}</output>
  {withPalette&&<CommandPalette/>}<SpotlightSearch isOpen={spotlightOpen} onClose={()=>setSpotlightOpen(false)}/></>;
}
beforeEach(()=>{localStorage.clear();mockOpen.mockClear();mockList.mockReset().mockResolvedValue([]);mockExecute.mockReset().mockResolvedValue([]);mockBrightness.mockClear();Element.prototype.scrollIntoView=jest.fn();window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));});
afterEach(()=>{localStorage.clear();jest.useRealTimers();});
const key=(target,key,opts={})=>fireEvent.keyDown(target,{key,...opts});
const search=async()=>{const opener=screen.getByRole("button",{name:"Open search"});opener.focus();await act(async()=>fireEvent.click(opener));return screen.getByRole("combobox",{name:"Command palette search"});};
test("actual shell hook obeys app-owned events, IME, typing descendants and repeated keys",()=>{
 render(<Fixture withPalette={false}/>);
 expect(isTypingTarget(screen.getByTestId("nested-editor"))).toBe(true);
 key(screen.getByRole("textbox",{name:"App text"}),"k",{ctrlKey:true});
 key(screen.getByTestId("nested-editor"),"t",{ctrlKey:true,shiftKey:true});
 key(screen.getByTestId("app-textbox"),",",{metaKey:true});
 key(screen.getByRole("button",{name:"App-owned keyboard"}),",",{ctrlKey:true});
 key(document.body,",",{ctrlKey:true,isComposing:true});key(document.body,",",{ctrlKey:true,keyCode:229});key(document.body,",",{ctrlKey:true,repeat:true});
 key(document.body,"b",{ctrlKey:true,shiftKey:true,altKey:true});expect(mockOpen).not.toHaveBeenCalled();expect(mockBrightness).not.toHaveBeenCalled();
 key(document.body,",",{ctrlKey:true});expect(mockOpen).toHaveBeenCalledWith("settings");
 key(document.body,"b",{ctrlKey:true,shiftKey:true});expect(mockBrightness).toHaveBeenCalledTimes(1);
 key(document.body,"b",{metaKey:true,shiftKey:true});expect(mockOpen).toHaveBeenLastCalledWith("browser");
 key(document.body,"Tab",{ctrlKey:true});expect(screen.getByTestId("mission")).toHaveTextContent("true");
 key(document.body,"Tab",{ctrlKey:true});expect(screen.getByTestId("mission")).toHaveTextContent("false");
 key(document.body,"f",{ctrlKey:true,shiftKey:true});expect(screen.getByTestId("focus")).toHaveTextContent("true");
});
test("actual command palette owns focus, consumes Escape once and restores actual opener",async()=>{
 render(<Fixture/>);const input=await search();expect(document.activeElement).toBe(input);
 key(input,"Escape",{isComposing:true});expect(screen.getByRole("combobox",{name:"Command palette search"})).toBeInTheDocument();
 key(input,"Escape");expect(screen.queryByRole("combobox",{name:"Command palette search"})).not.toBeInTheDocument();expect(document.activeElement).toBe(screen.getByRole("button",{name:"Open search"}));
});
test("focused command palette respects composition Enter and repeated Enter; ordinary Arrow and Enter open selected app once",async()=>{
 render(<Fixture/>);const input=await search();
 key(input,"Enter",{isComposing:true});key(input,"Enter",{repeat:true});expect(mockOpen).not.toHaveBeenCalled();expect(mockExecute).not.toHaveBeenCalled();
 const list=within(screen.getByRole("listbox",{name:"Search results"}));
 const selected=()=>list.getAllByRole("option").find(e=>e.getAttribute("aria-selected")==="true");
 expect(selected()).toBeTruthy();key(input,"ArrowDown");expect(input.getAttribute("aria-activedescendant")).toBe(selected().id);
 for(let i=0;i<50;i++)key(input,"ArrowUp",{repeat:true});
 expect(input.getAttribute("aria-activedescendant")).toBe(selected().id);
 expect(selected()).toHaveTextContent("Notes");key(input,"Enter");expect(mockOpen).toHaveBeenCalledTimes(1);expect(mockOpen).toHaveBeenCalledWith("notes");
});
test("closing/reopening palette has no delayed focus steal; background shortcuts stay inactive while palette open",async()=>{
 jest.useFakeTimers();render(<Fixture/>);let input=await search();
 key(document.body,",",{ctrlKey:true});expect(mockOpen).not.toHaveBeenCalled();
 const outside=screen.getByRole("button",{name:"Outside focus"});outside.focus();key(document.body,"Escape");
 expect(document.activeElement).toBe(outside);
 act(()=>jest.advanceTimersByTime(100));expect(document.activeElement).toBe(outside);
 input=await search();expect(document.activeElement).toBe(input);
 key(input,"Escape");act(()=>jest.advanceTimersByTime(100));expect(document.activeElement).toBe(screen.getByRole("button",{name:"Open search"}));
});
test("composition on a directly focused result does not activate it; normal Enter activates once",async()=>{
 render(<Fixture/>);await search();const result=screen.getByRole("option",{name:/Notes/});result.focus();
 key(result,"Enter",{isComposing:true});key(result," ",{repeat:true});expect(mockOpen).not.toHaveBeenCalled();
 key(result,"Enter");expect(mockOpen).toHaveBeenCalledTimes(1);expect(mockOpen).toHaveBeenCalledWith("notes");
});

test("mounted closed Spotlight does not consume Ctrl/Meta K; the command palette opens once",async()=>{
 render(<Fixture/>);const outside=screen.getByRole("button",{name:"Outside focus"});outside.focus();
 const appInput=screen.getByRole("textbox",{name:"App text"});
 expect(key(appInput,"k",{ctrlKey:true})).toBe(true);
 expect(screen.queryByRole("combobox",{name:"Command palette search"})).not.toBeInTheDocument();
 await act(async()=>{expect(key(outside,"k",{ctrlKey:true})).toBe(false);});
 let input=screen.getByRole("combobox",{name:"Command palette search"});
 expect(document.activeElement).toBe(input);
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
 expect(key(input,"K",{metaKey:true})).toBe(false);
 expect(screen.getAllByRole("combobox",{name:"Command palette search"})).toHaveLength(1);
 key(input,"Escape");expect(document.activeElement).toBe(outside);
 await act(async()=>{expect(key(outside,"K",{metaKey:true})).toBe(false);});
 input=screen.getByRole("combobox",{name:"Command palette search"});
 expect(document.activeElement).toBe(input);
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
});
test("Spotlight button opens app search, central shortcuts close Spotlight only and restore its opener",()=>{
 render(<Fixture/>);const opener=screen.getByRole("button",{name:"Open Spotlight"});opener.focus();fireEvent.click(opener);
 let input=screen.getByPlaceholderText("Search apps…");expect(document.activeElement).toBe(input);
 expect(screen.queryByRole("combobox",{name:"Command palette search"})).not.toBeInTheDocument();
 key(input,"k",{ctrlKey:true,isComposing:true});key(input,"k",{ctrlKey:true,repeat:true});
 expect(screen.getByPlaceholderText("Search apps…")).toBe(input);
 key(document.body,",",{ctrlKey:true});key(document.body,"b",{ctrlKey:true,shiftKey:true});key(document.body,"Tab",{ctrlKey:true});
 expect(mockOpen).not.toHaveBeenCalled();expect(mockBrightness).not.toHaveBeenCalled();
 expect(screen.getByTestId("mission")).toHaveTextContent("false");
 expect(key(input,"K",{metaKey:true})).toBe(false);
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
 expect(screen.queryByRole("combobox",{name:"Command palette search"})).not.toBeInTheDocument();
 expect(document.activeElement).toBe(opener);
 fireEvent.click(opener);input=screen.getByPlaceholderText("Search apps…");
 expect(key(input,"Escape",{isComposing:true})).toBe(true);expect(screen.getByPlaceholderText("Search apps…")).toBe(input);
 expect(key(input,"Escape")).toBe(false);expect(document.activeElement).toBe(opener);
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
 fireEvent.click(opener);input=screen.getByPlaceholderText("Search apps…");
 expect(key(input,"k",{ctrlKey:true})).toBe(false);expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
});
test("Spotlight preserves keyboard navigation and ordinary app activation without delayed focus theft",()=>{
 jest.useFakeTimers();render(<Fixture/>);const opener=screen.getByRole("button",{name:"Open Spotlight"});opener.focus();fireEvent.click(opener);
 let input=screen.getByPlaceholderText("Search apps…");key(input,"ArrowDown");
 key(input,"Enter",{isComposing:true});key(input,"Enter",{repeat:true});expect(mockOpen).not.toHaveBeenCalled();
 key(input,"Enter");expect(mockOpen).toHaveBeenCalledTimes(1);expect(mockOpen).toHaveBeenCalledWith("voice");
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
 expect(document.activeElement).toBe(opener);
 fireEvent.click(opener);input=screen.getByPlaceholderText("Search apps…");
 const outside=screen.getByRole("button",{name:"Outside focus"});outside.focus();key(outside,"Escape");
 act(()=>jest.advanceTimersByTime(100));expect(document.activeElement).toBe(outside);
});
test("when both panels are mounted, the top Spotlight closes alone and palette retains its focus",async()=>{
 render(<Fixture/>);const palette=await search();expect(document.activeElement).toBe(palette);
 act(()=>window.dispatchEvent(new CustomEvent("cortex:open-spotlight")));
 const spotlight=screen.getByPlaceholderText("Search apps…");expect(document.activeElement).toBe(spotlight);
 expect(key(spotlight,"Escape")).toBe(false);
 expect(screen.queryByPlaceholderText("Search apps…")).not.toBeInTheDocument();
 expect(screen.getByRole("combobox",{name:"Command palette search"})).toBe(palette);
 expect(document.activeElement).toBe(palette);
 key(palette,"Escape");expect(screen.queryByRole("combobox",{name:"Command palette search"})).not.toBeInTheDocument();
});
