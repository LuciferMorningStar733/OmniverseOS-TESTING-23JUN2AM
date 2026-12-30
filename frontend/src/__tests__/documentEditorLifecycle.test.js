import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import Notes from "../apps/Notes";
import ProjectDNA from "../apps/ProjectDNA";
import {api,crud,getAuthToken} from "../lib/api";
import {projectsApi} from "../lib/intelligenceApi";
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
