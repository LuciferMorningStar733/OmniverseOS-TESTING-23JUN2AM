const MAX_BYTES=4*1024*1024;
const uuid=s=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const text=(s,n)=>typeof s==="string"&&s.length<=n;
const dim=v=>Number.isInteger(v)&&v>=1&&v<=2048;
const jobDim=v=>Number.isInteger(v)&&v>=256&&v<=1024&&v%16===0;
const time=v=>v===null||(text(v,64)&&Number.isFinite(Date.parse(v)));
const states=["queued","loading_model","generating","validating","completed","failed","unconfirmed"];
export const activeImageState=s=>states.slice(0,4).includes(s);
function raster(b64){
 if(!text(b64,4*Math.ceil(MAX_BYTES/3))||!b64||b64.length%4!==0||!(/^[A-Za-z0-9+/]+={0,2}$/).test(b64))return null;
 try{
  const bytes=atob(b64);if(bytes.length<24||bytes.length>MAX_BYTES)return null;
  const i=n=>bytes.charCodeAt(n);
  if([137,80,78,71,13,10,26,10].every((v,n)=>i(n)===v)&&bytes.slice(12,16)==="IHDR"){
   const w=i(16)*16777216+i(17)*65536+i(18)*256+i(19),h=i(20)*16777216+i(21)*65536+i(22)*256+i(23);
   if(!dim(w)||!dim(h))return null;
   return {mime:"image/png",byte_size:bytes.length,width:w,height:h};
  }
  if(i(0)===255&&i(1)===216&&i(2)===255&&i(bytes.length-2)===255&&i(bytes.length-1)===217)return {mime:"image/jpeg",byte_size:bytes.length};
 }catch{return null;}
 return null;
}
export function imageAsset(row,legacy=false){
 if(!row||!text(row.id,200)||!row.id.trim()||!text(row.prompt,4000)||!row.prompt.trim())return null;
 const bytes=raster(row.image_b64);if(!bytes)return null;
 // For legacy read-only history, accept PNG with its own bounded dimensions;
 // never dereference external URLs. JPEG needs modern verified dimensions.
 if(legacy&&bytes.mime!=="image/png")return null;
 const width=legacy?bytes.width:row.width,height=legacy?bytes.height:row.height;
 if(!dim(width)||!dim(height)||width*height>2048*2048)return null;
 if(!legacy&&(row.mime!==bytes.mime||row.byte_size!==bytes.byte_size||(bytes.width!==undefined&&(bytes.width!==width||bytes.height!==height))))return null;
 return {id:row.id,prompt:row.prompt,image_b64:row.image_b64,mime:bytes.mime,byte_size:bytes.byte_size,width,height,
  provider:text(row.provider,200)?row.provider:null,model:text(row.model,200)?row.model:null,runtime:text(row.runtime,80)?row.runtime:null,
  operation_id:uuid(row.operation_id)?row.operation_id:null,created_at:time(row.created_at)?row.created_at:null};
}
export const imageSrc=asset=>asset ? `data:${asset.mime};base64,${asset.image_b64}`:null;
export function normalizeImageStatus(x){
 if(!x||x.schema!==1||x.runtime!=="server_local"||typeof x.local_available!=="boolean"||x.cloud_available!==false||
 !["configured","setup_required"].includes(x.status)||x.local_available!==(x.status==="configured")||!text(x.message,500)||
 (x.selected_model!==null&&!text(x.selected_model,200)))return null;
 return {localAvailable:x.local_available,message:x.message,model:x.selected_model};
}
export function normalizeImageHistory(x,legacy=false){
 if(!legacy&&(!x||x.schema!==1||x.limit!==12||typeof x.has_more!=="boolean"||!Number.isInteger(x.invalid_count)||x.invalid_count<0||!Array.isArray(x.items)||x.items.length+x.invalid_count>12))return null;
 const rows=legacy?x:x.items;if(!Array.isArray(rows)||rows.length>(legacy?50:12))return null;
 const items=[],seen=new Set(),duplicates=new Set();let invalid=legacy?0:x.invalid_count,total=0,hasMore=legacy?rows.length>12:x.has_more;
 for(const row of rows.slice(0,12)){
  const a=imageAsset(row,legacy);if(!a){invalid++;continue;}
  if(seen.has(a.id)){invalid++;duplicates.add(a.id);continue;}
  if(total+a.byte_size>8*1024*1024){hasMore=true;break;}
  total+=a.byte_size;seen.add(a.id);items.push(a);
 }
 invalid+=items.filter(a=>duplicates.has(a.id)).length;
 return {items:items.filter(a=>!duplicates.has(a.id)),invalid,hasMore,legacy};
}
export function imageOperation(x){
 if(!x||!uuid(x.operation_id)||!text(x.prompt,2000)||!x.prompt.trim()||x.engine!=="local"||!jobDim(x.width)||!jobDim(x.height)||!Number.isInteger(x.steps)||x.steps<1||x.steps>4)return null;
 const id=x.generation_id??x.id??null;if(id!==null&&!uuid(id))return null;
 return {operation_id:x.operation_id,generation_id:id,prompt:x.prompt,engine:"local",width:x.width,height:x.height,steps:x.steps};
}
export function normalizePending(x){
 if(!x||x.schema!==1||typeof x.has_more!=="boolean"||!Array.isArray(x.items)||x.items.length>5)return null;
 const items=x.items.map(imageOperation);if(items.some(v=>!v||!v.generation_id)||new Set(items.map(v=>v.operation_id)).size!==items.length)return null;
 return {items,hasMore:x.has_more};
}
export function imageJobReceipt(raw,expected){
 const job=imageOperation(raw);
 if(!job||!expected||!job.generation_id||!states.includes(raw.status)||typeof raw.worker_observed!=="boolean"||typeof raw.persisted!=="boolean"||
 !Number.isInteger(raw.seed)||raw.seed<0||raw.seed>2147483647||!time(raw.created_at)||
 ["operation_id","prompt","engine","width","height","steps"].some(k=>job[k]!==expected[k])||
 (expected.generation_id&&expected.generation_id!==job.generation_id)||
 (activeImageState(raw.status)&&!raw.worker_observed))return null;
 if(raw.status==="completed"){
  const image=imageAsset(raw.image);
  if(!image||image.id!==job.generation_id||image.operation_id!==job.operation_id||image.prompt!==job.prompt||image.width!==job.width||image.height!==job.height||
   image.mime!=="image/png"||image.runtime!=="server_local"||!image.provider||!image.model)return null;
  return {...job,status:raw.status,image,persisted:raw.persisted};
 }
 if(raw.persisted||raw.image!==undefined&&raw.image!==null)return null;
 return {...job,status:raw.status,persisted:false};
}
