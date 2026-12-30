import {api,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual axios request interceptor rejects switched editor session before adapter",async()=>{
 setAuthToken("fixture-A");setAuthToken("fixture-B");
 const adapter=jest.fn();api.defaults.adapter=adapter;
 await expect(api.patch("/notes/local-fixture",{title:"test"},{expectedAuthScope:"fixture-A"})).rejects.toThrow("Editor session changed before save");
 expect(adapter).not.toHaveBeenCalled();
});
test("matching editor session reaches only local mock adapter without scope config",async()=>{
 setAuthToken("fixture-A");const adapter=jest.fn(async config=>({data:{id:"fixture"},status:200,statusText:"OK",headers:{},config}));
 api.defaults.adapter=adapter;
 await api.patch("/notes/local-fixture",{title:"test"},{expectedAuthScope:"fixture-A"});
 const config=adapter.mock.calls[0][0];
 expect(config.expectedAuthScope).toBeUndefined();expect(config.headers.Authorization).toBe("Bearer fixture-A");
});
test("Code Studio snapshot and proposal share real auth-bound request interceptor",async()=>{
 const {codeStudioApi}=require("../lib/api");
 setAuthToken("fixture-B");const adapter=jest.fn();api.defaults.adapter=adapter;
 await expect(codeStudioApi.saveSnapshot({name:"local-fixture.js"},"fixture-A")).rejects.toThrow("Editor session changed");
 await expect(codeStudioApi.propose({instruction:"local fixture"},"fixture-A")).rejects.toThrow("Editor session changed");
 expect(adapter).not.toHaveBeenCalled();
});
test("Face-Off cannot send a prior account prompt after auth changes",async()=>{
 const {faceOffApi}=require("../lib/api");
 setAuthToken("fixture-B");const adapter=jest.fn();api.defaults.adapter=adapter;
 await expect(faceOffApi.run("private synthetic prompt","fixture-A",new AbortController().signal)).rejects.toThrow("Editor session changed");
 expect(adapter).not.toHaveBeenCalled();
});
test("workspace health is authenticated and a stale 401 cannot expire a new account",async()=>{
 const {workspaceHealth}=require("../lib/api");
 setAuthToken("fixture-A");let rejectOld;
 const adapter=jest.fn(config=>new Promise((resolve,reject)=>{rejectOld=()=>reject({response:{status:401},config});}));
 api.defaults.adapter=adapter;const expired=jest.fn();window.addEventListener("omniverse:auth-expired",expired);
 try{
  const pending=workspaceHealth("fixture-A",new AbortController().signal).catch(()=>null);
  await new Promise(resolve=>setTimeout(resolve,0));expect(adapter).toHaveBeenCalledTimes(1);
  expect(adapter.mock.calls[0][0].url).toBe("/system/workspace-health");expect(adapter.mock.calls[0][0].headers.Authorization).toBe("Bearer fixture-A");
  setAuthToken("fixture-B");rejectOld();await pending;expect(expired).not.toHaveBeenCalled();
  api.defaults.adapter=jest.fn(async config=>{throw {response:{status:401},config};});
  await expect(workspaceHealth("fixture-B")).rejects.toBeDefined();expect(expired).toHaveBeenCalledTimes(1);
 }finally{window.removeEventListener("omniverse:auth-expired",expired);}
});
