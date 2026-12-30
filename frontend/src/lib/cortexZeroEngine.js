/* Omniverse Zero: specialist modes and truthful, scenario-bound fallbacks. */
const text = (value, max = 800) => typeof value === "string" ? value.trim().slice(0, max) : "";
const excerpt = value => text(value, 180) || "No scenario provided";
const list = value => Array.isArray(value) ? value.map(x => text(x)).filter(Boolean).slice(0, 12) : [];
const rows = (value, fields, max = 8) => Array.isArray(value) ? value.filter(x => x && typeof x === "object")
  .map(x => Object.fromEntries(fields.map(k => [k, text(x[k])]))).filter(x => fields.every(k => x[k])).slice(0, max) : [];
export const ZERO_MODES = ["zero", "warroom", "collider", "missing", "timemachine", "dontsolve", "branches", "finalboss", "synthesis", "verdict"];

export function zeroModeInput(mode, input, itemA = "", itemB = "") {
  const a = text(itemA, 1000), b = text(itemB, 1000), problem = text(input, 5000);
  if (mode === "collider") return a && b ? { problem: problem || "Compare the two supplied concepts", items:[a,b] } : null;
  return problem ? { problem, items: [] } : null;
}

function usable(data, mode) {
  if (!data || typeof data !== "object" || data.analysisStatus === "unavailable" || data.mode && data.mode !== mode) return null;
  if (mode !== "zero" && data.mode !== mode) return null;
  // Old server's generic fallback is known, not evidence of real analysis.
  if (data.recommended_path === "Focus 100% on the single highest-impact workflow and freeze secondary expansion until validation.") return null;
  return data;
}
export function zeroAnalysisLabel(data, mode) {
  if (!data) return "NOT ANALYSED · PRESS ENTER OMNIVERSE";
  const d = usable(data, mode);
  if (!d) return "ANALYSIS UNAVAILABLE · GUIDED QUESTIONS ONLY";
  return d.analysisStatus === "provider" ? "AI ANALYSIS · NOT INDEPENDENTLY VERIFIED" : "PARTIAL ANALYSIS · UNVERIFIED RESPONSE";
}
export function processOmniverseZero(input = "", data = null) {
  const s = text(input,5000), d = usable(data,"zero");
  return {input:s,wordCount:s ? s.split(/\s+/).length : 0,
    map: {
      facts: list(d?.facts).length ? list(d.facts) : [`User statement: ${excerpt(s)}`],
      assumptions: list(d?.assumptions).length ? list(d.assumptions) : ["No assumptions have been validated. Which are essential?"],
      unknowns: list(d?.unknowns).length ? list(d.unknowns) : ["What missing evidence would change the conclusion?"],
      options: list(d?.next_actions), risks:list(d?.failure_modes), opportunities:list(d?.tradeoffs),
    },
    killerOutput: {
      statedProblem:text(d?.statedProblem) || excerpt(s),
      realProblem:text(d?.realProblem) || "No analysed root cause is available. Submit the specific scenario before drawing a conclusion.",
    },
    recommendedPath:text(d?.recommended_path),
    solutionPaths:rows(d?.solution_paths,["title","rationale"]),
    nextActions:list(d?.next_actions),
  };
}
const ROLES = [
 ["The Builder","#39FF14","fa-hammer","What action is feasible with the supplied constraints?"],
 ["The Destroyer","#FF003C","fa-skull","What could invalidate the proposed plan?"],
 ["The Strategist","#00F0FF","fa-chess","Which option best serves the stated goal?"],
 ["The Unknown Hunter","#A855F7","fa-eye","What evidence is missing?"],
 ["The Opportunity Hunter","#F59E0B","fa-lightbulb","Which test might reveal a better option?"],
];
export function runAIWarRoomPanel(input = "", data = null) {
  const d = usable(data,"warroom"), r = rows(d?.panel,["role","statement"]);
  return {panel:ROLES.map(([role,color,icon,question])=>({role,color,icon,statement:r.find(row=>row.role===role)?.statement || question})),
    debate:rows(d?.debate,["agent","text"]),
    thingEveryoneMissed:text(d?.thingEveryoneMissed) || `No specialist finding yet for “${excerpt(input)}”. Submit this mode to analyse it.`};
}
export function collidePossibilities(itemA = "", itemB = "", data = null) {
  const d=usable(data,"collider"), connections=rows(d?.connections,["title","desc"]);
  const top=d?.topConnection;
  return {itemA,itemB,connections,topConnection:{title:text(top?.title)||"No connection established",
    desc:text(top?.desc)||`Submit both concepts, “${excerpt(itemA)}” and “${excerpt(itemB)}”, to investigate a plausible, testable relationship.`,
    rating:"Not quantified"}};
}
export function getWhatAmIMissing(input = "", data = null) {
  const d=usable(data,"missing"), blindSpots=rows(d?.blindSpots,["title","desc"]);
  return {blindSpots:blindSpots.length?blindSpots:[{title:"Evidence to establish",desc:"Which assumption, counterexample or unintended consequence needs verification?"}],
    theMissedQuestion:text(d?.theMissedQuestion)||`What fact would change your decision about “${excerpt(input)}”?`};
}
export function getProblemTimeMachine(input = "", data = null) {
  const d=usable(data,"timemachine"), timeline=rows(d?.timeline,["phase","detail","impact"]);
  return {timeline:timeline.length?timeline:[{phase:"Timeline not reconstructed",detail:`For “${excerpt(input)}”, provide dated events or decisions before inferring causes.`,impact:"Unassessed"}]};
}
export function getDontSolveItYetEngine(input = "", data = null) {
  const d=usable(data,"dontsolve");
  const counts=[list(d?.known).length,list(d?.assumptions).length,list(d?.unknowns).length],total=counts.reduce((a,b)=>a+b,0);
  // Percentage shares are counts of supplied classified items, not confidence
  // or a measurement of all possible information. No items means unknown.
  const raw=total?counts.map(n=>n*100/total):[];
  const proportions=total?raw.map(Math.floor):[null,null,null];
  if(total){
    const order=[0,1,2].sort((a,b)=>(raw[b]-proportions[b])-(raw[a]-proportions[a]));
    const remainder=100-proportions.reduce((a,b)=>a+b,0);
    for(let i=0;i<remainder;i++) proportions[order[i]]++;
  }
  const unknown=proportions[2];
  return {knownPercent:proportions[0],assumptionsPercent:proportions[1],unknownsPercent:unknown,
    warning:text(d?.warning)||"DON'T SOLVE THIS YET: information completeness has not been assessed.",
    questionThatChangesEverything:text(d?.questionThatChangesEverything)||`What is the most decision-relevant unknown in “${excerpt(input)}”?`};
}
export function getOmniverseBranches(pathA="Option A",pathB="Option B",data=null) {
  const d=usable(data,"branches");
  const path=(row,name)=>({name:text(row?.name,120)||text(name,120),bestCase:text(row?.bestCase)||"Not assessed",worstCase:text(row?.worstCase)||"Not assessed"});
  return {pathA:path(d?.pathA,pathA),pathB:path(d?.pathB,pathB),recommendation:text(d?.recommendation)||"No winner established. Describe the two choices in the hero input and submit this mode."};
}
export function runFinalBossAudit(input="",data=null){
  const d=usable(data,"finalboss");
  return {audits:rows(d?.audits,["agent","finding"]),theWinner:{title:text(d?.theWinner?.title)||"No winning finding established",description:text(d?.theWinner?.description)||`The audit for “${excerpt(input)}” has not been performed.`}};
}
export function getImpossibleSynthesis(items=[],data=null){
  const d=usable(data,"synthesis");
  return {items:list(d?.items).length?list(d.items):list(items),ideaGenome:text(d?.ideaGenome)||"No synthesis established. Provide the concepts to combine in the hero input, then submit."};
}
export function getOmniverseVerdict(input="",data=null){
  const d=usable(data,"verdict");
  return {theBet:text(d?.theBet)||`No recommendation established for “${excerpt(input)}”.`,why:text(d?.why)||"Evidence required.",whatCouldDestroyThis:text(d?.whatCouldDestroyThis)||"Unassessed assumptions and risks.",falsificationCondition:text(d?.falsificationCondition)||"Define a measurable criterion first.",next24Hours:text(d?.next24Hours)||"Gather decision-relevant evidence."};
}
export async function runLiveOmniverseZero(problem,context=null,mode="zero",items=[]){
  try {
    const { cognitiveApi } = await import("./api");
    const result=await cognitiveApi.collideZero({problem,context,mode,items});
    return usable(result,mode) || {mode,analysisStatus:"unavailable"};
  } catch {
    return {mode,analysisStatus:"unavailable"};
  }
}
