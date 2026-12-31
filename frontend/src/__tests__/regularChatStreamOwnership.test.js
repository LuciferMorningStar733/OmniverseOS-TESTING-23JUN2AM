import React from "react";
import {act,fireEvent,render,screen,waitFor,within} from "@testing-library/react";
import AIChat from "../apps/AIChat";
let mockScope="fixture-A";
const mockList=jest.fn(),mockCreate=jest.fn(),mockHistory=jest.fn(),mockStream=jest.fn(),mockRelevant=jest.fn(),mockExtract=jest.fn(),mockToast=jest.fn(),mockExecute=jest.fn(),mockCommands=jest.fn();
const mockAutoTitle=jest.fn(),mockUpdate=jest.fn();
const mockOS={windows:[],activeId:"chat-fixture",openApp:jest.fn(),closeWindow:jest.fn(),focusWindow:jest.fn(),minimize:jest.fn(),pushNotification:jest.fn()};
jest.mock("../context/OSContext",()=>({useOS:()=>mockOS}));
jest.mock("../lib/api",()=>({getAuthToken:()=>mockScope,aiApi:{history:(...a)=>mockHistory(...a),chatStreamResilient:(...a)=>mockStream(...a)},memoryApi:{relevant:(...a)=>mockRelevant(...a),extract:(...a)=>mockExtract(...a)},getPreferredProvider:()=>"gemini",MODEL_LABELS:{},PROVIDER_LABELS:{}}));
jest.mock("../lib/sessionApi",()=>({sessionApi:{list:(...a)=>mockList(...a),create:(...a)=>mockCreate(...a),autoTitle:(...a)=>mockAutoTitle(...a),update:(...a)=>mockUpdate(...a)}}));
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
jest.mock("../apps/AIChat/components/PaletteDraftReview",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/hooks/useChatStream",()=>({__esModule:true,default:()=>null}));
jest.mock("../apps/AIChat/components/ModelSelector",()=>({__esModule:true,default:()=>null,MODEL_OPTIONS:[]}));
jest.mock("../apps/AIChat/components/ChatHeader",()=>({ChatHeader:()=>null,StatusPanel:()=>null}));
const row=id=>({session_id:id,title:id,updated_at:"2026-01-01T10:00:00Z"});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const input=()=>screen.getByTestId("chat-input"),sendButton=()=>screen.getByTestId("chat-send");
const send=async(value,keyboard=false)=>{fireEvent.change(input(),{target:{value}});await act(async()=>{if(keyboard)fireEvent.keyDown(input(),{key:"Enter"});else fireEvent.click(sendButton());});};
const renderChat=async()=>{const view=render(<AIChat windowId="chat-fixture"/>);await waitFor(()=>expect(mockHistory).toHaveBeenCalled());await waitFor(()=>expect(screen.queryByText("Loading conversation history…")).not.toBeInTheDocument());return view;};
beforeEach(()=>{
 mockAutoTitle.mockReset().mockResolvedValue({applied:false});mockUpdate.mockReset();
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

const enterDebate=()=>fireEvent.click(screen.getByTitle("Debate mode"));
const debateSend=async(text)=>{await send(text);};
const fixtureAgreement={consensus:77,meaning_match:72,summary:"Fixture consensus summary",per_model:[{provider:"Groq · Llama",stance:"agree"},{provider:"Gemini Flash",stance:"partial"}]};
const fakeConsensus=data=>({ok:true,json:async()=>data});
const visibleText=t=>screen.getAllByText(t).length;

describe("selection-owned Debate lifecycle",()=>{
 let originalFetch;
 beforeEach(()=>{originalFetch=global.fetch;global.fetch=jest.fn();});
 afterEach(()=>{global.fetch=originalFetch;});
 test("last terminal failure still yields exactly one existing synthesis of two completed reports",async()=>{
  const panels=Array.from({length:4},()=>deferred()),final=deferred();
  panels.forEach(p=>mockStream.mockReturnValueOnce(p.promise));mockStream.mockReturnValueOnce(final.promise);
  global.fetch.mockResolvedValue(fakeConsensus(fixtureAgreement));
  await renderChat();enterDebate();await debateSend("Ordinary comparison fixture");
  await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(4));const calls=mockStream.mock.calls.slice(0,4);
  expect(calls.map(c=>c[7])).toEqual(Array(4).fill("fixture-A"));expect(new Set(calls.map(c=>c[0].session_id)).size).toBe(4);
  expect(new Set(calls.map(c=>c[3])).size).toBe(1);
  act(()=>{calls[0][1]("Report alpha");calls[1][1]("Incomplete report");calls[2][1]("Report gamma");});
  await act(async()=>{panels[0].resolve({});panels[1].reject(Error("fixture partial"));panels[2].resolve({});});
  expect(global.fetch).not.toHaveBeenCalled();
  await act(async()=>panels[3].reject(Error("fixture failure")));
  await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(5));expect(global.fetch).toHaveBeenCalledTimes(1);
  const [url,config]=global.fetch.mock.calls[0];expect(url).toMatch(/\/api\/ai\/consensus$/);expect(config.headers.Authorization).toBe("Bearer fixture-A");
  expect(JSON.parse(config.body).responses).toEqual([{provider:"Gemini Flash",content:"Report alpha"},{provider:"Groq · Llama",content:"Report gamma"}]);
  const f=mockStream.mock.calls[4];expect(f[0].message).toContain("Report gamma");expect(f[0].message).not.toContain("Incomplete report");expect(f[7]).toBe("fixture-A");
  expect(visibleText("77%")).toBe(1);expect(screen.queryByText("65%")).not.toBeInTheDocument();expect(screen.queryByText("30%")).not.toBeInTheDocument();expect(visibleText("N/A")).toBeGreaterThan(0);
  const desktop=within(document.querySelector(".debate-desktop-grid"));expect(desktop.getByText("AGREE")).toBeInTheDocument();expect(desktop.getAllByText("PARTIAL")).toHaveLength(2);
  act(()=>f[1]("Final fixture"));await act(async()=>final.resolve({}));
  expect(visibleText("CONCLUDED")).toBe(2);expect(screen.getByText("[Final Verdict]: Final fixture")).toBeInTheDocument();
  act(()=>{calls[0][1]("stale extra");f[1]("late extra");});expect(screen.queryByText(/stale extra|late extra/)).not.toBeInTheDocument();
  expect(mockStream).toHaveBeenCalledTimes(5);expect(mockCommands).not.toHaveBeenCalled();
 });
 test("failed, partial and blank panels finish honestly without consensus or synthesis below two successes",async()=>{
  const panels=Array.from({length:4},()=>deferred());panels.forEach(p=>mockStream.mockReturnValueOnce(p.promise));
  await renderChat();enterDebate();await debateSend("Ordinary incomplete fixture");const calls=mockStream.mock.calls;
  act(()=>{calls[0][1]("Only complete report");calls[1][1]("  ");calls[2][1]("Partial report");});
  await act(async()=>{panels[0].resolve({});panels[1].resolve({});panels[2].reject(Error("fixture partial"));panels[3].reject(Error("fixture failed"));});
  await waitFor(()=>expect(visibleText("NOT GENERATED")).toBe(2));expect(global.fetch).not.toHaveBeenCalled();expect(mockStream).toHaveBeenCalledTimes(4);
  expect(visibleText("NO OUTPUT")).toBe(2);expect(visibleText("PARTIAL")).toBe(2);expect(visibleText("FAILED")).toBe(2);
  expect(screen.queryByText("CONCLUDED")).not.toBeInTheDocument();expect(screen.getByText("Consensus not evaluated: fewer than two complete reports.")).toBeInTheDocument();
 });
 test("same-session supersession cancels a pending consensus and prevents stale synthesis",async()=>{
  const first=Array.from({length:4},()=>deferred()),second=Array.from({length:4},()=>deferred()),judge=deferred();
  [...first,...second].forEach(p=>mockStream.mockReturnValueOnce(p.promise));global.fetch.mockReturnValueOnce(judge.promise);
  await renderChat();enterDebate();await debateSend("Earlier ordinary fixture");let old=mockStream.mock.calls.slice(0,4);
  act(()=>old.forEach((c,i)=>c[1]("Earlier report "+i)));await act(async()=>first.forEach(p=>p.resolve({})));await waitFor(()=>expect(global.fetch).toHaveBeenCalledTimes(1));
  const judgeSignal=global.fetch.mock.calls[0][1].signal;await debateSend("New ordinary fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(8));
  expect(old.every(c=>c[3].aborted)).toBe(true);expect(judgeSignal.aborted).toBe(true);
  await act(async()=>judge.resolve(fakeConsensus(fixtureAgreement)));act(()=>old[0][1]("Late earlier report"));
  expect(mockStream).toHaveBeenCalledTimes(8);expect(screen.queryByText(/Earlier report|Late earlier report/)).not.toBeInTheDocument();
  await act(async()=>second.forEach(p=>p.resolve({})));await waitFor(()=>expect(visibleText("NOT GENERATED")).toBe(2));expect(mockStream).toHaveBeenCalledTimes(8);
 });
 test("partial verdict failure remains labelled partial, not a concluded context message",async()=>{
  const panels=Array.from({length:4},()=>deferred()),final=deferred();panels.forEach(p=>mockStream.mockReturnValueOnce(p.promise));mockStream.mockReturnValueOnce(final.promise);global.fetch.mockResolvedValue(fakeConsensus({status:"UNAVAILABLE",overall:91,scores:[91,91,91,91]}));
  await renderChat();enterDebate();await debateSend("Ordinary verdict fixture");const calls=mockStream.mock.calls.slice(0,4);
  act(()=>calls.forEach((c,i)=>c[1]("Complete report "+i)));await act(async()=>panels.forEach(p=>p.resolve({})));await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(5));
  act(()=>mockStream.mock.calls[4][1]("Incomplete final"));await act(async()=>final.reject(Error("fixture final")));
  expect(visibleText("PARTIAL")).toBe(2);expect(screen.queryByText("CONCLUDED")).not.toBeInTheDocument();expect(screen.queryByText("[Final Verdict]: Incomplete final")).not.toBeInTheDocument();expect(screen.queryByText("91%")).not.toBeInTheDocument();expect(screen.getByText("Semantic consensus unavailable.")).toBeInTheDocument();
 });
 test("selection and mode exit cancel old panel owners and stop any future consensus",async()=>{
  const first=Array.from({length:4},()=>deferred()),second=Array.from({length:4},()=>deferred());[...first,...second].forEach(p=>mockStream.mockReturnValueOnce(p.promise));
  const view=await renderChat();enterDebate();await debateSend("Old selection fixture");const old=mockStream.mock.calls.slice(0,4);act(()=>old[0][1]("Retired report"));
  fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
  expect(old.every(c=>c[3].aborted)).toBe(true);expect(screen.queryByText("Retired report")).not.toBeInTheDocument();await act(async()=>first.forEach(p=>p.resolve({})));expect(global.fetch).not.toHaveBeenCalled();
  await debateSend("New selection fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(8));const next=mockStream.mock.calls.slice(4);
  fireEvent.click(screen.getByTitle("Chat mode"));expect(next.every(c=>c[3].aborted)).toBe(true);enterDebate();expect(screen.getByText("Debate cancelled.")).toBeInTheDocument();expect(visibleText("CANCELLED")).toBe(10);
  view.unmount();await act(async()=>second.forEach(p=>p.resolve({})));expect(global.fetch).not.toHaveBeenCalled();expect(mockStream).toHaveBeenCalledTimes(8);
 });
 test("old synthesis cannot append or update after account A/B/A with same canonical session",async()=>{
  const first=Array.from({length:4},()=>deferred()),oldFinal=deferred(),second=Array.from({length:4},()=>deferred());
  [...first,oldFinal,...second].forEach(p=>mockStream.mockReturnValueOnce(p.promise));global.fetch.mockResolvedValueOnce(fakeConsensus(fixtureAgreement));
  await renderChat();enterDebate();await debateSend("Earlier account fixture");const earlier=mockStream.mock.calls.slice(0,4);
  act(()=>earlier.forEach((c,i)=>c[1]("Earlier account report "+i)));await act(async()=>first.forEach(p=>p.resolve({})));await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(5));
  const synthesis=mockStream.mock.calls[4];act(()=>synthesis[1]("Earlier synthesis"));expect(screen.getAllByText("Earlier synthesis")).toHaveLength(2);
  act(()=>{mockScope="fixture-B";window.dispatchEvent(new Event("omniverse:auth-changed"));});await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("alpha","fixture-B",expect.any(AbortSignal)));
  expect(synthesis[3].aborted).toBe(true);expect(screen.queryByText("Earlier synthesis")).not.toBeInTheDocument();
  act(()=>{mockScope="fixture-A";window.dispatchEvent(new Event("omniverse:auth-changed"));});await waitFor(()=>expect(mockHistory.mock.calls.filter(c=>c[0]==="alpha"&&c[1]==="fixture-A")).toHaveLength(2));
  await debateSend("Current account fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(9));const current=mockStream.mock.calls.slice(5);
  act(()=>{synthesis[1]("Late earlier synthesis");current[0][1]("Current report");});await act(async()=>oldFinal.resolve({}));
  expect(screen.queryByText(/Earlier synthesis|Late earlier synthesis/)).not.toBeInTheDocument();expect(screen.getAllByText("Current report")).toHaveLength(2);expect(screen.queryByText("CONCLUDED")).not.toBeInTheDocument();
  await act(async()=>second.forEach(p=>p.resolve({})));await waitFor(()=>expect(visibleText("NOT GENERATED")).toBe(2));expect(global.fetch).toHaveBeenCalledTimes(1);expect(mockStream).toHaveBeenCalledTimes(9);
 });
 test("active unmount aborts pending consensus without starting synthesis",async()=>{
  const panels=Array.from({length:4},()=>deferred()),judge=deferred();panels.forEach(p=>mockStream.mockReturnValueOnce(p.promise));global.fetch.mockReturnValueOnce(judge.promise);
  const view=await renderChat();enterDebate();await debateSend("Unmount ordinary fixture");const calls=mockStream.mock.calls.slice(0,4);
  act(()=>calls.forEach((c,i)=>c[1]("Fixture report "+i)));await act(async()=>panels.forEach(p=>p.resolve({})));await waitFor(()=>expect(global.fetch).toHaveBeenCalledTimes(1));const signal=global.fetch.mock.calls[0][1].signal;
  view.unmount();expect(signal.aborted).toBe(true);expect(calls.every(c=>c[3].aborted)).toBe(true);
  await act(async()=>judge.resolve(fakeConsensus(fixtureAgreement)));expect(mockStream).toHaveBeenCalledTimes(4);expect(global.fetch).toHaveBeenCalledTimes(1);
 });
 test("consensus deadline aborts its ignored transport; only existing empty verdict is labelled no output",async()=>{
  const panels=Array.from({length:4},()=>deferred()),judge=deferred(),final=deferred();[...panels,final].forEach(p=>mockStream.mockReturnValueOnce(p.promise));global.fetch.mockReturnValueOnce(judge.promise);
  await renderChat();enterDebate();jest.useFakeTimers();await debateSend("Deadline ordinary fixture");const calls=mockStream.mock.calls.slice(0,4);
  act(()=>calls.forEach((c,i)=>c[1]("Complete fixture report "+i)));await act(async()=>panels.forEach(p=>p.resolve({})));expect(global.fetch).toHaveBeenCalledTimes(1);const signal=global.fetch.mock.calls[0][1].signal;
  await act(async()=>jest.advanceTimersByTime(30000));expect(signal.aborted).toBe(true);expect(mockStream).toHaveBeenCalledTimes(5);
  await act(async()=>final.resolve({}));expect(visibleText("NO OUTPUT")).toBe(2);expect(visibleText("The synthesis returned no content.")).toBe(2);expect(screen.queryByText("CONCLUDED")).not.toBeInTheDocument();expect(screen.queryByText(/\[Final Verdict\]:/)).not.toBeInTheDocument();
  await act(async()=>judge.resolve(fakeConsensus(fixtureAgreement)));expect(mockStream).toHaveBeenCalledTimes(5);expect(screen.queryByText("77%")).not.toBeInTheDocument();expect(screen.getByText("Semantic consensus unavailable.")).toBeInTheDocument();expect(global.fetch).toHaveBeenCalledTimes(1);
 });
 test.each(["chat","debate"])("mode transition to %s while creating a session cannot launch a retired Debate intent",async(finalMode)=>{
  const create=deferred();mockList.mockResolvedValue([]);mockCreate.mockReturnValueOnce(create.promise);
  render(<AIChat windowId="chat-fixture"/>);await waitFor(()=>expect(screen.getByText("Ask me anything — I have context on your whole OS.")).toBeInTheDocument());enterDebate();await debateSend("Deferred ordinary fixture");expect(mockCreate).toHaveBeenCalledTimes(1);expect(mockStream).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTitle("Chat mode"));if(finalMode==="debate")enterDebate();
  await act(async()=>create.resolve(row("created")));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("created","fixture-A",expect.any(AbortSignal)));
  expect(input()).toHaveValue("Deferred ordinary fixture");expect(mockStream).not.toHaveBeenCalled();expect(global.fetch).not.toHaveBeenCalled();
 });
});

describe("selection-owned microphone intent",()=>{
 let originalSpeech,originalWebkit,instances;
 beforeEach(()=>{
  originalSpeech=window.SpeechRecognition;originalWebkit=window.webkitSpeechRecognition;instances=[];
  window.SpeechRecognition=class {
   constructor(){this.start=jest.fn();this.abort=jest.fn(()=>this.onend?.());this.stop=jest.fn(()=>this.onend?.());instances.push(this);}
  };
  window.webkitSpeechRecognition=undefined;
 });
 afterEach(()=>{window.SpeechRecognition=originalSpeech;window.webkitSpeechRecognition=originalWebkit;});
 const speechEvent=(text,isFinal=true)=>({resultIndex:0,results:[Object.assign([{confidence:1,transcript:text}],{isFinal})]});
 const activate=()=>fireEvent.click(screen.getByTitle("Speak to Cortex"));
 const stop=()=>fireEvent.click(screen.getByTitle("Stop recording"));
 const finishVoice=async(text)=>{
  activate();const r=instances[instances.length-1];
  act(()=>r.onresult(speechEvent(text)));await act(async()=>r.onend());
  await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));return r;
 };
 test("explicit Stop preserves spoken draft, ignores queued browser callbacks and never auto-sends",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);
  await renderChat();jest.useFakeTimers();activate();const r=instances[0],lateResult=r.onresult,lateEnd=r.onend;
  expect(r.start).toHaveBeenCalledTimes(1);act(()=>lateResult(speechEvent("Spoken ordinary fixture")));expect(input()).toHaveValue("Spoken ordinary fixture");
  stop();expect(r.abort).toHaveBeenCalledTimes(1);expect(input()).toHaveValue("Spoken ordinary fixture");
  await act(async()=>{lateResult(speechEvent("Late microphone text"));lateEnd();});expect(input()).toHaveValue("Spoken ordinary fixture");expect(mockStream).not.toHaveBeenCalled();
  await act(async()=>fireEvent.click(sendButton()));expect(mockStream.mock.calls[0][0].message).toBe("Spoken ordinary fixture");
  act(()=>mockStream.mock.calls[0][1]("Manual answer"));await act(async()=>response.resolve({}));
  await act(async()=>jest.advanceTimersByTime(600));expect(instances).toHaveLength(1);expect(screen.getByTitle("Speak to Cortex")).toBeInTheDocument();
 });
 test("old recognition cannot touch new session or account even when it returns A/B/A",async()=>{
  await renderChat();fireEvent.change(input(),{target:{value:"Typed base"}});activate();let r=instances[0],lateResult=r.onresult,lateEnd=r.onend;
  act(()=>lateResult(speechEvent("Earlier speech")));expect(input()).toHaveValue("Typed base Earlier speech");
  fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
  expect(r.abort).toHaveBeenCalledTimes(1);expect(input()).toHaveValue("Typed base");fireEvent.click(screen.getByText("alpha"));await waitFor(()=>expect(mockHistory.mock.calls.filter(c=>c[0]==="alpha")).toHaveLength(2));
  await act(async()=>{lateResult(speechEvent("Stale session speech"));lateEnd();});expect(input()).toHaveValue("Typed base");expect(mockStream).not.toHaveBeenCalled();
  fireEvent.change(input(),{target:{value:""}});activate();r=instances[1];lateResult=r.onresult;lateEnd=r.onend;
  act(()=>lateResult(speechEvent("Earlier account speech")));
  act(()=>{mockScope="fixture-B";window.dispatchEvent(new Event("omniverse:auth-changed"));});await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("alpha","fixture-B",expect.any(AbortSignal)));
  expect(r.abort).toHaveBeenCalledTimes(1);expect(input()).toHaveValue("");act(()=>{mockScope="fixture-A";window.dispatchEvent(new Event("omniverse:auth-changed"));});await waitFor(()=>expect(mockHistory.mock.calls.filter(c=>c[0]==="alpha"&&c[1]==="fixture-A")).toHaveLength(3));
  activate();const current=instances[2];await act(async()=>{lateResult(speechEvent("Stale account speech"));lateEnd();});expect(screen.getByTitle("Stop recording")).toBeInTheDocument();expect(input()).toHaveValue("");
  act(()=>current.onresult(speechEvent("Current speech")));expect(input()).toHaveValue("Current speech");stop();expect(mockStream).not.toHaveBeenCalled();
 });
 test("natural voice-only end submits once and resumes only the same explicit intent",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();jest.useFakeTimers();
  const r=await finishVoice("Natural ordinary fixture");expect(mockStream.mock.calls[0][0].session_id).toBe("alpha");expect(mockStream.mock.calls[0][0].message).toBe("Natural ordinary fixture");
  act(()=>mockStream.mock.calls[0][1]("Natural answer"));await act(async()=>response.resolve({}));expect(instances).toHaveLength(1);
  await act(async()=>jest.advanceTimersByTime(599));expect(instances).toHaveLength(1);
  await act(async()=>jest.advanceTimersByTime(1));expect(instances).toHaveLength(2);expect(instances[1].start).toHaveBeenCalledTimes(1);
  await act(async()=>r.onend?.());expect(mockStream).toHaveBeenCalledTimes(1);stop();await act(async()=>jest.advanceTimersByTime(600));expect(instances).toHaveLength(2);
 });
 test.each(["typing","session","mode","new-chat","unmount"])("pending voice resume is retired by %s",async(kind)=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);const view=await renderChat();jest.useFakeTimers();await finishVoice("Ordinary voice fixture");
  act(()=>mockStream.mock.calls[0][1]("Ordinary voice answer"));await act(async()=>response.resolve({}));expect(instances).toHaveLength(1);
  if(kind==="typing")fireEvent.change(input(),{target:{value:"New typed draft"}});
  if(kind==="session")fireEvent.click(screen.getByText("beta"));
  if(kind==="mode")fireEvent.click(screen.getByTitle("Debate mode"));
  if(kind==="new-chat"){const pending=deferred();mockCreate.mockReturnValueOnce(pending.promise);fireEvent.click(screen.getAllByRole("button",{name:"New Chat"})[0]);expect(mockCreate).toHaveBeenCalledTimes(1);}
  if(kind==="unmount")view.unmount();
  await act(async()=>jest.advanceTimersByTime(600));expect(instances).toHaveLength(1);expect(mockStream).toHaveBeenCalledTimes(1);
  if(kind==="typing")expect(input()).toHaveValue("New typed draft");
 });
 test("silent recognition and pre-existing typed draft never auto-submit",async()=>{
  await renderChat();activate();let r=instances[0];await act(async()=>r.onend());expect(mockStream).not.toHaveBeenCalled();
  fireEvent.change(input(),{target:{value:"Typed fixture"}});activate();r=instances[1];act(()=>r.onresult(speechEvent("Spoken fixture")));await act(async()=>r.onend());expect(input()).toHaveValue("Typed fixture Spoken fixture");expect(mockStream).not.toHaveBeenCalled();
 });
 test("empty or failed voice answer never starts microphone again",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();jest.useFakeTimers();await finishVoice("Empty answer fixture");
  await act(async()=>response.resolve({}));await act(async()=>jest.advanceTimersByTime(600));expect(instances).toHaveLength(1);expect(screen.getByTitle("Speak to Cortex")).toBeInTheDocument();
 });
});

describe("selection-owned auto-title lifecycle",()=>{
 const defaultRow=(id,source)=>({...row(id),title:"New Chat",...(source?{title_source:source}:{})});
 const titleReceipt=(id,title)=>({session_id:id,title,title_source:"auto",updated_at:"2026-01-01T11:00:00Z",applied:true});
 const initial=()=>mockList.mockResolvedValue([defaultRow("alpha"),row("beta")]);
 const finishTurn=async(text,response)=>{await send(text);const call=mockStream.mock.calls[mockStream.mock.calls.length-1];act(()=>call[1]("Ordinary synthetic answer"));await act(async()=>response.resolve({}));};
 const manualRename=async title=>{
  const rowLabel=screen.getAllByText("New Chat").find(el=>el.tagName==="DIV");
  fireEvent.contextMenu(rowLabel);fireEvent.click(screen.getByRole("button",{name:"Rename"}));
  const renameInput=screen.getByDisplayValue("New Chat");fireEvent.change(renameInput,{target:{value:title}});await act(async()=>fireEvent.keyDown(renameInput,{key:"Enter"}));
 };
 test("explicit rename before timer dispatch permanently retires the queued automatic title",async()=>{
  initial();const response=deferred(),next=deferred();mockStream.mockReturnValueOnce(response.promise).mockReturnValueOnce(next.promise);
  await renderChat();jest.useFakeTimers();await finishTurn("Ordinary title fixture",response);
  await act(async()=>jest.advanceTimersByTime(1199));expect(mockAutoTitle).not.toHaveBeenCalled();
  const manual={...row("alpha"),title:"Manual chosen title",title_source:"manual"};mockUpdate.mockResolvedValue(manual);mockList.mockResolvedValue([manual,row("beta")]);
  await manualRename("Manual chosen title");expect(mockUpdate).toHaveBeenCalledWith("alpha",{title:"Manual chosen title"},"fixture-A",expect.any(AbortSignal));expect(screen.getByText("Manual chosen title")).toBeInTheDocument();
  await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).not.toHaveBeenCalled();
  await finishTurn("Another ordinary fixture",next);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).not.toHaveBeenCalled();
 });
 test("manual rename during title request cancels its transport; late applied-shaped receipt cannot replace manual UI",async()=>{
  initial();const response=deferred(),pending=deferred();mockStream.mockReturnValueOnce(response.promise);mockAutoTitle.mockReturnValueOnce(pending.promise);
  await renderChat();jest.useFakeTimers();await finishTurn("Ordinary title fixture",response);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);const signal=mockAutoTitle.mock.calls[0][2];
  const manual={...row("alpha"),title:"Manual receipt wins",title_source:"manual"};mockUpdate.mockResolvedValue(manual);mockList.mockResolvedValue([manual,row("beta")]);await manualRename("Manual receipt wins");expect(signal.aborted).toBe(true);
  await act(async()=>pending.resolve(titleReceipt("alpha","Stale automatic title")));expect(screen.getByText("Manual receipt wins")).toBeInTheDocument();expect(screen.queryByText("Stale automatic title")).not.toBeInTheDocument();
 });
 test("skipped timer can reschedule on verified A/B/A, but actual dispatch remains once for that owner",async()=>{
  initial();const turns=Array.from({length:3},()=>deferred()),old=deferred();turns.forEach(t=>mockStream.mockReturnValueOnce(t.promise));mockAutoTitle.mockReturnValueOnce(old.promise);
  await renderChat();jest.useFakeTimers();await finishTurn("First ordinary fixture",turns[0]);
  fireEvent.click(screen.getByText("beta"));await act(async()=>{});fireEvent.click(screen.getAllByText("New Chat").find(el=>el.tagName==="DIV"));await act(async()=>{});
  await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).not.toHaveBeenCalled();
  await finishTurn("Second ordinary fixture",turns[1]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);const signal=mockAutoTitle.mock.calls[0][2];
  fireEvent.click(screen.getByText("beta"));await act(async()=>{});fireEvent.click(screen.getAllByText("New Chat").find(el=>el.tagName==="DIV"));await act(async()=>{});
  expect(signal.aborted).toBe(true);await act(async()=>old.resolve(titleReceipt("alpha","Old selection title")));expect(screen.queryByText("Old selection title")).not.toBeInTheDocument();
  await finishTurn("Third ordinary fixture",turns[2]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);
 });
 test("account A/B/A permits new owner but ignores old owner receipt even for identical canonical session",async()=>{
  initial();const turns=[deferred(),deferred()],old=deferred(),fresh=deferred();turns.forEach(t=>mockStream.mockReturnValueOnce(t.promise));mockAutoTitle.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise);
  await renderChat();jest.useFakeTimers();await finishTurn("Earlier account fixture",turns[0]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);const oldSignal=mockAutoTitle.mock.calls[0][2];
  await act(async()=>{mockScope="fixture-B";window.dispatchEvent(new Event("omniverse:auth-changed"));});expect(oldSignal.aborted).toBe(true);
  await act(async()=>{mockScope="fixture-A";window.dispatchEvent(new Event("omniverse:auth-changed"));});
  await finishTurn("Current account fixture",turns[1]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(2);
  await act(async()=>old.resolve(titleReceipt("alpha","Old account title")));expect(screen.queryByText("Old account title")).not.toBeInTheDocument();
  await act(async()=>fresh.resolve(titleReceipt("alpha","Confirmed current title")));expect(screen.getByText("Confirmed current title")).toBeInTheDocument();
 });
 test.each(["malformed","no-op","timeout","failure"])("%s receipt does not cause repeated actual dispatch on later exchanges",async(kind)=>{
  initial();const turns=[deferred(),deferred()],job=deferred();turns.forEach(t=>mockStream.mockReturnValueOnce(t.promise));mockAutoTitle.mockReturnValueOnce(job.promise);
  await renderChat();jest.useFakeTimers();await finishTurn("First ordinary fixture",turns[0]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);const signal=mockAutoTitle.mock.calls[0][2];
  if(kind==="malformed")await act(async()=>job.resolve({session_id:"alpha",title:"Unverified title"}));
  if(kind==="no-op")await act(async()=>job.resolve({session_id:"alpha",applied:false}));
  if(kind==="timeout"){await act(async()=>jest.advanceTimersByTime(30000));expect(signal.aborted).toBe(true);await act(async()=>job.resolve(titleReceipt("alpha","Late timed out title")));}
  if(kind==="failure")await act(async()=>job.reject(Error("fixture only")));
  expect(screen.queryByText(/Unverified title|Late timed out title/)).not.toBeInTheDocument();
  await finishTurn("Second ordinary fixture",turns[1]);await act(async()=>jest.advanceTimersByTime(1200));expect(mockAutoTitle).toHaveBeenCalledTimes(1);
 });
 test.each(["queued","in-flight"])("unmount retires %s auto-title job",async(kind)=>{
  initial();const response=deferred(),job=deferred();mockStream.mockReturnValueOnce(response.promise);mockAutoTitle.mockReturnValueOnce(job.promise);
  const view=await renderChat();jest.useFakeTimers();await finishTurn("Ordinary unmount fixture",response);
  if(kind==="in-flight")await act(async()=>jest.advanceTimersByTime(1200));const signal=mockAutoTitle.mock.calls[0]?.[2];view.unmount();
  if(signal)expect(signal.aborted).toBe(true);await act(async()=>{jest.advanceTimersByTime(1200);job.resolve(titleReceipt("alpha","Unmounted title"));});
  expect(mockAutoTitle).toHaveBeenCalledTimes(kind==="in-flight"?1:0);
 });
});

describe("conversation-owned message reveal",()=>{
 const assistant=(id,scope)=>({id:"fixture-same-row-id",session_id:id,role:"assistant",content:`${scope} ${id} visible answer`,created_at:"2026-01-01T10:00:00Z"});
 const message=(scope,id)=>screen.getByText(`${scope} ${id} visible answer`).closest(".cortex-msg-ai");
 beforeEach(()=>mockHistory.mockImplementation(async(id,scope)=>[assistant(id,scope)]));
 test("hover controls never leak to an identical row index on another conversation",async()=>{
  await renderChat();await waitFor(()=>expect(message("fixture-A","alpha")).toBeInTheDocument());
  fireEvent.mouseEnter(message("fixture-A","alpha"));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(message("fixture-A","beta")).toBeInTheDocument());
  expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
  fireEvent.mouseEnter(message("fixture-A","beta"));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  fireEvent.mouseLeave(message("fixture-A","beta"));expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
 });
 test("old touch reveal retires on account A/B/A; new touch still expires at 2.5 seconds",async()=>{
  const view=await renderChat();await waitFor(()=>expect(message("fixture-A","alpha")).toBeInTheDocument());
  jest.useFakeTimers();
  fireEvent.touchStart(message("fixture-A","alpha"));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  act(()=>jest.advanceTimersByTime(1000));
  await act(async()=>{mockScope="fixture-B";window.dispatchEvent(new Event("omniverse:auth-changed"));});
  await waitFor(()=>expect(message("fixture-B","alpha")).toBeInTheDocument());
  expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
  await act(async()=>{mockScope="fixture-A";window.dispatchEvent(new Event("omniverse:auth-changed"));});
  await waitFor(()=>expect(message("fixture-A","alpha")).toBeInTheDocument());
  expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
  fireEvent.touchStart(message("fixture-A","alpha"));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  act(()=>jest.advanceTimersByTime(2499));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  act(()=>jest.advanceTimersByTime(1));expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
  fireEvent.touchStart(message("fixture-A","alpha"));expect(screen.getByTitle("Regenerate response")).toBeInTheDocument();
  view.unmount();act(()=>jest.advanceTimersByTime(2500));expect(screen.queryByTitle("Regenerate response")).not.toBeInTheDocument();
 });
});

test("context source toggles display the actual Set state and existing next-reply payload",async()=>{
 const first=deferred(),second=deferred(),third=deferred();
 mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
 mockRelevant.mockResolvedValue([{id:"fixture-memory",category:"fixture",content:"Synthetic benign memory fact"}]);
 const previous=mockOS.windows;mockOS.windows=[{id:"chat-fixture",app:"Fixture Active"},{id:"fixture-other",app:"Fixture Other"}];
 try{
  await renderChat();
  const chips=()=>within(screen.getByTestId("context-chips"));
  const active=()=>chips().getByRole("button",{name:"Fixture Active"});
  const open=()=>chips().getByRole("button",{name:"+1 open"});
  const memory=()=>chips().getByRole("button",{name:"1 memory"});
  fireEvent.click(active());
  expect(active()).toHaveAttribute("aria-pressed","false");expect(open()).toHaveAttribute("aria-pressed","false");
  expect(active().style.textDecoration).toBe("line-through");expect(open().style.textDecoration).toBe("line-through");
  expect(active()).toHaveAttribute("title",expect.stringContaining("all workspace context"));expect(open()).toHaveAttribute("title",expect.stringContaining("click to include again"));
  await send("First ordinary context fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));
  let a=mockStream.mock.calls[0];expect(a[0].system).not.toContain("Synthetic context");expect(a[0].system).toContain("Synthetic benign memory fact");
  act(()=>a[1]("first response"));await act(async()=>first.resolve({}));
  expect(memory()).toHaveAttribute("aria-pressed","true");expect(screen.getByText((_,element)=>element.tagName==="SPAN"&&element.textContent.replace(/\s+/g," ").trim()==="1 relevant memory · enabled for next reply")).toBeInTheDocument();
  fireEvent.click(memory());expect(memory()).toHaveAttribute("aria-pressed","false");expect(memory().style.textDecoration).toBe("line-through");
  expect(screen.getByText((_,element)=>element.tagName==="SPAN"&&element.textContent.replace(/\s+/g," ").trim()==="1 relevant memory · excluded from next reply")).toBeInTheDocument();expect(active()).toHaveAttribute("aria-pressed","false");
  fireEvent.click(open());expect(active()).toHaveAttribute("aria-pressed","true");expect(open()).toHaveAttribute("aria-pressed","true");
  await send("Second ordinary context fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));
  a=mockStream.mock.calls[1];expect(a[0].system).toContain("Synthetic context");expect(a[0].system).not.toContain("Synthetic benign memory fact");
  act(()=>a[1]("second response"));await act(async()=>second.resolve({}));
  expect(memory()).toHaveAttribute("aria-pressed","false");expect(screen.getByText((_,element)=>element.tagName==="SPAN"&&element.textContent.replace(/\s+/g," ").trim()==="1 relevant memory · excluded from next reply")).toBeInTheDocument();
  fireEvent.click(memory());expect(memory()).toHaveAttribute("aria-pressed","true");expect(screen.getByText((_,element)=>element.tagName==="SPAN"&&element.textContent.replace(/\s+/g," ").trim()==="1 relevant memory · enabled for next reply")).toBeInTheDocument();
  await send("Third ordinary context fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(3));
  a=mockStream.mock.calls[2];expect(a[0].system).toContain("Synthetic context");expect(a[0].system).toContain("Synthetic benign memory fact");
  act(()=>a[1]("third response"));await act(async()=>third.resolve({}));
  expect(mockRelevant).toHaveBeenCalledTimes(3);expect(mockExecute).not.toHaveBeenCalled();expect(mockCommands).not.toHaveBeenCalled();
 } finally {mockOS.windows=previous;}
});

test("Clear Context keeps complete subsequent exchanges when an old empty response is retired",async()=>{
 const first=deferred(),second=deferred(),third=deferred();mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise);
 mockHistory.mockImplementation(async(id)=>[{id:"fixture-old-user",session_id:id,role:"user",content:"Old visible fixture question",created_at:"2026-01-01T10:00:00Z"},{id:"fixture-old-answer",session_id:id,role:"assistant",content:"Old visible fixture answer",created_at:"2026-01-01T10:00:01Z"}]);
 await renderChat();await waitFor(()=>expect(screen.getByText("Old visible fixture answer")).toBeInTheDocument());
 await send("Before clear pending fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const prior=mockStream.mock.calls[0];
 fireEvent.click(screen.getByTitle(/Clear context/));expect(screen.getByText("Old visible fixture answer")).toBeInTheDocument();
 await send("After clear new fixture question",true);await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));const after=mockStream.mock.calls[1];
 expect(prior[3].aborted).toBe(true);expect(after[0].history).toEqual([]);
 await act(async()=>first.resolve({}));act(()=>after[1]("After clear new fixture answer"));await act(async()=>second.resolve({}));
 expect(screen.getAllByText("After clear new fixture question").length).toBeGreaterThan(0);expect(screen.getAllByText("After clear new fixture answer").length).toBeGreaterThan(0);
 expect(screen.getByText("memory: 2 msgs in context")).toBeInTheDocument();
 await send("Next ordinary fixture",true);await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(3));const next=mockStream.mock.calls[2];
 expect(next[0].history).toEqual([{role:"user",content:"After clear new fixture question"},{role:"assistant",content:"After clear new fixture answer"}]);
 act(()=>next[1]("Next fixture answer"));await act(async()=>third.resolve({}));
});

test("Clear Context excludes an already-present stream row even when it later completes",async()=>{
 const first=deferred(),second=deferred();mockStream.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
 await renderChat();await send("Old in-flight fixture question");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const a=mockStream.mock.calls[0];
 act(()=>a[1]("Old partial fixture"));fireEvent.click(screen.getByTitle(/Clear context/));
 act(()=>a[1](" completed"));await act(async()=>first.resolve({}));
 expect(screen.getByText("Old partial fixture completed")).toBeInTheDocument();expect(screen.queryByTitle(/Clear context/)).not.toBeInTheDocument();
 await send("Fresh fixture question");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(2));const b=mockStream.mock.calls[1];expect(b[0].history).toEqual([]);
 act(()=>b[1]("Fresh fixture answer"));await act(async()=>second.resolve({}));expect(screen.getByText("memory: 2 msgs in context")).toBeInTheDocument();
});

test("Clear Context affects this selection only and keeps established remount behaviour",async()=>{
 mockHistory.mockImplementation(async(id,scope)=>[{id:"row-one",session_id:id,role:"user",content:`${scope} ${id} fixture question`,created_at:"2026-01-01T10:00:00Z"}]);
 const view=await renderChat();await waitFor(()=>expect(screen.getByText("memory: 1 msg in context")).toBeInTheDocument());
 fireEvent.click(screen.getByTitle(/Clear context/));expect(screen.queryByTitle(/Clear context/)).not.toBeInTheDocument();
 fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(screen.getByText("memory: 1 msg in context")).toBeInTheDocument());
 fireEvent.click(screen.getByText("alpha"));await waitFor(()=>expect(screen.getByText("memory: 1 msg in context")).toBeInTheDocument());
 fireEvent.click(screen.getByTitle(/Clear context/));expect(screen.queryByTitle(/Clear context/)).not.toBeInTheDocument();
 view.unmount();await renderChat();await waitFor(()=>expect(screen.getByText("memory: 1 msg in context")).toBeInTheDocument());
});

test("a queued mobile keyboard resize cannot scroll after composer blur",async()=>{
 const oldViewport=Object.getOwnPropertyDescriptor(window,"visualViewport"),oldTouch=Object.getOwnPropertyDescriptor(window,"ontouchstart");
 const viewport=new EventTarget();Object.defineProperty(window,"visualViewport",{configurable:true,value:viewport});Object.defineProperty(window,"ontouchstart",{configurable:true,value:null});
 let requested=null;const raf=jest.spyOn(window,"requestAnimationFrame"),caf=jest.spyOn(window,"cancelAnimationFrame");
 try{
  await renderChat();const container=screen.getByTestId("ai-chat-messages").querySelector(".overflow-y-auto");
  expect(container).toBeTruthy();Object.defineProperties(container,{scrollHeight:{configurable:true,value:700},clientHeight:{configurable:true,value:500},scrollTop:{configurable:true,writable:true,value:0}});const scroll=jest.fn();container.scrollTo=scroll;
  fireEvent.focus(input());raf.mockImplementationOnce(fn=>{requested=fn;return 424242;});viewport.dispatchEvent(new Event("resize"));expect(requested).toEqual(expect.any(Function));
  fireEvent.blur(input());act(()=>requested(0));
  expect(scroll).not.toHaveBeenCalled();expect(caf).toHaveBeenCalledWith(424242);
 }finally{raf.mockRestore();caf.mockRestore();if(oldViewport)Object.defineProperty(window,"visualViewport",oldViewport);else delete window.visualViewport;if(oldTouch)Object.defineProperty(window,"ontouchstart",oldTouch);else delete window.ontouchstart;}
});

test("focused viewport scroll uses only newest live frame and keeps distance threshold",async()=>{
 const oldViewport=Object.getOwnPropertyDescriptor(window,"visualViewport"),oldTouch=Object.getOwnPropertyDescriptor(window,"ontouchstart");
 const viewport=new EventTarget();Object.defineProperty(window,"visualViewport",{configurable:true,value:viewport});Object.defineProperty(window,"ontouchstart",{configurable:true,value:null});
 const raf=jest.spyOn(window,"requestAnimationFrame"),caf=jest.spyOn(window,"cancelAnimationFrame");let serial=424250;
 const queue=()=>{let cb;const id=++serial;raf.mockImplementationOnce(fn=>{cb=fn;return id;});viewport.dispatchEvent(new Event("resize"));expect(cb).toEqual(expect.any(Function));return {cb,id};};
 try{
  const view=await renderChat();const container=screen.getByTestId("ai-chat-messages").querySelector(".overflow-y-auto");
  Object.defineProperties(container,{scrollHeight:{configurable:true,writable:true,value:700},clientHeight:{configurable:true,value:500},scrollTop:{configurable:true,writable:true,value:0}});const scroll=jest.fn();container.scrollTo=scroll;
  fireEvent.focus(input());const a=queue();fireEvent.blur(input());fireEvent.focus(input());const b=queue();
  act(()=>a.cb(0));expect(scroll).not.toHaveBeenCalled();expect(caf).toHaveBeenCalledWith(a.id);
  const c=queue();expect(caf).toHaveBeenCalledWith(b.id);act(()=>b.cb(0));expect(scroll).not.toHaveBeenCalled();
  act(()=>c.cb(0));expect(scroll).toHaveBeenCalledTimes(1);expect(scroll).toHaveBeenLastCalledWith({top:700,behavior:"smooth"});
  container.scrollHeight=900;const far=queue();act(()=>far.cb(0));expect(scroll).toHaveBeenCalledTimes(1);
  const last=queue();view.unmount();expect(caf).toHaveBeenCalledWith(last.id);act(()=>last.cb(0));expect(scroll).toHaveBeenCalledTimes(1);
 }finally{raf.mockRestore();caf.mockRestore();if(oldViewport)Object.defineProperty(window,"visualViewport",oldViewport);else delete window.visualViewport;if(oldTouch)Object.defineProperty(window,"ontouchstart",oldTouch);else delete window.ontouchstart;}
});

describe("normal tail visual scroll intent",()=>{
 const scrollPort=()=>screen.getByTestId("ai-chat-messages").querySelector(".overflow-y-auto");
 const geometry=(el,height=700,top=300)=>{Object.defineProperties(el,{scrollHeight:{configurable:true,writable:true,value:height},clientHeight:{configurable:true,value:400},scrollTop:{configurable:true,writable:true,value:top}});const scroll=jest.fn();el.scrollTo=scroll;return scroll;};
 test("normal tail follows a large appended response when already at latest",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();await send("Large answer fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const call=mockStream.mock.calls[0];
  const port=scrollPort(),scroll=geometry(port);fireEvent.scroll(port);expect(screen.queryByTitle("Jump to latest message")).not.toBeInTheDocument();
  port.scrollHeight=1200;act(()=>call[1]("Large benign synthetic response"));
  expect(scroll).toHaveBeenCalledWith({top:1200,behavior:"smooth"});act(()=>call[1](" added text"));await act(async()=>response.resolve({}));
 });
 test("normal tail respects a deliberate scroll-up at a gap of 150 pixels",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();await send("Manual scroll fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const call=mockStream.mock.calls[0];
  const port=scrollPort(),scroll=geometry(port,700,150);fireEvent.scroll(port);expect(screen.getByTitle("Jump to latest message")).toBeInTheDocument();
  port.scrollHeight=710;act(()=>call[1]("Small benign response"));expect(scroll).not.toHaveBeenCalled();expect(screen.getByTitle("Jump to latest message")).toBeInTheDocument();
  await act(async()=>response.resolve({}));
 });
 test("normal tail preserves smooth progress, stops on upward gesture and resumes on explicit jump",async()=>{
  const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();await send("Tail progress fixture");await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const call=mockStream.mock.calls[0];const port=scrollPort(),scroll=geometry(port);
  fireEvent.scroll(port);port.scrollHeight=1200;act(()=>call[1]("First mock chunk"));expect(scroll).toHaveBeenLastCalledWith({top:1200,behavior:"smooth"});
  // Synthetic smooth animation moves toward bottom, still far from latest.
  port.scrollTop=420;fireEvent.scroll(port);expect(screen.queryByTitle("Jump to latest message")).not.toBeInTheDocument();scroll.mockClear();
  port.scrollHeight=1400;act(()=>call[1](" second mock chunk"));expect(scroll).toHaveBeenLastCalledWith({top:1400,behavior:"smooth"});
  // Upward gesture arrives while that scroll is in progress, then real backward motion.
  fireEvent.wheel(port,{deltaY:-100});port.scrollTop=320;fireEvent.scroll(port);expect(screen.getByTitle("Jump to latest message")).toBeInTheDocument();scroll.mockClear();
  port.scrollHeight=1450;act(()=>call[1](" third mock chunk"));expect(scroll).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTitle("Jump to latest message"));expect(scroll).toHaveBeenLastCalledWith({top:1450,behavior:"smooth"});scroll.mockClear();
  port.scrollTop=500;fireEvent.scroll(port);port.scrollHeight=1580;act(()=>call[1](" fourth mock chunk"));expect(scroll).toHaveBeenLastCalledWith({top:1580,behavior:"smooth"});
  await act(async()=>response.resolve({}));
 });
 test("normal tail resets visual intent on verified selection change",async()=>{
  await renderChat();const port=scrollPort(),scroll=geometry(port,700,100);fireEvent.scroll(port);expect(screen.getByTitle("Jump to latest message")).toBeInTheDocument();
  port.scrollHeight=1500;fireEvent.click(screen.getByText("beta"));await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
  expect(scroll).toHaveBeenCalledWith({top:1500,behavior:"smooth"});expect(screen.queryByTitle("Jump to latest message")).not.toBeInTheDocument();
 });
});

test.each([{isComposing:true,keyCode:13},{isComposing:false,keyCode:229}])("composer Enter during IME confirmation retains draft instead of sending (%o)",async(event)=>{
 const response=deferred();mockStream.mockReturnValueOnce(response.promise);await renderChat();
 fireEvent.change(input(),{target:{value:"Synthetic multilingual draft"}});
 const confirmation=new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key:"Enter",...event});
 await act(async()=>{fireEvent(input(),confirmation);});
 expect(confirmation.defaultPrevented).toBe(false);
 expect(mockStream).not.toHaveBeenCalled();expect(input()).toHaveValue("Synthetic multilingual draft");
 fireEvent.keyDown(input(),{key:"Enter",shiftKey:true});expect(mockStream).not.toHaveBeenCalled();
 fireEvent.change(input(),{target:{value:"Final confirmed draft"}});
 const submit=new KeyboardEvent("keydown",{bubbles:true,cancelable:true,key:"Enter",keyCode:13,isComposing:false});
 await act(async()=>{fireEvent(input(),submit);});
 expect(submit.defaultPrevented).toBe(true);
 await waitFor(()=>expect(mockStream).toHaveBeenCalledTimes(1));const a=mockStream.mock.calls[0];expect(a[0].message).toBe("Final confirmed draft");
 act(()=>a[1]("Synthetic response"));await act(async()=>response.resolve({}));
});

test("ordinary conversation rows expose keyboard selection and discoverable options",async()=>{
 await renderChat();const alpha=screen.getByRole("button",{name:"alpha"}),beta=screen.getByRole("button",{name:"beta"});
 expect(alpha).toHaveAttribute("aria-current","true");expect(beta).not.toHaveAttribute("aria-current");expect(beta).toHaveAttribute("tabindex","0");
 act(()=>beta.focus());expect(beta).toHaveFocus();const enter=new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true});await act(async()=>fireEvent(beta,enter));
 expect(enter.defaultPrevented).toBe(true);await waitFor(()=>expect(mockHistory).toHaveBeenCalledWith("beta","fixture-A",expect.any(AbortSignal)));
 expect(screen.getByRole("button",{name:"beta"})).toHaveAttribute("aria-current","true");
 const options=screen.getByRole("button",{name:"Conversation options for alpha"});expect(options).toHaveAttribute("aria-expanded","false");act(()=>options.focus());expect(options).toHaveFocus();expect(options).toHaveStyle({opacity:"1"});expect(options.style.outline).toContain("2px");
 fireEvent.click(options);expect(options).toHaveAttribute("aria-expanded","true");expect(screen.getByRole("button",{name:"Rename"})).toBeInTheDocument();expect(screen.getByRole("button",{name:"beta"})).toHaveAttribute("aria-current","true");
 const currentAlpha=screen.getByRole("button",{name:"alpha"});act(()=>currentAlpha.focus());const space=new KeyboardEvent("keydown",{key:" ",bubbles:true,cancelable:true});await act(async()=>fireEvent(currentAlpha,space));
 expect(space.defaultPrevented).toBe(true);await waitFor(()=>expect(mockHistory.mock.calls.filter(c=>c[0]==="alpha")).toHaveLength(2));expect(screen.getByRole("button",{name:"alpha"})).toHaveAttribute("aria-current","true");
 expect(mockUpdate).not.toHaveBeenCalled();expect(mockStream).not.toHaveBeenCalled();
});

test.each(["false","throw"])("copy fallback failure is not reported as Copied and leaves no temporary textarea (%s)",async(kind)=>{
 const oldClip=Object.getOwnPropertyDescriptor(navigator,"clipboard"),oldExec=Object.getOwnPropertyDescriptor(document,"execCommand");
 const writeText=jest.fn().mockRejectedValue(new Error("synthetic clipboard rejection")),legacy=jest.fn(()=>{if(kind==="throw")throw Error("synthetic legacy failure");return false;});
 Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});Object.defineProperty(document,"execCommand",{configurable:true,value:legacy});
 try{
  mockHistory.mockImplementation(async(id)=>[{id:"copy-fixture",session_id:id,role:"assistant",content:"Synthetic answer to copy",created_at:"2026-01-01T10:00:00Z"}]);
  await renderChat();const msg=await screen.findByText("Synthetic answer to copy");fireEvent.mouseEnter(msg.closest(".cortex-msg-ai"));
  const before=document.body.querySelectorAll("textarea").length;
  await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Copy message"})));
  expect(writeText).toHaveBeenCalledWith("Synthetic answer to copy");expect(legacy).toHaveBeenCalledWith("copy");
  expect(screen.queryByText("Copied")).not.toBeInTheDocument();expect(mockToast).toHaveBeenCalledWith("Copy failed");
  expect(document.body.querySelectorAll("textarea")).toHaveLength(before);expect(mockStream).not.toHaveBeenCalled();
 }finally{document.body.querySelectorAll('textarea[style*="opacity: 0"]').forEach(el=>el.remove());if(oldClip)Object.defineProperty(navigator,"clipboard",oldClip);else delete navigator.clipboard;if(oldExec)Object.defineProperty(document,"execCommand",oldExec);else delete document.execCommand;}
});

test.each(["native","legacy","missing-success","missing-false"])("copy reports verified success and expires at two seconds (%s)",async(kind)=>{
 const oldClip=Object.getOwnPropertyDescriptor(navigator,"clipboard"),oldExec=Object.getOwnPropertyDescriptor(document,"execCommand");
 const writeText=kind==="native"?jest.fn().mockResolvedValue():jest.fn().mockRejectedValue(Error("synthetic refusal"));const legacy=jest.fn(()=>kind!=="missing-false");
 Object.defineProperty(navigator,"clipboard",{configurable:true,value:kind.startsWith("missing")?undefined:{writeText}});Object.defineProperty(document,"execCommand",{configurable:true,value:legacy});
 try{
  mockHistory.mockImplementation(async(id)=>[{id:"copy-fixture",session_id:id,role:"assistant",content:"Synthetic answer to copy",created_at:"2026-01-01T10:00:00Z"}]);
  await renderChat();const msg=await screen.findByText("Synthetic answer to copy");fireEvent.mouseEnter(msg.closest(".cortex-msg-ai"));jest.useFakeTimers();
  const before=document.body.querySelectorAll("textarea").length;await act(async()=>fireEvent.click(screen.getByRole("button",{name:"Copy message"})));
  expect(writeText).toHaveBeenCalledTimes(kind.startsWith("missing")?0:1);expect(legacy).toHaveBeenCalledTimes(kind==="native"?0:1);expect(document.body.querySelectorAll("textarea")).toHaveLength(before);
  if(kind==="missing-false"){expect(mockToast).toHaveBeenCalledWith("Copy failed");expect(screen.queryByText("Copied")).not.toBeInTheDocument();}
  else{expect(mockToast).not.toHaveBeenCalled();expect(screen.getByText("Copied")).toBeInTheDocument();act(()=>jest.advanceTimersByTime(1999));expect(screen.getByText("Copied")).toBeInTheDocument();act(()=>jest.advanceTimersByTime(1));expect(screen.queryByText("Copied")).not.toBeInTheDocument();}
  expect(mockStream).not.toHaveBeenCalled();
 }finally{if(oldClip)Object.defineProperty(navigator,"clipboard",oldClip);else delete navigator.clipboard;if(oldExec)Object.defineProperty(document,"execCommand",oldExec);else delete document.execCommand;}
});

test("copy superseded or unmounted click never starts stale legacy fallback",async()=>{
 const oldClip=Object.getOwnPropertyDescriptor(navigator,"clipboard"),oldExec=Object.getOwnPropertyDescriptor(document,"execCommand");const old=deferred(),fresh=deferred(),unmounted=deferred();
 const writeText=jest.fn().mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise).mockReturnValueOnce(unmounted.promise);const legacy=jest.fn(()=>true);
 Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText}});Object.defineProperty(document,"execCommand",{configurable:true,value:legacy});
 try{
  mockHistory.mockImplementation(async(id)=>[{id:"copy-fixture",session_id:id,role:"assistant",content:"Synthetic answer to copy",created_at:"2026-01-01T10:00:00Z"}]);
  await renderChat();const row=(await screen.findByText("Synthetic answer to copy")).closest(".cortex-msg-ai");fireEvent.mouseEnter(row);
  const click=()=>fireEvent.click(screen.getByRole("button",{name:"Copy message"}));click();click();expect(writeText).toHaveBeenCalledTimes(2);
  await act(async()=>fresh.resolve());expect(screen.getByText("Copied")).toBeInTheDocument();
  await act(async()=>old.reject(Error("stale refusal")));expect(legacy).not.toHaveBeenCalled();expect(screen.getByText("Copied")).toBeInTheDocument();
  click();expect(writeText).toHaveBeenCalledTimes(3);fireEvent.mouseLeave(row);expect(screen.queryByRole("button",{name:"Copy message"})).not.toBeInTheDocument();
  await act(async()=>unmounted.reject(Error("unmounted refusal")));expect(legacy).not.toHaveBeenCalled();expect(mockToast).not.toHaveBeenCalled();expect(mockStream).not.toHaveBeenCalled();
 }finally{if(oldClip)Object.defineProperty(navigator,"clipboard",oldClip);else delete navigator.clipboard;if(oldExec)Object.defineProperty(document,"execCommand",oldExec);else delete document.execCommand;}
});
