import {api,authApi,imageWorkspaceApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual scoped image workspace interceptor binds each operation and encodes identifier",async()=>{
 setAuthToken("fixture-A");const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 const ctrl=new AbortController();await imageWorkspaceApi.status("fixture-A",ctrl.signal);await imageWorkspaceApi.history("fixture-A",ctrl.signal);
 await imageWorkspaceApi.legacyHistory("fixture-A",ctrl.signal);await imageWorkspaceApi.pending("fixture-A",ctrl.signal);
 await imageWorkspaceApi.generate({prompt:"Fixture",engine:"local"},"fixture-A",ctrl.signal);await imageWorkspaceApi.job("job id","fixture-A",ctrl.signal);await imageWorkspaceApi.operation("operation id","fixture-A",ctrl.signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([
 ["get","/ai/image/workspace/status","Bearer fixture-A"],["get","/ai/image/workspace/history","Bearer fixture-A"],["get","/ai/image/history","Bearer fixture-A"],
 ["get","/ai/image/workspace/pending","Bearer fixture-A"],["post","/ai/image/workspace/generate","Bearer fixture-A"],
 ["get","/ai/image/workspace/jobs/job%20id","Bearer fixture-A"],["get","/ai/image/workspace/operation/operation%20id","Bearer fixture-A"]]);
 setAuthToken("fixture-B");await expect(imageWorkspaceApi.job("job id","fixture-A",ctrl.signal)).rejects.toThrow("session changed");expect(adapter).toHaveBeenCalledTimes(7);
});

test("authenticated identity read uses the captured scope before the request",async()=>{
 setAuthToken("fixture-A");const adapter=jest.fn(async config=>({data:{id:"fixture-owner"},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 await expect(authApi.me("fixture-A")).resolves.toEqual({id:"fixture-owner"});
 expect(adapter.mock.calls[0][0]).toMatchObject({url:"/auth/me",headers:expect.objectContaining({Authorization:"Bearer fixture-A"})});
 setAuthToken("fixture-B");await expect(authApi.me("fixture-A")).rejects.toThrow("session changed");
 expect(adapter).toHaveBeenCalledTimes(1);
});
