import React from "react";
import {render,screen,within} from "@testing-library/react";
import MissionControl from "../components/MissionControl";
import {useOS} from "../context/OSContext";
jest.mock("../context/OSContext",()=>({useOS:jest.fn()}));
jest.mock("../lib/activityTimeline",()=>({getTimeline:()=>[],getRecentUrls:()=>[]}));
jest.mock("../lib/memoryEngine",()=>({memGet:()=>null}));
jest.mock("../lib/workspaceSnapshot",()=>({listSnapshots:()=>[],getAutoSnapshot:()=>({hasSnapshot:false})}));
jest.mock("../lib/browserSession",()=>({requestBrowserDestination:jest.fn()}));
const windows=[{id:"a",app:"notes",w:800,h:500},{id:"b",app:"tasks",w:700,h:400},{id:"c",app:"calendar",w:700,h:400,minimized:true}];
let actions,onClose;
beforeEach(()=>{
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 actions=Object.fromEntries(["focusWindow","closeWindow","minimize","openApp","restoreLastWorkspace","restoreNamedWorkspace","saveCurrentWorkspace","deleteNamedWorkspace"].map(k=>[k,jest.fn()]));
 onClose=jest.fn();
});
afterEach(()=>{for(const action of Object.values(actions))expect(action).not.toHaveBeenCalled();expect(onClose).not.toHaveBeenCalled();});
const exact=text=>(_,element)=>element.textContent===text && !Array.from(element.children).some(child=>child.textContent===text);
const show=(wins=windows,activeId="a")=>{useOS.mockReturnValue({...actions,windows:wins,activeId});return render(<MissionControl open={true} onClose={onClose}/>);};
test("Mission Control labels visible rather than active window count",()=>{
 show();expect(screen.getByText(exact("2 visible / 1 minimized"))).toBeInTheDocument();
});
test("Mission Control identifies only focused card and updates on active ID change",()=>{
 const {rerender}=show();
 expect(within(screen.getByTestId("mission-window-notes")).getByText(exact("Focused · Window / 800x500"))).toBeInTheDocument();
 expect(within(screen.getByTestId("mission-window-tasks")).getByText(exact("Window / 700x400"))).toBeInTheDocument();
 useOS.mockReturnValue({...actions,windows,activeId:"b"});rerender(<MissionControl open={true} onClose={onClose}/>);
 expect(within(screen.getByTestId("mission-window-notes")).getByText(exact("Window / 800x500"))).toBeInTheDocument();
 expect(within(screen.getByTestId("mission-window-tasks")).getByText(exact("Focused · Window / 700x400"))).toBeInTheDocument();
});
test("minimized cards are excluded and when active ID is minimized no focused indicator is shown",()=>{
 show(windows,"c");
 expect(screen.queryByTestId("mission-window-calendar")).not.toBeInTheDocument();
 expect(screen.getByTestId("mission-window-notes")).toHaveTextContent("Window / 800x500");
 expect(screen.getByTestId("mission-window-tasks")).toHaveTextContent("Window / 700x400");
 expect(screen.queryByText(/Focused ·/)).not.toBeInTheDocument();
});
test.each([[windows.map(w=>({...w,minimized:true})),"b","0 visible / 3 minimized"],[[],null,"0 visible / 0 minimized"]])("Mission Control reports an empty visible grid (%s)",(wins,activeId,count)=>{
 show(wins,activeId);expect(screen.getByText(exact(count))).toBeInTheDocument();
 expect(screen.getByText("No visible windows")).toBeInTheDocument();
 expect(screen.queryByText(/Focused ·/)).not.toBeInTheDocument();
});
