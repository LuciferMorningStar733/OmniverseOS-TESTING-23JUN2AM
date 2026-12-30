export const LIMIT=200;
export const emptyEntry=()=>({title:"",kind:"film",status:"planned",year:"",service:"",notes:""});
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const readable=(x,n,min=0)=>typeof x==="string"&&x.trim()===x&&Array.from(x).length>=min&&Array.from(x).length<=n&&!Array.from(x).some(c=>c.charCodeAt(0)<32&&c!=="\n");
export function normalizeEntry(row){
 if(!row||!uuid.test(row.id||"")||!readable(row.title,160,1)||!["film","series","other"].includes(row.kind)||!["planned","watching","watched"].includes(row.status)||typeof row.year!=="string"||!/^(|[12][0-9]{3})$/.test(row.year)||!readable(row.service,100)||!readable(row.notes,500))return null;
 return {id:row.id,title:row.title,kind:row.kind,status:row.status,year:row.year,service:row.service,notes:row.notes};
}
export function normalizeWatchlist(raw){
 if(!raw||raw.schema!==1||raw.persistent!==true||!Number.isSafeInteger(raw.revision)||raw.revision<0||raw.revision>1000000000||!Array.isArray(raw.items)||raw.items.length>LIMIT)return null;
 if(raw.revision===0?(raw.operation_id!==null||raw.items.length!==0):!uuid.test(raw.operation_id||""))return null;
 const items=raw.items.map(normalizeEntry);
 if(items.some(r=>!r)||new Set(items.map(r=>r.id)).size!==items.length)return null;
 return {revision:raw.revision,operation_id:raw.operation_id,items};
}
export function confirmWatchlist(raw,request){
 const result=normalizeWatchlist(raw);
 return result&&result.revision===request.revision+1&&result.operation_id===request.operation_id&&JSON.stringify(result.items)===JSON.stringify(request.items)?result:null;
}
