import React from "react";
import {act,render,screen,within} from "@testing-library/react";
import MobileHomeScreen from "../components/MobileHomeScreen";
jest.mock("../context/OSContext",()=>({useOS:()=>({openWindows:[],activeId:null,closeWindow:jest.fn(),focusWindow:jest.fn(),minimize:jest.fn()})}));
jest.mock("../lib/soundEngine",()=>({playWindowOpen:jest.fn(),playClick:jest.fn(),playWindowClose:jest.fn()}));
let onOpenApp,onOpenSearch;
beforeEach(()=>{
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 jest.useFakeTimers();
 onOpenApp=jest.fn();onOpenSearch=jest.fn();
});
afterEach(()=>{jest.useRealTimers();expect(onOpenApp).not.toHaveBeenCalled();expect(onOpenSearch).not.toHaveBeenCalled();});
const show=()=>{render(<MobileHomeScreen onOpenApp={onOpenApp} onOpenSearch={onOpenSearch}/>);return screen.getByTestId("windows-phone-start");};
test("mobile Start does not invent device or model telemetry",()=>{
 const start=show();
 expect(start).toHaveTextContent("Device status unmeasured");
 expect(start.querySelector(".fa-wifi,.fa-bolt")).toBeNull();
 expect(start).not.toHaveTextContent(/94%|12ms ping|60 FPS|92% agreement|14 (episodic|VEC)|5 AGENTS|3 AGENTS|242\/242 tests passed/);
});
test("mobile Start does not claim unverified active work or security results",()=>{
 const start=show();
 expect(start).not.toHaveTextContent(/canary leaks verified|integrity verified|zero-trust protocol verified|exploit analysis active|waveform modulation & speech telemetry|calculated at 90°|20% packet loss|asset queue ready|local fallback|zero horizontal overflow/i);
 for(const [name,description] of [["ai chat","Explore prompts and review replies."],["the adversary","Challenge assumptions and review potential weaknesses."],["war room matrix","Review competing viewpoints before deciding."],["image gen","Describe an image and review the workspace."],["cortex voice","Open speech and voice controls."],["code studio","Write and review code in the editor."],["files & storage","Browse workspace files and folders."],["dead reckoning","Explore possible outcomes and risks."],["neural matrix","Explore represented relationships in the workspace graph."],["project genesis","Review project notes, milestones and decisions."],["memory palace","Browse and review stored memory records."],["model face-off","Compare AI replies side by side."],["swarm goal","Review goal breakdowns and drafts."]])expect(within(start).getByRole("button",{name})).toHaveTextContent(description);
});
test("static information on flipping cards is not labelled as a live measurement",()=>{
 const start=show();
 expect(start).not.toHaveTextContent(/· LIVE/);
 const core=within(start).getByRole("button",{name:"cortex neural core"});
 expect(core).toHaveTextContent("cortex neural core · OVERVIEW");
 expect(core).toHaveTextContent("AI conversation workspace");
 expect(core).toHaveTextContent("Open AI Chat to review and continue conversations.");
 const kernel=within(start).getByRole("button",{name:"omniverseos 2.0 kernel"});
 expect(kernel).toHaveTextContent("omniverseos 2.0 kernel · OVERVIEW");
 expect(kernel).toHaveTextContent("Workspace overview · Runtime status unmeasured");
 expect(kernel).toHaveTextContent("Open Dashboard to review workspace information.");
});
test("actual start screen retains the app tiles and periodic flip",()=>{
 const start=show();
 const core=within(start).getByRole("button",{name:"cortex neural core"});
 const flip=Array.from(core.querySelectorAll("div")).find(el=>el.style.transform==="rotateX(0deg)");
 expect(flip).toBeDefined();
 act(()=>jest.advanceTimersByTime(6000));expect(flip.style.transform).toBe("rotateX(180deg)");
 act(()=>jest.advanceTimersByTime(6000));expect(flip.style.transform).toBe("rotateX(0deg)");
 for(const name of ["ai chat","the adversary","war room matrix","image gen","cortex voice","code studio","files & storage","dead reckoning","neural matrix","Notes","Music","Settings","Tasks","project genesis","memory palace","Calendar","Browser","Clipboard","Black Box","model face-off","swarm goal","omniverseos 2.0 kernel"]){
  expect(within(start).getByRole("button",{name})).toBeInTheDocument();
 }
});
