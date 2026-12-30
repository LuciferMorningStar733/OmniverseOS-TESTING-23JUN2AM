import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import OmniverseZero from "../apps/OmniverseZero";
import { runLiveOmniverseZero } from "../lib/cortexZeroEngine";

jest.mock("../lib/cortexZeroEngine",()=>({...jest.requireActual("../lib/cortexZeroEngine"),runLiveOmniverseZero:jest.fn()}));
const run = runLiveOmniverseZero;
const entry = () => screen.getByRole("button",{name:/ENTER OMNIVERSE/});
describe("Zero actual app mode lifecycle",()=>{
  beforeEach(()=>{
    run.mockReset();
    window.matchMedia = query => ({matches:false,media:query,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
  });
  test("only selected mode submits, and an edited input cannot show stale analysis",async()=>{
    render(<OmniverseZero/>);
    fireEvent.change(screen.getByTestId("zero-input"),{target:{value:"Bakery inventory"}});
    fireEvent.click(screen.getByRole("button",{name:/What Am I Missing/}));
    run.mockResolvedValueOnce({mode:"missing",analysisStatus:"provider",theMissedQuestion:"How many pastries were discarded?",blindSpots:[{title:"Waste",desc:"Count discard"}]});
    fireEvent.click(entry());
    await waitFor(()=>expect(screen.getByText("How many pastries were discarded?")).toBeInTheDocument());
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0][2]).toBe("missing");
    fireEvent.change(screen.getByTestId("zero-input"),{target:{value:"Apartment lease"}});
    expect(screen.queryByText("How many pastries were discarded?")).not.toBeInTheDocument();
    expect(screen.getByTestId("zero-analysis-status")).toHaveTextContent("NOT ANALYSED");
  });
  test("Collider consumes both explicit concepts and legacy/mismatched response is not shown",async()=>{
    render(<OmniverseZero/>);fireEvent.click(screen.getByRole("button",{name:/Possibility Collider/}));
    fireEvent.change(await screen.findByPlaceholderText("First item..."),{target:{value:"Solar panel"}});
    fireEvent.change(await screen.findByPlaceholderText("Second item..."),{target:{value:"Cold storage"}});
    run.mockResolvedValueOnce({mode:"zero",analysisStatus:"provider",topConnection:{title:"WRONG",desc:"WRONG"}});
    fireEvent.click(entry());await waitFor(()=>expect(screen.getByTestId("zero-analysis-status")).toHaveTextContent("ANALYSIS UNAVAILABLE"));
    expect(run.mock.calls[0][2]).toBe("collider");expect(run.mock.calls[0][3]).toEqual(["Solar panel","Cold storage"]);
    expect(screen.queryByText("WRONG")).not.toBeInTheDocument();
  });
  test("late result after edit is ignored and double submit cannot make two provider calls",async()=>{
    render(<OmniverseZero/>);fireEvent.change(screen.getByTestId("zero-input"),{target:{value:"Original"}});
    let resolve;run.mockImplementationOnce(()=>new Promise(r=>resolve=r));
    fireEvent.click(entry());fireEvent.click(screen.getByRole("button",{name:/Spinning Intelligence/}));
    expect(run).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByTestId("zero-input"),{target:{value:"New scenario"}});
    await act(async()=>resolve({mode:"zero",analysisStatus:"provider",realProblem:"OLD ROOT CAUSE",facts:["old"]}));
    expect(screen.queryByText("OLD ROOT CAUSE")).not.toBeInTheDocument();
    expect(screen.getByTestId("zero-analysis-status")).toHaveTextContent("NOT ANALYSED");
  });
});
