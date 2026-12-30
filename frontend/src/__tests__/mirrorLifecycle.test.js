import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OmniverseMirror from "../apps/OmniverseMirror";
import { loadMirrorEvidence, runLiveMirrorSimulation, runMirrorFollowup } from "../lib/cortexMirrorEngine";

jest.mock("../lib/cortexMirrorEngine",()=>({...jest.requireActual("../lib/cortexMirrorEngine"),
  loadMirrorEvidence:jest.fn(),runLiveMirrorSimulation:jest.fn(),runMirrorFollowup:jest.fn()}));
const data = {memories:[{id:"m",title:"Work preference"}],tasks:[
  {id:"1",title:"Apply to company",status:"done"},
  {id:"2",title:"Send CV",status:"done"},
  {id:"3",title:"Check interview time",status:"todo"},
],notes:[{id:"n",title:"Interview notes"}],sources:{memories:"loaded",tasks:"loaded",notes:"loaded"}};
const blank={memories:[],tasks:[],notes:[],sources:{memories:"loaded",tasks:"loaded",notes:"loaded"}};

beforeEach(()=>{
  jest.clearAllMocks();
  window.matchMedia=query=>({matches:false,media:query,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
  loadMirrorEvidence.mockResolvedValue(data);
});
const go = name => fireEvent.click(screen.getByRole("button",{name}));
const loaded = async()=>await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("tasks: 3 listed"));

test("actual app displays real task counts, updates on evidence refresh, and preserves tabs",async()=>{
  render(<OmniverseMirror/>);
  await loaded();
  expect(screen.getAllByText(/2 of 3 listed tasks marked done \(67%\)/).length).toBeGreaterThan(0);
  go(/Switch to.*Present & Shadow/);
  await screen.findByText("Accountability Receipts");
  expect(screen.getByText("2 of 3 listed tasks marked done (67%); 1 open.")).toBeInTheDocument();
  go("View Contradiction Receipts");
  expect(screen.getAllByText(/2 of 3 listed tasks/).length).toBeGreaterThan(1);
  loadMirrorEvidence.mockResolvedValueOnce(blank);
  go("Refresh evidence");
  await waitFor(()=>expect(screen.getByRole("status")).toHaveTextContent("tasks: 0 listed"));
  expect(screen.queryByText("2 of 3 listed tasks marked done (67%); 1 open.")).not.toBeInTheDocument();
  expect(screen.getAllByText(/No task records are available/).length).toBeGreaterThan(0);
});
test("scenario handles a late response and explicit unavailable without fake forecasts",async()=>{
  render(<OmniverseMirror/>);
  await loaded();
  go(/Switch to.*Future & Parallel/);
  const input=await screen.findByPlaceholderText("Simulate custom counterfactual decision...");
  fireEvent.change(input,{target:{value:"New library"}});
  let resolve;
  runLiveMirrorSimulation.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  go("Simulate");
  expect(runLiveMirrorSimulation).toHaveBeenCalledTimes(1);
  expect(runLiveMirrorSimulation.mock.calls[0][0]).toBe("New library");
  fireEvent.change(input,{target:{value:"Bike service"}});
  await act(async()=>resolve({scenario:"New library",source:"provider",day30Outcome:"OLD PROJECTION"}));
  expect(screen.queryByText(/OLD PROJECTION/)).not.toBeInTheDocument();
  runLiveMirrorSimulation.mockResolvedValueOnce({scenario:"Bike service",source:"unavailable"});
  go("Simulate");
  await screen.findByText("UNAVAILABLE");
  expect(screen.getByText(/No 30-day outcome available/)).toBeInTheDocument();
  expect(screen.getByText(/Probability: not quantified/)).toBeInTheDocument();
});
test("three-way chat ignores closed-session late data and shows honest failure",async()=>{
  render(<OmniverseMirror/>);
  await loaded();
  go(/Switch to.*Past & Counterfactuals/);
  fireEvent.click(await screen.findByRole("button",{name:/Decision Time Travel \(3-Way Chat\)/}));
  const input=screen.getByPlaceholderText("Ask your temporal identity anything...");
  fireEvent.change(input,{target:{value:"What changes if I apply next week?"}});
  let resolve;
  runMirrorFollowup.mockImplementationOnce(()=>new Promise(r=>resolve=r));
  go("Send");
  expect(runMirrorFollowup.mock.calls[0][0].context).toContain("three explicitly hypothetical");
  go("Close twin chat");
  fireEvent.click(await screen.findByRole("button",{name:/Decision Time Travel \(3-Way Chat\)/}));
  await act(async()=>resolve("OLD SESSION ANSWER"));
  expect(screen.queryByText("OLD SESSION ANSWER")).not.toBeInTheDocument();
  fireEvent.change(screen.getByPlaceholderText("Ask your temporal identity anything..."),{target:{value:"What does the new plan imply?"}});
  runMirrorFollowup.mockResolvedValueOnce(null);
  go("Send");
  await screen.findByText("Twin response unavailable. No new insight generated.");
});
