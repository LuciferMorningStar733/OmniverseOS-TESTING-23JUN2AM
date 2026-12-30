import { useState, useMemo, useRef } from "react";
import {
  analyzeTypingSignals,
  getCoreProblemNodes,
  getOmniverseRealities,
  getIntelligenceCollisions,
  getHiddenCenterOfGravity,
  getFutureCollisionModel,
  getOmniverseVerdictPhased,
  runLiveBlackBoxAnalysis,
  blackBoxAnalysisLabel,
} from "../../lib/cortexBlackBoxEngine";

export function useBlackBoxExperience() {
  const [inputText, setInputTextState] = useState("");
  const [phase, setPhase] = useState(0); // 0: Confession, 1: Core Node, 2: Spatial Map, 3: Collision, 4: Hidden Gravity, 5: Future Collision, 6: Verdict
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [selectedReality, setSelectedReality] = useState("optimal");
  const [selectedFutureA, setSelectedFutureA] = useState("statusQuo");
  const [selectedFutureB, setSelectedFutureB] = useState("optimalExec");
  const [dynamicAiData, setDynamicAiData] = useState(null);

  const requestSerial = useRef(0);
  const pendingRequest = useRef(false);

  const setInputText = (value) => {
    requestSerial.current += 1;
    pendingRequest.current = false;
    setInputTextState(value);
    setDynamicAiData(null);
    setIsTransitioning(false);
  };

  const typingAnalysis = useMemo(() => analyzeTypingSignals(inputText), [inputText]);
  const coreNodes = useMemo(() => getCoreProblemNodes(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const realities = useMemo(() => getOmniverseRealities(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const agentCollisions = useMemo(() => getIntelligenceCollisions(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const hiddenGravity = useMemo(() => getHiddenCenterOfGravity(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const futureModel = useMemo(() => getFutureCollisionModel(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const verdictData = useMemo(() => getOmniverseVerdictPhased(inputText, dynamicAiData), [inputText, dynamicAiData]);
  const analysisLabel = blackBoxAnalysisLabel(dynamicAiData);

  const submitConfession = async () => {
    const snapshot = inputText.trim();
    if (!snapshot || pendingRequest.current) return;
    const ticket = ++requestSerial.current;
    pendingRequest.current = true;
    setDynamicAiData(null);
    setIsTransitioning(true);
    try {
      const result = await runLiveBlackBoxAnalysis(snapshot, { source: "TheBlackBoxExperience" });
      if (ticket === requestSerial.current) setDynamicAiData(result || null);
    } catch {
      if (ticket === requestSerial.current) setDynamicAiData(null);
    } finally {
      if (ticket === requestSerial.current) {
        pendingRequest.current = false;
        setIsTransitioning(false);
        setPhase(1); // Preserve the cinematic phase flow even on unavailable AI.
      }
    }
  };

  const nextPhase = () => {
    setPhase((prev) => Math.min(prev + 1, 6));
  };

  const prevPhase = () => {
    setPhase((prev) => Math.max(prev - 1, 0));
  };

  const resetExperience = () => {
    setPhase(0);
    setInputText("");
    setSelectedReality("optimal");
    setSelectedFutureA("statusQuo");
    setSelectedFutureB("optimalExec");
  };

  return {
    inputText,
    setInputText,
    phase,
    setPhase,
    isTransitioning,
    submitConfession,
    nextPhase,
    prevPhase,
    resetExperience,
    selectedReality,
    setSelectedReality,
    selectedFutureA,
    setSelectedFutureA,
    selectedFutureB,
    setSelectedFutureB,
    typingAnalysis,
    coreNodes,
    realities,
    agentCollisions,
    hiddenGravity,
    futureModel,
    verdictData,
    analysisLabel,
  };
}
