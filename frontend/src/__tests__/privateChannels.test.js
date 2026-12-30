import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import DiscordApp from "../apps/DiscordApp";
import {getAuthToken,privateChannelsApi} from "../lib/api";
import {confirmChannelEntry,confirmChannelRemoval,normalizeChannelPage} from "../lib/privateChannelEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),privateChannelsApi:{list:jest.fn(),note:jest.fn(),ask:jest.fn(),remove:jest.fn()}}));
const {webcrypto}=require("crypto");
const id="40f8e92a-fb5d-4d05-901f-0c60d489bc99",op="40f8e92a-fb5d-4d05-901f-0c60d489bc98",ch="omni-general";
const entry=(channel=ch,changes={})=>({id,operation_id:op,channel,kind:"note",text:"Private fixture note",state:"saved",provider:null,requested_model:null,answer:null,created_at:"2026-12-30T12:00:00+00:00",...changes});
const page=(channel=ch,items=[],offset=0,changes={})=>({schema:1,persistent:true,channel,items,offset,invalid_count:0,has_more:false,next_offset:null,...changes});
const ack=row=>({schema:1,persistent:true,entry:row});
let db;
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:webcrypto});getAuthToken.mockReturnValue("a");db={};
 privateChannelsApi.list.mockImplementation(async(channel,offset)=>page(channel,db[channel]||[],offset));
 const save=(channel,req,kind)=>{
  const row=entry(channel,{operation_id:req.operation_id,kind,text:req.text,state:kind==="note"?"saved":"responded",provider:req.provider||null,requested_model:req.provider?"fixture-"+req.provider:null,answer:req.provider?"Actual fixture response":null});
  db[channel]=[row,...(db[channel]||[]).filter(r=>r.operation_id!==req.operation_id)];return ack(row);
 };
 privateChannelsApi.note.mockImplementation(async(channel,req)=>save(channel,req,"note"));
 privateChannelsApi.ask.mockImplementation(async(channel,req)=>save(channel,req,"ask"));
 privateChannelsApi.remove.mockImplementation(async(channel,id)=>{db[channel]=(db[channel]||[]).filter(r=>r.id!==id);return {schema:1,persistent:true,removed:true,id,channel};});
});
const ready=async()=>{render(<DiscordApp/>);await screen.findByText(/No verified entries/);};
const type=value=>fireEvent.change(screen.getByLabelText("Private channel message"),{target:{value}});
const save=()=>fireEvent.click(screen.getByRole("button",{name:"Save private note"}));
const provider=value=>fireEvent.change(screen.getByLabelText("AI provider"),{target:{value}});
const ask=()=>fireEvent.click(screen.getByRole("button",{name:"Ask Cortex"}));
test("empty channel is private and truthful, no invented users or automatic provider calls",async()=>{
 await ready();expect(screen.getByText(/not a connected Discord server/)).toBeInTheDocument();
 expect(screen.queryByText("Nyx")).not.toBeInTheDocument();expect(privateChannelsApi.note).not.toHaveBeenCalled();expect(privateChannelsApi.ask).not.toHaveBeenCalled();
});
test("private note saves only on explicit action and displays verified receipt",async()=>{
 await ready();type("A private note");expect(privateChannelsApi.note).not.toHaveBeenCalled();save();await screen.findByText("A private note");
 expect(privateChannelsApi.note.mock.calls[0][0]).toBe(ch);expect(privateChannelsApi.note.mock.calls[0][1]).toMatchObject({text:"A private note"});
 expect(privateChannelsApi.ask).not.toHaveBeenCalled();expect(screen.getByLabelText("Private channel message")).toHaveValue("");
});
test("Cortex requires explicit provider and sends only the selected current question",async()=>{
 await ready();type("One question");expect(screen.getByRole("button",{name:"Ask Cortex"})).toBeDisabled();provider("groq");
 expect(privateChannelsApi.ask).not.toHaveBeenCalled();ask();await screen.findByText("Actual fixture response");
 expect(privateChannelsApi.ask.mock.calls[0][1]).toMatchObject({text:"One question",provider:"groq"});
 expect(Object.keys(privateChannelsApi.ask.mock.calls[0][1]).sort()).toEqual(["operation_id","provider","text"]);
 expect(screen.getByText(/assistant response/)).toBeInTheDocument();
});
test("failed provider result shows no fabricated answer",async()=>{
 await ready();privateChannelsApi.ask.mockImplementationOnce(async(channel,req)=>{
  const r=entry(channel,{operation_id:req.operation_id,kind:"ask",text:req.text,state:"not_configured",provider:req.provider,requested_model:"fixture-gemini"});db[channel]=[r];return ack(r);
 });
 type("Question");provider("gemini");ask();await screen.findByText("Question");expect(screen.getAllByText(/Selected provider is not configured/).length).toBeGreaterThan(0);
 expect(screen.queryByText(/Neural signal acknowledged/)).not.toBeInTheDocument();expect(screen.queryByText(/assistant response/)).not.toBeInTheDocument();
});
test("unknown receipt keeps same operation for retry",async()=>{
 await ready();type("Retry fixture");privateChannelsApi.note.mockResolvedValueOnce(ack(entry()));save();await screen.findByText(/Save or answer not confirmed/);
 const first=privateChannelsApi.note.mock.calls[0][1];expect(screen.getByRole("button",{name:"Ask Cortex"})).toBeDisabled();fireEvent.click(screen.getByRole("button",{name:"Retry same operation"}));await screen.findByText("Retry fixture");
 expect(privateChannelsApi.note.mock.calls[1][1]).toEqual(first);
});
test("switching channels preserves drafts and pending operation without leaking a response",async()=>{
 await ready();let resolve;privateChannelsApi.ask.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 type("Old channel question");provider("deepseek");ask();const first=privateChannelsApi.ask.mock.calls[0][1];
 fireEvent.click(screen.getByRole("button",{name:"# design"}));await screen.findByText(/No verified entries/);type("New channel draft");
 await act(async()=>resolve(ack(entry(ch,{operation_id:first.operation_id,kind:"ask",text:first.text,provider:"deepseek",requested_model:"fixture-deepseek",state:"responded",answer:"Old channel response"}))));
 expect(screen.queryByText("Old channel response")).not.toBeInTheDocument();expect(screen.getByLabelText("Private channel message")).toHaveValue("New channel draft");
 fireEvent.click(screen.getByRole("button",{name:"# general"}));await screen.findByText(/This operation has no confirmed receipt/);expect(screen.getByLabelText("Private channel message")).toHaveValue("Old channel question");await waitFor(()=>expect(screen.getByRole("button",{name:"Retry same operation"})).toBeEnabled());fireEvent.click(screen.getByRole("button",{name:"Retry same operation"}));await screen.findByText("Actual fixture response");expect(privateChannelsApi.ask.mock.calls[1][1]).toEqual(first);
});
test("explicit remove asks confirmation and verifies actual receipt",async()=>{
 db[ch]=[entry()];render(<DiscordApp/>);await screen.findByText("Private fixture note");
 fireEvent.click(screen.getByRole("button",{name:"Remove entry "+id}));expect(privateChannelsApi.remove).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"Keep entry"}));expect(screen.getByText("Private fixture note")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Remove entry "+id}));fireEvent.click(screen.getByRole("button",{name:"Confirm removal"}));await screen.findByText(/No verified entries/);expect(privateChannelsApi.remove.mock.calls[0].slice(0,2)).toEqual([ch,id]);
});
test("account A to B to A invalidates old read and privately retained notes",async()=>{
 let resolve;privateChannelsApi.list.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));render(<DiscordApp/>);
 type("Previous private draft");act(()=>{getAuthToken.mockReturnValue("b");window.dispatchEvent(new Event("omniverse:auth-changed"));getAuthToken.mockReturnValue("a");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await screen.findByText(/No verified entries/);await act(async()=>resolve(page(ch,[entry()])));
 expect(screen.queryByText("Private fixture note")).not.toBeInTheDocument();expect(screen.getByLabelText("Private channel message")).toHaveValue("");
});
test("unavailable listing does not imply an empty channel or allow writes",async()=>{
 privateChannelsApi.list.mockResolvedValue({...page(),persistent:false});render(<DiscordApp/>);await screen.findByText(/Channel storage unavailable/);type("Note");
 expect(screen.queryByText(/No verified entries/)).not.toBeInTheDocument();expect(screen.getByRole("button",{name:"Save private note"})).toBeDisabled();
});
test("paging and malformed/mismatched receipts are explicit",()=>{
 expect(normalizeChannelPage(page(ch,[entry(),entry()]),ch,0)).toBeNull();
 expect(normalizeChannelPage(page(ch,[entry("omni-design")]),ch,0)).toBeNull();
 expect(normalizeChannelPage(page(ch,[],0,{has_more:true,next_offset:50}),ch,0)).toBeNull();
 expect(normalizeChannelPage(page(ch,[],0,{has_more:true,next_offset:50,invalid_count:50}),ch,0)).toMatchObject({nextOffset:50,invalid:50});
 expect(confirmChannelEntry(ack(entry()),ch,{kind:"note",operation_id:op,text:"mismatch"})).toBeNull();
 expect(confirmChannelEntry(ack(entry()),ch,{kind:"note",operation_id:op,text:"Private fixture note"})).toMatchObject({id});
 expect(confirmChannelRemoval({schema:1,persistent:true,removed:true,id,channel:"omni-design"},ch,id)).toBe(false);
});
test("StrictMode can still save after repeated mounting",async()=>{
 render(<React.StrictMode><DiscordApp/></React.StrictMode>);await screen.findByText(/No verified entries/);type("Strict note");save();await screen.findByText("Strict note");
});
