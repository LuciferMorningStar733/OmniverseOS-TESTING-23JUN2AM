/** Server owns reminder deadlines. Connected workspace checks and displays
 * due items; no browser-only claim of background execution or offline push. */
import {api,getAuthToken} from "./api";
const MAX_DELAY=30*24*60*60*1000;
const validRecur=new Set(["none","daily","weekly"]);
export function reminderDraft(value){
  if(!value||typeof value.title!=="string"||!Number.isInteger(value.delay_ms)||value.delay_ms<1000||value.delay_ms>MAX_DELAY)return null;
  const title=value.title.trim(),recur=value.recur??"none";
  if(!title||title.length>180||/[\x00-\x1f\x7f]/.test(title)||!validRecur.has(recur))return null;
  return {title,delay_ms:value.delay_ms,recur};
}
const validJob=j=>j&&typeof j.id==="string"&&typeof j.title==="string"&&Number.isSafeInteger(j.due_ms)&&Number.isSafeInteger(j.created_ms)&&validRecur.has(j.recur)&&["scheduled","due","acknowledged","cancelled"].includes(j.status);
export class CortexScheduler {
  constructor(transport=api,auth=getAuthToken,uuid=()=>crypto.randomUUID()){
    this.transport=transport;this.auth=auth;this.uuid=uuid;this.scope=null;this.epoch=0;this.jobs=[];this.proposals=[];this.listeners=new Set();this.status="signed-out";this.clockOffset=0;this.inflight=null;this.loadVersion=0;
  }
  valid(scope=this.scope,epoch=this.epoch){return Boolean(scope)&&scope===this.scope&&epoch===this.epoch&&scope===this.auth();}
  emit(){this.listeners.forEach(fn=>fn(this.snapshot()));}
  snapshot(){return {jobs:this.listJobs(),proposals:this.valid()?this.proposals.slice():[],status:this.valid()?this.status:"signed-out",capped:this.valid()&&Boolean(this.capped)};}
  subscribe(fn){this.listeners.add(fn);fn(this.snapshot());return()=>this.listeners.delete(fn);}
  start(){const scope=this.auth();if(scope!==this.scope){this.stop();this.scope=scope;this.status="loading";this.emit();}return this.refresh();}
  stop(){this.epoch++;this.loadVersion++;this.scope=null;this.jobs=[];this.proposals=[];this.inflight=null;this.status="signed-out";this.capped=false;this.emit();}
  listJobs(){return this.valid()&&this.status==="available"?this.jobs.slice():[];}
  async refresh(){
    const scope=this.scope,epoch=this.epoch;if(!this.valid(scope,epoch))return false;
    if(this.inflight)return this.inflight;
    const version=++this.loadVersion;
    let work;
    work=Promise.resolve().then(async()=>{
      try{
        const {data}=await this.transport.get("/workspace-reminders",{expectedAuthScope:scope});
        if(!this.valid(scope,epoch)||version!==this.loadVersion)return false;
        if(data?.schema!==1||data.delivery!=="connected-workspace"||!Number.isSafeInteger(data.server_ms)||!Array.isArray(data.items)||data.items.length>100||!data.items.every(validJob)||new Set(data.items.map(j=>j.id)).size!==data.items.length)throw Error("Invalid server reminder list");
        this.clockOffset=data.server_ms-Date.now();this.jobs=data.items.filter(j=>j.status==="scheduled"||j.status==="due").sort((a,b)=>a.due_ms-b.due_ms);
        this.capped=Boolean(data.capped);this.status="available";this.emit();return true;
      }catch{if(this.valid(scope,epoch)&&version===this.loadVersion){this.status="unavailable";this.jobs=[];this.emit();}return false;}
      finally{if(this.inflight===work)this.inflight=null;}
    });
    this.inflight=work;return work;
  }
  invalidateRefresh(){this.loadVersion++;this.inflight=null;}
  /** AI output can propose text only. It cannot write, schedule, or execute. */
  propose(params){
    const draft=reminderDraft(params);if(!draft||!this.valid())return null;
    if(this.proposals.length>=10)return null;
    if(this.proposals.some(p=>p.title===draft.title&&p.delay_ms===draft.delay_ms&&p.recur===draft.recur))return null;
    const proposal={...draft,operation_id:this.uuid()};
    this.proposals=[proposal,...this.proposals];this.emit();return proposal;
  }
  discardProposal(id){if(this.valid()){this.proposals=this.proposals.filter(p=>p.operation_id!==id);this.emit();}}
  /** Only an explicit Settings action may call this. Reuse operation_id on retry. */
  async schedule(params){
    const draft=reminderDraft(params),scope=this.scope,epoch=this.epoch,id=params?.operation_id;
    if(!draft||!this.valid(scope,epoch)||typeof id!=="string")throw Error("Invalid or unauthenticated reminder");
    const {data}=await this.transport.post("/workspace-reminders",{...draft,operation_id:id},{expectedAuthScope:scope});
    if(!this.valid(scope,epoch))throw Error("Session changed");
    const entry=data?.entry;
    if(data?.schema!==1||data.stored!==true||!validJob(entry)||entry.operation_id!==id||entry.title!==draft.title||entry.delay_ms!==draft.delay_ms||entry.recur!==draft.recur||!Number.isSafeInteger(data.server_ms))throw Error("Reminder save unconfirmed");
    this.discardProposal(id);this.invalidateRefresh();await this.refresh();return entry;
  }
  async acknowledge(job){return this.change(job,"ack",{"due_ms":job.due_ms},"acknowledged");}
  async cancel(id){return this.change({id},"cancel",undefined,"cancelled");}
  async change(job,action,body,key){
    const scope=this.scope,epoch=this.epoch;if(!this.valid(scope,epoch))throw Error("Session changed");
    const {data}=await this.transport.post("/workspace-reminders/"+encodeURIComponent(job.id)+"/"+action,body,{expectedAuthScope:scope});
    if(!this.valid(scope,epoch))throw Error("Session changed");
    if(data?.schema!==1||data[key]!==true||!validJob(data.entry)||data.entry.id!==job.id||(action==="ack"&&data.entry.last_ack_due!==job.due_ms)||(action==="cancel"&&data.entry.status!=="cancelled"))throw Error("Reminder change unconfirmed");
    // Remove/update immediately from the exact receipt, then reconcile list.
    this.invalidateRefresh();this.jobs=this.jobs.filter(x=>x.id!==job.id);
    if(["scheduled","due"].includes(data.entry.status))this.jobs.push(data.entry);
    this.jobs.sort((a,b)=>a.due_ms-b.due_ms);this.emit();
    await this.refresh();return data.entry;
  }
  formatRemaining(job){
    if(job.status==="due")return "due";
    const ms=job.due_ms-(Date.now()+this.clockOffset);
    if(ms<=0)return "due";
    const secs=Math.ceil(ms/1000);if(secs<60)return secs+"s";
    const mins=Math.ceil(secs/60);if(mins<60)return mins+"m";
    const hrs=Math.floor(mins/60);return hrs+"h "+(mins%60)+"m";
  }
}
export const cortexScheduler=new CortexScheduler();
export default cortexScheduler;
