import React from "react";
import {fireEvent,render,screen,within,waitFor} from "@testing-library/react";
import TimelineApp from "../apps/TimelineApp";
import {timelineApi} from "../lib/intelligenceApi";
import {getTimeline} from "../lib/activityTimeline";
jest.mock("../lib/intelligenceApi",()=>({timelineApi:{list:jest.fn()}}));
jest.mock("../lib/activityTimeline",()=>({getTimeline:jest.fn()}));
const event=(id,title,type,date)=>({id,title,type,created_at:date.toISOString()});
test("timeline labels local civil days across midnight and keeps groups distinct",async()=>{
 jest.useFakeTimers();jest.setSystemTime(new Date(2027,0,1,0,15));let view;
 window.matchMedia=()=>({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 timelineApi.list.mockResolvedValue([event("today","After midnight fixture","note_created",new Date(2027,0,1,0,5)),event("prior","Before midnight fixture","task_created",new Date(2026,11,31,23,55)),event("older","Older fixture","note_updated",new Date(2026,11,30,23,55))]);
 getTimeline.mockReturnValue([{ts:new Date(2026,11,31,23,50).getTime(),type:"app_open",appId:"Synthetic local fixture"}]);
 try{
  view=render(<TimelineApp/>);await screen.findByText("After midnight fixture");
  const today=screen.getByText("Today",{exact:true}),yesterday=screen.getByText("Yesterday",{exact:true});
  expect(today).toHaveTextContent("(1)");expect(yesterday).toHaveTextContent("(2)");
  expect(within(today.parentElement).getByText("After midnight fixture")).toBeInTheDocument();expect(within(yesterday.parentElement).getByText("Before midnight fixture")).toBeInTheDocument();expect(within(yesterday.parentElement).getByText("Synthetic local fixture")).toBeInTheDocument();
  const olderLabel=new Date(2026,11,30,23,55).toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric"});expect(within(screen.getByText(olderLabel).parentElement).getByText("Older fixture")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button",{name:"Tasks"}));await waitFor(()=>expect(screen.getByText("Yesterday",{exact:true})).toHaveTextContent("(1)"));expect(screen.getByText("Before midnight fixture")).toBeInTheDocument();
 }finally{view?.unmount();jest.useRealTimers();}
});
