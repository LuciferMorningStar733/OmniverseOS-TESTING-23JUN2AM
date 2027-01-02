import React from "react";
import {act, render, screen} from "@testing-library/react";
import RecentActivityWidget from "../widgets/widgets/RecentActivityWidget";
import {api} from "../lib/api";

jest.mock("../lib/api",()=>({api:{get:jest.fn()}}));
const now=new Date("2027-01-01T10:00:00Z");
const row=(id,title,created_at)=>({id,title,created_at});
const loaded=(notes=[],tasks=[],events=[])=>api.get.mockImplementation(path=>Promise.resolve({data:({"/notes":notes,"/tasks":tasks,"/events":events})[path]}));
beforeEach(()=>{api.get.mockReset();jest.useFakeTimers();jest.setSystemTime(now);});
afterEach(()=>jest.useRealTimers());

test("a pending read never presents an empty activity feed",async()=>{
 let release;api.get.mockImplementation(()=>new Promise(resolve=>{release=resolve;}));
 render(<RecentActivityWidget/>);
 expect(screen.getByText("Loading activity…")).toBeInTheDocument();
 expect(screen.queryByText("No recent activity")).not.toBeInTheDocument();
 expect(api.get.mock.calls.map(([path])=>path)).toEqual(["/notes","/tasks","/events"]);
 expect(release).toBeDefined();
});

test("three unavailable sources are reported as unavailable",async()=>{
 api.get.mockRejectedValue(Error("synthetic outage"));
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("Activity unavailable")).toBeInTheDocument();
 expect(screen.queryByText("No recent activity")).not.toBeInTheDocument();
});

test("a successful empty snapshot remains empty",async()=>{
 loaded();await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("No recent activity")).toBeInTheDocument();
 expect(api.get).toHaveBeenCalledTimes(3);
});

test("malformed and rejected sources do not hide available activity",async()=>{
 api.get.mockImplementation(path=>path==="/notes"?Promise.resolve({data:{rows:[]}}):
   path==="/tasks"?Promise.reject(Error("synthetic offline")):
   Promise.resolve({data:[row("shared","Available event","2027-01-01T09:59:00Z")]}));
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("Available event")).toBeInTheDocument();
 expect(screen.getByText("Activity may be incomplete")).toBeInTheDocument();
 expect(screen.queryByText("No recent activity")).not.toBeInTheDocument();
});

test("an empty available source with other sources missing is not a proven empty feed",async()=>{
 api.get.mockImplementation(path=>path==="/notes"?Promise.resolve({data:[]}):Promise.reject(Error("synthetic offline")));
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("No activity in loaded records")).toBeInTheDocument();
 expect(screen.getByText("Activity may be incomplete")).toBeInTheDocument();
 expect(screen.queryByText("No recent activity")).not.toBeInTheDocument();
});

test("recent creation times choose the newest records before the per-source cap",async()=>{
 loaded([row("a","Old 1","2026-12-30T01:00:00Z"),row("b","Old 2","2026-12-30T02:00:00Z"),row("c","Old 3","2026-12-30T03:00:00Z"),row("d","Newest note","2027-01-01T09:59:00Z")],
 [row("d","Newest task","2027-01-01T09:58:00Z")],[row("d","Newest event","2027-01-01T09:57:00Z")]);
 await act(async()=>{render(<RecentActivityWidget/>);});
 const names=screen.getAllByText(/Newest (note|task|event)/).map(el=>el.textContent);
 expect(names).toEqual(["Newest note","Newest task","Newest event"]);
 expect(screen.queryByText("Old 1")).not.toBeInTheDocument();
});

test("invalid rows, malformed labels, and future times are not fabricated as recent",async()=>{
 loaded([null,row("future","Future record","2027-01-02T10:00:00Z"),row("unknown",{invalid:true},"bad"),row("ok","Valid note","2027-01-01T09:59:00Z")]);
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("Valid note")).toBeInTheDocument();
 expect(screen.getByText("Future timestamp")).toBeInTheDocument();
 expect(screen.getByText("Time unknown")).toBeInTheDocument();
 expect(screen.getByText("Activity may be incomplete")).toBeInTheDocument();
 expect(screen.queryByText("NaNd ago")).not.toBeInTheDocument();
 expect(screen.queryByText("just now")).not.toBeInTheDocument();
});

test("displayed relative ages advance without further network reads",async()=>{
 loaded([row("note","Aging note","2027-01-01T09:59:30Z")]);
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("just now")).toBeInTheDocument();
 act(()=>jest.advanceTimersByTime(60000));
 expect(screen.getByText("1m ago")).toBeInTheDocument();
 expect(api.get).toHaveBeenCalledTimes(3);
});

test("server-capped snapshots do not imply that all records were inspected",async()=>{
 loaded(Array.from({length:200},(_,i)=>row("n"+i,"Fixture "+i,"2027-01-01T09:59:00Z")));
 await act(async()=>{render(<RecentActivityWidget/>);});
 expect(screen.getByText("Activity may be incomplete")).toBeInTheDocument();
 expect(screen.getAllByText(/^Fixture /)).toHaveLength(3);
});
