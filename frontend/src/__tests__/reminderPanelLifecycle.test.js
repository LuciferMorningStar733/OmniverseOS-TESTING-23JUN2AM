import React from "react";
import {render,screen,fireEvent,act,waitFor} from "@testing-library/react";
import ReminderPanel from "../components/ReminderPanel";
import MorningBriefing from "../components/MorningBriefing";
import {cortexScheduler} from "../lib/cortexScheduler";
import {api,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({api:{get:jest.fn(),post:jest.fn()},getAuthToken:jest.fn()}));
const listing=items=>({data:{schema:1,delivery:"connected-workspace",server_ms:1000,items,capped:false}});
const brief={schema:1,mode:"on-return-read-only",generatedAt:1234567,timezone:"UTC",partial:true,sources:{notes:"unavailable",tasks:"available",events:"available"},greeting:"Checked now.",items:[{type:"action",title:"Open test task",body:"One item",urgency:"normal"}]};
beforeEach(()=>{jest.clearAllMocks();getAuthToken.mockReturnValue("fixture-session");window.matchMedia=jest.fn().mockImplementation(q=>({matches:false,media:q,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));Object.defineProperty(global,"crypto",{configurable:true,value:{randomUUID:()=>"fixture-op"}});});
afterEach(()=>cortexScheduler.stop());
test("actual Settings panel requires explicit confirmation, retains failed request and retries exact operation",async()=>{
 api.get.mockResolvedValue(listing([]));await cortexScheduler.start();render(<ReminderPanel/>);
 act(()=>{cortexScheduler.propose({title:"Study notes",delay_ms:60000,recur:"none"});});
 expect(screen.getByText("Study notes")).toBeInTheDocument();expect(api.post).not.toHaveBeenCalled();
 api.post.mockRejectedValueOnce(Error("offline"));
 fireEvent.click(screen.getByRole("button",{name:"Confirm reminder Study notes"}));await screen.findByText(/Save unconfirmed/);
 const req=api.post.mock.calls[0][1];
 const entry={...req,id:"server-id",created_ms:1000,due_ms:61000,status:"scheduled",last_ack_due:null};
 api.post.mockResolvedValueOnce({data:{schema:1,stored:true,server_ms:1000,entry}});api.get.mockResolvedValue(listing([entry]));
 fireEvent.click(screen.getByRole("button",{name:"Retry same reminder"}));await screen.findByText(/Saved by server/);
 expect(api.post.mock.calls[1][1]).toEqual(req);expect(screen.getByRole("button",{name:"Cancel reminder Study notes"})).toBeInTheDocument();
});
test("server failure explicitly unavailable, no browser fake empty",async()=>{
 api.get.mockRejectedValue(Error("offline"));await cortexScheduler.start();render(<ReminderPanel/>);
 expect(screen.getByText("Server reminders unavailable")).toBeInTheDocument();
 expect(screen.queryByText("No active server reminders.")).not.toBeInTheDocument();
});
test("real cinematic return modal shows checked-now and partial source warning",async()=>{
 api.get.mockResolvedValue({data:brief});const dismiss=jest.fn();render(<MorningBriefing userId="test" onDismiss={dismiss}/>);
 await screen.findByText("Open test task");expect(screen.getByText(/partial check/)).toBeInTheDocument();
 expect(screen.getByText("Cortex · return-time check")).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:/Got it/}));expect(dismiss).toHaveBeenCalledTimes(1);
});
test("real return modal exposes error and retry instead of silently disappearing",async()=>{
 api.get.mockRejectedValueOnce(Error("offline")).mockResolvedValueOnce({data:brief});
 render(<MorningBriefing userId="test" onDismiss={jest.fn()}/>);
 await screen.findByText(/Workspace check unavailable/);fireEvent.click(screen.getByRole("button",{name:"Retry"}));await screen.findByText("Open test task");
 expect(api.post).not.toHaveBeenCalled();
});
test("manual reminder form sends exact interval and recurrence after explicit button click",async()=>{
 api.get.mockResolvedValue(listing([]));await cortexScheduler.start();render(<ReminderPanel/>);
 fireEvent.change(screen.getByLabelText("Reminder title"),{target:{value:"Check draft"}});
 fireEvent.change(screen.getByLabelText("Delay in minutes"),{target:{value:"5"}});
 fireEvent.change(screen.getByLabelText("Repeat"),{target:{value:"weekly"}});
 expect(api.post).not.toHaveBeenCalled();
 api.post.mockImplementationOnce(async(path,req)=>{
   const entry={...req,id:"manual-id",created_ms:1000,due_ms:301000,status:"scheduled",last_ack_due:null};
   api.get.mockResolvedValue(listing([entry]));
   return {data:{schema:1,stored:true,server_ms:1000,entry}};
 });
 fireEvent.click(screen.getByRole("button",{name:"Save reminder"}));await screen.findByText(/Saved by server/);
 expect(api.post.mock.calls[0][1]).toEqual({title:"Check draft",delay_ms:300000,recur:"weekly",operation_id:"fixture-op"});
 expect(screen.getByRole("button",{name:"Cancel reminder Check draft"})).toBeInTheDocument();
});

test("due reminder acknowledgement names identify their own records",async()=>{
 const a={id:"due-a",title:"Review mock notes",created_ms:100,due_ms:900,recur:"none",status:"due"};
 const b={id:"due-b",title:"Check mock draft",created_ms:100,due_ms:950,recur:"weekly",status:"due"};
 const c={id:"scheduled-c",title:"Later mock task",created_ms:100,due_ms:5000,recur:"none",status:"scheduled"};
 api.get.mockResolvedValue(listing([a,b,c]));await cortexScheduler.start();render(<ReminderPanel/>);
 expect(screen.getByRole("button",{name:"Acknowledge reminder Review mock notes"})).toBeEnabled();
 expect(screen.getByRole("button",{name:"Acknowledge reminder Check mock draft"})).toBeEnabled();
 expect(screen.queryByRole("button",{name:"Acknowledge reminder Later mock task"})).not.toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Cancel reminder Review mock notes"})).toBeEnabled();
 expect(screen.queryByRole("button",{name:"Acknowledge",exact:true})).not.toBeInTheDocument();
 expect(api.post).not.toHaveBeenCalled();
});

test("proposed reminder controls identify their visible proposal without writes",async()=>{
 api.get.mockResolvedValue(listing([]));await cortexScheduler.start();render(<ReminderPanel/>);
 let serial=0;crypto.randomUUID=()=>"proposal-"+(++serial);act(()=>{cortexScheduler.propose({title:"Plan study",delay_ms:60000,recur:"none"});cortexScheduler.propose({title:"Pack bag",delay_ms:120000,recur:"none"});});
 expect(screen.getByRole("button",{name:"Confirm reminder Plan study"})).toHaveTextContent("Confirm reminder");
 expect(screen.getByRole("button",{name:"Confirm reminder Pack bag"})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Discard proposal Plan study"})).toHaveTextContent("Discard proposal");
 const other=screen.getByRole("button",{name:"Discard proposal Pack bag"});act(()=>other.focus());expect(other).toHaveFocus();
 expect(api.post).not.toHaveBeenCalled();expect(api.get).toHaveBeenCalledTimes(1);
});
