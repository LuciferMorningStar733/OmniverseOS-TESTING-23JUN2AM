import React from "react";
import {fireEvent,render,screen,within} from "@testing-library/react";
import MobileHomeScreen from "../components/MobileHomeScreen";
import {APPS} from "../lib/apps";
jest.mock("../context/OSContext",()=>({useOS:()=>({openWindows:[],activeId:null,closeWindow:jest.fn(),focusWindow:jest.fn(),minimize:jest.fn()})}));
jest.mock("../lib/soundEngine",()=>({playWindowOpen:jest.fn(),playClick:jest.fn(),playWindowClose:jest.fn()}));
let onOpenApp,onOpenSearch;
beforeEach(()=>{
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 onOpenApp=jest.fn();onOpenSearch=jest.fn();
});
afterEach(()=>{expect(onOpenApp).not.toHaveBeenCalled();expect(onOpenSearch).not.toHaveBeenCalled();});
async function openFinder(){
 render(<MobileHomeScreen onOpenApp={onOpenApp} onOpenSearch={onOpenSearch}/>);
 fireEvent.click(screen.getByRole("button",{name:"all apps"}));
 return within(await screen.findByTestId("windows-phone-app-list",{},{timeout:5000}));
}
test("mobile All Apps search has a descriptive programmatic name and placeholder",async()=>{
 const list=await openFinder();
 expect(list.getByRole("textbox",{name:"Search apps"})).toBeInTheDocument();
 expect(list.getByPlaceholderText("Search apps…")).toBeInTheDocument();
});
test("search clear control has a name and restores all apps",async()=>{
 const list=await openFinder();const input=list.getByRole("textbox");
 fireEvent.change(input,{target:{value:"not-a-registered-app-xyz"}});
 const clear=list.getByRole("button",{name:"Clear app search"});
 expect(clear).toBeInTheDocument();fireEvent.click(clear);
 expect(input).toHaveValue("");
 expect(list.queryByRole("button",{name:"Clear app search"})).not.toBeInTheDocument();
 for(const a of APPS)expect(list.getByText(a.name,{exact:true})).toBeInTheDocument();
});
test("app search continues to match names, IDs, groups and empty results",async()=>{
 const list=await openFinder();const input=list.getByRole("textbox");
 const query=(value)=>fireEvent.change(input,{target:{value}});
 query("Calendar");expect(list.getByText("Calendar",{exact:true})).toBeInTheDocument();expect(list.queryByText("Music",{exact:true})).not.toBeInTheDocument();
 query("systemhealth");expect(list.getByText("System Health",{exact:true})).toBeInTheDocument();
 query("media");expect(list.getByText("Music",{exact:true})).toBeInTheDocument();expect(list.getByText("Photos",{exact:true})).toBeInTheDocument();expect(list.queryByText("Calendar",{exact:true})).not.toBeInTheDocument();
 query("not-a-registered-app-xyz");expect(list.getByText(/No applications match/)).toBeInTheDocument();
 query("");expect(list.getByText("Calendar",{exact:true})).toBeInTheDocument();
});
