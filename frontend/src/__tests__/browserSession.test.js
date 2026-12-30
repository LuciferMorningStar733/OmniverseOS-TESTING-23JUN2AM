import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import Browser from "../apps/Browser";
import {browserPromptTemplates} from "../components/BrowserIntelBar";
import {api,setAuthToken} from "../lib/api";
import {addressDestination,webDestination,browserHistory,selectDestination,moveDestination,requestBrowserDestination,takeBrowserDestination} from "../lib/browserSession";
import {executeActions,buildActionSummary} from "../lib/cortexActions";
import {assembleCortexContext,buildCortexSystemPrompt} from "../lib/cortexContext";
const mockOpenApp=jest.fn();
jest.mock("../context/OSContext",()=>({useOS:()=>({openApp:mockOpenApp})}));
const addr=()=>screen.getByLabelText("Address or search");
const select=value=>{fireEvent.change(addr(),{target:{value}});fireEvent.submit(addr().closest("form"));};
const external=()=>screen.getByRole("button",{name:"Open in New Tab"});
let open,adapter,oldAdapter,clipboard;
beforeEach(()=>{
 window.matchMedia=jest.fn().mockImplementation(()=>({matches:false,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
 localStorage.clear();setAuthToken("fixture-a");mockOpenApp.mockClear();
 open=jest.spyOn(window,"open").mockImplementation(()=>null);
 oldAdapter=api.defaults.adapter;adapter=jest.fn();api.defaults.adapter=adapter;
 clipboard=jest.fn().mockResolvedValue();Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:clipboard}});
});
afterEach(()=>{open.mockRestore();api.defaults.adapter=oldAdapter;setAuthToken(null);localStorage.clear();});
test("address validation distinguishes explicit safe destinations, local home, and search",()=>{
 expect(addressDestination("")).toBe("");
 expect(addressDestination("example.org")).toBe("https://example.org/");
 expect(addressDestination("https://example.org/a?q=b")).toBe("https://example.org/a?q=b");
 expect(addressDestination("electrical supplies")).toBe("https://www.google.com/search?q=electrical%20supplies");
 for(const bad of ["javascript:","file:///example","data:text/plain,x","//example.org","https://user:pass@example.org","https://@example.org","https://example.org/a b","https://example.org\\x","https://","https://example.org/\n","\ud800"]){
  expect(addressDestination(bad)).toBeNull();expect(webDestination(bad)).toBeNull();
 }
 expect(webDestination("search words")).toBeNull();
});
test("bounded branch-aware session history includes home, never stores remote data",()=>{
 let hist=browserHistory();expect(hist.list).toEqual([""]);
 hist=selectDestination(hist,"https://example.org/a");hist=selectDestination(hist,"https://example.org/b");
 hist=moveDestination(hist,-1);expect(hist.list[hist.idx]).toBe("https://example.org/a");
 hist=selectDestination(hist,"https://example.org/c");expect(hist.list).toEqual(["","https://example.org/a","https://example.org/c"]);expect(moveDestination(hist,1)).toBe(hist);
 for(let n=0;n<70;n++)hist=selectDestination(hist,"https://example.org/"+n);
 expect(hist.list).toHaveLength(50);expect(hist.idx).toBe(49);
});
test("home and search selection do not load remote resources or save URL history",async()=>{
 localStorage.setItem("cortex_current_url","https://old.example/history");
 render(<Browser/>);expect(screen.getByText("New Tab")).toBeInTheDocument();
 expect(document.querySelector("iframe,img")).toBeNull();
 fireEvent.click(screen.getByTitle("Home"));expect(document.querySelector("iframe,img")).toBeNull();
 select("testing supplies");await screen.findByText("www.google.com");
 expect(addr()).toHaveValue("https://www.google.com/search?q=testing%20supplies");
 expect(document.querySelector("iframe,img")).toBeNull();expect(open).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
 expect(localStorage.getItem("cortex_current_url")).toBe("https://old.example/history");expect(localStorage.getItem("omniverse_browser_url")).toBeNull();
 fireEvent.click(external());expect(open).toHaveBeenCalledWith("https://www.google.com/search?q=testing%20supplies","_blank","noopener,noreferrer");
});
test("reject invalid address and do not load or change committed destination",async()=>{
 render(<Browser/>);select("https://example.org/");await screen.findByText("example.org");
 select("https://user:pass@example.org");expect(screen.getByRole("alert")).toHaveTextContent(/valid HTTP/);
 expect(open).not.toHaveBeenCalled();expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(external());expect(open).toHaveBeenCalledWith("https://example.org/","_blank","noopener,noreferrer");
});
test("only explicit restricted preview creates a frame; load event is not page verification",async()=>{
 render(<Browser/>);select("https://example.org/");await screen.findByText("example.org");
 fireEvent.click(screen.getByRole("button",{name:"Preview (restricted)"}));
 const frame=await screen.findByTitle("Restricted preview: example.org");
 expect(frame).toHaveAttribute("sandbox","");expect(frame).toHaveAttribute("referrerPolicy","no-referrer");
 expect(frame.getAttribute("allow")).toContain("autoplay 'none'");
 fireEvent.load(frame);expect(screen.getByRole("status")).toHaveTextContent(/visibility and contents are not verified/);
 fireEvent.error(frame);expect(screen.getByRole("status")).toHaveTextContent(/reported an error/);
 fireEvent.click(screen.getByRole("button",{name:"Close preview"}));await waitFor(()=>expect(document.querySelector("iframe")).toBeNull());
 expect(open).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
});
test("back, forward and home never silently reload preview",async()=>{
 render(<Browser/>);select("https://example.org/a");await screen.findByText("example.org");
 fireEvent.click(screen.getByRole("button",{name:"Preview (restricted)"}));await screen.findByTitle("Restricted preview: example.org");
 select("https://example.net/b");await screen.findByText("example.net");expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Back"}));await screen.findByText("example.org");expect(addr()).toHaveValue("https://example.org/a");expect(document.querySelector("iframe")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Forward"}));await screen.findByText("example.net");expect(addr()).toHaveValue("https://example.net/b");
 fireEvent.click(screen.getByTitle("Home"));await screen.findByText("New Tab");
});
test("HTTP requires normal external tab, not restricted frame",async()=>{
 render(<Browser/>);select("http://example.org/");await screen.findByText("example.org");
 expect(screen.getByRole("button",{name:"Preview (restricted)"})).toBeDisabled();expect(document.querySelector("iframe")).toBeNull();
});
test("cold Cortex request is consumed once; explicit select and open are separate actions",async()=>{
 const res=await executeActions([{type:"open_url",url:"https://example.org/"}],{openApp:mockOpenApp});
 expect(res[0]).toMatchObject({success:true,requested:true});expect(buildActionSummary(res)).toMatch(/for review/);
 expect(mockOpenApp).toHaveBeenCalledWith("browser");expect(open).not.toHaveBeenCalled();
 render(<Browser/>);await screen.findByText("Review proposed destination");expect(document.querySelector("iframe")).toBeNull();
 expect(takeBrowserDestination("fixture-a")).toBeNull();
 fireEvent.click(screen.getByRole("button",{name:"Select suggested address"}));await screen.findByText("example.org");expect(open).not.toHaveBeenCalled();fireEvent.click(external());expect(open).toHaveBeenCalledTimes(1);
});
test("unsafe, signed-out and stale requests are rejected; no external fallback",async()=>{
 expect(requestBrowserDestination("https://example.org/")).toBe(true);
 setAuthToken("fixture-b");setAuthToken("fixture-a");expect(takeBrowserDestination("fixture-a")).toBeNull();
 const res=await executeActions([{type:"open_url",url:"file:///example"}],{openApp:mockOpenApp});expect(res[0].success).toBe(false);expect(mockOpenApp).not.toHaveBeenCalled();
 const missing=await executeActions([{type:"open_url",url:"https://example.org/"}]);expect(missing[0].success).toBe(false);expect(open).not.toHaveBeenCalled();
 setAuthToken(null);expect(requestBrowserDestination("https://example.org/")).toBe(false);
});
test("account change revokes preview, draft, history and pending copy even A→B→A",async()=>{
 render(<Browser/>);select("https://example.org/");await screen.findByText("example.org");
 let finish;clipboard.mockImplementationOnce(()=>new Promise(r=>finish=r));fireEvent.click(screen.getByRole("button",{name:"Copy address"}));
 fireEvent.click(screen.getByRole("button",{name:"Preview (restricted)"}));await screen.findByTitle("Restricted preview: example.org");
 act(()=>{setAuthToken("fixture-b");setAuthToken("fixture-a");});
 await screen.findByText("New Tab");expect(addr()).toHaveValue("");expect(document.querySelector("iframe")).toBeNull();expect(screen.getByRole("button",{name:"Back"})).toBeDisabled();
 await act(async()=>finish());expect(screen.queryByText("Address copied.")).not.toBeInTheDocument();
});
test("templates never contain source URL, path, query or automatic prompt event",async()=>{
 const url="https://github.com/example/repository?private=marker#sample";
 expect(browserPromptTemplates(url).every(t=>!t.text.includes("marker")&&!t.text.includes("example/repository"))).toBe(true);
 const prompt=jest.fn();window.addEventListener("cortex:prompt",prompt);
 try{
  render(<Browser/>);select(url);await screen.findByRole("button",{name:"Review repository"});
  fireEvent.click(screen.getByRole("button",{name:"Review repository"}));
  expect(screen.getByLabelText("Cortex prompt template").value).toContain("Source excerpt");
  expect(clipboard).not.toHaveBeenCalled();expect(mockOpenApp).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button",{name:"Copy template"}));await screen.findByText(/Template copied/);
  expect(clipboard.mock.calls[0][0]).not.toContain("marker");fireEvent.click(screen.getByRole("button",{name:"Open Cortex separately"}));
  expect(mockOpenApp).toHaveBeenCalledWith("chat");expect(prompt).not.toHaveBeenCalled();expect(adapter).not.toHaveBeenCalled();
 }finally{window.removeEventListener("cortex:prompt",prompt);}
});
test("legacy browser destination is excluded from Cortex automatic context",()=>{
 localStorage.setItem("cortex_current_url","https://example.org/private-marker");
 expect(assembleCortexContext().browserUrl).toBeNull();expect(assembleCortexContext().recentUrls).toEqual([]);
 expect(buildCortexSystemPrompt()).not.toContain("private-marker");
});

test("expired cold handoff is discarded, current request is consumed exactly once",()=>{
 const now=jest.spyOn(Date,"now");now.mockReturnValue(1000);
 try{expect(requestBrowserDestination("https://example.org/")).toBe(true);now.mockReturnValue(31001);expect(takeBrowserDestination("fixture-a")).toBeNull();
 expect(requestBrowserDestination("https://example.net/")).toBe(true);expect(takeBrowserDestination("fixture-a")).toBe("https://example.net/");expect(takeBrowserDestination("fixture-a")).toBeNull();}finally{now.mockRestore();}
});
test("legacy navigation events can only propose, and are never automatic site loads",async()=>{
 render(<Browser/>);act(()=>window.dispatchEvent(new CustomEvent("cortex:navigate",{detail:{url:"https://example.org/"}})));
 await screen.findByText("Review proposed destination");expect(document.querySelector("iframe")).toBeNull();expect(open).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Dismiss suggestion"}));await screen.findByText("New Tab");expect(addr()).toHaveValue("");
});
