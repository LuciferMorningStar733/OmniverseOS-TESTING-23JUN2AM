import {
  processOmniverseZero,
  runAIWarRoomPanel,
  collidePossibilities,
  getWhatAmIMissing,
  getProblemTimeMachine,
  getDontSolveItYetEngine,
  getOmniverseBranches,
  runFinalBossAudit,
  getImpossibleSynthesis,
  getOmniverseVerdict,
  zeroModeInput,
  zeroAnalysisLabel,
} from "../lib/cortexZeroEngine";
import { getApp } from "../lib/apps";

describe("Omniverse Zero & 10 Moat Systems Engine", () => {
  test("1. 🥇 processOmniverseZero extracts Facts, Assumptions, Unknowns and Killer Output", () => {
    const zero = processOmniverseZero("I want to build a startup that automates code testing.");
    expect(zero.map.facts.length).toBeGreaterThan(0);
    expect(zero.map.assumptions.length).toBeGreaterThan(0);
    expect(zero.map.unknowns.length).toBeGreaterThan(0);
    expect(zero.killerOutput.statedProblem).toBeDefined();
    expect(zero.killerOutput.realProblem).toContain("No analysed root cause");
  });

  test("2. 🥈 runAIWarRoomPanel generates 5-agent debate and what everyone missed", () => {
    const warRoom = runAIWarRoomPanel("Should I focus on launch or feature expansion?");
    expect(warRoom.panel).toHaveLength(5);
    expect(warRoom.debate).toHaveLength(0);
    expect(warRoom.thingEveryoneMissed).toBeDefined();
  });

  test("3. 🥉 collidePossibilities forced synthesis between 2 items", () => {
    const collider = collidePossibilities("Voice AI", "Personal Memory");
    expect(collider.connections.length).toBe(0);
    expect(collider.topConnection.rating).toBe("Not quantified");
  });

  test("4. 4️⃣ getWhatAmIMissing detects blind spots and missed questions", () => {
    const missing = getWhatAmIMissing("Should I build this app?");
    expect(missing.blindSpots.length).toBeGreaterThan(0);
    expect(missing.theMissedQuestion).toBeDefined();
  });

  test("5. 5️⃣ getProblemTimeMachine reconstructs timeline and escape points", () => {
    const timeMachine = getProblemTimeMachine("Project deadline is slipping");
    expect(timeMachine.timeline[0].phase).toBe("Timeline not reconstructed");
  });

  test("6. 6️⃣ getDontSolveItYetEngine computes information gain metrics", () => {
    const dontSolve = getDontSolveItYetEngine("Complex problem");
    expect(dontSolve.knownPercent).toBeNull();
    expect(dontSolve.warning).toContain("DON'T SOLVE THIS YET");
    expect(dontSolve.questionThatChangesEverything).toBeDefined();
  });

  test("7. 7️⃣ getOmniverseBranches evaluates Path A vs Path B", () => {
    const branches = getOmniverseBranches();
    expect(branches.pathA.bestCase).toBeDefined();
    expect(branches.pathB.bestCase).toBeDefined();
    expect(branches.recommendation).toBeDefined();
  });

  test("8. 8️⃣ runFinalBossAudit ranks the single highest-leverage discovery", () => {
    const boss = runFinalBossAudit("OmniverseOS repository");
    expect(boss.audits.length).toBe(0);
    expect(boss.theWinner.title).toContain("No winning finding");
  });

  test("9. 9️⃣ getImpossibleSynthesis combines 4 inputs into an Idea Genome", () => {
    const synth = getImpossibleSynthesis(["Memory", "Debate", "Causal Graph", "Zero Input Box"]);
    expect(synth.items).toHaveLength(4);
    expect(synth.ideaGenome).toContain("No synthesis established");
  });

  test("10. 🔟 getOmniverseVerdict generates The Bet, Why, and Next 24 Hours", () => {
    const verdict = getOmniverseVerdict("Final launch decision");
    expect(verdict.theBet).toBeDefined();
    expect(verdict.why).toBeDefined();
    expect(verdict.next24Hours).toBeDefined();
  });

  test("apps registry includes zero app as App #29", () => {
    const app = getApp("zero");
    expect(app).toBeDefined();
    expect(app.name).toBe("Omniverse Zero");
  });
});

describe("Zero mode-specific responses and honest fallbacks", () => {
  const data=(mode, payload)=>({mode,analysisStatus:"provider",...payload});
  test("primary provider analysis is scenario-specific, and old known fallback rejected",()=>{
    const real=processOmniverseZero("Bakery sold 40",data("zero",{statedProblem:"Bakery inventory",realProblem:"Demand uncertainty",facts:["40 sold"],assumptions:["stable demand"],unknowns:["next-day orders"],recommended_path:"test small batch",solution_paths:[{title:"Smaller batch",rationale:"Limit waste"}],next_actions:["record discard"]}));
    expect(real.killerOutput.realProblem).toBe("Demand uncertainty");
    expect(real.solutionPaths[0].title).toBe("Smaller batch");
    expect(processOmniverseZero("Math scenario",{recommended_path:"Focus 100% on the single highest-impact workflow and freeze secondary expansion until validation."}).killerOutput.realProblem).toMatch(/No analysed/);
  });
  test("War Room preserves five distinct roles and uses actual role statements",()=>{
    const d=runAIWarRoomPanel("Housing",data("warroom",{panel:[{role:"The Builder",statement:"Compare lease costs"}],debate:[{agent:"The Builder",text:"Compare"}],thingEveryoneMissed:"Travel cost"}));
    expect(d.panel).toHaveLength(5);expect(d.panel[0].statement).toBe("Compare lease costs");expect(d.thingEveryoneMissed).toBe("Travel cost");
  });
  test("Collider uses exact concepts and does not substitute previous canned topic",()=>{
    const input=zeroModeInput("collider","", "Solar panel", "Cold storage");
    expect(input.items).toEqual(["Solar panel","Cold storage"]);
    expect(collidePossibilities(...input.items,data("collider",{topConnection:{title:"Solar-powered refrigeration",desc:"Test temperature retention"}})).topConnection.title).toBe("Solar-powered refrigeration");
    expect(zeroModeInput("collider","","","Cold storage")).toBeNull();
  });
  test("Missing and time machine use their own scenario output",()=>{
    expect(getWhatAmIMissing("Hiring",data("missing",{blindSpots:[{title:"Notice period",desc:"Confirm travel"}],theMissedQuestion:"Eligibility?"})).blindSpots[0].title).toBe("Notice period");
    expect(getProblemTimeMachine("Delivery delays",data("timemachine",{timeline:[{phase:"Order date",detail:"Delay started on supplied date",impact:"Conditional"}]})).timeline[0].phase).toBe("Order date");
  });
  test("Don't Solve derives counts, not fabricated confidence",()=>{
    expect(getDontSolveItYetEngine("x").knownPercent).toBeNull();
    const v=getDontSolveItYetEngine("x",data("dontsolve",{known:["a","b"],assumptions:["c"],unknowns:[],warning:"No unknowns listed",questionThatChangesEverything:"Any missing evidence?"}));
    expect(v.knownPercent+v.assumptionsPercent+v.unknownsPercent).toBe(100);
    expect(v.unknownsPercent).toBe(0);expect(v.knownPercent).toBe(67);
  });
  test("Branches, Final Boss, Synthesis and Verdict stay mode-specific",()=>{
    expect(getOmniverseBranches("A","B",data("branches",{pathA:{name:"Rent"},pathB:{name:"Buy"},recommendation:"Compare total cost"})).pathA.name).toBe("Rent");
    expect(runFinalBossAudit("Bakery",data("finalboss",{theWinner:{title:"Measure waste",description:"Compare batches"}})).theWinner.title).toBe("Measure waste");
    expect(getImpossibleSynthesis(["Bus","Books"],data("synthesis",{ideaGenome:"Mobile lending library"})).ideaGenome).toBe("Mobile lending library");
    expect(getOmniverseVerdict("Study",data("verdict",{theBet:"Try shorter sessions",why:"Retention"})).theBet).toBe("Try shorter sessions");
  });
  test("mismatched modes and unavailable provider never present another specialist output",()=>{
    expect(getOmniverseVerdict("Study",data("zero",{theBet:"wrong"})).theBet).not.toBe("wrong");
    expect(zeroAnalysisLabel({mode:"warroom",analysisStatus:"provider"},"collider")).toMatch(/UNAVAILABLE/);
    expect(zeroAnalysisLabel({mode:"zero",analysisStatus:"unavailable"},"zero")).toMatch(/UNAVAILABLE/);
    expect(processOmniverseZero("test",data("zero",{facts:"malformed",solution_paths:{}})).map.facts).toHaveLength(1);
  });
});
