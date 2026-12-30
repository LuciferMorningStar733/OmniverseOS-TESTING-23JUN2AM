export const GROUPS=[
 {id:"omni",name:"OmniVerse",channels:[{id:"omni-general",name:"general"},{id:"omni-ai-talk",name:"ai-talk"},{id:"omni-design",name:"design"}]},
 {id:"cyber",name:"Cyber Lounge",channels:[{id:"cyber-lobby",name:"lobby"},{id:"cyber-synthwave",name:"media"},{id:"cyber-memes",name:"ideas"}]},
 {id:"code",name:"Code Cell",channels:[{id:"code-js",name:"js"},{id:"code-python",name:"python"},{id:"code-rust",name:"rust"}]}
];
export const PROVIDERS=["gemini","deepseek","groq","cerebras"];
const channels=new Set(GROUPS.flatMap(g=>g.channels.map(c=>c.id)));
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const text=(v,max)=>typeof v==="string"&&v.trim().length>0&&Array.from(v).length<=max;
const model=v=>typeof v==="string"&&/^[A-Za-z0-9_./:-]{1,160}$/.test(v);
const states=["pending","responded","partial","not_configured","cooldown","timeout","failed","empty"];
export function validMessage(v){return text(v,2000)&&v===v.trim()&&!Array.from(v).some(c=>c.charCodeAt(0)<32&&c!=="\n"&&c!=="\t");}
export function normalizeChannelEntry(r,ch){
 if(!r||!channels.has(ch)||r.channel!==ch||typeof r.id!=="string"||!uuid.test(r.id)||typeof r.operation_id!=="string"||!uuid.test(r.operation_id)||!validMessage(r.text)||typeof r.created_at!=="string"||r.created_at.length>64||!Number.isFinite(Date.parse(r.created_at)))return null;
 if(r.kind==="note"){
  if(r.state!=="saved"||r.provider!==null||r.requested_model!==null||r.answer!==null)return null;
 }else if(r.kind==="ask"){
  if(!PROVIDERS.includes(r.provider)||!model(r.requested_model)||!states.includes(r.state))return null;
  if(["responded","partial"].includes(r.state)?!text(r.answer,8000):r.answer!==null)return null;
 }else return null;
 const {id,operation_id,channel,kind,text:body,state,provider,requested_model,answer,created_at}=r;
 return {id,operation_id,channel,kind,text:body,state,provider,requested_model,answer,created_at};
}
export function normalizeChannelPage(raw,ch,offset){
 if(!raw||raw.schema!==1||raw.persistent!==true||raw.channel!==ch||!Number.isSafeInteger(offset)||offset<0||offset>2000||raw.offset!==offset||!Array.isArray(raw.items)||raw.items.length>50||typeof raw.has_more!=="boolean"||!Number.isSafeInteger(raw.invalid_count)||raw.invalid_count<0||raw.invalid_count+raw.items.length>50||(raw.has_more&&raw.invalid_count+raw.items.length!==50)||raw.next_offset!==(raw.has_more&&offset+50<=2000?offset+50:null))return null;
 const rows=raw.items.map(r=>normalizeChannelEntry(r,ch));
 if(rows.some(x=>!x)||new Set(rows.map(x=>x.id)).size!==rows.length||new Set(rows.map(x=>x.operation_id)).size!==rows.length)return null;
 return {items:rows,offset,hasMore:raw.has_more,nextOffset:raw.next_offset,invalid:raw.invalid_count};
}
export function confirmChannelEntry(raw,ch,req){
 if(raw?.schema!==1||raw.persistent!==true)return null;
 const item=normalizeChannelEntry(raw.entry,ch);
 return item&&item.operation_id===req.operation_id&&item.kind===req.kind&&item.text===req.text&&item.provider===(req.kind==="ask"?req.provider:null)?item:null;
}
export const confirmChannelRemoval=(raw,ch,id)=>raw?.schema===1&&raw.persistent===true&&raw.removed===true&&raw.channel===ch&&raw.id===id;
export const channelStatus={
 pending:"Request stored; response not confirmed. Reload to check. It will not be automatically sent again.",
 not_configured:"Selected provider is not configured.",cooldown:"Selected provider is temporarily unavailable.",
 timeout:"Selected provider timed out. No answer was confirmed.",failed:"Selected provider failed. No answer was confirmed.",empty:"Selected provider returned no usable answer.",
 partial:"Partial provider response."
};
