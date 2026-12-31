import React from "react";
import {fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import Analytics from "../apps/Analytics";
import NeuralMatrix from "../apps/NeuralMatrix";
import {analyticsActivity,workspaceHealth,memoryApi,getAuthToken} from "../lib/api";

jest.mock("../lib/api",()=>({
  analyticsActivity:jest.fn(),workspaceHealth:jest.fn(),getAuthToken:jest.fn(),memoryApi:{list:jest.fn(),getRelevant:jest.fn()}
}));
jest.mock("recharts",()=>{
  const R=require("react");
  const wrap=({children})=>R.createElement("div",null,children);
  const chart=({data,children})=>R.createElement("svg",{"data-testid":"chart-data","data-series":JSON.stringify(data??[])},children);
  const noop=()=>null;
  return {ResponsiveContainer:wrap,AreaChart:chart,LineChart:chart,BarChart:chart,RadarChart:chart,
    Area:noop,Bar:noop,Line:noop,XAxis:noop,YAxis:noop,Tooltip:noop,CartesianGrid:noop,Cell:noop,
    Radar:noop,PolarGrid:noop,PolarAngleAxis:noop};
});
const metrics=["notes","tasks","events","memories","messages"];
const makeSnapshot=()=>{
  const days=Array.from({length:112},(_,i)=>({
    date:new Date(Date.UTC(2026,11,30-111+i)).toISOString().slice(0,10),
    notes:i===111?4:0,tasks:i===111?3:0,events:0,memories:0,messages:i===111?2:0
  }));
  return {schema:1,timezone:"UTC",as_of:"2026-12-30T12:00:00Z",totals:{notes:4,tasks:3,events:0,memories:0,messages:2},
    sources:Object.fromEntries(metrics.map(key=>[key,"complete"])),days};
};
const h={schema:1,scope:"workspace",status:"healthy",timestamp:"2026-12-30T12:00:00Z",database:{status:"connected",latency_ms:12.5,collections:{notes:999},is_mock:false},rate_limiter:{type:"Redis",mode:"configuration_only"}};
const mems=[{id:"a",title:"Train plan",content:"Train timetable",embedding:[1,0]},{id:"b",title:"Station",content:"Station address",embedding:[.8,.6]},{id:"c",title:"Recipes",content:"Recipe list"}];
beforeEach(()=>{
  jest.clearAllMocks();getAuthToken.mockReturnValue("fixture-A");
  window.matchMedia=query=>({matches:false,media:query,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
  analyticsActivity.mockResolvedValue(makeSnapshot());
  workspaceHealth.mockResolvedValue(h);
  memoryApi.list.mockResolvedValue(mems);
  window.HTMLCanvasElement.prototype.getContext=jest.fn(()=>({
    clearRect(){},save(){},translate(){},scale(){},beginPath(){},moveTo(){},lineTo(){},setLineDash(){},stroke(){},restore(){},fillText(){},arc(){},fill(){}
  }));
});
test("Analytics displays sourced timeline, known zero and genuine backend ping; no fake hardware",async()=>{
  render(<Analytics/>);
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("RECORDED"));
  const timeline=screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===14);
  expect(timeline.at(-1)).toMatchObject({date:"2026-12-30",notes:4,tasks:3,messages:2});
  expect(timeline.at(-2)).toMatchObject({notes:0,tasks:0,messages:0});
  fireEvent.click(screen.getByRole("button",{name:"Telemetry"}));
  await screen.findByText("Device Telemetry");
  expect(screen.getAllByText("Not measured")).toHaveLength(3);
  expect(screen.getByText("12.5 ms")).toBeInTheDocument();
  expect(screen.queryByText("12d 4h")).not.toBeInTheDocument();
  expect(screen.queryByText("+18%")).not.toBeInTheDocument();
  expect(screen.queryByText("999")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Performance"}));
  await screen.findByText("Activity Distribution");
  expect(screen.getByText("Recorded Activity Shares")).toBeInTheDocument();
});
test("Analytics refresh distinguishes failed and capped source instead of stale or random counts",async()=>{
  analyticsActivity.mockRejectedValueOnce(new Error("no route"));
  render(<Analytics/>);
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("UNAVAILABLE"));
  expect(screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===14)).toBeUndefined();
  const partial=makeSnapshot();partial.sources.messages="capped";partial.totals.messages=null;
  analyticsActivity.mockResolvedValueOnce(partial);
  fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("PARTIAL"));
  const timeline=screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===14);
  expect(timeline.every(row=>row.messages===null)).toBe(true);
  expect(timeline.at(-1).notes).toBe(4);
});
test("Neural Matrix reads list, never mutates relevance counters, actual node detail and filter",async()=>{
  render(<NeuralMatrix/>);
  await screen.findByText("3 of 3 listed memories");
  expect(memoryApi.list).toHaveBeenCalledTimes(1);
  expect(memoryApi.getRelevant).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Train plan"}));
  expect(screen.getByText("Train timetable")).toBeInTheDocument();
  expect(screen.getByText((_,el)=>el?.tagName==="DIV" && el.textContent==="Stored vector cosine with Station: 0.800")).toBeInTheDocument();
  expect(screen.queryByText("100% Core")).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Close node details"}));
  fireEvent.change(screen.getByRole("textbox",{name:"Filter memory nodes"}),{target:{value:"station"}});
  expect(screen.queryByRole("button",{name:"Train plan"})).not.toBeInTheDocument();
  expect(screen.getByRole("button",{name:"Station"})).toBeInTheDocument();
});
test("Neural Matrix supports canvas selection through the scaled canvas coordinate",async()=>{
  render(<NeuralMatrix/>);
  await screen.findByText("3 of 3 listed memories");
  const canvas=screen.getByLabelText("Neural graph canvas");
  canvas.getBoundingClientRect=()=>({left:100,top:50,width:600,height:400});
  // The core is drawn at backing center and displayed at client (400,250).
  const Pointer=window.PointerEvent;
  window.PointerEvent=window.MouseEvent;
  fireEvent.pointerDown(canvas,{clientX:400,clientY:250});
  fireEvent.pointerUp(canvas,{clientX:400,clientY:250});
  window.PointerEvent=Pointer;
  expect(screen.getByText("Workspace topology, not a measured engine-health or vector score.")).toBeInTheDocument();
});
test("Neural Matrix refresh failure clears old personal nodes and reports unavailable",async()=>{
  render(<NeuralMatrix/>);
  await screen.findByText("3 of 3 listed memories");
  memoryApi.list.mockRejectedValueOnce(new Error("offline"));
  workspaceHealth.mockRejectedValueOnce(new Error("offline"));
  fireEvent.click(screen.getByRole("button",{name:"Refresh records"}));
  await screen.findByText("Memory source unavailable");
  expect(screen.queryByRole("button",{name:"Train plan"})).not.toBeInTheDocument();
  expect(screen.getByRole("status")).toHaveTextContent("Backend health unavailable");
});

test("StrictMode rerun ignores older asynchronous memory and analytics snapshots",async()=>{
  let oldMemory,oldActivity;
  memoryApi.list.mockImplementationOnce(()=>new Promise(r=>oldMemory=r)).mockResolvedValueOnce(mems);
  analyticsActivity.mockImplementationOnce(()=>new Promise(r=>oldActivity=r)).mockResolvedValueOnce(makeSnapshot());
  render(<React.StrictMode><NeuralMatrix/><Analytics/></React.StrictMode>);
  await screen.findByText("3 of 3 listed memories");
  await screen.findByText("RECORDED");
  const old=makeSnapshot();old.days[111].notes=999;
  await import("@testing-library/react").then(({act})=>act(async()=>{
    oldMemory([{id:"old",title:"OLD MEMORY"}]);oldActivity(old);
  }));
  expect(screen.queryByRole("button",{name:"OLD MEMORY"})).not.toBeInTheDocument();
  const timeline=screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===14);
  expect(timeline.at(-1).notes).toBe(4);
});
test("Analytics and Neural Matrix discard previous account results and requests on switch",async()=>{
 let oldActivity,oldMemory;
 analyticsActivity.mockImplementationOnce(()=>new Promise(r=>oldActivity=r)).mockResolvedValueOnce(makeSnapshot());
 memoryApi.list.mockImplementationOnce(()=>new Promise(r=>oldMemory=r)).mockResolvedValueOnce([{id:"fresh",title:"Fresh account memory"}]);
 render(<><Analytics/><NeuralMatrix/></>);await waitFor(()=>expect(analyticsActivity).toHaveBeenCalledTimes(1));
 const oldSignals=[analyticsActivity.mock.calls[0][1],memoryApi.list.mock.calls[0][1]];
 const {act}=await import("@testing-library/react");
 act(()=>{getAuthToken.mockReturnValue("fixture-B");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await screen.findByRole("button",{name:"Fresh account memory"});await screen.findByText("RECORDED");
 expect(oldSignals.every(s=>s.aborted)).toBe(true);expect(analyticsActivity.mock.calls[1][0]).toBe("fixture-B");expect(memoryApi.list.mock.calls[1][0]).toBe("fixture-B");
 const obsolete=makeSnapshot();obsolete.days[111].notes=999;
 await act(async()=>{oldActivity(obsolete);oldMemory([{id:"old",title:"Old account memory"}]);});
 expect(screen.queryByRole("button",{name:"Old account memory"})).not.toBeInTheDocument();
 const timeline=screen.getAllByTestId("chart-data").map(x=>JSON.parse(x.dataset.series)).find(x=>x.length===14);
 expect(timeline.at(-1).notes).toBe(4);
 act(()=>{getAuthToken.mockReturnValue(null);window.dispatchEvent(new Event("storage"));});
 expect(screen.queryByRole("button",{name:"Fresh account memory"})).not.toBeInTheDocument();
 expect(screen.getByText("UNAVAILABLE")).toBeInTheDocument();
});

test("activity heatmap exposes recorded zero, real counts and unknown dates accessibly",async()=>{
 render(<Analytics/>);await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("RECORDED"));
 const group=()=>screen.getByRole("group",{name:"Daily retained record activity, UTC"});
 expect(within(group()).getAllByRole("img")).toHaveLength(112);
 expect(within(group()).getByRole("img",{name:"2026-12-30: 9 retained records"})).toHaveAttribute("title","2026-12-30: 9");
 expect(within(group()).getByRole("img",{name:"2026-12-29: 0 retained records"})).toHaveAttribute("title","2026-12-29: 0");
 const padding=group().querySelectorAll('[title="Outside snapshot"]');expect(padding.length).toBeGreaterThan(0);for(const el of padding)expect(el).toHaveAttribute("aria-hidden","true");
 expect(within(group()).queryByRole("img",{name:"Outside snapshot"})).not.toBeInTheDocument();
 const partial=makeSnapshot();partial.sources.messages="capped";partial.totals.messages=null;analyticsActivity.mockResolvedValueOnce(partial);fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("PARTIAL"));
 expect(within(group()).getByRole("img",{name:"2026-12-30: activity unavailable"})).toHaveAttribute("title","2026-12-30: Unavailable");expect(within(group()).queryByRole("img",{name:"2026-12-30: 0 retained records"})).not.toBeInTheDocument();
});
