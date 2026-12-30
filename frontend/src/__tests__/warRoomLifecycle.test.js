import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import WarRoom from "../apps/WarRoom";
import {warRoomApi,getAuthToken} from "../lib/api";
import {ROLE_IDS,normalizeWarRoom,normalizeWarFollowup,savedWarRoom} from "../lib/warRoomEvidence";
import {writeCrossToolContext,readCrossToolContext,clearCrossToolContext} from "../lib/crossToolBridge";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),warRoomApi:{review:jest.fn(),followup:jest.fn(),list:jest.fn(),create:jest.fn(),save:jest.fn(),load:jest.fn(),rename:jest.fn(),remove:jest.fn()}}));
jest.mock("sonner",()=>({toast:{error:jest.fn(),success:jest.fn()}}));
jest.setTimeout(30000);configure({asyncUtilTimeout:10000});
const rows=()=>ROLE_IDS.map(id=>({id,status:"analysis",text:id+" perspective"}));
const response=(perspectives=rows())=>({schema:1,perspectives});
const situation="Choose a weekend market stall";
function run(text=situation){fireEvent.change(screen.getByLabelText("Situation to review"),{target:{value:text}});fireEvent.click(screen.getByRole("button",{name:"Convene"}));}
beforeEach(()=>{
 jest.resetAllMocks();clearCrossToolContext();getAuthToken.mockReturnValue("A");
 window.matchMedia=jest.fn(()=>({matches:true}));
 warRoomApi.list.mockResolvedValue([]);
 warRoomApi.create.mockResolvedValue({app_type:"warroom",session_id:"fixture"});
 warRoomApi.save.mockResolvedValue({saved:6});
 warRoomApi.load.mockImplementation(async()=>warRoomApi.save.mock.calls[0][1]);
});
test("five distinct responses read back, explicit cross-tool transfer and bounded follow-up",async()=>{
 warRoomApi.review.mockResolvedValue(response());
 warRoomApi.followup.mockResolvedValue({schema:1,id:"followup",status:"analysis",text:"Consider a smaller pilot."});
 render(<WarRoom/>);await act(async()=>run());
 expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 expect(screen.getByTestId("warroom-response-count")).toHaveTextContent("5/5 role responses · 0 unavailable");
 for(const id of ROLE_IDS)expect(screen.getByText(id+" perspective")).toBeInTheDocument();
 expect(warRoomApi.review.mock.calls[0].slice(0,2)).toEqual([situation,"A"]);
 expect(warRoomApi.save.mock.calls[0][1]).toHaveLength(6);
 expect(readCrossToolContext("deadreckoning")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Send to Dead Reckoning"}));
 expect(readCrossToolContext("deadreckoning").context).toContain("unverified");
 fireEvent.change(screen.getByLabelText("War Room follow-up"),{target:{value:"What if we start small?"}});
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Ask"})));
 expect(await screen.findByText("Consider a smaller pilot.")).toBeInTheDocument();
 expect(warRoomApi.followup.mock.calls[0][0].perspectives).toHaveLength(5);
});
test("partial response preserves all five statuses and only forwards successful perspectives",async()=>{
 const partial=rows();partial[1]={id:"customer",status:"timeout",text:null};partial[3]={id:"critic",status:"duplicate",text:null};
 warRoomApi.review.mockResolvedValue(response(partial));warRoomApi.followup.mockResolvedValue({schema:1,id:"followup",status:"unavailable",text:null});
 render(<WarRoom/>);await act(async()=>run());
 expect(await screen.findByTestId("warroom-response-count")).toHaveTextContent("3/5 role responses · 2 unavailable");
 expect(screen.getByText("Perspective timed out")).toBeInTheDocument();expect(screen.getByText("Duplicate response, not an independent perspective")).toBeInTheDocument();
 expect(screen.getByText("History saved and read back.")).toBeInTheDocument();
 expect(warRoomApi.save.mock.calls[0][1][2].meta.status).toBe("timeout");
 fireEvent.change(screen.getByLabelText("War Room follow-up"),{target:{value:"Can we reduce costs?"}});
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Ask"})));
 expect(warRoomApi.followup.mock.calls[0][0].perspectives.map(x=>x.id)).toEqual(["investor","competitor","journalist"]);
 expect(screen.getByRole("status")).toHaveTextContent("Follow-up unavailable");
 fireEvent.click(screen.getByRole("button",{name:"Send to Dead Reckoning"}));
 expect(readCrossToolContext("deadreckoning").context).toContain("Unavailable (timeout)");
});
test("all unavailable is not a successful saved review",async()=>{
 warRoomApi.review.mockResolvedValue(response(ROLE_IDS.map(id=>({id,status:"unavailable",text:null}))));
 render(<WarRoom/>);await act(async()=>run());
 expect(await screen.findByTestId("warroom-response-count")).toHaveTextContent("0/5 role responses · 5 unavailable");
 expect(warRoomApi.create).not.toHaveBeenCalled();
 expect(screen.queryByLabelText("War Room follow-up")).toBeNull();expect(screen.queryByRole("button",{name:"Send to Dead Reckoning"})).toBeNull();
});
test("malformed role response is rejected and never saved",async()=>{
 warRoomApi.review.mockResolvedValue(response([rows()[0],...rows().slice(0,4)]));
 render(<WarRoom/>);await act(async()=>run());
 expect(await screen.findByRole("status")).toHaveTextContent("could not be verified");
 expect(warRoomApi.create).not.toHaveBeenCalled();expect(screen.queryByText("investor perspective")).toBeNull();
});
test("cancel aborts actual request, stale response cannot replace retry",async()=>{
 let resolve;warRoomApi.review.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(response());
 render(<WarRoom/>);run();
 const signal=warRoomApi.review.mock.calls[0][2];fireEvent.click(screen.getByRole("button",{name:"Cancel review"}));expect(signal.aborted).toBe(true);
 await act(async()=>run("New plan"));expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 await act(async()=>resolve(response(rows().map(x=>({...x,text:x.id+" stale"})))));
 expect(screen.queryByText("investor stale")).toBeNull();
});
test("account change clears pending review and transferred previous context",async()=>{
 writeCrossToolContext({from:"adversary",to:"warroom",label:"prior",context:"private synthetic context"});
 let resolve;warRoomApi.review.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 render(<WarRoom/>);fireEvent.click(screen.getByRole("button",{name:"Load"}));expect(screen.getByLabelText("Situation to review")).toHaveValue("private synthetic context");
 run();const sig=warRoomApi.review.mock.calls[0][2];getAuthToken.mockReturnValue("B");act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await act(async()=>resolve(response()));
 expect(sig.aborted).toBe(true);expect(screen.getByLabelText("Situation to review")).toHaveValue("");
 expect(warRoomApi.create).not.toHaveBeenCalled();expect(screen.queryByText("investor perspective")).toBeNull();
});
test("unconfirmed save retains result rather than pretending it was saved",async()=>{
 warRoomApi.review.mockResolvedValue(response());warRoomApi.save.mockResolvedValue({saved:5});
 render(<WarRoom/>);await act(async()=>run());
 expect(await screen.findByText("History save unconfirmed; review remains visible.")).toBeInTheDocument();
 expect(warRoomApi.load).not.toHaveBeenCalled();
});
test("history selection discards late prior response, labels legacy and hides downstream actions",async()=>{
 warRoomApi.list.mockResolvedValue([{app_type:"warroom",session_id:"one",title:"Saved A"},{app_type:"warroom",session_id:"two",title:"Saved B"}]);
 let resolve;warRoomApi.load.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce([{role:"user",content:"Legacy situation"},{role:"assistant",content:"Old role text",meta:{agentId:"critic"}}]);
 render(<WarRoom/>);await act(async()=>fireEvent.click(screen.getByTitle("Show history")));
 fireEvent.click(await screen.findByText("Saved A"));const signal=warRoomApi.load.mock.calls[0][2];
 fireEvent.click(screen.getByTitle("Show history"));fireEvent.click(await screen.findByText("Saved B"));
 expect(await screen.findByText("Old role text")).toBeInTheDocument();expect(signal.aborted).toBe(true);
 expect(screen.getByRole("status")).toHaveTextContent("Legacy review");expect(screen.queryByLabelText("War Room follow-up")).toBeNull();
 await act(async()=>resolve([{role:"user",content:"Stale history"}]));expect(screen.queryByText("Stale history")).toBeNull();
});
test("response and saved contracts reject contradictory metadata and duplicate content",()=>{
 const duplicate=rows();duplicate[1].text=duplicate[0].text;
 expect(()=>normalizeWarRoom(response(duplicate))).toThrow();
 expect(()=>normalizeWarRoom(response(rows().map(r=>({...r,status:"timeout"}))))).toThrow();
 expect(()=>normalizeWarFollowup({schema:1,id:"other",status:"analysis",text:"x"})).toThrow();
 expect(savedWarRoom([{role:"user",content:situation}]).verified).toBe(false);
});
test("short perspective reveals progressively and cancels animation callbacks on unmount",async()=>{
 window.matchMedia.mockReturnValue({matches:false});
 const raf=window.requestAnimationFrame,caf=window.cancelAnimationFrame,frames=new Map();let seq=0;
 window.requestAnimationFrame=jest.fn(fn=>{frames.set(++seq,fn);return seq;});
 window.cancelAnimationFrame=jest.fn(id=>frames.delete(id));
 try{
  warRoomApi.review.mockResolvedValue(response());
  const {unmount}=render(<WarRoom/>);await act(async()=>run());
  expect(screen.queryByText("investor perspective")).toBeNull();expect(frames.size).toBeGreaterThan(0);
  act(()=>{const pending=[...frames];frames.clear();pending.forEach(([,f])=>f());});
  expect(screen.queryByText("investor perspective")).toBeNull();
  act(()=>{for(let i=0;i<6;i++){const pending=[...frames];frames.clear();pending.forEach(([,f])=>f());}});
  expect(screen.getByText("investor perspective")).toBeInTheDocument();
  unmount();expect(frames.size).toBe(0);
 }finally{window.requestAnimationFrame=raf;window.cancelAnimationFrame=caf;}
});
