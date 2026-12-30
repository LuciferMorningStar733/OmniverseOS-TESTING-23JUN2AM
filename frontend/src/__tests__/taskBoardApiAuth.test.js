import {api,taskBoardApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual request interceptor binds all task mutations to the captured account and encodes id",async()=>{
 setAuthToken("A");const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 await taskBoardApi.list("A");await taskBoardApi.create({title:"A fixture"},"A");await taskBoardApi.move("fixture id",{status:"doing",expected_status:"todo"},"A");await taskBoardApi.remove("fixture id","A");
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([["get","/tasks/board","Bearer A"],["post","/tasks","Bearer A"],["patch","/tasks/fixture%20id/status","Bearer A"],["delete","/tasks/fixture%20id/board","Bearer A"]]);
 setAuthToken("B");await expect(taskBoardApi.move("fixture id",{status:"done",expected_status:"doing"},"A")).rejects.toThrow("session changed");expect(adapter).toHaveBeenCalledTimes(4);
});
