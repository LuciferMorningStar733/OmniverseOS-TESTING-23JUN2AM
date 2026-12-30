import {parseActions,parseDateString,parseTimeString,executeActions,buildActionSummary} from "../lib/cortexActions";
import {api,setAuthToken} from "../lib/api";

const task=(id,title,status="todo",editable=true)=>({id,title,status,status_editable:editable,description:"preserved",priority:"medium"});
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:200});
let original,adapter;
const respond=(c,data)=>({data,status:200,statusText:"OK",headers:{},config:c});
const body=c=>JSON.parse(c.data);
beforeEach(()=>{
 original=api.defaults.adapter;
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 setAuthToken("fixture-account-A");adapter=jest.fn();api.defaults.adapter=adapter;
});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("civil days use local date, DST, leap and year boundary without rollover",()=>{
 const now=new Date(2026,11,31,23,55);
 expect(parseDateString("today",now)).toBe("2026-12-31");
 expect(parseDateString("tomorrow",now)).toBe("2027-01-01");
 expect(parseDateString("yesterday",now)).toBe("2026-12-30");
 expect(parseDateString("next week",now)).toBe("2027-01-07");
 expect(parseDateString("next Thursday",now)).toBe("2027-01-07");
 expect(parseDateString("next Sunday",now)).toBe("2027-01-03");
 expect(parseDateString("March 8th 2026",now)).toBe("2026-03-08");
 expect(parseDateString("29 February 2028",now)).toBe("2028-02-29");
 expect(parseDateString("tomorrow",new Date(2026,2,7,23,59))).toBe("2026-03-08");
 expect(parseDateString("tomorrow",new Date(2026,10,1,0,1))).toBe("2026-11-02");
 for(const v of ["2026-02-29","31 April","April 0","April 31 2026","01/02/2027","2026-15-03","July 12 extra","next foo","0000-01-01","2026-01-01T10:00Z"])
  expect(parseDateString(v,now)).toBeNull();
});
test("only omitted time defaults; strict 12/24 hour time",()=>{
 expect(parseTimeString()).toBe("09:00");
 for(const [input,time] of [["8pm","20:00"],["12 am","00:00"],["12 PM","12:00"],["23:59","23:59"],["8:05","08:05"]])expect(parseTimeString(input)).toBe(time);
 for(const v of ["",null,"25:00","12:60","0pm","13am","9:5","noon","8 pm junk"])expect(parseTimeString(v)).toBeNull();
});
test("calendar intent before splitting; preserve quoted title and exact date; reject invalid or compound",()=>{
 const actions=parseActions('open calendar then add 2028-02-29 at 8pm as "Review R&D and Next Steps."');
 expect(actions.map(a=>a.type)).toEqual(["open_app","add_event"]);
 expect(actions[1]).toMatchObject({title:"Review R&D and Next Steps.",date:"2028-02-29",time:"20:00"});
 expect(parseActions('add next Friday as Review')[0].type).toBe("add_event");
 for(const text of ["add 2026-02-29 as Review","add tomorrow at 99:99 as Review","add today at noon as Review","add today as Review and then delete event Old"])
  {expect(parseActions(text)).toHaveLength(1);expect(parseActions(text)[0].type).toBe("invalid_event");}
 expect(parseActions("explain how to add tomorrow as Review").some(a=>a.type==="add_event")).toBe(false);
 expect(parseActions('create task "Compare A and B." with description "Keep it exact."')[0]).toMatchObject({title:"Compare A and B.",description:"Keep it exact."});
 expect(parseActions('mark "Draft" as done')[0]).toMatchObject({type:"complete_task",title:"Draft"});
 expect(parseActions("complete task Draft and then delete event Old")).toEqual([]);
});
test("actual scoped create requests include secure UUID and exact receipts; refresh once",async()=>{
 adapter.mockImplementation(async c=>respond(c,{id:"receipt",...body(c)}));
 const tasks=jest.fn(),calendar=jest.fn();window.addEventListener("cortex:tasks-changed",tasks);window.addEventListener("cortex:calendar-changed",calendar);
 try{
  const results=await executeActions([...parseActions('create task "Fixture" with description "Details"'),...parseActions("add 2028-01-01 as Fixture Event")]);
  expect(results.every(r=>r.success)).toBe(true);
  expect(buildActionSummary(results)).toContain("2028-01-01 at 09:00");
  expect(adapter.mock.calls.map(([c])=>[c.url,c.method,c.headers.Authorization])).toEqual([["/tasks","post","Bearer fixture-account-A"],["/events/calendar","post","Bearer fixture-account-A"]]);
  for(const [c] of adapter.mock.calls)expect(body(c).operation_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(tasks).toHaveBeenCalledTimes(1);expect(calendar).toHaveBeenCalledTimes(1);
 }finally{window.removeEventListener("cortex:tasks-changed",tasks);window.removeEventListener("cortex:calendar-changed",calendar);}
});
test("no false receipt, fallback, automatic retry or invalid mutation",async()=>{
 adapter.mockImplementationOnce(async c=>respond(c,{id:"other",...body(c),title:"Mismatch"})).mockRejectedValueOnce({response:{status:404}});
 const notify=jest.fn();window.addEventListener("cortex:calendar-changed",notify);
 try{
  const result=await executeActions([...parseActions("add 2028-03-01 as Demo"),...parseActions("add 2028-03-02 as Demo2"),...parseActions("add tomorrow at bad as Demo3"),{type:"add_event",title:"Invalid",date:"2026-02-29",time:"09:00"}]);
  expect(result.every(r=>!r.success)).toBe(true);expect(buildActionSummary(result)).toBeNull();
  expect(adapter).toHaveBeenCalledTimes(2);expect(notify).not.toHaveBeenCalled();
  expect(result[2].error).toMatch(/valid time/);
 }finally{window.removeEventListener("cortex:calendar-changed",notify);}
});
test("complete uses exact unique task and narrow expected-status receipt",async()=>{
 adapter.mockImplementationOnce(c=>Promise.resolve(respond(c,board([task("t 1","Draft","doing"),task("t2","Draft report")]))))
  .mockImplementationOnce(c=>Promise.resolve(respond(c,task("t 1","Draft","done"))));
 const result=await executeActions(parseActions("mark Draft as done"));
 expect(result[0]).toMatchObject({success:true,recordId:"t 1"});
 expect(adapter.mock.calls[1][0].url).toBe("/tasks/t%201/status");
 expect(body(adapter.mock.calls[1][0])).toEqual({expected_status:"doing",status:"done"});
});
test.each([
 ["partial title",board([task("a","Draft report")])],
 ["duplicate",board([task("a","Draft"),task("b","DRAFT")])],
 ["capped",board([task("a","Draft")],true)],
 ["invalid",board([task("a","Draft")],false,1)],
 ["malformed",board([task("a","Draft"),task("a","Draft")])],
 ["legacy",board([task("a","Draft","unknown",false)])],
])("complete held on %s snapshot",async(_,snapshot)=>{
 adapter.mockImplementation(c=>Promise.resolve(respond(c,snapshot)));
 const [r]=await executeActions(parseActions("mark Draft as done"));expect(r.success).toBe(false);expect(adapter).toHaveBeenCalledTimes(1);
});
test("already done is truthful; wrong status receipt is unconfirmed",async()=>{
 adapter.mockImplementationOnce(c=>Promise.resolve(respond(c,board([task("a","Draft","done")]))))
  .mockImplementationOnce(c=>Promise.resolve(respond(c,board([task("a","Draft")]))))
  .mockImplementationOnce(c=>Promise.resolve(respond(c,task("different","Draft","done"))));
 const done=await executeActions(parseActions("complete task Draft"));expect(buildActionSummary(done)).toContain("already done");
 const failed=await executeActions(parseActions("complete task Draft"));expect(failed[0].success).toBe(false);
});
test("task and calendar deletion require board confirmation, no API writes",async()=>{
 const openApp=jest.fn();const result=await executeActions([...parseActions('delete task "Draft"'),...parseActions("cancel Interview from calendar")],{openApp});
 expect(result.every(r=>!r.success&&r.error.includes("No record was deleted"))).toBe(true);
 expect(openApp.mock.calls).toEqual([["tasks"],["calendar"]]);expect(adapter).not.toHaveBeenCalled();
});
test("account switch even A to B to A aborts pending receipt and later workspace mutation",async()=>{
 let resolve,started;
 const ready=new Promise(r=>started=r);
 adapter.mockImplementationOnce(c=>new Promise(r=>{resolve=()=>r(respond(c,{id:"receipt",...body(c)}));started(c);}));
 const changed=jest.fn();window.addEventListener("cortex:tasks-changed",changed);
 try{
  const run=executeActions([...parseActions("create task Test"),...parseActions("add tomorrow as Demo")]);
  const c=await ready;setAuthToken("fixture-account-B");setAuthToken("fixture-account-A");
  expect(c.signal.aborted).toBe(true);resolve();
  const result=await run;expect(result.every(r=>!r.success)).toBe(true);expect(adapter).toHaveBeenCalledTimes(1);expect(changed).not.toHaveBeenCalled();
 }finally{window.removeEventListener("cortex:tasks-changed",changed);}
});
test("overlapping workspace action is not sent",async()=>{
 let resolve,started;const ready=new Promise(r=>started=r);
 adapter.mockImplementationOnce(c=>new Promise(r=>{resolve=()=>r(respond(c,{id:"receipt",...body(c)}));started();}));
 const first=executeActions(parseActions("create task First"));await ready;
 const second=await executeActions(parseActions("create task Second"));
 expect(second[0].error).toMatch(/in progress/);expect(adapter).toHaveBeenCalledTimes(1);
 resolve();expect((await first)[0].success).toBe(true);
});
test("window manager actions still work without authentication",async()=>{
 setAuthToken(null);const openApp=jest.fn(),minimize=jest.fn();
 const results=await executeActions([...parseActions("open calendar"),...parseActions("minimize tasks")],{openApp,minimize,windows:[{id:"w",app:"tasks"}]});
 expect(results.every(r=>r.success)).toBe(true);expect(openApp).toHaveBeenCalledWith("calendar");expect(minimize).toHaveBeenCalledWith("w");
});

test("queued cross-tab identity transition aborts old action even if token returned",async()=>{
 let resolve,started;const ready=new Promise(r=>started=r);
 adapter.mockImplementationOnce(c=>new Promise(r=>{resolve=()=>r(respond(c,{id:"receipt",...body(c)}));started(c);}));
 const run=executeActions(parseActions("create task Cross tab"));const c=await ready;
 window.dispatchEvent(new StorageEvent("storage",{key:"unrelated",oldValue:"old",newValue:"new"}));
 expect(c.signal.aborted).toBe(false);
 // The original token is already back, but notification of the earlier
 // transition still invalidates the action.
 window.dispatchEvent(new StorageEvent("storage",{key:"omniverse_token",oldValue:"fixture-account-A",newValue:"fixture-account-B"}));
 expect(c.signal.aborted).toBe(true);resolve();
 expect((await run)[0].success).toBe(false);
});
test("no secure identity or signed-in workspace means no mutation",async()=>{
 Object.defineProperty(globalThis,"crypto",{configurable:true,value:{}});
 const [noId]=await executeActions(parseActions("create task First"));
 expect(noId.error).toMatch(/No request sent/);
 setAuthToken(null);
 const [noAuth]=await executeActions(parseActions("add tomorrow as Fixture"));
 expect(noAuth.error).toMatch(/Sign in/);
 expect(adapter).not.toHaveBeenCalled();
});
