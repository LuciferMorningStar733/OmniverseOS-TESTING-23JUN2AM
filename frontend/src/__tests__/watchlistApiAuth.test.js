import {api,watchlistApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("manual watchlist read and CAS save use the captured session",async()=>{
 setAuthToken("fixture-a");
 const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 const ctrl=new AbortController(),scope="fixture-a";
 await watchlistApi.list(scope,ctrl.signal);
 await watchlistApi.save({revision:0,items:[]},scope,ctrl.signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([["get","/watchlist/board","Bearer fixture-a"],["put","/watchlist/board","Bearer fixture-a"]]);
 setAuthToken("fixture-b");
 await expect(watchlistApi.list(scope,ctrl.signal)).rejects.toThrow("session changed");
 await expect(watchlistApi.save({revision:0,items:[]},scope,ctrl.signal)).rejects.toThrow("session changed");
 expect(adapter).toHaveBeenCalledTimes(2);
});
