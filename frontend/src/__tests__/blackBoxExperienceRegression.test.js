import { act, renderHook } from "@testing-library/react";
import { useBlackBoxExperience } from "../components/BlackBox/useBlackBoxExperience";
import { runLiveBlackBoxAnalysis } from "../lib/cortexBlackBoxEngine";

jest.mock("../lib/cortexBlackBoxEngine", () => ({
  ...jest.requireActual("../lib/cortexBlackBoxEngine"),
  runLiveBlackBoxAnalysis: jest.fn(),
}));

const deferred = () => {
  let resolve;
  const promise = new Promise(r => { resolve = r; });
  return { promise, resolve };
};
const live = (scenario, action) => ({
  analysisStatus: "provider",
  coreTitle: scenario,
  synthesis: { recommendedAction: action, nextExperiments: ["Check evidence"] },
  futureTimelines: [{ id: "optimalExec", trigger: action, consequence: scenario, requiredBelief: "Verify conditions" }],
  verdict: { whatYouThink: scenario, highestLeverageDecision: action },
});

describe("Black Box actual hook lifecycle", () => {
  beforeEach(() => runLiveBlackBoxAnalysis.mockReset());
  test("one provider request drives phase six and seven, with duplicate submit guard", async () => {
    const { result } = renderHook(() => useBlackBoxExperience());
    act(() => result.current.setInputText("Apartment rent"));
    const d = deferred();
    runLiveBlackBoxAnalysis.mockReturnValueOnce(d.promise);
    let request;
    act(() => { request = result.current.submitConfession(); result.current.submitConfession(); });
    expect(runLiveBlackBoxAnalysis).toHaveBeenCalledTimes(1);
    expect(result.current.isTransitioning).toBe(true);
    await act(async () => { d.resolve(live("Apartment rent", "Compare monthly cost")); await request; });
    expect(result.current.phase).toBe(1);
    expect(result.current.futureModel.futures[1].trigger).toBe("Compare monthly cost");
    expect(result.current.verdictData.highestLeverageDecision).toBe("Compare monthly cost");
  });
  test("reset invalidates a late response and resets future selection", async () => {
    const { result } = renderHook(() => useBlackBoxExperience());
    act(() => result.current.setInputText("Old scenario"));
    const d = deferred(); runLiveBlackBoxAnalysis.mockReturnValueOnce(d.promise);
    let pending;
    act(() => { pending = result.current.submitConfession(); result.current.setSelectedFutureA("hiddenFailure"); });
    act(() => result.current.resetExperience());
    expect(result.current.phase).toBe(0);
    expect(result.current.selectedFutureA).toBe("statusQuo");
    expect(result.current.inputText).toBe("");
    await act(async () => { d.resolve(live("Old scenario", "Old action")); await pending; });
    expect(result.current.phase).toBe(0);
    expect(result.current.verdictData.highestLeverageDecision).not.toBe("Old action");
    expect(result.current.isTransitioning).toBe(false);
  });
  test("new scenario ignores stale response, failed provider has explicit guided fallback", async () => {
    const { result } = renderHook(() => useBlackBoxExperience());
    act(() => result.current.setInputText("First scenario"));
    const first = deferred(); runLiveBlackBoxAnalysis.mockReturnValueOnce(first.promise);
    let p1; act(() => { p1 = result.current.submitConfession(); });
    act(() => result.current.setInputText("Second scenario"));
    runLiveBlackBoxAnalysis.mockResolvedValueOnce(null);
    await act(async () => { await result.current.submitConfession(); });
    expect(result.current.phase).toBe(1);
    expect(result.current.analysisLabel).toMatch(/ANALYSIS UNAVAILABLE/);
    expect(result.current.verdictData.whatYouThink).toBe("Second scenario");
    await act(async () => { first.resolve(live("First scenario", "Old action")); await p1; });
    expect(result.current.verdictData.whatYouThink).toBe("Second scenario");
    expect(result.current.verdictData.highestLeverageDecision).toMatch(/No recommendation confirmed/);
  });
});
