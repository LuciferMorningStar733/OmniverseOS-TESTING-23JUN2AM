import {staticCheck,verifyProposal,prepareCodeSnapshot,MAX_CODE} from "../lib/codeStudio";
import {TextEncoder} from "util";
import {createHash,randomUUID} from "crypto";

beforeEach(()=>{
  global.TextEncoder=TextEncoder;
  Object.defineProperty(globalThis,"crypto",{configurable:true,value:{randomUUID,subtle:{digest:async(_,b)=>Uint8Array.from(createHash("sha256").update(Buffer.from(b)).digest()).buffer}}});
});
test.each([["javascript","const x = 4; const sq = x*x;"],["typescript","interface P {x:number}; const p:P={x:2};"],["json",'{"x":3}']])("valid %s is checked but never executed",(language,source)=>{
 expect(staticCheck(source,language).text).toMatch(/Syntax valid.*not executed/);
});
test.each([["javascript","const x = ;"],["typescript","const x: = 1"],["json",'{x:1}']])("invalid %s returns syntax failure",(language,source)=>{
 expect(staticCheck(source,language).type).toBe("error");
});
test("source text cannot execute while checking syntax",()=>{
 globalThis.codeStudioSentinel=0;
 expect(staticCheck("globalThis.codeStudioSentinel = 1","javascript").type).toBe("info");
 expect(globalThis.codeStudioSentinel).toBe(0);delete globalThis.codeStudioSentinel;
});
test("unsupported languages and oversized source are explicit",()=>{
 expect(staticCheck("print(2)","python").text).toMatch(/unavailable/);
 expect(staticCheck("x".repeat(MAX_CODE+1),"javascript").type).toBe("error");
});
test("proposal receipt must match exact language, schema, bounds and status",()=>{
 const good={schema:1,language:"javascript",status:"proposal",code:"const x = 1;"};
 expect(verifyProposal(good,"javascript")).toBe(good.code);
 for(const bad of [{...good,schema:0},{...good,status:"unavailable"},{...good,language:"json"},{...good,code:null},{...good,code:"x".repeat(MAX_CODE+1)}])
   expect(()=>verifyProposal(bad,"javascript")).toThrow(/unchanged/);
});
test("snapshot exact UTF8 bytes, name and hash; invalid names refused",async()=>{
 const code='// తెలుగు\nconst y = "☕";', result=await prepareCodeSnapshot(code,"javascript","draft.js");
 expect(Buffer.from(result.request.content_base64,"base64").toString()).toBe(code);
 expect(result.expected.sha256).toBe(createHash("sha256").update(code).digest("hex"));
 expect(result.expected.size).toBe(Buffer.byteLength(code));
 expect(result.request.parent).toBe("root");
 await expect(prepareCodeSnapshot(code,"javascript","../x")).rejects.toThrow();
});
