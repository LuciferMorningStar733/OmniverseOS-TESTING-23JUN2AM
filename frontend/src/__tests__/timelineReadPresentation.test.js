import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import TimelineApp from "../apps/TimelineApp";
import {timelineApi} from "../lib/intelligenceApi";
import {getTimeline} from "../lib/activityTimeline";
jest.mock("../lib/intelligenceApi",()=>({timelineApi:{list:jest.fn()}}));
jest.mock("../lib/activityTimeline",()=>({getTimeline:jest.fn()}));
const now=new Date("2026-12-29T10:00:00Z");
const row={id:"sample-note",title:"Synthetic note fixture",type:"note_created",created_at:now.toISOString()};
beforeEach(()=>{
 window.matchMedia=()=>({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 timelineApi.list.mockReset().mockResolvedValue([row]);getTimeline.mockReset().mockReturnValue([]);
});
test("filter state is announced and a no-match view does not claim all history is empty",async()=>{
 render(<TimelineApp/>);await screen.findByText("Synthetic note fixture");
 expect(screen.getByRole("button",{name:"All"})).toHaveAttribute("aria-pressed","true");
 fireEvent.click(screen.getByRole("button",{name:"Tasks"}));
 expect(screen.getByRole("button",{name:"Tasks"})).toHaveAttribute("aria-pressed","true");
 expect(screen.getByRole("button",{name:"All"})).toHaveAttribute("aria-pressed","false");
 expect(await screen.findByText("No matching timeline events in Tasks.")).toBeInTheDocument();
 expect(screen.getByText("0 of 1 events")).toBeInTheDocument();
 expect(screen.queryByText("No timeline events yet.")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"All"}));expect(await screen.findByText("Synthetic note fixture")).toBeInTheDocument();
 expect(timelineApi.list).toHaveBeenCalledTimes(1);
});
test("failed server read does not represent an empty timeline as verified",async()=>{
 timelineApi.list.mockRejectedValueOnce(Error("synthetic unavailable"));
 render(<TimelineApp/>);
 expect(await screen.findByText("Server timeline unavailable. Previously loaded events may be out of date.")).toBeInTheDocument();
 expect(screen.getByText("No available timeline events.")).toBeInTheDocument();
 expect(screen.queryByText("No timeline events yet.")).not.toBeInTheDocument();
});
test("named refresh retains prior events with explicit read failure, then recovers",async()=>{
 render(<TimelineApp/>);await screen.findByText("Synthetic note fixture");
 timelineApi.list.mockRejectedValueOnce(Error("synthetic unavailable"));
 fireEvent.click(screen.getByRole("button",{name:"Refresh timeline"}));
 expect(await screen.findByText("Server timeline unavailable. Previously loaded events may be out of date.")).toBeInTheDocument();
 expect(screen.getByText("Synthetic note fixture")).toBeInTheDocument();
 timelineApi.list.mockResolvedValueOnce([]);
 fireEvent.click(screen.getByRole("button",{name:"Refresh timeline"}));
 expect(await screen.findByText("No timeline events yet.")).toBeInTheDocument();
 expect(screen.queryByText(/Server timeline unavailable/)).not.toBeInTheDocument();
 expect(timelineApi.list).toHaveBeenCalledTimes(3);
});
test("successful genuinely empty timeline keeps normal empty state",async()=>{
 timelineApi.list.mockResolvedValueOnce([]);
 render(<TimelineApp/>);
 expect(await screen.findByText("No timeline events yet.")).toBeInTheDocument();
 expect(screen.queryByText(/Server timeline unavailable/)).not.toBeInTheDocument();
});
test("non-array server response is marked unavailable without discarding local events",async()=>{
 timelineApi.list.mockResolvedValueOnce({message:"bad synthetic shape"});
 getTimeline.mockReturnValue([{ts:now.getTime(),type:"app_open",appId:"Synthetic local app"}]);
 render(<TimelineApp/>);
 expect(await screen.findByText("Synthetic local app")).toBeInTheDocument();
 expect(screen.getByText(/Server timeline unavailable/)).toBeInTheDocument();
 expect(screen.queryByText("No timeline events yet.")).not.toBeInTheDocument();
});
test("a superseded refresh cannot overwrite the latest result or failure state",async()=>{
 render(<TimelineApp/>);await screen.findByText("Synthetic note fixture");
 let rejectOld;
 timelineApi.list.mockImplementationOnce(()=>new Promise((_,reject)=>{rejectOld=reject;}));
 fireEvent.click(screen.getByRole("button",{name:"Refresh timeline"}));
 await waitFor(()=>expect(rejectOld).toBeDefined());
 expect(screen.getByRole("status",{name:"Loading timeline"})).toBeInTheDocument();
 timelineApi.list.mockResolvedValueOnce([{...row,id:"newest",title:"Latest synthetic result"}]);
 fireEvent.click(screen.getByRole("button",{name:"Refresh timeline"}));
 expect(await screen.findByText("Latest synthetic result")).toBeInTheDocument();
 await act(async()=>rejectOld(Error("old request")));
 expect(screen.getByText("Latest synthetic result")).toBeInTheDocument();
 expect(screen.queryByText(/Server timeline unavailable/)).not.toBeInTheDocument();
 expect(timelineApi.list).toHaveBeenCalledTimes(3);
});
test("out-of-order successful reads keep newest displayed timeline",async()=>{
 render(<TimelineApp/>);await screen.findByText("Synthetic note fixture");
 const refresh=()=>screen.queryByRole("button",{name:"Refresh timeline"})||screen.getByRole("button",{name:""});
 let finishOld;
 timelineApi.list.mockImplementationOnce(()=>new Promise(resolve=>{finishOld=resolve;}));
 fireEvent.click(refresh());
 await waitFor(()=>expect(finishOld).toBeDefined());
 timelineApi.list.mockResolvedValueOnce([{...row,id:"fresh",title:"Fresh synthetic history"}]);
 fireEvent.click(refresh());await screen.findByText("Fresh synthetic history");
 await act(async()=>finishOld([{...row,id:"stale",title:"Superseded synthetic history"}]));
 expect(screen.getByText("Fresh synthetic history")).toBeInTheDocument();
 expect(screen.queryByText("Superseded synthetic history")).not.toBeInTheDocument();
});
