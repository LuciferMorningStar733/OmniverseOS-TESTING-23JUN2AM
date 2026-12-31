import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import Music from "../apps/Music";
import {getAuthToken} from "../lib/api";
import {AUDIO_LIMIT,AUDIO_BYTES,AUDIO_TOTAL_BYTES,localAudioValid,collectAudio,audioDuration,audioTime,chooseAdjacent,formatAudioTime} from "../lib/localAudioSession";
import fixture from "./localAudioFixture.json";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn()}));
const audioFile=(name="Silent fixture.wav",type="audio/wav")=>new File([Uint8Array.from(atob(fixture.base64),c=>c.charCodeAt(0))],name,{type});
const metadata=(el,values={})=>{
 for(const [k,v] of Object.entries({currentSrc:el.getAttribute("src"),duration:fixture.duration,readyState:1,...values})){
  Object.defineProperty(el,k,{configurable:true,value:v,writable:true});
 }
};
let serial,create,revoke,pause,load,play,oldCreate,oldRevoke;
beforeEach(()=>{
 window.matchMedia=jest.fn(query=>({matches:false,media:query,addListener:jest.fn(),removeListener:jest.fn(),addEventListener:jest.fn(),removeEventListener:jest.fn()}));
 getAuthToken.mockReturnValue("a");serial=0;oldCreate=URL.createObjectURL;oldRevoke=URL.revokeObjectURL;
 create=jest.fn(()=>`blob:silent-${++serial}`);revoke=jest.fn();URL.createObjectURL=create;URL.revokeObjectURL=revoke;
 pause=jest.spyOn(HTMLMediaElement.prototype,"pause").mockImplementation(()=>{});
 load=jest.spyOn(HTMLMediaElement.prototype,"load").mockImplementation(()=>{});
 play=jest.spyOn(HTMLMediaElement.prototype,"play").mockResolvedValue(undefined);
});
afterEach(()=>{jest.restoreAllMocks();URL.createObjectURL=oldCreate;URL.revokeObjectURL=oldRevoke;jest.useRealTimers();});
const add=(...files)=>fireEvent.change(screen.getByLabelText("Choose local audio"),{target:{files}});
const open=name=>fireEvent.click(screen.getByRole("button",{name:"Open "+name}));
const playing=el=>{Object.defineProperty(el,"paused",{configurable:true,value:false,writable:true});fireEvent.playing(el);};
const paused=el=>{Object.defineProperty(el,"paused",{configurable:true,value:true,writable:true});fireEvent.pause(el);};
const prepare=(name="Silent fixture.wav")=>{add(audioFile(name));open(name);const el=screen.getByTestId("music-player");metadata(el);fireEvent.loadedMetadata(el);return el;};
test("empty session contains no player, external media or preselected samples",()=>{
 render(<Music/>);expect(screen.getByText("No track selected")).toBeInTheDocument();
 expect(document.querySelector("audio,iframe,video,img[src],script[src]")).toBeNull();expect(create).not.toHaveBeenCalled();expect(play).not.toHaveBeenCalled();
});
test("real silent fixture bytes open locally and wait for browser duration and manual play",async()=>{
 render(<Music/>);const f=audioFile();expect(f.size).toBe(fixture.bytes);add(f);expect(create).not.toHaveBeenCalled();
 open(f.name);const el=screen.getByTestId("music-player");expect(create).toHaveBeenCalledWith(f);expect(el).toHaveAttribute("src","blob:silent-1");expect(el).not.toHaveAttribute("autoplay");
 expect(screen.getByRole("button",{name:"Play audio"})).toBeDisabled();metadata(el);fireEvent.loadedMetadata(el);expect(screen.getByRole("button",{name:"Play audio"})).toBeEnabled();expect(play).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Play audio"})));expect(play).toHaveBeenCalledTimes(1);
 playing(el);expect(screen.getByRole("button",{name:"Pause audio"})).toBeInTheDocument();paused(el);expect(screen.getByRole("button",{name:"Play audio"})).toBeInTheDocument();
});
test("failed play is truthful; successful promise alone does not set playing",async()=>{
 render(<Music/>);const el=prepare();play.mockRejectedValueOnce(Error("denied"));
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Play audio"})));expect(screen.getByText(/Playback did not start/)).toBeInTheDocument();
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Play audio"})));expect(play).toHaveBeenCalledTimes(2);
 playing(el);fireEvent.waiting(el);expect(screen.getByText(/Buffering local audio/)).toBeInTheDocument();playing(el);expect(screen.queryByText(/Buffering local audio/)).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Pause audio"}));expect(pause).toHaveBeenCalled();paused(el);expect(screen.getByRole("button",{name:"Play audio"})).toBeInTheDocument();
});
test("actual time events, seek, volume and repeat reflect native properties",()=>{
 render(<Music/>);const el=prepare();fireEvent.change(screen.getByLabelText("Seek audio"),{target:{value:"0.6"}});expect(el.currentTime).toBeCloseTo(.6);
 el.currentTime=.9;fireEvent.timeUpdate(el);expect(Number(screen.getByLabelText("Seek audio").value)).toBeCloseTo(.9);
 fireEvent.change(screen.getByLabelText("Audio volume"),{target:{value:"42"}});expect(el.volume).toBeCloseTo(.42);expect(Number(screen.getByLabelText("Audio volume").value)).toBe(42);
 const r=screen.getByRole("button",{name:"Repeat track"});expect(el.loop).toBe(false);fireEvent.click(r);expect(el.loop).toBe(true);expect(r).toHaveAttribute("aria-pressed","true");fireEvent.click(r);expect(el.loop).toBe(false);
 Object.defineProperty(el,"ended",{configurable:true,value:true});fireEvent.ended(el);expect(play).not.toHaveBeenCalled();
});
test("next, previous and favourites are local and no track auto-plays",()=>{
 render(<Music/>);add(audioFile("one.wav"),audioFile("two.wav"));open("one.wav");let old=screen.getByTestId("music-player");fireEvent.click(screen.getByRole("button",{name:"Favourite one.wav"}));fireEvent.click(screen.getByRole("button",{name:"Favourites"}));expect(screen.queryByRole("button",{name:"Open two.wav"})).not.toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Favourites"}));fireEvent.click(screen.getByRole("button",{name:"Next track"}));expect(old).not.toHaveAttribute("src");expect(revoke).toHaveBeenCalledWith("blob:silent-1");expect(screen.getByTestId("music-player")).toHaveAttribute("aria-label","Local audio: two.wav");fireEvent.click(screen.getByRole("button",{name:"Previous track"}));expect(screen.getByTestId("music-player")).toHaveAttribute("aria-label","Local audio: one.wav");expect(play).not.toHaveBeenCalled();
 fireEvent.click(screen.getByRole("button",{name:"Remove one.wav"}));expect(screen.getByText("No track selected")).toBeInTheDocument();expect(revoke.mock.calls).toEqual([["blob:silent-1"],["blob:silent-2"],["blob:silent-3"]]);
});
test("format checks, count, aggregate limit and shuffle selection",()=>{
 let oversized=audioFile();Object.defineProperty(oversized,"size",{value:AUDIO_BYTES+1});
 for(const f of [oversized,new File([],"empty.wav",{type:"audio/wav"}),audioFile("bad.mp3","audio/wav"),audioFile("bad.txt","text/plain")])expect(localAudioValid(f)).toBe(false);
 expect(localAudioValid(audioFile("valid.FLAC",""))).toBe(true);
 let i=0;let r=collectAudio([],Array.from({length:AUDIO_LIMIT+1},(_,n)=>audioFile(n+".wav")),()=>++i);expect(r.entries).toHaveLength(AUDIO_LIMIT);expect(r.full).toBe(1);
 let large=audioFile();Object.defineProperty(large,"size",{value:AUDIO_BYTES});
 r=collectAudio([],Array.from({length:6},()=>large),()=>++i);expect(r.entries.length*AUDIO_BYTES).toBe(AUDIO_TOTAL_BYTES);expect(r.full).toBe(2);
 const rows=[{id:1},{id:2},{id:3}];expect(chooseAdjacent(rows,2,1,true,()=>.99)).toEqual({id:3});expect(chooseAdjacent(rows,2,-1,true)).toEqual({id:1});
 expect(formatAudioTime(3661)).toBe("1:01:01");expect(audioDuration({duration:Infinity})).toBeNull();expect(audioTime({currentTime:9},1)).toBe(1);
});
test("invalid or stale media events, decoder error and deliberate retry",()=>{
 render(<Music/>);add(audioFile());open("Silent fixture.wav");let el=screen.getByTestId("music-player");metadata(el,{currentSrc:"blob:old"});fireEvent.loadedMetadata(el);expect(screen.getByRole("button",{name:"Play audio"})).toBeDisabled();
 metadata(el,{duration:Infinity});fireEvent.loadedMetadata(el);expect(screen.getByRole("alert")).toHaveTextContent(/finite audio duration/);expect(revoke).toHaveBeenCalledWith("blob:silent-1");open("Silent fixture.wav");el=screen.getByTestId("music-player");metadata(el);fireEvent.error(el);expect(screen.getByRole("alert")).toHaveTextContent(/could not be decoded/);expect(revoke.mock.calls).toEqual([["blob:silent-1"],["blob:silent-2"]]);
});
test("metadata timeout and object URL creation failure never load a fallback",()=>{
 jest.useFakeTimers();render(<Music/>);add(audioFile());open("Silent fixture.wav");act(()=>jest.advanceTimersByTime(15000));expect(screen.getByRole("alert")).toHaveTextContent(/timed out/);expect(revoke).toHaveBeenCalledWith("blob:silent-1");
 create.mockImplementationOnce(()=>{throw Error("no URL")});open("Silent fixture.wav");expect(screen.getByRole("alert")).toHaveTextContent(/playback is unavailable/);expect(play).not.toHaveBeenCalled();
});
test("account round trip releases audio immediately, old events cannot revive it",async()=>{
 render(<Music/>);const el=prepare();let reject;play.mockImplementationOnce(()=>new Promise((_,r)=>{reject=r;}));fireEvent.click(screen.getByRole("button",{name:"Play audio"}));
 act(()=>{getAuthToken.mockReturnValue("b");window.dispatchEvent(new Event("omniverse:auth-changed"));getAuthToken.mockReturnValue("a");window.dispatchEvent(new Event("omniverse:auth-changed"));});
 expect(el).not.toHaveAttribute("src");expect(revoke).toHaveBeenCalledWith("blob:silent-1");expect(screen.getByText("Your session playlist is empty.")).toBeInTheDocument();
 await act(async()=>reject(Error("old")));playing(el);expect(screen.queryByTestId("music-player")).not.toBeInTheDocument();expect(screen.queryByText(/Playback did not start/)).not.toBeInTheDocument();
});
test("early identity mismatch revokes selected track, even without queued event",()=>{
 const {rerender}=render(<Music/>);prepare();getAuthToken.mockReturnValue("b");rerender(<Music/>);expect(screen.getByText(/Sign in to open/)).toBeInTheDocument();expect(revoke).toHaveBeenCalledWith("blob:silent-1");
});
test("StrictMode cleanup releases all allocated object URLs",()=>{
 const {unmount}=render(<React.StrictMode><Music/></React.StrictMode>);add(audioFile());open("Silent fixture.wav");expect(create.mock.calls.length).toBeGreaterThanOrEqual(1);unmount();expect(revoke.mock.calls.length).toBe(create.mock.calls.length);
});

test("pause during pending play uses real paused state and ignores a stale playing event",async()=>{
 render(<Music/>);const el=prepare();let resolve;play.mockImplementationOnce(()=>new Promise(r=>{resolve=r;}));
 fireEvent.click(screen.getByRole("button",{name:"Play audio"}));expect(screen.getByRole("button",{name:"Pause audio"})).toBeInTheDocument();
 fireEvent.click(screen.getByRole("button",{name:"Pause audio"}));expect(screen.getByRole("button",{name:"Play audio"})).toBeInTheDocument();
 await act(async()=>resolve());fireEvent.playing(el);expect(screen.getByRole("button",{name:"Play audio"})).toBeInTheDocument();
});

test("audio sliders expose meaningful accessible time and volume values",()=>{
 render(<Music/>);add(audioFile());open("Silent fixture.wav");const el=screen.getByTestId("music-player");
 const seek=screen.getByRole("slider",{name:"Seek audio"}),volume=screen.getByRole("slider",{name:"Audio volume"});
 expect(seek).toBeDisabled();expect(volume).toBeDisabled();expect(seek).toHaveAttribute("aria-valuetext","Audio duration unavailable");expect(volume).toHaveAttribute("aria-valuetext","Audio volume unavailable");
 metadata(el,{duration:130,currentTime:65});fireEvent.loadedMetadata(el);
 expect(seek).toBeEnabled();expect(seek).toHaveAttribute("aria-valuetext","1:05 elapsed of 2:10");expect(seek).toHaveAttribute("max","130");expect(seek).toHaveValue("65");expect(volume).toHaveAttribute("aria-valuetext","100 percent");
 el.currentTime=90;fireEvent.timeUpdate(el);expect(seek).toHaveAttribute("aria-valuetext","1:30 elapsed of 2:10");
 fireEvent.change(volume,{target:{value:"42"}});expect(volume).toHaveAttribute("aria-valuetext","42 percent");expect(el.volume).toBeCloseTo(.42);expect(play).not.toHaveBeenCalled();
});
