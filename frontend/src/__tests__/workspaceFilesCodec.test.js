import {TextEncoder} from "util";
import {createHash,randomUUID} from "crypto";
import {MAX_FILE_BYTES,validWorkspaceName,bytesToBase64,base64ToBytes,digestBytes,prepareUpload,prepareFolder,
  normalizeListing,verifyWriteReceipt,verifyDownload,formatSize} from "../lib/workspaceFiles";

beforeEach(()=>{
  global.TextEncoder=TextEncoder;
  Object.defineProperty(globalThis,"crypto",{configurable:true,value:{randomUUID,subtle:{digest:jest.fn(async(_,bytes)=>Uint8Array.from(createHash("sha256").update(Buffer.from(bytes)).digest()).buffer)}}});
});
const sha=bytes=>createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const meta=(prepared,id="id-1")=>({id,name:prepared.request.name,parent:prepared.request.parent,type:prepared.request.type,
  size:prepared.expected.size,sha256:prepared.expected.sha256,storage:prepared.request.type==="file"?"stored-upload":"folder",updated_at:"2026-12-30",media_type:"application/octet-stream"});
const receipt=p=>({schema:1,stored:true,operation_id:p.request.operation_id,entry:meta(p)});
const file=(name,data,type="application/octet-stream")=>({name,size:data.length,type,arrayBuffer:async()=>data.buffer});

test("binary roundtrip includes NUL and all byte values; digest exact",async()=>{
  const bytes=Uint8Array.from({length:256},(_,i)=>i);
  expect(base64ToBytes(bytesToBase64(bytes))).toEqual(bytes);
  expect(await digestBytes(bytes)).toBe(sha(bytes));
  const prepared=await prepareUpload(file("all.bin",bytes),"root");
  expect(prepared.request.content_base64).toBe(bytesToBase64(bytes));
  expect(prepared.expected).toEqual({size:256,sha256:sha(bytes)});
  expect(prepared.request.operation_id).toMatch(/^[0-9a-f-]{36}$/);
  expect(verifyWriteReceipt(receipt(prepared),prepared).sha256).toBe(sha(bytes));
});
test("empty file genuinely carries its hashed empty payload, distinct from folder",async()=>{
  const p=await prepareUpload(file("empty.txt",new Uint8Array()),"root");
  expect(p.request.content_base64).toBe("");
  expect(p.expected.size).toBe(0);
  expect(p.expected.sha256).toBe(sha(new Uint8Array()));
  const folder=prepareFolder("Reports","root");
  expect(folder.request.content_base64).toBeUndefined();
  expect(folder.expected).toEqual({size:null,sha256:null});
  expect(verifyWriteReceipt(receipt(folder),folder).type).toBe("folder");
});
test.each(["../secret","bad/name","bad\\name","..","."," name ","a\0b"])("reject filename %p",name=>{
  expect(validWorkspaceName(name)).toBe(false);
});
test("file sizes, malformed base64 and mismatched payload are rejected",async()=>{
  await expect(prepareUpload({name:"large.bin",size:MAX_FILE_BYTES+1},"root")).rejects.toThrow("5 MiB");
  await expect(prepareUpload({name:"changed",size:3,arrayBuffer:async()=>new Uint8Array(2).buffer},"root")).rejects.toThrow("changed");
  expect(()=>base64ToBytes("!!!")).toThrow("Invalid");
  expect(()=>base64ToBytes("YQ")).toThrow("Invalid");
  expect(formatSize(0)).toBe("0 B");expect(formatSize(null)).toBe("—");
});
test("write receipt must match operation, name, scope, size and content digest",async()=>{
  const p=await prepareUpload(file("ok.bin",new Uint8Array([1,2,3])),"folder");
  const r=receipt(p);
  expect(()=>verifyWriteReceipt({...r,operation_id:"wrong"},p)).toThrow("receipt");
  expect(()=>verifyWriteReceipt({...r,entry:{...r.entry,parent:"other"}},p)).toThrow("receipt");
  expect(()=>verifyWriteReceipt({...r,entry:{...r.entry,sha256:"0".repeat(64)}},p)).toThrow("receipt");
});
test("listing validates parent, duplicate ids, page, known vs legacy unknown size",async()=>{
  const p=await prepareUpload(file("ok",new Uint8Array([1])),"root");
  const entry=meta(p);
  const payload={schema:1,parent:"root",items:[entry,{id:"legacy",type:"file",name:"old",parent:"root"}],
    next_offset:null,capped:false,max_file_bytes:MAX_FILE_BYTES};
  expect(normalizeListing(payload,"root").entries.map(e=>e.size)).toEqual([1,null]);
  expect(()=>normalizeListing(payload,"folder")).toThrow("listing");
  expect(()=>normalizeListing({...payload,items:[entry,entry]},"root")).toThrow("duplicate");
});
test("download checks returned bytes and immutable receipt, rejects changed data",async()=>{
  const bytes=new Uint8Array([0,17,255]);
  const p=await prepareUpload(file("ok.bin",bytes),"root");
  const e=meta(p);
  const download={schema:1,id:e.id,name:e.name,size:e.size,sha256:e.sha256,storage:"stored-upload",content_base64:bytesToBase64(bytes)};
  expect((await verifyDownload(download,e)).bytes).toEqual(bytes);
  await expect(verifyDownload({...download,content_base64:bytesToBase64(new Uint8Array([1,2,3]))},e)).rejects.toThrow("integrity");
  await expect(verifyDownload({...download,sha256:"0".repeat(64)},e)).rejects.toThrow("changed");
  await expect(verifyDownload({...download,id:"other"},e)).rejects.toThrow("receipt");
});
