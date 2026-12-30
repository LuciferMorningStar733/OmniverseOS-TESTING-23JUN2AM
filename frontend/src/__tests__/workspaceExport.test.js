import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import JSZip from "jszip";
import imageFixture from "./imageWorkspaceFixture.json";
import ExportManager from "../components/ExportManager";
import {api,setAuthToken} from "../lib/api";
import {EXPORT_SOURCES,normalizeExportSource,collectExport,buildExportArtifact} from "../lib/workspaceExport";
const Encoder=require("util").TextEncoder,Decoder=require("util").TextDecoder;
const owner="fixture-owner-a",note={id:"n",user_id:owner,title:"Fixture note",content:"Private fixture content",color:"#00F0FF",created_at:"2026-12-30T12:00:00Z"};
const task={id:"t",title:"Fixture task",description:"one thing",status:"todo",status_editable:true,priority:"medium"};
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,limit:200,has_more,invalid_count});
const src=id=>EXPORT_SOURCES.find(s=>s.id===id);
const reply=(c,data)=>({config:c,data,status:200,statusText:"OK",headers:{}});
let adapter,previous,click,make,revoke;
beforeEach(()=>{
 window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
 Object.defineProperty(globalThis,"TextEncoder",{configurable:true,value:Encoder});Object.defineProperty(globalThis,"TextDecoder",{configurable:true,value:Decoder});
 setAuthToken("fixture-auth-a");previous=api.defaults.adapter;adapter=jest.fn();api.defaults.adapter=adapter;
 click=jest.spyOn(HTMLAnchorElement.prototype,"click").mockImplementation(()=>{});
 make=jest.fn().mockReturnValue("blob:fixture");revoke=jest.fn();Object.defineProperty(URL,"createObjectURL",{configurable:true,value:make});Object.defineProperty(URL,"revokeObjectURL",{configurable:true,value:revoke});
 adapter.mockImplementation(async c=>{if(c.url==="/auth/me")return reply(c,{id:owner});if(c.url==="/notes")return reply(c,[note]);if(c.url==="/tasks/board")return reply(c,board([task]));throw Error("unavailable");});
});
afterEach(()=>{setAuthToken(null);api.defaults.adapter=previous;click.mockRestore();});
test("canonical selected source preserves only validated data; explicit foreign owner fails closed",()=>{
 const n=normalizeExportSource(src("notes"),[{...note,password:"not a note field",token:"secret-marker"}],owner);
 expect(n).toMatchObject({status:"snapshot",count:1});expect(n.records[0]).not.toHaveProperty("user_id");expect(JSON.stringify(n)).not.toContain("secret-marker");
 expect(normalizeExportSource(src("notes"),[{...note,user_id:"foreign"}],owner)).toMatchObject({status:"unavailable",records:null,reason:"owner_mismatch"});
 expect(normalizeExportSource(src("tasks"),board([{...task,user_id:"foreign"}]),owner).status).toBe("unavailable");
 expect(normalizeExportSource(src("tasks"),board([task],true,1),owner)).toMatchObject({status:"partial",count:1,invalid:1,has_more:true});
 expect(normalizeExportSource(src("tasks"),board([task,task]),owner).status).toBe("unavailable");
});
test("legacy duplicate rows are omitted and bound is explicitly partial",()=>{
 const result=normalizeExportSource(src("notes"),[note,note,{...note,id:"different"}],owner);
 expect(result).toMatchObject({count:1,invalid:2,status:"partial"});expect(result.records[0].id).toBe("different");
 const capped=normalizeExportSource(src("notes"),Array.from({length:200},(_,i)=>({...note,id:String(i)})),owner);expect(capped.count).toBe(200);expect(capped.has_more).toBe(true);
});
test("partial source and missing source written with truthful manifest, JSON and real local ZIP",async()=>{
 const rows=[normalizeExportSource(src("notes"),[note],owner),normalizeExportSource(src("tasks"),board([],true,0),owner),normalizeExportSource(src("clipboard"),null,owner)];
 const json=await buildExportArtifact(rows,"json",new Date("2026-12-30T00:00:00Z"));
 const data=JSON.parse(new Decoder().decode(json.bytes));expect(data.manifest.complete_account_backup).toBe(false);expect(data.manifest.sources.map(s=>s.status)).toEqual(["snapshot","partial","unavailable"]);expect(data.records.clipboard).toBeUndefined();expect(data.records.notes[0].content).toBe(note.content);
 const artifact=await buildExportArtifact(rows,"zip");const zip=await JSZip.loadAsync(artifact.bytes,{checkCRC32:true});
 expect(Object.keys(zip.files).sort()).toEqual(["manifest.json","notes.json","tasks.json"]);expect(JSON.parse(await zip.file("notes.json").async("string"))[0].content).toBe(note.content);expect(JSON.parse(await zip.file("manifest.json").async("string")).sources[2].status).toBe("unavailable");
});
test("total unavailable cannot produce empty successful archive; oversized source excluded whole",async()=>{
 const bad=normalizeExportSource(src("notes"),null,owner);
 await expect(buildExportArtifact([bad],"zip")).rejects.toThrow(/No selected/);
 const huge={id:"notes",label:"Notes",status:"snapshot",count:1,invalid:0,has_more:false,records:[{content:"x".repeat(12*1024*1024+1)}]};
 const good=normalizeExportSource(src("tasks"),board([task]),owner);
 const json=await buildExportArtifact([huge,good],"json");const data=JSON.parse(new Decoder().decode(json.bytes));
 expect(data.manifest.sources[0]).toMatchObject({status:"unavailable",count:null,reason:"export_size_limit"});expect(data.records.notes).toBeUndefined();expect(data.records.tasks).toHaveLength(1);
});
test("selected sources only, authenticated scope and signal on every read; no writes",async()=>{
 const progress=jest.fn(),ctrl=new AbortController();
 const rows=await collectExport(["notes","tasks"],"fixture-auth-a",ctrl.signal,()=>true,progress);
 expect(rows.map(s=>s.status)).toEqual(["snapshot","snapshot"]);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization,c.signal])).toEqual(["/auth/me","/notes","/tasks/board"].map(p=>["get",p,"Bearer fixture-auth-a",ctrl.signal]));
});
test("no source selected or stale auth means no collection request",async()=>{
 const ctrl=new AbortController();await expect(collectExport([],"fixture-auth-a",ctrl.signal,()=>true,()=>{})).rejects.toThrow();
 await expect(collectExport(["notes"],"stale",ctrl.signal,()=>true,()=>{})).rejects.toThrow();expect(adapter).not.toHaveBeenCalled();
});
test("real panel starts unselected; prepare is read-only and download is a separate explicit action",async()=>{
 render(<ExportManager/>);expect(screen.getByRole("button",{name:"Prepare 0 selected sources"})).toBeDisabled();
 expect(adapter).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("checkbox",{name:"Notes"}));fireEvent.click(screen.getByRole("button",{name:"JSON Bundle"}));
 fireEvent.click(screen.getByRole("button",{name:"Prepare 1 selected source"}));await screen.findByText("Review prepared snapshot");
 expect(adapter.mock.calls.map(([c])=>c.url)).toEqual(["/auth/me","/notes"]);expect(click).not.toHaveBeenCalled();expect(make).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Download prepared JSON"}));expect(make).toHaveBeenCalledTimes(1);expect(click).toHaveBeenCalledTimes(1);expect(screen.getByText(/Browser download requested/)).toBeInTheDocument();
});
test("partial UI marks missing sources as omitted rather than fabricated empty",async()=>{
 render(<ExportManager/>);fireEvent.click(screen.getByRole("checkbox",{name:"Notes"}));fireEvent.click(screen.getByRole("checkbox",{name:"Finance"}));fireEvent.click(screen.getByRole("button",{name:"Prepare 2 selected sources"}));
 await screen.findByText("Review prepared snapshot");expect(screen.getAllByRole("listitem").some(n=>n.textContent==="Finance: Unavailable — not included")).toBe(true);expect(click).not.toHaveBeenCalled();
});
test("cancel aborts active read, ignores late resolution and never downloads",async()=>{
 let finish,signal;adapter.mockImplementation(c=>{if(c.url==="/auth/me")return Promise.resolve(reply(c,{id:owner}));signal=c.signal;return new Promise(r=>finish=()=>r(reply(c,[note])));});
 render(<ExportManager/>);fireEvent.click(screen.getByRole("checkbox",{name:"Notes"}));fireEvent.click(screen.getByRole("button",{name:"Prepare 1 selected source"}));await waitFor(()=>expect(finish).toBeDefined());
 fireEvent.click(screen.getByRole("button",{name:"Cancel preparation"}));expect(signal.aborted).toBe(true);await act(async()=>finish());expect(screen.queryByText("Review prepared snapshot")).not.toBeInTheDocument();expect(click).not.toHaveBeenCalled();
});
test("A to B to A cancels read and revokes old results; no second source requested",async()=>{
 let finish,signal;adapter.mockImplementation(c=>{if(c.url==="/auth/me")return Promise.resolve(reply(c,{id:owner}));signal=c.signal;return new Promise(r=>finish=()=>r(reply(c,[note])));});
 render(<ExportManager/>);fireEvent.click(screen.getByRole("checkbox",{name:"Notes"}));fireEvent.click(screen.getByRole("checkbox",{name:"Tasks"}));fireEvent.click(screen.getByRole("button",{name:"Prepare 2 selected sources"}));await waitFor(()=>expect(finish).toBeDefined());
 act(()=>{setAuthToken("fixture-auth-b");setAuthToken("fixture-auth-a");});expect(signal.aborted).toBe(true);await act(async()=>finish());
 expect(screen.getByRole("button",{name:"Prepare 0 selected sources"})).toBeDisabled();expect(adapter.mock.calls.map(([c])=>c.url)).toEqual(["/auth/me","/notes"]);expect(click).not.toHaveBeenCalled();
});
test("prepared snapshot invalidated on account switch; download URL revoked",async()=>{
 render(<ExportManager/>);fireEvent.click(screen.getByRole("checkbox",{name:"Notes"}));fireEvent.click(screen.getByRole("button",{name:"JSON Bundle"}));fireEvent.click(screen.getByRole("button",{name:"Prepare 1 selected source"}));await screen.findByText("Review prepared snapshot");
 fireEvent.click(screen.getByRole("button",{name:"Download prepared JSON"}));act(()=>setAuthToken("fixture-auth-b"));
 expect(revoke).toHaveBeenCalledWith("blob:fixture");expect(screen.queryByText("Review prepared snapshot")).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"Prepare 0 selected sources"})).toBeDisabled();
});
test("all unavailable selection does not enable a download",async()=>{
 render(<ExportManager/>);fireEvent.click(screen.getByRole("checkbox",{name:"Finance"}));fireEvent.click(screen.getByRole("button",{name:"Prepare 1 selected source"}));await screen.findByText(/Snapshot not prepared/);expect(screen.queryByText("Review prepared snapshot")).not.toBeInTheDocument();expect(make).not.toHaveBeenCalled();
});

test("all eight current source contracts have distinct fixtures and a readable local ZIP",async()=>{
 const uuid="40f8e92a-fb5d-4d05-901f-0c60d489bc99",op="40f8e92a-fb5d-4d05-901f-0c60d489bc98";
 const rows=[
  [src("notes"),[note]], [src("tasks"),board([task])],
  [src("events"),board([{id:"calendar",title:"Fixture event",date:"2028-02-29",time:"09:15",color:"#00F0FF",description:"Leap day"}])],
  [src("transactions"),[{id:"ledger",user_id:owner,title:"Fixture expense",category:"other",type:"expense",date:"2026-12-30",amount:12.34}]],
  [src("memories"),board([{id:"memory",title:"Fixture memory",content:"Saved example",category:"Other",importance_score:.5,pinned:false,never_forget:false,created_at:null,updated_at:null,last_used:null,use_count:null,indexing:"legacy_unknown"}])],
  [src("clipboard"),board([{id:"clipboard",content:"Saved synthetic snippet",label:"fixture",created_at:null}])],
  [src("images"),{schema:1,limit:12,has_more:false,invalid_count:0,items:[{...imageFixture,id:uuid,prompt:"Synthetic blue fixture",operation_id:op,created_at:"2026-12-30T12:00:00Z"}]}],
  [src("watchlist"),{schema:1,persistent:true,revision:1,operation_id:op,items:[{id:uuid,title:"Fixture film",kind:"film",status:"planned",year:"2026",service:"",notes:""}]}],
 ].map(([source,raw])=>normalizeExportSource(source,raw,owner));
 expect(rows.map(r=>r.status)).toEqual(Array(8).fill("snapshot"));expect(rows.every(r=>r.count===1)).toBe(true);
 const artifact=await buildExportArtifact(rows,"zip");const zip=await JSZip.loadAsync(artifact.bytes,{checkCRC32:true});
 expect(Object.keys(zip.files)).toHaveLength(9);expect(JSON.parse(await zip.file("transactions.json").async("string"))[0].amount).toBe(12.34);
 expect(JSON.parse(await zip.file("images.json").async("string"))[0].image_b64).toBe(imageFixture.image_b64);
});
