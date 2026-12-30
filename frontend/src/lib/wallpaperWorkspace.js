// Account-scoped, device-local wallpaper preferences. Old unassigned storage
// is deliberately never imported or deleted. No token is stored in a key.
import { WALLPAPERS, DEFAULT_WALLPAPER } from "./wallpapers";

const MAX_BYTES=2*1024*1024, MAX_DIM=4096, MAX_CHARS=4*1024*1024;
const builtIn=id=>WALLPAPERS.find(w=>w.id===id);
const ownerValid=id=>typeof id==="string"&&id.length>0&&id.length<=128&&/^[A-Za-z0-9_-]+$/.test(id);
export const wallpaperOwnerValid=ownerValid;
const browserStorage=()=>{try{return globalThis.localStorage;}catch{return null;}};
export const wallpaperStorageKey=owner=>ownerValid(owner)?`omni_wp_v2:${owner}`:null;
const dimension=(w,h)=>Number.isInteger(w)&&Number.isInteger(h)&&w>=1&&h>=1&&w<=MAX_DIM&&h<=MAX_DIM&&w*h<=MAX_DIM*MAX_DIM;
export const acceptsWallpaperFile=file=>file&&Number.isInteger(file.size)&&file.size>0&&file.size<=MAX_BYTES&&["image/png","image/jpeg","image/webp"].includes(file.type);

// Bound bytes and inspect actual raster headers, independently of the claimed MIME.
// A new image must also pass the browser's real decoder before it can be saved.
export function rasterInfo(dataURL){
 if(typeof dataURL!=="string"||dataURL.length>4*Math.ceil(MAX_BYTES/3)+32)return null;
 const match=/^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataURL);
 if(!match||match[2].length%4!==0)return null;
 try{
  const bytes=atob(match[2]),n=bytes.length,i=k=>bytes.charCodeAt(k),s=(a,b)=>bytes.slice(a,b);
  if(n<24||n>MAX_BYTES)return null;
  const be16=k=>i(k)*256+i(k+1),be32=k=>i(k)*16777216+i(k+1)*65536+i(k+2)*256+i(k+3);
  const le16=k=>i(k)+i(k+1)*256,le24=k=>le16(k)+i(k+2)*65536,le32=k=>le24(k)+i(k+3)*16777216;
  let width,height;
  if(match[1]==="image/png"){
   if(n<45||![137,80,78,71,13,10,26,10].every((v,k)=>i(k)===v)||be32(8)!==13||s(12,16)!=="IHDR"||s(n-8,n-4)!=="IEND")return null;
   width=be32(16);height=be32(20);
  }else if(match[1]==="image/jpeg"){
   if(i(0)!==255||i(1)!==216||i(n-2)!==255||i(n-1)!==217)return null;
   let offset=2;
   while(offset+4<=n){
    if(i(offset++)!==255)return null;
    while(offset<n&&i(offset)===255)offset++;
    const marker=i(offset++);
    if(marker===218||marker===217)break;
    if(offset+2>n)return null;
    const len=be16(offset);if(len<2||offset+len>n)return null;
    if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){
     if(len<8)return null;
     height=be16(offset+3);width=be16(offset+5);break;
    }
    offset+=len;
   }
  }else{
   if(n<30||s(0,4)!=="RIFF"||le32(4)!==n-8||s(8,12)!=="WEBP")return null;
   const type=s(12,16),length=le32(16);
   if(length<5||20+length+(length%2)>n)return null;
   if(type==="VP8X"){
    if(length!==10)return null;
    // Animated WebP is not a static wallpaper preview.
    if(i(20)&2)return null;
    width=1+le24(24);height=1+le24(27);
   }else if(type==="VP8 "){
    if(length<10||i(23)!==157||i(24)!==1||i(25)!==42)return null;
    width=le16(26)&0x3fff;height=le16(28)&0x3fff;
   }else if(type==="VP8L"){
    if(i(20)!==47)return null;
    width=1+(i(21)|((i(22)&63)<<8));
    height=1+((i(22)>>6)|(i(23)<<2)|((i(24)&15)<<10));
   }
  }
  return dimension(width,height)?{mime:match[1],byteSize:n,width,height}:null;
 }catch{return null;}
}

export async function decodeWallpaper(dataURL,signal){
 const info=rasterInfo(dataURL);
 if(!info)throw Error("Unsupported or invalid image. Use PNG, JPEG or static WebP up to 2 MiB / 4096 px.");
 if(signal?.aborted)throw Error("Image selection stopped.");
 return new Promise((resolve,reject)=>{
  const image=new Image();let timer,done=false;
  const finish=(error)=>{
   if(done)return;done=true;clearTimeout(timer);signal?.removeEventListener("abort",abort);
   image.onload=null;image.onerror=null;
   if(error){image.src="";reject(Error(error));}else resolve({...info,dataURL});
  };
  const abort=()=>finish("Image selection stopped.");
  image.onload=()=>finish(image.naturalWidth===info.width&&image.naturalHeight===info.height?null:"Image dimensions could not be verified.");
  image.onerror=()=>finish("Image could not be decoded.");
  timer=setTimeout(()=>finish("Image decoder timed out."),10000);
  signal?.addEventListener("abort",abort,{once:true});
  image.src=dataURL;
 });
}
export function readWallpaperFile(file,signal){
 if(!acceptsWallpaperFile(file))return Promise.reject(Error("Use a PNG, JPEG or static WebP file up to 2 MiB."));
 if(signal?.aborted)return Promise.reject(Error("Image selection stopped."));
 return new Promise((resolve,reject)=>{
  const reader=new FileReader();let done=false;
  const finish=(error,result)=>{if(done)return;done=true;signal?.removeEventListener("abort",abort);reader.onload=reader.onerror=reader.onabort=null;error?reject(Error(error)):resolve(result);};
  const abort=()=>{finish("Image selection stopped.");try{reader.abort();}catch{/* already stopped */}};
  reader.onload=()=>typeof reader.result==="string"&&reader.result.startsWith(`data:${file.type};base64,`)?finish(null,reader.result):finish("File type could not be verified.");
  reader.onerror=()=>finish("File could not be read.");
  reader.onabort=()=>finish("Image selection stopped.");
  signal?.addEventListener("abort",abort,{once:true});
  try{reader.readAsDataURL(file);}catch{finish("File could not be read.");}
 });
}

export function defaultCurated(storage=browserStorage()){
 try{const id=storage.getItem("omniverse_wallpaper");if(builtIn(id))return id;}catch{/* only curated fallback */}
 return DEFAULT_WALLPAPER;
}
export const emptyWallpaperState=id=>({schema:1,activeId:builtIn(id)?id:DEFAULT_WALLPAPER,customs:[],favorites:[],recent:[]});
const shortName=name=>typeof name==="string"&&name.trim().length>0&&name.length<=100;
const customId=id=>typeof id==="string"&&/^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
export const resolveWallpaper=(state,id)=>builtIn(id)||state?.customs?.find(w=>w.id===id)||null;
function customRecord(row){
 if(!row||!customId(row.id)||!shortName(row.name)||typeof row.aiGenerated!=="boolean")return null;
 const info=rasterInfo(row.dataURL);
 if(!info||["mime","byteSize","width","height"].some(k=>row[k]!==info[k]))return null;
 return {id:row.id,name:row.name,className:"wp-custom",accent:row.aiGenerated?"#A855F7":"#00F0FF",category:"Custom",typo:{},aiGenerated:row.aiGenerated,dataURL:row.dataURL,...info};
}
function normalizeState(x){
 if(!x||x.schema!==1||!Array.isArray(x.customs)||x.customs.length>20||!Array.isArray(x.favorites)||!Array.isArray(x.recent)||x.recent.length>8||x.favorites.length>WALLPAPERS.length+20)return null;
 const customs=x.customs.map(customRecord);
 if(customs.some(w=>!w)||new Set(customs.map(w=>w.id)).size!==customs.length)return null;
 const exists=id=>typeof id==="string"&&(!!builtIn(id)||customs.some(w=>w.id===id));
 if(!exists(x.activeId)||[x.favorites,x.recent].some(list=>new Set(list).size!==list.length||list.some(id=>!exists(id))))return null;
 return {schema:1,activeId:x.activeId,customs,favorites:x.favorites,recent:x.recent};
}
export function readWallpaperState(owner,storage=browserStorage()){
 const key=wallpaperStorageKey(owner);
 if(!key)return {status:"unavailable",state:emptyWallpaperState(defaultCurated(storage))};
 try{
  const raw=storage.getItem(key);
  if(raw===null)return {status:"ready",state:emptyWallpaperState(defaultCurated(storage))};
  const state=raw.length<=MAX_CHARS?normalizeState(JSON.parse(raw)):null;
  if(state)return {status:"ready",state};
 }catch{/* never overwrite malformed/unavailable existing data */}
 return {status:"unavailable",state:emptyWallpaperState(defaultCurated(storage))};
}
export function changeWallpaperState(owner,action,storage=browserStorage()){
 const key=wallpaperStorageKey(owner),current=readWallpaperState(owner,storage);
 if(!key||current.status!=="ready")return {ok:false,message:"Wallpaper storage unavailable. Existing data was not overwritten."};
 let state=current.state,id=action.id;
 const select=target=>({...state,activeId:target,recent:[target,...state.recent.filter(r=>r!==target)].slice(0,8)});
 if(action.kind==="select"){
  if(!resolveWallpaper(state,id))return {ok:false,message:"Wallpaper no longer exists."};
  state=select(id);
 }else if(action.kind==="favorite"){
  if(!resolveWallpaper(state,id))return {ok:false,message:"Wallpaper no longer exists."};
  state={...state,favorites:state.favorites.includes(id)?state.favorites.filter(r=>r!==id):[id,...state.favorites]};
 }else if(action.kind==="delete"){
  if(!state.customs.some(w=>w.id===id))return {ok:false,message:"Custom wallpaper no longer exists."};
  state={...state,activeId:state.activeId===id?DEFAULT_WALLPAPER:state.activeId,customs:state.customs.filter(w=>w.id!==id),favorites:state.favorites.filter(r=>r!==id),recent:state.recent.filter(r=>r!==id)};
 }else if(action.kind==="saveApply"){
  const input=action.image,info=rasterInfo(input?.dataURL);
  if(!info||!shortName(input?.name)||["mime","byteSize","width","height"].some(k=>input[k]!==info[k]))return {ok:false,message:"Image receipt could not be verified."};
  const old=state.customs.find(w=>w.dataURL===input.dataURL);
  if(old)id=old.id;
  else{
   if(state.customs.length>=20)return {ok:false,message:"Custom wallpaper limit reached. Delete a wallpaper first."};
   try{id=`custom-${globalThis.crypto.randomUUID()}`;}catch{return {ok:false,message:"Secure wallpaper identity unavailable."};}
   if(!customId(id)||state.customs.some(w=>w.id===id))return {ok:false,message:"Secure wallpaper identity could not be confirmed."};
   const record=customRecord({id,name:input.name,aiGenerated:!!input.aiGenerated,dataURL:input.dataURL,...info});
   if(!record)return {ok:false,message:"Image receipt could not be verified."};
   state={...state,customs:[record,...state.customs]};
  }
  state=select(id);
 }else return {ok:false,message:"Unknown wallpaper action."};
 try{
  const raw=JSON.stringify(state);
  if(raw.length>MAX_CHARS)return {ok:false,message:"Wallpaper storage limit reached. Delete a wallpaper first."};
  storage.setItem(key,raw);
  if(storage.getItem(key)!==raw)return {ok:false,message:"Wallpaper change could not be confirmed. Refresh before retrying."};
  return {ok:true,state,id};
 }catch{return {ok:false,message:"Wallpaper save not confirmed. Check browser storage or free space."};}
}
