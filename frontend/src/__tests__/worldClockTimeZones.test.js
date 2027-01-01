import React from "react";
import {act,render,screen,within} from "@testing-library/react";
import WorldClockWidget from "../widgets/widgets/WorldClockWidget";

const city=name=>within(screen.getByText(name,{exact:true}).parentElement.parentElement.parentElement);
beforeEach(()=>{
 jest.useFakeTimers();
 window.matchMedia=()=>({matches:true,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
afterEach(()=>jest.useRealTimers());

test("winter clocks display absolute UTC offsets, including India's half hour and midnight",()=>{
 jest.setSystemTime(new Date("2027-01-01T00:05:00Z"));render(<WorldClockWidget/>);
 expect(city("Mumbai").getByText(/UTC\+5:30/)).toBeInTheDocument();
 expect(city("Mumbai").getByText("05:35")).toBeInTheDocument();
 expect(city("New York").getByText(/UTC-5\s/)).toBeInTheDocument();
 expect(city("New York").getByText("19:05")).toBeInTheDocument();
 expect(city("London").getByText(/UTC\+0\s/)).toBeInTheDocument();
 expect(city("London").getByText("00:05")).toBeInTheDocument();
 expect(city("Tokyo").getByText(/UTC\+9\s/)).toBeInTheDocument();
 expect(city("Tokyo").getByText("09:05")).toBeInTheDocument();
});

test("summer offsets reflect each city's daylight saving rules, not host-local time",()=>{
 jest.setSystemTime(new Date("2026-07-01T12:00:00Z"));render(<WorldClockWidget/>);
 expect(city("New York").getByText(/UTC-4\s/)).toBeInTheDocument();
 expect(city("New York").getByText("08:00")).toBeInTheDocument();
 expect(city("London").getByText(/UTC\+1\s/)).toBeInTheDocument();
 expect(city("London").getByText("13:00")).toBeInTheDocument();
 expect(city("Tokyo").getByText(/UTC\+9\s/)).toBeInTheDocument();
 expect(city("Mumbai").getByText(/UTC\+5:30/)).toBeInTheDocument();
});

test("five-second tick remains coherent across a DST hour jump",()=>{
 jest.setSystemTime(new Date("2026-03-08T06:59:57Z"));render(<WorldClockWidget/>);
 expect(city("New York").getByText("01:59")).toBeInTheDocument();
 expect(city("New York").getByText(/UTC-5\s/)).toBeInTheDocument();
 act(()=>jest.advanceTimersByTime(5000));
 expect(city("New York").getByText("03:00")).toBeInTheDocument();
 expect(city("New York").getByText(/UTC-4\s/)).toBeInTheDocument();
 expect(city("Mumbai").getByText("12:30")).toBeInTheDocument();
 expect(city("Mumbai").getByText(/UTC\+5:30/)).toBeInTheDocument();
});

test("existing pinned cities and local day/night cues remain visible",()=>{
 jest.setSystemTime(new Date("2026-07-01T12:00:00Z"));render(<WorldClockWidget/>);
 for(const name of ["New York","London","Tokyo","Mumbai"])expect(screen.getByText(name,{exact:true})).toBeInTheDocument();
 expect(screen.queryByText("Sydney",{exact:true})).not.toBeInTheDocument();
 expect(city("New York").getByText(/☀️/)).toBeInTheDocument();
 expect(city("Tokyo").getByText(/🌙/)).toBeInTheDocument();
});

test("unsupported clock data is honest and does not invent a day/night cue",()=>{
 jest.setSystemTime(new Date("2027-01-01T00:05:00Z"));
 const RealDateTimeFormat=Intl.DateTimeFormat;
 const spy=jest.spyOn(Intl,"DateTimeFormat").mockImplementation((locales,options)=>{
  if(options?.timeZone==="Asia/Kolkata")throw new RangeError("synthetic unsupported formatter");
  return new RealDateTimeFormat(locales,options);
 });
 try{
  render(<WorldClockWidget/>);
  expect(city("Mumbai").getByText("--:--")).toBeInTheDocument();
  expect(city("Mumbai").getByText("UTC offset unavailable")).toBeInTheDocument();
  expect(city("Mumbai").queryByText(/☀️|🌙/)).not.toBeInTheDocument();
  expect(city("Tokyo").getByText("09:05")).toBeInTheDocument();
 }finally{spy.mockRestore();}
});
