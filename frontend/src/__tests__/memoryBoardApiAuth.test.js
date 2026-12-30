import {api,memoryBoardApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual memory board interceptor scopes all requests, encodes id, binds deletion expected data",async()=>{
 setAuthToken("fixture-A");const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 const signal=new AbortController().signal;
 await memoryBoardApi.list("fixture-A",signal);await memoryBoardApi.legacyList("fixture-A",signal);await memoryBoardApi.create({title:"synthetic"},"fixture-A",signal);
 await memoryBoardApi.patch("fixture id",{expected:{pinned:false},changes:{pinned:true}},"fixture-A",signal);
 await memoryBoardApi.remove("fixture id",{expected:{title:"synthetic"}},"fixture-A",signal);await memoryBoardApi.timeline("fixture-A",signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([
 ["get","/memories/board","Bearer fixture-A"],["get","/memories","Bearer fixture-A"],["post","/memories/board","Bearer fixture-A"],["patch","/memories/fixture%20id/board","Bearer fixture-A"],
 ["delete","/memories/fixture%20id/board","Bearer fixture-A"],["get","/memories/board/timeline","Bearer fixture-A"]]);
 expect(JSON.parse(adapter.mock.calls[4][0].data)).toEqual({expected:{title:"synthetic"}});
 setAuthToken("fixture-B");await expect(memoryBoardApi.remove("fixture id",{expected:{title:"synthetic"}},"fixture-A",signal)).rejects.toThrow("session changed");
 expect(adapter).toHaveBeenCalledTimes(6);
});
