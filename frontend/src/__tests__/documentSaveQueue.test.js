import {createDocumentSaveQueue,equalValue} from "../lib/documentSaveQueue";
const defer=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const setup=(write=jest.fn(async(id,p)=>({id,...p,updated_at:"2026-12-30T10:00:00Z"})))=>{
  let token="session-A";const queue=createDocumentSaveQueue({scope:token,currentScope:()=>token,write,delay:100});
  return {queue,write,changeScope:()=>{token="session-B";}};
};
beforeEach(()=>jest.useFakeTimers());afterEach(()=>jest.useRealTimers());
test("coalesces distinct fields and preserves each record independently",async()=>{
 const {queue,write}=setup();
 queue.enqueue("A",{title:"new"});queue.enqueue("A",{content:"body"});queue.enqueue("B",{title:"other"});
 await queue.flush("A");await queue.flush("B");
 expect(write.mock.calls).toEqual([["A",{title:"new",content:"body"},"session-A"],["B",{title:"other"},"session-A"]]);
 expect(queue.state("A")).toBe("saved");expect(queue.hasPending()).toBe(false);
});
test("serializes edits during in-flight receipt, never reverts later value",async()=>{
 const d=defer();const write=jest.fn().mockReturnValueOnce(d.promise).mockImplementation(async(id,p)=>({id,...p}));
 const {queue}=setup(write);
 queue.enqueue("A",{title:"first"});const sending=queue.flush("A");
 queue.enqueue("A",{title:"second",content:"later"});expect(queue.overlay({id:"A",title:"old"}).title).toBe("second");
 expect(write).toHaveBeenCalledTimes(1);d.resolve({id:"A",title:"first"});await sending;await Promise.resolve();
 expect(write.mock.calls).toEqual([["A",{title:"first"},"session-A"],["A",{title:"second",content:"later"},"session-A"]]);
 expect(queue.state("A")).toBe("saved");
});
test("failed mismatched receipt remains recoverable; retry merges latest on exact id",async()=>{
 const write=jest.fn().mockResolvedValueOnce({id:"wrong",title:"edited"}).mockImplementation(async(id,p)=>({id,...p}));
 const {queue}=setup(write);queue.enqueue("A",{title:"edited"});expect(await queue.flush("A")).toBe(false);
 expect(queue.state("A")).toBe("failed");expect(queue.recovery()).toEqual([{id:"A",patch:{title:"edited"},status:"failed"}]);
 queue.enqueue("A",{content:"later"});await queue.flush("A");
 expect(write.mock.calls[1]).toEqual(["A",{title:"edited",content:"later"},"session-A"]);expect(queue.state("A")).toBe("saved");
});
test("network failure retains in-flight and newer edits; no automatic replay from flushAll",async()=>{
 const d=defer(),write=jest.fn().mockReturnValueOnce(d.promise);const {queue}=setup(write);
 queue.enqueue("A",{title:"old draft",content:"one"});const send=queue.flush("A");queue.enqueue("A",{title:"new draft"});
 d.reject(Error("offline"));await send;queue.flushAll();
 expect(queue.recovery()[0].patch).toEqual({title:"new draft",content:"one"});expect(write).toHaveBeenCalledTimes(1);
});
test("account switch drops queued drafts, no cross-session flush",async()=>{
 const {queue,write,changeScope}=setup();queue.enqueue("A",{content:"private"});changeScope();
 expect(queue.recovery()).toEqual([]);expect(await queue.flush("A")).toBe(false);
 expect(write).not.toHaveBeenCalled();expect(queue.overlay({id:"A",title:"public"})).toEqual({id:"A",title:"public"});
});
test("receipt after account switch not delivered",async()=>{
 const d=defer(),write=jest.fn().mockReturnValue(d.promise);const {queue,changeScope}=setup(write);
 const fn=jest.fn();queue.subscribe(fn);queue.enqueue("A",{title:"private"});const p=queue.flush("A");changeScope();d.resolve({id:"A",title:"private"});expect(await p).toBe(false);
 expect(fn.mock.calls.every(([r])=>!r)).toBe(true);expect(queue.recovery()).toEqual([]);
});
test("list read older than confirmed write cannot revert it, newer server values win",async()=>{
 const {queue}=setup();queue.enqueue("A",{title:"new"});await queue.flush("A");
 expect(queue.overlay({id:"A",title:"old",updated_at:"2026-12-30T09:00:00Z"}).title).toBe("new");
 expect(queue.overlay({id:"A",title:"remote newer",updated_at:"2026-12-30T11:00:00Z"}).title).toBe("remote newer");
});
test("typed equality handles nested project arrays and maps",()=>{
 expect(equalValue({a:[1,{b:"x"}],c:false},{c:false,a:[1,{b:"x"}]})).toBe(true);
 expect(equalValue([1,2],[2,1])).toBe(false);expect(equalValue({a:1},{a:"1"})).toBe(false);
});
