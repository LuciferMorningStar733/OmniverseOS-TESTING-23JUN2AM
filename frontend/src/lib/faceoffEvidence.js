export const PROVIDER_IDS=["gemini","deepseek","groq","cerebras"];
const statuses=["responded","partial","not_configured","cooldown","timeout","empty","failed"];
const validModel=v=>typeof v==="string"&&/^[A-Za-z0-9_./:-]{1,160}$/.test(v);
const validNumber=v=>v===null||Number.isSafeInteger(v)&&v>=0&&v<=10_000_000;
export function normalizeFaceoff(data){
  if(data?.schema!==1||!Array.isArray(data.results)||data.results.length!==PROVIDER_IDS.length)throw Error("Unverified comparison response");
  const byProvider={};
  for(const row of data.results){
    if(!row||!PROVIDER_IDS.includes(row.provider)||byProvider[row.provider]||
      !statuses.includes(row.status)||!validModel(row.requested_model)||
      !(row.reported_model===null||validModel(row.reported_model))||
      !(row.finish_reason===null||validModel(row.finish_reason))||
      !validNumber(row.prompt_tokens)||!validNumber(row.output_tokens)||!validNumber(row.elapsed_ms))throw Error("Unverified comparison response");
    const hasText=["responded","partial"].includes(row.status);
    if(hasText?typeof row.text!=="string"||!row.text.trim()||row.text.length>12000||row.elapsed_ms===null:
          row.text!==null||row.elapsed_ms!==null||row.reported_model!==null||row.prompt_tokens!==null||row.output_tokens!==null||row.finish_reason!==null)
      throw Error("Unverified comparison response");
    byProvider[row.provider]={provider:row.provider,requested_model:row.requested_model,reported_model:row.reported_model,
      status:row.status,text:row.text,elapsed_ms:row.elapsed_ms,prompt_tokens:row.prompt_tokens,
      output_tokens:row.output_tokens,finish_reason:row.finish_reason};
  }
  return byProvider;
}
function words(text){return new Set(text.toLowerCase().normalize("NFC").match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}]*/gu)||[]);}
export function wordOverlap(a,b){
  if(typeof a!=="string"||typeof b!=="string")return null;
  const A=words(a),B=words(b);
  if(!A.size||!B.size)return null;
  const common=[...A].filter(w=>B.has(w)).length;
  return common/(A.size+B.size-common);
}
export function summarizeFaceoff(byProvider){
  const rows=Object.values(byProvider);
  const valid=rows.filter(r=>r.status==="responded");
  const partial=rows.filter(r=>r.status==="partial");
  const overlap={};
  for(const r of valid){
    const pair=valid.filter(o=>o.provider!==r.provider).map(o=>wordOverlap(r.text,o.text)).filter(v=>v!==null);
    if(pair.length)overlap[r.provider]=pair.reduce((sum,v)=>sum+v,0)/pair.length;
  }
  const timed=valid.filter(r=>Number.isSafeInteger(r.elapsed_ms)&&r.elapsed_ms>=0).sort((a,b)=>a.elapsed_ms-b.elapsed_ms);
  return {responded:valid.length,partial:partial.length,unavailable:rows.length-valid.length-partial.length,
    overlap,fastest:timed.length>=2&&timed[0].elapsed_ms<timed[1].elapsed_ms?timed[0].provider:null};
}
