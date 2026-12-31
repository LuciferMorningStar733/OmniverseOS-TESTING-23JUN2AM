import React from "react";
import {act,fireEvent,render,screen} from "@testing-library/react";
import SpeechEngineControls,{speechConfigurationLabel} from "../components/SpeechEngineControls";
import {setAuthToken} from "../lib/api";
import {commitVoiceSettings} from "../lib/voiceSettings";
let originalFetch,fetchMock;
beforeEach(()=>{localStorage.clear();setAuthToken("fixture");originalFetch=global.fetch;fetchMock=jest.fn();global.fetch=fetchMock;});
afterEach(()=>{global.fetch=originalFetch;setAuthToken(null);localStorage.clear();jest.useRealTimers();});
const response=data=>({ok:true,json:async()=>data});
test.each([["kokoro","configured"],["edge","configured"],["fish","ready"]])("explicit %s status reads only selected authenticated endpoint",async(engine,status)=>{
 commitVoiceSettings({voiceEngine:engine});fetchMock.mockResolvedValue(response({configured:true,status,model:"private fixture",endpoint:"private endpoint"}));render(<SpeechEngineControls engine={engine}/>);
 expect(fetchMock).not.toHaveBeenCalled();
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"})));
 expect(fetchMock).toHaveBeenCalledTimes(1);
 expect(fetchMock.mock.calls[0][0]).toMatch(new RegExp("/ai/tts-"+engine+"/status$"));
 expect(fetchMock.mock.calls[0][1]).toMatchObject({method:"GET",headers:{Authorization:"Bearer fixture"},redirect:"error",cache:"no-store"});
 expect(screen.getByRole("status")).toHaveTextContent(/configuration present.*unverified/);
 expect(screen.queryByText(/private fixture|private endpoint/)).not.toBeInTheDocument();
});
test.each(["browser","stream"])("%s makes no external or backend status request",engine=>{
 commitVoiceSettings({voiceEngine:engine});render(<SpeechEngineControls engine={engine}/>);expect(screen.queryByRole("button",{name:"Check selected speech engine"})).not.toBeInTheDocument();expect(fetchMock).not.toHaveBeenCalled();
});
test("strict labels do not expose raw server strings or claim provider availability",()=>{
 expect(speechConfigurationLabel("kokoro",{configured:true,status:"loaded"})).toMatch(/local model loaded.*not been verified/);
 expect(speechConfigurationLabel("kokoro",{configured:true,status:"load_failed"})).toMatch(/load failure/);
 expect(speechConfigurationLabel("edge",{configured:true,status:"busy"})).toMatch(/busy.*not been verified/);
 expect(speechConfigurationLabel("fish",{configured:true,status:"unavailable"})).toMatch(/unavailable/);
 for(const data of [{configured:true,status:"online"}, {configured:"true",status:"loaded"},{configured:false,status:"loaded"},[],null])expect(speechConfigurationLabel("kokoro",data)).toMatch(/status unavailable/);
 expect(speechConfigurationLabel("edge",{configured:true,status:"loaded"})).toMatch(/status unavailable/);
});
test("engine changes retire pending check, no stale status or automatic next request",async()=>{
 commitVoiceSettings({voiceEngine:"edge"});let resolve;fetchMock.mockImplementation(()=>new Promise(r=>{resolve=r;}));const {rerender}=render(<SpeechEngineControls key="edge" engine="edge"/>);
 fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"}));const signal=fetchMock.mock.calls[0][1].signal;
 act(()=>commitVoiceSettings({voiceEngine:"kokoro"}));rerender(<SpeechEngineControls key="kokoro" engine="kokoro"/>);expect(signal.aborted).toBe(true);
 await act(async()=>resolve(response({configured:true,status:"configured"})));expect(screen.queryByRole("status")).not.toBeInTheDocument();expect(fetchMock).toHaveBeenCalledTimes(1);
});
test("auth retirement including A/B/A ignores late results and signout disables checks",async()=>{
 commitVoiceSettings({voiceEngine:"kokoro"});let resolve;fetchMock.mockImplementation(()=>new Promise(r=>{resolve=r;}));render(<SpeechEngineControls engine="kokoro"/>);
 fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"}));const signal=fetchMock.mock.calls[0][1].signal;
 act(()=>setAuthToken("other"));act(()=>setAuthToken("fixture"));expect(signal.aborted).toBe(true);
 await act(async()=>resolve(response({configured:true,status:"loaded"})));expect(screen.queryByRole("status")).not.toBeInTheDocument();
 act(()=>setAuthToken(null));expect(screen.getByRole("button",{name:"Check selected speech engine"})).toBeDisabled();expect(fetchMock).toHaveBeenCalledTimes(1);
});
test("deadline covers stalled body, suppresses late result, enables deliberate retry",async()=>{
 jest.useFakeTimers();commitVoiceSettings({voiceEngine:"fish"});let resolve;fetchMock.mockResolvedValue({ok:true,json:()=>new Promise(r=>{resolve=r;})});render(<SpeechEngineControls engine="fish"/>);
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"})));act(()=>jest.advanceTimersByTime(8000));
 expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);expect(screen.getByRole("status")).toHaveTextContent(/status unavailable/);expect(screen.getByRole("button",{name:"Check selected speech engine"})).toBeEnabled();
 await act(async()=>resolve({configured:true,status:"ready"}));expect(screen.getByRole("status")).toHaveTextContent(/status unavailable/);
});
test("unmount cancels pending request and ignores response",async()=>{
 commitVoiceSettings({voiceEngine:"edge"});let resolve;fetchMock.mockImplementation(()=>new Promise(r=>{resolve=r;}));const {unmount}=render(<SpeechEngineControls engine="edge"/>);fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"}));const signal=fetchMock.mock.calls[0][1].signal;unmount();expect(signal.aborted).toBe(true);await act(async()=>resolve(response({configured:true,status:"configured"})));expect(fetchMock).toHaveBeenCalledTimes(1);
});

test("HTTP and malformed responses do not expose error details or switch engines",async()=>{
 commitVoiceSettings({voiceEngine:"fish"});fetchMock.mockResolvedValueOnce({ok:false,json:jest.fn()}).mockResolvedValueOnce(response({configured:true,status:"fixture private path"}));render(<SpeechEngineControls engine="fish"/>);
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"})));expect(screen.getByRole("status")).toHaveTextContent(/status unavailable/);
 await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Check selected speech engine"})));expect(screen.getByRole("status")).toHaveTextContent(/status unavailable/);expect(screen.queryByText(/fixture private path/)).not.toBeInTheDocument();expect(fetchMock).toHaveBeenCalledTimes(2);
});
