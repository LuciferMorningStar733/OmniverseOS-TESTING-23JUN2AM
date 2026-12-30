import {normalizeFaceoff,summarizeFaceoff,wordOverlap,PROVIDER_IDS} from "../lib/faceoffEvidence";
const models={gemini:"gemini-2.5-flash",deepseek:"deepseek-chat",groq:"openai/gpt-oss-20b",cerebras:"llama-3.3-70b"};
const row=(provider,opts={})=>({provider,requested_model:models[provider],reported_model:null,status:"responded",text:"An answer",elapsed_ms:123,prompt_tokens:null,output_tokens:null,finish_reason:null,...opts});
const data=(items=PROVIDER_IDS.map(p=>row(p)))=>({schema:1,results:items});
test("strict receipt retains only exact provider evidence",()=>{
 const normalized=normalizeFaceoff(data(PROVIDER_IDS.map(p=>row(p,{extra:"ignored fake count"}))));
 expect(Object.keys(normalized)).toEqual(PROVIDER_IDS);expect(normalized.groq.requested_model).toBe("openai/gpt-oss-20b");
 expect(normalized.groq.reported_model).toBeNull();expect(normalized.groq.prompt_tokens).toBeNull();
 expect(normalized.groq.extra).toBeUndefined();
});
test.each([
 d=>{d.schema=0;},d=>d.results.pop(),d=>{d.results[1].provider="gemini";},
 d=>{d.results[0].provider="unknown";},d=>{d.results[0].elapsed_ms=null;},
 d=>{d.results[0].elapsed_ms=-1;},d=>{d.results[0].prompt_tokens=true;},
 d=>{d.results[0].text=" ";},d=>{d.results[0].reported_model="unsafe model\n";},
 d=>{d.results[0].status="failed";},d=>{d.results[0].text="x".repeat(12001);},
 d=>{delete d.results[0].requested_model;},
])("malformed/legacy receipt rejected (%#)",mutate=>{const d=data();mutate(d);expect(()=>normalizeFaceoff(d)).toThrow(/Unverified/);});
test("lexical overlap is exact distinct token calculation, not correctness",()=>{
 expect(wordOverlap("one two two", "one three")).toBeCloseTo(1/3);
 expect(wordOverlap("true answer", "TRUE ANSWER")).toBe(1);
 expect(wordOverlap("yes", "no")).toBe(0);
 expect(wordOverlap("!", "?")).toBeNull();
 expect(wordOverlap("है","है")).toBe(1);
 // Identical vocabulary can still express different order/meaning.
 expect(wordOverlap("A beats B","B beats A")).toBe(1);
});
test("only actual full responses can contribute to overlap or quickest result",()=>{
 const values=normalizeFaceoff(data([
 row("gemini",{elapsed_ms:300,text:"one two"}),
 row("deepseek",{elapsed_ms:100,text:"one three"}),
 row("groq",{status:"partial",elapsed_ms:10,text:"one two",finish_reason:"length"}),
 row("cerebras",{status:"not_configured",text:null,elapsed_ms:null}),
 ]));
 const s=summarizeFaceoff(values);
 expect(s).toMatchObject({responded:2,partial:1,unavailable:1,fastest:"deepseek"});
 expect(s.overlap.gemini).toBeCloseTo(1/3);expect(s.overlap.groq).toBeUndefined();
});
test("ties and lone response have no winner; no artificial timing",()=>{
 expect(summarizeFaceoff(normalizeFaceoff(data())).fastest).toBeNull();
 expect(summarizeFaceoff({gemini:row("gemini")})).toMatchObject({fastest:null,overlap:{}});
 expect(summarizeFaceoff({})).toMatchObject({responded:0,fastest:null,overlap:{}});
});
