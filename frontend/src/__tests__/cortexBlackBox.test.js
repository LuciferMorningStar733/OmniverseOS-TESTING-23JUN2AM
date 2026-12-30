import {
  analyzeTypingSignals,
  getCoreProblemNodes,
  getOmniverseRealities,
  getIntelligenceCollisions,
  getHiddenCenterOfGravity,
  getFutureCollisionModel,
  getOmniverseVerdictPhased,
  openBlackBox,
  blackBoxAnalysisLabel,
} from "../lib/cortexBlackBoxEngine";
import { getApp } from "../lib/apps";

describe("The Black Box Cinematic Intelligence Engine Suite", () => {
  test("1. analyzeTypingSignals detects live typing signals", () => {
    const analysis = analyzeTypingSignals("Should I build an AI app or delay launch?");
    expect(analysis.signals.length).toBeGreaterThan(1);
    expect(analysis.wordCount).toBeGreaterThan(0);
  });

  test("2. getCoreProblemNodes generates central and orbiting concept nodes", () => {
    const core = getCoreProblemNodes("How to scale OmniverseOS");
    expect(core.coreTitle).toBeDefined();
    expect(core.orbitingNodes.length).toBe(7);
  });

  test("3. getOmniverseRealities provides spatial realities and tension nodes", () => {
    const realities = getOmniverseRealities();
    expect(realities.realities.length).toBe(5);
    expect(realities.realities[0].variables.length).toBeGreaterThan(0);
  });

  test("4. getIntelligenceCollisions retains four presentation roles", () => {
    const collisions = getIntelligenceCollisions();
    expect(collisions.exchanges.length).toBe(4);
    expect(collisions.exchanges[1].speaker).toBe("Adversarial Red Teamer");
  });

  test("5. getHiddenCenterOfGravity identifies unavailable insight honestly", () => {
    const gravity = getHiddenCenterOfGravity("Should I build startup X?");
    expect(gravity.statedQuestion).toBeDefined();
    expect(gravity.hiddenInsight).toContain("No verified insight available");
    expect(gravity.whyItMatters).toBeDefined();
  });

  test("6. getFutureCollisionModel synthesizes diverging timelines", () => {
    const future = getFutureCollisionModel();
    expect(future.futures.length).toBe(4);
    const synthesis = future.synthesizeCollision(future.futures[0], future.futures[1]);
    expect(synthesis).toContain("Collision between");
  });

  test("7. getOmniverseVerdictPhased provides step-by-step earned verdict", () => {
    const verdict = getOmniverseVerdictPhased();
    expect(verdict.whatYouThink).toBeDefined();
    expect(verdict.highestLeverageDecision).toBeDefined();
    expect(verdict.firstAction).toBeDefined();
  });

  test("backwards compatibility openBlackBox function", () => {
    const bb = openBlackBox("AI Startup");
    expect(bb.architecture.unexpectedConclusion).toBeDefined();
  });

  test("apps registry exposes Black Box app", () => {
    const app = getApp("blackbox");
    expect(app).toBeDefined();
    expect(app.name).toBe("The Black Box");
  });
});

describe("Black Box context and uncertainty regressions", () => {
  const makeAnalysis = (scenario, action) => ({
    analysisStatus: "provider",
    coreTitle: scenario,
    orbitingNodes: [{ id: "goal", desc: scenario }],
    hiddenCenterOfGravity: { actualTension: "Compare costs", evidenceAnchor: "Review the available evidence" },
    futureTimelines: [
      { id: "statusQuo", trigger: "Continue current option", consequence: scenario + " baseline", requiredBelief: "Current conditions persist" },
      { id: "optimalExec", trigger: action, consequence: scenario + " alternative", requiredBelief: "Alternative is feasible" },
      { id: "hiddenFailure", trigger: "Test downside", consequence: scenario + " downside", requiredBelief: "Uncertainty exists" },
      { id: "unexpectedOpp", trigger: "Gather evidence", consequence: scenario + " evidence", requiredBelief: "Evidence can be obtained" },
    ],
    verdict: { whatYouThink: scenario, whatSystemFound: "Scenario-specific hypothesis", highestLeverageDecision: action,
      whatYouAreMissing: "Missing costs", costOfDoingNothing: "Conditional downside", firstAction: "Compare the options" },
  });
  test.each([
    ["Apartment rental budget", "Request a complete rent breakdown"],
    ["Electrical inventory delays", "Compare supplier lead times"],
    ["Interview preparation", "Confirm eligibility and reporting time"],
  ])("all final-stage outputs follow the distinct scenario: %s", (scenario, action) => {
    const data = makeAnalysis(scenario, action);
    const future = getFutureCollisionModel(scenario, data);
    const verdict = getOmniverseVerdictPhased(scenario, data);
    expect(future.futures[1].trigger).toBe(action);
    expect(future.futures[1].consequence).toContain(scenario);
    expect(future.futures.every(f => f.probability === "Not quantified")).toBe(true);
    expect(future.synthesizeCollision(future.futures[0], future.futures[1])).toContain(scenario);
    expect(verdict.highestLeverageDecision).toBe(action);
    expect(verdict.whatYouThink).toBe(scenario);
    expect(JSON.stringify(verdict)).not.toMatch(/dashboard cards|Bet 100%|viral/);
  });
  test("same timeline returns a comparison prompt rather than invented collision", () => {
    const future = getFutureCollisionModel("rent", makeAnalysis("rent", "compare"));
    expect(future.synthesizeCollision(future.futures[0], future.futures[0])).toMatch(/different timelines/);
  });
  test("old backend live synthesis remains usable, with a partial label", () => {
    const legacy = { synthesis: { recommendedAction: "Compare the rent", nextExperiments: ["Ask for itemized quote"], confidence: "91%" },
      realities: [{ id: "optimal", desc: "The cheaper apartment may have longer travel", variables: ["rent", "travel"] }] };
    expect(blackBoxAnalysisLabel(legacy)).toMatch(/PARTIAL/);
    expect(getOmniverseVerdictPhased("Apartment", legacy).highestLeverageDecision).toBe("Compare the rent");
    expect(getOmniverseVerdictPhased("Apartment", legacy).firstAction).toBe("Ask for itemized quote");
    expect(getFutureCollisionModel("Apartment", legacy).futures[1].consequence).toContain("apartment");
  });
  test.each([null, {analysisStatus:"unavailable"}, {synthesis:{recommendedAction:"Commit exclusively to the optimal trajectory and execute the first concrete step today."}}])(
    "unavailable and known generic backend fallback do not fabricate a verdict", (data) => {
      const result = getOmniverseVerdictPhased("Apartment", data);
      expect(result.highestLeverageDecision).toMatch(/No recommendation confirmed/);
      expect(blackBoxAnalysisLabel(data)).toMatch(/ANALYSIS UNAVAILABLE/);
      expect(getFutureCollisionModel("Apartment", data).futures.every(f => f.probability === "Not quantified")).toBe(true);
  });
  test("malformed provider payload cannot crash any phase or invent confidence", () => {
    const data = { analysisStatus:"partial", orbitingNodes:{find:"invalid"}, realities:[], collisions:{}, futureTimelines:true, verdict: [] };
    expect(getCoreProblemNodes("Case", data).orbitingNodes.length).toBe(7);
    expect(getOmniverseRealities("Case", data).realities.length).toBe(5);
    expect(getIntelligenceCollisions("Case", data).exchanges.length).toBe(4);
    expect(getFutureCollisionModel("Case", data).futures.length).toBe(4);
    expect(getOmniverseVerdictPhased("Case", data).highestLeverageDecision).toMatch(/No recommendation confirmed/);
  });
  test("typing signal detection uses word boundaries and makes no inference count", () => {
    const result = analyzeTypingSignals("The floor appears normal");
    expect(result.signals).not.toContain("POSSIBLE DECISION QUESTION");
    expect(result.signals).not.toContain("TECHNICAL TOPIC DETECTED");
    expect(result.signals.join(" ")).not.toMatch(/ASSUMPTIONS FORMING|CONTRADICTION FOUND/);
  });
});
