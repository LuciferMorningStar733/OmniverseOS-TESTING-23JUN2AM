import { getAuthToken } from "./api";

// Transfer only an explicit draft for review; never auto-start a provider request.
let pending=null;
const TTL=10*60*1000;
export function stageSwarmGoal(goal,expectedScope){
 const scope=getAuthToken();
 if(!scope||scope!==expectedScope||typeof goal!=="string"||!goal.trim()||goal.length>5000)return false;
 pending={scope,goal:goal.trim(),at:Date.now()};
 if(typeof window!=="undefined")window.dispatchEvent(new Event("omniverse:swarm-draft"));
 return true;
}
export function takeSwarmGoal(){
 const item=pending;pending=null;
 if(!item||item.scope!==getAuthToken()||Date.now()-item.at>TTL)return null;
 return item.goal;
}
export function clearSwarmGoal(){pending=null;}
if(typeof window!=="undefined"){
 window.addEventListener("omniverse:auth-changed",clearSwarmGoal);
 window.addEventListener("storage",()=>{if(pending&&pending.scope!==getAuthToken())clearSwarmGoal();});
}
