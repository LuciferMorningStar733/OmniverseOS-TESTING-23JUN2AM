/* Evidence-only display models for workspace analytics and the neural graph. */
export const METRICS = ["notes","tasks","events","memories","messages"];
export const METRIC_LABELS = {notes:"Notes",tasks:"Tasks",events:"Events",memories:"Memories",messages:"Chat messages"};
const count = v => Number.isSafeInteger(v) && v >= 0 ? v : null;
const dateKey = v => {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return null;
  const d = new Date(v+"T00:00:00Z");
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0,10) === v ? v : null;
};
export function normalizeActivity(raw) {
  if (!raw || raw.schema !== 1 || raw.timezone !== "UTC" || !Array.isArray(raw.days) || raw.days.length !== 112) return null;
  const keys = raw.days.map(row => dateKey(row?.date));
  if (keys.some((d,i) => !d || (i && Date.parse(d)-Date.parse(keys[i-1]) !== 86400000))) return null;
  if (typeof raw.as_of!=="string") return null;
  const asOf = new Date(raw.as_of);
  if (!Number.isFinite(asOf.getTime()) || asOf.toISOString().slice(0,10)!==keys[111]) return null;
  const sources = {}, totals = {};
  for (const key of METRICS) {
    totals[key] = count(raw.totals?.[key]);
    const status = raw.sources?.[key];
    sources[key] = status === "capped" ? "capped" :
      status === "complete" && raw.days.every(row=>count(row[key]) !== null) ? "complete" : "unavailable";
  }
  const days = raw.days.map((row,i) => ({
    date:keys[i], day:keys[i].slice(5),
    ...Object.fromEntries(METRICS.map(key=>[key,sources[key]==="complete" ? count(row[key]) : null])),
  }));
  return {asOf:asOf.toISOString(),totals,sources,days};
}
export const sumAvailable = values => values.every(value => count(value)!==null) ?
  values.reduce((a,b)=>a+b,0) : null;
export function activityTrend(data,key) {
  if (!data) return undefined;
  // Compare COMPLETE days; current day's partial snapshot is deliberately excluded.
  const last = sumAvailable(data.days.slice(-8,-1).map(row=>row[key]));
  const prior = sumAvailable(data.days.slice(-15,-8).map(row=>row[key]));
  if (last===null || prior===null || prior===0) return undefined;
  return Math.round((last-prior)/prior*100);
}
export function activityShares(data) {
  const counts = METRICS.map(key => data ? sumAvailable(data.days.slice(-14).map(row=>row[key])) : null);
  const total = sumAvailable(counts);
  return METRICS.map((key,i)=>({subject:METRIC_LABELS[key],count:counts[i],
    score:total ? Math.round(counts[i]/total*100) : null,fullMark:100}));
}
export function activityHeatmap(data) {
  if (!data) return Array.from({length:112},()=>({date:null,value:null}));
  // Arrange columns by weeks beginning Sunday. Include only the 112 actual
  // days; adjacent cells outside the snapshot are explicitly unmeasured.
  const first = new Date(data.days[0].date+"T00:00:00Z");
  const blanks = Array.from({length:first.getUTCDay()},()=>({date:null,value:null}));
  const cells = [...blanks,...data.days.map(row=>({date:row.date,value:sumAvailable(METRICS.map(k=>row[k]))}))];
  while (cells.length%7) cells.push({date:null,value:null});
  return cells;
}

export function normalizeHealth(raw) {
  // Do not accept a legacy public/global response as a private workspace snapshot.
  if (!raw || raw.schema!==1 || raw.scope!=="workspace" || !["healthy","degraded"].includes(raw.status)) return null;
  const db = ["connected","disconnected"].includes(raw.database?.status) ? raw.database.status : "unknown";
  const latency = db==="connected" && typeof raw.database?.latency_ms==="number" &&
    Number.isFinite(raw.database.latency_ms) && raw.database.latency_ms>=0 ? raw.database.latency_ms : null;
  const time = typeof raw.timestamp==="string" && Number.isFinite(Date.parse(raw.timestamp)) ? new Date(raw.timestamp).toISOString() : null;
  const limiter = raw.rate_limiter?.mode==="configuration_only"&&["Redis","Memory"].includes(raw.rate_limiter?.type) ? raw.rate_limiter.type : "Unavailable";
  const isMock=typeof raw.database?.is_mock==="boolean" ? raw.database.is_mock : null;
  return {status:raw.status==="healthy"&&db==="connected"&&isMock===false?"healthy":"degraded",db,latency,time,limiter,isMock};
}
export const HEALTH_PROVIDERS=["gemini","deepseek","groq","cerebras","openrouter"];
export function normalizeWorkspaceHealth(raw){
  const base=normalizeHealth(raw);
  if(!base)return null;
  const counts=Object.fromEntries(["notes","tasks","memories"].map(k=>[k,base.db==="connected"?count(raw.database?.collections?.[k]):null]));
  const providers=HEALTH_PROVIDERS.map(key=>({key,configured:typeof raw.ai_providers?.[key]?.configured==="boolean"&&raw.ai_providers[key].health==="not_checked"?raw.ai_providers[key].configured:null}));
  const commit=typeof raw.git_commit==="string"&&/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/i.test(raw.git_commit)?raw.git_commit.slice(0,12):null;
  return {...base,counts,providers,commit};
}

const str = (v,fallback="")=>typeof v==="string" && v.trim() ? v.trim() : fallback;
function vectorInfo(v) {
  return Array.isArray(v) && v.length>0 && v.length<=4096 && v.every(x=>typeof x==="number" && Number.isFinite(x)) &&
    v.some(x=>x!==0) ? v : null;
}
export function storedCosine(left,right) {
  const a=vectorInfo(left),b=vectorInfo(right);
  if (!a || !b || a.length!==b.length) return null;
  // Scale to prevent squared norm overflow/underflow.
  const maxA=Math.max(...a.map(Math.abs)),maxB=Math.max(...b.map(Math.abs));
  let dot=0,x=0,y=0;
  a.forEach((v,i)=>{const u=v/maxA,w=b[i]/maxB;dot+=u*w;x+=u*u;y+=w*w;});
  return Math.max(-1,Math.min(1,dot/Math.sqrt(x*y)));
}

export function buildNeuralGraph(memoryPayload, healthPayload) {
  const health=normalizeHealth(healthPayload);
  const nodes=[
    {id:"cortex_core",label:"Cortex Core Engine",type:"core",x:0,y:0,radius:28,color:"#00F0FF",detail:"Workspace topology, not a measured engine-health or vector score."},
    {id:"agent_warroom",label:"War Room Multi-Agent",type:"agent",x:-140,y:-120,radius:20,color:"#A855F7",detail:"Configured app; live execution not measured."},
    {id:"agent_adversary",label:"Adversary Engine",type:"agent",x:140,y:-120,radius:20,color:"#FF003C",detail:"Configured app; live execution not measured."},
    {id:"agent_deadreckoning",label:"Dead Reckoning Stream",type:"agent",x:180,y:80,radius:20,color:"#F59E0B",detail:"Configured app; live execution not measured."},
    {id:"system_telemetry",label:"System Telemetry",type:"system",x:-180,y:90,radius:20,color:"#39FF14",
      detail:health ? "Backend reports "+health.status+"; database "+health.db+(health.latency===null?"":", ping "+health.latency+" ms") : "Backend health unavailable."},
  ];
  const links=nodes.slice(1).map(n=>({source:"cortex_core",target:n.id,kind:"topology",similarity:null}));
  const available=Array.isArray(memoryPayload);
  const records=available ? memoryPayload.filter(m=>m && typeof m==="object" && str(m.id)) : [];
  const seen=new Set();
  const shown=records.filter(m=>{if(seen.has(m.id))return false;seen.add(m.id);return true;}).slice(0,12);
  shown.forEach((m,index)=>{
    const angle=2*Math.PI*index/shown.length,dist=220+(index%3)*40;
    const nodeId="mem_"+m.id;
    const content=str(m.content);
    const label=str(m.title,content || "Untitled memory");
    const vec=vectorInfo(m.embedding);
    nodes.push({id:nodeId,label:label.length>30?label.slice(0,30)+"…":label,fullContent:content,fullTitle:label,type:"memory",
      x:Math.cos(angle)*dist,y:Math.sin(angle)*dist,radius:14,color:"#60A5FA",
      detail:vec?"Stored vector available ("+vec.length+" dimensions). No similarity to the Core has been measured.":"No valid stored vector. Record linkage only.",
      embedding:vec});
    links.push({source:"cortex_core",target:nodeId,kind:"record",similarity:null});
  });
  // Show only strongest positive pairs of actual stored vectors, not fake
  // core scores. Equal dimension alone does not establish common model lineage.
  const memories=nodes.filter(n=>n.type==="memory"),pairs=new Set();
  for (const a of memories) {
    let best=null;
    for (const b of memories) {
      if (a===b) continue;
      const sim=storedCosine(a.embedding,b.embedding);
      if (sim===null || sim<0.6) continue;
      if (!best || sim>best.similarity) best={source:a.id,target:b.id,kind:"cosine",similarity:sim};
    }
    if (best) {
      const key=[best.source,best.target].sort().join("|");
      if (!pairs.has(key)) {pairs.add(key);links.push(best);}
    }
  }
  return {nodes:nodes.map(({embedding,...node})=>node),links,
    memoryStatus:available?"loaded":"unavailable",memoryCount:available?records.length:null,visibleMemoryCount:shown.length,health};
}

export function filterNeuralGraph(graph,query) {
  const term=str(query).toLowerCase();
  const nodes=graph.nodes.filter(n=>n.type!=="memory" || !term || (n.fullTitle+" "+n.fullContent).toLowerCase().includes(term));
  const ids=new Set(nodes.map(n=>n.id));
  return {nodes,links:graph.links.filter(l=>ids.has(l.source)&&ids.has(l.target))};
}
export function canvasPoint(clientX,clientY,rect,width,height,transform) {
  if (!rect.width || !rect.height || !transform.scale) return null;
  return {x:((clientX-rect.left)*width/rect.width-width/2-transform.x)/transform.scale,
          y:((clientY-rect.top)*height/rect.height-height/2-transform.y)/transform.scale};
}
export function hitNode(nodes,point) {
  return point ? [...nodes].reverse().find(n=>Math.hypot(n.x-point.x,n.y-point.y)<=n.radius+7) || null : null;
}
