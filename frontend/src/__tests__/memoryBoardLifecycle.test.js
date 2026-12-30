import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import Memory from "../apps/Memory";
import {memoryBoardApi,getAuthToken} from "../lib/api";
import {normalizeMemoryBoard,normalizeMemoryTimeline,memoryStats} from "../lib/memoryBoardEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),memoryBoardApi:{list:jest.fn(),legacyList:jest.fn(),create:jest.fn(),patch:jest.fn(),remove:jest.fn(),timeline:jest.fn()}}));
const row={id:"fixture",title:"Circuit study",content:"Fixture notes",category:"Other",importance_score:.5,pinned:false,never_forget:false,
created_at:"2026-12-30T12:00:00Z",updated_at:"2026-12-30T12:00:00Z",last_used:null,use_count:0,indexing:"legacy_unknown"};
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,limit:200,has_more,invalid_count});
const fields={title:"Circuit study",content:"Fixture notes",category:"Other",importance_score:.5,pinned:false,never_forget:false};
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 getAuthToken.mockReturnValue("fixture-A");memoryBoardApi.list.mockResolvedValue(board([row]));memoryBoardApi.timeline.mockResolvedValue({schema:1,status:"incomplete",days:null});
});
test("memory snapshot preserves exact text and unknown values, rejects duplicates and malformed items",()=>{
 const a={...row,content:"  example 😀\r\n  ",use_count:null,created_at:null};
 const snap=normalizeMemoryBoard(board([a],true,1));expect(snap.items[0]).toEqual(a);
 expect(memoryStats(snap)).toMatchObject({partial:true,total:1,total_uses:0});
 expect(normalizeMemoryBoard(board([a,a]))).toBeNull();
 expect(normalizeMemoryBoard(board([{...a,pinned:1}]))).toBeNull();
 expect(normalizeMemoryBoard(board([{...a,updated_at:"bad"}]))).toBeNull();
 expect(normalizeMemoryBoard(board([a],false,200))).toBeNull();
});
test("UTC timeline validates all 364 contiguous days and exact recorded totals",()=>{
 const first=Date.parse("2026-01-01T00:00:00Z");
 const days=Array.from({length:364},(_,i)=>({date:new Date(first+i*86400000).toISOString().slice(0,10),count:i===3?2:0}));
 const data={schema:1,status:"complete",days,start_date:days[0].date,end_date:days.at(-1).date,total_active_days:1,total_retrievals:2,max_count:2};
 expect(normalizeMemoryTimeline(data).total_retrievals).toBe(2);
 expect(normalizeMemoryTimeline({...data,total_retrievals:3})).toBeNull();
 expect(normalizeMemoryTimeline({...data,days:[days[0],...days.slice(0,363)]})).toBeNull();
 expect(normalizeMemoryTimeline({schema:1,status:"incomplete",days:null})).toBeNull();
});
test("failed initial read never masquerades as empty; scoped Retry recovers",async()=>{
 memoryBoardApi.list.mockRejectedValueOnce(Error("offline"));
 render(<Memory/>);await screen.findByText(/Memory unavailable/);
 expect(screen.queryByText(/No memories in/)).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Retry"}));await screen.findByRole("button",{name:"Circuit study"});
 expect(memoryBoardApi.list.mock.calls[1][0]).toBe("fixture-A");
});
test("actual card accessibility and partial empty-state truth",async()=>{
 memoryBoardApi.list.mockResolvedValue(board([row],true,1));
 render(<Memory/>);const title=await screen.findByRole("button",{name:"Circuit study"});
 expect(title).toHaveAttribute("aria-expanded","false");fireEvent.click(title);
 expect(title).toHaveAttribute("aria-expanded","true");expect(screen.getByText("Fixture notes")).toBeInTheDocument();
 expect(screen.getByText(/Partial snapshot/)).toBeInTheDocument();
 fireEvent.change(screen.getByPlaceholderText("Search memories..."),{target:{value:"no match"}});
 expect(screen.getByText(/No matching records in this partial snapshot/)).toBeInTheDocument();
});
test("explicit keyword-only create retries exact UUID and preserves text",async()=>{
 memoryBoardApi.create.mockRejectedValueOnce(Error("lost receipt")).mockImplementationOnce(async payload=>({...row,...payload,id:"saved",indexing:"keyword_only"}));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});
 fireEvent.click(screen.getByRole("button",{name:"Store"}));
 const dialog=await screen.findByRole("dialog",{name:"New Memory"});
 expect(within(dialog).getByText(/without external embedding/)).toBeInTheDocument();
 fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory title"}),{target:{value:"Title"}});
 fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"  Example 😀\n  "}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));
 await within(dialog).findByRole("alert");
 await waitFor(()=>expect(within(dialog).getByRole("button",{name:"Save"})).toBeEnabled());
 const first=memoryBoardApi.create.mock.calls[0][0];expect(first.content).toBe("  Example 😀\n  ");expect(first.operation_id).toMatch(/^[0-9a-f-]{36}$/);
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));
 await screen.findByText("Memory change confirmed");expect(memoryBoardApi.create.mock.calls[1][0]).toEqual(first);
 expect(memoryBoardApi.create.mock.calls[0][1]).toBe("fixture-A");
});
test("uncertain create cannot replay with changed content; user can review original",async()=>{
 memoryBoardApi.create.mockRejectedValue(Error("unknown"));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Store"}));
 const dialog=await screen.findByRole("dialog",{name:"New Memory"});
 fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Original"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));await within(dialog).findByRole("alert");
 await waitFor(()=>expect(within(dialog).getByRole("button",{name:"Save"})).toBeEnabled());
 fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Different"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));expect(within(dialog).getByRole("alert")).toHaveTextContent(/original details/);
 expect(memoryBoardApi.create).toHaveBeenCalledTimes(1);
 fireEvent.click(within(dialog).getByRole("button",{name:"Cancel"}));
 fireEvent.click(screen.getByRole("button",{name:"Review original save"}));
 expect(within(await screen.findByRole("dialog",{name:"New Memory"})).getByRole("textbox",{name:"Memory content"})).toHaveValue("Original");
});
test("pin and explicit content edit use narrow expected fields, not full memory replacement",async()=>{
 memoryBoardApi.patch.mockResolvedValueOnce({...row,pinned:true}).mockResolvedValueOnce({...row,pinned:true,content:"Edited",indexing:"keyword_only"});
 memoryBoardApi.list.mockResolvedValueOnce(board([row])).mockResolvedValue(board([{...row,pinned:true}]));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});
 fireEvent.click(screen.getByRole("button",{name:"Pin"}));await screen.findByText("Memory change confirmed");
 expect(memoryBoardApi.patch).toHaveBeenNthCalledWith(1,"fixture",{expected:{pinned:false},changes:{pinned:true}},"fixture-A",expect.any(AbortSignal));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Edit"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Edit"}));
 const dialog=await screen.findByRole("dialog",{name:"Edit Memory"});fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Edited"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));
 await waitFor(()=>expect(memoryBoardApi.patch).toHaveBeenCalledTimes(2));
 expect(memoryBoardApi.patch).toHaveBeenNthCalledWith(2,"fixture",{expected:{content:"Fixture notes"},changes:{content:"Edited"}},"fixture-A",expect.any(AbortSignal));
 await screen.findByText("Memory change confirmed");
});
test("delete requires explicit exact record confirmation; mismatched receipt never says success",async()=>{
 memoryBoardApi.remove.mockResolvedValueOnce({ok:true,id:"wrong"}).mockResolvedValueOnce({ok:true,id:"fixture"});
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});
 fireEvent.click(screen.getByRole("button",{name:"Delete"}));const dialog=await screen.findByRole("alertdialog");
 expect(memoryBoardApi.remove).not.toHaveBeenCalled();fireEvent.click(within(dialog).getByRole("button",{name:"Cancel"}));
 expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Delete"}));fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Delete memory"}));
 await screen.findByText(/Change not confirmed/);expect(screen.queryByText("Memory change confirmed")).not.toBeInTheDocument();
 expect(memoryBoardApi.remove).toHaveBeenNthCalledWith(1,"fixture",{expected:fields},"fixture-A",expect.any(AbortSignal));
 await waitFor(()=>expect(screen.getByRole("button",{name:"Delete"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Delete"}));fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Delete memory"}));
 await screen.findByText("Memory change confirmed");
});
test("cross-account mutation and draft clears; late receipt ignored",async()=>{
 let finish;memoryBoardApi.create.mockImplementationOnce(()=>new Promise(r=>finish=r));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Store"}));
 const dialog=await screen.findByRole("dialog",{name:"New Memory"});fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Private A fixture"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));const call=memoryBoardApi.create.mock.calls[0];
 memoryBoardApi.list.mockResolvedValue(board([{...row,id:"other",title:"Account B fixture"}]));
 act(()=>{getAuthToken.mockReturnValue("fixture-B");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await screen.findByRole("button",{name:"Account B fixture"});expect(screen.queryByRole("dialog")).not.toBeInTheDocument();expect(call[2].aborted).toBe(true);
 await act(async()=>finish({...row,...call[0],id:"late",indexing:"keyword_only"}));expect(screen.queryByText("Memory change confirmed")).not.toBeInTheDocument();
});
test("queued cross-tab identity event aborts mutation even when token returned",async()=>{
 let finish;memoryBoardApi.patch.mockImplementationOnce(()=>new Promise(r=>finish=r));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Pin"}));const call=memoryBoardApi.patch.mock.calls[0];
 act(()=>window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"fixture-A",newValue:"fixture-B"})));
 expect(call[3].aborted).toBe(true);
 await screen.findByRole("button",{name:"Circuit study"});await act(async()=>finish({...row,pinned:true}));
 expect(screen.queryByText("Memory change confirmed")).not.toBeInTheDocument();
});
test("strength reports partial visible counts and timeline failure truthfully",async()=>{
 memoryBoardApi.list.mockResolvedValue(board([{...row,use_count:null}],true,1));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Strength"}));
 await screen.findByText(/^known retrievals in shown records$/);
 expect(screen.getByText(/No known retrievals in shown records/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Timeline"}));await screen.findByText(/Timeline unavailable or incomplete/);
 expect(memoryBoardApi.timeline.mock.calls[0][0]).toBe("fixture-A");
});

test("matching fields with wrong operation identity are not confirmed",async()=>{
 memoryBoardApi.create.mockImplementationOnce(async payload=>({...row,...payload,id:"different",indexing:"keyword_only",operation_id:"different-operation"}));
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Store"}));
 const dialog=await screen.findByRole("dialog",{name:"New Memory"});fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Fixture content"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));await within(dialog).findByRole("alert");
 expect(screen.queryByText("Memory change confirmed")).not.toBeInTheDocument();expect(memoryBoardApi.create).toHaveBeenCalledTimes(1);
});
test("no secure operation ID sends no memory create",async()=>{
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:{}});
 render(<Memory/>);await screen.findByRole("button",{name:"Circuit study"});fireEvent.click(screen.getByRole("button",{name:"Store"}));
 const dialog=await screen.findByRole("dialog",{name:"New Memory"});fireEvent.change(within(dialog).getByRole("textbox",{name:"Memory content"}),{target:{value:"Fixture"}});
 fireEvent.click(within(dialog).getByRole("button",{name:"Save"}));expect(within(dialog).getByRole("alert")).toHaveTextContent(/Secure memory operation identity unavailable/);
 expect(memoryBoardApi.create).not.toHaveBeenCalled();
});

test("older memory backend has scoped read-only fallback, no legacy writes or raw vector view",async()=>{
 memoryBoardApi.list.mockRejectedValue({response:{status:404}});
 memoryBoardApi.legacyList.mockResolvedValue([{...row,embedding:[1,2],source_message:"synthetic origin",user_id:"fixture-A"}]);
 render(<Memory/>);await screen.findByText(/Older memory server: read-only view/);
 expect(screen.getByRole("button",{name:"Circuit study"})).toBeInTheDocument();
 for(const name of ["Store","Pin","Edit","Delete"])expect(screen.getByRole("button",{name})).toBeDisabled();
 expect(memoryBoardApi.legacyList).toHaveBeenCalledWith("fixture-A",expect.any(AbortSignal));
 expect(memoryBoardApi.create).not.toHaveBeenCalled();expect(memoryBoardApi.patch).not.toHaveBeenCalled();expect(memoryBoardApi.remove).not.toHaveBeenCalled();
 expect(screen.queryByText("synthetic origin")).not.toBeInTheDocument();
});
test("auth or network failure never falls back to legacy memory",async()=>{
 memoryBoardApi.list.mockRejectedValue({response:{status:401}});render(<Memory/>);await screen.findByText(/Memory unavailable/);
 expect(memoryBoardApi.legacyList).not.toHaveBeenCalled();
});
