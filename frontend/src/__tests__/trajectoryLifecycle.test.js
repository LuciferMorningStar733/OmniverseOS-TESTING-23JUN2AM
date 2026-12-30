import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import DeadReckoning from "../apps/DeadReckoning";
import {trajectoryApi,getAuthToken} from "../lib/api";
import {TRAJECTORY_IDS,normalizeTrajectory,savedTrajectory} from "../lib/trajectoryEvidence";
import {writeCrossToolContext,readCrossToolContext,clearCrossToolContext} from "../lib/crossToolBridge";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),trajectoryApi:{review:jest.fn(),followup:jest.fn(),list:jest.fn(),create:jest.fn(),save:jest.fn(),load:jest.fn(),rename:jest.fn(),remove:jest.fn()}}));
jest.mock("sonner",()=>({toast:{error:jest.fn(),success:jest.fn()}}));
configure({asyncUtilTimeout:10000});jest.setTimeout(30000);
const rows=()=>TRAJECTORY_IDS.map(id=>({id,status:"analysis",text:id+" conditional scenario"}));
const response=(sections=rows())=>({schema:1,sections});
const input="Study languages three times each week";
function run(text=input){fireEvent.change(screen.getByLabelText("Self-assessment"),{target:{value:text}});fireEvent.click(screen.getByRole("button",{name:"Review Trajectory"}));}
beforeEach(()=>{
 jest.resetAllMocks();getAuthToken.mockReturnValue("A");clearCrossToolContext();
 window.matchMedia=jest.fn(()=>({matches:true}));
 trajectoryApi.list.mockResolvedValue([]);
 trajectoryApi.create.mockResolvedValue({session_id:"fixture",app_type:"deadreckoning"});
 trajectoryApi.save.mockResolvedValue({saved:2});
 trajectoryApi.load.mockImplementation(async()=>trajectoryApi.save.mock.calls[0][1]);
});
test("renders eight conditional sections and exact scoped history receipt, then bounded explicit follow-up",async()=>{
 trajectoryApi.review.mockResolvedValue(response());trajectoryApi.followup.mockResolvedValue({schema:1,id:"followup",status:"analysis",text:"Review the schedule once a week."});
 render(<DeadReckoning/>);await act(async()=>run());
 expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 expect(screen.getByTestId("trajectory-count")).toHaveTextContent("8/8 sections returned · 0 unavailable");
 for(const id of TRAJECTORY_IDS)expect(screen.getByText(id+" conditional scenario")).toBeInTheDocument();
 expect(screen.queryByText(/TRAJECTORY LOCKED/)).toBeNull();
 expect(trajectoryApi.review.mock.calls[0].slice(0,2)).toEqual([input,"A"]);
 expect(trajectoryApi.save.mock.calls[0][1]).toHaveLength(2);
 expect(savedTrajectory(trajectoryApi.save.mock.calls[0][1]).sections).toEqual(rows());
 fireEvent.change(screen.getByLabelText("Trajectory follow-up"),{target:{value:"If weekends are busy?"}});await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Ask"})));
 expect(await screen.findByText("Review the schedule once a week.")).toBeInTheDocument();
 expect(trajectoryApi.followup.mock.calls[0][0]).toMatchObject({input,sections:rows().map(({id,text})=>({id,text})),question:"If weekends are busy?"});
});
test("partial sections disclosed, missing assumptions not silently completed, only successful sections forwarded",async()=>{
 const partial=rows();partial[1]={id:"assumptions",status:"unavailable",text:null};partial[4]={id:"year5",status:"duplicate",text:null};
 trajectoryApi.review.mockResolvedValue(response(partial));trajectoryApi.followup.mockResolvedValue({schema:1,id:"followup",status:"unavailable",text:null});
 render(<DeadReckoning/>);await act(async()=>run());
 expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 expect(screen.getByTestId("trajectory-count")).toHaveTextContent("6/8 sections returned · 2 unavailable");
 expect(screen.getByTestId("trajectory-structured")).toHaveTextContent("ASSUMPTIONS: No response supplied");
 expect(screen.getByTestId("trajectory-structured")).toHaveTextContent("5 YEARS: Duplicate section");
 fireEvent.change(screen.getByLabelText("Trajectory follow-up"),{target:{value:"Reconsider?"}});
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Ask"})));
 expect(await screen.findByRole("status")).toHaveTextContent("Follow-up unavailable");
 expect(trajectoryApi.followup.mock.calls[0][0].sections).toHaveLength(6);
});
test("no provider output is not a successful saved review",async()=>{
 trajectoryApi.review.mockResolvedValue(response(TRAJECTORY_IDS.map(id=>({id,status:"unavailable",text:null}))));
 render(<DeadReckoning/>);await act(async()=>run());expect(await screen.findByTestId("trajectory-count")).toHaveTextContent("0/8 sections returned · 8 unavailable");
 expect(trajectoryApi.create).not.toHaveBeenCalled();expect(screen.queryByLabelText("Trajectory follow-up")).toBeNull();
});
test("malformed and duplicate bodies are rejected",async()=>{
 trajectoryApi.review.mockResolvedValue(response([rows()[0],...rows().slice(0,7)]));
 render(<DeadReckoning/>);await act(async()=>run());expect(await screen.findByRole("status")).toHaveTextContent("format not verified");
 expect(trajectoryApi.create).not.toHaveBeenCalled();expect(screen.queryByTestId("trajectory-structured")).toBeNull();
 const bad=rows();bad[3].text=bad[2].text.toUpperCase();expect(()=>normalizeTrajectory(response(bad))).toThrow();
});
test("actual cancellation discards late result and permits retry",async()=>{
 let finish;trajectoryApi.review.mockImplementationOnce(()=>new Promise(r=>finish=r)).mockResolvedValueOnce(response());
 render(<DeadReckoning/>);run();const signal=trajectoryApi.review.mock.calls[0][2];
 fireEvent.click(screen.getByRole("button",{name:"Cancel review"}));expect(signal.aborted).toBe(true);
 await act(async()=>run("New self-report"));expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 await act(async()=>finish(response(rows().map(x=>({...x,text:x.id+" stale"})))));
 expect(screen.queryByText("reported stale")).toBeNull();expect(trajectoryApi.create).toHaveBeenCalledTimes(1);
});
test("account change clears imported and pending private data",async()=>{
 writeCrossToolContext({from:"warroom",to:"deadreckoning",label:"Old",context:"Prior private report"});
 let finish;trajectoryApi.review.mockImplementationOnce(()=>new Promise(r=>finish=r));
 render(<DeadReckoning/>);expect(trajectoryApi.review).not.toHaveBeenCalled();fireEvent.click(screen.getByRole("button",{name:"Load"}));expect(screen.getByLabelText("Self-assessment")).toHaveValue("Prior private report");
 expect(readCrossToolContext("deadreckoning")).toBeNull();run("Prior private report");
 const signal=trajectoryApi.review.mock.calls[0][2];getAuthToken.mockReturnValue("B");
 await act(async()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await act(async()=>finish(response()));expect(signal.aborted).toBe(true);
 expect(screen.getByLabelText("Self-assessment")).toHaveValue("");expect(trajectoryApi.create).not.toHaveBeenCalled();expect(screen.queryByTestId("trajectory-structured")).toBeNull();
});
test("unconfirmed history receipt leaves output but never claims saved",async()=>{
 trajectoryApi.review.mockResolvedValue(response());trajectoryApi.save.mockResolvedValue({saved:1});
 render(<DeadReckoning/>);await act(async()=>run());
 expect(await screen.findByText("History save unconfirmed; review remains visible.")).toBeInTheDocument();
 expect(screen.getByTestId("trajectory-count")).toHaveTextContent("8/8");expect(trajectoryApi.load).not.toHaveBeenCalled();
});
test("history selection rejects stale prior retrieval and shows original legacy output as unverified",async()=>{
 trajectoryApi.list.mockResolvedValue([{app_type:"deadreckoning",session_id:"one",title:"Saved A"},{app_type:"deadreckoning",session_id:"two",title:"Saved B"}]);
 let finish;trajectoryApi.load.mockImplementationOnce(()=>new Promise(r=>finish=r)).mockResolvedValueOnce([{role:"user",content:"Legacy input"},{role:"assistant",content:"Legacy projection",meta:{}}]);
 render(<DeadReckoning/>);fireEvent.click(screen.getByTitle("Show history"));fireEvent.click(await screen.findByText("Saved A"));const sig=trajectoryApi.load.mock.calls[0][2];
 // In-flight history load closes the sidebar; reopen then explicitly select new run.
 fireEvent.click(screen.getByTitle("Show history"));fireEvent.click(await screen.findByText("Saved B"));
 await screen.findByText("Legacy projection");await act(async()=>finish([{role:"user",content:"Old input"},{role:"assistant",content:JSON.stringify(response()),meta:{schema:1}}]));
 expect(sig.aborted).toBe(true);expect(screen.getByRole("status")).toHaveTextContent("Legacy output");expect(screen.queryByText("reported conditional scenario")).toBeNull();expect(screen.queryByLabelText("Trajectory follow-up")).toBeNull();
});

test("a transfer arriving while the tool is open is reviewed, never submitted automatically",async()=>{
 render(<DeadReckoning/>);
 await act(async()=>writeCrossToolContext({from:"warroom",to:"deadreckoning",label:"New perspective",context:"Unverified review of a study plan"}));
 expect(await screen.findByRole("button",{name:"Load"})).toBeInTheDocument();
 expect(trajectoryApi.review).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Load"}));expect(screen.getByLabelText("Self-assessment")).toHaveValue("Unverified review of a study plan");
 expect(trajectoryApi.review).not.toHaveBeenCalled();
});
test("a successful write count without exact history content cannot claim saved",async()=>{
 trajectoryApi.review.mockResolvedValue(response());
 trajectoryApi.load.mockResolvedValue([{role:"user",content:"Other report"},{role:"assistant",content:JSON.stringify(response()),meta:{schema:1}}]);
 render(<DeadReckoning/>);await act(async()=>run());
 expect(await screen.findByText("History save unconfirmed; review remains visible.")).toBeInTheDocument();
 expect(screen.getByTestId("trajectory-count")).toHaveTextContent("8/8");
});
