import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import Dashboard from "../apps/Dashboard";
import {dashboardSnapshot,getAuthToken} from "../lib/api";
import {localDateKey,normalizeDashboard,completionPercent} from "../lib/dashboardEvidence";
import {useOS} from "../context/OSContext";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),dashboardSnapshot:jest.fn()}));
jest.mock("../context/OSContext",()=>({useOS:jest.fn()}));
jest.mock("recharts",()=>{
 const R=require("react");
 return {ResponsiveContainer:({children})=>R.createElement("div",null,children),
 AreaChart:({data,children})=>R.createElement("svg",{"data-testid":"dashboard-chart","data-series":JSON.stringify(data??[])},children),Area:()=>null,Tooltip:()=>null};
});
configure({asyncUtilTimeout:10000});jest.setTimeout(30000);
const metrics=["notes","tasks","events","memories","messages"];
function fixture({zero=false}={}){
 const date=new Date(),today=date.toISOString().slice(0,10);
 const values=zero?[0,0,0,0,0]:[4,4,2,3,8];
 const days=Array.from({length:14},(_,i)=>{
  const d=new Date(today+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+i-13);
  return {date:d.toISOString().slice(0,10),...Object.fromEntries(metrics.map((k,index)=>[k,i===13?values[index]:0]))};
 });
 return {schema:1,activity:{schema:1,timezone:"UTC",basis:"retained records by creation date",
  as_of:date.toISOString(),days,totals:Object.fromEntries(metrics.map((k,i)=>[k,values[i]])),sources:Object.fromEntries(metrics.map(k=>[k,"complete"]))},
  tasks:zero?{total:0,done:0,open:0,other:0}:{total:4,done:1,open:2,other:1},
  focus:{date:localDateKey(date),tasks:{status:"complete",items:zero?[]:[{id:"a",title:"Practise piano",state:"doing"}]},events:{status:"complete",items:zero?[]:[{id:"e",title:"Library visit",time:"10:15"}]}}};
}
const openApp=jest.fn();
beforeEach(()=>{
 jest.resetAllMocks();getAuthToken.mockReturnValue("A");dashboardSnapshot.mockResolvedValue(fixture());useOS.mockReturnValue({openApp});
 window.matchMedia=jest.fn(()=>({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}}));
 window.HTMLCanvasElement.prototype.getContext=jest.fn(()=>({clearRect(){},beginPath(){},moveTo(){},lineTo(){},stroke(){}}));
});
test("actual scoped counts, date-specific focus, task denominator and 14 record bins",async()=>{
 render(<Dashboard/>);await screen.findByText("Practise piano");
 expect(screen.getByRole("button",{name:"Tasks: 1/4"})).toHaveTextContent("1/4");
 expect(screen.getByRole("button",{name:"Memories: 3"})).toBeInTheDocument();
 expect(screen.getByText("Library visit")).toBeInTheDocument();expect(screen.getByText("10:15")).toBeInTheDocument();
 expect(screen.getByText("25%")).toBeInTheDocument();expect(screen.getByText("1 of 4 done")).toBeInTheDocument();
 const days=JSON.parse(screen.getByTestId("dashboard-chart").dataset.series);
 expect(days.length).toBe(14);expect(days.at(-1).y).toBe(21);expect(days.at(-2).y).toBe(0);
 expect(screen.getByText(/21 retained records created/)).toBeInTheDocument();
 expect(screen.queryByText(/All systems nominal|top 20%|queries this session|Review AI model integrations|Gemini 2.5 Flash/)).toBeNull();
 expect(dashboardSnapshot.mock.calls[0].slice(0,2)).toEqual([localDateKey(),"A"]);
 fireEvent.click(screen.getByRole("button",{name:"Tasks: 1/4"}));expect(openApp).toHaveBeenCalledWith("tasks");
});
test("known zero, no tasks rating, no fabricated focus",async()=>{
 dashboardSnapshot.mockResolvedValue(fixture({zero:true}));render(<Dashboard/>);
 await screen.findByRole("button",{name:"Tasks: 0/0"});
 expect(screen.getByRole("button",{name:"Notes: 0"})).toBeInTheDocument();
 expect(screen.getByText("No open tasks returned.")).toBeInTheDocument();
 expect(screen.getByText("No events recorded for this date.")).toBeInTheDocument();
 expect(screen.getByText(/No retained tasks; completion percentage is undefined/)).toBeInTheDocument();
 expect(screen.queryByText("0%")).toBeNull();
 expect(screen.getByText(/0 retained records created/)).toBeInTheDocument();
});
test("partial history cannot become synthetic zero; known totals and capped focus retained",async()=>{
 const partial=fixture();partial.activity.sources.messages="capped";partial.activity.days.forEach(r=>r.messages=null);partial.focus.tasks.status="capped";partial.activity.totals.notes=null;
 dashboardSnapshot.mockResolvedValue(partial);render(<Dashboard/>);
 await screen.findByText("Partial retained-record snapshot");expect(screen.getByRole("button",{name:"Notes: Unavailable"})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Memories: 3"})).toBeInTheDocument();
 expect(JSON.parse(screen.getByTestId("dashboard-chart").dataset.series).every(r=>r.y===null)).toBe(true);
 expect(screen.getByText("14-day total unavailable")).toBeInTheDocument();expect(screen.getByTestId("dashboard-task-focus-status")).toHaveTextContent("Open task list capped.");
});
test("failed refresh immediately clears old record content, unknown is not zero",async()=>{
 render(<Dashboard/>);await screen.findByText("Practise piano");
 dashboardSnapshot.mockRejectedValueOnce(Error("offline"));
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Refresh"})));
 expect(await screen.findByRole("status")).toHaveTextContent("Workspace snapshot unavailable");
 expect(screen.queryByText("Practise piano")).toBeNull();expect(screen.getByRole("button",{name:"Tasks: Unavailable"})).toBeInTheDocument();
});
test("account switch cancels late prior snapshot and clears per-session customised launch apps",async()=>{
 let late;dashboardSnapshot.mockImplementationOnce(()=>new Promise(r=>late=r)).mockResolvedValueOnce(fixture({zero:true}));
 render(<Dashboard/>);const signal=dashboardSnapshot.mock.calls[0][2];
 fireEvent.click(screen.getByRole("button",{name:"Edit quick launch"}));fireEvent.click(screen.getByRole("button",{name:"Remove Notes"}));expect(screen.queryByTestId("quick-notes")).toBeNull();
 getAuthToken.mockReturnValue("B");await act(async()=>window.dispatchEvent(new Event("omniverse:auth-changed")));
 await screen.findByRole("button",{name:"Tasks: 0/0"});await act(async()=>late(fixture()));
 expect(signal.aborted).toBe(true);expect(screen.queryByText("Practise piano")).toBeNull();expect(screen.getByTestId("quick-notes")).toBeInTheDocument();
 expect(dashboardSnapshot.mock.calls[1][1]).toBe("B");
});
test("malformed day sequences, inconsistent counts, unknown-as-zero and other date rejected",()=>{
 const base=fixture();expect(completionPercent(normalizeDashboard(base,localDateKey()).tasks)).toBe(25);
 const bad=fixture();bad.activity.days[0].date=bad.activity.days[1].date;expect(()=>normalizeDashboard(bad,localDateKey())).toThrow();
 const other=fixture();other.tasks.done=5;expect(()=>normalizeDashboard(other,localDateKey())).toThrow();
 const fake=fixture();fake.activity.sources.messages="unavailable";expect(()=>normalizeDashboard(fake,localDateKey())).toThrow();
 expect(()=>normalizeDashboard(fixture(),"2020-01-01")).toThrow();
 expect(completionPercent({total:0,done:0})).toBeNull();
});
test("actual same-account refresh supersedes late earlier request",async()=>{
 let finish;dashboardSnapshot.mockImplementationOnce(()=>new Promise(r=>finish=r)).mockResolvedValueOnce(fixture({zero:true}));
 render(<Dashboard/>);const s=dashboardSnapshot.mock.calls[0][2];await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Refresh"})));
 await screen.findByRole("button",{name:"Tasks: 0/0"});await act(async()=>finish(fixture()));
 expect(s.aborted).toBe(true);expect(screen.queryByText("Practise piano")).toBeNull();
});

test("valid unicode title and absent task denominator remain truthful",()=>{
 const data=fixture();data.focus.tasks.items[0].title="😀".repeat(200);const result=normalizeDashboard(data,localDateKey());
 expect([...result.focus.tasks.items[0].title]).toHaveLength(200);
 data.tasks=null;data.activity.totals.tasks=null;
 expect(normalizeDashboard(data,localDateKey()).tasks).toBeNull();
});

test("quick launch picker prevents an eleventh choice and supports explicit replacement", async () => {
  getAuthToken.mockReturnValue("P68-picker-fixture");
  render(<Dashboard />);
  await screen.findByText("Practise piano");
  fireEvent.click(screen.getByRole("button",{name:"Edit quick launch"}));
  fireEvent.click(screen.getByRole("button",{name:"Add quick launch apps"}));
  const browser=screen.getByRole("button",{name:"Browser",exact:true});
  const notes=screen.getByRole("button",{name:"Notes",exact:true});
  expect(browser).toBeDisabled();
  expect(browser).toHaveAttribute("aria-pressed","false");
  expect(notes).toBeEnabled();
  expect(notes).toHaveAttribute("aria-pressed","true");
  expect(screen.getByText("Customize Apps").parentElement.querySelector("[aria-live=polite]")).toHaveTextContent(/10 of 10 selected.*Remove one/);
  fireEvent.click(browser);
  expect(browser).toHaveAttribute("aria-pressed","false");
  fireEvent.click(notes);
  expect(notes).toHaveAttribute("aria-pressed","false");
  expect(browser).toBeEnabled();
  expect(screen.getByText("Customize Apps").parentElement.querySelector("[aria-live=polite]")).toHaveTextContent(/9 of 10 selected/);
  fireEvent.click(browser);
  expect(browser).toHaveAttribute("aria-pressed","true");
  expect(screen.getByText("Customize Apps").parentElement.querySelector("[aria-live=polite]")).toHaveTextContent(/10 of 10 selected.*Remove one/);
  fireEvent.click(screen.getByRole("button",{name:"Save"}));
  expect(screen.getByTestId("quick-browser")).toBeInTheDocument();
  expect(screen.queryByTestId("quick-notes")).not.toBeInTheDocument();
  expect(openApp).not.toHaveBeenCalled();
});
