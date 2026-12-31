import {api,setAuthToken} from "../lib/api";
import {readPaletteSearch} from "../lib/paletteSearchEvidence";
let original;
beforeEach(()=>{original=api.defaults.adapter;});
afterEach(()=>{api.defaults.adapter=original;setAuthToken(null);});
test("actual interceptor binds each palette read to requested scope and cancellation signal",async()=>{
 setAuthToken("palette-fixture-A");
 const adapter=jest.fn(async config=>({data:config.url==="/notes"?[]:{schema:1,limit:200,has_more:false,invalid_count:0,items:[]},status:200,statusText:"OK",headers:{},config}));
 api.defaults.adapter=adapter;const ctrl=new AbortController();
 expect(await readPaletteSearch("palette-fixture-A",ctrl.signal)).toEqual({
  notes:{items:[],invalid:0,hasMore:false},tasks:{items:[],invalid:0,hasMore:false},
  memories:{items:[],invalid:0,hasMore:false},clipboard:{items:[],invalid:0,hasMore:false,legacy:false}});
 expect(adapter.mock.calls.map(([c])=>[c.method,c.url,c.headers.Authorization,c.signal])).toEqual(
  ["/notes","/tasks/board","/memories/board","/clipboard/board"].map(url=>["get",url,"Bearer palette-fixture-A",ctrl.signal]));
 setAuthToken("palette-fixture-B");
 expect(await readPaletteSearch("palette-fixture-A",ctrl.signal)).toEqual({notes:null,tasks:null,memories:null,clipboard:null});
 ctrl.abort();expect(await readPaletteSearch("palette-fixture-B",ctrl.signal)).toBeNull();
 expect(adapter).toHaveBeenCalledTimes(4);
});
