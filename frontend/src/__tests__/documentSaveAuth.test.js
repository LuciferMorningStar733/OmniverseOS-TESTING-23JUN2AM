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
