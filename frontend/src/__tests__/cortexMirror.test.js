import {
  getMirrorHistoricalTimeline, getMirrorPresentAnalysis, getMirrorFutureTrajectories,
  getDigitalTwinSystemPrompt, getAggregatedUserData, loadMirrorEvidence, getTaskStatistics,
  getParallelLifeSimulator, getPersonalCounterfactualMemory, getSelfContradictionEngine,
  getPersonalCausalUniverse, getCognitiveShadow, getDecisionTimeTravel, getPersonalRedTeam,
  getIdentityDriftEngine, getForgottenIntelligenceEngine, getImpossibleQuestionEngine,
  runLiveMirrorSimulation, runMirrorFollowup,
} from "../lib/cortexMirrorEngine";
import { getApp } from "../lib/apps";
import { crud, memoryApi, cognitiveApi } from "../lib/api";

jest.mock("../lib/api", () => ({
  ...jest.requireActual("../lib/api"),
  crud: jest.fn(), memoryApi: { list: jest.fn() },
  cognitiveApi: { simulateMirror: jest.fn(), toolFollowup: jest.fn() },
}));

const fixture = {
  tasks:[
    {id:"1",title:"Print interview CV",status:"done",created_at:"2026-12-28T08:00:00Z"},
    {id:"2",title:"Review cafe stock",status:"done",completed:false,created_at:"2026-12-29T08:00:00Z"},
    {id:"3",title:"Book bike service",status:"todo",completed:true},
  ],
  memories:[{id:"m",title:"Preferred weekend route",created_at:"2026-01-10T08:00:00Z",content:"PRIVATE BODY",embedding:[5,6]}],
  notes:[{id:"n",title:"Electrician product shortlist",updated_at:"2026-03-04T08:00:00Z",content:"PRIVATE NOTE"}],
};

beforeEach(() => {
  jest.clearAllMocks();
  memoryApi.list.mockResolvedValue(fixture.memories);
  crud.mockImplementation(resource => ({list:jest.fn().mockResolvedValue(fixture[resource])}));
});

test("uses canonical authenticated data sources once each, not unscoped legacy storage", async () => {
  localStorage.setItem("omniverse_tasks", JSON.stringify([{title:"Stale unrelated task",completed:true}]));
  const data = await loadMirrorEvidence();
  expect(memoryApi.list).toHaveBeenCalledTimes(1);
  expect(crud.mock.calls).toEqual([["tasks"],["notes"]]);
  expect(data.tasks).toEqual(fixture.tasks);
  expect(data.sources).toEqual({memories:"loaded",tasks:"loaded",notes:"loaded"});
  localStorage.clear();
});
test("distinguishes rejected, malformed and empty sources", async () => {
  memoryApi.list.mockRejectedValueOnce(new Error("offline"));
  crud.mockImplementation(resource => ({list:jest.fn().mockResolvedValue(resource === "tasks" ? null : [])}));
  const data = await loadMirrorEvidence();
  expect(data.sources).toEqual({memories:"unavailable",tasks:"unavailable",notes:"loaded"});
  expect(getSelfContradictionEngine(data).receipt.actualBehavior).toContain("not available");
  expect(getIdentityDriftEngine(data).profileBreakdown.every(row => row.level === null)).toBe(true);
});
test("reports source limit rather than implying complete account history", async () => {
  memoryApi.list.mockResolvedValueOnce(Array.from({length:500},(_,i)=>({id:String(i),title:"Record "+i})));
  const d = await loadMirrorEvidence();
  expect(d.sources.memories).toBe("up to 500 records");
  expect(getImpossibleQuestionEngine(d).signatureAnswer.synthesis).toContain("limit reached");
});
test("2 done from 3 tasks is 67%, not invented spending time or false completions", () => {
  expect(getTaskStatistics(fixture)).toMatchObject({total:3,completed:2,pending:1,unknown:0,percent:67});
  const receipt = getSelfContradictionEngine(fixture).receipt;
  expect(receipt.actualBehavior).toContain("2 of 3 listed tasks marked done (67%)");
  expect(receipt.evidenceReceipts).toHaveLength(4);
  expect(getSelfContradictionEngine(fixture).detected).toBe(false);
  expect(getMirrorPresentAnalysis(fixture).priorityDriftScore).toBeNull();
});
test("handles explicit legacy completed status, malformed entries and unknown states", () => {
  expect(getTaskStatistics({tasks:[null,"junk",[],{completed:true},{completed:false},{status:"surprise",completed:true}]}))
    .toMatchObject({total:3,completed:1,pending:1,unknown:1,percent:null});
  expect(getAggregatedUserData({tasks:{}}).tasks).toEqual([]);
  expect(getTaskStatistics({tasks:[]}).percent).toBeNull();
});
test("cold start all ten feature cards remain truthful and do not manufacture historical data", () => {
  const blank = {memories:[],tasks:[],notes:[]};
  expect(getParallelLifeSimulator("Build a greenhouse",blank).simulatedBranch).toMatchObject({title:"Branch: Build a greenhouse",projectedProbability:null,day90Outcome:null});
  expect(getPersonalCounterfactualMemory(blank).pivotalNode.causalChain).toHaveLength(4);
  expect(getPersonalCounterfactualMemory(blank).pivotalNode.dateStr).toBe("Not established");
  expect(getSelfContradictionEngine(blank).detected).toBe(false);
  expect(getPersonalCausalUniverse(blank).causalNodes).toEqual([]);
  expect(getCognitiveShadow(blank).historicalOccurrences).toBeNull();
  expect(getDecisionTimeTravel(blank).pastYou.era).toContain("date unavailable");
  expect(getPersonalRedTeam(blank).historicalBias).toContain("Not established");
  expect(getIdentityDriftEngine(blank).profileBreakdown.every(r=>r.level === null)).toBe(true);
  expect(getForgottenIntelligenceEngine(blank).discoveredItems).toEqual([]);
  expect(getImpossibleQuestionEngine(blank).signatureAnswer.synthesis).toContain("Not enough data");
  expect(getMirrorHistoricalTimeline(blank).eras).toEqual([]);
  expect(getMirrorFutureTrajectories(blank).every(t=>t.probability===null && t.projectedLaunchDate===null)).toBe(true);
});
test("uses actual titles, dates, no invented completion dates or causal relationships", () => {
  const d = getMirrorHistoricalTimeline(fixture);
  expect(d.timeline).toHaveLength(5);
  expect(d.timeline.map(x=>x.title)).toEqual(["Review cafe stock","Print interview CV","Electrician product shortlist","Preferred weekend route","Book bike service"]);
  expect(d.timeline.filter(x=>x.source==="task_completion")).toHaveLength(0);
  expect(d.timeline.at(-1).dateStr).toBe("Date not recorded");
  expect(d.eras.map(e=>e.dateRange)).toEqual(["2026-12","2026-03","2026-01","Undated"]);
  expect(getPersonalCausalUniverse(fixture).causalNodes.map(x=>x.title)).toContain("Book bike service");
  expect(getPersonalCausalUniverse(fixture).backwardTrace).toContain("not verified causal links");
  expect(getForgottenIntelligenceEngine(fixture).discoveredItems.map(x=>x.title)).toEqual(["Preferred weekend route","Electrician product shortlist"]);
  expect(getForgottenIntelligenceEngine(fixture).discoveredItems.every(x=>x.relevance==="Relevance not assessed")).toBe(true);
  expect(getIdentityDriftEngine(fixture).profileBreakdown.map(x=>x.level)).toEqual([20,60,20]);
});
test("genuine completion date is not confused with task creation", () => {
  const timeline = getMirrorHistoricalTimeline({tasks:[{id:"a",title:"Travel plan",status:"done",created_at:"2026-12-20",completed_at:"2026-12-24"}]}).timeline;
  expect(timeline.map(x=>x.source)).toEqual(["task_completion","task_creation"]);
  expect(timeline.map(x=>x.timestamp)).toEqual([Date.parse("2026-12-24"),Date.parse("2026-12-20")]);
});
test("three-way twin is explicitly role-play and only record titles go to context", () => {
  const prompt = getDigitalTwinSystemPrompt("3way","traj-peak",fixture);
  expect(prompt).toContain("three explicitly hypothetical Past, Present and Future");
  expect(prompt).toContain("Print interview CV");
  expect(prompt).not.toContain("PRIVATE");
  expect(prompt).not.toContain("embedding");
});
test("custom scenario is passed verbatim, probabilities stripped, only record counts sent", async () => {
  cognitiveApi.simulateMirror.mockResolvedValueOnce({source:"provider",day30Outcome:"If permits arrive, site survey.",day90Outcome:"If funds arrive, install shelves.",confidence:"99%",projectedProbability:"88%"});
  const result = await runLiveMirrorSimulation("Open a library in May","future",["Lease approved"],fixture);
  expect(result).toMatchObject({scenario:"Open a library in May",source:"provider",confidence:null,projectedProbability:null});
  const payload = cognitiveApi.simulateMirror.mock.calls[0][0];
  expect(payload.context.counts).toEqual({memories:1,tasks:3,notes:1});
  expect(payload.context.taskStatus.percent).toBe(67);
  expect(JSON.stringify(payload)).not.toMatch(/PRIVATE|embedding|Print interview CV/);
});
test.each([
  [{day30Outcome:"Old backend generic answer",confidence:"82%"},"unavailable"],
  [{source:"provider",day30Outcome:"One conditional result"},"partial"],
  [{source:"partial",day90Outcome:123},"unavailable"],
  [null,"unavailable"],
])("scenario marks unverified and partial provider payloads (%p)", async (response,source) => {
  cognitiveApi.simulateMirror.mockResolvedValueOnce(response);
  expect((await runLiveMirrorSimulation("Bike repair","future",[],fixture)).source).toBe(source);
});
test("provider failure yields unavailable, not a fabricated prediction", async () => {
  cognitiveApi.simulateMirror.mockRejectedValueOnce(new Error("unavailable"));
  expect(await runLiveMirrorSimulation("Weekend excursion","future",[],fixture)).toMatchObject({source:"unavailable",day30Outcome:null});
});
test.each([
  ["data: Consider a slower\n\ndata:  schedule.\n\ndata: [DONE]\n\n","Consider a slower schedule."],
  ["data: Partial\n\ndata: [error:500]\n\ndata: [DONE]\n\n",null],
  ["data: Partial only\n\n",null],
  ["data: [DONE]\n\n",null],
])("decodes the actual follow-up SSE shape, never pretends a failed stream worked", async (raw, expected) => {
  cognitiveApi.toolFollowup.mockResolvedValueOnce(raw);
  expect(await runMirrorFollowup({message:"Reflect"})).toBe(expected);
});
test("apps registry includes mirror app", () => {
  expect(getApp("mirror").name).toBe("Omniverse Mirror");
});
