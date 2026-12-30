// Local explicitly chosen files only. Browser decoding, not the filename,
// determines playability. No remote catalogue, uploads or account storage.
export const AUDIO_LIMIT=20;
export const AUDIO_BYTES=128*1024*1024;
export const AUDIO_TOTAL_BYTES=512*1024*1024;
const formats=new Map([["audio/mpeg",["mp3"]],["audio/mp4",["m4a","mp4"]],["audio/x-m4a",["m4a"]],["audio/aac",["aac"]],["audio/wav",["wav"]],["audio/x-wav",["wav"]],["audio/wave",["wav"]],["audio/ogg",["ogg","oga","opus"]],["audio/opus",["opus"]],["audio/flac",["flac"]],["audio/x-flac",["flac"]],["audio/webm",["webm"]]]);
const extensions=new Set([...formats.values()].flat());
export function localAudioValid(file){
 if(!(file instanceof File)||!file.name.trim()||file.name.length>240||Array.from(file.name).some(c=>c.charCodeAt(0)<32)||!Number.isSafeInteger(file.size)||file.size<1||file.size>AUDIO_BYTES)return false;
 const ext=file.name.split(".").pop().toLowerCase();
 return file.type?Boolean(formats.get(file.type)?.includes(ext)):extensions.has(ext);
}
export function collectAudio(existing,files,nextId){
 const entries=[...existing];let bytes=entries.reduce((n,r)=>n+r.file.size,0),added=0,invalid=0,full=0;
 for(const file of files){
  if(!localAudioValid(file)){invalid++;continue;}
  if(entries.length>=AUDIO_LIMIT||bytes+file.size>AUDIO_TOTAL_BYTES){full++;continue;}
  entries.push({id:nextId(),file});bytes+=file.size;added++;
 }
 return {entries,added,invalid,full};
}
export function audioDuration(player){return Number.isFinite(player.duration)&&player.duration>0?player.duration:null;}
export function audioTime(player,duration){
 return Number.isFinite(player.currentTime)&&Number.isFinite(duration)&&duration>0?Math.max(0,Math.min(duration,player.currentTime)):0;
}
export function formatAudioTime(seconds){
 if(!Number.isFinite(seconds)||seconds<0)return "—";
 const n=Math.floor(seconds),h=Math.floor(n/3600),m=Math.floor(n%3600/60),s=n%60;
 return h?h+":"+String(m).padStart(2,"0")+":"+String(s).padStart(2,"0"):m+":"+String(s).padStart(2,"0");
}
export function chooseAdjacent(entries,id,direction,shuffle,random=Math.random){
 const index=entries.findIndex(r=>r.id===id);
 if(index<0||entries.length<2)return null;
 if(shuffle&&direction===1){
  const others=entries.filter(r=>r.id!==id),n=random();
  return others[Math.floor(Math.max(0,Math.min(.999999999,Number.isFinite(n)?n:0))*others.length)]||null;
 }
 return entries[(index+direction+entries.length)%entries.length]||null;
}
