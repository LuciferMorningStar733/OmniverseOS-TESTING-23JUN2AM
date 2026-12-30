import {api,photoLibraryApi,setAuthToken} from "../lib/api";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual photo adapter attaches captured auth for every read/write and rejects stale scope before dispatch",async()=>{
 setAuthToken("fixture-a");
 const adapter=jest.fn(async config=>({data:{ok:true},status:200,statusText:"OK",headers:{},config}));api.defaults.adapter=adapter;
 const ctrl=new AbortController(),scope="fixture-a";
 await photoLibraryApi.list({offset:24,favorite:true,search:"Blue"},scope,ctrl.signal);
 await photoLibraryApi.upload({name:"fixture.png"},scope,ctrl.signal);
 await photoLibraryApi.asset("photo id",scope,ctrl.signal);
 await photoLibraryApi.favorite("photo id",{expected:false,favorite:true},scope,ctrl.signal);
 await photoLibraryApi.remove("photo id",{sha256:"fixture"},scope,ctrl.signal);
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization])).toEqual([
 ["get","/photos/library","Bearer fixture-a"],["post","/photos/library","Bearer fixture-a"],
 ["get","/photos/library/photo%20id","Bearer fixture-a"],["patch","/photos/library/photo%20id/favorite","Bearer fixture-a"],
 ["delete","/photos/library/photo%20id","Bearer fixture-a"]]);
 setAuthToken("fixture-b");await expect(photoLibraryApi.upload({name:"fixture.png"},scope,ctrl.signal)).rejects.toThrow("session changed");
 expect(adapter).toHaveBeenCalledTimes(5);
});
