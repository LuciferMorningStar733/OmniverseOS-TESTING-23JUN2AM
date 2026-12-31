import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import Notes from "../apps/Notes";
import ProjectDNA from "../apps/ProjectDNA";
import {api,crud,getAuthToken} from "../lib/api";
import {projectsApi,decisionsApi} from "../lib/intelligenceApi";
jest.mock("../components/GhostTextArea",()=>props=><textarea data-testid={props["data-testid"]} placeholder={props.placeholder} value={props.value} onChange={props.onChange}/>);
jest.mock("../lib/api",()=>{const c={list:jest.fn(),create:jest.fn(),remove:jest.fn()};return {api:{patch:jest.fn()},crud:()=>c,getAuthToken:jest.fn()};});
jest.mock("../lib/intelligenceApi",()=>({projectsApi:{list:jest.fn(),update:jest.fn(),create:jest.fn(),remove:jest.fn()},decisionsApi:{list:jest.fn(),create:jest.fn(),update:jest.fn(),remove:jest.fn()}}));
let sequence=0;
const fixtureNotes=()=>[{id:"one",title:"Note A",content:"First body",color:"#00F0FF"},{id:"two",title:"Note B",content:"Second body",color:"#00F0FF"}];
const fixtureProjects=()=>["one","two"].map((id,i)=>({id,name:"Project "+(i?"B":"A"),description:"Description "+id,roadmap:"Roadmap "+id,goals:[],color:"#00F0FF",icon:"fa-code",status:"active"}));
beforeEach(()=>{
 window.matchMedia=jest.fn().mockImplementation(q=>({matches:false,media:q,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn(),dispatchEvent:jest.fn()}));
 jest.clearAllMocks();getAuthToken.mockReturnValue("test-"+(++sequence));window.dispatchEvent(new Event("omniverse:auth-changed"));
 crud("notes").list.mockResolvedValue(fixtureNotes());projectsApi.list.mockResolvedValue(fixtureProjects());
 api.patch.mockImplementation(async(path,p)=>({data:{...fixtureNotes().find(n=>path.endsWith(n.id)),...p,updated_at:"2026-12-30T10:00:00Z"}}));
 projectsApi.update.mockImplementation(async(id,p)=>({...fixtureProjects().find(n=>n.id===id),...p,updated_at:"2026-12-30T10:00:00Z"}));
});
afterEach(()=>{getAuthToken.mockReturnValue(null);window.dispatchEvent(new Event("omniverse:auth-changed"));});
test("Notes rapid field edits survive selection changes and both notes save",async()=>{
 render(<Notes/>);await screen.findByDisplayValue("Note A");
 fireEvent.change(screen.getByDisplayValue("Note A"),{target:{value:"Edited title"}});
 fireEvent.change(screen.getByTestId("note-content"),{target:{value:"Edited body"}});
 fireEvent.click(screen.getByRole("button",{name:/Note B/}));
 await screen.findByDisplayValue("Note B");
 fireEvent.change(screen.getByTestId("note-content"),{target:{value:"B edited"}});
 await waitFor(()=>expect(api.patch).toHaveBeenCalledTimes(2),{timeout:3000});
 expect(api.patch).toHaveBeenCalledWith("/notes/one",{title:"Edited title",content:"Edited body"},{expectedAuthScope:expect.any(String)});
 expect(api.patch).toHaveBeenCalledWith("/notes/two",{content:"B edited"},{expectedAuthScope:expect.any(String)});
 expect(await screen.findByDisplayValue("B edited")).toBeInTheDocument();
});
test("Notes unconfirmed draft survives app close and retry, with explicit recovery copy",async()=>{
 api.patch.mockRejectedValueOnce(Error("offline"));
 const r=render(<Notes/>);await screen.findByDisplayValue("Note A");
 fireEvent.change(screen.getByTestId("note-content"),{target:{value:"Unsaved private text"}});
 fireEvent.click(screen.getByRole("button",{name:"Save now"}));
 await screen.findByText("Save unconfirmed");expect(screen.getByRole("button",{name:"Download recovery copy"})).toBeInTheDocument();
 r.unmount();render(<Notes/>);await screen.findByDisplayValue("Unsaved private text");
 fireEvent.click(screen.getByRole("button",{name:"Retry save"}));
 await screen.findByText("Saved");expect(api.patch.mock.calls[1]).toEqual(["/notes/one",{content:"Unsaved private text"},{expectedAuthScope:expect.any(String)}]);
});
test("ProjectDNA merges description and roadmap and old receipt cannot change active project",async()=>{
 render(<ProjectDNA/>);await screen.findByDisplayValue("Description one");
 fireEvent.change(screen.getByPlaceholderText("What is this project about?"),{target:{value:"Alpha description"}});
 fireEvent.change(screen.getByPlaceholderText("High-level roadmap or milestones…"),{target:{value:"Alpha roadmap"}});
 fireEvent.click(screen.getByRole("button",{name:/Project B/}));
 await screen.findByDisplayValue("Description two");
 fireEvent.change(screen.getByPlaceholderText("What is this project about?"),{target:{value:"Bravo description"}});
 await waitFor(()=>expect(projectsApi.update).toHaveBeenCalledTimes(2),{timeout:3000});
 expect(projectsApi.update).toHaveBeenCalledWith("one",{description:"Alpha description",roadmap:"Alpha roadmap"},expect.any(String));
 expect(projectsApi.update).toHaveBeenCalledWith("two",{description:"Bravo description"},expect.any(String));
 expect(screen.getByDisplayValue("Bravo description")).toBeInTheDocument();
});
test("ProjectDNA failed list is unavailable, not a fake empty workspace",async()=>{
 projectsApi.list.mockRejectedValueOnce(Error("offline"));render(<ProjectDNA/>);
 await screen.findByRole("button",{name:/Projects unavailable/});
 expect(screen.queryByText("No projects yet.")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:/Projects unavailable/}));await screen.findByDisplayValue("Description one");
});
test("StrictMode stale Notes list does not replace newer list",async()=>{
 let old;crud("notes").list.mockImplementationOnce(()=>new Promise(r=>{old=r;})).mockResolvedValueOnce(fixtureNotes());
 render(<React.StrictMode><Notes/></React.StrictMode>);await screen.findByDisplayValue("Note A");
 await act(async()=>old([{...fixtureNotes()[0],title:"stale"}]));expect(screen.queryByDisplayValue("stale")).not.toBeInTheDocument();
});
test("Notes footer counts visible Unicode characters instead of UTF-16 units",async()=>{
 const mixed="A😀e\u0301👨‍👩‍👧‍👦";crud("notes").list.mockResolvedValue([{...fixtureNotes()[0],content:mixed},fixtureNotes()[1]]);
 render(<Notes/>);await screen.findByDisplayValue("Note A");expect(screen.getByTestId("note-content")).toHaveValue(mixed);
 expect(screen.getByText("4 chars",{exact:true})).toBeInTheDocument();expect(screen.queryByText(`${mixed.length} chars`,{exact:true})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:/Note B/}));await screen.findByDisplayValue("Note B");expect(screen.getByText("11 chars",{exact:true})).toBeInTheDocument();expect(api.patch).not.toHaveBeenCalled();
});

test("Notes fallback labels code points honestly without segmenter",async()=>{
 const saved=Intl.Segmenter;
 try{
  Intl.Segmenter=undefined;
  const mixed="A😀e\u0301👨‍👩‍👧‍👦";crud("notes").list.mockResolvedValue([{...fixtureNotes()[0],content:mixed},fixtureNotes()[1]]);
  render(<Notes/>);await screen.findByDisplayValue("Note A");
  expect(screen.getByText("11 code points",{exact:true})).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:/Note B/}));await screen.findByDisplayValue("Note B");
  expect(screen.getByText("11 chars",{exact:true})).toBeInTheDocument();expect(api.patch).not.toHaveBeenCalled();
 }finally{Intl.Segmenter=saved;}
});
test("Notes bounds segmentation work for long Unicode drafts and labels fallback",async()=>{
 const long="😀".repeat(8193);crud("notes").list.mockResolvedValue([{...fixtureNotes()[0],content:long},fixtureNotes()[1]]);
 render(<Notes/>);await screen.findByDisplayValue("Note A");
 expect(screen.getByText("16386 UTF-16 units",{exact:true})).toBeInTheDocument();expect(api.patch).not.toHaveBeenCalled();
});

test("ProjectDNA list distinguishes future, unavailable and old recorded update times",async()=>{
 const now=new Date(2027,0,1,12).getTime(),clock=jest.spyOn(Date,"now").mockReturnValue(now),base=fixtureProjects()[0];
 projectsApi.list.mockResolvedValue([
  {...base,id:"future",name:"Future fixture",updated_at:new Date(2027,0,2,12).toISOString()},
  {...base,id:"invalid",name:"Invalid fixture",updated_at:"not-a-date"},
  {...base,id:"missing",name:"Missing fixture",updated_at:null},
  {...base,id:"old",name:"Old fixture",updated_at:new Date(2025,5,15,12).toISOString()},
  {...base,id:"recent",name:"Recent fixture",updated_at:new Date(now-5*60000).toISOString()},
 ]);
 try{
  render(<ProjectDNA/>);const future=await screen.findByRole("button",{name:/Future fixture/});
  expect(future).toHaveTextContent("Future timestamp");expect(future).not.toHaveTextContent("just now");
  expect(screen.getByRole("button",{name:/Invalid fixture/})).toHaveTextContent("Timestamp unavailable");expect(screen.getByRole("button",{name:/Invalid fixture/})).not.toHaveTextContent("Invalid Date");
  expect(screen.getByRole("button",{name:/Missing fixture/})).toHaveTextContent("Time not recorded");
  expect(screen.getByRole("button",{name:/Old fixture/})).toHaveTextContent(new Date(2025,5,15,12).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}));
  expect(screen.getByRole("button",{name:/Recent fixture/})).toHaveTextContent("5m ago");expect(projectsApi.update).not.toHaveBeenCalled();expect(projectsApi.create).not.toHaveBeenCalled();expect(projectsApi.remove).not.toHaveBeenCalled();
 }finally{clock.mockRestore();}
});

test("ProjectDNA decision timestamps use the same truthful display wording",async()=>{
 const now=new Date(2027,0,1,12).getTime(),clock=jest.spyOn(Date,"now").mockReturnValue(now);
 decisionsApi.list.mockResolvedValue([
  {id:"one",title:"Decision future",status:"active",created_at:new Date(now+3600000).toISOString()},
  {id:"two",title:"Decision invalid",status:"active",created_at:"bad"},
  {id:"three",title:"Decision missing",status:"active",created_at:null},
 ]);
 try{
  render(<ProjectDNA/>);await screen.findByDisplayValue("Description one");
  fireEvent.click(screen.getByRole("button",{name:"Decisions"}));await screen.findByText("Decision future");
  expect(screen.getByText(/Future timestamp/)).toBeInTheDocument();expect(screen.getByText("Timestamp unavailable")).toBeInTheDocument();
  expect(screen.getAllByText("Time not recorded").length).toBeGreaterThan(0);
  expect(screen.queryByText("Invalid Date")).not.toBeInTheDocument();expect(decisionsApi.list).toHaveBeenCalledTimes(1);
  expect(decisionsApi.update).not.toHaveBeenCalled();expect(decisionsApi.create).not.toHaveBeenCalled();expect(decisionsApi.remove).not.toHaveBeenCalled();
 }finally{clock.mockRestore();}
});
