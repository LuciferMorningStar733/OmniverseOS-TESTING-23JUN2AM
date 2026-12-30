/* ── The Black Box Cinematic Intelligence Engine ─────────────────────────── */
// The seven cinematic stages are presentation, not evidence of reasoning.
// Keep their visual metadata stable; never invent probability or a finding
// when the provider response is incomplete or unavailable.
const clean = (value, max = 600) => typeof value === "string" ? value.trim().slice(0, max) : "";
const findRow = (rows, key, value) => Array.isArray(rows) ? rows.find(row => row && row[key] === value) : undefined;
const promptText = (input = "") => clean(input, 5000);
const excerpt = (input, limit = 100) => {
  const text = promptText(input);
  return text ? text.slice(0, limit) + (text.length > limit ? "…" : "") : "No dilemma supplied";
};
const validAnalysis = (data) => data && typeof data === "object" && data.analysisStatus !== "unavailable" &&
  // Compatibility with the prior backend. Its exact fallback template is
  // not evidence and must never be presented as a real analysis.
  data.synthesis?.recommendedAction !== "Commit exclusively to the optimal trajectory and execute the first concrete step today."
  ? data : null;

export function analyzeTypingSignals(input = "") {
  const text = promptText(input);
  const wordCount = text ? text.split(/\s+/).length : 0;
  const signals = [];
  if (wordCount) signals.push("SIGNAL DETECTED");
  if (/\b(should i|or|versus|vs)\b/i.test(text)) signals.push("POSSIBLE DECISION QUESTION");
  if (/\b(build|code|app|software)\b/i.test(text)) signals.push("TECHNICAL TOPIC DETECTED");
  if (/\b(quit|delay|fail|risk)\b/i.test(text)) signals.push("POSSIBLE RISK MENTIONED");
  if (wordCount >= 5) signals.push("CONTEXT READY FOR ANALYSIS");
  if (wordCount >= 10) signals.push("SCENARIO DETAIL DETECTED");
  return { wordCount, signals: signals.length ? signals : ["AWAITING INPUT SIGNAL"] };
}

const NODE_META = [
  ["goal", "DECLARED GOAL", "#00F0FF", "What outcome is the user asking for?"],
  ["fear", "FEAR NODE", "#FF003C", "What loss or risk is explicitly stated?"],
  ["assumption", "UNTESTED ASSUMPTION", "#F59E0B", "Which assumption needs independent verification?"],
  ["constraint", "REAL CONSTRAINT", "#FB923C", "Which budget, time or other constraint is known?"],
  ["unknown", "CRITICAL UNKNOWN", "#A855F7", "Which missing fact could change the decision?"],
  ["contradiction", "CONTRADICTION", "#FF003C", "Is there an actual conflict between stated requirements?"],
  ["opportunity", "HERO OPPORTUNITY", "#39FF14", "Which reversible action could test the options?"],
];
const REALITY_META = [
  ["current", "CURRENT REALITY", "Baseline to verify", "#00F0FF", "Record the current situation and facts.", ["Stated goal", "Known constraints"]],
  ["hidden", "HIDDEN REALITY", "Hypothesis to test", "#A855F7", "Look for an untested assumption, not a proven hidden truth.", ["Missing evidence", "Alternative explanations"]],
  ["failure", "FAILURE REALITY", "Conditional risk", "#FF003C", "Consider what could go wrong if an assumption is false.", ["Failure conditions", "Downside"]],
  ["optimal", "OPTIMAL REALITY", "Hypothetical option", "#39FF14", "Compare options against the stated goal before declaring a winner.", ["Success criteria", "Feasibility"]],
  ["unknown", "UNKNOWN REALITY", "Information needed", "#F59E0B", "Identify information that would change the choice.", ["Open questions", "Evidence required"]],
];
const COLLISION_META = [
  ["Causal Architect", "fa-diagram-project", "#00F0FF", "claim", "Identify a causal hypothesis; evidence has not been gathered."],
  ["Adversarial Red Teamer", "fa-crosshairs", "#FF003C", "challenge", "Test a competing explanation; no live specialist result is available."],
  ["Information Theorist", "fa-eye", "#A855F7", "evidence", "List evidence needed to distinguish the hypotheses."],
  ["Systems Strategist", "fa-chess", "#39FF14", "resolution", "Withhold a verdict until the scenario is analysed."],
];
const FUTURE_META = [
  ["statusQuo", "STATUS QUO", "Continue current course", "No new outcome is established without evidence.", "Current conditions remain broadly unchanged."],
  ["optimalExec", "ALTERNATIVE ACTION", "Test a different option", "Compare results with the goal and known constraints.", "The alternative is feasible."],
  ["hiddenFailure", "CONDITIONAL FAILURE", "Check the largest uncertainty", "If the assumption fails, downside needs mitigation.", "An important assumption could be wrong."],
  ["unexpectedOpp", "NEW INFORMATION", "Gather missing evidence", "New evidence could change the decision.", "Useful facts can be gathered."],
];

export function getCoreProblemNodes(input = "", data = null) {
  const live = validAnalysis(data);
  return { coreTitle: clean(live?.coreTitle, 65) || excerpt(input, 45),
    orbitingNodes: NODE_META.map(([id, label, color, question]) => ({
      id, label, color,
      desc: clean(findRow(live?.orbitingNodes, "id", id)?.desc) ||
        (id === "goal" ? excerpt(input, 120) : question),
    })) };
}
export function getOmniverseRealities(input = "", data = null) {
  const live = validAnalysis(data);
  return { realities: REALITY_META.map(([id, name, status, color, desc, variables]) => {
    const row = findRow(live?.realities, "id", id);
    const vars = Array.isArray(row?.variables) ? row.variables.map(x => clean(x, 80)).filter(Boolean).slice(0, 5) : [];
    return { id, name, color, status: clean(row?.status, 45) || status,
      desc: clean(row?.desc) || (id === "current" ? `Stated scenario: ${excerpt(input, 120)}` : desc),
      variables: vars.length ? vars : variables };
  }) };
}
export function getIntelligenceCollisions(input = "", data = null) {
  const live = validAnalysis(data);
  return { exchanges: COLLISION_META.map(([speaker, avatar, color, key, question]) => ({
    speaker, avatar, color, [key]: clean(findRow(live?.collisions, "speaker", speaker)?.[key]) || question,
  })) };
}
export function getHiddenCenterOfGravity(input = "", data = null) {
  const hc = validAnalysis(data)?.hiddenCenterOfGravity;
  return {
    statedQuestion: clean(hc?.statedQuestion, 240) || excerpt(input, 120),
    hiddenInsight: clean(hc?.unspokenTruth) || clean(hc?.actualTension) || "No verified insight available. Treat the unstated tension as an open question.",
    whyItMatters: clean(hc?.inflectionPoint) || clean(hc?.evidenceAnchor) || "A decision should depend on evidence about this specific dilemma, not a canned diagnosis.",
  };
}
export function getFutureCollisionModel(input = "", data = null) {
  const live = validAnalysis(data);
  const realities = {statusQuo:"current",optimalExec:"optimal",hiddenFailure:"failure",unexpectedOpp:"unknown"};
  const futures = FUTURE_META.map(([id, name, trigger, consequence, belief]) => {
    const row = findRow(live?.futureTimelines, "id", id);
    const legacy = findRow(live?.realities, "id", realities[id]);
    const condition = Array.isArray(legacy?.variables) ? legacy.variables.map(x => clean(x, 80)).filter(Boolean).join("; ") : "";
    return { id, name, probability: "Not quantified",
      trigger: clean(row?.trigger) || clean(legacy?.status) || trigger,
      consequence: clean(row?.consequence) || clean(legacy?.desc) || consequence,
      requiredBelief: clean(row?.requiredBelief) || condition || belief };
  });
  const synthesizeCollision = (a, b) => a.id === b.id
    ? "Select two different timelines to compare their assumptions."
    : `Collision between ${a.name} and ${b.name} for “${excerpt(input, 120)}”: ${a.name} depends on ${a.requiredBelief}; ${b.name} depends on ${b.requiredBelief}. Compare the conditional outcomes: ${a.consequence} / ${b.consequence}. Probabilities are not quantified.`;
  return { futures, synthesizeCollision };
}
export function getOmniverseVerdictPhased(input = "", data = null) {
  const live = validAnalysis(data), verdict = live?.verdict, synthesis = live?.synthesis, hc = live?.hiddenCenterOfGravity;
  const action = clean(verdict?.highestLeverageDecision) || clean(synthesis?.recommendedAction);
  const experiment = Array.isArray(synthesis?.nextExperiments) ? clean(synthesis.nextExperiments[0]) : "";
  return {
    whatYouThink: clean(verdict?.whatYouThink) || excerpt(input, 200),
    whatSystemFound: clean(verdict?.whatSystemFound) || clean(hc?.actualTension) || "Analysis unavailable. No scenario-specific finding has been established.",
    highestLeverageDecision: action || "No recommendation confirmed. Retry analysis or supply evidence before choosing.",
    whatYouAreMissing: clean(verdict?.whatYouAreMissing) || clean(hc?.evidenceAnchor) || "Missing facts and measurable criteria must be established.",
    costOfDoingNothing: clean(verdict?.costOfDoingNothing) || "Not assessed for this scenario; do not assume a specific loss.",
    firstAction: clean(verdict?.firstAction) || experiment || "State the intended outcome, available options and constraints, then retry analysis.",
  };
}
export function blackBoxAnalysisLabel(data) {
  const live = validAnalysis(data);
  if (!live) return "ANALYSIS UNAVAILABLE · GUIDED QUESTIONS ONLY";
  if (live.analysisStatus === "provider") return "AI ANALYSIS · HYPOTHESES, NOT VERIFIED FACTS";
  return "PARTIAL ANALYSIS · UNVERIFIED RESPONSE";
}

// Backwards compatibility exports
export function openBlackBox(input = "") {
  return {
    input,
    wordCount: input.trim() ? input.trim().split(/\s+/).length : 0,
    architecture: {
      specialistCount: 0,
      simulationCount: 0,
      assumptionsCount: 0,
      contradictionCount: 0,
      unknownsCount: 0,
      specialistPerspectives: [
        { role: "Causal Architect", insight: "Analysis not run." },
        { role: "Adversarial Red Teamer", insight: "Analysis not run." },
      ],
      unexpectedConclusion: "Your problem is not sent to AI. Your problem creates its own universe.",
    },
  };
}

export function buildImpossibleRoom(input = "") {
  return {
    idea: input || "AI Startup",
    rooms: {
      reality: { title: "REALITY ROOM", status: "Verified", desc: "What is actually true: User demand exists for evidence-grounded AI." },
      failure: { title: "FAILURE ROOM", status: "Fatal Flaw Found", flaw: "High onboarding friction causes drop-off." },
      future: { title: "FUTURE ROOM", status: "Plausible Peak", desc: "OmniverseOS becomes premier personal intelligence OS." },
      competition: { title: "COMPETITION ROOM", status: "Analyzed", desc: "OmniverseOS moats around causal, temporal, and adversarial synthesis." },
      impossible: { title: "IMPOSSIBLE 100X ROOM", status: "Shifted", desc: "Your problem creates its own intelligence universe." },
    },
  };
}

export function runInfiniteDebate(t) {
  return { topic: t || "AGI", participants: [{ name: "Alpha", stance: "Accelerate" }], evolvedSynthesis: "Debate evolved autonomously." };
}

export function getUnaskedAnswer(q) {
  return { question: q, directAnswer: "TypeScript/React", unaskedAnswer: { headline: "BUT THIS IS NOT WHAT YOU REALLY CAME HERE FOR.", deeperInsight: "You have a career leverage problem." } };
}

export function runDeadEndMachine(i) {
  return { distribution: { deadEnds: 72, traps: 18, mediocre: 7, highPotential: 3 }, winningPath: { title: "🟢 HIGH-POTENTIAL: Build Cinematic Black Box", reason: "Creates immediate viral differentiation." } };
}

export function runThoughtExperiment(s) {
  return { scenario: s, consequences: [{ order: "1st Order", desc: "Local models surge 500%." }] };
}

export function runGodView(z) { return { zoomLevel: z, perspective: "10-year horizon perspective." }; }
export function runBeliefKiller(b) { return { originalBelief: b, upgradedBelief: "Belief 2.0" }; }
export function generateFutureHeadlines(a) { return { action: a, headlines: [{ year: "2030", text: "🟢 Unknown Startup Becomes Leader" }] }; }
export function runHumanitySimulator(t) { return { technology: t, loop: [{ actor: "Public", reaction: "Shift energy to hyper-personalized projects." }] }; }

/**
 * Real AI-driven 7-stage cognitive analysis through the backend Black Box engine
 */
export async function runLiveBlackBoxAnalysis(input, context = null) {
  try {
    const { cognitiveApi } = await import("./api");
    const result = await cognitiveApi.analyzeBlackBox({
      input,
      context,
    });
    return result;
  } catch (err) {
    console.warn("[BlackBoxEngine] Backend AI analysis failed, falling back to local processor:", err);
    return null;
  }
}

