import React from "react";
import {act,render,screen,waitFor} from "@testing-library/react";
import CalendarWidget from "../widgets/widgets/CalendarWidget";
import {api} from "../lib/api";
jest.mock("../lib/api",()=>({api:{get:jest.fn()}}));
const row=(id,date,time,title)=>({id,date,time,title,color:"#00F0FF",description:"Synthetic"});
const start=new Date(2027,0,1,10,15);
beforeEach(()=>{api.get.mockReset();jest.useFakeTimers();jest.setSystemTime(start);});
afterEach(()=>jest.useRealTimers());
const load=async rows=>{api.get.mockResolvedValue({data:rows});await act(async()=>{render(<CalendarWidget/>);});};

test("today's upcoming event wins chronologically, not an earlier same-day or tomorrow event",async()=>{
 await load([
  row("past","2027-01-01","09:00","Earlier synthetic event"),
  row("tomorrow","2027-01-02","08:00","Tomorrow synthetic event"),
  row("late","2027-01-01","18:00","Later synthetic event"),
  row("next","2027-01-01","11:00","Next synthetic event"),
 ]);
 expect(screen.getByText("Next synthetic event")).toBeInTheDocument();
 expect(screen.queryByText("Earlier synthetic event")).not.toBeInTheDocument();
 expect(api.get).toHaveBeenCalledTimes(1);expect(api.get).toHaveBeenCalledWith("/events");
});

test("date-only record displays its own local civil date in every host timezone",async()=>{
 await load([row("future","2027-01-02","16:00","Tomorrow fixture")]);
 const date=new Date(2027,0,2,12).toLocaleDateString(undefined,{month:"short",day:"numeric"});
 expect(screen.getByText("Tomorrow fixture")).toBeInTheDocument();expect(screen.getByText(date)).toBeInTheDocument();
});

test("pending or failed read never masquerades as an empty calendar",async()=>{
 let fail;api.get.mockImplementationOnce(()=>new Promise((_,reject)=>{fail=reject;}));
 render(<CalendarWidget/>);expect(screen.getByText("Loading calendar…")).toBeInTheDocument();
 expect(screen.queryByText("No upcoming events")).not.toBeInTheDocument();
 await act(async()=>fail(Error("synthetic offline")));
 expect(screen.getByText("Calendar unavailable")).toBeInTheDocument();
 expect(screen.queryByText("No upcoming events")).not.toBeInTheDocument();
});

test("valid empty response retains the ordinary no-upcoming state",async()=>{
 await load([]);expect(screen.getByText("No upcoming events")).toBeInTheDocument();
});

test("only available valid records may support a partial snapshot",async()=>{
 await load([row("bad","2027-02-30","09:00","Invalid synthetic"),row("valid","2027-01-02",null,"Untimed fixture")]);
 expect(screen.getByText("Untimed fixture")).toBeInTheDocument();expect(screen.getByText("Calendar may be incomplete")).toBeInTheDocument();
 expect(screen.queryByText("Invalid synthetic")).not.toBeInTheDocument();
});

test("minute tick updates next event and calendar month when local midnight passes",async()=>{
 jest.setSystemTime(new Date(2027,0,31,23,59,30));
 await load([row("ending","2027-01-31",null,"Today's untimed fixture"),row("next","2027-02-01","10:00","Next month's fixture")]);
 expect(screen.getByText("Today's untimed fixture")).toBeInTheDocument();
 expect(screen.getByText(new Date(2027,0,31).toLocaleDateString(undefined,{month:"long",year:"numeric"}))).toBeInTheDocument();
 act(()=>jest.advanceTimersByTime(60000));
 expect(screen.getByText("Next month's fixture")).toBeInTheDocument();
 expect(screen.getByText(new Date(2027,1,1).toLocaleDateString(undefined,{month:"long",year:"numeric"}))).toBeInTheDocument();
 expect(api.get).toHaveBeenCalledTimes(1);
});

test("malformed whole response is unavailable, capped records cannot prove there are no upcoming events",async()=>{
 api.get.mockResolvedValueOnce({data:{items:[]}});
 let view;await act(async()=>{view=render(<CalendarWidget/>);});
 expect(screen.getByText("Calendar unavailable")).toBeInTheDocument();
 view.unmount();
 await load(Array.from({length:200},(_,i)=>row("old"+i,"2026-12-31","12:00","Archived fixture "+i)));
 expect(screen.getByText("No upcoming events in loaded records")).toBeInTheDocument();
 expect(screen.getByText("Calendar may be incomplete")).toBeInTheDocument();
 expect(screen.queryByText("No upcoming events",{exact:true})).not.toBeInTheDocument();
});
