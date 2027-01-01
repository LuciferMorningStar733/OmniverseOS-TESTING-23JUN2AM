import React from "react";
import {act,fireEvent,render,screen,within} from "@testing-library/react";
import BlackBoxApp from "../apps/BlackBoxApp";
import {runLiveBlackBoxAnalysis} from "../lib/cortexBlackBoxEngine";
jest.mock("../lib/cortexBlackBoxEngine",()=>({...jest.requireActual("../lib/cortexBlackBoxEngine"),runLiveBlackBoxAnalysis:jest.fn()}));
test("Black Box futures distinguish Timeline A and B options and their current choice",async()=>{
 window.matchMedia=q=>({matches:true,media:q,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 runLiveBlackBoxAnalysis.mockResolvedValueOnce(null);
 render(<BlackBoxApp/>);fireEvent.change(screen.getByTestId("confession-input"),{target:{value:"Choose between two fictional workshop schedules"}});
 await act(async()=>fireEvent.click(screen.getByTestId("confession-submit")));
 const nav=await screen.findByRole("button",{name:/Futures$/},{timeout:5000});fireEvent.click(nav);
 const phase=await screen.findByTestId("future-collision-phase",{},{timeout:5000});
 const a=within(phase).getByRole("group",{name:"Timeline A futures"}),b=within(phase).getByRole("group",{name:"Timeline B futures"});
 const names=["STATUS QUO","ALTERNATIVE ACTION","CONDITIONAL FAILURE","NEW INFORMATION"];
 for(const name of names){
  expect(within(a).getByRole("button",{name:"Timeline A: "+name})).toHaveAttribute("aria-pressed",String(name==="STATUS QUO"));
  expect(within(b).getByRole("button",{name:"Timeline B: "+name})).toHaveAttribute("aria-pressed",String(name==="ALTERNATIVE ACTION"));
 }
 const change=within(a).getByRole("button",{name:"Timeline A: CONDITIONAL FAILURE"});act(()=>change.focus());expect(change).toHaveFocus();fireEvent.click(change);
 expect(change).toHaveAttribute("aria-pressed","true");expect(within(a).getByRole("button",{name:"Timeline A: STATUS QUO"})).toHaveAttribute("aria-pressed","false");
 expect(within(b).getByRole("button",{name:"Timeline B: ALTERNATIVE ACTION"})).toHaveAttribute("aria-pressed","true");
 expect(phase).toHaveTextContent(/Collision between CONDITIONAL FAILURE and ALTERNATIVE ACTION/);
 expect(phase).toHaveTextContent("Probabilities are not quantified.");
 expect(runLiveBlackBoxAnalysis).toHaveBeenCalledTimes(1);
});
