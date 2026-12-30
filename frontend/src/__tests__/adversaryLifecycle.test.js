import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import Adversary from "../apps/Adversary";
import {adversaryApi,getAuthToken} from "../lib/api";
import {writeCrossToolContext,readCrossToolContext,clearCrossToolContext} from "../lib/crossToolBridge";
import {critiqueText,historyResult} from "../lib/adversaryEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),adversaryApi:{analyse:jest.fn(),list:jest.fn(),create:jest.fn(),save:jest.fn(),load:jest.fn(),rename:jest.fn(),remove:jest.fn()}}));
jest.mock("sonner",()=>({toast:{success:jest.fn(),error:jest.fn()}}));
jest.setTimeout(30000);configure({asyncUtilTimeout:10000});
const response=(phase,text)=>({schema:1,phase,status:text===null?"unavailable":"analysis",text});
const idea="Run a weekend bakery stall";
function run(value=idea){
 fireEvent.change(screen.getByLabelText("Idea to critique"),{target:{value}});
 fireEvent.click(screen.getByRole("button",{name:"Initiate Critique"}));
}
beforeEach(()=>{
 jest.resetAllMocks();clearCrossToolContext();getAuthToken.mockReturnValue("A");
 Element.prototype.scrollIntoView=jest.fn();
 adversaryApi.list.mockResolvedValue([]);
 adversaryApi.create.mockResolvedValue({app_type:"adversary",session_id:"local-1"});
 adversaryApi.save.mockResolvedValue({saved:3});
 adversaryApi.load.mockImplementation(async()=>adversaryApi.save.mock.calls[0][1]);
});
test("two real bounded phases, exact readback, explicit transfer and follow-up",async()=>{
 adversaryApi.analyse.mockResolvedValueOnce(response("critique","Weather may reduce footfall.")).mockResolvedValueOnce(response("survive","Pre-orders can reduce uncertainty.")).mockResolvedValueOnce(response("followup","Try a small pre-order limit."));
 render(<Adversary/>);await act(async()=>run());
 expect(await screen.findByText("History saved and read back.")).toBeInTheDocument();
 expect(adversaryApi.analyse.mock.calls[0][0]).toEqual({idea,phase:"critique"});
 expect(adversaryApi.analyse.mock.calls[1][0]).toEqual({idea,phase:"survive",critique:"Weather may reduce footfall."});
 expect(adversaryApi.save.mock.calls[0][1]).toHaveLength(3);
 expect(readCrossToolContext("warroom")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Send to War Room"}));
 expect(readCrossToolContext("warroom").context).toContain(idea);
 fireEvent.change(screen.getByLabelText("Follow-up question"),{target:{value:"Would pre-orders help?"}});
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Ask"})));
 expect(await screen.findByText("Try a small pre-order limit.")).toBeInTheDocument();
 expect(adversaryApi.analyse.mock.calls[2][0].phase).toBe("followup");
 expect(adversaryApi.analyse.mock.calls[2][0].critique).toContain("Weather may reduce footfall.");
});
test("unavailable first phase never runs second or saves/transfers",async()=>{
 adversaryApi.analyse.mockResolvedValue(response("critique",null));
 render(<Adversary/>);run();
 expect(await screen.findByRole("status")).toHaveTextContent("No second phase requested");
 expect(adversaryApi.analyse).toHaveBeenCalledTimes(1);expect(adversaryApi.create).not.toHaveBeenCalled();
 expect(screen.queryByRole("button",{name:"Send to War Room"})).toBeNull();
});
test("incomplete second phase keeps first critique honest",async()=>{
 adversaryApi.analyse.mockResolvedValueOnce(response("critique","Test demand")).mockResolvedValueOnce(response("survive",null));
 render(<Adversary/>);run("Plan a workshop");
 expect(await screen.findByRole("status")).toHaveTextContent("analysis incomplete");
 expect(screen.getByText("Test demand")).toBeInTheDocument();expect(adversaryApi.create).not.toHaveBeenCalled();
});
test("cancel aborts actual request and ignores delayed result; retry independent",async()=>{
 let resolve;adversaryApi.analyse.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(response("critique","New critique")).mockResolvedValueOnce(response("survive","New review"));
 render(<Adversary/>);run();const signal=adversaryApi.analyse.mock.calls[0][2];
 fireEvent.click(screen.getByRole("button",{name:"Abort"}));expect(signal.aborted).toBe(true);
 fireEvent.click(screen.getByRole("button",{name:"New Idea"}));await act(async()=>run("Different plan"));
 await act(async()=>resolve(response("critique","Stale text")));
 expect(screen.queryByText("Stale text")).toBeNull();expect(screen.getByText("New critique")).toBeInTheDocument();
});
test("account change invalidates pending results and in-memory bridge",async()=>{
 let resolve;adversaryApi.analyse.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 render(<Adversary/>);run();writeCrossToolContext({from:"adversary",to:"warroom",label:"test",context:"private fixture"});
 getAuthToken.mockReturnValue("B");act(()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await act(async()=>resolve(response("critique","Old account result")));
 expect(screen.getByLabelText("Idea to critique")).toHaveValue("");expect(screen.queryByText("Old account result")).toBeNull();
 expect(readCrossToolContext("warroom")).toBeNull();expect(adversaryApi.create).not.toHaveBeenCalled();
});
test("save receipt mismatch is not reported saved",async()=>{
 adversaryApi.analyse.mockResolvedValueOnce(response("critique","A")).mockResolvedValueOnce(response("survive","B"));
 adversaryApi.save.mockResolvedValue({saved:2});
 render(<Adversary/>);run();expect(await screen.findByText("History save unconfirmed; results remain visible.")).toBeInTheDocument();
 expect(adversaryApi.load).not.toHaveBeenCalled();
});
test("malformed and legacy response contracts fail closed",()=>{
 for(const invalid of [{text:"fake"},{...response("other","fake")},{...response("critique"," ")},{...response("critique","x".repeat(10001))}])expect(()=>critiqueText(invalid,"critique")).toThrow();
 expect(historyResult([{role:"user",content:idea},{role:"assistant",content:"old",meta:{section:"attack"}}]).verified).toBe(false);
});
test("changing history run invalidates a late result and never restores a different run",async()=>{
 const rows=[{app_type:"adversary",session_id:"one",title:"Saved A"},{app_type:"adversary",session_id:"two",title:"Saved B"}];
 adversaryApi.list.mockResolvedValue(rows);
 let resolve;const history=(name)=>[{role:"user",content:name},{role:"assistant",content:name+" critique",meta:{section:"attack",schema:1}},{role:"assistant",content:name+" review",meta:{section:"survive",schema:1}}];
 adversaryApi.load.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(history("Second"));
 render(<Adversary/>);
 await act(async()=>fireEvent.click(screen.getByTitle("Show history")));
 fireEvent.click(await screen.findByText("Saved A"));
 const signal=adversaryApi.load.mock.calls[0][2];
 fireEvent.click(screen.getByTitle("Show history"));fireEvent.click(await screen.findByText("Saved B"));
 expect(signal.aborted).toBe(true);
 expect(await screen.findByText("Second critique")).toBeInTheDocument();
 await act(async()=>resolve(history("First")));expect(screen.queryByText("First critique")).toBeNull();
});
test("account-scoped context ignores stale local storage and rejects unauthenticated writes",()=>{
 localStorage.setItem("omniverse_cross_tool",JSON.stringify({to:"warroom",context:"old unscoped data"}));
 expect(readCrossToolContext("warroom")).toBeNull();
 getAuthToken.mockReturnValue(null);
 expect(writeCrossToolContext({from:"adversary",to:"warroom",label:"x",context:"x"})).toBe(false);
 localStorage.removeItem("omniverse_cross_tool");
});
