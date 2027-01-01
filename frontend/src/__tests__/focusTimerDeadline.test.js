import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import FocusTimerWidget from "../widgets/widgets/FocusTimerWidget";
const startAt=Date.parse("2027-01-01T10:00:00Z");
const jump=ms=>{jest.setSystemTime(startAt+ms);act(()=>jest.advanceTimersByTime(1000));};
const press=label=>fireEvent.click(screen.getByRole("button",{name:label}));
const time=value=>expect(document.querySelector(".font-black.tabular-nums")).toHaveTextContent(new RegExp("^"+value+"$"));
beforeEach(()=>{
 jest.useFakeTimers();jest.setSystemTime(startAt);
 window.matchMedia=()=>({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
afterEach(()=>jest.useRealTimers());

test("a delayed browser tick catches up to the elapsed focus deadline",()=>{
 render(<FocusTimerWidget/>);press("Start");
 expect(screen.getByText("FOCUS")).toBeInTheDocument();
 jump(5*60*1000-1000);
 time("20:00");
 expect(screen.getByText((_,el)=>el?.classList.contains("font-mono")&&el.textContent==="20%")).toBeInTheDocument();
});
test("work completes once and shows the full break, without automatically starting it",()=>{
 render(<React.StrictMode><FocusTimerWidget/></React.StrictMode>);press("Start");
 jump(25*60*1000-1000);
 expect(screen.getByText("BREAK")).toBeInTheDocument();
 time("05:00");
 expect(screen.getByRole("group",{name:"1 completed focus session"})).toBeInTheDocument();
 expect(screen.getByRole("button",{name:"Start"})).toBeInTheDocument();
 act(()=>jest.advanceTimersByTime(120000));time("05:00");
 press("Start");act(()=>jest.advanceTimersByTime(5*60*1000));
 expect(screen.getByText("READY")).toBeInTheDocument();
 time("25:00");
 expect(screen.getByRole("group",{name:"1 completed focus session"})).toBeInTheDocument();
});
test("pause uses the actual remaining time and resumes from the same partial second",()=>{
 render(<FocusTimerWidget/>);press("Start");
 jest.setSystemTime(startAt+90500);
 press("Pause");time("23:30");
 act(()=>jest.advanceTimersByTime(60000));
 time("23:30");
 press("Start");act(()=>jest.advanceTimersByTime(1000));
 time("23:29");
});
test("preset and reset are deliberate controls, with the existing initial duration",()=>{
 render(<FocusTimerWidget/>);
 expect(screen.getByText("READY")).toBeInTheDocument();time("25:00");
 press("50m Deep");time("50:00");
 press("Start");act(()=>jest.advanceTimersByTime(1000));time("49:59");
 press("Pause");time("49:59");
 press("90m Flow");time("90:00");
});

test("an overdue work interval does not invent multiple sessions and reset cancels expiry",()=>{
 render(<FocusTimerWidget/>);
 expect(screen.getByRole("button",{name:"25m Focus"})).toHaveAttribute("aria-pressed","true");
 press("Start");jump(2*60*60*1000);
 expect(screen.getByText("BREAK")).toBeInTheDocument();time("05:00");
 expect(screen.getByRole("group",{name:"1 completed focus session"})).toBeInTheDocument();
 press("Start");act(()=>jest.advanceTimersByTime(1000));time("04:59");
 press("Reset focus timer");expect(screen.getByText("READY")).toBeInTheDocument();time("25:00");
 act(()=>jest.advanceTimersByTime(10*60*1000));
 time("25:00");expect(screen.getByRole("group",{name:"1 completed focus session"})).toBeInTheDocument();
});
