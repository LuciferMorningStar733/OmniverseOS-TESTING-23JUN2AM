import {act,renderHook,waitFor} from "@testing-library/react";
import {useChatSessions} from "../hooks/useChatSessions";
import {useChatHistory} from "../hooks/useChatHistory";
import {aiApi,getAuthToken} from "../lib/api";
import {sessionApi} from "../lib/sessionApi";
jest.mock("../lib/api",()=>({getAuthToken:jest.fn(),aiApi:{history:jest.fn()}}));
jest.mock("../lib/sessionApi",()=>({sessionApi:{list:jest.fn(),create:jest.fn(),get:jest.fn()}}));
const row=id=>({session_id:id,title:id,updated_at:"2026-01-01T10:00:00Z"});
const msg=(sid,id,content=id)=>({session_id:sid,id,role:"user",content,created_at:"2026-01-01T10:00:00Z"});
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
function useFixture(){
 const s=useChatSessions();
 return {...s,...useChatHistory({activeSessionId:s.activeSessionId,selectionVersion:s.selectionVersion,inventoryStatus:s.status,getHistorySelection:s.getHistorySelection})};
}
const auth=(token,type="omniverse:auth-changed")=>act(()=>{getAuthToken.mockReturnValue(token);window.dispatchEvent(new Event(type));});
beforeEach(()=>{getAuthToken.mockReturnValue("fixture-A");sessionApi.list.mockReset().mockResolvedValue([row("a"),row("b")]);sessionApi.create.mockReset();aiApi.history.mockReset().mockResolvedValue([]);});
afterEach(()=>jest.useRealTimers());

test("actual session and history hooks reject delayed A/B/A and even same-render A/B/A",async()=>{
 const first=deferred(),second=deferred(),third=deferred(),fourth=deferred();
 aiApi.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise).mockReturnValueOnce(fourth.promise);
 const {result}=renderHook(useFixture);
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(1));
 expect(result.current.historyStatus).toBe("loading");
 const firstSignal=aiApi.history.mock.calls[0][2],version=result.current.selectionVersion;
 act(()=>result.current.switchSession("b"));
 expect(firstSignal.aborted).toBe(true);
 const secondSignal=aiApi.history.mock.calls[1][2];
 act(()=>result.current.switchSession("a"));
 expect(secondSignal.aborted).toBe(true);
 expect(result.current.selectionVersion).toBeGreaterThan(version);
 const thirdSignal=aiApi.history.mock.calls[2][2];
 act(()=>{result.current.switchSession("b");result.current.switchSession("a");});
 expect(thirdSignal.aborted).toBe(true);
 expect(aiApi.history).toHaveBeenCalledTimes(4);
 await act(async()=>fourth.resolve([msg("a","fresh")]));
 await act(async()=>{first.resolve([msg("a","old-A")]);second.resolve([msg("b","old-B")]);third.resolve([msg("a","old-A2")]);});
 expect(result.current.messages.map(m=>m.content)).toEqual(["fresh"]);
 expect(result.current.historyStatus).toBe("ready");
});

test("same session ID with account transitions, expiry and unmount cannot display stale history",async()=>{
 const first=deferred(),second=deferred(),third=deferred(),fourth=deferred();
 aiApi.history.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise).mockReturnValueOnce(third.promise).mockReturnValueOnce(fourth.promise);
 const {result,unmount}=renderHook(useFixture);
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(1));
 auth("fixture-B");
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(2));
 expect(aiApi.history.mock.calls[0][2].aborted).toBe(true);
 expect(aiApi.history.mock.calls[1].slice(0,2)).toEqual(["a","fixture-B"]);
 auth("fixture-A");
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(3));
 expect(aiApi.history.mock.calls[1][2].aborted).toBe(true);
 auth("fixture-A","omniverse:auth-expired");
 expect(aiApi.history.mock.calls[2][2].aborted).toBe(true);
 expect(result.current.messages).toEqual([]);
 expect(result.current.historyStatus).toBe("signed-out");
 auth("fixture-A");
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(4));
 await act(async()=>{first.resolve([msg("a","stale1")]);second.resolve([msg("a","stale2")]);third.resolve([msg("a","stale3")]);});
 expect(result.current.messages).toEqual([]);
 const signal=aiApi.history.mock.calls[3][2];unmount();expect(signal.aborted).toBe(true);
 await act(async()=>fourth.resolve([msg("a","unmounted")]));
});

test("newer local transcript retires delayed history and stable setter uses current bootstrap selection",async()=>{
 const pending=deferred();aiApi.history.mockReturnValueOnce(pending.promise);
 const {result}=renderHook(useFixture);
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(1));
 const set=result.current.setMessages;
 act(()=>set(prev=>[...prev,msg("a","local")]));
 expect(aiApi.history.mock.calls[0][2].aborted).toBe(true);
 expect(result.current.historyStatus).toBe("local");
 await act(async()=>pending.resolve([msg("a","older")]));
 expect(result.current.messages.map(m=>m.content)).toEqual(["local"]);
 act(()=>result.current.retryHistory());
 expect(aiApi.history).toHaveBeenCalledTimes(1);
 sessionApi.create.mockResolvedValue(row("new"));
 await act(async()=>{await result.current.createSession();set(prev=>[...prev,msg("new","bootstrap")]);});
 expect(result.current.activeSessionId).toBe("new");
 expect(result.current.setMessages).toBe(set);
 expect(result.current.messages.map(m=>m.content)).toEqual(["bootstrap"]);
});

test("no fallback history, malformed and capped results stay distinct from confirmed empty",async()=>{
 sessionApi.list.mockResolvedValueOnce([]);
 const {result}=renderHook(useFixture);
 await waitFor(()=>expect(result.current.status).toBe("ready"));
 expect(aiApi.history).not.toHaveBeenCalled();
 expect(result.current.historyStatus).toBe("ready");
 sessionApi.create.mockResolvedValue(row("new"));
 aiApi.history.mockResolvedValueOnce({invalid:"body"}).mockResolvedValueOnce([msg("wrong","bad")]).mockResolvedValueOnce([]);
 await act(async()=>result.current.createSession());
 await waitFor(()=>expect(result.current.historyStatus).toBe("unavailable"));
 act(()=>result.current.retryHistory());
 await waitFor(()=>expect(aiApi.history).toHaveBeenCalledTimes(2));
 await waitFor(()=>expect(result.current.historyStatus).toBe("unavailable"));
 act(()=>result.current.retryHistory());
 await waitFor(()=>expect(result.current.historyStatus).toBe("ready"));
 expect(result.current.messages).toEqual([]);
 sessionApi.create.mockResolvedValueOnce(row("other"));
 aiApi.history.mockReset().mockResolvedValue(Array.from({length:500},(_,i)=>({...msg("other","m"+i),meta:{fixture:i}})));
 await act(async()=>result.current.createSession());
 await waitFor(()=>expect(result.current.historyStatus).toBe("limited"));
 expect(result.current.messages).toHaveLength(500);
 expect(result.current.messages[499].meta).toEqual({fixture:499});
});

test("history deadline retires an ignored transport, retry is explicit",async()=>{
 jest.useFakeTimers();
 const late=deferred(),fresh=deferred();
 aiApi.history.mockReturnValueOnce(late.promise).mockReturnValueOnce(fresh.promise);
 const {result}=renderHook(useFixture);
 await act(async()=>{});
 expect(aiApi.history).toHaveBeenCalledTimes(1);
 const signal=aiApi.history.mock.calls[0][2];
 await act(async()=>jest.advanceTimersByTime(12000));
 expect(signal.aborted).toBe(true);
 expect(result.current.historyStatus).toBe("unavailable");
 act(()=>result.current.retryHistory());
 expect(aiApi.history).toHaveBeenCalledTimes(2);
 await act(async()=>fresh.resolve([msg("a","newer")]));
 await act(async()=>late.resolve([msg("a","old")]));
 expect(result.current.messages.map(m=>m.content)).toEqual(["newer"]);
});

test("failed create does not retire the current selection's loaded messages; following writes retain saved history",async()=>{
 aiApi.history.mockResolvedValueOnce([msg("a","saved")]);
 const {result}=renderHook(useFixture);
 await waitFor(()=>expect(result.current.historyStatus).toBe("ready"));
 sessionApi.create.mockRejectedValueOnce(new Error("synthetic create declined"));
 await act(async()=>{await expect(result.current.createSession()).rejects.toBeTruthy();});
 expect(result.current.activeSessionId).toBe("a");
 expect(result.current.messages.map(m=>m.content)).toEqual(["saved"]);
 act(()=>result.current.setMessages(prev=>[...prev,msg("a","new local")]));
 expect(result.current.historyStatus).toBe("ready");
 expect(result.current.messages.map(m=>m.content)).toEqual(["saved","new local"]);
 expect(aiApi.history).toHaveBeenCalledTimes(1);
});
