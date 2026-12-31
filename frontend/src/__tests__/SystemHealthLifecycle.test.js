import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import SystemHealth from "../apps/SystemHealth";
import {getAuthToken,workspaceHealth} from "../lib/api";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),workspaceHealth:jest.fn()}));
const sample=(notes=7)=>({schema:1,scope:"workspace",status:"healthy",timestamp:"2026-12-30T12:00:00Z",git_commit:null,
 database:{status:"connected",is_mock:false,latency_ms:0,collections:{notes,tasks:0,memories:null}},
 rate_limiter:{type:"Redis",mode:"configuration_only"},ai_providers:{gemini:{configured:true,health:"not_checked"},groq:{configured:false,health:"not_checked"},deepseek:{available:true}}});
const count=(label)=>within(screen.getByText(label).parentElement).getByText(/^(\d+|Unknown)$/);
const change=(token)=>act(()=>{getAuthToken.mockReturnValue(token);window.dispatchEvent(new Event("omniverse:auth-changed"));});
beforeEach(()=>{
 jest.resetAllMocks();getAuthToken.mockReturnValue("A");workspaceHealth.mockResolvedValue(sample());
 window.matchMedia=query=>({matches:true,media:query,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
});
test("actual scoped counts, true zero ping, unknown count and configuration only",async()=>{
 render(<SystemHealth/>);await screen.findByText("Ping reachable");
 expect(workspaceHealth).toHaveBeenCalledWith("A",expect.any(AbortSignal));
 expect(count("Notes")).toHaveTextContent("7");expect(count("Tasks")).toHaveTextContent("0");expect(count("Memories")).toHaveTextContent("Unknown");
 expect(screen.getByText("0.0 ms")).toBeInTheDocument();
 expect(within(screen.getByText("gemini").parentElement).getByText("Configured")).toBeInTheDocument();
 expect(within(screen.getByText("groq").parentElement).getByText("Not configured")).toBeInTheDocument();
 expect(within(screen.getByText("deepseek").parentElement).getByText("Unknown")).toBeInTheDocument();
 expect(screen.getByText("MongoDB configured · restart durability not checked")).toBeInTheDocument();
 expect(screen.queryByText("c16301f")).not.toBeInTheDocument();
});
test("failed refresh clears previous counts and does not report healthy or 0 latency",async()=>{
 render(<SystemHealth/>);await screen.findByText("Ping reachable");workspaceHealth.mockRejectedValueOnce(new Error("private detail"));
 fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await screen.findByRole("alert");
 expect(screen.getByRole("status")).toHaveTextContent("Unavailable");expect(count("Notes")).toHaveTextContent("Unknown");
 expect(screen.queryByText("0.0 ms")).not.toBeInTheDocument();expect(screen.queryByText("private detail")).not.toBeInTheDocument();
});
test("legacy public response and malformed scoped payload cannot masquerade as measurements",async()=>{
 workspaceHealth.mockResolvedValueOnce({status:"healthy",database:{status:"connected",latency_ms:0,collections:{notes:999}}});
 render(<SystemHealth/>);await screen.findByRole("alert");expect(count("Notes")).toHaveTextContent("Unknown");expect(screen.queryByText("999")).not.toBeInTheDocument();
});
test("mock is explicitly degraded; failed ping cannot display zero or stale counts",async()=>{
 const mock=sample();mock.status="degraded";mock.database.is_mock=true;workspaceHealth.mockResolvedValueOnce(mock);
 render(<SystemHealth/>);await screen.findByText("Mock database");expect(screen.getByText("In-memory mock · not persistent")).toBeInTheDocument();
 const failed=sample(999);failed.status="degraded";failed.database.status="disconnected";workspaceHealth.mockResolvedValueOnce(failed);
 fireEvent.click(screen.getByRole("button",{name:"Refresh"}));await screen.findByText("Degraded");
 expect(count("Notes")).toHaveTextContent("Unknown");expect(screen.queryByText("0.0 ms")).not.toBeInTheDocument();
});
test("account switch aborts old query and stale response cannot replace new account; logout clears counts",async()=>{
 let resolveA;workspaceHealth.mockImplementationOnce(()=>new Promise(r=>resolveA=r)).mockResolvedValueOnce(sample(23));
 render(<SystemHealth/>);await waitFor(()=>expect(workspaceHealth).toHaveBeenCalledTimes(1));const signalA=workspaceHealth.mock.calls[0][1];
 change("B");await screen.findByText("23");expect(signalA.aborted).toBe(true);expect(workspaceHealth.mock.calls[1][0]).toBe("B");
 await act(async()=>resolveA(sample(987)));expect(count("Notes")).toHaveTextContent("23");expect(screen.queryByText("987")).not.toBeInTheDocument();
 change(null);expect(count("Notes")).toHaveTextContent("Unknown");expect(screen.getByRole("status")).toHaveTextContent("Unavailable");expect(workspaceHealth).toHaveBeenCalledTimes(2);
});
test("polling skips overlap and unmount aborts an active request and clears timer",async()=>{
 jest.useFakeTimers();try{
  workspaceHealth.mockImplementation(()=>new Promise(()=>{}));const view=render(<SystemHealth/>);
  expect(workspaceHealth).toHaveBeenCalledTimes(1);const signal=workspaceHealth.mock.calls[0][1];
  await act(async()=>jest.advanceTimersByTime(45000));expect(workspaceHealth).toHaveBeenCalledTimes(1);
  view.unmount();expect(signal.aborted).toBe(true);await act(async()=>jest.advanceTimersByTime(45000));expect(workspaceHealth).toHaveBeenCalledTimes(1);
 }finally{jest.useRealTimers();}
});
test("previous account's rendered number is unmounted before a new count-up",async()=>{
 render(<SystemHealth/>);await screen.findByText("7");const old=count("Notes");
 workspaceHealth.mockResolvedValueOnce(sample(31));change("B");await screen.findByText("31");
 expect(count("Notes")).not.toBe(old);expect(old).not.toBeInTheDocument();expect(count("Notes")).toHaveTextContent("31");
});

const sampleDateLabel=timestamp=>new Date(timestamp).toLocaleString(undefined,{year:"numeric",month:"short",day:"numeric",hour:"numeric",minute:"2-digit",second:"2-digit",timeZoneName:"short"});
test("backend sample shows local calendar date, year, clock and zone, not time alone",async()=>{
 const timestamp="2025-12-31T23:45:12Z";
 workspaceHealth.mockResolvedValueOnce({...sample(),timestamp});
 render(<SystemHealth/>);
 const footer=await screen.findByText(/Backend sample:/);
 expect(footer).toHaveTextContent("Backend sample: "+sampleDateLabel(timestamp));
 expect(footer).toHaveTextContent("Revision: Unknown");
 expect(workspaceHealth).toHaveBeenCalledTimes(1);
});
test("refresh distinguishes separate backend sample days with the same clock time",async()=>{
 const first="2025-12-31T00:00:00Z",second="2026-01-01T00:00:00Z";
 workspaceHealth.mockResolvedValueOnce({...sample(),timestamp:first}).mockResolvedValueOnce({...sample(),timestamp:second});
 render(<SystemHealth/>);
 const footer=await screen.findByText(/Backend sample:/);
 expect(footer).toHaveTextContent(sampleDateLabel(first));
 fireEvent.click(screen.getByRole("button",{name:"Refresh"}));
 await waitFor(()=>expect(screen.getByText(/Backend sample:/)).toHaveTextContent(sampleDateLabel(second)));
 expect(screen.getByText(/Backend sample:/)).not.toHaveTextContent(sampleDateLabel(first));
});
test("invalid sample timestamp remains absent rather than inventing a measurement time",async()=>{
 workspaceHealth.mockResolvedValueOnce({...sample(),timestamp:"not a timestamp"});
 render(<SystemHealth/>);await screen.findByText("Ping reachable");
 expect(screen.queryByText(/Backend sample:/)).not.toBeInTheDocument();
 expect(screen.queryByText(/Invalid Date/)).not.toBeInTheDocument();
});
