import {CortexScheduler,reminderDraft,cortexScheduler} from "../lib/cortexScheduler";
import {executeCmdCommands,parseCmdTags} from "../lib/cmdTagParser";
import {api,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({api:{get:jest.fn(),post:jest.fn()},getAuthToken:jest.fn()}));
const first={id:"job-a",operation_id:"op-a",title:"Test A",delay_ms:1000,recur:"none",created_ms:1000,due_ms:2000,status:"scheduled",last_ack_due:null};
const listing=items=>({data:{schema:1,delivery:"connected-workspace",server_ms:1000,capped:false,items}});
const defer=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const setup=()=>{let scope="a";const transport={get:jest.fn().mockResolvedValue(listing([])),post:jest.fn()};const s=new CortexScheduler(transport,()=>scope,()=>"operation-fixture");return {s,transport,switchUser:()=>scope="b"};};
beforeEach(()=>{jest.clearAllMocks();getAuthToken.mockReturnValue("test-session");});
afterEach(()=>cortexScheduler.stop());
test("bounded text-only draft; rejects malformed duration and recur",()=>{
 expect(reminderDraft({title:" test ",delay_ms:1000})).toEqual({title:"test",delay_ms:1000,recur:"none"});
 for(const d of [{title:"test",delay_ms:0},{title:"test",delay_ms:Infinity},{title:"test",delay_ms:1000,recur:"hourly"},{title:"\n",delay_ms:1000},{title:"a\nb",delay_ms:1000}])expect(reminderDraft(d)).toBeNull();
});
test("assistant tag is a pending proposal, never a network write",async()=>{
 api.get.mockResolvedValue(listing([]));await cortexScheduler.start();
 const original=global.crypto;Object.defineProperty(global,"crypto",{configurable:true,value:{randomUUID:()=>"fixture-op"}});
 try{
  const fn=jest.fn(),text='[CMD:SCHEDULE:{"id":"untrusted","title":"Check notes","delay_ms":60000,"recur":"none"}]';
  executeCmdCommands(parseCmdTags(text).commands,{onSchedule:fn});
  expect(fn).toHaveBeenCalledTimes(1);expect(api.post).not.toHaveBeenCalled();
  expect(cortexScheduler.snapshot().proposals[0]).toEqual({operation_id:"fixture-op",title:"Check notes",delay_ms:60000,recur:"none"});
  executeCmdCommands(parseCmdTags(text).commands,{onSchedule:fn});expect(fn).toHaveBeenCalledTimes(1);
 }finally{Object.defineProperty(global,"crypto",{configurable:true,value:original});}
});
test("server list verified, overdue delivered as due without local storage",async()=>{
 const {s,transport}=setup();transport.get.mockResolvedValue(listing([{...first,status:"due"}]));
 await s.start();expect(s.listJobs()[0].status).toBe("due");expect(s.formatRemaining(s.listJobs()[0])).toBe("due");
 expect(transport.get).toHaveBeenCalledWith("/workspace-reminders",{expectedAuthScope:"a"});
});
test("failed load is unavailable, not fake zero",async()=>{
 const {s,transport}=setup();transport.get.mockRejectedValue(Error("offline"));expect(await s.start()).toBe(false);
 expect(s.snapshot().status).toBe("unavailable");expect(s.listJobs()).toEqual([]);
});
test("create requires exact receipt; retry same operation ID",async()=>{
 const {s,transport}=setup();await s.start();const req={title:"Test A",delay_ms:1000,recur:"none",operation_id:"op-a"};
 transport.post.mockResolvedValueOnce({data:{schema:1,stored:true,server_ms:1000,entry:{...first,title:"Wrong"}}});
 await expect(s.schedule(req)).rejects.toThrow("unconfirmed");
 transport.post.mockResolvedValueOnce({data:{schema:1,stored:true,server_ms:1000,entry:first}});transport.get.mockResolvedValue(listing([first]));
 expect(await s.schedule(req)).toEqual(first);expect(transport.post.mock.calls[0][1]).toEqual(transport.post.mock.calls[1][1]);
});
test("scope switch discards private prior list and blocks stale response",async()=>{
 const {s,transport,switchUser}=setup();const d=defer();transport.get.mockReturnValueOnce(d.promise);
 const loading=s.start();await Promise.resolve();switchUser();transport.get.mockResolvedValueOnce(listing([]));await s.start();
 d.resolve(listing([first]));await loading;expect(s.listJobs()).toEqual([]);
});
test("ack verified exact occurrence and stale poll cannot resurrect it",async()=>{
 const {s,transport}=setup();const due={...first,status:"due"};transport.get.mockResolvedValue(listing([due]));await s.start();
 const old=defer();transport.get.mockReturnValueOnce(old.promise);const poll=s.refresh();await Promise.resolve();
 transport.post.mockResolvedValue({data:{schema:1,acknowledged:true,entry:{...due,status:"acknowledged",last_ack_due:due.due_ms}}});
 transport.get.mockResolvedValue(listing([]));await s.acknowledge(due);old.resolve(listing([due]));await poll;
 expect(s.listJobs()).toEqual([]);expect(transport.post).toHaveBeenCalledWith("/workspace-reminders/job-a/ack",{due_ms:2000},{expectedAuthScope:"a"});
});
test("unconfirmed cancellation leaves record, successful exact receipt removes",async()=>{
 const {s,transport}=setup();transport.get.mockResolvedValue(listing([first]));await s.start();
 transport.post.mockResolvedValueOnce({data:{schema:1,cancelled:true,entry:{...first,status:"scheduled"}}});
 await expect(s.cancel(first.id)).rejects.toThrow("unconfirmed");expect(s.listJobs()).toEqual([first]);
 transport.post.mockResolvedValueOnce({data:{schema:1,cancelled:true,entry:{...first,status:"cancelled"}}});transport.get.mockResolvedValue(listing([]));await s.cancel(first.id);expect(s.listJobs()).toEqual([]);
});
