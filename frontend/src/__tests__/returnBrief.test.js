import {runNightAgent,validateReturnBrief,stampLastSeen,shouldRunNightAgent} from "../lib/nightAgent";
import {api,getAuthToken} from "../lib/api";
jest.mock("../lib/api",()=>({api:{get:jest.fn(),post:jest.fn()},getAuthToken:jest.fn()}));
const data={schema:1,mode:"on-return-read-only",generatedAt:1234567,timezone:"Asia/Kolkata",partial:false,sources:{notes:"available",tasks:"available",events:"available"},greeting:"Workspace check now.",items:[{type:"action",title:"Open tasks",body:"One task",urgency:"normal",icon:"untrusted"}]};
beforeEach(()=>{jest.clearAllMocks();localStorage.clear();getAuthToken.mockReturnValue("fixture");});
test("requests authenticated server summary only; fixed icons and no transmittal to AI provider",async()=>{
 api.get.mockResolvedValue({data});const result=await runNightAgent();
 expect(result.items[0].icon).toBe("fa-solid fa-list-check");expect(api.get).toHaveBeenCalledWith("/workspace-return-brief",expect.objectContaining({expectedAuthScope:"fixture"}));expect(api.post).not.toHaveBeenCalled();
 expect(localStorage.length).toBe(0);
});
test("partial and empty data remain explicit, reject fake modes and invalid shapes",()=>{
 expect(validateReturnBrief({...data,partial:true,items:[],sources:{...data.sources,notes:"unavailable"}}).partial).toBe(true);
 for(const invalid of [{...data,mode:"overnight-work"},{...data,sources:{}},{...data,items:[{type:"unknown"}]}])expect(()=>validateReturnBrief(invalid)).toThrow();
});
test("account-specific gap; ignores unscoped historical timestamp",()=>{
 const now=jest.spyOn(Date,"now").mockReturnValue(1000);
 localStorage.setItem("omniverse_last_seen","1");stampLastSeen("alice");
 now.mockReturnValue(3*3600000+1000);expect(shouldRunNightAgent("alice")).toBe(true);expect(shouldRunNightAgent("bob")).toBe(false);
 stampLastSeen("alice");expect(shouldRunNightAgent("alice")).toBe(false);now.mockRestore();
});
test("stale response after signing out rejected",async()=>{
 api.get.mockImplementation(async()=>{getAuthToken.mockReturnValue(null);return {data};});
 await expect(runNightAgent()).rejects.toThrow("Session changed");
});
