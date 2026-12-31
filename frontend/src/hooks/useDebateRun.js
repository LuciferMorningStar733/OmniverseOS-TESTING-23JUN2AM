/** Selection-owned lifecycle of the existing four-report Debate and optional final synthesis. */
import {useCallback,useLayoutEffect,useRef,useState} from "react";
import {aiApi,getAuthToken} from "../lib/api";

const same=(a,b)=>!!a&&!!b&&a.id===b.id&&a.scope===b.scope&&a.version===b.version;
const nonempty=value=>typeof value==="string"&&!!value.trim();
const object=value=>!!value&&typeof value==="object"&&!Array.isArray(value);
const percent=value=>typeof value==="number"&&Number.isFinite(value)&&value>=0&&value<=100;
const unavailable=()=>({status:"UNAVAILABLE",summary:"Semantic consensus unavailable.",per_model:[],divergent_claims:[],unique_insights:[]});
let nextRun=0;
const snapshot=req=>({selection:req.selection,prompt:req.prompt,panels:req.panels,agreement:req.agreement,
  synthesis:req.synthesis,synthesisStatus:req.synthesisStatus,phase:req.phase});

// Never substitute word overlap or another score for unavailable semantic evaluation.
function normalizeAgreement(raw,panels){
  if(!object(raw)||raw.status==="UNAVAILABLE"||raw.is_fallback||!percent(raw.consensus))return unavailable();
  const labels=new Set(panels.map(p=>p.label));
  const byProvider=new Map(),duplicates=new Set();
  if(Array.isArray(raw.per_model)){
    for(const model of raw.per_model){
      if(!object(model)||!labels.has(model.provider)||!["agree","partial","disagree"].includes(model.stance))continue;
      if(byProvider.has(model.provider))duplicates.add(model.provider);
      byProvider.set(model.provider,{provider:model.provider,stance:model.stance});
    }
  }
  for(const label of duplicates)byProvider.delete(label);
  const metric=key=>percent(raw[key])?raw[key]:null;
  return {
    status:"AVAILABLE",consensus:raw.consensus,meaning_match:metric("meaning_match"),
    reasoning_match:metric("reasoning_match"),evidence_match:metric("evidence_match"),style_similarity:metric("style_similarity"),
    summary:typeof raw.summary==="string"?raw.summary.slice(0,2000):"",
    per_model:[...byProvider.values()],
    divergent_claims:Array.isArray(raw.divergent_claims)?raw.divergent_claims.filter(v=>typeof v==="string").slice(0,20).map(v=>v.slice(0,1000)):[],
    unique_insights:Array.isArray(raw.unique_insights)?raw.unique_insights.filter(v=>object(v)&&labels.has(v.provider)&&nonempty(v.insight)).slice(0,20).map(v=>({provider:v.provider,insight:v.insight.slice(0,1000)})):[]
  };
}

async function consensusFor(req,panels){
  const ctrl=new AbortController();
  const stop=()=>ctrl.abort();
  req.ctrl.signal.addEventListener("abort",stop,{once:true});
  let timer;
  const bounded=new Promise(resolve=>{timer=setTimeout(()=>{ctrl.abort();resolve(unavailable());},30000);});
  const read=async()=>{
    try{
      if(req.ctrl.signal.aborted||getAuthToken()!==req.selection.scope)return unavailable();
      const base=process.env.REACT_APP_BACKEND_URL||"";
      const responses=panels.map(p=>({provider:p.label,content:p.content}));
      const res=await fetch(`${base}/api/ai/consensus`,{
        method:"POST",headers:{"Content-Type":"application/json",Authorization:`Bearer ${req.selection.scope}`},
        body:JSON.stringify({responses,question:req.prompt}),signal:ctrl.signal
      });
      if(!res.ok)return unavailable();
      return normalizeAgreement(await res.json(),panels);
    }catch{return unavailable();}
  };
  try{return await Promise.race([read(),bounded,req.cancelled]);}
  finally{clearTimeout(timer);req.ctrl.signal.removeEventListener("abort",stop);}
}

export function useDebateRun({getHistorySelection,setMessages,models,activeSessionId,selectionVersion,chatMode}){
  const owner=useRef(null);
  const mounted=useRef(true);
  const [view,setView]=useState(null);
  const current=useCallback(selection=>!!selection?.scope&&getAuthToken()===selection.scope&&same(selection,getHistorySelection()),[getHistorySelection]);
  const live=useCallback(req=>mounted.current&&owner.current===req&&current(req.selection)&&!req.ctrl.signal.aborted,[current]);
  const publish=useCallback(req=>{if(live(req))setView(snapshot(req));},[live]);

  const retireDebate=useCallback((clear=false)=>{
    const req=owner.current;
    if(req){
      owner.current=null;
      req.ctrl.abort();
      req.finish();
      if(!clear&&mounted.current&&current(req.selection)&&req.phase!=="done"){
        req.panels=req.panels.map(p=>p.streaming?{...p,streaming:false,done:true,error:true,outcome:"cancelled"}:p);
        req.phase="cancelled";
        if(req.synthesisStatus==="idle"||req.synthesisStatus==="streaming")req.synthesisStatus="cancelled";
        setView(snapshot(req));
      }
    }
    if(clear&&mounted.current)setView(null);
  },[current]);

  // Invalidate transport and displayed state even if a canonical ID returns A/B/A.
  useLayoutEffect(()=>{
    const req=owner.current;
    if(req&&!current(req.selection))retireDebate(true);
    else if(req&&chatMode!=="debate"&&req.phase!=="done")retireDebate(false);
    else if(!req)setView(prev=>prev&&!current(prev.selection)?null:prev);
  },[activeSessionId,selectionVersion,chatMode,current,retireDebate]);
  useLayoutEffect(()=>{
    mounted.current=true;
    return()=>{mounted.current=false;retireDebate(true);};
  },[retireDebate]);

  const startDebate=useCallback(async({selection,ctrl,text,history})=>{
    if(!mounted.current||!current(selection)||ctrl.signal.aborted)return;
    retireDebate(true);
    const ts=Date.now(),runId=`${ts}-${++nextRun}`;
    const req={selection,ctrl,ts,prompt:text,panels:models.map(m=>({...m,content:"",streaming:true,done:false,error:false,outcome:"streaming"})),
      agreement:null,synthesis:null,synthesisStatus:"idle",phase:"panels",finish:null,cancelled:null};
    req.cancelled=new Promise(resolve=>{req.finish=()=>resolve(null);});
    owner.current=req;
    publish(req);

    // Preserve the existing four configured sub-model requests and their system prompt.
    const submodelSystem="You are a sub-processor of Cortex, a hyper-intelligent OS from the year 3038. "+
      "Maintain a cold, analytical, and highly precise tone. Do not use quirky personas or greetings. "+
      "Deliver raw data, logic, and tactical analysis.";
    const update=(idx,patch)=>{
      if(!live(req)||!req.panels[idx]?.streaming)return;
      req.panels=req.panels.map((p,i)=>i===idx?{...p,...patch}:p);
      publish(req);
    };
    const settle=(idx,ok,modelUsed)=>{
      if(!live(req)||!req.panels[idx]?.streaming)return;
      const panel=req.panels[idx],hasText=nonempty(panel.content);
      const outcome=ok?(hasText?"complete":"empty"):(hasText?"partial":"failed");
      update(idx,{streaming:false,done:true,error:outcome!=="complete",outcome,
        content:hasText?panel.content:"",modelUsed:typeof modelUsed==="string"?modelUsed:undefined});
    };
    const runPanel=async(m,idx)=>{
      if(!live(req))return;
      try{
        const result=await aiApi.chatStreamResilient(
          {session_id:`debate-${runId}-${idx}`,message:text,provider:m.preferred_provider,model:m.model,preferred_provider:m.preferred_provider,mode:"chat",system:submodelSystem,history},
          delta=>{if(live(req)&&req.panels[idx]?.streaming&&typeof delta==="string")update(idx,{content:req.panels[idx].content+delta});},
          null,ctrl.signal,null,null,null,selection.scope
        );
        settle(idx,true,result?.modelUsed);
      }catch{settle(idx,false);}
    };

    // Completion is tracked synchronously outside any React state updater.
    // The last terminal panel can be a failure; no completion callback owns synthesis.
    await Promise.race([Promise.all(models.map(runPanel)),req.cancelled]);
    if(!live(req))return;
    const successful=req.panels.filter(p=>p.outcome==="complete"&&nonempty(p.content));
    if(successful.length<2){
      req.agreement={...unavailable(),summary:"Consensus not evaluated: fewer than two complete reports."};
      req.synthesisStatus="skipped";
      req.phase="done";
      publish(req);
      return;
    }
    req.phase="consensus";
    publish(req);
    req.agreement=await consensusFor(req,successful);
    if(!live(req))return;
    req.phase="synthesis";
    req.synthesis="";
    req.synthesisStatus="streaming";
    publish(req);

    // Preserve the existing single final-synthesis request, using only completed nonempty reports.
    const system="You are the primary Cortex Overmind. Synthesize these sub-processor reports. "+
      "Speak with absolute authority, extreme intelligence, and cold precision. "+
      "Provide the definitive final verdict.";
    const synthesisPrompt=`Sub-processors were queried on: "${text}"\n\n`+
      successful.map(p=>`Sub-Processor [${p.label}]:\n${p.content}`).join("\n\n")+
      "\n\nSynthesize these reports. Resolve conflicts. Deliver the definitive final verdict with absolute authority.";
    let failed=false;
    try{
      await Promise.race([
        aiApi.chatStreamResilient(
          {session_id:`synthesis-${runId}`,message:synthesisPrompt,system,provider:"gemini",model:"gemini-2.5-flash",preferred_provider:"gemini",mode:"chat"},
          delta=>{if(live(req)&&req.synthesisStatus==="streaming"&&typeof delta==="string"){req.synthesis+=delta;publish(req);}},
          null,ctrl.signal,null,null,null,selection.scope
        ),
        req.cancelled
      ]);
    }catch{failed=true;}
    if(!live(req))return;
    const hasSynthesis=nonempty(req.synthesis);
    req.synthesisStatus=failed?(hasSynthesis?"partial":"unavailable"):(hasSynthesis?"complete":"empty");
    if(!hasSynthesis)req.synthesis="";
    req.phase="done";
    publish(req);
    // Save local context once for this still-owned completed run. Failed/partial
    // reports and partial synthesis remain visible in their cards, not as
    // completed assistant messages in later conversation context.
    setMessages(prev=>[
      ...prev,
      {role:"user",content:text,ts},
      ...successful.map(p=>({role:"assistant",content:`[${p.label}]: ${p.content}`,ts})),
      ...(req.synthesisStatus==="complete"?[{role:"assistant",content:`[Final Verdict]: ${req.synthesis}`,ts}]:[])
    ]);
  },[current,models,publish,retireDebate,live,setMessages]);

  const visible=view&&current(view.selection)&&view.selection.id===activeSessionId&&view.selection.version===selectionVersion?view:null;
  return {debateView:visible,startDebate,retireDebate};
}
