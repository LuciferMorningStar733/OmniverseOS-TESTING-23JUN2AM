import {api,aiApi,setAuthToken} from "../lib/api";
import {sessionApi} from "../lib/sessionApi";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual client attaches the intended account and abort signal to list and explicit session operations",async()=>{
 setAuthToken("fixture-A");
 const adapter=jest.fn(async config=>({data:[],status:200,statusText:"OK",headers:{},config}));
 api.defaults.adapter=adapter;
 const ctrl=new AbortController();
 await sessionApi.list("fixture","fixture-A",ctrl.signal);
 await sessionApi.create({title:"Fixture"},"fixture-A",ctrl.signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization,c.signal])).toEqual([
  ["get","/ai/sessions","Bearer fixture-A",ctrl.signal],["post","/ai/sessions","Bearer fixture-A",ctrl.signal]]);
 setAuthToken("fixture-B");
 await expect(sessionApi.list("fixture","fixture-A",ctrl.signal)).rejects.toBeTruthy();
 expect(adapter).toHaveBeenCalledTimes(2);
});

test("actual history client attaches current account and cancellation to the exact encoded session path",async()=>{
 setAuthToken("fixture-A");
 const adapter=jest.fn(async config=>({data:[],status:200,statusText:"OK",headers:{},config}));
 api.defaults.adapter=adapter;
 const ctrl=new AbortController();
 await expect(aiApi.history("session:one","fixture-A",ctrl.signal)).resolves.toEqual([]);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization,c.signal])).toEqual([
  ["get","/ai/chat/history/session%3Aone","Bearer fixture-A",ctrl.signal]]);
 setAuthToken("fixture-B");
 await expect(aiApi.history("session:one","fixture-A",ctrl.signal)).rejects.toBeTruthy();
 expect(adapter).toHaveBeenCalledTimes(1);
});
