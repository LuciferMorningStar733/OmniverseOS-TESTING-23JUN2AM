import {api,privateChannelsApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual channel calls attach captured auth and reject retired scopes before dispatch",async()=>{
 setAuthToken("fixture-a");
 const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 const ctrl=new AbortController(),scope="fixture-a",channel="omni-general";
 await privateChannelsApi.list(channel,0,scope,ctrl.signal);await privateChannelsApi.note(channel,{text:"note"},scope,ctrl.signal);await privateChannelsApi.ask(channel,{text:"question",provider:"groq"},scope,ctrl.signal);await privateChannelsApi.remove(channel,"id",scope,ctrl.signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([["get","/private/channels/omni-general","Bearer fixture-a"],["post","/private/channels/omni-general/notes","Bearer fixture-a"],["post","/private/channels/omni-general/ask","Bearer fixture-a"],["delete","/private/channels/omni-general/id","Bearer fixture-a"]]);
 setAuthToken("fixture-b");await expect(privateChannelsApi.ask(channel,{text:"wrong"},scope,ctrl.signal)).rejects.toThrow("session changed");expect(adapter).toHaveBeenCalledTimes(4);
});
