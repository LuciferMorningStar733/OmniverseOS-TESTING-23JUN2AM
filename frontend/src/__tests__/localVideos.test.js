import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import Videos from "../apps/Videos";
import {getAuthToken} from "../lib/api";
import {localVideoValid,collectLocalVideos,videoMetadata,videoTime,VIDEO_LIMIT,VIDEO_BYTES,VIDEO_TOTAL_BYTES} from "../lib/localVideoSession";
import fixture from "./localVideoFixture.json";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn()}));
const video=(name="Local fixture.mp4",type="video/mp4")=>new File([Uint8Array.from(atob(fixture.base64),c=>c.charCodeAt(0))],name,{type});
const media=(el,values={})=>{
 for(const [k,v] of Object.entries({currentSrc:el.getAttribute("src"),videoWidth:fixture.width,videoHeight:fixture.height,duration:fixture.duration,...values})){
  Object.defineProperty(el,k,{configurable:true,value:v});
 }
};
let serial,create,revoke,pause,load,oldCreate,oldRevoke;
beforeEach(()=>{
 getAuthToken.mockReturnValue("a");serial=0;
 oldCreate=URL.createObjectURL;oldRevoke=URL.revokeObjectURL;
 create=jest.fn(()=>`blob:fixture-${++serial}`);revoke=jest.fn();
 URL.createObjectURL=create;URL.revokeObjectURL=revoke;
 pause=jest.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
 load=jest.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
});
afterEach(()=>{
 jest.restoreAllMocks();URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;jest.useRealTimers();
});
const add=(...files)=>fireEvent.change(screen.getByLabelText("Choose local videos"),{target:{files}});
const open=name=>fireEvent.click(screen.getByRole("button",{name:"Open "+name}));
test("initial state loads no network media, no autoplay or fake playlist",()=>{
 render(<Videos/>);expect(screen.getByText("No video selected")).toBeInTheDocument();
 expect(document.querySelector("video,iframe,audio,img[src],script[src]")).toBeNull();expect(create).not.toHaveBeenCalled();
});
test("real silent fixture bytes are selected only; opening verifies decoded metadata via event",()=>{
 render(<Videos/>);const f=video();expect(f.size).toBe(fixture.bytes);add(f);
 expect(screen.getByText("Local fixture.mp4")).toBeInTheDocument();expect(create).not.toHaveBeenCalled();
 open(f.name);expect(create).toHaveBeenCalledWith(f);
 const el=screen.getByTestId("video-player");expect(el).toHaveAttribute("src","blob:fixture-1");expect(el).not.toHaveAttribute("autoplay");expect(el.controls).toBe(false);
 media(el);fireEvent.loadedMetadata(el);expect(el.controls).toBe(true);expect(screen.getByText((_,el)=>el.tagName==="P"&&el.textContent.startsWith("32 × 24 · 0:01 · "))).toBeInTheDocument();
});
test("local format and limits reject invalid files without any URL",()=>{
 let big=video("large.mp4");Object.defineProperty(big,"size",{value:VIDEO_BYTES+1});
 for(const f of [new File([],"empty.mp4",{type:"video/mp4"}),video("test.html","text/html"),video("bad.webm","video/mp4"),big])expect(localVideoValid(f)).toBe(false);
 expect(localVideoValid(video("file.MOV",""))).toBe(true);expect(localVideoValid(video("good.webm","video/webm"))).toBe(true);
 render(<Videos/>);add(video("fake.txt","text/plain"),big);expect(screen.getByText(/2 unsupported/)).toBeInTheDocument();expect(create).not.toHaveBeenCalled();
 let i=0;const files=Array.from({length:VIDEO_LIMIT+2},(_,n)=>video(n+".mp4"));let r=collectLocalVideos([],files,()=>++i);
 expect(r.entries).toHaveLength(VIDEO_LIMIT);expect(r.full).toBe(2);
 const large=video();Object.defineProperty(large,"size",{value:VIDEO_BYTES});
 r=collectLocalVideos([],Array.from({length:6},()=>large),()=>++i);expect(r.entries.length*VIDEO_BYTES).toBe(VIDEO_TOTAL_BYTES);expect(r.full).toBe(2);
});
test("switch and remove release exactly the old URL; files are not deleted",()=>{
 const {unmount}=render(<Videos/>);add(video("one.mp4"),video("two.mp4"));open("one.mp4");const old=screen.getByTestId("video-player");
 open("two.mp4");expect(pause).toHaveBeenCalled();expect(old).not.toHaveAttribute("src");expect(revoke.mock.calls).toEqual([["blob:fixture-1"]]);
 const current=screen.getByTestId("video-player");expect(current).toHaveAttribute("src","blob:fixture-2");
 fireEvent.click(screen.getByRole("button",{name:"Remove two.mp4"}));expect(screen.getByText("No video selected")).toBeInTheDocument();expect(revoke.mock.calls).toEqual([["blob:fixture-1"],["blob:fixture-2"]]);expect(screen.getByRole("button",{name:"Open one.mp4"})).toBeInTheDocument();unmount();expect(revoke).toHaveBeenCalledTimes(2);
});
test("unsupported media error releases URL and deliberate retry creates another",()=>{
 render(<Videos/>);add(video());open("Local fixture.mp4");const el=screen.getByTestId("video-player");media(el);fireEvent.error(el);
 expect(screen.getByRole("alert")).toHaveTextContent(/could not be decoded/);expect(revoke).toHaveBeenCalledWith("blob:fixture-1");expect(el.controls).toBe(false);expect(el).not.toHaveAttribute("src");
 open("Local fixture.mp4");expect(create).toHaveBeenCalledTimes(2);
});
test("invalid video metadata or mismatched old event cannot activate controls",()=>{
 render(<Videos/>);add(video());open("Local fixture.mp4");const el=screen.getByTestId("video-player");
 media(el,{currentSrc:"blob:stale"});fireEvent.loadedMetadata(el);expect(el.controls).toBe(false);
 media(el,{videoWidth:0});fireEvent.loadedMetadata(el);expect(screen.getByRole("alert")).toHaveTextContent(/could not be verified/);expect(revoke).toHaveBeenCalledTimes(1);
 expect(videoMetadata({videoWidth:32,videoHeight:24,duration:Infinity})).toBeNull();
 expect(videoTime(3661)).toBe("1:01:01");
});
test("timeout releases unreadable selection, no indefinite spinner",()=>{
 jest.useFakeTimers();render(<Videos/>);add(video());open("Local fixture.mp4");
 act(()=>jest.advanceTimersByTime(15000));expect(screen.getByRole("alert")).toHaveTextContent(/metadata could not be loaded/);expect(revoke).toHaveBeenCalledTimes(1);
});
test("URL creation failure is truthful and does not use external fallback",()=>{
 create.mockImplementationOnce(()=>{throw Error("unavailable")});render(<Videos/>);add(video());open("Local fixture.mp4");
 expect(screen.getByRole("alert")).toHaveTextContent(/playback is unavailable/);expect(screen.getByTestId("video-player")).not.toHaveAttribute("src");
});
test("account change pauses and clears old media; returning account starts empty",()=>{
 render(<Videos/>);add(video());open("Local fixture.mp4");const el=screen.getByTestId("video-player");media(el);fireEvent.loadedMetadata(el);
 act(()=>{getAuthToken.mockReturnValue("b");window.dispatchEvent(new Event("omniverse:auth-changed"));getAuthToken.mockReturnValue("a");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 expect(revoke).toHaveBeenCalledWith("blob:fixture-1");expect(el).not.toHaveAttribute("src");expect(screen.getByText("Your session playlist is empty.")).toBeInTheDocument();expect(screen.queryByText("Local fixture.mp4")).not.toBeInTheDocument();fireEvent.loadedMetadata(el);expect(screen.queryByTestId("video-player")).not.toBeInTheDocument();
});
test("early identity mismatch hides prior session before queued event",()=>{
 const {rerender}=render(<Videos/>);add(video());open("Local fixture.mp4");
 getAuthToken.mockReturnValue("b");rerender(<Videos/>);expect(screen.getByText(/Sign in to open/)).toBeInTheDocument();expect(revoke).toHaveBeenCalledWith("blob:fixture-1");
});
test("StrictMode cleanup releases every allocated object URL",()=>{
 const {unmount}=render(<React.StrictMode><Videos/></React.StrictMode>);add(video());open("Local fixture.mp4");
 expect(create.mock.calls.length).toBeGreaterThanOrEqual(1);unmount();expect(revoke.mock.calls.length).toBe(create.mock.calls.length);
});
