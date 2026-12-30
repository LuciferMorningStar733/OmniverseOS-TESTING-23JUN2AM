import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import CalendarApp from "../apps/CalendarApp";
import {calendarBoardApi,getAuthToken} from "../lib/api";
import {localDateKey} from "../lib/calendarEvidence";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),calendarBoardApi:{list:jest.fn(),create:jest.fn(),remove:jest.fn(),legacyList:jest.fn(),legacyCreate:jest.fn()}}));
const day=localDateKey();
const item={id:"one",title:"Interview",date:day,time:"23:59",color:"#00F0FF",description:"Bring CV"};
const board=(items=[],has_more=false,invalid_count=0)=>({schema:1,items,has_more,invalid_count,limit:200});
beforeEach(()=>{
 jest.resetAllMocks();Object.defineProperty(globalThis,"crypto",{configurable:true,value:require("crypto").webcrypto});
 getAuthToken.mockReturnValue("A");calendarBoardApi.list.mockResolvedValue(board([item]));
 window.matchMedia=q=>({matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
test("load failure never pretends there are no events; refresh recovers",async()=>{
 calendarBoardApi.list.mockRejectedValueOnce(Error("offline"));
 render(<CalendarApp/>);await screen.findByText(/Calendar unavailable/);expect(screen.queryByText("No upcoming events")).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await screen.findByRole("button",{name:"Open "+day});
 expect(calendarBoardApi.list.mock.calls[1][0]).toBe("A");
});
test("month chip opens day; confirmed deletion, cancellation and exact receipt",async()=>{
 calendarBoardApi.remove.mockResolvedValue({ok:true,id:"one"});
 render(<CalendarApp/>);const cell=await screen.findByRole("button",{name:"Open "+day});
 fireEvent.click(within(cell).getByText("Interview"));const dialog=await screen.findByRole("dialog");
 fireEvent.click(within(dialog).getByRole("button",{name:"Delete event: Interview"}));const confirm=await screen.findByRole("alertdialog");expect(calendarBoardApi.remove).not.toHaveBeenCalled();
 fireEvent.click(within(confirm).getByRole("button",{name:"Cancel"}));await waitFor(()=>expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
 fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button",{name:"Delete event: Interview"}));
 fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Delete event"}));
 await screen.findByText("Calendar change confirmed");expect(calendarBoardApi.remove).toHaveBeenCalledWith("one","A",expect.any(AbortSignal));
});
test("date selection and uncertain create retries exact operation",async()=>{
 calendarBoardApi.create.mockRejectedValueOnce(Error("lost receipt")).mockImplementationOnce(async(data)=>({id:"saved",...data}));
 render(<CalendarApp/>);fireEvent.click(await screen.findByRole("button",{name:"Open "+day}));
 const input=await screen.findByRole("textbox",{name:"Event title"});fireEvent.change(input,{target:{value:"New event"}});
 fireEvent.click(screen.getByRole("button",{name:"Create Event"}));await screen.findByRole("alert");
 await waitFor(()=>expect(screen.getByRole("button",{name:"Create Event"})).toBeEnabled());
 const first=calendarBoardApi.create.mock.calls[0][0];expect(first.date).toBe(day);expect(first.operation_id).toMatch(/^[0-9a-f-]{36}$/);
 act(()=>{fireEvent.click(screen.getByRole("button",{name:"Create Event"}));fireEvent.click(screen.getByRole("button",{name:"Create Event"}));});
 await screen.findByText("Calendar change confirmed");expect(calendarBoardApi.create).toHaveBeenCalledTimes(2);expect(calendarBoardApi.create.mock.calls[1][0]).toEqual(first);
});
test("week navigation changes actual dates by seven; cap and legacy state explicit",async()=>{
 calendarBoardApi.list.mockResolvedValue(board([{...item,time:null}],true,2));
 render(<CalendarApp/>);await screen.findByText(/Showing latest 200 events/);expect(screen.getByText(/Some event times are unknown/)).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Week"}));await waitFor(()=>expect(screen.getByRole("button",{name:"Next week"})).toBeInTheDocument());
 await screen.findByRole("button",{name:"Open "+day});fireEvent.click(screen.getByRole("button",{name:"Next week"}));const d=new Date();d.setDate(d.getDate()+7);
 await screen.findByRole("button",{name:"Open "+localDateKey(d)});expect(screen.queryByRole("button",{name:"Open "+day})).not.toBeInTheDocument();
});
test("account switch aborts mutation and clears private draft, late receipt ignored",async()=>{
 let resolve;calendarBoardApi.create.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 render(<CalendarApp/>);fireEvent.click(await screen.findByRole("button",{name:"Open "+day}));
 fireEvent.change(await screen.findByRole("textbox",{name:"Event title"}),{target:{value:"private title"}});
 fireEvent.click(screen.getByRole("button",{name:"Create Event"}));const call=calendarBoardApi.create.mock.calls[0];calendarBoardApi.list.mockResolvedValueOnce(board([]));
 act(()=>{getAuthToken.mockReturnValue("B");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await waitFor(()=>expect(screen.queryByRole("textbox",{name:"Event title"})).not.toBeInTheDocument());
 expect(call[2].aborted).toBe(true);await act(async()=>resolve({id:"late",...call[0]}));expect(screen.queryByText("Calendar change confirmed")).not.toBeInTheDocument();
});

test("older deployed calendar still shows records and permits a single explicit legacy create; uncertain write is not replayed",async()=>{
 calendarBoardApi.list.mockRejectedValue({response:{status:404}});calendarBoardApi.legacyList.mockResolvedValue([item]);
 calendarBoardApi.legacyCreate.mockRejectedValue(Error("receipt lost"));
 render(<CalendarApp/>);await screen.findByText(/Older calendar server/);
 fireEvent.click(await screen.findByRole("button",{name:"Open "+day}));
 expect(screen.queryByRole("button",{name:"Delete event: Interview"})).not.toBeInTheDocument();
 fireEvent.change(await screen.findByRole("textbox",{name:"Event title"}),{target:{value:"New meeting"}});
 fireEvent.click(screen.getByRole("button",{name:"Create Event"}));await screen.findByRole("alert");
 await waitFor(()=>expect(screen.getByRole("button",{name:"Create Event"})).toBeEnabled());
 fireEvent.click(screen.getByRole("button",{name:"Create Event"}));await screen.findByText(/cannot safely retry/);
 expect(calendarBoardApi.legacyCreate).toHaveBeenCalledTimes(1);expect(calendarBoardApi.create).not.toHaveBeenCalled();
});

test("mismatched deletion receipt cannot report success",async()=>{
 calendarBoardApi.remove.mockResolvedValue({ok:true,id:"different"});
 render(<CalendarApp/>);fireEvent.click(await screen.findByRole("button",{name:"Open "+day}));
 fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button",{name:"Delete event: Interview"}));
 fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button",{name:"Delete event"}));
 await screen.findByRole("alert");expect(screen.queryByText("Calendar change confirmed")).not.toBeInTheDocument();
});

test("verified Cortex calendar event refresh supersedes an in-flight old snapshot",async()=>{
 let late;calendarBoardApi.list.mockImplementationOnce(()=>new Promise(r=>late=r));
 const updated={...item,id:"new",title:"Cortex created"};
 calendarBoardApi.list.mockResolvedValueOnce(board([updated]));
 render(<CalendarApp/>);
 await waitFor(()=>expect(calendarBoardApi.list).toHaveBeenCalledTimes(1));
 const old=calendarBoardApi.list.mock.calls[0][1];
 act(()=>window.dispatchEvent(new CustomEvent("cortex:calendar-changed")));
 await screen.findByRole("button",{name:"Open "+day});expect(screen.getAllByText("Cortex created").length).toBeGreaterThan(0);
 expect(old.aborted).toBe(true);
 await act(async()=>late(board([item])));
 expect(screen.queryByText("Interview")).not.toBeInTheDocument();
});
