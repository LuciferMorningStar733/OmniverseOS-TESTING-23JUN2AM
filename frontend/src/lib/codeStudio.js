import {parse} from "@babel/parser";
import {bytesToBase64,digestBytes,operationId,validWorkspaceName} from "./workspaceFiles";

export const MAX_CODE=16000;
const EXT={javascript:"js",typescript:"ts",json:"json",python:"py",html:"html",css:"css",bash:"sh"};
export function snapshotName(language){return "code-"+new Date().toISOString().replace(/[:.]/g,"-")+"."+EXT[language];}
export function staticCheck(code,language) {
  if(typeof code!=="string"||code.length>MAX_CODE)return {type:"error",text:"Source is too large for this check."};
  if(!["javascript","typescript","json"].includes(language))return {type:"warn",text:"Static syntax checker unavailable for "+language+". Source was not executed."};
  try {
    if(language==="json")JSON.parse(code);
    else parse(code,{sourceType:"unambiguous",plugins:language==="typescript"?["typescript"]:[]});
    return {type:"info",text:"Syntax valid. Source was not executed; runtime and behaviour are unverified."};
  }catch(error){
    return {type:"error",text:"Syntax check failed: "+String(error.message).slice(0,500)};
  }
}
export function verifyProposal(result,language){
  if(result?.schema!==1||result.language!==language||result.status!=="proposal"||
     typeof result.code!=="string"||!result.code.trim()||result.code.length>MAX_CODE)
    throw Error("No usable code proposal received. Your editor is unchanged.");
  return result.code;
}
export async function prepareCodeSnapshot(code,language,name=snapshotName(language)){
  if(!EXT[language]||typeof code!=="string"||code.length>MAX_CODE||!validWorkspaceName(name))
    throw Error("Invalid source or filename");
  const bytes=new TextEncoder().encode(code);
  return {request:{operation_id:operationId(),name,parent:"root",type:"file",
    content_base64:bytesToBase64(bytes),media_type:"text/plain"},expected:{size:bytes.length,sha256:await digestBytes(bytes)}};
}
