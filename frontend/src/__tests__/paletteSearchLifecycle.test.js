import React,{useState} from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import CommandPalette from "../components/CommandPalette";
import {api,taskBoardApi,memoryBoardApi,clipboardBoardApi,getAuthToken} from "../lib/api";
let mockOS;
const mockOpen=jest.fn(),mockExecute=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),api:{get:jest.fn()},taskBoardApi:{list:jest.fn()},memoryBoardApi:{list:jest.fn()},clipboardBoardApi:{list:jest.fn()}}));
jest.mock("../lib/cortexActions",()=>({parseActions:()=>[],executeActions:(...args)=>mockExecute(...args),buildActionSummary:()=>""}));
jest.mock("../lib/soundEngine",()=>({playKeyTick:jest.fn(),playWindowOpen:jest.fn()}));
jest.mock("../lib/apps",()=>({APPS:[{id:"notes",name:"Notes",group:"Work"},{id:"tasks",name:"Tasks",group:"Work"},{id:"memory",name:"Memory",group:"Work"},{id:"clipboard",name:"Clipboard",group:"Work"}]}));
const board=(items=[],more=false,invalid=0)=>({schema:1,limit:200,has_more:more,invalid_count:invalid,items});
const note=(title,id="n")=>({id,title,content:"fixture text",unrelated:"not searchable"});
const task={id:"t",title:"Fixture task",description:"fixture task body",status:"todo",status_editable:true,priority:null};
const memory={id:"m",title:"Fixture memory",content:"fixture detail",category:"Projects",importance_score:.5,pinned:false,never_forget:false,created_at:null,updated_at:null,last_used:null,use_count:null,indexing:"keyword_only"};
const snippet={id:"c",content:"Fixture clipboard body",label:"Fixture clip",created_at:null};
const defer=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
function Fixture(){
 const [paletteOpen,setPaletteOpen]=useState(false);
 mockOS={paletteOpen,setPaletteOpen,openApp:mockOpen,windows:[]};
 return <><button onClick={()=>setPaletteOpen(true)}>Open search</button><button onClick={()=>setPaletteOpen(false)}>Close search</button><CommandPalette/></>;
}
const open=()=>fireEvent.click(screen.getByRole("button",{name:"Open search"}));
const close=()=>fireEvent.click(screen.getByRole("button",{name:"Close search"}));
const input=()=>screen.getByRole("combobox",{name:"Command palette search"});
const query=value=>fireEvent.change(input(),{target:{value}});
const results=()=>within(screen.getByRole("listbox",{name:"Search results"}));
const change=(scope,storage=false)=>act(()=>{getAuthToken.mockReturnValue(scope);window.dispatchEvent(storage?new StorageEvent("storage",{key:"omniverse_token"}):new Event("omniverse:auth-changed"));});
beforeEach(()=>{
 localStorage.clear();getAuthToken.mockReturnValue("A");
 api.get.mockReset().mockResolvedValue({data:[]});taskBoardApi.list.mockReset().mockResolvedValue(board());
 memoryBoardApi.list.mockReset().mockResolvedValue(board());clipboardBoardApi.list.mockReset().mockResolvedValue(board());
 mockOpen.mockClear();mockExecute.mockClear();
 Element.prototype.scrollIntoView=jest.fn();window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
});
afterEach(()=>{localStorage.clear();jest.useRealTimers();});
test("uses four authenticated reads and validates canonical board records; private snippets only after a query",async()=>{
 api.get.mockResolvedValue({data:[note("Fixture note")]});taskBoardApi.list.mockResolvedValue(board([task]));
 memoryBoardApi.list.mockResolvedValue(board([memory]));clipboardBoardApi.list.mockResolvedValue(board([snippet]));
 render(<Fixture/>);open();await screen.findByText(/Workspace search ready/);
 const config=api.get.mock.calls[0][1];expect(api.get).toHaveBeenCalledWith("/notes",{expectedAuthScope:"A",signal:expect.any(AbortSignal)});
 for(const source of [taskBoardApi,memoryBoardApi,clipboardBoardApi])expect(source.list).toHaveBeenCalledWith("A",config.signal);
 expect(results().queryByRole("option",{name:/Fixture note/})).not.toBeInTheDocument();
 query("fixture");
 for(const label of [/Fixture note/,/Fixture task/,/Fixture memory/,/Fixture clip/])expect(results().getByRole("option",{name:label})).toBeInTheDocument();
 query("not searchable");expect(results().getAllByRole("option")).toHaveLength(1);
});
test("closes on account transition, retires A/B/A requests and clears query and recent searches",async()=>{
 const old=defer(),middle=defer();
 api.get.mockReturnValueOnce(old.promise).mockReturnValueOnce(middle.promise).mockResolvedValueOnce({data:[note("Fresh A fixture")]});
 render(<Fixture/>);open();query("old fixture");const a=api.get.mock.calls[0][1].signal;
 change("B");expect(a.aborted).toBe(true);expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
 open();const b=api.get.mock.calls[1][1].signal;query("middle fixture");change("A",true);expect(b.aborted).toBe(true);
 open();expect(input()).toHaveValue("");query("fixture");await screen.findByText("Fresh A fixture");
 await act(async()=>{old.resolve({data:[note("Stale A fixture")]});middle.resolve({data:[note("Stale B fixture")]});});
 expect(results().queryByRole("option",{name:/Stale/})).not.toBeInTheDocument();
 expect(results().getByRole("option",{name:/Fresh A fixture/})).toBeInTheDocument();
});
test("close and reopen same account does not show an earlier snapshot or accept late completion",async()=>{
 api.get.mockResolvedValueOnce({data:[note("Earlier fixture")]});const late=defer();api.get.mockReturnValueOnce(late.promise).mockResolvedValueOnce({data:[note("Current fixture")]});
 render(<Fixture/>);open();query("fixture");await screen.findByText("Earlier fixture");close();open();query("fixture");
 expect(screen.queryByText("Earlier fixture")).not.toBeInTheDocument();const aborted=api.get.mock.calls[1][1].signal;
 close();expect(aborted.aborted).toBe(true);open();query("fixture");await screen.findByText("Current fixture");
 await act(async()=>late.resolve({data:[note("Retired fixture")]}));expect(screen.queryByText("Retired fixture")).not.toBeInTheDocument();
});
test("malformed data and partial results remain honest while independently valid records stay searchable",async()=>{
 api.get.mockResolvedValue({data:[note("Duplicate fixture"),note("Duplicate second"),note("Valid fixture","valid"),{id:"x",title:"Invalid fixture",content:42}]});
 taskBoardApi.list.mockResolvedValue({items:[task]});memoryBoardApi.list.mockRejectedValue(Error("offline"));clipboardBoardApi.list.mockResolvedValue(board([snippet],true));
 render(<Fixture/>);open();await screen.findByText(/Workspace results partial or unavailable/);query("fixture");
 expect(results().getByRole("option",{name:/Valid fixture/})).toBeInTheDocument();expect(results().getByRole("option",{name:/Fixture clip/})).toBeInTheDocument();
 for(const label of [/Duplicate/,/Invalid fixture/,/Fixture task/,/Fixture memory/])expect(results().queryByRole("option",{name:label})).not.toBeInTheDocument();
});
test("signed out does not hydrate; legacy storage remains untouched; recent searches are session-only",async()=>{
 const legacy={"omni_palette_recent":JSON.stringify(["legacy fixture"]),"omniverse_cortex_timeline":JSON.stringify([{type:"url_visit",url:"https://example.invalid/fixture"}]),"omniverse_cortex_snapshots":JSON.stringify({"legacy fixture":{windows:[]}})};
 for(const [key,value] of Object.entries(legacy))localStorage.setItem(key,value);
 getAuthToken.mockReturnValue(null);render(<Fixture/>);open();await screen.findByText(/Sign in for workspace search/);
 expect(api.get).not.toHaveBeenCalled();expect(taskBoardApi.list).not.toHaveBeenCalled();query("fixture");expect(results().queryByRole("option",{name:/legacy fixture/})).not.toBeInTheDocument();
 change("A");open();await screen.findByText(/Workspace search ready/);query("notes");fireEvent.click(results().getByRole("option",{name:/^Notes/}));expect(mockOpen).toHaveBeenCalledWith("notes");
 open();expect(within(screen.getByLabelText("Session recent searches")).getByRole("button",{name:"notes"})).toBeInTheDocument();
 change("B");open();await screen.findByText(/Workspace search ready/);expect(screen.queryByLabelText("Session recent searches")).not.toBeInTheDocument();
 expect(mockExecute).not.toHaveBeenCalled();for(const [key,value] of Object.entries(legacy))expect(localStorage.getItem(key)).toBe(value);
});
test("unresolved reads reach a bounded unavailable state and cannot publish after timeout",async()=>{
 jest.useFakeTimers();const late=defer();api.get.mockReturnValue(late.promise);
 render(<Fixture/>);open();query("fixture");expect(screen.getByRole("status")).toHaveTextContent("Loading your workspace");
 const signal=api.get.mock.calls[0][1].signal;await act(async()=>jest.advanceTimersByTime(12000));
 expect(signal.aborted).toBe(true);expect(screen.getByRole("status")).toHaveTextContent("Workspace results partial or unavailable");
 await act(async()=>late.resolve({data:[note("Late fixture")]}));expect(screen.queryByText("Late fixture")).not.toBeInTheDocument();
});
