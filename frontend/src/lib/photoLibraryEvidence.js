import {base64ToBytes,digestBytes,prepareUpload,validWorkspaceName,MAX_FILE_BYTES} from "./workspaceFiles";
import {imageSrc} from "./imageWorkspaceEvidence";

const MIMES=["image/png","image/jpeg","image/webp"];
const MAX_DIM=8192,MAX_PIXELS=24*1024*1024,THUMB_DIM=256,THUMB_MAX=192*1024;
export const PHOTO_PAGE=24,PHOTO_MAX_OFFSET=2400;
const uuid=s=>typeof s==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(s);
const hash=s=>typeof s==="string"&&/^[0-9a-f]{64}$/.test(s);
const size=n=>Number.isSafeInteger(n)&&n>0&&n<=MAX_FILE_BYTES;
const dim=(w,h,max=MAX_DIM,pixels=MAX_PIXELS)=>Number.isInteger(w)&&Number.isInteger(h)&&w>0&&h>0&&w<=max&&h<=max&&w*h<=pixels;
const date=s=>typeof s==="string"&&s.length<=64&&Number.isFinite(Date.parse(s))&&/(Z|\+00:00)$/.test(s);

// Original photo limits intentionally differ from the wallpaper size cap.
// Header checks bound the browser decoder; backend additionally verifies and
// fully decodes the exact bytes before persistence.
export function photoHeader(bytes){
 if(!(bytes instanceof Uint8Array)||!size(bytes.length)||bytes.length<24)return null;
 const n=bytes.length,i=k=>bytes[k],s=(a,b)=>String.fromCharCode(...bytes.subarray(a,b));
 const be16=k=>i(k)*256+i(k+1),be32=k=>i(k)*16777216+i(k+1)*65536+i(k+2)*256+i(k+3);
 const le16=k=>i(k)+i(k+1)*256,le24=k=>le16(k)+i(k+2)*65536,le32=k=>le24(k)+i(k+3)*16777216;
 let width,height,mime;
 if(n>=45&&[137,80,78,71,13,10,26,10].every((v,k)=>i(k)===v)&&be32(8)===13&&s(12,16)==="IHDR"&&s(n-8,n-4)==="IEND"){
  mime="image/png";width=be32(16);height=be32(20);
  let at=8,ended=false;
  while(at+12<=n){
   const len=be32(at),kind=s(at+4,at+8);
   if(at+12+len>n)return null;
   if(kind==="acTL"&&(len!==8||be32(at+8)>1))return null;
   at+=12+len;if(kind==="IEND"){ended=at===n&&len===0;break;}
  }
  if(!ended)return null;
 }else if(i(0)===255&&i(1)===216&&i(n-2)===255&&i(n-1)===217){
  mime="image/jpeg";let at=2;
  while(at+4<=n){
   if(i(at++)!==255)return null;
   while(at<n&&i(at)===255)at++;
   const marker=i(at++);if(marker===218||marker===217)break;
   if(at+2>n)return null;
   const len=be16(at);if(len<2||at+len>n)return null;
   if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
    if(len<8)return null;height=be16(at+3);width=be16(at+5);break;
   }
   at+=len;
  }
 }else if(n>=26&&s(0,4)==="RIFF"&&le32(4)===n-8&&s(8,12)==="WEBP"){
  mime="image/webp";const type=s(12,16),length=le32(16);
  if(length<5||20+length+(length%2)>n)return null;
  if(type==="VP8X"){
   if(length!==10||(i(20)&2))return null;width=1+le24(24);height=1+le24(27);
  }else if(type==="VP8 "){
   if(length<10||i(23)!==157||i(24)!==1||i(25)!==42)return null;width=le16(26)&0x3fff;height=le16(28)&0x3fff;
  }else if(type==="VP8L"){
   if(i(20)!==47)return null;width=1+(i(21)|((i(22)&63)<<8));height=1+((i(22)>>6)|(i(23)<<2)|((i(24)&15)<<10));
  }
 }
 return mime&&dim(width,height)?{mime,width,height}:null;
}

export async function decodePhoto(mime,b64,signal){
 const bytes=base64ToBytes(b64),header=photoHeader(bytes);
 if(!header||header.mime!==mime)throw Error("Unsupported, animated or invalid photo. Use PNG, JPEG or static WebP up to 5 MiB / 24 megapixels.");
 if(signal?.aborted)throw Error("Photo preview cancelled.");
 const src=`data:${mime};base64,${b64}`;
 return new Promise((resolve,reject)=>{
  const image=new Image();let done=false,timer;
  const finish=error=>{
   if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);
   const width=image.naturalWidth,height=image.naturalHeight;
   image.onload=null;image.onerror=null;
   if(error){image.src="";reject(Error(error));}
   else resolve({src,width,height,bytes});
  };
  const abort=()=>finish("Photo preview cancelled.");
  image.onload=()=>{
   const w=image.naturalWidth,h=image.naturalHeight;
   const oriented=(w===header.width&&h===header.height)||(w===header.height&&h===header.width);
   finish(oriented&&dim(w,h)?null:"Decoded dimensions do not match the photo.");
  };
  image.onerror=()=>finish("Photo could not be decoded.");
  timer=setTimeout(()=>finish("Photo preview timed out."),12000);
  signal?.addEventListener("abort",abort,{once:true});
  image.src=src;
 });
}

export async function preparePhoto(file,signal){
 if(!file||!MIMES.includes(file.type)||!size(file.size)||!validWorkspaceName(file.name)){
  throw Error("Choose a valid PNG, JPEG or static WebP up to 5 MiB.");
 }
 if(signal?.aborted)throw Error("Photo selection cancelled.");
 const prepared=await prepareUpload(file,"root");
 if(signal?.aborted)throw Error("Photo selection cancelled.");
 const decoded=await decodePhoto(file.type,prepared.request.content_base64,signal);
 return {request:{operation_id:prepared.request.operation_id,name:file.name,mime:file.type,
   content_base64:prepared.request.content_base64,sha256:prepared.expected.sha256},
   expected:{size:prepared.expected.size,width:decoded.width,height:decoded.height},
   preview:{src:decoded.src,name:file.name,width:decoded.width,height:decoded.height,size:prepared.expected.size,mime:file.type}};
}

function rawPhoto(row){
 if(!row||!uuid(row.id)||!uuid(row.operation_id)||!validWorkspaceName(row.name)||!MIMES.includes(row.mime)||
    !dim(row.width,row.height)||!size(row.size)||!hash(row.sha256)||!date(row.added_at)||typeof row.favorite!=="boolean"||
    !hash(row.thumbnail_sha256)||!dim(row.thumbnail_width,row.thumbnail_height,THUMB_DIM,THUMB_DIM**2))return null;
 try{
  if(typeof row.thumbnail_b64!=="string"||row.thumbnail_b64.length>4*Math.ceil(THUMB_MAX/3))return null;
  const bytes=base64ToBytes(row.thumbnail_b64);
  const head=photoHeader(bytes);
  if(bytes.length>THUMB_MAX||head?.mime!=="image/jpeg"||head.width!==row.thumbnail_width||head.height!==row.thumbnail_height)return null;
  return {id:row.id,operation_id:row.operation_id,name:row.name,mime:row.mime,width:row.width,height:row.height,size:row.size,
    sha256:row.sha256,added_at:row.added_at,favorite:row.favorite,thumbnail_b64:row.thumbnail_b64,thumbnail_sha256:row.thumbnail_sha256,
    thumbnail_width:row.thumbnail_width,thumbnail_height:row.thumbnail_height,thumb:`data:image/jpeg;base64,${row.thumbnail_b64}`};
 }catch{return null;}
}
export async function verifiedPhotoMeta(row){
 const meta=rawPhoto(row);
 if(!meta)return null;
 try{return await digestBytes(base64ToBytes(meta.thumbnail_b64))===meta.thumbnail_sha256?meta:null;}catch{return null;}
}

export async function normalizePhotoList(raw,offset){
 if(!raw||raw.schema!==1||raw.persistent!==true||raw.offset!==offset||raw.limit!==PHOTO_PAGE||
    typeof raw.has_more!=="boolean"||typeof raw.capped!=="boolean"||
    !Number.isInteger(raw.invalid_count)||raw.invalid_count<0||!Array.isArray(raw.items)||raw.items.length+raw.invalid_count>PHOTO_PAGE||
    (raw.next_offset!==null&&(!Number.isInteger(raw.next_offset)||raw.next_offset!==offset+PHOTO_PAGE||raw.next_offset>PHOTO_MAX_OFFSET))||
    raw.has_more!==(raw.capped||raw.next_offset!==null)||(raw.capped&&raw.next_offset!==null))return null;
 const verified=await Promise.all(raw.items.map(verifiedPhotoMeta));const items=[],seen=new Set(),duplicates=new Set();
 let invalid=raw.invalid_count;
 for(const meta of verified){if(!meta){invalid++;continue;}if(seen.has(meta.id)){duplicates.add(meta.id);invalid++;continue;}seen.add(meta.id);items.push(meta);}
 invalid+=items.filter(x=>duplicates.has(x.id)).length;
 return {items:items.filter(x=>!duplicates.has(x.id)),invalid,hasMore:raw.has_more,capped:raw.capped,nextOffset:raw.next_offset,offset};
}

const sameMeta=(a,b)=>a&&b&&["id","operation_id","name","mime","size","width","height","sha256","added_at"].every(k=>a[k]===b[k]);
export async function verifyPhotoUpload(receipt,prepared){
 if(receipt?.schema!==1||receipt.persistent!==true||receipt.stored!==true||receipt.operation_id!==prepared.request.operation_id)throw Error("Photo save receipt not confirmed.");
 const meta=await verifiedPhotoMeta(receipt.entry),r=prepared.request,e=prepared.expected;
 if(!meta||["operation_id","name","mime","sha256"].some(k=>meta[k]!==r[k])||["size","width","height"].some(k=>meta[k]!==e[k]))throw Error("Photo save receipt does not match the selected bytes.");
 return meta;
}
export async function verifyPhotoAsset(receipt,entry,signal){
 if(receipt?.schema!==1||receipt.persistent!==true)throw Error("Photo receipt not confirmed.");
 const meta=await verifiedPhotoMeta(receipt.entry);
 if(!sameMeta(meta,entry))throw Error("Photo changed or is unavailable. Refresh the library.");
 const bytes=base64ToBytes(receipt.content_base64);
 if(bytes.length!==meta.size||await digestBytes(bytes)!==meta.sha256)throw Error("Photo checksum verification failed.");
 if(signal?.aborted)throw Error("Photo preview cancelled.");
 const decoded=await decodePhoto(meta.mime,receipt.content_base64,signal);
 if(decoded.width!==meta.width||decoded.height!==meta.height)throw Error("Photo dimensions do not match the saved receipt.");
 return {...meta,src:decoded.src,bytes:decoded.bytes,kind:"stored"};
}
export async function verifyPhotoFavorite(receipt,entry,wanted){
 if(receipt?.schema!==1||receipt.persistent!==true)throw Error("Favourite receipt not confirmed.");
 const meta=await verifiedPhotoMeta(receipt.entry);
 if(!sameMeta(meta,entry)||meta.favorite!==wanted)throw Error("Favourite state not confirmed. Refresh and retry.");
 return meta;
}
export function verifyPhotoRemoval(receipt,entry){
 if(receipt?.schema!==1||receipt.persistent!==true||receipt.deleted!==true||receipt.id!==entry.id||receipt.sha256!==entry.sha256)throw Error("Photo removal not confirmed. Refresh or retry.");
 return true;
}
export async function previewGeneratedPhoto(asset,signal){
 const decoded=await decodePhoto(asset.mime,asset.image_b64,signal);
 if(decoded.width!==asset.width||decoded.height!==asset.height||decoded.bytes.length!==asset.byte_size)throw Error("Saved image preview does not match its recorded dimensions.");
 return {id:asset.id,name:asset.prompt,src:imageSrc(asset),width:asset.width,height:asset.height,size:asset.byte_size,mime:asset.mime,
  added_at:asset.created_at,provider:asset.provider,bytes:decoded.bytes,kind:"generated"};
}
