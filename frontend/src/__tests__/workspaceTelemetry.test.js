import {
  METRICS, normalizeActivity, activityTrend, activityShares, activityHeatmap,
  normalizeHealth, normalizeWorkspaceHealth, storedCosine, buildNeuralGraph, filterNeuralGraph, canvasPoint, hitNode,
} from "../lib/workspaceTelemetry";

function snapshot() {
  return {schema:1,timezone:"UTC",as_of:"2026-12-30T12:00:00Z",
    totals:{notes:16,tasks:24,events:0,memories:7,messages:90},
    sources:Object.fromEntries(METRICS.map(k=>[k,"complete"])),
    days:Array.from({length:112},(_,i)=>({
      date:new Date(Date.UTC(2026,11,30-111+i)).toISOString().slice(0,10),
      notes:i>=104&&i<111?2:i>=97&&i<104?1:0,
      tasks:0,events:0,memories:0,messages:0,
    }))};
}
test("validates 112 ordered UTC day keys and totals; trends exclude today's partial day",()=>{
  const input=snapshot();input.days[111].notes=99;
  const d=normalizeActivity(input);
  expect(d.days).toHaveLength(112);expect(d.totals.events).toBe(0);
  expect(d.days[111].day).toBe("12-30");
  expect(activityTrend(d,"notes")).toBe(100);
  expect(activityTrend(d,"events")).toBeUndefined();
});
test("unknown or capped history stays null for all dates, even with totals",()=>{
  const input=snapshot();input.sources.notes="capped";input.sources.messages="unavailable";input.totals.messages=null;
  const d=normalizeActivity(input);
  expect(d.totals.notes).toBe(16);expect(d.totals.messages).toBeNull();
  expect(d.days.every(row=>row.notes===null&&row.messages===null)).toBe(true);
  expect(activityTrend(d,"notes")).toBeUndefined();
  expect(activityShares(d).every(row=>row.score===null)).toBe(true);
  expect(activityHeatmap(d).every(row=>row.value===null)).toBe(true);
});
test("rejects legacy and malformed dates rather than inventing timeline",()=>{
  expect(normalizeActivity({notes:99})).toBeNull();
  let bad=snapshot();bad.days[10].date=bad.days[9].date;expect(normalizeActivity(bad)).toBeNull();
  bad=snapshot();bad.days[0].date="2026-02-30";expect(normalizeActivity(bad)).toBeNull();
  bad=snapshot();bad.as_of="2026-12-29T12:00:00Z";expect(normalizeActivity(bad)).toBeNull();
});
test("malformed numeric fields are unknown, not a false zero",()=>{
  const s=snapshot();s.days[0].notes="1";s.totals.tasks=-1;
  const d=normalizeActivity(s);expect(d.sources.notes).toBe("unavailable");
  expect(d.totals.tasks).toBeNull();expect(d.days[0].notes).toBeNull();
});
test("activity shares represent only recorded mix, heatmap aligns real UTC days",()=>{
  const raw=snapshot();raw.days[111].tasks=7;
  const d=normalizeActivity(raw);expect(activityShares(d).find(r=>r.subject==="Notes").score).toBe(74);
  expect(activityShares(d).find(r=>r.subject==="Tasks").score).toBe(26);
  const cells=activityHeatmap(d);
  expect(cells.length%7).toBe(0);
  expect(cells.filter(r=>r.date).length).toBe(112);
  expect(cells.find(r=>r.date==="2026-12-30").value).toBe(7);
  expect(cells.filter(row=>!row.date).every(row=>row.value===null)).toBe(true);
  expect(new Date(cells.find(r=>r.date).date+"T00:00:00Z").getUTCDay()).toBe(cells.findIndex(r=>r.date));
});
test("health reads measured ping only and strips global counts and provider fallbacks",()=>{
  const h=normalizeHealth({schema:1,scope:"workspace",status:"healthy",timestamp:"2026-12-30T12:00:00Z",database:{status:"connected",latency_ms:0,collections:{notes:900},is_mock:true},ai_providers:{gemini:{available:true}},rate_limiter:{type:"Memory",mode:"configuration_only"}});
  expect(h).toEqual({status:"degraded",db:"connected",latency:0,time:"2026-12-30T12:00:00.000Z",limiter:"Memory",isMock:true});
  expect(normalizeHealth({schema:1,scope:"workspace",status:"degraded",database:{status:"disconnected",latency_ms:0}}).latency).toBeNull();
  expect(normalizeHealth({foo:1})).toBeNull();
  expect(normalizeHealth({status:"healthy",database:{status:"connected"}})).toBeNull();
  const detail=normalizeWorkspaceHealth({schema:1,scope:"workspace",status:"healthy",database:{status:"connected",is_mock:false,latency_ms:0,collections:{notes:0,tasks:-1,memories:"4"}},ai_providers:{gemini:{available:true},groq:{configured:true,health:"not_checked"}},git_commit:"c16301f"});
  expect(detail.counts).toEqual({notes:0,tasks:null,memories:null});expect(detail.commit).toBeNull();
  expect(detail.providers.find(x=>x.key==="gemini").configured).toBeNull();expect(detail.providers.find(x=>x.key==="groq").configured).toBe(true);
});
test("stored cosine is measured, handles invalid, zero and mismatching vectors safely",()=>{
  expect(storedCosine([1,0],[1,0])).toBe(1);
  expect(storedCosine([1,0],[0,1])).toBe(0);
  expect(storedCosine([1,0],[-1,0])).toBe(-1);
  expect(storedCosine([1e300,0],[1e300,0])).toBe(1);
  expect(storedCosine([0,0],[1,0])).toBeNull();
  expect(storedCosine([1],[1,0])).toBeNull();
  expect(storedCosine(["1"],[1])).toBeNull();
  expect(storedCosine([Infinity],[1])).toBeNull();
});
test("cold neural graph contains explicit configuration topology, no invented similarity",()=>{
  const g=buildNeuralGraph(null,null);
  expect(g.nodes).toHaveLength(5);expect(g.memoryStatus).toBe("unavailable");
  expect(g.links.every(l=>l.kind==="topology"&&l.similarity===null)).toBe(true);
  expect(g.nodes.find(n=>n.type==="agent").detail).toContain("not measured");
  expect(buildNeuralGraph([],null).memoryCount).toBe(0);
});
test("memory graph shows actual linked records only, computed cosine not fake score",()=>{
  const g=buildNeuralGraph([
    {id:"a",title:"Train plan",content:"Recorded train",embedding:[1,0],score:.88},
    {id:"b",title:"Station",embedding:[.8,.6]},
    {id:"c",title:"Recipe",embedding:[0,1]},
    {id:"d",title:"Bad vector",embedding:[1,2,3]},
    {id:"e",title:"No vector"},
    {id:"a",title:"Duplicate"}
  ],null);
  expect(g.visibleMemoryCount).toBe(5);
  expect(g.links.filter(l=>l.kind==="record").every(l=>l.similarity===null)).toBe(true);
  const cosine=g.links.find(l=>l.kind==="cosine"&&l.source==="mem_a");
  expect(cosine.similarity).toBeCloseTo(.8);
  expect(g.nodes.find(n=>n.id==="mem_e").detail).toContain("No valid stored vector");
  expect(JSON.stringify(g)).not.toContain('"embedding"');
  const filtered=filterNeuralGraph(g,"station");
  expect(filtered.nodes.filter(n=>n.type==="memory").map(n=>n.id)).toEqual(["mem_b"]);
  expect(filtered.links.every(l=>filtered.nodes.some(n=>n.id===l.source)&&filtered.nodes.some(n=>n.id===l.target))).toBe(true);
});
test("graph selection correctly reverses CSS scaling, zoom and pan",()=>{
  const rect={left:100,top:50,width:600,height:400},tr={x:100,y:-40,scale:2};
  const node={id:"x",x:50,y:30,radius:14};
  // Graph pixel 800,420 => client 500,260.
  const p=canvasPoint(500,260,rect,1200,800,tr);
  expect(p).toEqual({x:50,y:30});expect(hitNode([node],p)).toEqual(node);
  expect(hitNode([node],{x:300,y:300})).toBeNull();
  expect(canvasPoint(0,0,{width:0,height:0},1200,800,tr)).toBeNull();
});
