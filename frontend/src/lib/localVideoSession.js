// Local media only. No external URLs or uploads; format decoding remains
// the browser's responsibility. The original file is never modified.
export const VIDEO_LIMIT=12;
export const VIDEO_BYTES=512*1024*1024;
export const VIDEO_TOTAL_BYTES=2*1024*1024*1024;
const allowed=new Map([["video/mp4",["mp4","m4v"]],["video/webm",["webm"]],["video/quicktime",["mov"]],["video/x-m4v",["m4v"]]]);
const extensions=new Set([...allowed.values()].flat());
export function localVideoValid(file){
 if(!(file instanceof File)||typeof file.name!=="string"||!file.name.trim()||file.name.length>240||Array.from(file.name).some(c=>c.charCodeAt(0)<32)||!Number.isSafeInteger(file.size)||file.size<1||file.size>VIDEO_BYTES)return false;
 const ext=file.name.split(".").pop().toLowerCase();
 return file.type?Boolean(allowed.get(file.type)?.includes(ext)):extensions.has(ext);
}
export function collectLocalVideos(existing,files,nextId){
 const entries=[...existing];let bytes=entries.reduce((n,row)=>n+row.file.size,0),invalid=0,full=0,added=0;
 for(const file of files){
  if(!localVideoValid(file)){invalid++;continue;}
  if(entries.length>=VIDEO_LIMIT||bytes+file.size>VIDEO_TOTAL_BYTES){full++;continue;}
  entries.push({id:nextId(),file});bytes+=file.size;added++;
 }
 return {entries,added,invalid,full};
}
export function videoMetadata(player){
 const {videoWidth:width,videoHeight:height,duration}=player;
 if(!Number.isSafeInteger(width)||!Number.isSafeInteger(height)||width<1||height<1||!Number.isFinite(duration)||duration<=0)return null;
 return {width,height,duration};
}
export function videoTime(seconds){
 if(!Number.isFinite(seconds)||seconds<0)return "Unknown";
 const total=Math.floor(seconds),h=Math.floor(total/3600),m=Math.floor(total%3600/60),s=total%60;
 return h?h+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0"):m+":"+String(s).padStart(2,"0");
}
