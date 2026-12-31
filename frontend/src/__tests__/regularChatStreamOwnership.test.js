import React from "react";
import {act,fireEvent,render,screen,waitFor} from "@testing-library/react";
import AIChat from "../apps/AIChat";
let mockScope="fixture-A";
const mockList=jest.fn(),mockCreate=jest.fn(),mockHistory=jest.fn(),mockStream=jest.fn(),mockRelevant=jest.fn(),mockExtract=jest.fn(),mockToast=jest.fn(),mockExecute=jest.fn(),mockCommands=jest.fn();
const mockOS={windows:[],activeId:"chat-fixture",openApp:jest.fn(),closeWindow:jest.fn(),focusWindow:jest.fn(),minimize:jest.fn(),pushNotification:jest.fn()};
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../lib/api",()=>({getAuthToken:()=>mockScope,aiApi:{history:(...a)=>mockHistory(...a),chatStreamResilient:(...a)=>mockStream(...a)},memoryApi:{relevant:(...a)=>mockRelevant(...a),extract:(...a)=>mockExtract(...a)},getPreferredProvider:()=>"gemini",MODEL_LABELS:{},PROVIDER_LABELS:{}}));
jest.mock("../lib/sessionApi",()=>({sessionApi:{list:(...a)=>mockList(...a),create:(...a)=>mockCreate(...a),autoTitle:async(id)=>({session_id:id,title:"fixture"})}}));
jest.mock("sonner",()=>({toast:{error:(...a)=>mockToast(...a),success:jest.fn()}}));
jest.mock("../lib/intelligenceApi",()=>({conversationSearchApi:{search:async()=>({results:[]})}}));
jest.mock("../lib/swarmDraft",()=>({stageSwarmGoal:()=>false}));
jest.mock("../lib/cortexActions",()=>({parseActions:()=>[],executeActions:(...a)=>mockExecute(...a),buildActionSummary:()=>""}));
jest.mock("../lib/cmdTagParser",()=>({parseCmdTags:c=>({clean:c,commands:[]}),executeCmdCommands:(...a)=>mockCommands(...a)}));
jest.mock("../lib/cortexContext",()=>({buildCortexSystemPrompt:()=>"Synthetic context"}));
jest.mock("../lib/appNames",()=>({getAppName:id=>id}));
jest.mock("../lib/activityTimeline",()=>({trackEvent:jest.fn()}));
jest.mock("../lib/memoryEngine",()=>({rememberTranscript:jest.fn()}));
jest.mock("../lib/soundEngine",()=>({playAIProcess:jest.fn(),playAIReady:jest.fn(),playKeyTick:jest.fn(),playWindowOpen:jest.fn()}));
jest.mock("../lib/speechCorrection.js",()=>({normalizeTranscript:t=>t}));
jest.mock("../lib/ambiguityDetector",()=>({detectAmbiguity:()=>({needs_clarification:false})}));
jest.mock("../lib/paletteDraft",()=>({clearPaletteDraft:jest.fn()}));
jest.mock("../lib/cortexPersonas",()=>({getActivePersona:()=>({id:"fixture"}),PERSONAS:[],setActivePersona:jest.fn(),PERSONA_KEY:"fixture"}));
jest.mock("../lib/cortexScheduler",()=>({cortexScheduler:{listJobs:()=>[],subscribe:()=>()=>{}}}));
jest.mock("../components/MarkdownRenderer",()=>({__esModule:true,default:({content})=>require("react").createElement("span",null,content)}));
jest.mock("../components/CortexClarificationModal",()=>({__esModule:true,default:()=>null}));
jest.mock("../components/AITelemetryIndicator",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/components/ContextChips",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/components/PaletteDraftReview",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/hooks/useChatStream",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/components/ModelSelector",()=>({__esModule:true,default:()=>null,MODEL_OPTIONS:[]}));
jest.mock("../apps/AIChat/components/ChatHeader",()=>({ChatHeader:()=>null,StatusPanel:()=>null}));
jest.mock("../apps/AIChat/components/ChatMessage",()=>({__esModule:true,default:()=>null,CopyButton:()=>null}));
const row=id=>({session_id:id,title:id,updated_at:"2026-01-01T10:00:00Z"});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const input=()=>screen.getByTestId("chat-input"),sendButton=()=>screen.getByTestId("chat-send");
const send=async(value,keyboard=false)=>{fireEvent.change(input(),{target:{value}});await act(async()=>{if(keyboard)fireEvent.keyDown(input(),{key:"Enter"});else fireEvent.click(sendButton());});};
const renderChat=async()=>{const view=render(<AIChat windowId="chat-fixture"/>);await waitFor(()=>expect(mockHistory).toHaveBeenCalled());await waitFor(()=>expect(screen.queryByText("Loading conversation history…")).not.toBeInTheDocument());return view;};
beforeEach(()=>{
 mockScope="fixture-A";localStorage.clear();Object.defineProperty(navigator,"geolocation",{configurable:true,value:undefined});
 window.matchMedia=()=>({matches:false,addListener(){},removeListener(){},addEventListener(){},removeEventListener(){}});
 Element.prototype.scrollIntoView=jest.fn();Element.prototype.scrollTo=jest.fn();
 mockList.mockReset().mockResolvedValue([row("alpha"),row("beta")]);mockCreate.mockReset();mockHistory.mockReset().mockResolvedValue([]);
 mockStream.mockReset();mockRelevant.mockReset().mockResolvedValue([]);mockExtract.mockClear();mockToast.mockClear();mockExecute.mockClear();mockCommands.mockClear();
});
afterEach(()=>{localStorage.clear();jest.useRealTimers();});

test("switching sessions retires the old regular response, metadata and completion without disturbing the new one",async()=>{
 const first=deferred(),second=deferred();mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
 await renderChat();await send("First ordinary fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));
 const a=mockStream.mock.calls[0];expect(a[0].session_id).toBe("alpha");expect(a[7]).toBe("fixture-A");
 act(()=>a[1]("partial alpha"));expect(screen.getByText("partial alpha")).toBeInTheDocument();
 fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
 expect(a[3].aborted).toBe(true);expect(screen.queryByText("partial alpha")).not.toBeInTheDocument();
 await send("Second ordinary fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));
 const b=mockStream.mock.calls[1];expect(b[0].session_id).toBe("beta");expect(b[7]).toBe("fixture-A");
 act(()=>{a[1]("stale delta");a[2]("stale status");a[4]("stale provider");a[5]({items:[]});a[6]({score:90});});
 await act(async()=>first.reject(Error("stale failure")));
 expect(screen.queryByText(/stale delta/)).not.toBeInTheDocument();expect(mockToast).not.toHaveBeenCalled();expect(sendButton()).toBeDisabled();expect(mockExtract).not.toHaveBeenCalled();
 act(()=>b[1]("fresh beta"));await act(async()=>second.resolve({modelUsed:"gemini-2.5-flash"}));
 expect(screen.getByText("fresh beta")).toBeInTheDocument();expect(mockExtract).toHaveBeenCalledTimes(1);expect(mockExtract).toHaveBeenCalledWith("Second ordinary fixture","fresh beta","fixture-A");expect(mockCommands).not.toHaveBeenCalled();
});

test("same-session supersession preserves exact earlier partial and current row, ignoring late callbacks",async()=>{
 const first=deferred(),second=deferred();mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
 await renderChat();await send("First ordinary fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));
 const a=mockStream.mock.calls[0];act(()=>a[1]("earlier partial"));
 await send("Second ordinary fixture",true);await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));
 const b=mockStream.mock.calls[1];expect(a[3].aborted).toBe(true);
 fireEvent.change(input(),{target:{value:"draft kept"}});
 act(()=>{a[1]("stale suffix");b[1]("current answer");});
 await act(async()=>first.resolve({modelUsed:"old-model"}));
 expect(screen.getByText("earlier partial")).toBeInTheDocument();expect(screen.getByText("current answer")).toBeInTheDocument();expect(screen.queryByText(/stale suffix/)).not.toBeInTheDocument();expect(sendButton()).toBeDisabled();expect(input()).toHaveValue("draft kept");
 await act(async()=>second.resolve({modelUsed:"gemini-2.5-flash"}));
 expect(sendButton()).not.toBeDisabled();expect(input()).toHaveValue("draft kept");expect(mockExtract).toHaveBeenCalledTimes(1);expect(mockExtract).toHaveBeenCalledWith("Second ordinary fixture","current answer","fixture-A");
});

test("verified asynchronous new-session bootstrap retains the draft and its own live stream",async()=>{
 const create=deferred(),response=deferred();mockList.mockResolvedValue([]);mockCreate.mockReturnValueOnce(create.promise);mockStream.mockReturnValueOnce(response.promise);
 render(<AIChat windowId="chat-fixture"/>);await waitFor(()=>expect(mockList).toHaveBeenCalled());await waitFor(()=>expect(screen.getByText("Ask me anything — I have context on your whole OS.")).toBeInTheDocument());
 await send("Bootstrap fixture");expect(mockStream).not.toHaveBeenCalled();
 fireEvent.change(input(),{target:{value:"new draft"}});
 await act(async()=>create.resolve(row("created")));await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));
 const a=mockStream.mock.calls[0];expect(a[0].session_id).toBe("created");expect(a[3].aborted).toBe(false);expect(input()).toHaveValue("new draft");
 act(()=>a[1]("bootstrap answer"));await act(async()=>response.resolve({}));expect(screen.getByText("bootstrap answer")).toBeInTheDocument();expect(input()).toHaveValue("new draft");
});

test("selection change during delayed memory lookup never starts old provider; unmount retires active transport",async()=>{
 const memories=deferred(),response=deferred();mockRelevant.mockReturnValueOnce(memories.promise);mockStream.mockReturnValueOnce(response.promise);
 const view=await renderChat();await send("First ordinary fixture");expect(mockRelevant).toHaveBeenCalledTimes(1);const oldSignal=mockRelevant.mock.calls[0][3];expect(mockStream).not.toHaveBeenCalled();
 fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
 expect(oldSignal.aborted).toBe(true);await act(async()=>memories.resolve([]));expect(mockStream).not.toHaveBeenCalled();
 await send("Second ordinary fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const b=mockStream.mock.calls[0];view.unmount();expect(b[3].aborted).toBe(true);await act(async()=>{b[1]("late unmounted");response.resolve({});});expect(mockExtract).not.toHaveBeenCalled();
});

test("same canonical ID on account A/B/A cannot revive old stream callbacks",async()=>{
 const first=deferred(),second=deferred();mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
 await renderChat();await send("Old account fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const a=mockStream.mock.calls[0];
 act(()=>{mockScope="fixture-B";window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("alpha","fixture-B",expect.any(AbortSignal)));
 act(()=>{mockScope="fixture-A";window.dispatchEvent(new Event("omniverse:auth-changed"));});
 await waitFor(()=>expect(mockHistory.mock.calls.filter(c=>c[0]==="alpha"&&c[1]==="fixture-A")).toHaveLength(2));
 expect(a[3].aborted).toBe(true);
 await send("Fresh account fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));const b=mockStream.mock.calls[1];
 act(()=>{a[1]("stale account response");b[1]("fresh account response");});
 await act(async()=>first.resolve({}));
 expect(screen.queryByText("stale account response")).not.toBeInTheDocument();expect(screen.getByText("fresh account response")).toBeInTheDocument();expect(mockExtract).not.toHaveBeenCalled();
 await act(async()=>second.resolve({}));expect(mockExtract).toHaveBeenCalledWith("Fresh account fixture","fresh account response","fixture-A");
});

test("failed session bootstrap preserves unsent composer text and never calls a fallback stream",async()=>{
 mockList.mockResolvedValue([]);mockCreate.mockRejectedValueOnce(new Error("synthetic create failed"));
 render(<AIChat windowId="chat-fixture"/>);await waitFor(()=>expect(screen.getByText("Ask me anything — I have context on your whole OS.")).toBeInTheDocument());
 await send("Retain this draft");
 await waitFor(()=>expect(mockToast).toHaveBeenCalledWith("Conversation could not be verified. Your message was not sent."));
 expect(input()).toHaveValue("Retain this draft");expect(mockStream).not.toHaveBeenCalled();expect(mockRelevant).not.toHaveBeenCalled();
});

test.each(["none","blank"])("a successful %s content response is an honest error and not extracted",async(kind)=>{
 const response=deferred();mockStream.mockReturnValueOnce(response.promise);
 await renderChat();await send("Empty response fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));
 const a=mockStream.mock.calls[0];if(kind==="blank")act(()=>{a[1]("");a[1]("   ");});
 await act(async()=>response.resolve({modelUsed:"gemini-2.5-flash"}));
 expect(screen.getByText("Cortex encountered an error.")).toBeInTheDocument();
 expect(mockExtract).not.toHaveBeenCalled();expect(mockCommands).not.toHaveBeenCalled();
 expect(screen.queryByText("thinking…")).not.toBeInTheDocument();
});
