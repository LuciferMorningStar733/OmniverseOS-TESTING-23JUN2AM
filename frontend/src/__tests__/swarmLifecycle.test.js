import React from "react";
import {act,fireEvent,render,screen,configure} from "@testing-library/react";
import {TextDecoder as NodeTextDecoder} from "util";
import SwarmGoal from "../apps/SwarmGoal";
import {setAuthToken,getAuthToken} from "../lib/api";
import {stageSwarmGoal,takeSwarmGoal,clearSwarmGoal} from "../lib/swarmDraft";
import {runSwarm} from "../lib/swarmApi";
import {SWARM_IDS,createSwarmProtocol} from "../lib/swarmEvidence";
jest.setTimeout(30000);configure({asyncUtilTimeout:10000});
const originalFetch=global.fetch, originalDecoder=global.TextDecoder, originalScrollTo=window.scrollTo;
beforeAll(()=>{window.scrollTo=jest.fn();});
afterAll(()=>{window.scrollTo=originalScrollTo;});
const row=(id,status="draft",text=status==="draft"?id+" draft":null)=>({id,status,text,elapsed_ms:123});
const srow=(status="draft",text=status==="draft"?"Combined proposed steps":null)=>({id:"Synthesis",status,text,elapsed_ms:status==="not_attempted"?null:140});
const event=(type,data)=>({schema:1,type,...data});
function events(rows=SWARM_IDS.map(id=>row(id)),summary=srow()){
 const available=rows.filter(x=>x.status==="draft").length;
 return [...rows.map(role=>event("role",{role})),event("synthesis",{result:summary}),event("done",{settled:4,available,synthesis_status:summary.status,outcome:available===4&&summary.status==="draft"?"complete":available?"partial":"unavailable"})];
}
function stream(items){
 const chunks=[];const all=Buffer.from(items.map(i=>"data: "+(typeof i==="string"?i:JSON.stringify(i))+"\r\n\r\n").join(""));
 for(let i=0;i<all.length;i+=19) chunks.push(all.subarray(i,i+19));
 let index=0;return {ok:true,status:200,body:{getReader:()=>({read:async()=>index<chunks.length?{done:false,value:chunks[index++]}:{done:true},releaseLock:()=>{}})}};
}
const goal="Prepare a local charity bake sale";
function launch(text=goal){
 fireEvent.change(screen.getByLabelText("Swarm goal"),{target:{value:text}});
 fireEvent.click(screen.getByRole("button",{name:"Launch Swarm"}));
}
beforeEach(()=>{
 global.fetch=jest.fn();global.TextDecoder=NodeTextDecoder;
 window.matchMedia=jest.fn(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
 setAuthToken("fixture-A");clearSwarmGoal();localStorage.removeItem("cortex_swarm_goal");sessionStorage.removeItem("cortex_swarm_autostart");
});
afterEach(()=>{clearSwarmGoal();act(()=>setAuthToken(null));global.fetch=originalFetch;global.TextDecoder=originalDecoder;});
test("explicit request processes split SSE role results and exact final receipt, inert draft content",async()=>{
 const rows=SWARM_IDS.map(id=>row(id));rows[0].text="<img src=x> source questions";
 fetch.mockResolvedValue(stream(events(rows)));
 const {container}=render(<SwarmGoal/>);
 expect(fetch).not.toHaveBeenCalled();await act(async()=>launch());
 expect(await screen.findByTestId("swarm-receipt")).toHaveTextContent("All four drafts and synthesis received");
 expect(screen.getByText("4/4 role responses · 4 drafts")).toBeInTheDocument();
 expect(screen.getByText("Combined proposed steps")).toBeInTheDocument();
 expect(screen.getByText(rows[0].text)).toBeInTheDocument();expect(container.querySelector("img")).toBeNull();
 expect(fetch.mock.calls[0][0]).toContain("/ai/swarm-plan");
 expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({goal});
 expect(fetch.mock.calls[0][1].headers.Authorization).toBe("Bearer fixture-A");
});
test("partial drafts retain explicit timeout/invalid and synthesis; no claim executed",async()=>{
 const rows=[row("Research"),row("Writer"),row("Scheduler","timeout"),row("Planner","invalid")];
 fetch.mockResolvedValue(stream(events(rows)));
 render(<SwarmGoal/>);await act(async()=>launch());
 expect(await screen.findByTestId("swarm-receipt")).toHaveTextContent("Partial draft review");
 expect(screen.getByText("Provider timed out")).toBeInTheDocument();
 expect(screen.getByText("Response format unverified")).toBeInTheDocument();
 expect(screen.getByText("4/4 role responses · 2 drafts")).toBeInTheDocument();
});
test("zero results have no synthesis and no completed task claim",async()=>{
 fetch.mockResolvedValue(stream(events(SWARM_IDS.map(id=>row(id,"unavailable")),srow("not_attempted"))));
 render(<SwarmGoal/>);await act(async()=>launch());
 expect(await screen.findByTestId("swarm-receipt")).toHaveTextContent("No usable drafts returned");
 expect(screen.getByText("Synthesis not requested: at least two drafts required.")).toBeInTheDocument();
 expect(screen.getByText("4/4 role responses · 0 drafts")).toBeInTheDocument();
});
test("truncated stream retains one draft but unconfirmed remaining roles, not terminal receipt",async()=>{
 fetch.mockResolvedValue(stream([event("role",{role:row("Research")})]));
 render(<SwarmGoal/>);await act(async()=>launch());
 expect(await screen.findByRole("alert")).toHaveTextContent("could not be verified");
 expect(screen.queryByTestId("swarm-receipt")).toBeNull();
 expect(screen.getByText("Research draft")).toBeInTheDocument();
 expect(screen.getAllByText("No verified response")).toHaveLength(3);
 expect(screen.getByText("1/4 role responses · 1 drafts")).toBeInTheDocument();
});
test("legacy localStorage autostart ignored; account-bound staged goal only prefills",async()=>{
 localStorage.setItem("cortex_swarm_goal","legacy private goal");sessionStorage.setItem("cortex_swarm_autostart","1");
 expect(stageSwarmGoal("Review next week's picnic",getAuthToken())).toBe(true);
 render(<SwarmGoal/>);
 expect(screen.getByLabelText("Swarm goal")).toHaveValue("Review next week's picnic");expect(fetch).not.toHaveBeenCalled();
 expect(takeSwarmGoal()).toBeNull();
 act(()=>setAuthToken("fixture-B"));expect(stageSwarmGoal("old", "fixture-A")).toBe(false);
});
test("cancel aborts actual fetch, retry independent; late older response ignored",async()=>{
 let resolve;fetch.mockImplementationOnce(()=>new Promise(r=>resolve=r)).mockResolvedValueOnce(stream(events()));
 render(<SwarmGoal/>);launch();const signal=fetch.mock.calls[0][1].signal;
 fireEvent.click(screen.getByRole("button",{name:"Cancel"}));expect(signal.aborted).toBe(true);
 fireEvent.click(screen.getByRole("button",{name:"Edit and retry goal"}));await act(async()=>launch("New goal"));
 expect(await screen.findByTestId("swarm-receipt")).toHaveTextContent("All four drafts");
 await act(async()=>resolve(stream(events(SWARM_IDS.map(id=>row(id,"draft",id+" stale"))))));
 expect(screen.queryByText("Research stale")).toBeNull();
});
test("account change clears active goal and discards late prior result",async()=>{
 let resolve;fetch.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 render(<SwarmGoal/>);launch();const signal=fetch.mock.calls[0][1].signal;
 act(()=>setAuthToken("fixture-B"));
 await act(async()=>resolve(stream(events())));
 expect(signal.aborted).toBe(true);expect(screen.getByLabelText("Swarm goal")).toHaveValue("");
 expect(screen.queryByTestId("swarm-receipt")).toBeNull();
});
test("component unmount cancels fetch and staged draft expiry/identity check",async()=>{
 let resolve;fetch.mockImplementationOnce(()=>new Promise(r=>resolve=r));
 const {unmount}=render(<SwarmGoal/>);launch();const signal=fetch.mock.calls[0][1].signal;
 unmount();expect(signal.aborted).toBe(true);await act(async()=>resolve(stream(events())));
 const now=jest.spyOn(Date,"now");now.mockReturnValue(1000);
 stageSwarmGoal("A",getAuthToken());now.mockReturnValue(1000+600001);expect(takeSwarmGoal()).toBeNull();now.mockRestore();
});
test("strict client rejects malformed role, duplicate ID/text, premature summary, contradictory terminal, and trailing event",async()=>{
 const initial=events();
 const invalid=[
  ["not-json"],
  [event("role",{role:row("Other")})],
  [initial[0],initial[0]],
  [initial[0],event("role",{role:row("Writer","draft","Research draft")})],
  [initial[4]],
  [...initial.slice(0,5),{...initial[5],available:3}],
  [...initial,initial[0]],
  initial.slice(0,5),
 ];
 for(const list of invalid){
  fetch.mockResolvedValueOnce(stream(list));
  await expect(runSwarm(goal,{},new AbortController().signal,getAuthToken())).rejects.toThrow();
 }
});
test("protocol refuses false elapsed and synthesising without enough valid role drafts",()=>{
 let p=createSwarmProtocol();expect(()=>p.accept(JSON.stringify(event("role",{role:{...row("Research"),elapsed_ms:-1}})))).toThrow();
 p=createSwarmProtocol();for(const id of SWARM_IDS)p.accept(JSON.stringify(event("role",{role:row(id,"unavailable")})));
 expect(()=>p.accept(JSON.stringify(event("synthesis",{result:srow()})))).toThrow();
});
