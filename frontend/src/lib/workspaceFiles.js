export const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_BASE64 = 4 * Math.ceil(MAX_FILE_BYTES / 3);
const shaPattern = /^[0-9a-f]{64}$/;
const validSize = n => Number.isSafeInteger(n) && n>=0 && n<=MAX_FILE_BYTES;
export function validWorkspaceName(name) {
  return typeof name==="string" && name.length>0 && name.length<=180 && name===name.trim() &&
    name!=="." && name!==".." && !/[\\/\x00-\x1f\x7f-\x9f]/.test(name) && new TextEncoder().encode(name).length<=240;
}
export function operationId() {
  if(globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  if(!globalThis.crypto?.getRandomValues) throw Error("Secure upload identity unavailable");
  const a=globalThis.crypto.getRandomValues(new Uint8Array(16));
  a[6]=(a[6]&15)|64;a[8]=(a[8]&63)|128;
  const h=Array.from(a,b=>b.toString(16).padStart(2,"0")).join("");
  return h.slice(0,8)+"-"+h.slice(8,12)+"-"+h.slice(12,16)+"-"+h.slice(16,20)+"-"+h.slice(20);
}
export function bytesToBase64(bytes) {
  let text="";
  for(let start=0; start<bytes.length; start+=16384) text+=String.fromCharCode(...bytes.subarray(start,start+16384));
  return btoa(text);
}
export function base64ToBytes(encoded) {
  if(typeof encoded!=="string" || encoded.length>MAX_BASE64) throw Error("File data exceeds 5 MiB");
  let raw;
  try {raw=atob(encoded);}catch{throw Error("Invalid file data");}
  const bytes=Uint8Array.from(raw,c=>c.charCodeAt(0));
  if(!validSize(bytes.length) || bytesToBase64(bytes)!==encoded) throw Error("Invalid file data");
  return bytes;
}
export async function digestBytes(bytes) {
  if(!globalThis.crypto?.subtle?.digest) throw Error("Secure checksum verification unavailable");
  const hash=await globalThis.crypto.subtle.digest("SHA-256",bytes);
  const result=new Uint8Array(hash);
  if(result.length!==32)throw Error("Secure checksum verification unavailable");
  return Array.from(result,b=>b.toString(16).padStart(2,"0")).join("");
}
function readBytes(file) {
  if(typeof file.arrayBuffer==="function") return file.arrayBuffer();
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(Error("File could not be read"));
    reader.onabort=()=>reject(Error("File read cancelled"));
    reader.readAsArrayBuffer(file);
  });
}
export async function prepareUpload(file,parent) {
  if(!file || !validWorkspaceName(file.name)) throw Error("Choose a file with a valid name");
  if(!validSize(file.size)) throw Error("Files must be 5 MiB or smaller");
  const bytes=new Uint8Array(await readBytes(file));
  if(bytes.length!==file.size || !validSize(bytes.length)) throw Error("File size changed while reading");
  const digest=await digestBytes(bytes);
  return {request:{operation_id:operationId(),name:file.name,parent,type:"file",content_base64:bytesToBase64(bytes),media_type:file.type||"application/octet-stream"},
    expected:{size:bytes.length,sha256:digest}};
}
export function prepareFolder(name,parent) {
  if(!validWorkspaceName(name)) throw Error("Use a valid folder name without slashes or control characters");
  return {request:{operation_id:operationId(),name,parent,type:"folder"},expected:{size:null,sha256:null}};
}
export function normalizeEntry(raw) {
  if(!raw || typeof raw.id!=="string" || !raw.id || typeof raw.name!=="string" ||
    !["folder","file"].includes(raw.type) || typeof raw.parent!=="string") return null;
  const stored=raw.type==="file" && raw.storage==="stored-upload" && validSize(raw.size) && shaPattern.test(raw.sha256);
  return {id:raw.id,name:raw.name,parent:raw.parent,type:raw.type,storage:raw.type==="folder"?"folder":stored?"stored-upload":"legacy-record",
    size:stored?raw.size:null,sha256:stored?raw.sha256:null,
    updated_at:typeof raw.updated_at==="string"?raw.updated_at:"",
    media_type:typeof raw.media_type==="string"?raw.media_type:"application/octet-stream"};
}
export function normalizeListing(response,parent) {
  if(!response || response.schema!==1 || response.parent!==parent || !Array.isArray(response.items) ||
     response.items.length>100 || response.max_file_bytes!==MAX_FILE_BYTES) throw Error("Workspace listing is unavailable");
  const entries=response.items.map(normalizeEntry);
  if(entries.some(e=>!e || e.parent!==parent)) throw Error("Workspace listing could not be verified");
  const ids=new Set(entries.map(e=>e.id));
  if(ids.size!==entries.length) throw Error("Workspace listing contains duplicate identifiers");
  if(response.next_offset!==null && (!Number.isSafeInteger(response.next_offset)||response.next_offset<0||response.next_offset>10000)) throw Error("Invalid workspace page");
  return {entries,nextOffset:response.next_offset,capped:response.capped===true};
}
export function verifyWriteReceipt(receipt,prepared) {
  const e=normalizeEntry(receipt?.entry),req=prepared.request;
  if(receipt?.schema!==1 || receipt.stored!==true || receipt.operation_id!==req.operation_id ||
     !e || e.name!==req.name || e.parent!==req.parent || e.type!==req.type ||
     e.sha256!==prepared.expected.sha256 || e.size!==prepared.expected.size ||
     (req.type==="file" && e.storage!=="stored-upload")) throw Error("Storage receipt could not be verified");
  return e;
}
export async function verifyDownload(payload,entry) {
  if(!payload || payload.schema!==1 || payload.id!==entry.id || payload.name!==entry.name ||
     !validSize(payload.size) || !shaPattern.test(payload.sha256) || !["stored-upload","legacy-text"].includes(payload.storage))
    throw Error("File receipt could not be verified");
  if(entry.sha256!==null && (payload.sha256!==entry.sha256 || payload.size!==entry.size)) throw Error("File changed; refresh and try again");
  const bytes=base64ToBytes(payload.content_base64);
  if(bytes.length!==payload.size || await digestBytes(bytes)!==payload.sha256) throw Error("File integrity check failed");
  return {bytes,name:payload.name,sha256:payload.sha256};
}
export function browserDownload(verified) {
  // Download only; no inline execution or rendering of an uploaded payload.
  const suggested=validWorkspaceName(verified.name)?verified.name:
    verified.name.replace(/[\\/\x00-\x1f\x7f-\x9f]/g,"_").trim().slice(0,150);
  const name=validWorkspaceName(suggested)?suggested:"workspace-file";
  const blob=new Blob([verified.bytes],{type:"application/octet-stream"});
  const url=URL.createObjectURL(blob);
  const a=document.createElement("a");a.href=url;a.download=name;document.body.appendChild(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
export function formatSize(size) {
  if(size==null) return "—";
  if(size<1024)return size+" B";
  if(size<1024*1024)return (size/1024).toFixed(1)+" KiB";
  return (size/(1024*1024)).toFixed(2)+" MiB";
}
